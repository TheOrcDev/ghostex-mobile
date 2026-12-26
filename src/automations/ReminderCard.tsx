import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AutomationsCopy } from '../copy';
import { GhostexRadii, GhostexStrokeWidth, GhostexUiScale } from '../theme/palette';
import { readableSecondaryText } from '../theme/sidebarAppearance';
import type { Appearance } from '../theme/useAppearance';
import { formatFullTimestamp, type AutomationReminder } from './model';

/** When it fires, or what became of it: the desktop's words (native_automate/reminders.rs). */
function reminderStatus(reminder: AutomationReminder): string {
  return AutomationsCopy.reminderStatus(
    reminder.status,
    formatFullTimestamp(reminder.status === 'pending' ? reminder.dueAt : reminder.firedAt),
  );
}

/** "R4 · Set by Fix the login page": the chat's title in it is masked while Broadcast mode is on. */
export function reminderSetBy(reminder: AutomationReminder): string {
  const setBy = AutomationsCopy.reminderSetBy(reminder.setBy);
  return reminder.tag.length > 0 ? `${reminder.tag} · ${setBy}` : setBy;
}

/** One reminder an agent set for itself. The texts arrive masked while Broadcast mode is on. */
export const ReminderCard = memo(function ReminderCard({
  reminder,
  message,
  setBy,
  projectName,
  busy,
  appearance,
  onCancel,
}: {
  reminder: AutomationReminder;
  message: string;
  setBy: string;
  /** Only while the list shows every project. */
  projectName: string | undefined;
  busy: boolean;
  appearance: Appearance;
  onCancel: (reminder: AutomationReminder) => void;
}) {
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const pending = reminder.status === 'pending';
  const failed = !pending && reminder.status !== 'sent' && reminder.status !== 'cancelled';
  return (
    <View style={styles.card}>
      <View style={styles.main}>
        <Text style={[styles.message, !pending && styles.past]} numberOfLines={4}>
          {message}
        </Text>
        <Text style={styles.meta} numberOfLines={2}>
          <Text style={failed && styles.failed}>{reminderStatus(reminder)}</Text>
          {projectName !== undefined ? ` · ${projectName}` : ''}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {setBy}
        </Text>
      </View>
      {pending ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={AutomationsCopy.reminderCancelFor(message)}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          hitSlop={8}
          onPress={() => onCancel(reminder)}
          style={({ pressed }) => [styles.cancel, (pressed || busy) && styles.dimmed]}
        >
          <Text style={styles.cancelText}>{AutomationsCopy.reminderCancel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

function createStyles(appearance: Appearance) {
  return StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: GhostexUiScale.chat,
      backgroundColor: appearance.panel,
      borderWidth: GhostexStrokeWidth,
      borderColor: 'transparent',
    },
    main: { flex: 1, minWidth: 0, gap: 4 },
    message: { color: appearance.foreground, fontSize: 14, lineHeight: 19 },
    past: { color: appearance.muted },
    meta: { color: appearance.muted, fontSize: 12, lineHeight: 16 },
    // `danger` is made readable on every wash the app has, which leaves it nearly white; this only sits on the card.
    failed: { color: readableSecondaryText(appearance.dangerHue, appearance.foreground, [appearance.card]) },
    cancel: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 7, backgroundColor: appearance.neutralFill },
    cancelText: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    dimmed: { opacity: 0.5 },
  });
}
