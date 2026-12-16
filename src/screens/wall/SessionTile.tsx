/**
 * One session on the session wall (the session wall design): its agent icon and title, its status badge (the
 * row's dot, or a folded coordinator's stack, plus a word, `badge.ts`) with the row's time label, and its live
 * thumbnail, the newest lines of its screen at a size that stays readable instead of the whole screen shrunk. A tap
 * opens the session and a long press opens its menu, through the same actions as its list row. When the badge changes
 * while the tile is on screen, a ring in the new status colour marks the tile for a moment. A worktree session its
 * parent project lists names its worktree's branch with the list row's badge (`WorktreeBadge`), also to VoiceOver.
 *
 * In the Unified list (`UnifiedSessionTile`) the badge is the Unified card's own status (its icon, word and working
 * timer, or its age), which the Unified list draws and hands over, so a tile says what its card says.
 */

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { maskTerminalLinePreserveCells, useKnownMaskValues } from '../../broadcast/mask';
import { useWasmMaskedText } from '../../broadcast/wasmMask';
import type { MenuAnchor } from '../../components/sessions/ContextMenu';
import { CoordinatorGlyph, CrownGlyph } from '../../components/sessions/icons';
import { STATUS_DOT_SIZE, useSidebarInk } from '../../components/sessions/rows';
import { useRowLabelClock, WorktreeBadge } from '../../components/sessions/SessionRow';
import { QuotaCountdownBadge } from '../../components/sessions/QuotaCountdownBadge';
import {
  COMPLETION_FLASH_MS,
  quotaBadgeAccessibilityLabel,
  quotaCountdownBadge,
  rowTimeLabel,
  shownFoldedStatus,
} from '../../components/sessions/sessionStatus';
import { OverlappedDots } from '../../components/sessions/StatusDotStack';
import type { SessionItem } from '../../contract/grouping';
import { agentIconTint, resolveAgentIconId, type GhostexSession } from '../../contract/mobileSummary';
import { SessionCopy, WallCopy } from '../../copy';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { GhostexRadii, neutralButtonFills } from '../../theme/palette';
import type { SidebarAppearance } from '../../theme/sidebarAppearance';
import { statusBadge } from './badge';
import { THUMB_LINES, useWallPreviewStore } from './previews';

/** The thumbnail's line height; with `THUMB_LINES` lines it fixes the thumbnail's height (11 / 15). */
const THUMB_LINE_HEIGHT = 15;
const THUMB_PADDING = 8;
const MONOSPACE = Platform.select({ ios: 'Menlo', default: 'monospace' });

export type SessionTileProps = {
  item: SessionItem;
  /** `machineId:sessionId`, under which the thumbnail is kept. */
  sessionKey: string;
  appearance: SidebarAppearance;
  onPress: () => void;
  onMenu: (anchor: MenuAnchor) => void;
};

export default function SessionTile({ item, sessionKey, appearance, onPress, onMenu }: SessionTileProps) {
  const { session, capabilities } = item;
  const nowMs = useRowLabelClock(session);
  // A coordinator whose threads are folded shows its row's stack in place of its own dot and time.
  const foldedStatus = shownFoldedStatus(session, item.nesting?.foldedStatus);
  const badge = statusBadge(session, capabilities, foldedStatus);
  const quotaBadge =
    foldedStatus !== undefined || badge?.kind === 'approval' || badge?.kind === 'question'
      ? null
      : quotaCountdownBadge(session, nowMs);
  const timeLabel = foldedStatus !== undefined ? null : rowTimeLabel(session, capabilities, nowMs);
  // The ring takes the colour of the badge's front dot (the status the session changed to).
  const ring = useChangeRing(badge?.kind ?? null, badge?.dots.at(-1) ?? null);
  // The branch the row names for a worktree session its parent project lists (`grouping.ts`).
  const worktree = item.worktree !== undefined && item.worktree.length > 0 ? item.worktree : undefined;
  // The age in the list's time ink, the badge on the appearance's neutral fill (light ones on a light card).
  const ink = useSidebarInk();
  return (
    <TileFrame
      session={session}
      sessionKey={sessionKey}
      appearance={appearance}
      statusWord={badge?.label ?? (quotaBadge !== null ? quotaBadgeAccessibilityLabel(quotaBadge) : timeLabel)}
      worktree={worktree}
      ring={ring}
      onPress={onPress}
      onMenu={onMenu}
    >
      {badge !== null || quotaBadge !== null || timeLabel !== null || worktree !== undefined ? (
        <View style={styles.status}>
          {badge !== null ? (
            <View style={[styles.badge, { backgroundColor: neutralButtonFills(ink.light).rest }]}>
              <OverlappedDots colors={badge.dots} size={STATUS_DOT_SIZE} ringColor={appearance.card} />
              <Text style={[styles.badgeLabel, { color: appearance.foreground }]}>{badge.label}</Text>
            </View>
          ) : null}
          {quotaBadge !== null ? <QuotaCountdownBadge badge={quotaBadge} /> : null}
          {timeLabel !== null ? <Text style={[styles.time, { color: ink.time }]}>{timeLabel}</Text> : null}
          {worktree !== undefined ? <WorktreeBadge label={worktree} /> : null}
        </View>
      ) : null}
    </TileFrame>
  );
}

export type UnifiedSessionTileProps = {
  session: GhostexSession;
  /** `machineId:sessionId`, under which the thumbnail is kept. */
  sessionKey: string;
  appearance: SidebarAppearance;
  /** The Unified card's status slot, drawn by the Unified list. */
  slot: ReactElement;
  /** The card's status word, else its age, for VoiceOver. */
  statusWord: string | null;
  /** The card's status, whose change rings the tile in `statusColor`; null without one. */
  status: string | null;
  statusColor: string | null;
  onPress: () => void;
  onMenu: (anchor: MenuAnchor) => void;
};

export function UnifiedSessionTile({ slot, statusWord, status, statusColor, ...frame }: UnifiedSessionTileProps) {
  const ring = useChangeRing(status, statusColor);
  return (
    <TileFrame {...frame} statusWord={statusWord} ring={ring}>
      <View style={styles.status}>{slot}</View>
    </TileFrame>
  );
}

type TileFrameProps = {
  session: GhostexSession;
  sessionKey: string;
  appearance: SidebarAppearance;
  statusWord: string | null;
  /** The worktree's branch the session's row names, read after the status; the Unified list has none. */
  worktree?: string;
  ring: string | null;
  onPress: () => void;
  onMenu: (anchor: MenuAnchor) => void;
  /** The status line under the title. */
  children: ReactNode;
};

/** The tile around its status line: icon, title, thumbnail, the change ring, the tap and the long press. */
function TileFrame({
  session,
  sessionKey,
  appearance,
  statusWord,
  worktree,
  ring,
  onPress,
  onMenu,
  children,
}: TileFrameProps) {
  const tileRef = useRef<ViewInstance | null>(null);
  const broadcastMode = useBroadcastMode();
  const known = useKnownMaskValues();
  const preview = useWallPreviewStore((state) => state.previews[sessionKey]);
  const iconId = resolveAgentIconId(
    session.agentIcon,
    session.agentName.length > 0 ? session.agentName : session.agent,
  );
  const Icon = AGENT_ICONS[iconId] ?? AGENT_ICONS.terminal;
  const ink = useSidebarInk();
  const rawTitle = session.displayTitle.length > 0 ? session.displayTitle : SessionCopy.fallbackTitle;
  const title = useWasmMaskedText(rawTitle);
  const shownWorktree = useWasmMaskedText(worktree ?? '');

  return (
    <Pressable
      ref={tileRef}
      accessibilityRole="button"
      accessibilityLabel={WallCopy.tile(title, statusWord, worktree !== undefined ? shownWorktree : undefined)}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: pressed ? appearance.cardActive : appearance.card, borderColor: appearance.border },
      ]}
      onPress={onPress}
      onLongPress={() => tileRef.current?.measureInWindow((x, y, width, height) => onMenu({ x, y, width, height }))}
    >
      <View style={styles.head}>
        {/* A coordinator's crown in place of its agent logo, gold on its project's main one, as its row draws it (SessionRow.tsx, desktop threads.rs `coordinator_icon`). */}
        {session.isCoordinator && session.isChief ? (
          <CrownGlyph size={16} color={ink.crown} />
        ) : session.isCoordinator ? (
          <CoordinatorGlyph size={18} color={session.isMainCoordinator ? ink.mainCrown : ink.crown} />
        ) : (
          <Icon size={18} color={agentIconTint(iconId)} />
        )}
        <View style={styles.name}>
          <Text style={[styles.title, { color: appearance.foreground }]} numberOfLines={1}>
            {title}
          </Text>
          {children}
        </View>
      </View>
      <View style={[styles.thumb, { borderTopColor: appearance.border }]}>
        {preview?.kind === 'unavailable' ? (
          <Text style={[styles.unavailable, { color: appearance.muted }]}>{WallCopy.previewUnavailable}</Text>
        ) : (
          preview?.lines.map((line, index) => {
            // CDXC:ScreenshotMode 2026-12-19 WHY: the one place the TypeScript detector stays. These terminal lines
            // refresh many times a second and must keep one character per cell; Rust's `cells` mask would cost a
            // bridge round trip per line per refresh and would draw the tile blank whenever the page is held back.
            const shownLine = broadcastMode && line.length > 0 ? maskTerminalLinePreserveCells(line, known) : line;
            return (
              <Text
                key={index}
                style={[styles.line, { color: appearance.foreground }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {shownLine.length > 0 ? shownLine : ' '}
              </Text>
            );
          })
        )}
      </View>
      {ring !== null ? <View pointerEvents="none" style={[styles.ring, { borderColor: ring }]} /> : null}
    </Pressable>
  );
}

/**
 * The colour of the ring a tile carries for `COMPLETION_FLASH_MS` after its badge changed while it was shown (the
 * design's short ring in the new status colour); null at rest and on the first render.
 */
function useChangeRing(kind: string | null, color: string | null): string | null {
  const shown = useRef(kind);
  const [ring, setRing] = useState<string | null>(null);
  useEffect(() => {
    if (shown.current === kind) return undefined;
    shown.current = kind;
    if (color === null) {
      setRing(null);
      return undefined;
    }
    setRing(color);
    const timeout = setTimeout(() => setRing(null), COMPLETION_FLASH_MS);
    return () => clearTimeout(timeout);
  }, [kind, color]);
  return ring;
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    minWidth: 0,
    borderRadius: GhostexRadii.section,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 8,
  },
  /** Title over the badge, so the whole title fits even three tiles across. */
  name: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  title: {
    fontSize: 15,
    fontWeight: '500',
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 24,
    paddingLeft: 6,
    paddingRight: 8,
    borderRadius: GhostexRadii.pill,
  },
  badgeLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  time: {
    fontSize: 13,
  },
  thumb: {
    height: THUMB_LINES * THUMB_LINE_HEIGHT + 2 * THUMB_PADDING,
    paddingVertical: THUMB_PADDING,
    paddingHorizontal: 10,
    justifyContent: 'flex-end',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  line: {
    fontFamily: MONOSPACE,
    fontSize: 11,
    lineHeight: THUMB_LINE_HEIGHT,
  },
  unavailable: {
    alignSelf: 'center',
    marginVertical: 'auto',
    fontSize: 12,
  },
  ring: {
    ...StyleSheet.absoluteFill,
    borderRadius: GhostexRadii.section,
    borderWidth: 2,
  },
});
