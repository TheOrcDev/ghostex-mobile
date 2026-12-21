import type { PressableProps } from 'react-native';
import { Text } from 'react-native';
import { PROSE_SIZE, themedStyles } from '../transcript/theme';

/**
 * CDXC:Coordinators 2026-12-12 DECISION: On phones use long press instead of tiny ellipses in Work and Inbox, including the headers. Supersedes the phone's December 10 Pings menu button.
 */
export function workActions(open: (() => void) | undefined, hint?: string): PressableProps {
  if (!open) return { accessibilityHint: hint };
  return {
    onLongPress: open,
    accessibilityHint: [hint, 'Touch and hold for actions'].filter(Boolean).join('. '),
    accessibilityActions: [{ name: 'showActions', label: 'Show actions' }],
    onAccessibilityAction: ({ nativeEvent }) => {
      if (nativeEvent.actionName === 'showActions') open();
    },
  };
}

export function HoldHint({ children }: { children: string }) {
  const styles = useStyles();
  return <Text style={styles.hint}>{children}</Text>;
}

const useStyles = themedStyles((P) => ({
  hint: { color: P.cardMuted, fontSize: PROSE_SIZE - 2, textAlign: 'center', paddingVertical: 6 },
}));
