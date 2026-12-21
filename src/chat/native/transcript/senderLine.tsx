/**
 * Show who sent each message (`chatLook.senderNames`, gx-chat-core `transcript/chat_look.rs`): a line above each turn's
 * final reply with the agent's logo, name and model ("Claude · Opus 5.5"), and a quiet "You" above each of your
 * messages. Tool calls, thinking and the words between them stay unmarked. Port of desktop `sender_line.rs`.
 *
 * CDXC:SessionChat 2026-12-11 SEE-ALSO:
 * packages/gx-chat-core/src/transcript/chat_look.rs (the user decision), apps/desktop/src/app/native_chat/sender_line.rs
 * (the desktop draws the same lines).
 */

import { StyleSheet, Text, View } from 'react-native';

import { AgentMark } from '../cards/agentMark';
import type { ReplySender } from './context';
import type { TranscriptTheme } from './theme';

/** The line's type size (desktop `SENDER_SIZE`). */
const SENDER_SIZE = 12;

/** "Claude · Opus 5.5" with the agent's logo, above a final reply. */
export function ReplySenderLine({ sender, theme }: { sender: ReplySender; theme: TranscriptTheme }) {
  return (
    <View style={styles.line} accessibilityRole="text">
      <AgentMark icon={sender.icon} size={13} />
      <Text numberOfLines={1} style={[styles.text, styles.name, { color: theme.primary }]}>
        {sender.name}
        {sender.model !== null ? <Text style={[styles.model, { color: theme.muted }]}>{` · ${sender.model}`}</Text> : null}
      </Text>
    </View>
  );
}

/** "You" above one of your messages, on the side the message sits. */
export function YouSenderLine({ right, theme }: { right: boolean; theme: TranscriptTheme }) {
  return (
    <Text style={[styles.text, styles.you, { color: theme.muted }, right && styles.right]} accessibilityRole="text">
      You
    </Text>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6, minWidth: 0 },
  text: { fontSize: SENDER_SIZE, lineHeight: 16 },
  name: { fontWeight: '600', flexShrink: 1 },
  model: { fontWeight: '400' },
  you: { fontWeight: '500', marginBottom: 4, alignSelf: 'flex-start' },
  right: { alignSelf: 'flex-end' },
});
