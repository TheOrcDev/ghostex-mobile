/**
 * The private secret request cards above the composer (`secretRequests` in the chat core's
 * document, `packages/gx-chat-core/src/extras/secret_requests.rs`): an agent asked for a
 * password, key or token with `ghostex secret request`. Port of desktop `secret_request.rs`.
 *
 * The typed value lives only in this card's own state, in a secure field, until Save sends it
 * once with the `answerSecretRequest` action; it is never echoed through the core's document or
 * the composer draft. The field is cleared when its card closes.
 *
 * CDXC:Secrets 2026-12-05 DECISION (packages/gx-chat-core/src/extras/secret_requests.rs): the open card's Keep
 * button opens the core's `keepMenu` (No expiry, preselected; 1 week; 1 month) in the chat's menu sheet; the pick
 * goes with Save. It shows only when the computer keeps the file for the time picked (`keepChoice`).
 */

import { Masked } from '../../../broadcast/Masked';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import { createContext, useContext, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import type { ChatDocument } from '../../rust/document';
import { MenuSheet, type MenuRow } from '../composer/MenuSheet';
import type { RustChat } from '../../rust/useRustChat';
import { Glyph } from './icons';
import { ErrorLine } from './ErrorLine';
import { arr, isTrue, str, type JsonRecord, obj } from './json';
import { CARD_TEXT_SIZE } from './primitives';
import { SINGLE_LINE_CARD } from '../transcript/singleLineCard';
import { ToneButton, ToneCard } from './ToneCard';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { TranscriptEnvProvider, useOptionalNativeChatUi, type TranscriptEnv } from '../transcript/context';
import { Markdown } from '../transcript/markdown/Markdown';
import type { SecretField } from '../composer/dictationTarget';

/**
 * Whether the chat has an open (unanswered) secret request card.
 *
 * CDXC:Secrets 2026-11-18 WHY:
 * #648: a secret typed into the card could end up in the chat box. Here the composer took the keyboard on its own
 * whenever a draft arrived from another device, a send settled or the core put text back (`onFocusRequested` in
 * `rust/composer.ts`), and when a hardware keyboard moved to the chat's pane, so a password being typed in the card
 * went on into the chat box. While a card is open those automatic moves are skipped (`NativeComposer.tsx`); the
 * composer still takes the keyboard when it is tapped.
 */
export function secretRequestOpen(document: ChatDocument | null): boolean {
  return arr(document?.secretRequests)
    .map(obj)
    .some((card) => card !== null && isTrue(card, 'open'));
}

// Scoped to one mounted chat. The stack itself only mounts once the
// server request or local attachment card is visible.
type PrivatePaste = { id: string; value: string; asText: (text: string) => void };
const PasteContext = createContext<{
  paste: PrivatePaste | null;
  setPaste: (paste: PrivatePaste | null) => void;
} | null>(null);

export function PrivatePasteProvider({ children }: { children: ReactNode }) {
  const [paste, setPaste] = useState<PrivatePaste | null>(null);
  return <PasteContext.Provider value={{paste, setPaste}}>{children}</PasteContext.Provider>;
}

export function usePrivatePaste(chat: RustChat) {
  const context = useContext(PasteContext);
  return (value: string, asText: PrivatePaste['asText']) => {
    const card = arr(chat.state?.document?.secretRequests).map(obj)
      .find(row => row && isTrue(row, 'open') && !isTrue(row, 'busy'));
    const id = card ? str(card, 'id') : 'composer-secret';
    context?.setPaste({id, value, asText});
    if (!card) chat.dispatch({ type: 'answerSecretRequest', requestId: id, open: true });
  };
}

export function SecretRequestCards({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const context = useContext(PasteContext);
  const paste = context?.paste;
  const cards = arr(document.secretRequests)
    .map(obj)
    .filter((card): card is JsonRecord => card !== null && str(card, 'id').length > 0);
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
  paste,
  consumed,
}: {
  chat: RustChat;
  card: JsonRecord;
  paste: PrivatePaste | null;
  consumed: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [name, setName] = useState('');
  const [visible, setVisible] = useState(false);
  // CDXC:ScreenshotMode 2026-12-22 WHY: main's eye button draws the typed secret as it is, so Broadcast mode keeps the
  // field hidden and takes the eye away; a secret shown before Broadcast mode came on is hidden at once.
  const broadcastMode = useBroadcastMode();
  const shown = visible && !broadcastMode;
  const [asText, setAsText] = useState<PrivatePaste['asText'] | null>(null);
  const attachment = isTrue(card, 'attachment');
  const [secret, setSecret] = useState('');
  const [keepMenuOpen, setKeepMenuOpen] = useState(false);
  const id = str(card, 'id');
  const open = isTrue(card, 'open');
  const busy = isTrue(card, 'busy');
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
  const save = () => {
    if (canSave) chat.dispatch({ type: 'answerSecretRequest', requestId: id, secret, name });
  };
  const error = str(card, 'error');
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
        <ToneButton
          key='decline'
          kind='secondary'
          label={str(card, 'declineLabel')}
          disabled={busy}
          onPress={() => chat.dispatch({ type: 'answerSecretRequest', requestId: id, decline: true })}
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
  noteText: {
    flex: 1,
    color: P.muted,
    fontSize: 12,
    lineHeight: 16,
  },
}));
