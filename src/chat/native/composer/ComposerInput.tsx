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

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Text,
  View,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
} from 'react-native';

import GhostexHardwareKeyView from '../../../../modules/ghostex-native/src/GhostexHardwareKeyView';
import GhostexImageIntakeView from '../../../../modules/ghostex-native/src/GhostexImageIntakeView';
import { fixedMask, fixedMaskLabel, screenSpans, useScreenKnownValues, type ScreenKnownValue } from '../../../broadcast/screenSpans';
// The field draws the draft it edits and masks it itself (its own Broadcast projection), so it and its runs draw as given.
import { RawText, RawTextInput as TextInput } from '../../../broadcast/rawText';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import type { ComposerModelState } from '../../rust/composer';
import { autoListNewline } from '../../rust/autoList';
import { insertedRun, isLongPaste, LONG_PASTE_BYTES } from '../../rust/longPaste';
import { uploadTokenOfPath, type UploadTokenState } from '../../rust/uploadTokens';
import type { RustChat } from '../../rust/useRustChat';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { createKeyboardTakeOver } from './keyboardTakeOver';
import { CHIP_ICON_FAMILY, CHIP_IMAGE_ICON, useChipIconFont } from './chipIconFont';
import {
  draftOffset,
  editField,
  editShown,
  projectDraft,
  shownOffset,
  snapSelection,
  type Chip,
  type ChipIcons,
  type ChipText,
  type Selection,
  type SnappedSelection,
} from './chipText';
import { diffEdit, type ComposerReference } from './references';

export type ComposerInputHandle = {
  focus(): void;
  /** Focuses the field in the place of another screen's field that had the keyboard. */
  takeKeyboardOver(): void;
  blur(): void;
  /** Types a character at the caret (replacing a selection), as the keyboard would: the picker its key opens follows. */
  insertAtCaret(character: string): void;
};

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

/**
 * On Android the field's line height is set on its styled text piece by piece, never on the field itself, and only on
 * a piece that starts a line: each line of plain text is a piece of its own, and a chip and the rest of its line
 * after it lean on the piece their line starts with (`plainChildren`).
 *
 * CDXC:SessionChat 2026-12-21 WHY:
 * Ghostex #1998 (Android 17, a Galaxy Fold): the app crashed while image pills were moved down a few lines by typing
 * and deleting around them, the caret placed by touch (`IndexOutOfBoundsException` in `Paint.getTextRunCursor` under
 * `TextView.getOffsetForPosition`). React Native gives every piece of a field's styled text its own line-height span,
 * which Android keeps whole when it re-lays text: when a piece that starts mid-line runs on over a line break (as the
 * field gave it after a chip, or as typing grows it), Android re-lays the next line from that piece's start and drops
 * everything before it on that line from its line table (`DynamicLayout.reflow`). The chip's line went blank, taps
 * landed on the wrong line, and later edits on the broken table ended in the crash. With the field's own line height
 * every piece carried one. A piece that starts a line is safe whatever typing adds to it; typing at a line's start,
 * or adding or removing a line break, moves where pieces start, so those edits get the pieces anew (`piecesStale`),
 * which also gives a new line its height. The iPhone lays its text out another way and keeps the field's line height.
 */
const PIECE_LINES = Platform.OS === 'android';

/** Whether `at` is where a line of `shown` starts. */
function startsLine(shown: string, at: number): boolean {
  return at === 0 || shown[at - 1] === '\n';
}

/**
 * Whether the field's edit from `text` to `next` leaves its pieces to be given anew (`PIECE_LINES`): it added or
 * removed a line break, or typed at the start of a line.
 */
function piecesStale(text: ChipText, next: string): boolean {
  const edit = diffEdit(text.shown, next);
  if (edit.inserted.includes('\n') || text.shown.slice(edit.start, edit.removedEnd).includes('\n')) return true;
  return edit.inserted.length > 0 && edit.start > 0 && startsLine(next, edit.start);
}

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
    maxHeight: number;
    /** The expanded box (More actions' Expand): the field stands this tall even when the draft is short. */
    minHeight?: number;
    /** Room kept free right of the text, inside the field, so its scroll bar stays at the field's edge. */
    rightRoom: number;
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
    onPrivatePaste?: (text: string) => boolean;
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
    maxHeight,
    minHeight,
    rightRoom,
    onTextChange,
    onCaret,
    onImages,
    enterSends = true,
    onHardwareSend,
    autoList = false,
    onHoldQuote,
    onPrivatePaste,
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
    broadcast: boolean;
    theme: ReturnType<typeof useTranscriptTheme>;
    styles: ReturnType<typeof useStyles>;
    children: React.ReactNode[];
  } | null>(null);
  /** The field must get its text again at the next render: an edit cut into a chip, or one may have missed a push. */
  const pushNext = useRef(false);
  /** The field must get its pieces anew at the next render (`piecesStale`); the next edit pushes once more. */
  const repiece = useRef(false);
  /** Until when an edit may mean the field missed the text it was last given. */
  const settle = useRef<number | null>(null);
  /**
   * Broadcast mode: the text the field last reported (its own edit, or the text iOS said it holds), and the count of
   * styled texts given to it. Each edit is read against this text or the projection given after it (`editField`).
   *
   * CDXC:ScreenshotMode 2026-12-17 WHY:
   * A masked value's chip can swallow the character typed after it (`deploy@a` + `b` is still one `•••@•••`), so the
   * field is given text equal to what it was given before, and React Native applies a TextInput's styled children
   * only when their text or attributes differ (`updateStateIfNeeded`, `isContentEqual`): the `b` stayed on screen
   * outside the chip. Each push alternates an attribute nothing draws (the decoration colour with no line), so every
   * push reaches the field.
   */
  const fieldReported = useRef<string | null>(null);
  /** `fieldReported` as a projection of the draft, when the edit that made it was not rewritten. */
  const fieldModel = useRef<ChipText | null>(null);
  const pushGeneration = useRef(0);

  const [takeOver] = useState(createKeyboardTakeOver);
  useEffect(() => takeOver.stop, [takeOver]);

  useImperativeHandle(ref, () => ({
    focus: () => field.current?.focus(),
    takeKeyboardOver: () => takeOver.start(() => field.current),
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
      if (!takeOver.closing() && field.current?.isFocused() === true) field.current.blur();
    });
    return () => subscription.remove();
  }, [takeOver]);

  const live = parsedFor === draft ? references : parse(draft);
  const broadcastMode = useBroadcastMode();
  // A report from before Broadcast mode turned on or off describes a field drawn the other way: edits made meanwhile
  // never updated it, so it is dropped (CodeRabbit review).
  const reportedIn = useRef(broadcastMode);
  if (reportedIn.current !== broadcastMode) {
    reportedIn.current = broadcastMode;
    fieldReported.current = null;
    fieldModel.current = null;
  }
  const knownMaskValues = useScreenKnownValues();
  const shownReferences = useMemo(
    () => (broadcastMode ? withBroadcastMasks(draft, live, knownMaskValues) : live),
    [broadcastMode, draft, live, knownMaskValues],
  );
  const icons = useChipIconFont() ? ICONS : NO_ICONS;
  const text = useMemo(() => projectDraft(draft, shownReferences, icons), [draft, shownReferences, icons]);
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

  // The host replaced the text (a send, a pick, a restore): show it.
  useEffect(() => {
    if (model.replaceSequence === seenSequence.current) return;
    seenSequence.current = model.replaceSequence;
    // What the field reported was about the text replaced: the next edit is read against the new one (a paste after
    // a send lost the words the sent draft had in common with it, CodeRabbit review).
    fieldReported.current = null;
    fieldModel.current = null;
    const before = textRef.current.draft;
    setDraft(model.text);
    onTextChange(model.text);
    if (model.caret !== null) {
      draftSelection.current = { start: model.caret, end: model.caret };
      caretRequested.current = true;
    } else {
      // The host changed text around the caret and left it (an upload landed): it keeps its place in the text.
      const edit = diffEdit(before, model.text);
      const shift = edit.inserted.length - (edit.removedEnd - edit.start);
      const keep = (offset: number): number =>
        offset <= edit.start ? offset : offset >= edit.removedEnd ? offset + shift : edit.start + edit.inserted.length;
      draftSelection.current = { start: keep(draftSelection.current.start), end: keep(draftSelection.current.end) };
    }
  }, [model.replaceSequence, model.text, model.caret, onTextChange]);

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

  const onChangeText = (next: string, reportedCaret: number | null): void => {
    const before = textRef.current;
    // Broadcast mode: a change event is the user's edit (React Native sends none for an unchanged text), even one that
    // reads as the projection given since or as the text the field reported before (`editField`).
    const reported = broadcastMode ? (fieldReported.current ?? before.shown) : before.shown;
    if (next === before.shown && reported === next) return;
    // Take an entire inserted key before any draft event, chip edit or file upload.
    if (onPrivatePaste && next.length >= 14) {
      const selection = shownSelection.current;
      const runFrom = (held: string): string =>
        (selection &&
        next.startsWith(held.slice(0, selection.start)) &&
        next.endsWith(held.slice(selection.end))
          ? next.slice(selection.start, next.length - (held.length - selection.end))
          : insertedRun(held, next)?.inserted) ?? '';
      let run = runFrom(before.shown);
      // Broadcast mode: the field may still hold the text it reported last; the smaller edit is the one made (`editField`).
      if (reported !== before.shown) {
        const other = runFrom(reported);
        if (other.length < run.length) run = other;
      }
      if (run && onPrivatePaste(run)) {
        if (broadcastMode) {
          // Until the push lands the field holds the key: an edit typed before then is read against it, not into the draft.
          fieldReported.current = next;
          fieldModel.current = null;
        }
        pushNext.current = true;
        force(selection ?? { start: before.shown.length, end: before.shown.length });
        return;
      }
    }
    // The user typed: the caret is theirs now.
    hostCaret.current = null;
    caretRequested.current = false;
    if (PIECE_LINES && before.chips.length > 0 && piecesStale(before, next)) repiece.current = true;
    // Key repeats (a held Backspace) arrive before the next render: each is diffed against the
    // text the last one left.
    const result = broadcastMode
      ? editField(before, reported, fieldModel.current, next, reportedCaret)
      : editShown(before, next);
    if (broadcastMode) {
      fieldReported.current = next;
      fieldModel.current = result.text.shown === next ? result.text : null;
    }
    // Broadcast mode: what the field holds now is `next`, so a projection that reads otherwise is pushed to it.
    const rewritten = broadcastMode ? result.text.shown !== next : result.rewritten;
    // Auto List: the edit added one line break at the caret on a list item, so the next item's marker follows it (or
    // an empty item's marker goes). The field holds the plain break until the new text is pushed to it.
    const listEdit = autoList ? listEditFor(before.draft, result.text.draft, result.draftCaret) : null;
    if (listEdit !== null) {
      textRef.current = result.text;
      fieldText.current = broadcastMode ? next : result.text.shown;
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
    fieldText.current = broadcastMode ? next : result.text.shown;
    const caret = { start: result.caret, end: result.caret };
    const caretInDraft = { start: result.draftCaret, end: result.draftCaret };
    draftSelection.current = caretInDraft;
    shownSelection.current = caret;
    if (rewritten) {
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
    if (broadcastMode && typeof reportedText === 'string' && reportedText !== fieldReported.current) {
      fieldReported.current = reportedText;
      fieldModel.current = reportedText === current.shown ? current : null;
    }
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
      repiece.current ||
      fieldText.current !== text.shown ||
      source.look !== look ||
      source.broadcast !== broadcastMode ||
      source.theme !== P ||
      source.styles !== styles)
  ) {
    const fresh = !pushNext.current || repiece.current;
    pushNext.current = false;
    repiece.current = false;
    // A push that may not take (the user typing ahead of it) is pushed once more by the next edit (`onChangeText`).
    settle.current = fresh ? Date.now() + PUSH_SETTLE_MS : null;
    const built = chipChildren(text, model.uploadTokens, P, styles);
    pushGeneration.current += 1;
    // Broadcast mode: every push reaches the field, even one equal to the last (see `fieldReported`).
    const children = broadcastMode
      ? [
          <RawText key="push" style={{ textDecorationColor: pushGeneration.current % 2 === 0 ? UNDRAWN_A : UNDRAWN_B }}>
            {built}
          </RawText>,
        ]
      : built;
    fieldSource.current = { look, broadcast: broadcastMode, theme: P, styles, children };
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
  const firstHintLine = draft.length === 0 ? (placeholder.split('\n')[0] ?? '') : null;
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
          onChange={(event) => onChangeText(event.nativeEvent.text, changeCaret(event))}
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
            PIECE_LINES && children !== null ? null : styles.line,
            { maxHeight, paddingRight: rightRoom, ...(minHeight !== undefined ? { minHeight } : {}) },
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
      {firstHintLine !== null ? (
        <Text style={[styles.hint, { color: P.placeholder, right: rightRoom }]} numberOfLines={1} pointerEvents="none">
          {firstHintLine}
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
  const line = PIECE_LINES ? styles.line : undefined;
  let from = 0;
  text.chips.forEach((chip, index) => {
    if (chip.bodyStart > from) parts.push(...plainChildren(text, from, chip.bodyStart, `text:${index}`, line));
    const tint = P.reference[chip.reference.kind] ?? P.reference.file ?? P.foreground;
    const upload = chipUpload(chip, uploads);
    // CDXC:SessionChat 2026-11-15 DECISION: User: "Also pls make it look like it does on desktop." A reference in the chat box is desktop's pill: its kind's icon (a picture's, `chipIconFont.ts`) and its label in its kind's ink, no tinted box and no heavier weight. Supersedes the tinted run of 2026-11-07; the ink stays the transcript's brighter reference colour the phone's chips took before (theme.ts `reference`). A picture still uploading is the same chip in the muted ink; one whose upload failed is in the error ink until Send uploads it again.
    // CDXC:SessionChat 2026-11-15 DECISION: User, after mentions lost their frame in the chat (CDXC:SessionChat 2026-11-15 on `mention_card` in gx-chat-core): the chat box too, "plain text with the same faint dotted underline ... instead of the framed pill, keeping it one piece for delete and cursor moves". A session's run is the field's own text in the sent name's ink with the faint dotted underline (`dottedUnderline`, Android draws it solid), no fill; the caret still steps over it whole. Supersedes the tinted run of 2026-11-13 (Q3062).
    // CDXC:SessionChat 2026-11-16 DECISION: the user picked the "Soft chip" (on `mention_card` in gx-chat-core): a session's run is the field's own text in medium weight on a faint fill, no underline and no state dot, its no-break edges keeping it clear of the words beside it; the caret still steps over it whole. A field's run cannot round its corners or draw the logo and computer icon, which the sent chip has (SessionPill.tsx). Supersedes the dotted run of 2026-11-15 below.
    // A Broadcast mode mask is drawn in the muted ink, as desktop draws it (`replacements`, BROADCAST_MASK_KIND).
    const look =
      chip.reference.kind === BROADCAST_MASK_KIND
        ? { color: P.muted }
        : chip.reference.kind === 'session'
          ? { color: P.foreground, fontWeight: '500' as const, backgroundColor: P.ink(0.1) }
          : { color: upload === 'failed' ? P.error : upload === 'uploading' ? P.muted : tint };
    const body = text.shown.slice(chip.bodyStart, chip.bodyEnd);
    const icon = chip.iconAt === null ? -1 : chip.iconAt - chip.bodyStart;
    parts.push(
      <RawText
        key={`chip:${index}`}
        // Only a chip without edges (a secret's) can start a line, and it has no icon: one piece.
        style={line !== undefined && startsLine(text.shown, chip.bodyStart) ? [look, line] : look}
      >
        {icon < 0 ? (
          body
        ) : (
          <>
            {body.slice(0, icon)}
            <RawText style={styles.chipIcon}>{body.slice(icon, icon + 1)}</RawText>
            {body.slice(icon + 1)}
          </>
        )}
      </RawText>,
    );
    from = chip.bodyEnd;
  });
  if (text.shown.length > from) parts.push(...plainChildren(text, from, text.shown.length, 'text:end', line));
  return parts;
}

/**
 * The field's plain text in `[start, end)` as children. On Android (`PIECE_LINES`) each line is a piece ending with its
 * line break, in the line height when it starts the line (not after a chip).
 */
function plainChildren(
  text: ChipText,
  start: number,
  end: number,
  key: string,
  line: ReturnType<typeof useStyles>['line'] | undefined,
): React.ReactNode[] {
  if (line === undefined) return [<RawText key={key}>{text.shown.slice(start, end)}</RawText>];
  const parts: React.ReactNode[] = [];
  for (let from = start; from < end; ) {
    const lineBreak = text.shown.indexOf('\n', from);
    const to = lineBreak >= 0 && lineBreak < end ? lineBreak + 1 : end;
    parts.push(
      <RawText key={`${key}:${parts.length}`} style={startsLine(text.shown, from) ? line : undefined}>
        {text.shown.slice(from, to)}
      </RawText>,
    );
    from = to;
  }
  return parts;
}

const useStyles = themedStyles((P) => ({
  input: {
    color: P.foreground,
    fontSize: 15,
    minHeight: 24,
    paddingTop: 2,
    paddingBottom: 2,
    paddingLeft: 0,
  },
  // The field's line height: on the field itself, or on Android with chips on each piece of its text (`PIECE_LINES`).
  line: { lineHeight: 21 },
  // A bit fainter than the theme's placeholder ink (layout A, `placeholder.ts`), so the hint reads as a hint.
  hint: { position: 'absolute', left: 0, right: 0, top: 2, fontSize: 15, lineHeight: 21, opacity: 0.7 },
  // The picture glyph sits in its font's 0.6em cell; a size up from the line's 15 brings it near desktop's 1em icon.
  chipIcon: { fontFamily: CHIP_ICON_FAMILY, fontSize: 17 },
}));

/** The kind of a Broadcast mode mask over a key, email or other private value in the chat box (desktop's kind). */
const BROADCAST_MASK_KIND = 'broadcastMask';

/**
 * `references` with a Broadcast mode mask over each key, email, IP, `user@host` or private value in the draft that no
 * pill already stands for, as desktop's `broadcast_masks` (apps/desktop/src/app/native_chat/composer_references.rs),
 * and each pill's own words masked the same way. A mask is a chip like a pill: the draft keeps the real text, which
 * Send sends; the caret steps over the chip and Backspace removes it whole; it never opens.
 *
 * CDXC:ScreenshotMode 2026-12-17 DECISION: OrcDev: "yes, match desktop. Hide keys and emails typed in the phone chat
 * box the same way the desktop does." Found on each edit by the desktop's own rules (`screenSpans.ts`, a port of
 * `screen_spans`), never by waiting on the chat core. OrcDev, 2026-12-17: "keep copying the dots, and ship it over the
 * air. No native change and no new app build." Copy and Cut copy the chip's masked text, as they copy a pill's label;
 * that is final. A pasted value shows as typed until this render masks it: a React Native `TextInput` gives no hook
 * before the paste is drawn.
 */
function withBroadcastMasks(
  draft: string,
  references: readonly ComposerReference[],
  known: readonly ScreenKnownValue[],
): readonly ComposerReference[] {
  const pills = references.map((reference) => {
    // Found in the whole label: the core's pill text is shortened, and a shortened key no longer reads as one.
    const label = fixedMaskLabel(reference.label, known);
    if (label !== null) return { ...reference, label, pill: undefined };
    const pill = typeof reference.pill === 'string' ? fixedMaskLabel(reference.pill, known) : null;
    return pill === null ? reference : { ...reference, pill };
  });
  // A value running into a pill (`password=abc123[1](https://a.b)`) is masked up to the pill and after it, never
  // dropped: a piece cut from its value is drawn as plain dots (Astra twelfth check; desktop skips the whole value).
  const masks: ComposerReference[] = [];
  const ordered = [...references].sort((x, y) => x.start - y.start);
  for (const span of screenSpans(draft, known)) {
    let from = span.start;
    const pieces: [number, number][] = [];
    for (const reference of ordered) {
      if (reference.end <= from || reference.start >= span.end) continue;
      if (reference.start > from) pieces.push([from, reference.start]);
      from = Math.max(from, reference.end);
    }
    if (from < span.end) pieces.push([from, span.end]);
    for (const [start, end] of pieces) {
      const whole = start === span.start && end === span.end;
      masks.push({
        start,
        end,
        kind: BROADCAST_MASK_KIND,
        label: whole ? fixedMask(draft.slice(start, end), span) : '••••••••',
        path: '',
      });
    }
  }
  if (masks.length === 0) return pills;
  return [...pills, ...masks].sort((a, b) => a.start - b.start);
}

/** Two decoration colours that draw nothing (the field has no underline): a push's marker (`pushGeneration`). */
const UNDRAWN_A = 'rgba(0,0,0,0)';
const UNDRAWN_B = 'rgba(255,255,255,0)';

/** The caret a change event reports (the edit ends there), when it is one. */
function changeCaret(event: { nativeEvent: { selection?: { start: number; end: number } } }): number | null {
  const selection = event.nativeEvent.selection;
  return selection !== undefined && selection.start === selection.end ? selection.end : null;
}
