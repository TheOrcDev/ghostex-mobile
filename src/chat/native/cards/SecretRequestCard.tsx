/**
 * The private secret request cards (`secretRequests` in the chat core's
 * document, `packages/gx-chat-core/src/extras/secret_requests.rs`): an agent asked for a
 * password, key or token with `ghostex secret request`. An open one is a row of its own
 * kind in the Inbox's Pings, and its card (`SecretPing`) opens floating over the chat from it (InboxCatchUp.tsx); only
 * what no Inbox row names (a secret of the user's own, a closed card) stands above the composer. Port of desktop `secret_request.rs`.
 *
 * The typed value lives only in this chat's memory (`SecretDrafts`), in a secure field, until Save sends it once with
 * the `answerSecretRequest` action; it is never stored, logged, or echoed through the core's document or the composer
 * draft. Closing the floating card keeps it for the next time the card opens; it goes when the request closes.
 *
 * CDXC:Secrets 2026-12-05 DECISION (packages/gx-chat-core/src/extras/secret_requests.rs): the open card's Keep
 * button opens the core's `keepMenu` (No expiry, preselected; 1 week; 1 month) in the chat's menu sheet; the pick
 * goes with Save. It shows only when the computer keeps the file for the time picked (`keepChoice`).
 */

import { Masked } from '../../../broadcast/Masked';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import { createContext, type Dispatch, type ReactNode, type SetStateAction, useContext, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import type { ChatDocument } from '../../rust/document';
import { MenuSheet, type MenuRow } from '../composer/MenuSheet';
import type { RustChat } from '../../rust/useRustChat';
import { useAnswerGuard } from './AnswerGuard';
import { Glyph } from './icons';
import { ErrorLine } from './ErrorLine';
import { arr, isTrue, str, type JsonRecord, obj } from './json';
import { CARD_TEXT_SIZE } from './primitives';
import { SINGLE_LINE_CARD } from '../transcript/singleLineCard';
import { ToneButton, ToneCard } from './ToneCard';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { TranscriptEnvProvider, useOptionalNativeChatUi, type TranscriptEnv } from '../transcript/context';
import { Markdown } from '../transcript/markdown/Markdown';
import { useQuestionReplyOwner } from '../transcript/QuestionReply';
import { openWorkReply } from './workItemParts';
import type { SecretField } from '../composer/dictationTarget';

/** Whether the chat has an open (unanswered) secret request, its card on screen or not. */
export function secretRequestOpen(document: ChatDocument | null): boolean {
  return arr(document?.secretRequests)
    .map(obj)
    .some((card) => card !== null && isTrue(card, 'open'));
}

/**
 * Whether an open secret request's card is on screen, so typing may be meant for it. A request that is only a row of the
 * Inbox takes no keyboard.
 *
 * CDXC:Secrets 2026-11-18 WHY:
 * #648: a secret typed into the card could end up in the chat box. Here the composer took the keyboard on its own
 * whenever a draft arrived from another device, a send settled or the core put text back (`onFocusRequested` in
 * `rust/composer.ts`), and when a hardware keyboard moved to the chat's pane, so a password being typed in the card
 * went on into the chat box. While a card is open those automatic moves are skipped (`NativeComposer.tsx`); the
 * composer still takes the keyboard when it is tapped.
 */
export function useSecretCardOnScreen(): boolean {
  return (useContext(PasteContext)?.onScreen ?? 0) > 0;
}

// Scoped to one mounted chat. The stack itself only mounts once the
// server request or local attachment card is visible.
type PrivatePaste = { id: string; value: string; asText: (text: string) => void };
/** What is typed and not saved yet, by request. In memory only. */
type SecretDrafts = Map<string, { secret: string; name: string }>;
const PasteContext = createContext<{
  paste: PrivatePaste | null;
  setPaste: (paste: PrivatePaste | null) => void;
  drafts: SecretDrafts;
  /** How many open cards are on screen. */
  onScreen: number;
  setOnScreen: Dispatch<SetStateAction<number>>;
} | null>(null);

export function PrivatePasteProvider({ children }: { children: ReactNode }) {
  const [paste, setPaste] = useState<PrivatePaste | null>(null);
  const [onScreen, setOnScreen] = useState(0);
  const [drafts] = useState<SecretDrafts>(() => new Map());
  return (
    <PasteContext.Provider value={{ paste, setPaste, drafts, onScreen, setOnScreen }}>{children}</PasteContext.Provider>
  );
}

export function usePrivatePaste(chat: RustChat) {
  const context = useContext(PasteContext);
  const requests = chat.state?.document?.secretRequests;
  const drafts = context?.drafts;
  // A request that closed while its card was shut (saved on the computer, timed out) takes what was typed with it.
  useEffect(() => {
    if (drafts === undefined || drafts.size === 0) return;
    const open = new Set(arr(requests).map(obj).filter((card) => card !== null && isTrue(card, 'open')).map((card) => str(card, 'id')));
    for (const id of [...drafts.keys()]) if (!open.has(id)) drafts.delete(id);
  }, [drafts, requests]);
  return (value: string, asText: PrivatePaste['asText']) => {
    const card = arr(chat.state?.document?.secretRequests).map(obj)
      .find(row => row && isTrue(row, 'open') && !isTrue(row, 'busy'));
    const id = card ? str(card, 'id') : 'composer-secret';
    context?.setPaste({id, value, asText});
    if (!card) chat.dispatch({ type: 'answerSecretRequest', requestId: id, open: true });
    // A request of an agent's shows as a row: its card opens for the paste.
    const row = arr(obj(chat.state?.document?.workDock)?.rows).map(obj).find((entry) => secretOfRow(entry) === id);
    const open = obj(obj(row?.notice)?.open);
    if (open !== null) chat.dispatch(open as never);
  };
}

/** The request a row of the Inbox stands for, or an empty string for any other row. */
export function secretOfRow(row: JsonRecord | null): string {
  return str(row, 'kind') === 'secret' ? str(row, 'requestId') : '';
}

/** The cards no row of the Inbox stands for, which are drawn above the composer. */
export function secretCardsApart(document: ChatDocument): JsonRecord[] {
  const pings = new Set(arr(obj(document.workDock)?.rows).map((row) => secretOfRow(obj(row))));
  return arr(document.secretRequests)
    .map(obj)
    .filter((card): card is JsonRecord => {
      const id = str(card, 'id');
      return id.length > 0 && !pings.has(id);
    });
}

/** The card a row of the Inbox stands for. In Catch up the bar has the Reply (`replyInBar`). */
export function SecretPing({
  chat,
  row,
  replyInBar = false,
}: {
  chat: RustChat;
  row: JsonRecord;
  replyInBar?: boolean;
}) {
  const context = useContext(PasteContext);
  const paste = context?.paste;
  const id = secretOfRow(row);
  const card = arr(chat.state?.document?.secretRequests)
    .map(obj)
    .find((entry) => str(entry, 'id') === id);
  if (id.length === 0 || card === undefined || card === null) return null;
  return (
    <SecretRequestCard
      chat={chat}
      card={card}
      age={str(row, 'age')}
      replyInBar={replyInBar}
      paste={paste && paste.id === id ? paste : null}
      consumed={() => context?.setPaste(null)}
    />
  );
}

export function SecretRequestCards({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const context = useContext(PasteContext);
  const paste = context?.paste;
  const cards = secretCardsApart(document);
  if (cards.length === 0) return null;
  return (
    <>
      {cards.map((card) => (
        <SecretRequestCard
          key={str(card, 'id')}
          chat={chat}
          card={card}
          paste={paste && paste.id === str(card, 'id') ? paste : null}
          consumed={() => context?.setPaste(null)}
        />
      ))}
    </>
  );
}

function SecretRequestCard({
  chat,
  card,
  age = '',
  replyInBar = false,
  paste,
  consumed,
}: {
  chat: RustChat;
  card: JsonRecord;
  age?: string;
  replyInBar?: boolean;
  paste: PrivatePaste | null;
  consumed: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const id = str(card, 'id');
  const context = useContext(PasteContext);
  const drafts = context?.drafts;
  const setOnScreen = context?.setOnScreen;
  const [name, setName] = useState(() => drafts?.get(id)?.name ?? '');
  const [visible, setVisible] = useState(false);
  // CDXC:ScreenshotMode 2026-12-22 WHY: main's eye button draws the typed secret as it is, so Broadcast mode keeps the
  // field hidden and takes the eye away; a secret shown before Broadcast mode came on is hidden at once.
  const broadcastMode = useBroadcastMode();
  const shown = visible && !broadcastMode;
  const [asText, setAsText] = useState<PrivatePaste['asText'] | null>(null);
  const attachment = isTrue(card, 'attachment');
  const [secret, setSecret] = useState(() => drafts?.get(id)?.secret ?? '');
  const [keepMenuOpen, setKeepMenuOpen] = useState(false);
  const open = isTrue(card, 'open');
  const busy = isTrue(card, 'busy');
  // Kept for the next time the card opens (user, 2026-12-26: a typed but unsent secret stays when the card is closed).
  useEffect(() => {
    if (!open || (secret.length === 0 && name.length === 0)) drafts?.delete(id);
    else drafts?.set(id, { secret, name });
  }, [drafts, id, open, secret, name]);
  useEffect(() => {
    if (!open || setOnScreen === undefined) return;
    setOnScreen((count) => count + 1);
    return () => setOnScreen((count) => count - 1);
  }, [open, setOnScreen]);
  const declineLabel = str(card, 'declineLabel');
  const guard = useAnswerGuard(`${id}:${open}`, [declineLabel]);
  useEffect(() => {
    if (!paste) return;
    if (open && !busy) {
      setVisible(false);
      setSecret(paste.value);
      setAsText(() => paste.asText);
    }
    consumed();
  }, [paste]);
  useEffect(() => {
    if (!open) {
      setSecret('');
      setVisible(false);
      setAsText(null);
      setKeepMenuOpen(false);
    }
  }, [open]);
  // Dictate does not start while this field has the keyboard (`SecretField` in composer/dictationTarget.ts).
  const targets = useOptionalNativeChatUi()?.dictationTargets ?? null;
  const replyOwner = useQuestionReplyOwner();
  const field = useMemo<SecretField>(() => ({}), []);
  useEffect(() => () => targets?.setSecretFocused(field, false), [targets, field]);
  if (!open) {
    // CDXC:Secrets 2026-11-30 DECISION (packages/gx-chat-core/src/extras/secret_requests.rs): a saved card's lock wears the
    // done check's green, and "Got it" in its header row closes it. Desktop: `secret_request_card` in secret_request.rs.
    return (
      <ToneCard
        tone='approval'
        icon='lock'
        iconOnTitle
        hue={isTrue(card, 'saved') ? SINGLE_LINE_CARD.badge.fill : undefined}
        title={str(card, 'label')}
        detail={str(card, 'closedLabel')}
        body={str(card, 'error').length > 0 ? [<ErrorLine key='error' message={str(card, 'error')} />] : undefined}
        trailing={
          isTrue(card, 'dismissible') ? (
            <ToneButton
              kind='secondary'
              label={str(card, 'closeLabel')}
              disabled={busy}
              onPress={() => chat.dispatch({ type: 'answerSecretRequest', requestId: id, dismiss: true })}
            />
          ) : undefined
        }
      />
    );
  }
  const canSave = !busy && secret.trim().length > 0;
  // Waits too: the field may still hold a value from before the card came back in sight.
  const save = guard.press(() => {
    if (canSave) chat.dispatch({ type: 'answerSecretRequest', requestId: id, secret, name });
  });
  const error = str(card, 'error');
  const reply = replyInBar ? null : obj(card.reply);
  const replied = str(card, 'replied');
  const typed = secret.trim();
  const keepRows: MenuRow[] = isTrue(card, 'keepChoice')
    ? arr(card.keepMenu)
        .map(obj)
        .filter((row): row is JsonRecord => row !== null)
    : [];
  return (
    <ToneCard
      tone='approval'
      icon='lock'
      iconOnTitle
      title={str(card, 'label')}
      detail={str(card, 'title')}
      trailing={age.length > 0 ? <Text style={styles.age}>{age}</Text> : undefined}
      body={[
        <SecretReason
          key='reason'
          dispatch={chat.dispatch}
          reason={str(card, 'reason')}
          realReason={str(card, 'realReason') || undefined}
        />,
        attachment ? (
          <TextInput
            key='name'
            style={styles.field}
            editable={!busy}
            value={name}
            onChangeText={setName}
            autoComplete='off'
            importantForAutofill='no'
            autoCapitalize='none'
            autoCorrect={false}
            placeholder='Name, e.g. API_TOKEN'
            placeholderTextColor={P.placeholder}
            accessibilityLabel='Name'
          />
        ) : null,
        <View key='private' style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TextInput
            key='field'
            style={[styles.field, { flex: 1 }]}
            value={secret}
            onChangeText={(text) => { setSecret(text); setAsText(null); }}
            editable={!busy}
            secureTextEntry={!shown}
            textContentType='none'
            autoCapitalize='none'
            autoCorrect={false}
            autoComplete='off'
            importantForAutofill='no'
            spellCheck={false}
            submitBehavior='submit'
            returnKeyType='done'
            onSubmitEditing={save}
            onFocus={() => targets?.setSecretFocused(field, true)}
            onBlur={() => targets?.setSecretFocused(field, false)}
            placeholder={str(card, 'placeholder')}
            placeholderTextColor={P.placeholder}
            accessibilityLabel={str(card, 'label')}
          />
          {broadcastMode ? null : (
            <Pressable
              accessibilityRole='button'
              accessibilityLabel={visible ? 'Hide secret' : 'Show secret'}
              hitSlop={8}
              onPress={() => setVisible(!visible)}
              style={{ padding: 10 }}
            >
              <Glyph name={visible ? 'eye-off' : 'eye'} size={18} color={P.muted} />
            </Pressable>
          )}
        </View>,
        asText && !busy ? (
          <ToneButton
            key='text'
            kind='secondary'
            label='Paste as text'
            onPress={() => {
              asText(secret);
              setSecret('');
              setAsText(null);
              if (attachment) chat.dispatch({ type: 'answerSecretRequest', requestId: id, decline: true });
            }}
          />
        ) : null,
        error.length > 0 ? <ErrorLine key='error' message={error} /> : null,
        replied.length > 0 ? (
          <Text key='replied' style={styles.replied}>
            <Masked text={replied} />
          </Text>
        ) : null,
        <View key='note' style={styles.note}>
          <Glyph name='shield-check' size={13} color={P.muted} />
          <Text style={styles.noteText}>
            <Masked text={str(card, 'note')} />
          </Text>
        </View>,
      ]}
      footerStart={
        keepRows.length > 0
          ? [
              <ToneButton
                key='keep'
                kind='secondary'
                label={`${str(card, 'keepLabel')}: ${str(card, 'keepValueLabel')}`}
                disabled={busy}
                onPress={() => setKeepMenuOpen(true)}
                trailing={<Glyph name='chevron-down' size={13} color={P.muted} />}
              />,
              <MenuSheet
                key='keep-menu'
                title={str(card, 'keepLabel')}
                rows={keepMenuOpen ? keepRows : null}
                onClose={() => setKeepMenuOpen(false)}
                onCommand={(command) => chat.dispatch(command as UserAction)}
              />,
            ]
          : undefined
      }
      footerEnd={[
        reply !== null ? (
          <ToneButton
            key='reply'
            kind='secondary'
            icon='arrow-back-up'
            label='Reply'
            disabled={busy}
            onPress={() =>
              // What is typed in the private field is never part of a reply, and is not kept with one.
              openWorkReply(reply, replyOwner, null, (words) => typed.length >= 4 && words.includes(typed))
            }
          />
        ) : null,
        <ToneButton
          key='decline'
          kind='secondary'
          label={declineLabel}
          disabled={busy}
          onPress={guard.press(() => chat.dispatch({ type: 'answerSecretRequest', requestId: id, decline: true }))}
        />,
        <ToneButton
          key='save'
          kind='primary'
          icon='lock'
          label={str(card, 'saveLabel')}
          disabled={!canSave}
          onPress={save}
        />,
      ]}
    />
  );
}

/**
 * The card's reason as a message's text (`Markdown`): selectable, with its web addresses opening on a tap.
 *
 * CDXC:Secrets 2026-11-25 WHY:
 * #752: the reason was plain text, so a web address in it could not be opened. It is drawn by the chat's own message
 * text view, the way the side question card draws its answer; the secure field is unchanged. Desktop:
 * `secret_request_card` in `apps/desktop/src/app/native_chat/secret_request.rs`.
 */
function SecretReason({
  dispatch,
  reason,
  realReason,
}: {
  dispatch: RustChat['dispatch'];
  reason: string;
  realReason?: string;
}) {
  const P = useTranscriptTheme();
  const env = useMemo<TranscriptEnv>(
    () => ({
      dispatch,
      theme: P,
      simple: false,
      workOpen: false,
      filePreviews: false,
      mutedThinking: false,
      main: false,
    }),
    [dispatch, P]
  );
  return (
    <TranscriptEnvProvider value={env}>
      <Markdown text={reason} realText={realReason} color={P.foreground} />
    </TranscriptEnvProvider>
  );
}

const useStyles = themedStyles((P) => ({
  field: {
    color: P.foreground,
    fontSize: CARD_TEXT_SIZE,
    borderWidth: 1,
    borderColor: P.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: P.background,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  age: { flexShrink: 0, color: P.cardMuted, fontSize: 12 },
  replied: { color: P.muted, fontSize: 13, lineHeight: 18 },
  noteText: {
    flex: 1,
    color: P.muted,
    fontSize: 12,
    lineHeight: 16,
  },
}));
