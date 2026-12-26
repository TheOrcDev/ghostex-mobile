/**
 * The transcript menu's Reply on the phone (desktop `reply_popover.rs`; the user's words are on
 * `reply_item` in `packages/gx-chat-core/src/composer/transcript_menu.rs`, CDXC:SessionChat
 * 2026-10-29 DECISION): a sheet with the quoted words, a field for the reply, and the popover's two
 * actions, Add to prompt and Send reply. The draft they leave is the core's (`transcriptReply`).
 * A phone has no Enter or Cmd+Enter for them, so Return is a new line and the two are buttons.
 *
 * A question's Reply (`question` set) also takes voice and pictures, and its first action is Reply
 * in chat box: the microphone records and the computer transcribes, as the chat box's Dictate does,
 * and the words go into the field at the caret; the photo button picks pictures, and a picture
 * pasted into the field is taken too. Pictures show as tiles under the field and go with the words
 * as the chat box's `[Image #1](path)` references.
 *
 * CDXC:Coordinators 2026-11-16 DECISION:
 * User, on issue #627 ("the Reply box has no dictation and no pictures"), picked voice and pictures
 * right in the Reply, on the desktop and the phone, and a "Reply in chat box" that puts what you
 * answer in the chat box as a pill inside the text (gx-chat-core `questions/answer_pills.rs`). A
 * recording the computer could not transcribe stays on the phone, and the chat box's microphone
 * offers it again (`voice/dictation.ts`), so a dictation is never lost.
 *
 * CDXC:SessionChat 2026-12-01 DECISION:
 * User: "I want the buttons to all be in the same row ... reply in chat button to be an icon of a chat
 * message with a plus, and for the send, it should be like the send icon that we already have ... Holding
 * on either one should show you what it does on the phone." A question's Reply keeps one row: the
 * microphone and photo on the left, Reply in chat box (`message-plus`) and Send answer (the chat box's
 * `arrow-up` Send, `composer/SendControl.tsx`, in its fill and ink) as icon buttons on the right. A hold
 * shows the button's name in a small bubble above it and does not press it; each keeps its name as its
 * accessibility label. The words-only Reply (Add to prompt, Send reply) keeps its text buttons.
 */

import * as Haptics from 'expo-haptics';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import GhostexImageIntakeView from '../../../../modules/ghostex-native/src/GhostexImageIntakeView';
import { markdownSpans } from '../../../broadcast/markup';
import {
  fixedMaskWithin,
  readingSpans,
  screenSpans,
  tokenSpans,
  useScreenKnownValues,
  type ScreenKnownValue,
} from '../../../broadcast/screenSpans';
import { useWasmMaskedText, useWasmMaskedTexts } from '../../../broadcast/wasmMask';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { CoordinatorGlyph } from '../../../components/sessions/icons';
import { sidebarInk } from '../../../components/sessions/rows';
import { SidebarPalette } from '../../../theme/palette';
import { forgetRecording, saveAndTranscribe, startRecording, stopRecording } from '../../../voice/dictation';
import type { RustChat } from '../../rust/useRustChat';
import { AgentMark } from '../cards/agentMark';
import { ANSWER_TOUCH, useAnswerGuard } from '../cards/AnswerGuard';
import { pickAttachments, type PickedFile } from '../composer/attachments';
import { Glyph } from '../composer/icons';
import { imagesFromIntake } from '../composer/imageIntake';
import { arr, isTrue, num, obj, str, type JsonRecord } from '../composer/json';
import { Sheet } from '../composer/Sheet';
import { themedStyles, useTranscriptTheme } from './theme';

const WORKING_COLOR = '#f5a524';
/** The sheet's square buttons and the room between its actions. */
const ICON_SIZE = 38;
const ACTION_GAP = 8;
/** How long a held answer button's name stays up after the hold. */
const HOLD_HINT_MS = 1600;

export type ReplyAction = 'add' | 'send';

/** What a question's Reply can use for voice and pictures; without it the sheet takes words only. */
export type ReplyExtras = {
  machine: MachineConnectionTarget | null;
  uploadFiles(files: readonly PickedFile[]): Promise<string[]>;
};

/** A picture in the field: its file on the phone when picked here (`uri`), its path on the computer once saved. */
type Picture = { uri: string | null; path: string | null };

const PICTURE_REFERENCE = /\[Image #\d+\]\(([^)\n]+)\)/gu;

/** A kept draft's words and its pictures (`withPictures` wrote them), so the sheet opens with both. */
function splitPictures(draft: string): { text: string; pictures: Picture[] } {
  const pictures: Picture[] = [];
  const text = draft.replace(PICTURE_REFERENCE, (_, path: string) => {
    pictures.push({ uri: null, path });
    return '';
  });
  return { text: text.replace(/[ \t]+$/gmu, '').replace(/\n+$/u, ''), pictures };
}

/** `text` with `words` over `[start, end)`, a space kept from the words on each side. */
function typedIn(text: string, start: number, end: number, words: string): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before.length > 0 && !/\s$/u.test(before) ? ' ' : '';
  const trail = after.length > 0 && !/^\s/u.test(after) ? ' ' : '';
  const typed = `${lead}${words.trim()}${trail}`;
  return { text: `${before}${typed}${after}`, caret: before.length + typed.length };
}

/** The words with the pictures' references under them, as the chat box writes a picture. */
function withPictures(reply: string, pictures: readonly Picture[]): string {
  const references = pictures
    .map((picture) => picture.path)
    .filter((path): path is string => path !== null)
    .map((path, index) => `[Image #${index + 1}](${path})`);
  if (references.length === 0) return reply;
  return `${reply.trim()}${reply.trim().length > 0 ? '\n' : ''}${references.join(' ')}`;
}

/** A Reply title cut with … past 60 characters (gx-chat-core `reply_name`); a title already cut stays as it is. */
export function cutReplyName(name: string): string {
  const chars = Array.from(name);
  return chars.length <= 60 ? name : `${chars.slice(0, 59).join('').trimEnd()}…`;
}

export function ReplySheet({
  quote,
  quoteSource,
  question,
  placeholder,
  chat,
  onClose,
  onReply,
  initialText = '',
  onChangeText,
  sendOnly = false,
  refuse,
  extras,
}: {
  /** The Reply row's `quote` (Add to Chat's text); null closes the sheet. */
  quote: string | null;
  /** The real message the quote's words were selected from, so Broadcast mode masks them as they read there. */
  quoteSource?: string;
  /**
   * Set when it answers a question, form, page or work item instead: what it is about, by its
   * title or the question's words (gx-chat-core `reply_name`), never its Q tags; empty when the
   * opener has no name for it.
   */
  question?: string;
  /** Custom placeholder when overriding the default "Your answer…" / "Reply…". */
  placeholder?: string;
  /** The chat core, for `*` Boosts, `+` agents and `/` or `$` skills mention menus. */
  chat?: RustChat;
  onClose: () => void;
  onReply: (quote: string, reply: string, action: ReplyAction) => void;
  /** The words it opens with: a work item Reply's kept draft (`replyDrafts.ts`). */
  initialText?: string;
  /** Every edit, so a work item Reply keeps its draft however the sheet closes. */
  onChangeText?: (text: string) => void;
  /** Without Reply in chat box. */
  sendOnly?: boolean;
  /** Why these words can't be sent, shown in place of sending them; null when they can. */
  refuse?: (words: string) => string | null;
  /** Voice and pictures, for a question's Reply. */
  extras?: ReplyExtras;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const broadcastMode = useBroadcastMode();
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [mentionPopup, setMentionPopup] = useState<JsonRecord | null>(null);
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [voice, setVoice] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const [placed, setPlaced] = useState<{ start: number; end: number } | null>(null);
  /** The held answer button's name, shown above it for a moment (`HOLD_HINT_MS`). */
  const [holdHint, setHoldHint] = useState<ReplyAction | null>(null);
  const holdHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (holdHintTimer.current !== null) clearTimeout(holdHintTimer.current);
    },
    [],
  );
  const showHoldHint = (action: ReplyAction) => {
    if (holdHintTimer.current !== null) clearTimeout(holdHintTimer.current);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setHoldHint(action);
    holdHintTimer.current = setTimeout(() => {
      holdHintTimer.current = null;
      setHoldHint(null);
    }, HOLD_HINT_MS);
  };
  const selection = useRef({ start: 0, end: 0 });
  const textRef = useRef('');
  textRef.current = text;
  const open = useRef(false);
  open.current = quote !== null;
  const mentionReq = useRef(0);
  const refreshedBoostsAt = useRef<number | null>(null);
  const dismissedMention = useRef<{ kind: string; start: number } | null>(null);
  /** Where the draft is kept, as it was while the sheet was open: words or a picture that arrive after it closed are kept there too. */
  const keep = useRef(onChangeText);
  if (quote !== null) keep.current = onChangeText;
  // Every Reply starts with the session's Reply draft, its pictures as tiles (`replyDrafts.ts`).
  useEffect(() => {
    if (quote !== null) {
      const kept = splitPictures(initialText);
      setText(kept.text);
      setCaret(kept.text.length);
      selection.current = { start: kept.text.length, end: kept.text.length };
      setPictures(kept.pictures);
      setStatus(null);
      setHoldHint(null);
      setMentionPopup(null);
      dismissedMention.current = null;
      refreshedBoostsAt.current = null;
    } else {
      setMentionPopup(null);
    }
    // Only a new opening resets the field; the draft follows the typing, not the other way round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote]);
  // Compact mention menu (`*` Boosts, `+` agents, `/` or `$` skills), driven by the Rust chat core.
  useEffect(() => {
    if (quote === null || chat === undefined) {
      setMentionPopup(null);
      return;
    }
    const id = ++mentionReq.current;
    void chat
      .queryAsync('replyMentions', [text, caret])
      .then((answer) => {
        if (id !== mentionReq.current) return;
        const popup = obj(answer);
        if (popup === null) {
          dismissedMention.current = null;
          refreshedBoostsAt.current = null;
          setMentionPopup(null);
          return;
        }
        const kind = str(popup, 'kind');
        const start = num(popup, 'triggerStart') ?? -1;
        if (
          dismissedMention.current !== null &&
          dismissedMention.current.kind === kind &&
          dismissedMention.current.start === start
        ) {
          setMentionPopup(null);
          return;
        }
        if (kind === 'boost' && refreshedBoostsAt.current !== start) {
          refreshedBoostsAt.current = start;
          chat.dispatch({ type: 'refreshBoosts' });
        }
        setMentionPopup(popup);
      })
      .catch(() => {
        if (id === mentionReq.current) setMentionPopup(null);
      });
  }, [quote, chat, text, caret]);
  const pickMention = (index: number) => {
    if (chat === undefined) return;
    const at = selection.current.start;
    void chat
      .queryAsync('completeReplyMention', [textRef.current, at, index])
      .then((answer) => {
        const result = obj(answer);
        const nextText = typeof result?.text === 'string' ? result.text : null;
        const nextCaret = num(result, 'caret');
        if (nextText === null || nextCaret === null) return;
        dismissedMention.current = null;
        setMentionPopup(null);
        write(nextText, nextCaret);
      })
      .catch(() => undefined);
  };
  // The draft is kept on every change of its words or pictures, also one that arrives after the
  // sheet closed (a transcription, a picture saved).
  const loaded = useRef(false);
  useEffect(() => {
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    (open.current ? onChangeText : keep.current)?.(withPictures(text, pictures));
    // Only a change of the draft itself keeps it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, pictures]);
  // A placed caret is handed to the field once, then released to the reader.
  useEffect(() => {
    if (placed !== null) setPlaced(null);
  }, [placed]);
  const write = (next: string, nextCaret: number) => {
    setText(next);
    setCaret(nextCaret);
    selection.current = { start: nextCaret, end: nextCaret };
    setPlaced({ start: nextCaret, end: nextCaret });
  };
  // Closing while it records stops the microphone; the recording waits on the phone for the chat
  // box's Transcribe (it is never lost).
  useEffect(() => {
    if (quote === null && voice === 'recording') {
      void stopRecording(false);
      setVoice('idle');
    }
  }, [quote, voice]);

  const addPictures = (files: readonly PickedFile[]) => {
    if (extras === undefined || files.length === 0) return;
    const added: Picture[] = files.map((file) => ({ uri: file.uri, path: null }));
    setPictures((current) => [...current, ...added]);
    setStatus({ text: files.length > 1 ? 'Saving the pictures…' : 'Saving the picture…', error: false });
    extras
      .uploadFiles(files)
      .then((paths) => {
        setPictures((current) =>
          current.map((picture) => {
            const index = added.indexOf(picture);
            return index >= 0 ? { ...picture, path: paths[index] ?? null } : picture;
          }),
        );
        setStatus(null);
      })
      .catch((error: unknown) => {
        setPictures((current) => current.filter((picture) => !added.includes(picture)));
        setStatus({ text: error instanceof Error ? error.message : 'The picture could not be saved.', error: true });
      });
  };

  const pickPictures = () => {
    pickAttachments('library').then(addPictures, (error: unknown) =>
      setStatus({ text: error instanceof Error ? error.message : 'The pictures could not be opened.', error: true }),
    );
  };

  const toggleVoice = async () => {
    const machine = extras?.machine ?? null;
    if (machine === null || voice === 'transcribing') return;
    if (voice === 'idle') {
      const started = await startRecording((message) => {
        setVoice('idle');
        setStatus({ text: message, error: true });
      });
      if ('error' in started) {
        setStatus({ text: started.error, error: true });
        return;
      }
      setStatus(null);
      setVoice('recording');
      return;
    }
    setVoice('transcribing');
    const recording = await stopRecording(false);
    if (recording === null) {
      setVoice('idle');
      return;
    }
    const result = await saveAndTranscribe(machine, { kind: 'local', recording }, () => false, () => undefined);
    setVoice('idle');
    if (result?.kind === 'text' && result.text.trim().length > 0) {
      // Closed meanwhile: the words go at the end of the kept draft.
      const { start, end } = open.current ? selection.current : { start: textRef.current.length, end: textRef.current.length };
      const typed = typedIn(textRef.current, start, end, result.text);
      write(typed.text, typed.caret);
      await forgetRecording(recording.id);
      return;
    }
    if (result?.kind === 'nothing') setStatus({ text: 'Nothing was heard.', error: true });
    else if (result?.kind === 'failed') setStatus({ text: `${result.message} The chat box's microphone offers it again.`, error: true });
  };

  // The quoted words as the reader selected them, without the `> ` markers.
  // While Broadcast mode is on, mask `preview` through Rust's `screenMask` so real text never shows; `onReply` still
  // receives the real `quote`.
  /*
   * CDXC:ScreenshotMode 2026-12-17 WHY: a sheet opened before Broadcast mode came on (or before new private values
   * came in) kept the quote and question it was opened with, so the title, the quote and the answer field's
   * accessibility label stayed readable (Astra ninth check). While Broadcast mode is on, both are masked from their
   * real text with the current values at every render, and draw nothing while the chat's masks are held
   * (`masksStale`). Words selected out of a message are masked as they read in it (`abc123` of `password: abc123`,
   * Astra eleventh check), and hidden when they cannot be placed in it. The `+` picker's rows and the sheet's errors
   * are masked as the session list and other errors are.
   */
  const stripQuote = (value: string) =>
    value
      .trim()
      .split('\n')
      .map((line) => line.replace(/^> ?/u, ''))
      .join('\n')
      .trim();
  const preview = stripQuote(quote ?? '');
  const masksHeld = chat?.state?.masksStale === true;
  const known = useScreenKnownValues();
  const shownPreview = !broadcastMode
    ? preview
    : masksHeld
      ? ''
      : quoteSource !== undefined
        ? maskedQuote(quoteSource, preview, known, true)
        : maskedQuote(preview, preview, known, false);
  const maskedQuestion = useWasmMaskedText(broadcastMode ? (question ?? '') : '', { chat: true });
  // Masked whole, then cut (`cutReplyName`), so a cut never splits a value before the mask sees it.
  const shownQuestion =
    question === undefined ? question : cutReplyName(!broadcastMode ? question : masksHeld ? '' : maskedQuestion);
  // For Send answer: the sheet can open with a draft of earlier, which the next tap would send.
  const guard = useAnswerGuard(question ?? '', [], quote !== null);
  const saving = pictures.some((picture) => picture.path === null);
  const button = (label: string, action: ReplyAction, primary: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={saving || voice !== 'idle'}
      onPress={() => {
        if (quote !== null) onReply(quote, withPictures(text, pictures), action);
      }}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primary : null,
        pressed ? (primary ? styles.primaryPressed : styles.pressed) : null,
        saving || voice !== 'idle' ? styles.disabled : null,
      ]}
    >
      <Text style={[styles.buttonText, primary ? styles.primaryText : null]}>{label}</Text>
    </Pressable>
  );
  /**
   * A question's answer action as an icon: Reply in chat box (`message-plus`) or Send answer (the chat
   * box's Send). A hold shows its name above it instead of pressing it.
   */
  const answerButton = (label: string, action: ReplyAction) => {
    const send = action === 'send';
    const off = saving || voice !== 'idle';
    const press = () => {
      if (off || quote === null) return;
      const refused = refuse?.(text) ?? null;
      if (refused !== null) setStatus({ text: refused, error: true });
      else onReply(quote, withPictures(text, pictures), action);
    };
    return (
      <Pressable
        {...ANSWER_TOUCH}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: off }}
        // Not `disabled`: a dimmed button still tells its name on a hold; only the tap waits.
        delayLongPress={400}
        onLongPress={() => showHoldHint(action)}
        onPress={send ? guard.press(press) : press}
        style={({ pressed }) => [
          styles.icon,
          send ? { backgroundColor: P.send.fill } : null,
          pressed ? (send ? styles.sendPressed : styles.pressed) : null,
          off ? styles.disabled : null,
        ]}
      >
        {send ? (
          <Glyph name="arrow-up" size={19} color={P.send.ink} strokeWidth={2.4} />
        ) : (
          <Glyph name="message-plus" size={19} color={P.foreground} />
        )}
      </Pressable>
    );
  };
  const iconButton = (label: string, glyph: 'microphone' | 'player-stop' | 'photo', onPress: () => void, live = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, pressed ? styles.pressed : null]}
    >
      <Glyph name={glyph} size={19} color={live ? P.ring : P.foreground} />
    </Pressable>
  );
  const field = (
    <TextInput
      value={text}
      onChangeText={(next) => {
        setText(next);
        // Update caret immediately when typing at the end so the mention query doesn't lag a frame.
        if (selection.current.start === text.length && selection.current.end === text.length) {
          selection.current = { start: next.length, end: next.length };
          setCaret(next.length);
        }
      }}
      onSelectionChange={(event) => {
        selection.current = event.nativeEvent.selection;
        setCaret(event.nativeEvent.selection.start);
      }}
      selection={placed ?? undefined}
      multiline
      autoFocus
      placeholder={placeholder ?? (question !== undefined ? 'Your answer…' : 'Reply…')}
      placeholderTextColor={P.placeholder}
      accessibilityLabel={
        shownQuestion === undefined ? 'Reply' : shownQuestion.length > 0 ? `Your answer about ${shownQuestion}` : 'Your answer'
      }
      style={styles.input}
    />
  );
  const mentionRows = mentionPopup !== null ? arr(mentionPopup.rows) : [];
  const mentionKind = mentionPopup !== null ? str(mentionPopup, 'kind') : '';
  const mentionHeading = mentionPopup !== null ? str(mentionPopup, 'heading') : '';
  const mentionStatus = mentionPopup !== null ? str(mentionPopup, 'status') : '';
  const mentionVisible = mentionPopup !== null && (mentionRows.length > 0 || mentionStatus.length > 0);
  // Broadcast mode: sessions' titles and projects, as the session list masks them.
  const maskMention = useWasmMaskedTexts([
    mentionStatus,
    ...mentionRows.flatMap((row) => [str(row, 'label'), str(row, 'detail'), str(row, 'section')]),
  ]);
  const shownStatus = useWasmMaskedText(status?.text ?? '');
  return (
    <Sheet visible={quote !== null} onClose={onClose} title={shownQuestion === undefined ? 'Reply' : shownQuestion.length > 0 ? shownQuestion : 'Your answer'}>
      <View style={styles.body}>
        {shownPreview.length > 0 ? (
          <Text style={styles.quote} numberOfLines={3}>
            {shownPreview}
          </Text>
        ) : null}
        {extras !== undefined ? (
          <GhostexImageIntakeView
            onImages={(event: { nativeEvent: unknown }) => {
              const { files, failed } = imagesFromIntake(event.nativeEvent);
              if (files.length > 0) addPictures(files);
              else if (failed > 0) setStatus({ text: 'The pasted picture could not be read.', error: true });
            }}
          >
            {field}
          </GhostexImageIntakeView>
        ) : (
          field
        )}
        {mentionVisible ? (
          <View style={styles.mentionPopup} accessibilityRole="menu" accessibilityLabel={mentionHeading}>
            <View style={styles.mentionHeaderRow}>
              <Text style={styles.mentionHeading}>{mentionHeading}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close menu"
                hitSlop={8}
                onPress={() => {
                  if (mentionPopup !== null) {
                    dismissedMention.current = {
                      kind: mentionKind,
                      start: num(mentionPopup, 'triggerStart') ?? -1,
                    };
                  }
                  setMentionPopup(null);
                }}
                style={styles.mentionClose}
              >
                <Glyph name="x" size={13} color={P.muted} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="always" style={styles.mentionScroll} contentContainerStyle={styles.mentionContent}>
              {mentionStatus.length > 0 && mentionRows.length === 0 ? (
                <Text style={styles.mentionStatus}>{maskMention(mentionStatus)}</Text>
              ) : null}
              {mentionRows.map((row, index) => (
                <Fragment key={`${index}:${str(row, 'label')}`}>
                  {str(row, 'section').length > 0 ? (
                    <Text style={styles.mentionSection} accessibilityRole="header">
                      {maskMention(str(row, 'section'))}
                    </Text>
                  ) : null}
                  <Pressable
                    accessibilityRole="menuitem"
                    onPress={() => pickMention(index)}
                    style={({ pressed }) => [styles.mentionRow, pressed ? styles.mentionRowPressed : null]}
                  >
                    {mentionKind === 'boost' ? (
                      <Glyph name="sparkles" size={15} color={P.link.boost} strokeWidth={1.6} />
                    ) : null}
                    {mentionKind === 'session' ? (
                      isTrue(row, 'coordinator') ? (
                        <CoordinatorGlyph
                          size={15}
                          color={
                            isTrue(row, 'mainCoordinator')
                              ? sidebarInk(P.light).mainCrown
                              : P.light
                                ? '#000000'
                                : SidebarPalette.ROW_COORDINATOR_CROWN
                          }
                        />
                      ) : (
                        <AgentMark icon={str(row, 'agentIcon') || null} size={15} />
                      )
                    ) : null}
                    <Text style={styles.mentionLabel} numberOfLines={1}>
                      {maskMention(str(row, 'label'))}
                    </Text>
                    <Text
                      style={[
                        styles.mentionDetail,
                        mentionKind === 'session' && isTrue(row, 'working') ? { color: WORKING_COLOR } : null,
                      ]}
                      numberOfLines={1}
                    >
                      {maskMention(str(row, 'detail'))}
                    </Text>
                  </Pressable>
                </Fragment>
              ))}
            </ScrollView>
          </View>
        ) : null}
        {pictures.length > 0 ? (
          <View style={styles.tiles}>
            {pictures.map((picture, index) => (
              <View key={`${picture.uri ?? picture.path}-${index}`} style={styles.tile}>
                {picture.uri !== null ? (
                  <Image source={{ uri: picture.uri }} style={styles.tileImage} />
                ) : (
                  <View style={[styles.tileImage, styles.tileKept]}>
                    <Glyph name="photo" size={18} color={P.muted} />
                  </View>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove picture ${index + 1}`}
                  hitSlop={8}
                  onPress={() => setPictures((current) => current.filter((other) => other !== picture))}
                  style={styles.tileRemove}
                >
                  <Glyph name="x" size={11} color={P.foreground} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        {status !== null || voice !== 'idle' ? (
          <Text style={[styles.status, status?.error === true ? { color: P.error } : null]} numberOfLines={2}>
            {voice === 'recording' ? 'Listening…' : voice === 'transcribing' ? 'Transcribing…' : shownStatus}
          </Text>
        ) : null}
        <View style={[styles.footer, question !== undefined ? styles.footerOneRow : null]}>
          {extras !== undefined ? (
            <View style={styles.tools}>
              {extras.machine !== null
                ? iconButton(
                    voice === 'idle' ? 'Dictate' : 'Stop dictating',
                    voice === 'idle' ? 'microphone' : 'player-stop',
                    () => void toggleVoice(),
                    voice !== 'idle',
                  )
                : null}
              {iconButton('Add pictures', 'photo', pickPictures)}
            </View>
          ) : null}
          {question !== undefined ? (
            <View style={styles.actions}>
              {extras !== undefined && !sendOnly ? answerButton('Reply in chat box', 'add') : null}
              {answerButton('Send answer', 'send')}
              {holdHint !== null ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.holdHint,
                    // Above the held button: Send answer is the last, Reply in chat box the one before it.
                    { right: holdHint === 'add' ? ICON_SIZE + ACTION_GAP : 0 },
                    P.light ? styles.holdHintLight : null,
                  ]}
                >
                  <Text style={styles.holdHintText} numberOfLines={1}>
                    {holdHint === 'add' ? 'Reply in chat box' : 'Send answer'}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.actions}>
              {button('Add to prompt', 'add', false)}
              {button('Send reply', 'send', true)}
            </View>
          )}
        </View>
      </View>
    </Sheet>
  );
}

const useStyles = themedStyles((P) => ({
  body: { gap: 10, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 4 },
  quote: {
    color: P.muted,
    fontSize: 13,
    lineHeight: 18,
    borderLeftWidth: 2,
    borderLeftColor: P.border,
    paddingLeft: 10,
  },
  input: {
    color: P.foreground,
    fontSize: 15,
    lineHeight: 20,
    minHeight: 84,
    maxHeight: 160,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.inputBorder,
    backgroundColor: P.input,
    textAlignVertical: 'top' as const,
  },
  tiles: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  tile: { width: 56, height: 48 },
  tileImage: { width: 56, height: 48, borderRadius: 8, borderWidth: 1, borderColor: P.border },
  tileKept: { alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: P.neutralFill },
  tileRemove: {
    position: 'absolute' as const,
    top: -6,
    right: -6,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: P.neutralFill,
    borderWidth: 1,
    borderColor: P.border,
  },
  status: { color: P.muted, fontSize: 13, lineHeight: 18 },
  footer: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    rowGap: 8,
  },
  /** A question's Reply: the tools and the two answer icons always share one row. */
  footerOneRow: { flexWrap: 'nowrap' as const },
  tools: { flexDirection: 'row' as const, gap: 8 },
  actions: { flexDirection: 'row' as const, justifyContent: 'flex-end' as const, gap: ACTION_GAP, flexGrow: 1 },
  icon: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: P.neutralFill,
  },
  button: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: P.neutralFill,
  },
  pressed: { backgroundColor: P.neutralFillPressed },
  /** The Send answer icon pressed, as the chat box's Send (`SendControl.tsx`). */
  sendPressed: { opacity: 0.8 },
  /** A held answer button's name, above it at its right edge (the (i) hint's bubble, `InfoHint.tsx`). */
  holdHint: {
    position: 'absolute' as const,
    bottom: ICON_SIZE + 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: '#1d1d1d',
    borderColor: 'rgba(255,255,255,0.1)',
  },
  holdHintLight: { backgroundColor: '#fefefe', borderColor: '#e5e5e5' },
  holdHintText: { color: P.foreground, fontSize: 13, lineHeight: 18 },
  disabled: { opacity: 0.5 },
  primary: { backgroundColor: P.mainButton },
  primaryPressed: { backgroundColor: P.mainButtonPressed },
  buttonText: { color: P.foreground, fontSize: 14, fontWeight: '600' as const },
  primaryText: { color: P.mainButtonText },
  mentionPopup: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.composerBorder,
    backgroundColor: P.menu,
    overflow: 'hidden' as const,
  },
  mentionHeaderRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 2,
  },
  mentionHeading: { color: P.muted, fontSize: 11, fontWeight: '600' as const },
  mentionSection: {
    color: P.muted,
    fontSize: 11,
    fontWeight: '600' as const,
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 2,
  },
  mentionClose: { width: 22, height: 22, alignItems: 'center' as const, justifyContent: 'center' as const },
  mentionScroll: { maxHeight: 168 },
  mentionContent: { padding: 4 },
  mentionStatus: { color: P.muted, fontSize: 12, paddingHorizontal: 8, paddingVertical: 6 },
  mentionRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 8,
  },
  mentionRowPressed: { backgroundColor: P.neutralFillPressed },
  mentionLabel: { color: P.foreground, fontSize: 13, fontWeight: '500' as const, flexShrink: 0, maxWidth: '58%' },
  mentionDetail: { color: P.muted, fontSize: 12, flex: 1 },
}));

/**
 * The quoted words as they read in their message: its Markdown source read as Markdown (`markdownSpans`), since the
 * plain reader left `abc123` of `password: **abc123**` readable (CodeRabbit review), or plain text read as prose
 * (`screenSpans`, each mask held to one shell word).
 */
function maskedQuote(source: string, words: string, known: readonly ScreenKnownValue[], markdown: boolean): string {
  if (!markdown) return fixedMaskWithin(source, words, screenSpans(source, known));
  // Other spaces read as spaces, as the drawn mask reads them (src/broadcast/drawnMask.ts `OTHER_SPACES`).
  const spaced = (text: string) => text.replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]/g, ' ');
  const spans = markdownSpans(source, {
    reading: (text, runnable) => readingSpans(spaced(text), known, true, runnable),
    tokens: (text) => tokenSpans(spaced(text), known),
  });
  return fixedMaskWithin(source, words, spans);
}
