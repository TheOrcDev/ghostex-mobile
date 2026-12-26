/**
 * The working card (`workingCard`, decided in packages/gx-chat-core/src/extras/working_card.rs). Port
 * of desktop `working_card.rs`: one row with the spark and the working or worked line, right above
 * the cards and the composer, so the transcript's visible area ends above it and nothing scrolls
 * under it. The pills it used to carry sit in the chat box's strip (`PillsStrip.tsx`). It never
 * opens; while the scroll-to-bottom pill shows, a tap anywhere on the card scrolls to the bottom
 * (otherwise a tap does nothing). The inverted transcript already keeps a short conversation at its
 * bottom, right above this row.
 *
 * A label longer than the card is cut with an ellipsis, a tool's file paths shortened to their file
 * names (the core's `labelParts`); pressing and holding the card shows the whole label in a bubble
 * above it, as hovering does on the desktop.
 */

import { memo, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { ChatDocument, WorkingCard as WorkingCardValue } from '../../rust/document';
import { useTranscriptBottomStore } from '../transcript/bottomStore';
import { QUIET_ICON_GAP, QUIET_LINE_HEIGHT, QUIET_TEXT_SIZE, quietDim } from '../transcript/quietWork';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { isTrue, num, obj, str } from './json';
import { chatCardsShown, COMPOSER_TOP_PADDING, STACK_GAP } from './NativeChatCards';
import { PulseDot, Spinner } from './primitives';
import { ProgressTrack, VISUAL, WorkingSpark } from './WorkingStrip';
import { columnPercentStyle, useTranscriptColumnPercent } from '../transcript/rowWidth';

/** The transcript rows' column (`Transcript.tsx` `ROW_MAX_WIDTH`), widened like the rows by ../transcript/rowWidth.ts. */
const ROW_MAX_WIDTH = 768;
const HEADER_PAD_Y = 6;
/** The line's height, the pills' 22 it was sized for, so the bar keeps its height (desktop `LINE_HEIGHT`). */
const LINE_HEIGHT = 22;

/**
 * The gap between the card's bottom edge and the chat box's top edge when nothing stacks between
 * them; the composer brings 6 of it (`NativeComposer.tsx` `root.paddingTop`), the card's row the rest.
 *
 * CDXC:SessionChat 2026-10-18 DECISION:
 * User, pointing at the gap between the working card and the chat box: "reduce the margin here to
 * 9px". A card stacked under the working card sits `STACK_GAP` below it instead (the 2026-10-23
 * decision in `NativeChatCards.tsx`). Desktop: `WORKING_CARD_GAP` in
 * apps/desktop/src/app/native_chat/working_card.rs.
 */
const BOX_GAP = 9;
/*
 * CDXC:SessionChat 2026-10-20 DECISION:
 * User: "i want clicking anywhere on the bar that's above the composer to scroll to the bottom (when the scroll to bottom button is shown) so i dont need to click specifically on that button". The card's own press scrolls to the bottom while the pill shows. Desktop: `render_working_card` in apps/desktop/src/app/native_chat/working_card.rs.
 */

/** Nothing stacks between the card and the chat box: no card band and nothing above the box in the composer. */
function sitsOnBox(document: ChatDocument): boolean {
  return (
    !chatCardsShown(document) &&
    document.incomingDraft === null &&
    !document.note.open &&
    document.catchUp?.open !== true &&
    obj(document.suggestions) === null &&
    document.runLocation === undefined
  );
}

/** The card's share of the gap under it: the card band brings its own top padding, the composer 6. */
export function cardGap(document: ChatDocument): number {
  if (sitsOnBox(document)) return BOX_GAP - COMPOSER_TOP_PADDING;
  return chatCardsShown(document) ? 0 : STACK_GAP - COMPOSER_TOP_PADDING;
}

/** Whether the working card draws a bar (the same test `WorkingCard` returns null on). */
export function workingCardShown(document: ChatDocument): boolean {
  const card = document.workingCard;
  // Status line in the chat: the line is the transcript's last row instead (`StatusTail`), unless
  // the chat is empty and has no row to end with (gx-chat-core `inTranscript`).
  if (card?.inTranscript === true) return false;
  return card !== undefined && card.visible === true && card.label !== null;
}

/** Whether the transcript ends with the status row (`StatusTail`): the core draws the line in the transcript (`inTranscript`: Status line in the chat is on and the transcript has rows), the list has rows and the card would show (desktop `status_tail_wanted`). */
export function statusTailShown(document: ChatDocument, rowCount: number): boolean {
  const card = document.workingCard;
  return (
    card?.inTranscript === true && rowCount > 0 && card !== undefined && card.visible === true && card.label !== null
  );
}

/** How long a finished turn's "Worked for" line stays (desktop working_card.rs `WORKED_LINE_MS`). */
const WORKED_LINE_MS = 60_000;

/**
 * The turn ended more than a minute ago, so its "Worked for" line has gone (the time stays on the
 * turn's own row in the chat); the caller draws again when the minute is up. False while the agent
 * works, and with an older core that sends no `workedAtMs`. Desktop: `worked_line_spent` and
 * `wake_when_worked_line_ends` in apps/desktop/src/app/native_chat/working_card.rs.
 *
 * CDXC:Coordinators 2026-11-11 DECISION:
 * User, picking on the chat box bars page: "Worked for 28s" and what changed stay for one minute
 * after the turn ends, then go; an idle chat with a dock shows only the count, and a chat with no
 * dock loses its status bar the same minute later.
 */
export function useWorkedLineSpent(card: WorkingCardValue | undefined): boolean {
  const at = card?.phase === 'worked' && typeof card.workedAtMs === 'number' ? card.workedAtMs : null;
  const [, wake] = useState(0);
  useEffect(() => {
    if (at === null) return undefined;
    const left = at + WORKED_LINE_MS - Date.now();
    if (left <= 0) return undefined;
    const timer = setTimeout(() => wake((n) => n + 1), left + 50);
    return () => clearTimeout(timer);
  }, [at]);
  return at !== null && Date.now() - at >= WORKED_LINE_MS;
}

/**
 * The status the dock's bar carries at its left instead of the card (`WorkCards.tsx` `WorkDock`):
 * the card's value when it would show above the chat box, null when it would not, the transcript
 * draws it as its last row, or its Worked line's minute is up (desktop `dock_status_card`).
 */
export function dockStatusCard(document: ChatDocument, spent: boolean): WorkingCardValue | null {
  const card = document.workingCard;
  if (card === undefined || card.visible !== true || card.label === null) return null;
  if (card.inTranscript === true || spent) return null;
  return card;
}

/**
 * The card's line: the lead glyph and the label, cut with an ellipsis at its end, then a live
 * activity's numbers. The card draws it in its capsule and the dock's bar at its left (desktop
 * `working_line_in_bar`).
 */
export function WorkingLine({ card }: { card: WorkingCardValue }) {
  const styles = useStyles();
  const label = card.label ?? '';
  const strong = card.labelKind === 'tool' || card.labelKind === 'activity';
  const parts = card.labelParts ?? [];
  const textStyle = strong ? styles.labelStrong : styles.label;
  return (
    <>
      <Lead card={card} />
      <View style={styles.labelSlot}>
        <Text style={textStyle} numberOfLines={1} ellipsizeMode="tail">
          {parts.length > 0
            ? parts.map((part, index) => (
                <Text key={index} style={part.dim === true ? styles.dim : null}>
                  {part.text}
                </Text>
              ))
            : label}
        </Text>
        {card.labelKind === 'activity' ? <ActivityTrailing activity={obj(card.activity)} /> : null}
      </View>
    </>
  );
}

/**
 * The dock's bar at its left while the agent has not started or its Worked line's minute is up:
 * the Worked line's look with a plain circle and "Idle", so the bar's left is never empty
 * (desktop `idle_line_in_bar`; CDXC:Coordinators 2026-11-26 in `WorkCards.tsx` `DockHeader`).
 */
export function IdleLine() {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <>
      <View style={styles.sparkBox}>
        <Glyph name="circle" size={VISUAL.sparkSize} color={P.muted} />
      </View>
      <View style={styles.labelSlot}>
        <Text style={styles.label} numberOfLines={1} ellipsizeMode="tail">
          Idle
        </Text>
      </View>
    </>
  );
}

export function WorkingCard({
  document,
  hidden = false,
}: {
  document: ChatDocument;
  /** The dock's bar carries the status instead, or the Worked line's minute is up. */
  hidden?: boolean;
}) {
  const styles = useStyles();
  const columnWidth = columnPercentStyle(useTranscriptColumnPercent());
  const awayFromBottom = useTranscriptBottomStore((store) => store.awayFromBottom);
  const jumpToBottom = useTranscriptBottomStore((store) => store.jumpToBottom);
  const [held, setHeld] = useState(false);
  const card = document.workingCard;
  if (hidden || card === undefined || card.visible !== true || card.label === null) return null;
  // Status line in the chat: the line is the transcript's last row instead (`StatusTail`).
  if (card.inTranscript === true) return null;
  const showJump = awayFromBottom && jumpToBottom !== null;
  const label = card.label;
  return (
    <View style={styles.row}>
      <View style={[styles.column, columnWidth, { paddingBottom: cardGap(document) }]}>
        <Pressable
          onPress={showJump ? () => jumpToBottom?.() : undefined}
          onLongPress={() => setHeld(true)}
          onPressOut={() => setHeld(false)}
          accessibilityRole="summary"
          accessibilityLabel={card.ariaLabel}
          style={styles.card}
        >
          <WorkingLine card={card} />
        </Pressable>
        {held ? (
          <View pointerEvents="none" style={styles.bubble}>
            <Text style={styles.bubbleText}>{label}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Status line in the chat (`chatLook.statusInTranscript`, gx-chat-core `transcript/chat_look.rs`):
 * the card's line drawn as the transcript's last row while the agent works (or a compaction runs),
 * in the quiet style's type (12.5pt on a 20pt line, dim), instead of the capsule above the chat box.
 * When the turn ends the row goes and that reply's Worked line keeps the time. The pills and armed
 * timers stay in the chat box's strip. The spark and the activity's loader animate on the native
 * driver inside this row alone, so the transcript's rows never draw again for its frames.
 *
 * CDXC:SessionChat 2026-11-07 SEE-ALSO:
 * packages/gx-chat-core/src/transcript/chat_look.rs (the user decision; an opt-in alternative to the 2026-10-18 DECISION in packages/gx-chat-core/src/extras/working_card.rs, which still describes the default), apps/desktop/src/app/native_chat/status_tail.rs (the desktop's row).
 */
export const StatusTail = memo(function StatusTail({ document }: { document: ChatDocument }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const card = document.workingCard;
  if (card === undefined || card.label === null) return null;
  const named = card.labelKind === 'tool' || card.labelKind === 'activity';
  const parts = card.labelParts ?? [];
  const activity = obj(card.activity);
  const percent = num(activity, 'percent');
  const spoken = [
    card.label,
    str(activity, 'elapsedLabel'),
    str(activity, 'tokens'),
    percent !== null ? `${percent}%` : '',
  ]
    .filter((part) => part.length > 0)
    .join(', ');
  return (
    <View accessibilityRole="summary" accessibilityLiveRegion="polite" accessibilityLabel={spoken} style={styles.tail}>
      <Lead card={card} />
      <View style={[styles.labelSlot, styles.tailSlot]}>
        <Text
          style={[styles.tailLabel, { color: named ? P.muted : quietDim(P) }]}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {parts.length > 0
            ? parts.map((part, index) => (
                <Text key={index} style={part.dim === true ? { color: quietDim(P) } : null}>
                  {part.text}
                </Text>
              ))
            : card.label}
        </Text>
        {card.labelKind === 'activity' ? <ActivityTrailing activity={activity} /> : null}
      </View>
    </View>
  );
});

/**
 * Scroll-to-bottom on its own over the transcript's bottom edge, while the reader is away from the
 * bottom: a round ↓ button at the right, right above the Inbox dock (or the working card or chat box
 * when there is no dock), its right edge on theirs.
 *
 * CDXC:SessionChat 2026-11-26 SEE-ALSO: The user's words ("place it on the right side above the
 * inbox as a button pointing down ... same bg style as the header of the inbox ... outline like
 * pills do") are on desktop `scroll_bottom.rs` `render_jump_down`. Its face is the open Inbox
 * header's (`dockSurface` fill under `dockHeadOpen`'s tint in WorkCards.tsx) and its edge the pills'
 * outline (`pill` in ChatPills.tsx).
 *
 * CDXC:SessionChat 2026-11-12 DECISION:
 * User picked layout A of the "Phone chat box: a cleaner bottom bar" page (Q2727): the ↓ leaves the
 * chat box's pill strip and always floats here, so the strip holds only the chat's pills. Supersedes
 * the ↓ riding at the strip's left while the strip showed (desktop `render_lone_scroll_bottom` still
 * steps aside for its strip).
 */
export function LoneScrollBottom() {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const columnWidth = columnPercentStyle(useTranscriptColumnPercent());
  const awayFromBottom = useTranscriptBottomStore((store) => store.awayFromBottom);
  const jumpToBottom = useTranscriptBottomStore((store) => store.jumpToBottom);
  if (!awayFromBottom || jumpToBottom === null) {
    return null;
  }
  return (
    <View pointerEvents="box-none" style={styles.lone}>
      <View pointerEvents="box-none" style={[styles.loneColumn, columnWidth]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scroll to bottom"
          onPress={() => jumpToBottom()}
          hitSlop={8}
          style={styles.jumpDown}
        >
          {({ pressed }) => (
            <>
              <View style={[styles.jumpDownTint, pressed && styles.jumpDownTintPressed]} />
              <Glyph name="arrow-down" size={16} color={P.primary} />
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function Lead({ card }: { card: WorkingCardValue }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  if (card.labelKind === null) return null;
  if (card.labelKind === 'activity') {
    return (
      <View style={styles.sparkBox}>
        {isTrue(obj(card.activity), 'shellsRunning') ? (
          <Spinner size={14} color={P.controlPrimary} />
        ) : (
          <PulseDot size={6} color={P.controlPrimary} active />
        )}
      </View>
    );
  }
  if (card.labelKind === 'worked') {
    return (
      <View style={styles.sparkBox}>
        <Glyph name="check" size={VISUAL.sparkSize} color={P.muted} />
      </View>
    );
  }
  return card.working ? <WorkingSpark /> : null;
}

/** A live activity's progress track, clock, tokens and percent after its label (compaction). */
function ActivityTrailing({ activity }: { activity: Record<string, unknown> | null }) {
  const styles = useStyles();
  if (activity === null) return null;
  const percent = num(activity, 'percent');
  const indeterminate = isTrue(activity, 'indeterminate');
  const elapsed = str(activity, 'elapsedLabel');
  const tokens = str(activity, 'tokens');
  return (
    <>
      {percent !== null || indeterminate ? (
        <View style={styles.track}>
          <ProgressTrack percent={percent} />
        </View>
      ) : null}
      {elapsed.length > 0 ? <Text style={styles.numbers}>{elapsed}</Text> : null}
      {tokens.length > 0 ? <Text style={styles.numbers}>{tokens}</Text> : null}
      {percent !== null ? <Text style={styles.numbers}>{`${percent}%`}</Text> : null}
    </>
  );
}

const useStyles = themedStyles((P) => ({
  /** Its own row above the cards and the composer, in the rows' column. */
  row: {
    width: '100%',
    alignItems: 'center',
  },
  column: {
    width: '100%',
    maxWidth: ROW_MAX_WIDTH,
    paddingHorizontal: 12,
  },
  /** Scroll-to-bottom alone over the transcript's bottom edge, at the card's right end. */
  lone: {
    position: 'absolute',
    left: 0,
    right: 0,
    // The toasts' height over the transcript's bottom edge (`SCROLL_BOTTOM.bottom` in
    // Transcript.tsx), just above the dock, the card or the box (desktop `render_jump_down`).
    bottom: 4,
    alignItems: 'center',
  },
  loneColumn: {
    width: '100%',
    maxWidth: ROW_MAX_WIDTH,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    // The dock's and the working card's column (`dockColumn` in WorkCards.tsx, `column` above).
    paddingHorizontal: 12,
  },
  jumpDown: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: P.ink(0.1),
    backgroundColor: P.cardPanel,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  jumpDownTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: P.ink(0.035),
  },
  jumpDownTintPressed: {
    backgroundColor: P.ink(0.035 + 0.08),
  },
  card: {
    minHeight: LINE_HEIGHT + HEADER_PAD_Y * 2,
    paddingHorizontal: 12,
    paddingVertical: HEADER_PAD_Y,
    flexDirection: 'row',
    alignItems: 'center',
    gap: VISUAL.gap,
    // A capsule (desktop working_card.rs).
    borderRadius: 999,
    overflow: 'hidden',
    // The fill of the chat box under it and of your messages.
    backgroundColor: P.panel,
  },
  /** The whole label while the card is held, above the card, so the card keeps its height. */
  bubble: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: '100%',
    marginBottom: -2,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.inputBorder,
    backgroundColor: P.cardPanel,
  },
  bubbleText: {
    color: P.foreground,
    fontSize: 13,
    lineHeight: 19.5,
  },
  sparkBox: {
    width: VISUAL.sparkBox,
    height: VISUAL.sparkBox,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelSlot: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: VISUAL.gap,
  },
  label: {
    flexShrink: 1,
    color: P.muted,
    fontSize: VISUAL.fontSize,
    lineHeight: VISUAL.fontSize * 1.5,
  },
  labelStrong: {
    flexShrink: 1,
    color: P.foreground,
    fontSize: VISUAL.fontSize,
    lineHeight: VISUAL.fontSize * 1.5,
  },
  dim: {
    color: P.muted,
  },
  numbers: {
    flexShrink: 0,
    color: P.muted,
    fontSize: VISUAL.fontSize,
    fontVariant: ['tabular-nums'],
  },
  track: {
    width: 48,
    flexShrink: 0,
  },
  /** The status row: no capsule, the quiet style's line height and gap; its glow stays within the row. */
  tail: {
    minHeight: QUIET_LINE_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: QUIET_ICON_GAP,
    overflow: 'hidden',
  },
  tailSlot: {
    gap: QUIET_ICON_GAP,
  },
  tailLabel: {
    flexShrink: 1,
    fontSize: QUIET_TEXT_SIZE,
    lineHeight: QUIET_LINE_HEIGHT,
  },
}));
