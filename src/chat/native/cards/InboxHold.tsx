/**
 * The Inbox hold: while a finger is on the Inbox's list, its pings and Statuses rows keep the
 * places they had when it landed. A row that arrives meanwhile waits behind a "N new" pill over the
 * list, which takes no room, so it never moves a row under the finger; a tap on the pill shows
 * them. A row that goes (answered, dismissed, snoozed) goes at once, and a row that stays still
 * shows its newest words.
 *
 * CDXC:Coordinators 2026-12-09 SEE-ALSO: the rule and the user's decision (issue #1479) live in
 * gx-chat-core `extras/inbox_hold.rs`; the desktop and web draw it in
 * `native_chat/inbox_hold.rs`. It is copied here because the phone's core answers over a bridge,
 * and a touch needs the rows at once.
 */
import { useEffect, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { themedStyles } from '../transcript/theme';
import { str, type JsonRecord } from './json';

/** The keys held while a finger is on the list: its pings, then its Statuses rows. */
export type InboxHold = { rows: string[]; statuses: string[] };

/** The keys of `rows`, in order: what is held when a finger lands, and again when the pill is tapped. */
export function heldKeys(rows: JsonRecord[]): string[] {
  return rows.map((row) => str(row, 'key')).filter((key) => key.length > 0);
}

/**
 * The rows to draw while `held` is held: the live rows it knows, in its order, and how many live
 * rows it does not know yet (the pill's count). A row without a key always shows, after the held ones.
 */
export function holdRows(held: string[], live: JsonRecord[]): { rows: JsonRecord[]; waiting: number } {
  const byKey = new Map(live.map((row) => [str(row, 'key'), row] as const));
  const rows = held.flatMap((key) => {
    const row = byKey.get(key);
    return row === undefined ? [] : [row];
  });
  const known = new Set(held);
  let waiting = 0;
  for (const row of live) {
    const key = str(row, 'key');
    if (key.length === 0) rows.push(row);
    else if (!known.has(key)) waiting += 1;
  }
  return { rows, waiting };
}

/** The pill's words: "1 new", "2 new". */
export function newLabel(waiting: number): string {
  return `${waiting} new`;
}

/**
 * The Inbox's list inside the hold: a finger landing on it holds the rows (`onHold`), lifting or
 * leaving lets go (`onRelease`, also when the list goes away under it), and the "N new" pill floats
 * over its top while rows wait. A tap on the pill shows them (`onShowWaiting`).
 */
export function InboxHoldArea({
  waiting,
  onHold,
  onRelease,
  onShowWaiting,
  children,
}: {
  waiting: number;
  onHold: () => void;
  onRelease: () => void;
  onShowWaiting: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  // The list folding or closing mid-touch sends no touch end: let go then too.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onRelease, []);
  const label = newLabel(waiting);
  return (
    <View style={styles.area} onTouchStart={onHold} onTouchEnd={onRelease} onTouchCancel={onRelease}>
      {children}
      {waiting > 0 ? (
        <View style={styles.pillRow} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Show ${label}`}
            hitSlop={8}
            style={styles.pill}
            onPress={onShowWaiting}
          >
            <Text style={styles.pillText}>{label}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  // The list inside scrolls in what is left of it (WorkCards.tsx `dockColumn`).
  area: { flexShrink: 1 },
  pillRow: { position: 'absolute', top: 6, left: 0, right: 0, alignItems: 'center' },
  pill: {
    height: 26,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: P.inputBorder,
    backgroundColor: P.cardPanel,
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  pillText: { fontSize: 13, color: P.primary },
}));
