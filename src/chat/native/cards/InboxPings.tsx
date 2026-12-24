/**
 * The Inbox's Pings header (gx-chat-core `extras::inbox_pings`, the dock's `pings`): "Pings" over
 * the asks at the top of the open Inbox, drawn as the Statuses header is. A tap folds or unfolds
 * the pings (the core keeps the fold); a long press opens a sheet that
 * has Snooze all (the dock's snooze lengths) and Mark all as read. The phone only lays out what the
 * core gives; an older core sends no `pings` and the rows sit under the Inbox bar as before.
 *
 * CDXC:Coordinators 2026-12-12 SEE-ALSO: the user's decisions live in the main repo's
 * packages/gx-chat-core/src/extras/inbox_pings.rs; the desktop draws the same header
 * (apps/desktop/src/app/native_chat/inbox_pings.rs).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { CountBadge } from '../../../components/common/CountBadge';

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

/** The header: the pings' dot, "Pings", hold for bulk actions, the chevron. */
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
  const [menu, setMenu] = useState(false);
  const rows: WorkMenuRow[] = [];
  const choices = arr(snoozeAll?.choices)
    .map(obj)
    .filter((choice): choice is JsonRecord => choice !== null);
  if (choices.length) rows.push({ label: str(snoozeAll, 'label') || 'Snooze all', icon: 'moon', snooze: choices });
  if (markAllCommand) {
    rows.push({ label: str(markAll, 'label') || MARK_ALL_READ_LABEL, icon: 'checks', command: markAllCommand });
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
        <DockHeaderEnd open={open} />
      </Pressable>
      {rows.length > 0 ? (
        <Sheet visible={menu} onClose={() => setMenu(false)} title={label}>
          <WorkMenuList
            rows={rows}
            onPick={(command) => {
              setMenu(false);
              dispatch(command as never);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** What the header's Mark all as read says: its accessibility label and its long-press bubble. */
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
 * A dock header's Mark all as read (Suggestions, Finished): a double-check button that runs the core's `markAllInboxRead` (which keeps an Undo toast). A long press shows its
 * name in a small bubble above it, as the desktop's tooltip does on hover. The tap never reaches
 * the header, so it does not fold the section.
 */
export function MarkAllReadButton({
  command,
  dispatch,
  label = MARK_ALL_READ_LABEL,
}: {
  command: JsonRecord;
  dispatch: (action: never) => void;
  /** What it does in this section (the core's `markAllRead.label`): "Approve all", "Mark seen". */
  label?: string;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!hint) return undefined;
    const timer = setTimeout(() => setHint(false), 1500);
    return () => clearTimeout(timer);
  }, [hint]);
  return (
    <View style={styles.markWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={{ top: 11, bottom: 11, left: 8, right: 8 }}
        onPress={() => {
          setHint(false);
          dispatch(command as never);
        }}
        onLongPress={() => setHint(true)}
        style={({ pressed }) => [styles.mark, pressed && { backgroundColor: P.neutralFillPressed }]}
      >
        <Glyph name="checks" size={14} color={P.cardMuted} />
      </Pressable>
      {hint ? (
        <View pointerEvents="none" style={styles.hint}>
          <Text style={styles.hintText} numberOfLines={1}>
            {label}
          </Text>
        </View>
      ) : null}
    </View>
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
  markWrap: {
    position: 'relative',
    flexShrink: 0,
    width: 28,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: { width: 26, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  hint: {
    position: 'absolute',
    bottom: 28,
    right: -4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: P.background,
    borderWidth: 1,
    borderColor: P.border,
  },
  hintText: { fontSize: 13, color: P.foreground },
}));
