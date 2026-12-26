/**
 * The line on the chat box while a typed `/clear` waits for the next message, with Keep this session
 * to take it back (`clear_armed.rs` on desktop, whose place and look this follows: the worktree
 * tray's, attached to the box's top edge). gx-chat-core decides when it shows, what it says and what
 * the next message does (`composer/clear_arm.rs`, which holds the user's decision).
 */

import { Pressable, Text, View } from 'react-native';

import { t } from '../../../i18n';
import type { UserAction } from '../../rust/actions';
import type { ChatDocument } from '../../rust/document';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { GhostexUiScale } from '../../../theme/palette';

export function ClearArmedLine({
  line,
  dispatch,
}: {
  line: NonNullable<ChatDocument['clearArmed']>;
  dispatch: (action: UserAction) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const keepLabel = t(line.keepLabel);
  return (
    <View style={styles.line} accessibilityLiveRegion="polite">
      <Glyph name="alert-triangle" size={14} color={P.muted} />
      <Text style={styles.text}>{t(line.text)}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={keepLabel}
        hitSlop={8}
        onPress={() => dispatch({ type: 'clearKeep' })}
        style={({ pressed }) => [styles.keep, pressed ? styles.pressed : null]}
      >
        <Text style={styles.keepText}>{keepLabel}</Text>
      </Pressable>
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  /** The worktree tray's box (`WorktreeTray.tsx`): its fill and border, ending on the chat box's top edge. */
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: 2,
    paddingLeft: 12,
    paddingRight: 6,
    paddingTop: 5,
    paddingBottom: 6,
    borderRadius: GhostexUiScale.chat,
    backgroundColor: P.panel,
  },
  text: { flex: 1, minWidth: 0, color: P.muted, fontSize: 13, lineHeight: 18 },
  keep: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 6 },
  pressed: { backgroundColor: P.border },
  keepText: { color: P.primary, fontSize: 13, fontWeight: '500' },
}));
