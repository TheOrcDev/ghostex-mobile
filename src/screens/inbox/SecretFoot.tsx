/**
 * What stands under a secret request in Catch up, instead of `RunFoot.tsx`: the private field, where its value goes and
 * how long it is kept, Decline and Save, then the bar's five seats. Reply turns the bar into its own box, apart
 * from the field: words that hold the key stay in it and are not sent.
 *
 * The value lives in this field alone and goes with the item. The desktop's twin is app/native_inbox/run/secret.rs.
 */

import { useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { Glyph } from '../../chat/native/cards/icons';
import { MenuSheet } from '../../chat/native/composer/MenuSheet';
import { replyHoldsKey } from '../../chat/rust/secretLike';
import { InboxCopy } from '../../copy';
import type { InboxRun, InboxRunEntry } from '../../inbox/run';
import { answerInboxSecret, type SecretAnswer } from '../../inbox/secret';
import { GhostexRadii, GhostexStrokeWidth, SidebarPalette } from '../../theme/palette';
import { readableSecondaryText } from '../../theme/sidebarAppearance';
import { useAppearance } from '../../theme/useAppearance';
import { RunButton } from './parts';
import { RunSeats, RunUndo } from './RunFoot';
import { RUN_COLUMN } from './RunItem';

export default function SecretFoot({
  run,
  entry,
  masked,
  reply,
  onReply,
  onLater,
}: {
  run: InboxRun;
  entry: InboxRunEntry;
  masked: (text: string) => string;
  /** The reply being written; null while the bar has its buttons. */
  reply: string | null;
  onReply: (text: string | null) => void;
  onLater: () => void;
}) {
  const appearance = useAppearance();
  const { foreground, muted, border } = appearance;
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);
  const [keep, setKeep] = useState(0);
  const [keeping, setKeeping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const broadcastMode = useBroadcastMode();
  const { secret } = entry.item;
  const project = run.project(entry.project);
  if (secret === null || project === undefined) return null;
  const kept = secret.keeps[keep];
  const typed = value.trim();
  const words = reply?.trim() ?? '';
  const writing = useRef(words);
  writing.current = words;
  const send = async (answer: SecretAnswer): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError('');
    const failed = await answerInboxSecret(project, entry.item, answer);
    setBusy(false);
    if (failed !== null) setError(failed);
    // Words written since then stay.
    else if (answer.type === 'reply' && writing.current === answer.text) onReply(null);
  };
  const save = (): void => {
    if (typed.length === 0) return;
    Keyboard.dismiss();
    void send({ type: 'save', secret: value, ...(kept === undefined ? {} : { keep: kept.value }) });
  };
  const sendReply = (): void => {
    if (replyHoldsKey(words) || (typed.length >= 4 && words.includes(typed))) {
      setError(secret.refuseKeys);
      return;
    }
    Keyboard.dismiss();
    void send({ type: 'reply', text: words });
  };
  const field = [styles.input, { color: foreground, backgroundColor: appearance.input, borderColor: border }];
  const small = (text: string) => <Text style={[styles.small, { color: muted }]}>{text}</Text>;
  return (
    <>
      {error.length > 0 ? (
        <Text
          accessibilityRole="alert"
          style={[
            styles.error,
            { color: readableSecondaryText(SidebarPalette.MENU_DANGER, foreground, [appearance.background]) },
          ]}
        >
          {error}
        </Text>
      ) : null}
      {reply === null ? (
        <>
        <View style={styles.form}>
          <View style={styles.line}>
            <TextInput
              value={value}
              onChangeText={setValue}
              editable={!busy}
              secureTextEntry={!visible || broadcastMode}
              textContentType="none"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              importantForAutofill="no"
              spellCheck={false}
              submitBehavior="submit"
              returnKeyType="done"
              onSubmitEditing={save}
              accessibilityLabel={masked(entry.item.title)}
              placeholder={secret.placeholder}
              placeholderTextColor={muted}
              style={[field, styles.grow]}
            />
            {broadcastMode ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={visible ? 'Hide secret' : 'Show secret'}
                hitSlop={8}
                onPress={() => setVisible(!visible)}
                style={styles.eye}
              >
                <Glyph name={visible ? 'eye-off' : 'eye'} size={19} color={muted} />
              </Pressable>
            )}
          </View>
          {secret.replied.length > 0 ? small(masked(secret.replied)) : null}
          <View style={styles.note}>
            <Glyph name="shield-check" size={14} color={muted} />
            <Text style={[styles.small, styles.grow, { color: muted }]}>{kept?.note ?? secret.note}</Text>
          </View>
          <View style={styles.line}>
            {kept !== undefined ? (
              <RunButton
                label={`${secret.keepLabel}: ${kept.label}`}
                disabled={busy}
                appearance={appearance}
                onPress={() => setKeeping(true)}
              />
            ) : null}
            <RunButton
              label={InboxCopy.decline}
              disabled={busy}
              appearance={appearance}
              testID="inbox-secret-decline"
              onPress={() => void send({ type: 'decline' })}
            />
          </View>
          <RunButton
            label={InboxCopy.savePrivately}
            glyph="lock"
            primary
            grow={false}
            disabled={busy || typed.length === 0}
            appearance={appearance}
            testID="inbox-secret-save"
            onPress={save}
          />
        </View>
        <RunSeats
          seats={{
            reply:
              secret.canReply && !busy
                ? {
                    label: InboxCopy.reply,
                    testID: 'inbox-secret-reply',
                    onPress: () => {
                      setError('');
                      onReply('');
                    },
                  }
                : undefined,
            next: { label: InboxCopy.next, testID: 'inbox-run-next', onPress: onLater },
          }}
        />
        </>
      ) : (
        <View style={styles.form}>
          <TextInput
            autoFocus
            multiline
            value={reply}
            onChangeText={onReply}
            accessibilityLabel={InboxCopy.replyTo(entry.item.title)}
            placeholder={InboxCopy.replyTo(masked(entry.item.title))}
            placeholderTextColor={muted}
            style={[field, styles.reply]}
          />
          <View style={styles.line}>
            <RunButton
              label={InboxCopy.cancel}
              appearance={appearance}
              onPress={() => {
                setError('');
                onReply(null);
              }}
            />
            <RunButton
              label={InboxCopy.send}
              primary
              disabled={busy || words.length === 0}
              appearance={appearance}
              testID="inbox-secret-reply-send"
              onPress={sendReply}
            />
          </View>
        </View>
      )}
      <RunUndo run={run} masked={masked} />
      <MenuSheet
        title={secret.keepLabel}
        rows={keeping ? secret.keeps.map(({ label }, at) => ({ label, checked: at === keep, command: { at } })) : null}
        onClose={() => setKeeping(false)}
        onCommand={(command) => {
          setKeeping(false);
          setKeep(Number(command.at));
        }}
      />
    </>
  );
}

const column = { width: '100%', maxWidth: RUN_COLUMN, alignSelf: 'center' } as const;

const styles = StyleSheet.create({
  form: { ...column, gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  error: { ...column, fontSize: 13, lineHeight: 18, paddingHorizontal: 20, paddingTop: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  eye: { padding: 8 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  small: { fontSize: 13, lineHeight: 18 },
  input: {
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 12,
    borderRadius: GhostexRadii.card,
    borderWidth: GhostexStrokeWidth,
    fontSize: 15,
    lineHeight: 20,
  },
  reply: { maxHeight: 150, textAlignVertical: 'top' },
});
