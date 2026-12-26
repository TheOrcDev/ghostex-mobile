/**
 * The Inbox's Pings header (gx-chat-core `extras::inbox_pings`, the dock's `pings`): "Pings" over
 * the asks at the top of the open Inbox, drawn as the Statuses header is. A tap folds or unfolds
 * the pings (the core keeps the fold); its ⋯ and a long press open a sheet that
 * has Snooze all (the dock's snooze lengths), Mark all as read and Dismiss all. The phone only lays out what the
 * core gives; an older core sends no `pings` and the rows sit under the Inbox bar as before.
 *
 * CDXC:Coordinators 2026-12-12 SEE-ALSO: the user's decisions live in the main repo's
 * packages/gx-chat-core/src/extras/inbox_pings.rs; the desktop draws the same header
 * (apps/desktop/src/app/native_chat/inbox_pings.rs).
 */
import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { CountBadge } from '../../../components/common/CountBadge';
import { DotsGlyph } from '../../../components/sessions/icons';

import type { ChatDocument } from '../../rust/document';
import { FoldChevron } from '../transcript/foldChevron';
import { animateNextFold } from '../transcript/foldMotion';
import { PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Sheet } from '../composer/Sheet';
import { Glyph } from './icons';
import { ASKS_GROUP_NAME } from './inboxLabels';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { workActions } from './workActions';
import { WorkMenuList, type WorkMenuRow } from './workItemParts';

/** The dock's Pings header, or null from an older core or with no ping. */
export function dockPings(document: ChatDocument | null): JsonRecord | null {
  return obj(obj(document?.workDock)?.pings);
}

/** Whether the pings show: always without a header, else while it is not folded. */
export function pingsOpen(value: JsonRecord | null): boolean {
  return value === null || !isTrue(value, 'folded');
}

/** The header: "Pings", its count, the ⋯ with what all of them can take at once, the chevron. */
export function PingsHeader({
  value,
  dispatch,
  openOverride,
  onToggle,
}: {
  value: JsonRecord;
  dispatch: (action: never) => void;
  openOverride?: boolean;
  onToggle?: () => void;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const open = openOverride ?? pingsOpen(value);
  const label = str(value, 'label') || ASKS_GROUP_NAME;
  const toggle = obj(value.toggle);
  const snoozeAll = obj(value.snoozeAll);
  const markAll = obj(value.markAllRead);
  const markAllCommand = obj(markAll?.command);
  const dismissAll = obj(value.dismissAll);
  const dismissAllCommand = obj(dismissAll?.command);
  const [menu, setMenu] = useState(false);
  const rows: WorkMenuRow[] = [];
  const choices = arr(snoozeAll?.choices)
    .map(obj)
    .filter((choice): choice is JsonRecord => choice !== null);
  if (choices.length) rows.push({ label: str(snoozeAll, 'label') || 'Snooze all', icon: 'moon', snooze: choices });
  if (markAllCommand) {
    rows.push({ label: str(markAll, 'label') || MARK_ALL_READ_LABEL, icon: 'checks', command: markAllCommand, hint: str(markAll, 'hint') });
  }
  if (dismissAllCommand) {
    rows.push({ label: str(dismissAll, 'label'), icon: 'x', command: dismissAllCommand, hint: str(dismissAll, 'hint') });
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value.count ? `${label}, ${value.count}` : label}
        {...workActions(rows.length ? () => setMenu(true) : undefined)}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.head, pressed && { backgroundColor: P.ink(0.04) }]}
        onPress={() => {
          if (onToggle !== undefined) {
            onToggle();
            return;
          }
          if (toggle === null) return;
          animateNextFold();
          dispatch(toggle as never);
        }}
      >
        <View style={styles.headMain}>
          <Text style={styles.headLabel} numberOfLines={1}>
            {label}
          </Text>
          {/* CDXC:Coordinators 2026-12-10 SEE-ALSO: the count badge sets section headers apart
            (apps/desktop/src/app/native_chat/work_cards.rs `dock_sticky`). */}
          {typeof value.count === 'number' && value.count > 0 ? (
            <CountBadge count={value.count} light={P.light} color="#f472b6" backgroundColor="rgba(244,114,182,0.14)" />
          ) : null}
        </View>
        <DockHeaderEnd open={open}>
          {rows.length > 0 ? <HeaderMore label={label} testID="inbox-pings-more" onPress={() => setMenu(true)} /> : null}
        </DockHeaderEnd>
      </Pressable>
      {rows.length > 0 ? (
        <HeaderMenu label={label} rows={rows} open={menu} onClose={() => setMenu(false)} dispatch={dispatch} />
      ) : null}
    </>
  );
}

/** The ⋯ of a section's header, which opens its `HeaderMenu`. */
export function HeaderMore({ label, testID, onPress }: { label: string; testID: string; onPress: () => void }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`More for ${label}`}
      testID={testID}
      hitSlop={{ top: 9, bottom: 9, left: 14, right: 2 }}
      onPress={onPress}
      style={({ pressed }) => [styles.endBox, styles.more, pressed && { backgroundColor: P.neutralFillPressed }]}
    >
      <DotsGlyph size={16} color={P.cardMuted} />
    </Pressable>
  );
}

/** What a section's rows can take at once. It stands beside the header, not in it: a tap in it would fold the section. */
export function HeaderMenu({
  label,
  rows,
  open,
  onClose,
  dispatch,
}: {
  label: string;
  rows: WorkMenuRow[];
  open: boolean;
  onClose: () => void;
  dispatch: (action: never) => void;
}) {
  return (
    <Sheet visible={open} onClose={onClose} title={label}>
      <WorkMenuList
        rows={rows}
        onPick={(command) => {
          onClose();
          dispatch(command as never);
        }}
      />
    </Sheet>
  );
}

/** What the header's Mark all as read says. */
const MARK_ALL_READ_LABEL = 'Mark all as read';

/**
 * A section header's right padding inside the dock's list: the Inbox bar's (`dockHead`, 6) less the
 * list's (`dockRows`, 4), so the header's chevron box ends where the bar's does.
 */
export const DOCK_HEADER_PAD_R = 2;

/**
 * The end of an Inbox section header (Pings, Suggestions, Finished, In progress, Snoozed, Recent):
 * its buttons, then the chevron, each in the Inbox bar's 28 by 26 button box, 2 apart, so they line
 * up with the bar's chevron and the chevron is the bar's size.
 *
 * CDXC:Coordinators 2026-12-12 SEE-ALSO: the user's decision is on `DOCK_CHEVRON` in the main repo's
 * apps/desktop/src/app/native_chat/work_cards.rs ("pls make the chevron and the 3 dots buttons align
 * here on the right with the ones on the titlebar of the inbox").
 */
export function DockHeaderEnd({ open, children }: { open: boolean; children?: ReactNode }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <View style={styles.end}>
      {children}
      <View style={styles.endBox}>
        <FoldChevron open={open} half size={14} color={P.cardMuted} />
      </View>
    </View>
  );
}

/**
 * Clears a header's rows with one tap: two check marks, whose words (`label`) a screen reader says. The core keeps an
 * Undo toast. The tap never reaches the header, so it does not fold the section.
 *
 * CDXC:Inbox 2026-12-26 SEE-ALSO: the user's decision, no such button in words, is on `canClearFinished` in
 * src/inbox/clearAll.ts.
 */
export function ClearButton({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }}
      onPress={onPress}
      style={({ pressed }) => [styles.endBox, styles.more, pressed && { backgroundColor: P.neutralFillPressed }]}
    >
      <Glyph name="checks" size={16} color={P.cardMuted} />
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: DOCK_HEADER_PAD_R,
    borderRadius: 8,
  },
  headMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  headLabel: { flexShrink: 1, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.muted },
  // The Inbox bar's button box (WorkCards.tsx `dockHeadButton`) and its gap (`HEAD_GAP`).
  end: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  endBox: { width: 28, height: 26, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  more: { borderRadius: 6 },
}));
