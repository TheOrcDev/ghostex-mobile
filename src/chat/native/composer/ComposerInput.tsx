/**
 * The composer's text field: a multiline `TextInput` that grows to a cap, bound to the host's
 * composer model (`src/chat/rust/composer.ts`), which mirrors desktop's text-field handling.
 *
 * Reference pills (`[label](path)` in the draft, parsed by the core's `composerReferences`) show
 * in the field as one short chip each, in their kind's ink after their kind's icon as desktop
 * draws them, and the draft's markdown stays beside the field (`chipText.ts`): the caret steps
 * over a chip as one unit, Backspace after it deletes the whole reference, and every edit is made
 * to the draft, which is what the core keeps and Send sends. A picture still uploading is the same
 * chip in the muted ink, and one whose upload failed is in the error ink (`uploadTokens.ts`).
 *
 * CDXC:SessionChat 2026-11-15 FIX:
 * User (Android, a draft with an "Image #1" chip on its own line between two lines of text): "When I type in this
 * case the image pill flashes over and over and moves up and down pls fix." The field drew its chips as styled
 * children, rebuilt from the new text on every keystroke. React Native hands every change to a text field's
 * children to the native field as a new text: Android's `ReactEditText.maybeSetText` then strips every style span
 * and replaces the whole text, even when it is exactly what the field already shows (iOS's `_setAttributedString`
 * skips an identical one), and the field is measured from that pushed text instead of its own until the next
 * keystroke (`AndroidTextInputShadowNode::updateStateIfNeeded` clears `cachedAttributedStringId`). So each letter
 * re-laid the chip and the box around it. Typing never needs that push: the native field already holds the letter,
 * and spans move with the text the way `editShown` moves the chips. The children are now rebuilt only when the field
 * must change: the host replaced the text, a chip came, went or changed its look, an edit cut into a chip, or the
 * theme changed (`fieldSource` below).
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputChangeEvent,
  type TextInputSelectionChangeEvent,
} from 'react-native';

import GhostexHardwareKeyView from '../../../../modules/ghostex-native/src/GhostexHardwareKeyView';
import GhostexImageIntakeView from '../../../../modules/ghostex-native/src/GhostexImageIntakeView';
import {
  findScreenSecretSpans,
  maskScreenText,
  useKnownMaskValues,
  type KnownMaskValues,
} from '../../../broadcast/mask';
import {
  cachedWasmScreenMask,
  isWasmScreenMaskUnsupported,
  screenMaskViaWasm,
  useWasmMaskEpoch,
  wasmMaskGeneration,
  wasmSpanReplacement,
  type WasmScreenMaskSpan,
} from '../../../broadcast/wasmMask';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import type { ComposerModelState } from '../../rust/composer';
import { autoListNewline } from '../../rust/autoList';
import { insertedRun, isLongPaste, LONG_PASTE_BYTES } from '../../rust/longPaste';
import { uploadTokenOfPath, type UploadTokenState } from '../../rust/uploadTokens';
import type { RustChat } from '../../rust/useRustChat';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { CHIP_ICON_FAMILY, CHIP_IMAGE_ICON, useChipIconFont } from './chipIconFont';
import {
  draftOffset,
  editShown,
  projectDraft,
  veilText,
  shownOffset,
  snapSelection,
  type Chip,
  type ChipIcons,
  type ChipText,
  type Selection,
  type SnappedSelection,
} from './chipText';
import type { ComposerReference } from './references';

export type ComposerInputHandle = {
  focus(): void;
  blur(): void;
  /** Types a character at the caret (replacing a selection), as the keyboard would: the picker its key opens follows. */
  insertAtCaret(character: string): void;
};

/**
 * The collapsed field: exactly one line (`lineHeight` plus the vertical padding in `input`). The
 * field was 24 tall, a point short of its own line, and Android squeezed both placeholder lines into
 * it; collapsed, it shows only the placeholder's first line.
 */
export const COLLAPSED_INPUT_HEIGHT = 21 + 2 + 2;

/**
 * How long the field's own selection reports are ignored after the phone moved its caret (a chip
 * deleted or stepped over), so one the field sent before it saw the move cannot undo it.
 */
const FORCED_SELECTION_SETTLE_MS = 250;

/**
 * How long a caret the host placed (a pasted, dropped, keyboard or picked image's chip, a restored draft) is held
 * against the field's own reports and set on it again: the field can still be taking the focus, a sheet's modal
 * sliding away, or the new styled text, and each of those puts its caret somewhere of its own (the start, the end,
 * where it was before the chip).
 *
 * CDXC:SessionChat 2026-11-19 DECISION: User (phone chat): "on mobile app when i paste an image we should put the caret
 * right after that image. We put it very weird place now." The caret goes right after the image's chip, with the
 * keyboard up, and stays there until the user moves it or types.
 */
const HOST_CARET_HOLD_MS = 400;
/** When, after the host placed a caret, it is set on the field again (ms). */
const HOST_CARET_REASSERT_MS = [0, 60, 160, 320] as const;

/**
 * The field takes dragged text only (React Native's Android drag filter, which `TextInput.js` passes
 * on but its typings leave out), so an image held over it stays the chat view's drop.
 */
const TEXT_DROPS: Record<string, unknown> = { experimental_acceptDragAndDropTypes: ['text/*'] };

/** How soon after the field was given new text an edit may mean it never took it (it was typing ahead). */
const PUSH_SETTLE_MS = 600;

const NO_ICONS: ChipIcons = {};
const ICONS: ChipIcons = { image: CHIP_IMAGE_ICON };

/** Where a chip's upload stands, or null for a landed reference; a stand-in this phone no longer runs reads as failed. */
function chipUpload(chip: Chip, uploads: ComposerModelState['uploadTokens']): UploadTokenState | null {
  const token = uploadTokenOfPath(chip.reference.path);
  if (token === null) return null;
  return uploads[token] ?? 'failed';
}

/** What the chips look like, as one string: the field gets new children when it changes. */
function chipsLook(text: ChipText, uploads: ComposerModelState['uploadTokens']): string {
  return text.chips
    .map((chip) => `${chip.reference.kind}\u0000${text.shown.slice(chip.start, chip.end)}\u0000${chipUpload(chip, uploads) ?? ''}`)
    .join('\u0001');
}

/** Auto List's edit when `after` is `before` with one line break typed before `caret`, else null. */
function listEditFor(before: string, after: string, caret: number): ReturnType<typeof autoListNewline> {
  if (after.length !== before.length + 1 || after[caret - 1] !== '\n') return null;
  if (after.slice(0, caret - 1) + after.slice(caret) !== before) return null;
  return autoListNewline(before, caret - 1);
}

export const ComposerInput = forwardRef<
  ComposerInputHandle,
  {
    model: ComposerModelState;
    input: NonNullable<RustChat['composer']>;
    references: readonly ComposerReference[];
    /** The text the references were parsed from; they are dropped while it differs from `text`. */
    parsedFor: string;
    /**
     * `references` are the core's own parse of `parsedFor`, not the last pills carried over while its answer is on
     * its way (`createDraftReferenceParser`): a reference the host just put in is a chip only once this is true.
     */
    parseAnswered: boolean;
    /** Parses a draft's references now, for an edit that lands before `references` caught up. */
    parse: (text: string) => readonly ComposerReference[];
    placeholder: string;
    collapsed: boolean;
    maxHeight: number;
    /** The expanded box (More actions' Expand): the field stands this tall even when the draft is short. */
    minHeight?: number;
    onTextChange: (text: string) => void;
    onCaret: (caret: number) => void;
    /** Images the keyboard inserted or Paste put in (`GhostexImageIntakeView`, Android). */
    onImages: (event: { nativeEvent: unknown }) => void;
    /** Whether a hardware keyboard's Return sends (false: Cmd/Ctrl+Return sends, Return adds a line). */
    enterSends?: boolean;
    /** Fired when the user presses the hardware keyboard send chord while this input is focused. */
    onHardwareSend?: () => void;
    /** Auto List (`chatAutoList`): return on a list item starts the next item, or ends the list on an empty one. */
    autoList?: boolean;
    /** A quote pill was held (its words selected by a long press): its menu opens. */
    onHoldQuote?: (reference: ComposerReference) => void;
    /**
     * One edit put in text past the long-paste limit (`longPaste.ts`): `text` replaced `[start, end)` of `before`,
     * the draft before it. The host takes it out again and attaches it as a file.
     */
    onLongPaste?: (text: string, before: string, start: number, end: number) => void;
  }
>(function ComposerInput(
  {
    model,
    input,
    references,
    parsedFor,
    parseAnswered,
    parse,
    placeholder,
    collapsed,
    maxHeight,
    minHeight,
    onTextChange,
    onCaret,
    onImages,
    enterSends = true,
    onHardwareSend,
    autoList = false,
    onHoldQuote,
    onLongPaste,
  },
  ref,
) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const field = useRef<TextInputInstance>(null);
  /** The draft (markdown); the field shows it with chips. */
  const [draft, setDraft] = useState(model.text);
  const [forced, setForced] = useState<Selection | undefined>(undefined);
  const seenSequence = useRef(model.replaceSequence);
  /** The caret in the draft, which a re-parse that changes the shown text keeps. */
  const draftSelection = useRef<Selection>({ start: model.text.length, end: model.text.length });
  /** The field's last selection, in shown offsets: where an arrow key stepped from. */
  const shownSelection = useRef<Selection | null>(null);
  /** What the field holds now: its own last edit, or what this component last showed. */
  const fieldText = useRef<string | null>(null);
  /**
   * The host asked for a caret (a send, a pick, a restore): place it once the text is shown, and again on each new
   * look of that text until the core's parse of it arrived (`parseAnswered`) or the user types.
   *
   * CDXC:SessionChat 2026-11-29 WHY:
   * User (phone): "when i did + and picked the name of the session it put my caret before the session tag i picked not
   * after pls fix for all similar cases". A pick (a session, an `@` file, a skill, a Boost, a Reply or Add to Chat, a
   * board item) comes back from the core as new text with the caret after the reference. The core answers which
   * parts are references a turn later, so the field first showed the new text with the reference as raw
   * `[label](path)`, and the host's caret was placed, and held, on that text alone. When the answer came the field
   * got the shorter text with the chip, and the caret only went through `force`: React Native runs the selection
   * command before it swaps in the new text (Android dispatches view commands ahead of the mount) and the swap keeps
   * the caret's distance from the end of the old, longer text, while the hold still guarded the raw text's offset,
   * so the caret ended before the chip. The request now lasts until the text is shown as it finally reads, so the
   * hold guards the caret after the chip.
   */
  const caretRequested = useRef(false);
  /** The caret the host placed, until the user moves it or types, or its hold runs out. */
  const hostCaret = useRef<{ offset: number; until: number } | null>(null);
  const hostCaretTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** A caret the phone moved, until the field reports it. */
  const awaited = useRef<{ selection: Selection; until: number } | null>(null);
  /** The styled children the field was last given, and what they were built for. */
  const fieldSource = useRef<{
    look: string;
    theme: ReturnType<typeof useTranscriptTheme>;
    styles: ReturnType<typeof useStyles>;
    children: React.ReactNode[];
  } | null>(null);
  /** The field must get its text again at the next render: an edit cut into a chip, or one may have missed a push. */
  const pushNext = useRef(false);
  /** Until when an edit may mean the field missed the text it was last given. */
  const settle = useRef<number | null>(null);

  useImperativeHandle(ref, () => ({
    focus: () => field.current?.focus(),
    blur: () => field.current?.blur(),
    insertAtCaret: (character) => {
      const current = textRef.current.draft;
      const { start, end } = draftSelection.current;
      const next = current.slice(0, start) + character + current.slice(end);
      const caret = { start: start + character.length, end: start + character.length };
      draftSelection.current = caret;
      caretRequested.current = true;
      setDraft(next);
      onTextChange(next);
      input.edited(next, caret);
      onCaret(caret.end);
      field.current?.focus();
    },
  }));

  /*
   * CDXC:SessionChat 2026-11-12 WHY:
   * User (Android): tap the chat box, close the keyboard with the back gesture or its hide key, tap the box again:
   * no keyboard. Android keeps the field focused when the keyboard closes that way. A tap right on the field's
   * text line brings the keyboard back, but a tap anywhere else in the box goes through the box's `focus()`, which
   * does nothing for a field React Native already holds as focused (`TextInputState.focusTextInput`), and the field
   * is a single line while the box is empty. The field lets go of its focus when the keyboard closes, so the next
   * tap focuses it afresh and opens the keyboard, as on the iPhone (whose field blurs when its keyboard goes).
   */
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      if (field.current?.isFocused() === true) field.current.blur();
    });
    return () => subscription.remove();
  }, []);

  const broadcastMode = useBroadcastMode();
  const knownMaskValues = useKnownMaskValues();
  const maskEpoch = useWasmMaskEpoch();
  const [wasmMaskRev, setWasmMaskRev] = useState(0);
  /*
   * CDXC:ScreenshotMode 2026-12-19 WHY: Rust's answer for the draft (`chat: true`) is kept here, not in the shared
   * mask cache: the draft changes on every keystroke and pushed out the titles and rows every other screen draws from
   * that cache, which then stayed blank (phone review 3).
   */
  const [draftMask, setDraftMask] = useState<DraftMask | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const askDraftMask = useCallback(async (value: string): Promise<void> => {
    const generation = wasmMaskGeneration();
    const result = await screenMaskViaWasm([value], 'fixed', { chat: true, remember: false });
    const spans = result?.spans[0];
    if (spans !== undefined && mounted.current) setDraftMask({ source: value, spans, generation });
  }, []);
  const live = parsedFor === draft ? references : parse(draft);
  const composerMasks = useMemo<ComposerMasks>(
    () =>
      broadcastMode
        ? withBroadcastMaskReferences(draft, live, knownMaskValues, draftMask)
        : { references: [...live], veil: [] },
    // `wasmMaskRev` and `maskEpoch` stand for the shared cache the reference labels are read from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [broadcastMode, draft, live, knownMaskValues, draftMask, wasmMaskRev, maskEpoch],
  );
  // Mask composer Markdown (`chat: true`) and reference labels through Rust's `screenMask` WASM
  // detector while Broadcast mode is on so Rust-only kinds (such as `user@host` targets without a dot) stay masked too.
  const maskUnsupported = isWasmScreenMaskUnsupported();
  const draftMasked =
    draftMask !== null && draftMask.source === draft && draftMask.generation === wasmMaskGeneration();
  const draftNeedsMask = broadcastMode && !maskUnsupported && draft.length > 0 && !draftMasked;
  useEffect(() => {
    if (draftNeedsMask) void askDraftMask(draft);
  }, [askDraftMask, draft, draftNeedsMask, maskEpoch]);
  const missingRefs =
    broadcastMode && !maskUnsupported
      ? collectReferenceMaskInputs(live).filter((value) => cachedWasmScreenMask(value) === undefined)
      : [];
  const missingRefsKey = missingRefs.join('\u0000');
  useEffect(() => {
    if (missingRefs.length === 0) return;
    let cancelled = false;
    void screenMaskViaWasm(missingRefs, 'fixed').then((result) => {
      if (!cancelled && result !== null) setWasmMaskRev((rev) => rev + 1);
    });
    return () => {
      cancelled = true;
    };
    // `missingRefsKey` stands for `missingRefs`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingRefsKey, maskEpoch]);
  const icons = useChipIconFont() ? ICONS : NO_ICONS;
  const text = useMemo(
    () => veilText(projectDraft(draft, composerMasks.references, icons), composerMasks.veil),
    [draft, composerMasks, icons],
  );
  /** The text the field showed last; an edit is diffed against it before the next render. */
  const textRef = useRef<ChipText>(text);

  const clearHostCaretTimers = (): void => {
    for (const timer of hostCaretTimers.current) clearTimeout(timer);
    hostCaretTimers.current = [];
  };
  /** Sets the host's caret on the field itself, whatever the `selection` prop was last given. */
  const holdHostCaret = (offset: number): void => {
    clearHostCaretTimers();
    hostCaret.current = { offset, until: Date.now() + HOST_CARET_HOLD_MS };
    hostCaretTimers.current = HOST_CARET_REASSERT_MS.map((delay) =>
      setTimeout(() => {
        const held = hostCaret.current;
        if (held === null || held.offset !== offset) return;
        if (Date.now() >= held.until) hostCaret.current = null;
        field.current?.setSelection(offset, offset);
      }, delay),
    );
  };
  useEffect(() => clearHostCaretTimers, []);

  const force = ({ start, end, backward }: SnappedSelection): void => {
    awaited.current = { selection: { start, end }, until: Date.now() + FORCED_SELECTION_SETTLE_MS };
    shownSelection.current = { start, end };
    // Android keeps a selection's first offset as its anchor, so a selection Shift+Left grew is
    // set end first and the next Shift+Left moves its start on. iOS takes only start <= end.
    setForced(backward === true && Platform.OS === 'android' ? { start: end, end: start } : { start, end });
  };

  /*
   * The host replaced the text (a send, a pick, a restore, Add to Chat): show it.
   *
   * CDXC:ScreenshotMode 2026-12-19 WHY: with Broadcast mode on, the replaced text waits for Rust's mask first, so it
   * is drawn masked from its first frame. The wait used to be cancelled by any re-render of the parent (its
   * `onTextChange` is a new arrow each render), and the re-run then met the `seenSequence` guard, so Add to Chat or
   * Reply text was lost while a reply streamed (phone review 3). The apply now reads the model and the callback through
   * refs, marks the sequence seen only when it applies it, and is never cancelled except by a newer replacement. The
   * wait is capped: past it the text is applied anyway and its unmasked runs draw as pending dots. Typing during the
   * wait changes the model's text without a new sequence, so the apply uses the text and caret the replacement
   * brought, not the model's text by then: the replacement wins (Astra review), in the model as well as on screen, so
   * Send posts what the field shows (Astra re-review).
   */
  const modelRef = useRef(model);
  modelRef.current = model;
  const onTextChangeRef = useRef(onTextChange);
  onTextChangeRef.current = onTextChange;
  const inputRef = useRef(input);
  inputRef.current = input;
  const warmingSequence = useRef<number | null>(null);
  useEffect(() => {
    const sequence = model.replaceSequence;
    if (sequence === seenSequence.current || sequence === warmingSequence.current) return;
    const replaced = model.text;
    const replacedCaret = model.caret;
    const apply = () => {
      if (!mounted.current || modelRef.current.replaceSequence !== sequence || seenSequence.current === sequence) return;
      seenSequence.current = sequence;
      warmingSequence.current = null;
      setDraft(replaced);
      onTextChangeRef.current(replaced);
      if (replacedCaret !== null) {
        draftSelection.current = { start: replacedCaret, end: replacedCaret };
        caretRequested.current = true;
      }
      if (modelRef.current.text !== replaced) {
        const at = replacedCaret ?? replaced.length;
        inputRef.current.edited(replaced, { start: at, end: at });
      }
    };
    if (broadcastMode && replaced.length > 0 && !isWasmScreenMaskUnsupported()) {
      warmingSequence.current = sequence;
      const refs = collectReferenceMaskInputs(parse(replaced)).filter(
        (value) => cachedWasmScreenMask(value) === undefined,
      );
      const warm = Promise.all([askDraftMask(replaced), refs.length > 0 ? screenMaskViaWasm(refs, 'fixed') : null]);
      void Promise.race([warm, new Promise((resolve) => setTimeout(resolve, REPLACE_MASK_WAIT_MS))]).then(() => {
        if (mounted.current) setWasmMaskRev((rev) => rev + 1);
        apply();
      });
      return;
    }
    apply();
  }, [askDraftMask, broadcastMode, model.replaceSequence, model.text, model.caret, parse]);

  /*
   * The caret this field placed by itself is the model's too (`input.selected`).
   *
   * CDXC:Dictate 2026-11-28 FIX:
   * User (phone): "When I clicked the stop button to stop my recording, it added my recording at the start of the text
   * of the chat box even though my caret was at the end after an image." Dictate's words, and a pasted or picked
   * picture, go where the host's model says the caret is (`dictationPoint`, `placeUploads` in chat/rust/composer.ts),
   * and the model only heard where it is from the field's selection reports. iOS sends none for a caret the phone
   * sets itself (`setSelection`, the `selection` prop) and none for a tap that leaves the caret where it already was.
   * A restored draft ("Look at this [Image #1]") is drawn with the caret at its end, so a tap after the picture moved
   * nothing, the model kept the 0 it started with, and the words went before the picture. The field now tells the
   * model where its caret is when it is first drawn and whenever it is given new text, so the two never differ.
   */
  const caretPlaced = (shown: ChipText, caret: number): void => {
    const inDraft = draftOffset(shown, caret);
    draftSelection.current = { start: inDraft, end: inDraft };
    input.selected(draftSelection.current);
    onCaret(inDraft);
  };

  // The shown text changed without the field typing it (the host replaced the draft, or the core's
  // parse turned markdown into a chip): the field gets the new text, and the caret goes where it was
  // in the draft.
  useLayoutEffect(() => {
    textRef.current = text;
    const first = fieldText.current === null;
    const pushed = fieldText.current !== text.shown;
    fieldText.current = text.shown;
    if (!first && !pushed && !caretRequested.current) {
      // The field's text is unchanged (an upload landed behind its chip): its caret stands where it stood, and that
      // place in the draft follows the draft.
      const shown = shownSelection.current;
      if (shown !== null) draftSelection.current = { start: draftOffset(text, shown.start), end: draftOffset(text, shown.end) };
      return;
    }
    // A field drawn with text has its caret at the end (`draftSelection` starts there).
    if (first) {
      caretPlaced(text, shownOffset(text, draftSelection.current.end));
      return;
    }
    const hostPlaced = caretRequested.current;
    // A reference the host just wrote is a chip only once the core's parse of this text is in: until then the text
    // is shown again, so the host's caret is placed again then (see `caretRequested`).
    if (parsedFor === text.draft && parseAnswered) caretRequested.current = false;
    const caret = shownOffset(text, draftSelection.current.end);
    force({ start: caret, end: caret });
    if (hostPlaced) holdHostCaret(caret);
    caretPlaced(text, caret);
  }, [text]);

  const onChange = (event: TextInputChangeEvent): void => {
    const next = event.nativeEvent.text;
    // Both platforms' change event carries the selection after the edit (React Native's `includeSelectionState`).
    const reported = (event.nativeEvent as { selection?: { start?: unknown; end?: unknown } }).selection;
    const after =
      reported !== undefined && typeof reported.start === 'number' && typeof reported.end === 'number'
        ? { start: reported.start, end: reported.end }
        : null;
    const before = textRef.current;
    if (next === before.shown) return;
    // The user typed: the caret is theirs now.
    hostCaret.current = null;
    caretRequested.current = false;
    // Key repeats (a held Backspace) arrive before the next render: each is diffed against the
    // text the last one left.
    // The selection after the edit (or before it) places it inside a run of the veil's identical dots (`diffEdit`).
    const result = editShown(before, next, { before: shownSelection.current, after });
    // Auto List: the edit added one line break at the caret on a list item, so the next item's marker follows it (or
    // an empty item's marker goes). The field holds the plain break until the new text is pushed to it.
    const listEdit = autoList ? listEditFor(before.draft, result.text.draft, result.draftCaret) : null;
    if (listEdit !== null) {
      textRef.current = result.text;
      fieldText.current = result.text.shown;
      const nextDraft = before.draft.slice(0, listEdit.start) + listEdit.text + before.draft.slice(listEdit.end);
      const caretInDraft = { start: listEdit.caret, end: listEdit.caret };
      draftSelection.current = caretInDraft;
      caretRequested.current = true;
      pushNext.current = true;
      setDraft(nextDraft);
      onTextChange(nextDraft);
      input.edited(nextDraft, caretInDraft);
      onCaret(listEdit.caret);
      return;
    }
    textRef.current = result.text;
    fieldText.current = result.text.shown;
    const caret = { start: result.caret, end: result.caret };
    const caretInDraft = { start: result.draftCaret, end: result.draftCaret };
    draftSelection.current = caretInDraft;
    shownSelection.current = caret;
    if (result.rewritten) {
      force(caret);
      // The field holds what the edit typed into a chip: it gets the text as it must read.
      pushNext.current = true;
    } else if (settle.current !== null && Date.now() < settle.current) {
      // An edit right after the field was given new text may have been typed before it took it, so it never did:
      // it gets the text once more.
      pushNext.current = true;
      settle.current = null;
    }
    setDraft(result.text.draft);
    onTextChange(result.text.draft);
    input.edited(result.text.draft, caretInDraft);
    onCaret(result.draftCaret);
    // A paste past the long-paste limit (no keyboard types 32 KB in one edit): the host swaps it for a file.
    if (onLongPaste !== undefined && result.text.draft.length - before.draft.length > LONG_PASTE_BYTES / 4) {
      const run = insertedRun(before.draft, result.text.draft);
      if (run !== null && isLongPaste(run.inserted)) {
        const draftBefore = before.draft;
        // After this edit has rendered: a replace made inside the text field's own change event is dropped by the
        // field, which then keeps showing the pasted text although the draft holds the file's reference (seen on
        // Android, a system Paste of 40 KB).
        setTimeout(() => onLongPaste(run.inserted, draftBefore, run.start, run.end), 0);
      }
    }
  };

  const onSelectionChange = (event: TextInputSelectionChangeEvent): void => {
    const selection = event.nativeEvent.selection;
    const current = textRef.current;
    // iOS reports the text the selection belongs to: one about text the field no longer shows (the
    // chip Backspace half-deleted, before the phone's whole edit reached it) is stale.
    const reportedText = (event.nativeEvent as { text?: unknown }).text;
    if (typeof reportedText === 'string' && reportedText !== current.shown) return;
    /*
     * CDXC:SessionChat 2026-11-28 DECISION: User (Q5375): "Hold on phone on the pill shows same options". A long press on
     * a quote pill's chip selects words inside it (the field has no hold of its own to tell us); that selection opens
     * the pill's menu (Go to message, Expand text) instead, and the caret goes after the chip.
     */
    const heldQuote = onHoldQuote !== undefined && selection.end > selection.start
      ? current.chips.find(
          (chip) => chip.reference.kind === 'quote' && chip.start <= selection.start && selection.end <= chip.end,
        )
      : undefined;
    if (heldQuote !== undefined && onHoldQuote !== undefined) {
      const after = { start: heldQuote.end, end: heldQuote.end };
      shownSelection.current = after;
      force(after);
      const inDraft = { start: draftOffset(current, heldQuote.end), end: draftOffset(current, heldQuote.end) };
      draftSelection.current = inDraft;
      input.selected(inDraft);
      onCaret(inDraft.end);
      onHoldQuote(heldQuote.reference);
      return;
    }
    const snapped = snapSelection(current, selection, shownSelection.current);
    const moved = snapped.start !== selection.start || snapped.end !== selection.end;
    const held = hostCaret.current;
    if (held !== null) {
      if (Date.now() >= held.until) hostCaret.current = null;
      else if (selection.start !== held.offset || selection.end !== held.offset) {
        // The field's own report, before it took the caret the host placed (or from the focus, or the new text it
        // was just given): not the user's. The host's caret is set on it again.
        field.current?.setSelection(held.offset, held.offset);
        return;
      } else hostCaret.current = null;
    }
    const waiting = awaited.current;
    if (waiting !== null) {
      const arrived = waiting.selection.start === selection.start && waiting.selection.end === selection.end;
      if (arrived || Date.now() >= waiting.until) awaited.current = null;
      // A report the field sent before it took the phone's caret: snapping it would undo that move.
      else if (moved) return;
    }
    if (forced !== undefined) setForced(undefined);
    shownSelection.current = { start: snapped.start, end: snapped.end };
    if (moved) force(snapped);
    const inDraft = { start: draftOffset(current, snapped.start), end: draftOffset(current, snapped.end) };
    draftSelection.current = inDraft;
    input.selected(inDraft);
    onCaret(inDraft.end);
  };

  // The field's styled text, rebuilt only when the field must change (see the FIX above): the host replaced the text
  // (the field holds other words), a chip came, went or changed its look, an edit cut into a chip, or the theme
  // changed. Typing elsewhere keeps the children the field was last given.
  const look = chipsLook(text, model.uploadTokens);
  const source = fieldSource.current;
  if (
    text.chips.length > 0 &&
    (source === null ||
      pushNext.current ||
      fieldText.current !== text.shown ||
      source.look !== look ||
      source.theme !== P ||
      source.styles !== styles)
  ) {
    const fresh = !pushNext.current;
    pushNext.current = false;
    // A push that may not take (the user typing ahead of it) is pushed once more by the next edit (`onChange`).
    settle.current = fresh ? Date.now() + PUSH_SETTLE_MS : null;
    fieldSource.current = { look, theme: P, styles, children: chipChildren(text, model.uploadTokens, P, styles) };
  } else if (text.chips.length === 0 && source !== null) {
    fieldSource.current = null;
  }
  const children = text.chips.length > 0 ? (fieldSource.current?.children ?? null) : null;

  // The field was handed new styled children (a chip came, went or changed its look: an upload landed): Android
  // applies them as a whole new text, and the field's caret goes where it likes. The caret the field had goes back.
  useLayoutEffect(() => {
    const shown = shownSelection.current;
    if (shown === null || field.current?.isFocused() !== true) return;
    field.current.setSelection(shown.start, shown.end);
  }, [children]);

  // A TextInput wraps its placeholder and cannot truncate it, so the field draws the placeholder's
  // first line itself, cut to one line with an ellipsis, over the empty field: at a large text size
  // the hint shortens instead of wrapping or growing the box (the phone's "Hold the send or mic button for more...").
  const collapsedHint = draft.length === 0 ? (placeholder.split('\n')[0] ?? '') : null;
  const field_ = (
    <GhostexHardwareKeyView enterSends={enterSends} onHardwareSend={onHardwareSend}>
      <GhostexImageIntakeView onImages={onImages}>
        <TextInput
          ref={field}
          accessibilityLabel="Message composer"
          multiline
          scrollEnabled
          {...(children === null ? { value: text.shown } : {})}
          {...(forced !== undefined ? { selection: forced } : {})}
          onChange={onChange}
          onSelectionChange={onSelectionChange}
          onFocus={() => input.focused()}
          onBlur={() => input.blurred()}
          placeholder=""
          placeholderTextColor={P.placeholder}
          keyboardAppearance={P.light ? 'light' : 'dark'}
          autoCapitalize="sentences"
          textAlignVertical="top"
          style={[
            styles.input,
            collapsed ? styles.collapsed : { maxHeight, ...(minHeight !== undefined ? { minHeight } : {}) },
          ]}
          {...TEXT_DROPS}
        >
          {children}
        </TextInput>
      </GhostexImageIntakeView>
    </GhostexHardwareKeyView>
  );
  // The wrapper stays whether or not the hint shows, so typing the first character never remounts the field.
  return (
    <View>
      {field_}
      {collapsedHint !== null ? (
        <Text style={[styles.hint, { color: P.placeholder }]} numberOfLines={1} pointerEvents="none">
          {collapsedHint}
        </Text>
      ) : null}
    </View>
  );
});

/**
 * The field's text as styled children: plain runs, and each chip as desktop draws its pill (`replacements` in
 * apps/desktop/src/app/native_chat/composer_references.rs): its kind's icon, then the label in its kind's ink, no
 * frame and no fill.
 */
function chipChildren(
  text: ChipText,
  uploads: ComposerModelState['uploadTokens'],
  P: ReturnType<typeof useTranscriptTheme>,
  styles: ReturnType<typeof useStyles>,
): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  let plain = '';
  let cursor = 0;
  text.chips.forEach((chip, index) => {
    plain += text.shown.slice(cursor, chip.bodyStart);
    if (plain.length > 0) parts.push(<Text key={`text:${index}`}>{plain}</Text>);
    const tint = P.reference[chip.reference.kind] ?? P.reference.file ?? P.foreground;
    const upload = chipUpload(chip, uploads);
    // CDXC:SessionChat 2026-11-15 DECISION: User: "Also pls make it look like it does on desktop." A reference in the chat box is desktop's pill: its kind's icon (a picture's, `chipIconFont.ts`) and its label in its kind's ink, no tinted box and no heavier weight. Supersedes the tinted run of 2026-11-07; the ink stays the transcript's brighter reference colour the phone's chips took before (theme.ts `reference`). A picture still uploading is the same chip in the muted ink; one whose upload failed is in the error ink until Send uploads it again.
    // CDXC:SessionChat 2026-11-15 DECISION: User, after mentions lost their frame in the chat (CDXC:SessionChat 2026-11-15 on `mention_card` in gx-chat-core): the chat box too, "plain text with the same faint dotted underline ... instead of the framed pill, keeping it one piece for delete and cursor moves". A session's run is the field's own text in the sent name's ink with the faint dotted underline (`dottedUnderline`, Android draws it solid), no fill; the caret still steps over it whole. Supersedes the tinted run of 2026-11-13 (Q3062).
    // CDXC:SessionChat 2026-11-16 DECISION: the user picked the "Soft chip" (on `mention_card` in gx-chat-core): a session's run is the field's own text in medium weight on a faint fill, no underline and no state dot, its no-break edges keeping it clear of the words beside it; the caret still steps over it whole. A field's run cannot round its corners or draw the logo and computer icon, which the sent chip has (SessionPill.tsx). Supersedes the dotted run of 2026-11-15 below.
    const look =
      chip.reference.kind === 'broadcastMask'
        ? { color: P.muted, backgroundColor: P.ink(0.08) }
        : chip.reference.kind === 'session'
          ? { color: P.foreground, fontWeight: '500' as const, backgroundColor: P.ink(0.1) }
          : { color: upload === 'failed' ? P.error : upload === 'uploading' ? P.muted : tint };
    const body = text.shown.slice(chip.bodyStart, chip.bodyEnd);
    const icon = chip.iconAt === null ? -1 : chip.iconAt - chip.bodyStart;
    parts.push(
      <Text key={`chip:${index}`} style={look}>
        {icon < 0 ? (
          body
        ) : (
          <>
            {body.slice(0, icon)}
            <Text style={styles.chipIcon}>{body.slice(icon, icon + 1)}</Text>
            {body.slice(icon + 1)}
          </>
        )}
      </Text>,
    );
    plain = text.shown.slice(chip.bodyEnd, chip.end);
    cursor = chip.end;
  });
  plain += text.shown.slice(cursor);
  if (plain.length > 0) parts.push(<Text key="text:end">{plain}</Text>);
  return parts;
}

const useStyles = themedStyles((P) => ({
  input: {
    color: P.foreground,
    fontSize: 15,
    lineHeight: 21,
    minHeight: 24,
    paddingTop: 2,
    paddingBottom: 2,
    paddingHorizontal: 0,
  },
  // A bit fainter than the theme's placeholder ink (layout A, `placeholder.ts`), so the hint reads as a hint.
  hint: { position: 'absolute', left: 0, right: 0, top: 2, fontSize: 15, lineHeight: 21, opacity: 0.7 },
  collapsed: { height: COLLAPSED_INPUT_HEIGHT, maxHeight: COLLAPSED_INPUT_HEIGHT },
  // The picture glyph sits in its font's 0.6em cell; a size up from the line's 15 brings it near desktop's 1em icon.
  chipIcon: { fontFamily: CHIP_ICON_FAMILY, fontSize: 17 },
}));

/**
 * CDXC:ScreenshotMode 2026-12-16 WHY:
 * React Native's `TextInput` cannot paint separate masks over its own text, so secrets, emails,
 * IPs, and home paths are projected as locked atomic `broadcastMask` chips (`chipText.ts`) that
 * Backspace deletes whole while leaving the underlying draft untouched for agents.
 * SEE-ALSO: src/broadcast/mask.ts (Q29 no-reveal decision).
 */
/** Distinct non-empty strings from `references` that need plain `screenMask`. */
function collectReferenceMaskInputs(references: readonly ComposerReference[]): string[] {
  const seen = new Set<string>();
  const add = (value: string | undefined) => {
    if (value !== undefined && value.length > 0) seen.add(value);
  };
  for (const reference of references) {
    add(reference.label);
    add(reference.pill);
  }
  return [...seen];
}

/** Rust's `screenMask` answer for one draft, and the private-values generation it was made with. */
type DraftMask = { source: string; spans: readonly WasmScreenMaskSpan[]; generation: number };

/** A run of the draft to mask: a Rust span (`replacement` its mask), or a run Rust has not answered for (`pending`). */
type MaskRun = { start: number; end: number; replacement: string; pending?: true };

/** The chat box's Broadcast-mode masks: locked chips among the references, and the display-only veil. */
type ComposerMasks = { references: ComposerReference[]; veil: { start: number; end: number }[] };

/** How long Add to Chat or Reply text waits for Rust's mask before it is drawn with pending dots. */
const REPLACE_MASK_WAIT_MS = 1_500;

/** What a run with no mask from Rust yet draws: dots of about its width, never its words. */
function pendingMask(length: number): string {
  return '•'.repeat(Math.min(Math.max(length, 1), 8));
}

/**
 * The draft's mask runs from Rust's last answer. For the draft it was made from, its spans as they are. For a newer
 * draft (Rust has not answered yet), the spans outside the edit are moved through it, and the edit itself, widened to
 * the whole words it touches and to any span it touches, draws as pending dots until the answer for this draft comes.
 * With no answer of the current generation, the whole draft is pending.
 */
function draftMaskRuns(draft: string, mask: DraftMask | null): MaskRun[] {
  if (draft.length === 0) return [];
  if (mask === null || mask.generation !== wasmMaskGeneration()) {
    return [{ start: 0, end: draft.length, replacement: pendingMask(draft.length), pending: true }];
  }
  const old = mask.source;
  if (old === draft) {
    return mask.spans.map((span) => ({ start: span.start, end: span.end, replacement: wasmSpanReplacement(old, span) }));
  }
  const shortest = Math.min(old.length, draft.length);
  let prefix = 0;
  while (prefix < shortest && old.charCodeAt(prefix) === draft.charCodeAt(prefix)) prefix += 1;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    old.charCodeAt(old.length - 1 - suffix) === draft.charCodeAt(draft.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  const oldEditEnd = old.length - suffix;
  const delta = draft.length - old.length;
  let start = prefix;
  let end = draft.length - suffix;
  while (start > 0 && !/\s/.test(draft[start - 1]!)) start -= 1;
  while (end < draft.length && !/\s/.test(draft[end]!)) end += 1;
  const kept: MaskRun[] = [];
  for (const span of mask.spans) {
    const replacement = wasmSpanReplacement(old, span);
    if (span.end < prefix) kept.push({ start: span.start, end: span.end, replacement });
    else if (span.start > oldEditEnd) kept.push({ start: span.start + delta, end: span.end + delta, replacement });
    else {
      start = Math.min(start, span.start);
      end = Math.max(end, span.end > oldEditEnd ? span.end + delta : draft.length - suffix);
    }
  }
  // A kept span the widened edit now reaches joins it.
  const runs: MaskRun[] = [];
  for (const run of kept.sort((a, b) => a.start - b.start)) {
    if (run.start < end && start < run.end) {
      start = Math.min(start, run.start);
      end = Math.max(end, run.end);
    }
  }
  for (const run of kept) if (run.end <= start || run.start >= end) runs.push(run);
  if (end > start) runs.push({ start, end, replacement: pendingMask(end - start), pending: true });
  return runs.sort((a, b) => a.start - b.start);
}

/**
 * CDXC:ScreenshotMode 2026-12-19 WHY: the TypeScript detector stood in for Rust's mask between keystrokes, so
 * Rust-only kinds (`deploy@buildbox`) showed for a frame, and a pill whose label had no mask yet was left out and its
 * raw text drawn unpilled (phone review 3). Only a page without `screenMask` (`unknownOp`) uses the TypeScript
 * detector now; otherwise anything not yet masked by Rust draws as pending dots.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: a mask that overlapped a pill was dropped, so a draft restored with a picture
 * pill and a private key showed the key until Rust answered (Astra review). Pending runs, and Rust spans that overlap
 * a pill, go to the display-only veil (`veilText`), which dots out everything outside the pills; the other Rust spans
 * stay locked chips.
 */
function withBroadcastMaskReferences(
  draft: string,
  references: readonly ComposerReference[],
  known: KnownMaskValues,
  draftMask: DraftMask | null,
): ComposerMasks {
  const unsupported = isWasmScreenMaskUnsupported();
  const maskPart = (value: string): string =>
    value.length === 0
      ? value
      : unsupported
        ? maskScreenText(value, known)
        : (cachedWasmScreenMask(value)?.text ?? pendingMask(value.length));
  const maskedRefs: ComposerReference[] = [];
  for (const reference of references) {
    const maskedLabel = maskPart(reference.label);
    const maskedPill = typeof reference.pill === 'string' ? maskPart(reference.pill) : undefined;
    if (maskedLabel === reference.label && maskedPill === reference.pill) {
      maskedRefs.push(reference);
    } else {
      maskedRefs.push({
        ...reference,
        label: maskedLabel,
        ...(maskedPill !== undefined ? { pill: maskedPill } : {}),
      });
    }
  }
  const spans: readonly MaskRun[] = unsupported ? findScreenSecretSpans(draft, known) : draftMaskRuns(draft, draftMask);
  const veil: { start: number; end: number }[] = [];
  const pills = [...maskedRefs];
  for (const span of spans) {
    if (span.pending === true || pills.some((ref) => ref.start < span.end && span.start < ref.end)) {
      veil.push({ start: span.start, end: span.end });
      continue;
    }
    maskedRefs.push({
      start: span.start,
      end: span.end,
      kind: 'broadcastMask',
      label: span.replacement,
      path: '',
    });
  }
  return { references: maskedRefs.sort((a, b) => a.start - b.start), veil };
}
