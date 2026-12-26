/**
 * The Notifications list, drawn as the desktop's Notifications panel (`titlebar_notifications_panel.rs` in the Ghostex
 * repo; the rules in `feedPanel.ts`, CDXC:Notifications 2026-11-12): two icon buttons at the top right, Mark all
 * read and Clear all; then the computer's feed rows in two groups, Unread and Read, newest first. A row is the desktop's
 * card: the agent's icon (or the kind's) in a square tile, the kind, computer icon and time over the bold title,
 * a two-line body, and a disclosure in the footer, with
 * the blue accent wash while unread (red for an approval, a failure, a message not sent and an expiring reset), dimmed
 * once read.
 *
 * CDXC:Notifications 2026-11-12 DECISION: User, on the desktop panel's options page: "Yes" to the phone getting the
 * same change (Q2736). The computer's name chip became the computer's own icon right after the title (Q2735 B), on
 * every row while several computers feed the list (Q2741 B, the sidebar's rule). The computer's name stays in the
 * card's VoiceOver label.
 *
 * CDXC:Notifications 2026-11-29 DECISION: User, of the desktop panel's ⋯ menu holding Mark all read and Clear all:
 * "pls move these 2 menu items here to be 2 icon buttons on the top right of notitifcations instead of inside dropdown
 * so we save a click", "also when i dismiss all please close it right away", and "phone too" (Q225). So the list's ⋯
 * menu became two icon buttons, and Clear all also leaves the Notifications screen (`onCleared`). Its icon is
 * `CLEAR_ALL_GLYPH`, the same as the desktop's; not an x (it reads as "close") and not a trash can (Q224). Supersedes
 * the ⋯ menu (Q2734 C).
 *
 * Touch stands in for the desktop's hover and right click: the card's check is always shown (the desktop shows it on
 * hover): on an unread card it marks the card read, on a read card it clears it; an open approval has none, as on the
 * desktop. The card's ⋯, or a long press, opens its menu: Open Session, Mark as Read or Unread (the desktop's right
 * click) and Clear. A tap opens the session without marking the card read (rows become read when marked read manually
 * or when the list closes); an ended session's card opens the "Session ended" sheet
 * (Restore) instead of a dead terminal, and a "Check this was you" card opens that computer's activity log. Every change goes to the computer that owns the row, so it is the same on every
 * device.
 *
 * Half folded like a laptop the list ends above the fold, so no row, section title, notice or empty state is drawn on
 * the knick, as the Settings pages do (`components/common/foldGap.tsx` runs only plain `FlatList`s across it).
 *
 * One component for the full screen (`AttentionListScreen`) and the attention-list pane (`src/panes/`): the caller
 * decides what opening a session means (`onOpenSession`). In a pane (`pane`) the list reaches no side bar and keeps no
 * laptop fold gap, and its rows keep off a book fold by the pane's `controlInset`. Its body paints the appearance's
 * page colour itself, so in a pane its text stands on the colour its ink is made for.
 */

import { coreText } from '../i18n/coreText';
import { PLAIN_COMPUTER } from '../machines/computerLook';
import { useIsFocused } from '@react-navigation/native';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
  type SectionListData,
  type SectionListRenderItemInfo,
  type ViewInstance,
} from 'react-native';

import { accountsDeepLink } from '../app/deepLinkHandler';
import { navigationRef, openDeepLink } from '../app/deepLinks';
import { AGENT_ICONS } from '../assets/agentIcons.generated';
import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { ANSWER_TOUCH, useAnswerGuard } from '../chat/native/cards/AnswerGuard';
import BottomSheet from '../components/common/BottomSheet';
import { NoticeCard } from '../components/common/NoticeCard';
import ContextMenu, { type ContextMenuItem, type MenuAnchor } from '../components/sessions/ContextMenu';
import { FoldListFrame } from '../components/common/foldGap';
import { measureInWindow } from '../components/common/measureInWindow';
import { ComputerIconGlyph } from '../components/sessions/ComputerIconGlyph';
import { CoordinatorGlyph, MoreGlyph } from '../components/sessions/icons';
import { useLaptopFold } from '../components/common/verticalBar/laptopFold';
import { NO_BAR_INSETS } from '../components/common/verticalBar/layout';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { agentIconColor, resolveAgentIconId } from '../contract/mobileSummary';
import { NotificationsCopy } from '../copy';
import { ActivityLogCopy } from '../copy/activityLog';
import { useInventoryStore } from '../inventory/store';
import { useSessionComputerIcon } from '../machines/computerIcons';
import { UpdateComputerCard } from '../machines/UpdateComputerCard';
import { enabledMachines, machineDisplayLabel, machineNameById, useMachinesStore } from '../machines/store';
import type { PaneBarInset } from '../panes/geometry';
import { reconnectMachine } from '../remote/connection';
import type { ClosedSession } from '../sessions/sessionSearch';
import ActivityLogSheet from '../security/ActivityLogSheet';
import { useSettingsStore } from '../settings/store';
import {
  ATTENTION_ROW_WASH,
  GhostexRadii,
  GhostexStrokeWidth,
  SidebarPalette,
  colorOver,
  colorWithOpacity,
  neutralButtonFills,
  GhostexUiScale,
} from '../theme/palette';
import { readableSecondaryText } from '../theme/sidebarAppearance';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import { sessionKey, type AttentionInbox } from './attentionRows';
import { attentionInboxOf, type Notice } from './attentionInbox';
import {
  feedKindLabel,
  feedRelativeTime,
  feedRowCanBeDone,
  feedRowMeta,
  feedRowOpensAccounts,
  feedRowOpensActivityLog,
  feedRowOpensNothing,
  feedRowStartsFix,
  feedRowTitle,
  feedRowUrgent,
  type PanelRow,
} from './feedPanel';
import {
  changeEveryFeed,
  changeFeedRow,
  markEveryFeedSeen,
  markShownFeedRowsRead,
  removeFeedRowDevice,
  refreshAttentionFeeds,
  restoreEndedSession,
  useAttentionFeedStore,
} from './feedStore';
import { feedKindGlyph, PanelGlyph, type PanelGlyphName } from './icons';
import { resolveNotificationScreenTargetUrl, shouldRouteTapToRemoteScreen } from './screenTarget';
import { useFeedPanel } from './useFeedPanel';
import { activateComputerLoad } from '../machines/computerLoadFix';
import { SnapshotCopy } from '../remoteScreen/snapshotCopy';

/** What opening a row's session asks for. */
export type OpenSessionTarget = { machineId: string; sessionId: string; question: boolean };

/** The unread card's accent wash, as strong as the list's attention wash (`ATTENTION_ROW_WASH`). */
const ROW_WASH_OPACITY = 9;

/** How often the cards' "5m" moves on while the list is on screen. */
const CLOCK_TICK_MS = 30_000;

/** The card's check and ⋯: the desktop's 22pt check, grown to a comfortable touch size. */
const CARD_BUTTON_SIZE = 28;
const CARD_BUTTON_GAP = 6;

type RowInk = { foreground: string; muted: string; attention: string; danger: string };

function rowInks(appearance: Appearance): { plain: RowInk; emphasis: RowInk } {
  const make = (surfaces: readonly string[]): RowInk => ({
    foreground: appearance.foreground,
    muted: readableSecondaryText(appearance.muted, appearance.foreground, surfaces),
    attention: readableSecondaryText(SidebarPalette.ROW_ATTENTION, appearance.foreground, surfaces),
    danger: readableSecondaryText(SidebarPalette.MENU_DANGER, appearance.foreground, surfaces),
  });
  return {
    plain: make([appearance.card, appearance.cardActive]),
    emphasis: make([
      colorOver(ATTENTION_ROW_WASH, appearance.background),
      colorOver(colorWithOpacity(SidebarPalette.ROW_APPROVAL, ROW_WASH_OPACITY), appearance.background),
      appearance.cardActive,
    ]),
  };
}

function accentOf(row: PanelRow): string {
  return feedRowUrgent(row) ? SidebarPalette.ROW_APPROVAL : SidebarPalette.ROW_ATTENTION;
}

/**
 * The enabled computers' notices (one too old to share its notifications), whether the list still loads, and the
 * computer named when none can be read; with the inbox, which says which waiting sessions have a question (a tap on
 * such a card opens the question card).
 */
export function useAttentionInbox(): {
  inbox: AttentionInbox;
  notices: Notice[];
  loading: boolean;
  unreachable: string | null;
  /** The computers that cannot be read now, for Try again. */
  unreachableIds: string[];
} {
  const feeds = useAttentionFeedStore((state) => state.feeds);
  const closed = useAttentionFeedStore((state) => state.closed);
  const machines = useMachinesStore((state) => state.machines);
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  const settingsLoaded = useSettingsStore((state) => state.hydrated);
  const removedKeys = useSettingsStore((state) => state.settings.attentionRemovedSessions);
  return useMemo(() => {
    const { inbox, loadingIds, legacyIds, unreachableIds } = attentionInboxOf({
      feeds,
      closed,
      machines,
      inventories,
      settingsLoaded,
      removedKeys,
    });
    const enabled = enabledMachines({ machines });
    const notices: Notice[] = [];
    for (const machine of enabled) {
      if (legacyIds.includes(machine.id)) {
        notices.push({ key: machine.id, text: NotificationsCopy.tooOld(machineDisplayLabel(machine)) });
      }
    }
    const failing = enabled.find((machine) => unreachableIds.includes(machine.id));
    const unreachable =
      failing !== undefined && legacyIds.length + unreachableIds.length === enabled.length
        ? machineDisplayLabel(failing)
        : null;
    return { inbox, notices, loading: loadingIds.length > 0, unreachable, unreachableIds };
  }, [feeds, closed, machines, inventories, settingsLoaded, removedKeys]);
}

/** The sessions whose wait is a question, by `sessionKey`: opening their card opens the question card. */
function questionKeys(inbox: AttentionInbox): Set<string> {
  return new Set(inbox.needsYou.filter((row) => row.kind === 'question').map((row) => row.key));
}

/** The coordinator icon for a coordinator's row, the agent's own logo when the row names one the phone draws, else the kind's icon (as the desktop's tile). */
function TileIcon({ row, appearance }: { row: PanelRow; appearance: Appearance }) {
  const coordinator = useInventoryStore((state) =>
    state.inventoriesByMachineId[row.machineId]?.summary?.sessions.some(
      (session) => session.sessionId === row.sessionId && session.isCoordinator && !session.isChief,
    ),
  );
  if (coordinator === true) return <CoordinatorGlyph size={18} color={appearance.foreground} />;
  const iconId = row.agentName.length > 0 ? resolveAgentIconId(undefined, row.agentName) : null;
  const Icon = iconId !== null && (iconId !== 'terminal' || row.agentName === 'terminal') ? AGENT_ICONS[iconId] : null;
  if (Icon !== undefined && Icon !== null && iconId !== null) {
    return <Icon size={18} color={agentIconColor(iconId, appearance.light, appearance.foreground)} />;
  }
  return <PanelGlyph name={feedKindGlyph(row.kind)} size={18} color={colorWithOpacity(appearance.foreground, 84)} />;
}

/**
 * The row's computer as its icon after the title, the one its session rows end with (machines/computerIcons.ts);
 * a computer whose icon is not known yet wears the plain computer, as on the desktop. None with one computer.
 */
function RowComputerIcon({ row, color }: { row: PanelRow; color: string }) {
  const look = useSessionComputerIcon(row.machineId);
  if (row.machineLabel === null) return null;
  return (
    <View style={styles.computerIcon}>
      <ComputerIconGlyph look={look ?? PLAIN_COMPUTER} size={13} color={color} />
    </View>
  );
}

function RowContent({
  row,
  now,
  ink,
  appearance,
  expanded,
  trailing,
}: {
  row: PanelRow;
  now: number;
  ink: RowInk;
  appearance: Appearance;
  /** Every field in full: the copy lifted above the card's menu. */
  expanded: boolean;
  /** The card's ⋯ and check, at the end of the footer's line. */
  trailing?: ReactNode;
}) {
  const unread = !row.read;
  const accent = accentOf(row);
  const time = feedRelativeTime(row.createdAt, now);
  // CDXC:Notifications 2026-12-17 DECISION:
  // User (W576): "i dont like this button with chevron at bottom of all notifications"; the desktop shows a cut-off
  // card's full text on hover instead. Supersedes the 2026-12-13 chevron disclosure (Q1582's bounded title and
  // description stay). A phone has no hover, so its stand-in is the long press: the copy of the card lifted above
  // the menu (long press or ⋯) shows every field in full. The footer keeps the subtitle as plain text.
  const kind = feedKindLabel(row.kind);
  const deviceId = row.kind === 'security' && /^[0-9a-f]{32}$/i.test(row.subtitle);
  const subtitle = deviceId
    ? `${NotificationsCopy.feed.deviceId} ${row.subtitle}`
    : row.subtitle && row.subtitle !== kind
      ? row.subtitle
      : null;
  const rawTitle = feedRowTitle(row);
  const rawBody = notificationBody(row);
  const rawSubtitle = subtitle ?? '';
  const maskInputs = useMemo(() => [rawTitle, rawBody, rawSubtitle], [rawBody, rawSubtitle, rawTitle]);
  const maskText = useWasmMaskedTexts(maskInputs, { chat: true });
  const shownTitle = maskText(rawTitle);
  const shownBody = maskText(rawBody);
  const shownSubtitle = maskText(rawSubtitle);
  // The footer takes the card's accent while unread, as on the desktop, moved toward the text colour until it reads.
  const footerColor = !unread ? ink.muted : feedRowUrgent(row) ? ink.danger : ink.attention;
  return (
    <>
      <View
        style={[
          styles.tile,
          { backgroundColor: unread ? colorWithOpacity(accent, 16) : colorWithOpacity(appearance.foreground, 10) },
        ]}
      >
        <TileIcon row={row} appearance={appearance} />
      </View>
      <View style={styles.text}>
        <View style={styles.firstLine}>
          <Text style={[styles.kind, { color: ink.muted }]}>{kind}</Text>
          <RowComputerIcon row={row} color={colorWithOpacity(appearance.foreground, 55)} />
          <View style={styles.titleGap} />
          {time.length > 0 ? (
            <Text testID="attention-card-time" style={[styles.time, { color: ink.muted }]}>
              {time}
            </Text>
          ) : null}
        </View>
        <Text
          testID="attention-card-title"
          style={[styles.title, { color: ink.foreground }]}
          numberOfLines={expanded ? undefined : 2}
          ellipsizeMode="tail"
        >
          {shownTitle}
        </Text>
        {shownBody.length > 0 ? (
          <Text
            testID="attention-card-body"
            style={[styles.body, { color: ink.muted }]}
            numberOfLines={expanded ? undefined : 2}
            ellipsizeMode="tail"
          >
            {shownBody}
          </Text>
        ) : null}
        {trailing ? (
          <View style={styles.footerLine}>
            {subtitle !== null ? (
              <Text
                testID="attention-card-footer"
                style={[styles.footer, { color: footerColor }]}
                numberOfLines={expanded ? undefined : 1}
              >
                {shownSubtitle}
              </Text>
            ) : null}
            {trailing}
          </View>
        ) : null}
        {!trailing && subtitle !== null ? (
          <Text style={[styles.body, { color: ink.muted }]} numberOfLines={expanded ? undefined : 1}>
            {shownSubtitle}
          </Text>
        ) : null}
      </View>
    </>
  );
}

/** What the card shows, in its order, with the read state in words (VoiceOver hears no colour). */
function notificationBody(row: PanelRow): string {
  const body = row.body ?? '';
  return row.kind === 'sendFailed' || body.startsWith('A message has waited ') ? coreText(body) : body;
}

function rowLabel(row: PanelRow, now: number, maskText: (value: string) => string = (value) => value): string {
  const parts = [row.read ? null : NotificationsCopy.rowUnread, `${maskText(feedRowTitle(row))}.`];
  if (row.machineLabel !== null) parts.push(`${row.machineLabel}.`);
  const body = notificationBody(row);
  if (body.length > 0) parts.push(sentence(maskText(body)));
  parts.push(sentence(maskText(feedRowMeta(row))));
  const time = feedRelativeTime(row.createdAt, now);
  if (time.length > 0) parts.push(`${time}.`);
  return parts.filter((part) => part !== null).join(' ');
}

/** A sentence of the spoken label: the text with a full stop, unless it ends in its own punctuation. */
function sentence(text: string): string {
  return /[.?!…]$/.test(text) ? text : `${text}.`;
}

function CardButton({
  label,
  testID,
  fill,
  border,
  pressedFill,
  onPress,
  children,
}: {
  label: string;
  testID: string;
  fill: string;
  border: string;
  pressedFill: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cardButton,
        { borderColor: border, backgroundColor: pressed ? pressedFill : fill },
      ]}
    >
      {children}
    </Pressable>
  );
}

/** Memoized: the list re-renders on every feed read, a card only when its own data changes. */
const Row = memo(function Row({
  row,
  now,
  appearance,
  ink,
  held,
  place,
  onOpen,
  onCheck,
  onMenu,
  onRemove,
}: {
  row: PanelRow;
  now: number;
  appearance: Appearance;
  ink: RowInk;
  held: boolean;
  /** Where the card stands in the list, for one with Remove while the list is in sight; null for every other. */
  place: string | null;
  onOpen: (row: PanelRow) => void;
  onCheck: (row: PanelRow) => void;
  onMenu: (row: PanelRow, frame: MenuAnchor) => void;
  onRemove: (row: PanelRow) => void;
}) {
  const ref = useRef<ViewInstance | null>(null);
  const unread = !row.read;
  const accent = accentOf(row);
  const check = feedRowCanBeDone(row);
  const labelInputs = useMemo(
    () => [feedRowTitle(row), notificationBody(row), feedRowMeta(row), row.removeDevice?.name ?? ''],
    [row],
  );
  const maskText = useWasmMaskedTexts(labelInputs, { chat: true });
  // With its place: once the list has moved, another card may stand under the finger.
  const guard = useAnswerGuard(row.key, [row.removeDevice?.id ?? '', place ?? ''], place !== null);
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={rowLabel(row, now, maskText)}
      accessibilityHint={
        feedRowOpensNothing(row)
          ? undefined
          : feedRowStartsFix(row)
            ? NotificationsCopy.fixComputer
            : feedRowOpensAccounts(row)
            ? NotificationsCopy.openAccounts
            : feedRowOpensActivityLog(row)
              ? ActivityLogCopy.open
            : shouldRouteTapToRemoteScreen(row.screenTarget)
              ? SnapshotCopy.seeWindow
              : NotificationsCopy.openSession
      }
      testID={`attention-row-${row.id}`}
      onPress={() => onOpen(row)}
      onLongPress={() => measureInWindow(ref, (frame) => onMenu(row, frame))}
      style={({ pressed }) => [
        styles.row,
        unread
          ? {
              backgroundColor: colorWithOpacity(accent, ROW_WASH_OPACITY),
              borderColor: colorWithOpacity(accent, 30),
            }
          : [styles.rowRead, { backgroundColor: appearance.panel, borderColor: 'transparent' }],
        (pressed || held) && { backgroundColor: appearance.cardActive, opacity: 1 },
      ]}
    >
      <RowContent
        row={row}
        now={now}
        ink={ink}
        appearance={appearance}
        expanded={false}
        trailing={
          <View style={styles.cardButtons}>
            {row.removeDevice !== undefined ? (
              <Pressable
                {...ANSWER_TOUCH}
                accessibilityRole="button"
                accessibilityLabel={NotificationsCopy.feed.removeDeviceLabel(
                  maskText(row.removeDevice.name),
                  machineNameById(row.machineId),
                )}
                testID={`attention-row-remove-${row.id}`}
                hitSlop={6}
                onPress={guard.press(() => onRemove(row))}
                style={({ pressed }) => [
                  styles.cardTextButton,
                  { backgroundColor: colorWithOpacity(appearance.foreground, pressed ? 20 : 10) },
                ]}
              >
                <Text style={[styles.cardTextButtonLabel, { color: colorWithOpacity(appearance.foreground, 92) }]}>
                  {NotificationsCopy.feed.removeDevice}
                </Text>
              </Pressable>
            ) : null}
            <CardButton
              label={NotificationsCopy.feed.rowMenu}
              testID={`attention-row-menu-${row.id}`}
              fill={colorWithOpacity(appearance.foreground, 8)}
              border={colorWithOpacity(appearance.foreground, 14)}
              pressedFill={colorWithOpacity(appearance.foreground, 20)}
              onPress={() => measureInWindow(ref, (frame) => onMenu(row, frame))}
            >
              <MoreGlyph size={15} color={colorWithOpacity(appearance.foreground, 85)} />
            </CardButton>
            {check ? (
              <CardButton
                label={unread ? NotificationsCopy.feed.checkRead : NotificationsCopy.feed.checkClear}
                testID={`attention-row-check-${row.id}`}
                fill={unread ? colorWithOpacity(accent, 18) : colorWithOpacity(appearance.foreground, 12)}
                border={unread ? colorWithOpacity(accent, 45) : colorWithOpacity(appearance.foreground, 16)}
                pressedFill={unread ? colorWithOpacity(accent, 32) : colorWithOpacity(appearance.foreground, 22)}
                onPress={() => onCheck(row)}
              >
                <PanelGlyph name="check" size={15} color={colorWithOpacity(appearance.foreground, 92)} />
              </CardButton>
            ) : null}
          </View>
        }
      />
    </Pressable>
  );
});

/** Clear all's icon: the desktop panel's (`NOTIFICATION_PANEL_CLEAR_ICON` in `titlebar_notifications_panel.rs`). */
const CLEAR_ALL_GLYPH: PanelGlyphName = 'listX';

/** One of the list's header actions (the desktop panel's header buttons): an icon in the card-radius square. */
function HeaderButton({
  appearance,
  glyph,
  label,
  testID,
  enabled,
  onPress,
}: {
  appearance: Appearance;
  glyph: PanelGlyphName;
  label: string;
  testID: string;
  enabled: boolean;
  onPress: () => void;
}) {
  const line = colorWithOpacity(appearance.foreground, 12);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      testID={testID}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerButton,
        { borderColor: line },
        pressed && { backgroundColor: colorWithOpacity(appearance.foreground, 14) },
      ]}
    >
      <PanelGlyph name={glyph} size={17} color={colorWithOpacity(appearance.foreground, enabled ? 78 : 38)} />
    </Pressable>
  );
}

function SheetButton({
  label,
  fills,
  ink,
  onPress,
}: {
  label: string;
  fills: { rest: string; pressed: string };
  ink: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.sheetButton, { backgroundColor: pressed ? fills.pressed : fills.rest }]}
    >
      <Text style={[styles.sheetButtonText, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

/** The ended session a card opened: the computer lists it as closed. */
type EndedTarget = { machineId: string; sessionId: string; title: string; ended: ClosedSession };

/**
 * The "Session ended" sheet of an ended session's card: Restore (when the computer can restore it) and Close. While
 * the restore runs it says so and offers Close, not Cancel: the phone cannot stop a restore the computer started, so
 * closing only hides the sheet and the result still applies. A failed restore offers Try Again. The card itself is
 * cleared with its check, as any other.
 */
function EndedSheet({
  target,
  onClose,
  appearance,
}: {
  target: EndedTarget | null;
  onClose: () => void;
  appearance: Appearance;
}) {
  const restore = useAttentionFeedStore((state) =>
    target === null ? undefined : state.restores[sessionKey(target.machineId, target.sessionId)],
  );
  const neutral = neutralButtonFills(appearance.light);
  const startRestore = useCallback(() => {
    if (target === null) return;
    void restoreEndedSession(target.machineId, target.ended).then((restored) => {
      if (restored) onClose();
    });
  }, [target, onClose]);

  const endedMaskInputs = useMemo(
    () => [target?.title ?? '', target?.ended.restoreUnavailableReason ?? ''],
    [target],
  );
  const maskEndedText = useWasmMaskedTexts(endedMaskInputs);
  let title = '';
  let body: ReactNode = null;
  let buttons: ReactNode = null;
  if (target !== null && restore === 'running') {
    title = NotificationsCopy.ended.restoringTitle;
    body = (
      <Text accessibilityLiveRegion="polite" style={[styles.sheetText, { color: appearance.muted }]}>
        {NotificationsCopy.ended.restoringText}
      </Text>
    );
    buttons = (
      <SheetButton label={NotificationsCopy.close} fills={neutral} ink={appearance.foreground} onPress={onClose} />
    );
  } else if (target !== null && restore === 'failed') {
    title = NotificationsCopy.ended.failedTitle;
    body = (
      <Text accessibilityRole="alert" style={[styles.sheetText, { color: appearance.muted }]}>
        {NotificationsCopy.ended.failedText}
      </Text>
    );
    buttons = (
      <>
        <SheetButton
          label={NotificationsCopy.ended.tryAgain}
          fills={neutral}
          ink={appearance.foreground}
          onPress={startRestore}
        />
        <SheetButton label={NotificationsCopy.close} fills={neutral} ink={appearance.foreground} onPress={onClose} />
      </>
    );
  } else if (target !== null) {
    const { ended } = target;
    title = NotificationsCopy.ended.title;
    body = (
      <>
        {target.title.length > 0 ? (
          <Text style={[styles.sheetText, { color: appearance.foreground }]} numberOfLines={2}>
            {maskEndedText(target.title)}
          </Text>
        ) : null}
        <Text style={[styles.sheetText, { color: appearance.muted }]}>
          {ended.isRestorable || ended.restoreUnavailableReason.length === 0
            ? NotificationsCopy.ended.text
            : `${NotificationsCopy.ended.text} ${maskEndedText(ended.restoreUnavailableReason)}`}
        </Text>
      </>
    );
    buttons = (
      <>
        {ended.isRestorable ? (
          <SheetButton
            label={NotificationsCopy.ended.restore}
            fills={neutral}
            ink={appearance.foreground}
            onPress={startRestore}
          />
        ) : null}
        <SheetButton label={NotificationsCopy.close} fills={neutral} ink={appearance.foreground} onPress={onClose} />
      </>
    );
  }

  return (
    <BottomSheet visible={target !== null} onClose={onClose}>
      <View style={styles.sheet}>
        <Text accessibilityRole="header" style={[styles.sheetTitle, { color: appearance.foreground }]}>
          {title}
        </Text>
        {body}
        {buttons}
      </View>
    </BottomSheet>
  );
}

type Section = { key: 'unread' | 'read'; title: string; data: PanelRow[] };

export default function AttentionList({
  onOpenSession,
  onCleared,
  pane,
}: {
  onOpenSession: (target: OpenSessionTarget) => void;
  /** After Clear all: the Notifications screen goes back; a pane keeps showing the (now empty) list. */
  onCleared?: () => void;
  /** Shown in a pane: how far its rows stay off the body's edges to keep off a book fold. */
  pane?: { controlInset: PaneBarInset };
}) {
  const appearance = useAppearance();
  const inks = useMemo(() => rowInks(appearance), [appearance]);
  // The failure line's red reads on the dark pages; on a light page it moves toward the text colour until it keeps 4.5:1.
  const failedInk = useMemo(
    () => readableSecondaryText(SidebarPalette.MENU_DANGER, appearance.foreground, [appearance.background]),
    [appearance],
  );
  // The list reaches under the iPhone Duo's side bar, its rows keep clear of it; not in a pane.
  const edges = useScrollToBarEdges(styles.content, pane === undefined ? null : NO_BAR_INSETS);
  // A pane paints the theme colour itself; the Notifications screen paints it with the theme's artwork behind the list
  // (CDXC:Notifications 2026-12-06 in `screens/AttentionListScreen.tsx`), so there the list stays clear.
  const fill = pane === undefined ? null : { backgroundColor: appearance.background };
  const laptopFold = useLaptopFold();
  const panel = useFeedPanel();
  const { inbox, notices, loading, unreachable, unreachableIds } = useAttentionInbox();
  const feeds = useAttentionFeedStore((state) => state.feeds);
  const machines = useMachinesStore((state) => state.machines);
  const closed = useAttentionFeedStore((state) => state.closed);
  const questions = useMemo(() => questionKeys(inbox), [inbox]);
  const [now, setNow] = useState(() => Date.now());
  const [menu, setMenu] = useState<{ row: PanelRow; frame: MenuAnchor } | null>(null);
  const [endedTarget, setEndedTarget] = useState<EndedTarget | null>(null);
  const [logMachineId, setLogMachineId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pulling, setPulling] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const report = useCallback((done: Promise<boolean>) => {
    void done.then((ok) => setFailed(!ok));
  }, []);

  const keptUnreadKeysRef = useRef<Set<string>>(new Set());

  const change = useCallback(
    (row: PanelRow, action: 'markRead' | 'markUnread' | 'dismiss') => {
      if (action === 'markUnread') {
        keptUnreadKeysRef.current.add(row.key);
      } else {
        keptUnreadKeysRef.current.delete(row.key);
      }
      report(changeFeedRow(row.machineId, { action, notificationId: row.id }));
    },
    [report],
  );

  /** A tap: opens its session (or Accounts for a pool row) without marking the card read. */
  const open = useCallback(
    (row: PanelRow, questionSessions: Set<string> = questions, inChat = false) => {
      setMenu(null);
      if (feedRowOpensAccounts(row)) {
        openDeepLink(accountsDeepLink(row.machineId));
        return;
      }
      if (feedRowOpensNothing(row)) return;
      if (feedRowOpensActivityLog(row)) {
        setLogMachineId(row.machineId);
        return;
      }
      if (feedRowStartsFix(row)) {
        void activateComputerLoad(row.machineId);
        return;
      }
      const ended = closed[row.machineId]?.find((session) => session.sessionId === row.sessionId);
      if (ended !== undefined) {
        setEndedTarget({ machineId: row.machineId, sessionId: row.sessionId, title: feedRowTitle(row), ended });
        return;
      }
      // A waiting-window to-do notification lands on that window's fresh snapshot (approvals inside
      // Ghostex keep returning null and open the chat below).
      const seeWindowUrl = resolveNotificationScreenTargetUrl({
        machineId: row.machineId,
        sessionId: row.openSessionId ?? row.sessionId,
        projectId: row.projectId,
        notificationId: row.id,
        screenTarget: row.screenTarget,
      });
      if (seeWindowUrl !== null && !inChat) {
        openDeepLink(seeWindowUrl);
        return;
      }
      // A thread's approval opens its coordinator, where the card is relayed (`openSessionId`).
      const sessionId = row.openSessionId ?? row.sessionId;
      onOpenSession({
        machineId: row.machineId,
        sessionId,
        question: row.kind === 'needsInput' || questionSessions.has(sessionKey(row.machineId, sessionId)),
      });
    },
    [questions, closed, onOpenSession],
  );

  /** The card's check: an unread card is marked read, a read card is cleared from the list. */
  const check = useCallback((row: PanelRow) => change(row, row.read ? 'dismiss' : 'markRead'), [change]);

  const remove = useCallback(
    (row: PanelRow) => {
      if (row.removeDevice !== undefined) report(removeFeedRowDevice(row.machineId, row.id, row.removeDevice.id));
    },
    [report],
  );

  const showMenu = useCallback((row: PanelRow, frame: MenuAnchor) => setMenu({ row, frame }), []);

  const pull = useCallback(() => {
    setPulling(true);
    void refreshAttentionFeeds().finally(() => setPulling(false));
  }, []);

  /** Reconnects these computers (the same reset a computer's Retry runs), then reads every list again. */
  const reconnect = useCallback(
    (ids: readonly string[]) => {
      setPulling(true);
      const targets = machines.filter((machine) => ids.includes(machine.id));
      void Promise.allSettled(targets.map((machine) => reconnectMachine(machine)))
        .then(() => refreshAttentionFeeds())
        .finally(() => setPulling(false));
    },
    [machines],
  );
  // The offline computers whose held-back rows the offline card is about.
  const offlineIds = useMemo(
    () =>
      enabledMachines({ machines })
        .filter((machine) => feeds[machine.id]?.status !== 'ready' && (feeds[machine.id]?.rows.length ?? 0) > 0)
        .map((machine) => machine.id),
    [feeds, machines],
  );
  const openNotificationSettings = useCallback(() => {
    if (navigationRef.isReady()) navigationRef.navigate('SettingsPage', { page: 'notifications' });
  }, []);

  const onlineMachines = useMemo(
    () => [...new Set([...panel.unread, ...panel.read].map((row) => row.machineId))],
    [panel],
  );

  // CDXC:Notifications 2026-11-24 DECISION: opening the list clears the bell's unread count badge right away by
  // marking unseen rows seen (`markAllSeen`), while rows keep their unread highlight until the user marks a row read
  // or leaves the list (`markShownRead` on unmount). New rows arriving while the list is open show highlighted and are
  // marked seen so they do not bump the badge.
  const seenAttemptedKeysRef = useRef<Set<string>>(new Set());
  const initialSeenSentRef = useRef(false);
  const unreadRef = useRef(panel.unread);
  unreadRef.current = panel.unread;
  useEffect(() => {
    const unseenMachines = new Set<string>();
    for (const row of panel.unread) {
      if (
        row.seen !== true &&
        !keptUnreadKeysRef.current.has(row.key) &&
        !seenAttemptedKeysRef.current.has(row.key)
      ) {
        seenAttemptedKeysRef.current.add(row.key);
        unseenMachines.add(row.machineId);
      }
    }
    if (!initialSeenSentRef.current && onlineMachines.length > 0) {
      initialSeenSentRef.current = true;
      for (const machineId of onlineMachines) unseenMachines.add(machineId);
    }
    if (unseenMachines.size > 0) {
      void markEveryFeedSeen([...unseenMachines]);
    }
  }, [panel.unread, onlineMachines]);
  useEffect(
    () => () => {
      const byMachine = new Map<string, string[]>();
      const seenOnlyByMachine = new Map<string, { id: string; kind: PanelRow['kind'] }[]>();
      for (const row of unreadRef.current) {
        if (keptUnreadKeysRef.current.has(row.key)) continue;
        if (row.awaitingApproval === true) {
          const seenRows = seenOnlyByMachine.get(row.machineId);
          if (seenRows !== undefined) seenRows.push({ id: row.id, kind: row.kind });
          else seenOnlyByMachine.set(row.machineId, [{ id: row.id, kind: row.kind }]);
          continue;
        }
        const ids = byMachine.get(row.machineId);
        if (ids !== undefined) ids.push(row.id);
        else byMachine.set(row.machineId, [row.id]);
      }
      if (byMachine.size > 0 || seenOnlyByMachine.size > 0) {
        void markShownFeedRowsRead(byMachine, seenOnlyByMachine);
      }
    },
    [],
  );

  const menuItems = useMemo((): ContextMenuItem[] => {
    if (menu === null) return [];
    const { row } = menu;
    const item = (key: string, label: string, run: () => void, destructive = false): ContextMenuItem => ({
      kind: 'item',
      key,
      label,
      destructive,
      onPress: () => {
        setMenu(null);
        run();
      },
    });
    const items: ContextMenuItem[] = [];
    if (feedRowStartsFix(row)) items.push(item('open', NotificationsCopy.fixComputer, () => open(row)));
    else if (feedRowOpensAccounts(row)) items.push(item('open', NotificationsCopy.openAccounts, () => open(row)));
    else if (feedRowOpensActivityLog(row)) items.push(item('open', ActivityLogCopy.open, () => open(row)));
    else if (shouldRouteTapToRemoteScreen(row.screenTarget)) {
      // The tap goes to the window, so the menu is the way to the chat.
      items.push(
        item('seeWindow', SnapshotCopy.seeWindow, () => open(row)),
        item('open', SnapshotCopy.openChat, () => open(row, undefined, true)),
      );
    } else if (!feedRowOpensNothing(row)) {
      items.push(item('open', NotificationsCopy.openSession, () => open(row)));
    }
    if (feedRowCanBeDone(row)) {
      items.push(
        row.read
          ? item('unread', NotificationsCopy.markUnread, () => change(row, 'markUnread'))
          : item('read', NotificationsCopy.markRead, () => change(row, 'markRead')),
        item('clear', NotificationsCopy.clear, () => change(row, 'dismiss'), true),
      );
    }
    return items;
  }, [menu, open, change]);

  const nothing = panel.unread.length + panel.read.length === 0;
  const markAllRead = useCallback(() => {
    keptUnreadKeysRef.current.clear();
    report(changeEveryFeed(onlineMachines, 'markAllRead'));
  }, [onlineMachines, report]);
  const clearAll = useCallback(() => {
    keptUnreadKeysRef.current.clear();
    report(changeEveryFeed(onlineMachines, 'clearAll'));
    // The cleared rows are gone (the store drops them at once), so leaving marks none of them read.
    unreadRef.current = unreadRef.current.filter((row) => row.awaitingApproval === true);
    onCleared?.();
  }, [onlineMachines, report, onCleared]);
  const sections: Section[] = [
    { key: 'unread' as const, title: NotificationsCopy.feed.unread, data: panel.unread },
    { key: 'read' as const, title: NotificationsCopy.feed.read, data: panel.read },
  ].filter((section) => section.data.length > 0);

  const heldKey = menu?.row.key ?? null;
  const inSight = useIsFocused();
  // What stands above the unread and above the read cards; a change of it moves them.
  const aboveUnread = [notices.length, panel.offlineNotice, failed].join(':');
  const aboveRead = `${aboveUnread}:${panel.unread.length}`;
  const renderItem = useCallback(
    ({ item, index, section }: SectionListRenderItemInfo<PanelRow, Section>) => (
      <Row
        row={item}
        now={now}
        appearance={appearance}
        ink={item.read ? inks.plain : inks.emphasis}
        held={heldKey === item.key}
        place={
          item.removeDevice !== undefined && inSight
            ? `${index}:${section.key === 'read' ? aboveRead : aboveUnread}`
            : null
        }
        onOpen={open}
        onCheck={check}
        onMenu={showMenu}
        onRemove={remove}
      />
    ),
    [now, appearance, inks, heldKey, inSight, aboveUnread, aboveRead, open, check, showMenu, remove],
  );
  const renderSectionHeader = useCallback(
    ({ section }: { section: SectionListData<PanelRow, Section> }) => (
      <Text
        accessibilityRole="header"
        style={[
          styles.sectionTitle,
          { color: colorWithOpacity(appearance.foreground, 62) },
          section.key === 'read' && panel.unread.length > 0 && styles.sectionTitleAfter,
        ]}
      >
        {section.title}
      </Text>
    ),
    [appearance, panel.unread.length],
  );

  const header = (
    <>
      {notices.map((notice) => (
        <View key={notice.key} style={styles.noticeCard}>
          <UpdateComputerCard
            machineId={notice.key}
            detail={NotificationsCopy.tooOldDetail(machineNameById(notice.key))}
          />
        </View>
      ))}
      {panel.offlineNotice !== null ? (
        <NoticeCard
          icon="wifi-off"
          title={offlineIds.length > 1 ? NotificationsCopy.feed.offlineManyTitle : NotificationsCopy.feed.offlineOneTitle}
          detail={panel.offlineNotice}
          action={{ label: NotificationsCopy.feed.reconnect, onPress: () => reconnect(offlineIds), busy: pulling }}
          style={styles.noticeCard}
        />
      ) : null}
      {failed ? (
        <Text accessibilityRole="alert" style={[styles.failed, { color: failedInk }]}>
          {NotificationsCopy.actionFailed}
        </Text>
      ) : null}
    </>
  );
  const empty =
    nothing && unreachable !== null ? (
      <NoticeCard
        icon="wifi-off"
        title={NotificationsCopy.cantLoadTitle}
        detail={NotificationsCopy.cantLoadText(unreachable)}
        action={{ label: NotificationsCopy.tryAgain, onPress: () => reconnect(unreachableIds), busy: pulling }}
        style={styles.noticeCard}
      />
    ) : nothing && loading ? (
      <Text style={[styles.loading, { color: appearance.muted }]}>{NotificationsCopy.loading}</Text>
    ) : (
      <NoticeCard
        icon="bell"
        title={NotificationsCopy.feed.emptyTitle}
        detail={NotificationsCopy.feed.emptyText}
        action={{ label: NotificationsCopy.feed.notificationSettings, onPress: openNotificationSettings }}
        style={styles.noticeCard}
      />
    );

  return (
    <View style={[styles.scroll, fill]}>
      <View
        style={
          pane === undefined
            ? styles.actionsFrame
            : [
                styles.actionsFrame,
                {
                  paddingLeft: styles.actionsFrame.paddingHorizontal + pane.controlInset.left,
                  paddingRight: styles.actionsFrame.paddingHorizontal + pane.controlInset.right,
                },
              ]
        }
      >
        <View style={styles.headerButtons}>
          <HeaderButton
            appearance={appearance}
            glyph="check"
            label={NotificationsCopy.feed.markAllRead}
            testID="notifications-mark-all-read"
            enabled={panel.unreadCount > 0}
            onPress={markAllRead}
          />
          <HeaderButton
            appearance={appearance}
            glyph={CLEAR_ALL_GLYPH}
            label={NotificationsCopy.feed.clearAll}
            testID="notifications-clear-all"
            enabled={!nothing}
            onPress={clearAll}
          />
        </View>
      </View>
      <FoldListFrame fold={pane === undefined ? laptopFold : null}>
        <SectionList
          sections={sections}
          keyExtractor={(row) => row.key}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          stickySectionHeadersEnabled={false}
          // The first batch fills the tallest window the app runs in (the unfolded Duo, about 13 rows plus the
          // section titles), so the list never opens with an empty lower part that fills a frame later.
          initialNumToRender={20}
          ItemSeparatorComponent={RowGap}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          style={[styles.scroll, fill, edges.scroll]}
          contentContainerStyle={[
            styles.content,
            edges.content,
            pane !== undefined && {
              paddingLeft: styles.content.padding + pane.controlInset.left,
              paddingRight: styles.content.padding + pane.controlInset.right,
            },
          ]}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} tintColor={appearance.mutedGlyph} />}
        />
      </FoldListFrame>
      <ContextMenu
        visible={menu !== null}
        title={menu === null ? '' : feedRowTitle(menu.row)}
        subtitle={menu === null ? undefined : feedRowMeta(menu.row)}
        items={menuItems}
        onClose={() => setMenu(null)}
        rowAnchor={menu?.frame}
        lifted={
          menu === null
            ? undefined
            : {
                content: (
                  <View style={styles.liftedRow}>
                    <RowContent row={menu.row} now={now} ink={inks.plain} appearance={appearance} expanded />
                  </View>
                ),
                accessibilityLabel: rowLabel(menu.row, now),
                onPress: () => open(menu.row),
              }
        }
      />
      <EndedSheet target={endedTarget} onClose={() => setEndedTarget(null)} appearance={appearance} />
      <ActivityLogSheet machineId={logMachineId} onClose={() => setLogMachineId(null)} />
    </View>
  );
}

function RowGap() {
  return <View style={styles.rowGap} />;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: 12, paddingBottom: 28, flexGrow: 1 },
  actionsFrame: { paddingHorizontal: 12, paddingTop: 4 },
  // Mark all read and Clear all at the list's top right, the desktop header buttons' squares on the card radius.
  headerButtons: { flexDirection: 'row', alignSelf: 'flex-end', gap: 8 },
  headerButton: {
    width: 40,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: GhostexRadii.card,
    borderWidth: GhostexStrokeWidth,
  },
  // The desktop's Unread / Read headings, without its capitals (SectionKindLabelRow.tsx).
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 9,
    paddingHorizontal: 4,
  },
  sectionTitleAfter: { marginTop: 16 },
  rowGap: { height: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 12,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: GhostexStrokeWidth,
  },
  // The desktop panel dims a read card.
  rowRead: { opacity: 0.72 },
  liftedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12 },
  tile: {
    width: 34,
    height: 34,
    borderRadius: GhostexRadii.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, minWidth: 0, gap: 6 },
  firstLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kind: { flexShrink: 1, minWidth: 0, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  // Pushes the time to the line's end after the kind and its computer's icon.
  titleGap: { flex: 1 },
  computerIcon: { marginLeft: -2 },
  time: { fontSize: GhostexUiScale.textTime, fontVariant: ['tabular-nums'] },
  body: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  footerLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, minHeight: 36 },
  footer: { flexGrow: 1, flexShrink: 1, flexBasis: 96, minWidth: 0, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  // The check and the ⋯ end the footer's line, in the card's bottom-right corner where the desktop's check floats.
  cardButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: CARD_BUTTON_GAP, marginLeft: 'auto' },
  cardTextButton: {
    minHeight: CARD_BUTTON_SIZE,
    paddingHorizontal: 10,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTextButtonLabel: { flexShrink: 1, fontSize: 13, fontWeight: '600' },
  cardButton: {
    width: CARD_BUTTON_SIZE,
    height: CARD_BUTTON_SIZE,
    borderRadius: 7,
    borderWidth: GhostexStrokeWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loading: { marginTop: 24, fontSize: 13, textAlign: 'center' },
  noticeCard: { marginBottom: 8 },
  failed: { fontSize: 13, paddingHorizontal: 4, marginBottom: 8 },
  sheet: { gap: 10, paddingHorizontal: 4 },
  sheetTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  sheetText: { fontSize: 14, textAlign: 'center' },
  sheetButton: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sheetButtonText: { fontSize: 16, fontWeight: '600' },
});
