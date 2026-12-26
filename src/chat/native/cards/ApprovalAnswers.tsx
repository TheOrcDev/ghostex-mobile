/**
 * A waiting approval's answers as rows: each with its words and what it covers under them. One look for every place
 * that shows a thread's approval outside its own chat (the report, the Needs you sheet, the Inbox and the Work sheet).
 * The words and `answerRows` come from the chat core (`packages/gx-chat-core/src/extras/relayed_approvals.rs`, which
 * holds the user's decision). Desktop: `native_chat/relayed_answers.rs`; the phone has no number keys, so no numbers.
 */

import { Pressable, Text, View } from 'react-native';

import type { RustChat } from '../../rust/useRustChat';
import { SidebarPalette } from '../../../theme/palette';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { ANSWER_TOUCH, useAnswerGuard } from './AnswerGuard';
import { arr, isTrue, obj, realStr, str, type JsonRecord } from './json';

export function ApprovalAnswers({ card, dispatch }: { card: JsonRecord; dispatch: RustChat['dispatch'] }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const key = str(card, 'key');
  const busy = isTrue(card, 'busy');
  const guard = useAnswerGuard(
    key,
    arr(card.choices).map((choice) => realStr(choice, 'label')),
  );
  return (
    <View style={styles.rows}>
      {arr(card.choices)
        .map(obj)
        .map((choice, index) => {
          if (choice === null) return null;
          const label = str(choice, 'label');
          const hint = str(choice, 'hint') || str(choice, 'tooltip');
          return (
            <Pressable
              {...ANSWER_TOUCH}
              key={`answer:${index}`}
              accessibilityRole="button"
              accessibilityLabel={hint.length > 0 ? `${label}. ${hint}` : label}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={guard.press(() => dispatch({ type: 'answerRelayedApproval', key, choice: index }))}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: P.ink(0.12) },
                busy && { opacity: 0.5 },
              ]}
            >
              <Text style={[styles.label, str(choice, 'tone') === 'deny' && { color: SidebarPalette.ROW_APPROVAL }]}>
                {label}
              </Text>
              {hint.length > 0 ? <Text style={styles.hint}>{hint}</Text> : null}
            </Pressable>
          );
        })}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  rows: { alignSelf: 'stretch', gap: 6 },
  row: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.ink(0.14),
    backgroundColor: P.ink(0.05),
  },
  label: { color: P.foreground, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  hint: { color: P.cardMuted, fontSize: 13, lineHeight: 18 },
}));
