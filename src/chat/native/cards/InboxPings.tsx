/**
 * The Inbox's Pings header (gx-chat-core `extras::inbox_pings`, the dock's `pings`): "Pings" over
 * the asks at the top of the open Inbox, drawn as the Statuses header is. A tap folds or unfolds
 * the pings (the core keeps the fold); while they show it carries Snooze all, which opens the dock's
 * snooze lengths in a sheet (`onSnoozeAll`), and Mark all read. The phone only lays out what the
 * core gives; an older core sends no `pings` and the rows sit under the Inbox bar as before.
 *
 * CDXC:Coordinators 2026-12-07 SEE-ALSO: the user's decision lives in the main repo's
 * packages/gx-chat-core/src/extras/inbox_pings.rs; the desktop draws the same header
 * (apps/desktop/src/app/native_chat/inbox_pings.rs).
 */
import { Pressable, Text, View } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import { FoldChevron } from '../transcript/foldChevron';
import { animateNextFold } from '../transcript/foldMotion';
import { PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { ASKS_GROUP_NAME } from './inboxLabels';
import { isTrue, obj, str, type JsonRecord } from './json';

/** The dock's Pings header, or null from an older core or with no ping. */
export function dockPings(document: ChatDocument | null): JsonRecord | null {
  return obj(obj(document?.workDock)?.pings);
}

/** Whether the pings show: always without a header, else while it is not folded. */
export function pingsOpen(value: JsonRecord | null): boolean {
  return value === null || !isTrue(value, 'folded');
}

/** The header: the pings' dot, "Pings", Snooze all and Mark all read while open, the chevron. */
export function PingsHeader({
  value,
  dispatch,
  onSnoozeAll,
}: {
  value: JsonRecord;
  dispatch: (action: never) => void;
  onSnoozeAll: (snoozeAll: JsonRecord) => void;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const open = pingsOpen(value);
  const label = str(value, 'label') || ASKS_GROUP_NAME;
  const toggle = obj(value.toggle);
  const snoozeAll = obj(value.snoozeAll);
  const markAll = obj(value.markAllRead);
  const markAllCommand = obj(markAll?.command);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.head, pressed && { backgroundColor: P.ink(0.04) }]}
      onPress={() => {
        if (toggle === null) return;
        animateNextFold();
        dispatch(toggle as never);
      }}
    >
      <Glyph name="circle-dot" size={13} color={P.cardMuted} />
      <View style={styles.headMain}>
        <Text style={styles.headLabel} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {open && snoozeAll !== null ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation?.();
            onSnoozeAll(snoozeAll);
          }}
        >
          {({ pressed }) => (
            <Text style={[styles.action, pressed && { color: P.foreground }]}>
              {str(snoozeAll, 'label') || 'Snooze all'}
            </Text>
          )}
        </Pressable>
      ) : null}
      {open && markAllCommand !== null ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation?.();
            dispatch(markAllCommand as never);
          }}
        >
          {({ pressed }) => (
            <Text style={[styles.action, pressed && { color: P.foreground }]}>
              {str(markAll, 'label') || 'Mark all read'}
            </Text>
          )}
        </Pressable>
      ) : null}
      <FoldChevron open={open} half size={12} color={P.cardMuted} />
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  headMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  headLabel: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.muted },
  action: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.muted },
}));
