/**
 * A question form an agent wrote as a ```questions block, drawn where the block sits in its reply:
 * every question at once, choices picked with a tap, a note or text box per question, and one Send
 * button. The rules (picks, Other, what is sent, the answered state) are the chat core's
 * (`questionForms`, packages/gx-chat-core/src/questions/forms.rs); this file only lays them out.
 *
 * CDXC:SessionChat 2026-10-11 SEE-ALSO:
 * Desktop draws the same form in apps/desktop/src/app/native_chat/question_form.rs; the grammar is
 * packages/gx-chat-core/src/transcript/question_forms.rs. Change them together.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import * as Clipboard from 'expo-clipboard';
import {
  Pressable,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputChangeEvent,
  type TextStyle,
} from 'react-native';

import type { Json } from '../../rust/document';
import { useChatSessionId, useOptionalNativeChatUi, useTranscriptEnv, useTranscriptFlags } from './context';
import { useRevealFocusedField } from './fieldReveal';
import { useAnswerGuard } from '../cards/AnswerGuard';
import { useEchoedText } from '../cards/useEchoedText';
import { ErrorLine } from '../cards/ErrorLine';
import { CardMoreMenu, referenceRows, snoozeRow } from '../cards/CardMoreMenu';
import { MenuSheet, type MenuRow } from '../composer/MenuSheet';
import { questionLink } from '../referenceLabel';
import { AskCard, AskHead, AskOption, PrimaryButton, SoftButton, answeredColor, askColor } from '../cards/askCard';
import { arr, obj, str, type JsonRecord } from './json';
import { SingleLinePill, SingleLineTile } from './singleLineCard';
import { MONO_FONT, useTranscriptTheme } from './theme';
import { LinkWords } from './LinkWords';
import { QuestionFlashFrame, useQuestionAnchor } from './OpenQuestions';
import GhostexImageIntakeView from '../../../../modules/ghostex-native/src/GhostexImageIntakeView';
import type { DrawnBox } from '../composer/dictationTarget';
import { Glyph as ComposerGlyph } from '../composer/icons';
import {
  AddPicturesButton,
  AnswerPictureTiles,
  useAnswerPictures,
  useFormPicturesReport,
  useFormPicturesSaving,
} from '../composer/answerPictures';
import { answerOffset, answerWords, withWords, wordsOffset } from '../composer/answerText';
import { imagesFromIntake } from '../composer/imageIntake';

/** The document's `questionForms`, by form id. */
const FormsContext = createContext<{ [id: string]: Json }>({});
export const QuestionFormsProvider = FormsContext.Provider;

/** One form's state from the document's `questionForms` (a one-click question's too, `InlineAnswers.tsx`). */
export function useQuestionFormState(id: string): JsonRecord | null {
  return obj(useContext(FormsContext)[id]);
}

/** What the footer says about the questions left blank, behind the (i) icon; desktop `SKIPPED_HINT` (ask_card.rs) says the same. */
const SKIPPED_HINT = 'Questions you leave blank are sent as skipped.';

/** The (i) icon's width (`styles.info`). */
const INFO_ICON_ROOM = 20;

import { InfoHint } from './InfoHint';
import { chatTextSheet } from './chatText';
import { useWasmMaskedText } from '../../../broadcast/wasmMask';

export { InfoHint };

/**
 * The footer's leftover room, where the (i) icon sits. The buttons take their size first; when less than the icon's
 * width is left the icon goes, so the buttons stay on one line whatever the phone's width (it wraps only when the
 * buttons alone do not fit, as with the large-text setting).
 */
function InfoSlot() {
  const [room, setRoom] = useState<number | null>(null);
  return (
    <View style={styles.status} onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      {room !== null && room >= INFO_ICON_ROOM ? <InfoHint hint={SKIPPED_HINT} /> : null}
    </View>
  );
}

function letter(index: number): string {
  return index < 26 ? String.fromCharCode(97 + index) : String(index + 1);
}

/** The form's own notes box's hint; desktop (question_form.rs) says the same. */
const NOTES_PLACEHOLDER = 'Anything else? (optional)';

function placeholder(question: JsonRecord | null, hasPick: boolean): string {
  if (question?.text === true) return str(question, 'placeholder') || 'Your answer (optional)';
  return hasPick ? 'Add a note (optional)' : 'Or type your own answer';
}

/** The form, outlined for a moment when the Previous question pill or a Q-tag link lands on it. */
export function QuestionForm({ id, source }: { id: string; source: string }) {
  const { theme } = useTranscriptEnv();
  const { answersBelow } = useTranscriptFlags();
  const state = useQuestionFormState(id);
  // Asked by a work item too: drawn once, as its ask card (gx-chat-core work_cards/cache.rs `card_tags`).
  if (state?.coveredByCard === true) return null;
  // Answered, with the reader's answers card right under it, which names it (Q2995, desktop
  // `answers_right_below`).
  if (state?.state === 'answered' && answersBelow.has(id)) return null;
  return (
    <QuestionFlashFrame target={id} light={theme.light}>
      <QuestionFormCard id={id} source={source} inTranscript />
    </QuestionFlashFrame>
  );
}

/**
 * The form's card; the Resources sheet draws it too (`ResourceSheet.tsx`). In the transcript
 * (`inTranscript`) a form the core marks `asCard` is one line that opens it in that sheet.
 */
export function QuestionFormCard({
  id,
  source,
  inTranscript = false,
}: {
  id: string;
  source: string;
  inTranscript?: boolean;
}) {
  const { theme, dispatch } = useTranscriptEnv();
  const form = obj(useContext(FormsContext)[id]);
  // What an open form sends. Send's own words are left out: they change with what is picked, under a finger too.
  const guard = useAnswerGuard(JSON.stringify([id, str(form, 'core')]), str(form, 'state') === 'open' ? ['Send'] : []);
  // Send waits for a picture still being saved, so the answers never go without it.
  const picturesSaving = useFormPicturesSaving(id);
  if (form === null) {
    return <Text style={[styles.source, { color: theme.cardMuted }]}>{source}</Text>;
  }
  const phase = str(form, 'state');
  const enabled = phase === 'open';
  // Put off For later (gx-chat-core `questions/later.rs`): grey instead of the pink Waiting, and
  // still answerable; desktop question_form.rs.
  const later = form.later === true;
  // Removed without an answer (gx-chat-core `questions/later.rs`): it opens to be read, takes no answer.
  // Withdrawn by the agent (the Resources sheet shows it): the same, read-only look.
  const withdrawn = phase === 'withdrawn';
  const canceled = phase === 'canceled' || withdrawn;
  const error = str(form, 'error');
  const questions = arr(form.questions);
  // The form's state is a pill on the right, as "Answered" is once it folds (desktop question_form.rs).
  const detail =
    error.length > 0
      ? 'These questions could not be shown'
      : questions.length === 1
        ? '1 question'
        : `${questions.length} questions`;
  const state =
    error.length > 0 ? (
      <SingleLinePill label="Not shown" color={theme.error} />
    ) : (
      <SingleLinePill
        {...(phase === 'sending' ? {} : { icon: canceled ? ('x' as const) : ('clock' as const) })}
        label={
          phase === 'sending'
            ? 'Sending…'
            : phase === 'queued'
              ? 'Queued'
              : canceled
                ? withdrawn
                  ? 'Withdrawn'
                  : 'Canceled'
                : later
                  ? 'For later'
                  : 'Waiting'
        }
        color={later || canceled ? theme.muted : askColor(theme.light)}
      />
    );
  // In the chat a form waiting on the reader is a card that opens it floating above the chat, as
  // its Inbox row's Answer does (gx-chat-core `asCard`, the SessionChat 2026-12-10 DECISION in
  // questions/forms.rs; desktop question_form.rs `form_card`).
  if (inTranscript && form.asCard === true && error.length === 0) {
    return (
      <AskCard
        singleLine
        head={
          <AskHead
            singleLine
            title={str(form, 'title') || 'Ghostex form'}
            detail={detail}
            trailing={state}
            accessibilityLabel="Open the questions"
            onPress={() => dispatch({ type: 'openResource', id })}
          />
        }
      />
    );
  }
  const drafts = arr(form.drafts);
  // The core that holds the form's drafts, and how many dictations it typed into each box
  // (`core` and `dictated` in the core's form document; 0 for a box that took none).
  const core = str(form, 'core');
  const dictated = obj(form.dictated);
  const revOf = (slot: number | 'notes'): number => {
    const rev = dictated?.[String(slot)];
    return typeof rev === 'number' ? rev : 0;
  };
  // A box's field belongs to its form and question, as one core holds them: this card is drawn for
  // another form when the transcript changes above it or the Resources sheet opens another one,
  // and a core that started again restored the drafts without what the old one had not saved. A
  // field kept across either would report edits of a text the box's draft is not (`FormBox`).
  const questionViews = questions.map((question, index) => (
    <View
      key={`${core}:${id}:${index}`}
      style={index > 0 ? [styles.later, { borderTopColor: theme.ink(0.06) }] : undefined}
    >
      <FormQuestion
        formId={id}
        index={index}
        question={obj(question)}
        draft={obj(drafts[index])}
        core={core}
        rev={revOf(index)}
        enabled={enabled}
        answered={phase === 'answered'}
      />
    </View>
  ));
  // The form's own notes box under the last question (the SessionChat 2026-10-14 DECISION in
  // packages/gx-chat-core/src/questions/forms.rs).
  const notes = str(form, 'notes');
  const body =
    form.takesNotes === true && (enabled || notes.trim().length > 0) ? (
      <>
        {questionViews}
        <View key={`${core}:${id}:notes`} style={[styles.later, { borderTopColor: theme.ink(0.06) }]}>
          <FormNotes formId={id} notes={notes} core={core} rev={revOf('notes')} enabled={enabled} />
        </View>
      </>
    ) : (
      questionViews
    );
  // An answered form is one line that opens the read-only form and closes it again; the core says
  // which (`collapsed`, the SessionChat 2026-10-12 DECISION in packages/gx-chat-core/src/questions/forms.rs).
  if (phase === 'answered' && error.length === 0) {
    const open = form.collapsed !== true;
    return (
      <AskCard
        singleLine
        head={
          <AskHead
            singleLine
            title={str(form, 'title') || 'Ghostex form'}
            trailing={<SingleLinePill icon="check" label="Answered" color={answeredColor(theme.light)} />}
            accessibilityLabel={open ? 'Hide the questions' : 'Show the questions'}
            onPress={() => dispatch({ type: 'formToggle', form: id })}
          />
        }
      >
        {open ? body : null}
      </AskCard>
    );
  }
  const head = (
    <AskHead
      lead={<SingleLineTile glyph="checklist" ring={theme.cardPanel} />}
      title={str(form, 'title') || 'Ghostex form'}
      detail={detail}
      trailing={state}
    />
  );
  if (error.length > 0) {
    return (
      <AskCard head={head}>
        <View style={styles.errorBody}>
          <ErrorLine message={`These questions couldn't be shown: ${error}`} />
          {form.resent === true ? (
            // Desktop question_form.rs RESENT_NOTE: gxserver asked the agent to send them again.
            <Text style={[styles.detail, { color: theme.cardMuted }]}>
              Ghostex asked the agent to send these questions again.
            </Text>
          ) : null}
          <Text style={[styles.source, { color: theme.cardMuted }]}>{source}</Text>
        </View>
      </AskCard>
    );
  }
  const canSend = form.canSend === true;
  const sendError = str(form, 'sendError');
  const status =
    phase === 'answered'
      ? 'Sent to the agent.'
      : phase === 'queued'
        ? 'Queued: it goes to the agent after this turn ends.'
        : phase === 'sending'
          ? form.reconnecting === true
            ? "Reconnecting to Ghostex… your answers go out as soon as it's back."
            : 'Sending…'
          : canceled
            ? withdrawn
              ? 'Withdrawn: no answer needed.'
              : 'Canceled: it takes no answer.'
            : sendError.length > 0
              ? sendError
              : '';
  const sendLabel = phase === 'answered' ? 'Sent' : phase === 'queued' ? 'Queued' : str(form, 'submit');
  const footer = (
    <>
      {status.length > 0 ? (
        <Text style={[styles.status, { color: enabled && sendError.length > 0 ? theme.error : theme.muted }]}>
          {status}
        </Text>
      ) : (
        // Nothing to report: the (i) icon holds the sentence about blank questions, in the status' place.
        <InfoSlot />
      )}
      {enabled ? (
        // Snooze (a clock under ⋯, `cards/CardMoreMenu.tsx`).
        <CardMoreMenu rows={[snoozeRow(id)]} dispatch={dispatch} color={theme.foreground} />
      ) : null}
      {enabled ? (
        <SoftButton
          tight
          label={later ? 'Back to unanswered' : 'For later'}
          onPress={() => dispatch({ type: 'questionForLater', id, later: !later })}
        />
      ) : null}
      {canceled ? null : (
        <PrimaryButton
          tight
          label={sendLabel}
          disabled={!canSend || picturesSaving}
          onPress={guard.press(() => dispatch({ type: 'formSend', form: id }))}
        />
      )}
    </>
  );
  return (
    <AskCard head={head} footer={footer} tightFooter>
      {body}
    </AskCard>
  );
}

function FormNotes({
  formId,
  notes,
  core,
  rev,
  enabled,
}: {
  formId: string;
  notes: string;
  core: string;
  rev: number;
  enabled: boolean;
}) {
  const { theme, dispatch } = useTranscriptEnv();
  const edit = useRef<BoxEdit>({ core, rev, caret: notes.length });
  const report = useCallback(
    (text: string) => dispatch({ type: 'formNotes', form: formId, text, ...edit.current }),
    [dispatch, formId],
  );
  const [text, setText, expect, adopt] = useEchoedText(`${formId}:notes`, notes, report);
  const reveal = useRevealFocusedField();
  if (!enabled) {
    return <SentWords text={notes} lead="Notes: " />;
  }
  return (
    <FormBox
      formId={formId}
      slot="notes"
      text={text}
      setText={setText}
      core={core}
      rev={rev}
      edit={edit}
      expect={expect}
      adopt={adopt}
    >
      {(box) => (
        <TextInput
          multiline
          value={box.value}
          placeholder={NOTES_PLACEHOLDER}
          placeholderTextColor={theme.placeholder}
          accessibilityLabel="Notes"
          onFocus={() => {
            reveal();
            box.onFocus();
          }}
          onBlur={box.onBlur}
          onContentSizeChange={reveal}
          onChange={box.onChange}
          onSelectionChange={box.onSelectionChange}
          {...box.placed}
          style={[
            styles.input,
            {
              color: theme.foreground,
              borderColor: theme.inputBorder,
              backgroundColor: theme.light ? theme.background : theme.cardRow,
            },
            box.dictatedInto,
          ]}
        />
      )}
    </FormBox>
  );
}

/**
 * What a box's edit says besides its text (`formText`, `formNotes`): the draft the copy showed
 * before it, by the core that holds it (`core`) and the dictations it had (`rev`), and where the
 * copy's caret is after it. The core uses them to keep a dictation this copy had not shown yet,
 * and to refuse an edit of a draft it does not hold (`edited` in gx-chat-core's
 * questions/dictation.rs).
 */
type BoxEdit = { core: string; rev: number; caret: number };

/**
 * What a form box's `TextInput` gets from its `FormBox`: where to report its edits, its caret and
 * taking or losing the keyboard, the caret to show after a text the field did not type (spread it:
 * it is there for one render only), and the style that marks it while a running dictation will
 * type into it.
 */
type FormBoxInput = {
  /** The words the field shows; the pictures are tiles under it. */
  value: string;
  onChange: (event: TextInputChangeEvent) => void;
  onSelectionChange: (event: { nativeEvent: { selection: { start: number; end: number } } }) => void;
  onFocus: () => void;
  onBlur: () => void;
  placed: { selection: { start: number; end: number } } | null;
  dictatedInto: TextStyle | null;
};

/**
 * What the microphone in a box says while a dictation will type there; desktop (`note_box` in
 * question_form.rs) says the same, and why the mark sits inside the box instead of under it.
 */
const DICTATED_INTO = 'Your dictation goes here';
const DICTATED_INTO_GLYPH = 13;

/** `useSyncExternalStore`'s subscribe for a box outside a chat screen, where no Dictate types. */
const neverChanges = (): (() => void) => () => undefined;

/**
 * A form's note or text box, with the photo button beside it (`composer/answerPictures.tsx`). It also
 * takes an image the keyboard inserts or the long-press Paste puts in (`GhostexImageIntakeView`,
 * Android), the composer's own intake: a picture is uploaded like an attached
 * photo and written into the box as the composer's `[Image #N](path)` reference, numbered on from the
 * form's other boxes (gx-chat-core `insert_answer_attachments`), so the answers carry it. The field
 * shows the words alone and the pictures as tiles under it (`composer/answerText.ts`): `text` and
 * everything told to the core is the whole answer, the field's own text and `selection` are its words.
 *
 * CDXC:Clipboard 2026-11-02 SEE-ALSO: the user's DECISION on pasting images into question notes is in apps/desktop/src/app/native_chat/form_attachments.rs.
 */
function FormBox({
  formId,
  slot,
  text,
  setText,
  core,
  rev,
  edit,
  expect,
  adopt,
  children,
}: {
  formId: string;
  slot: number | 'notes';
  text: string;
  setText: (text: string) => void;
  /** The core that holds the box's draft (the form's `core`); a field is made for one. */
  core: string;
  /** How many dictations the box's draft holds in the document (the form's `dictated`). */
  rev: number;
  /** What the box's next report says besides its text (`BoxEdit`). */
  edit: { current: BoxEdit };
  /** `useEchoedText`'s third and fourth answers: a text of the core's to let pass, or to take. */
  expect: (value: string) => void;
  adopt: (value: string) => void;
  children: (box: FormBoxInput) => ReactNode;
}) {
  const { theme, uploadFiles, queryAsync } = useTranscriptEnv();
  const forms = useContext(FormsContext);
  const textRef = useRef(text);
  textRef.current = text;
  const setTextRef = useRef(setText);
  setTextRef.current = setText;
  const expectRef = useRef(expect);
  expectRef.current = expect;
  const adoptRef = useRef(adopt);
  adoptRef.current = adopt;
  /** How many dictations the text this copy shows holds; the document's when the text is from it. */
  const shownRev = useRef(rev);
  const documentRev = useRef(rev);
  documentRev.current = rev;
  edit.current.rev = shownRev.current;
  /** In the words the field shows. */
  const selection = useRef<{ start: number; end: number } | null>(null);
  /**
   * The text the field is about to be handed without having typed it (`hand`): where its caret
   * belongs. Null when the next such text is the document's, which ends with the caret and brings
   * its own `rev`.
   */
  const handed = useRef<{ caret: number } | null>(null);
  /** The box's text from here on is `content`, before it is drawn, with its caret at `caret`. */
  const hand = useCallback((content: string, caret: number): void => {
    handed.current = { caret };
    textRef.current = content;
  }, []);
  // A recording started while this box has the keyboard is typed into its draft by the core, and
  // the box is marked until the words are in (`composer/dictationTarget.ts`). The box is known
  // there by its form and slot; this view is one drawn copy of it.
  const targets = useOptionalNativeChatUi()?.dictationTargets ?? null;
  const [drawn] = useState<DrawnBox>(() => {
    const shown = () => {
      const current = textRef.current;
      if (selection.current === null) return { text: current, start: current.length, end: current.length };
      const { start, end } = selection.current;
      return {
        text: current,
        start: answerOffset(current, Math.min(start, end)),
        end: answerOffset(current, Math.max(start, end)),
      };
    };
    return {
      shown,
      show: (result) => {
        // Another core's draft: this field goes with the document that brings it.
        if (result.core !== core) return;
        const current = textRef.current;
        if (current === result.content) {
          shownRev.current = result.rev;
        } else if (result.supersedes.includes(current)) {
          shownRev.current = result.rev;
          // The caret belongs after the words, where a second dictation goes on. The text is the
          // box's at once: an answer that follows in the same moment (another copy's edit that
          // moved the words) names it in its `supersedes`.
          hand(result.content, result.caret);
          adoptRef.current(result.content);
        } else {
          // Typed in after the words were asked for: that edit is on its way to the core with this
          // copy's older `rev`, the core puts the words into it and answers again. The draft it
          // made without those keystrokes must not come back over them meanwhile.
          expectRef.current(result.content);
        }
      },
    };
  });
  useEffect(() => targets?.draw({ form: formId, slot }, drawn), [targets, formId, slot, drawn]);
  const dictatedInto = useSyncExternalStore(
    targets?.subscribe ?? neverChanges,
    () => targets?.isTarget({ form: formId, slot }) === true,
  );
  const onFocus = useCallback(
    () => targets?.setFocused({ form: formId, slot }, drawn, true),
    [targets, formId, slot, drawn],
  );
  const onBlur = useCallback(
    () => targets?.setFocused({ form: formId, slot }, drawn, false),
    [targets, formId, slot, drawn],
  );
  /** What the field itself typed last, or was made with: any other `text` came from outside it. */
  const typed = useRef(text);
  const [placed, setPlaced] = useState<{ start: number; end: number } | null>(null);
  const onChange = useCallback(
    (event: TextInputChangeEvent) => {
      // The field's own report of an edit: its text and its caret after it, from one event. Key
      // repeats (a held Backspace) arrive before the next render, so both are the box's at once.
      // The caret is never worked out from the two texts: Backspace and forward Delete inside a
      // run of one letter leave the same text and different carets.
      const words = event.nativeEvent.text;
      if (words === answerWords(textRef.current)) return;
      const at = Math.min(event.nativeEvent.selection?.end ?? words.length, words.length);
      const next = withWords(textRef.current, words);
      textRef.current = next;
      selection.current = { start: at, end: at };
      edit.current = { core, rev: shownRev.current, caret: answerOffset(next, at) };
      typed.current = next;
      setTextRef.current(next);
    },
    [core, edit],
  );
  /**
   * A text the field did not type itself is followed by its caret, for one render.
   *
   * CDXC:Dictate 2026-11-10 WHY: React Native measures a text input from the text its native side last reported, and takes the text React handed it only after that measuring. So a box given a longer text from outside (a dictation, a pasted image's reference, a saved answer read after the box was made) kept its old height, with the new line cut off, until the next edit. An input is measured again when its own props change, and the caret (`selection`) is one: given right after the text, it makes the box take the text's height. The chat box places its caret the same way after a text it is handed (`force` in composer/ComposerInput.tsx). The caret is released with the next render, so the reader's own is never held.
   */
  useLayoutEffect(() => {
    if (text === typed.current) return;
    typed.current = text;
    // A text the box was handed keeps the `rev` this copy shows; any other is the document's.
    if (handed.current === null) shownRev.current = documentRev.current;
    // The field reports no caret for a text it is given (iOS), so it is kept here too.
    const at = wordsOffset(text, Math.min(handed.current?.caret ?? text.length, text.length));
    handed.current = null;
    selection.current = { start: at, end: at };
    setPlaced({ start: at, end: at });
  }, [text]);
  useEffect(() => {
    if (placed !== null) setPlaced(null);
  }, [placed]);
  const onSelectionChange = useCallback((event: { nativeEvent: { selection: { start: number; end: number } } }) => {
    selection.current = event.nativeEvent.selection;
  }, []);
  const pictures = useAnswerPictures(
    { uploadFiles, queryAsync },
    {
      read: () => textRef.current,
      selection: () => selection.current,
      // The box's own edit, made here: reported with its caret like a typed one (`onChange`).
      write: (content, at) => {
        hand(content, at);
        edit.current = { core, rev: shownRev.current, caret: at };
        setText(content);
      },
      others: () => otherBoxes(forms[formId], slot),
    },
  );
  const { error, add, fail } = pictures;
  useFormPicturesReport(formId, pictures.saving);
  // Broadcast mode: a save error can name a path with the computer's user in it.
  const shownError = useWasmMaskedText(error ?? '');
  const onImages = useCallback(
    (event: { nativeEvent: unknown }) => {
      const { files, failed } = imagesFromIntake(event.nativeEvent);
      if (files.length === 0) {
        if (failed > 0) fail('The pasted image could not be read.');
        return;
      }
      add(files, 'The image reference could not be inserted. Please paste it again.');
    },
    [add, fail],
  );
  return (
    <View>
      <View style={styles.boxRow}>
        <View style={styles.boxField}>
          <GhostexImageIntakeView onImages={onImages}>
            {children({
              value: answerWords(text),
              onChange,
              onSelectionChange,
              onFocus,
              onBlur,
              placed: placed === null ? null : { selection: placed },
              // The chat box's focus colour (desktop `ChatAppearance::ring`); the microphone's room is the box's own (`styles.input`).
              dictatedInto: dictatedInto ? { borderColor: theme.ring } : null,
            })}
          </GhostexImageIntakeView>
          {dictatedInto ? (
            <View pointerEvents="none" accessible accessibilityLabel={DICTATED_INTO} style={styles.dictatedIntoMark}>
              <ComposerGlyph name="microphone" size={DICTATED_INTO_GLYPH} color={theme.muted} />
            </View>
          ) : null}
        </View>
        {uploadFiles !== undefined && queryAsync !== undefined ? (
          <AddPicturesButton color={theme.muted} pressedColor={theme.ink(0.08)} onPress={pictures.pick} />
        ) : null}
      </View>
      <AnswerPictureTiles answer={text} saving={pictures.saving} onRemove={pictures.remove} />
      {error !== null ? <Text style={[styles.hint, styles.boxError]}>{shownError}</Text> : null}
    </View>
  );
}

/** What was written into a box of a sent form, its pictures as tiles under the words. */
function SentWords({ text, lead }: { text: string; lead: string }) {
  const { theme } = useTranscriptEnv();
  const words = answerWords(text).trim();
  return (
    <View>
      {words.length > 0 ? (
        <Text selectable style={[styles.detail, { color: theme.cardMuted }]}>
          {lead}
          {words}
        </Text>
      ) : null}
      <AnswerPictureTiles answer={text} />
    </View>
  );
}

/** The text of form `form`'s boxes other than `slot`, which go to the agent in the same message. */
function otherBoxes(form: Json | undefined, slot: number | 'notes'): string {
  const record = obj(form);
  const texts = arr(record?.drafts)
    .map((draft, index) => (index === slot ? '' : str(draft, 'other')))
    .filter((text) => text.length > 0);
  if (slot !== 'notes') texts.push(str(record, 'notes'));
  return texts.join('\n');
}

/**
 * A tagged question's Copy reference, `[<label of its title>](question:G9jt7.Q4933)` with this chat's
 * session so it pastes into any chat, and Reference in chat (`inChat`, this session's own transcript),
 * `[<label>](question:Q4933)` at the end of the chat box (gx-chat-core `item_references.rs`
 * `question_link`, CDXC:SessionChat 2026-11-25 there). None for a question with no tag.
 */
function useQuestionReferenceRows(title: string, tag: string, inChat: boolean): MenuRow[] {
  const sessionId = useChatSessionId();
  return useMemo(() => {
    if (!/^Q[0-9]+$/u.test(tag)) return [];
    const rows = referenceRows(questionLink(title, tag, sessionId), questionLink(title, tag));
    return inChat ? rows : rows.slice(0, 1);
  }, [inChat, sessionId, tag, title]);
}

function FormQuestion({
  formId,
  index,
  question,
  draft,
  core,
  rev,
  enabled,
  answered,
}: {
  formId: string;
  index: number;
  question: JsonRecord | null;
  draft: JsonRecord | null;
  /** The core that holds the question's box, and how many dictations it holds in the document (the form's `core` and `dictated`). */
  core: string;
  rev: number;
  enabled: boolean;
  answered: boolean;
}) {
  const { theme, dispatch, main } = useTranscriptEnv();
  const tag = str(question, 'tag');
  const detail = str(question, 'detail');
  const multiple = question?.multiple === true;
  const isText = question?.text === true;
  const picked = new Set(arr(draft?.indices).filter((value): value is number => typeof value === 'number'));
  const choices = arr(question?.choices);
  const written = str(draft, 'other');
  const pick = (choice: number) => dispatch({ type: 'formChoice', form: formId, question: index, choice });
  const edit = useRef<BoxEdit>({ core, rev, caret: written.length });
  const report = useCallback(
    (text: string) => dispatch({ type: 'formText', form: formId, question: index, text, ...edit.current }),
    [dispatch, formId, index],
  );
  const [text, setText, expect, adopt] = useEchoedText(`${formId}:${index}`, written, report);
  const reveal = useRevealFocusedField();
  const skipped = draft?.skipped === true;
  const anchor = useQuestionAnchor(formId, tag);
  const title = str(question, 'title');
  const realTitle = str(question, 'realTitle') || title;
  const references = useQuestionReferenceRows(realTitle, tag, main);
  const [menuOpen, setMenuOpen] = useState(false);
  const head = (
    <>
      <LinkWords
        text={title}
        runs={question?.titleRuns}
        color={theme.foreground}
        style={styles.questionTitle}
        selectable
      />
      {tag.length > 0 ? (
        // A tap on a question's tag offers Copy reference and Reference in chat for it
        // (`useQuestionReferenceRows`); the title stays selectable, so a hold there selects words.
        <Text
          style={[styles.tag, { color: theme.muted, backgroundColor: `${theme.muted}2e` }]}
          onPress={references.length > 0 ? () => setMenuOpen(true) : undefined}
          accessibilityRole={references.length > 0 ? 'button' : undefined}
          accessibilityHint={references.length > 0 ? 'Copy reference or Reference in chat' : undefined}
        >
          {tag}
        </Text>
      ) : null}
    </>
  );
  return (
    <View ref={anchor} collapsable={false} style={styles.question}>
      <View style={styles.questionHead}>{head}</View>
      {references.length > 0 ? (
        <MenuSheet
          rows={menuOpen ? references : null}
          onClose={() => setMenuOpen(false)}
          onCommand={(command) => {
            if (typeof command.text !== 'string') return;
            if (command.local === 'copyText') void Clipboard.setStringAsync(command.text);
            else if (command.local === 'appendToDraft')
              dispatch({ type: 'appendToDraft', text: command.text, inline: true });
          }}
        />
      ) : null}
      {detail.length > 0 ? (
        <LinkWords text={detail} runs={question?.detailRuns} color={theme.cardMuted} style={styles.detail} selectable />
      ) : null}
      {!isText && multiple ? <Text style={[styles.hint, { color: theme.muted }]}>Pick any that apply.</Text> : null}
      {!isText
        ? choices.map((choice, choiceIndex) => (
            <AskOption
              key={choiceIndex}
              keyLabel={letter(choiceIndex)}
              label={str(choice, 'shownLabel') || str(choice, 'label')}
              detail={str(choice, 'detail')}
              {...(Array.isArray(obj(choice)?.detailRuns)
                ? {
                    renderDetail: (style: StyleProp<TextStyle>) => (
                      <LinkWords
                        text={str(choice, 'detail')}
                        runs={obj(choice)?.detailRuns}
                        color={theme.muted}
                        style={style}
                      />
                    ),
                  }
                : {})}
              recommended={obj(choice)?.recommended === true}
              picked={picked.has(choiceIndex)}
              multiple={multiple}
              enabled={enabled}
              answered={answered}
              onPress={() => pick(choiceIndex)}
            />
          ))
        : null}
      {enabled ? (
        <FormBox
          formId={formId}
          slot={index}
          text={text}
          setText={setText}
          core={core}
          rev={rev}
          edit={edit}
          expect={expect}
          adopt={adopt}
        >
          {(box) => (
            <TextInput
              multiline
              value={box.value}
              placeholder={placeholder(question, picked.size > 0)}
              placeholderTextColor={theme.placeholder}
              onFocus={() => {
                reveal();
                box.onFocus();
              }}
              onBlur={box.onBlur}
              onContentSizeChange={reveal}
              onChange={box.onChange}
              onSelectionChange={box.onSelectionChange}
              {...box.placed}
              style={[
                styles.input,
                {
                  color: theme.foreground,
                  borderColor: theme.inputBorder,
                  backgroundColor: theme.light ? theme.background : theme.cardRow,
                },
                isText && styles.textAnswer,
                box.dictatedInto,
              ]}
            />
          )}
        </FormBox>
      ) : written.trim().length > 0 ? (
        <SentWords text={written} lead={isText ? '' : picked.size === 0 ? 'Other: ' : 'Note: '} />
      ) : draft?.otherPicked === true ? (
        <Text selectable style={[styles.detail, { color: theme.cardMuted }]}>
          Other
        </Text>
      ) : skipped ? (
        <Text style={[styles.detail, { color: theme.muted }]}>Skipped</Text>
      ) : isText ? (
        <Text style={[styles.detail, { color: theme.muted }]}>Not answered</Text>
      ) : null}
    </View>
  );
}

const styles = chatTextSheet({
  later: { marginTop: 16, paddingTop: 16, borderTopWidth: 1 },
  errorBody: { gap: 8 },
  question: { gap: 8 },
  // The user's pick (desktop question_form.rs): the tag is a filled chip at the right end of the title's first line, the title wrapping beside it.
  questionHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  tag: {
    flexShrink: 0,
    marginTop: 2,
    fontFamily: MONO_FONT,
    fontSize: 11.0,
    lineHeight: 18,
    fontWeight: '500',
    paddingHorizontal: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  questionTitle: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 22, fontWeight: '500' },
  detail: { fontSize: 13, lineHeight: 19 },
  hint: { fontSize: 12 },
  boxError: { color: '#fb7185' },
  boxRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  boxField: { flex: 1, minWidth: 0 },
  // On the box's first line, inside its right edge (`input`'s border and padding).
  dictatedIntoMark: { position: 'absolute', top: 11, right: 11 },
  // The right side keeps the dictation microphone's room whether it shows or not, so a recording
  // starting or ending never moves a long note's line breaks (desktop `note_box`).
  input: {
    borderWidth: 1,
    borderRadius: 6,
    paddingLeft: 10,
    paddingRight: 10 + DICTATED_INTO_GLYPH + 6,
    paddingVertical: 8,
    fontSize: 13.5,
    minHeight: 38,
    textAlignVertical: 'top',
  },
  textAnswer: { minHeight: 70 },
  status: { flex: 1, minWidth: 0, fontSize: 12.5 },
  source: { fontFamily: MONO_FONT, fontSize: 12 },
});
