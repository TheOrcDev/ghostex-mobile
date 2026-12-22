/**
 * The usage of a computer's accounts, in a usage pane and full screen: the chat Accounts panel's head ("Accounts &
 * limits on <computer>" and Refresh) and a card per saved account, in the order the user arranged them, closest to a
 * limit first until then (the chat core's `limitsCards`; holding a card and dragging it moves it, limitsDrag.ts): its logo, name and email, then every limit as the same row (name, a bar filled with what is used, the
 * % used and when it resets), and how many limit resets are left. An account whose limits could not be read says so with Try again; a login without
 * usage says "Usage is unavailable for this login." instead.
 *
 * The usage is read when the view opens, again every 30 seconds while it stays open (the chat's accounts poll; the
 * computer answers from its last reading while that is under two minutes old) and on Refresh, which asks for a fresh
 * reading; each account's own refresh button reads that one account again on the computer first (Refresh now). One read at a time: while an answer is out (a computer may take up to a minute), the next poll waits for it
 * rather than replacing it, so a slow answer and a failure show when they come. A read that fails keeps what was shown
 * and says why above it. Open means mounted: in a pane while the terminal screen shows the panes (also under a screen
 * opened over it), full screen while the Usage screen is open.
 *
 * A strip at the top switches Limits (all of the above), Cost and Tokens (`CostView`: the computer's Usage dashboard,
 * every paired computer added together). Each pane remembers its last tab (`usageTabStore.ts`); a new one opens on
 * Limits. The accounts are read only while Limits shows.
 *
 * In a pane its rows keep off a book fold (`controlInset`) and it reaches no side bar; full screen it reaches under
 * the side bar and, half folded like a laptop, ends above the fold with the lower half empty (`FoldListFrame`,
 * `foldGap.tsx`), as the Settings pages and the app's other scroll view pages do.
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMemo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

import { AGENT_ICONS } from '../assets/agentIcons.generated';
import { Masked } from '../broadcast/Masked';
import { maskAccountSlot, maskEmail } from '../broadcast/mask';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { COMMAND_ICONS } from '../assets/tablerIcons.generated';
import { useBroadcastMode } from '../settingsSync/broadcastMode';

import { randomUuid } from '../chat/rust/host-records';
import { unreachableMessage } from '../chat/rust/machine-link';
import { FoldListFrame } from '../components/common/foldGap';
import { measureInWindow } from '../components/common/measureInWindow';
import { ChevronDownGlyph } from '../components/sessions/icons';
import { CornerDot } from '../components/sessions/StatusDotStack';
import { useLaptopFold } from '../components/common/verticalBar/laptopFold';
import { NO_BAR_INSETS } from '../components/common/verticalBar/layout';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { UsageCopy } from '../copy';
import { machineDisplayLabel, machineName, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import type { PaneBarInset } from '../panes/geometry';
import { machineTargetFor } from '../screens/terminal-screen/session-lookups';
import { GhostexRadii } from '../theme/palette';

import SegmentedStrip from '../components/common/SegmentedStrip';

import { readAccountUsage, readAccountUsageNow, redeemLimitReset, setLimitsOrder, setSignInIgnored } from './client';
import { useClaudeReadings } from './useClaudeReadings';
import { onMeterChange } from './meterChanges';
import { cardUnderFinger, orderAfterDrop, type CardFrame } from './limitsDrag';
import CostView from './CostView';
import { useUsageTab, type UsageTab } from './usageTabStore';
import {
  usageProviderIconColor,
  usageProviderIconId,
  usageProviderLabel,
  type LimitBar,
  type LimitReset,
  type LimitsAccount,
} from './usageMeters';

/** Settings > Accounts' "Needs sign-in" amber on the computer (settings_modal/tabs/accounts/widgets.rs). */
const NEEDS_SIGN_IN_AMBER = { dark: '#fcd34d', light: '#b45309' } as const;

/** How long a card is held before it lifts and follows the finger, as a Session Tags row's handle. */
const LIFT_HOLD_MS = 250;

/** How often the usage is read again while the view is open: the chat Accounts panel's poll. */
const READ_EVERY_MS = 30_000;
const PADDING = 12;

export type UsagePlacement = { kind: 'pane'; controlInset: PaneBarInset } | { kind: 'screen' };

type Reading = {
  /** Null until the first answer. */
  readonly accounts: readonly LimitsAccount[] | null;
  /** The computer's saved Limits order; null when it can't keep one, which leaves the cards where they are. */
  readonly order: readonly string[] | null;
  /** The last read's failure, in the computer's or the route's words. */
  readonly error: string | null;
  readonly busy: boolean;
};

const TABS: readonly UsageTab[] = ['limits', 'cost', 'tokens'];

export default function UsageView({
  machineId,
  placement,
  paneKey,
}: {
  machineId: string;
  placement: UsagePlacement;
  /** The pane this view is in (`usage:<origin>`), whose last tab it opens on; full screen keeps its pane's. */
  paneKey: string;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const record = useMachinesStore((state) => state.machines.find((machine) => machine.id === machineId) ?? null);
  const computer = record === null ? machineId : machineDisplayLabel(record);
  const known = record !== null;
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [tab, setTab] = useUsageTab(paneKey);
  const limits = tab === 'limits';
  const [reading, setReading] = useState<Reading>({ accounts: null, order: null, error: null, busy: known });
  // Only a read of this view's current computer may change what is shown; none after the view is gone.
  const latest = useRef(0);
  // An answer is out: a poll meanwhile starts no other read.
  const answerOut = useRef(false);

  const read = useCallback(
    (refresh: boolean) => {
      const machine = machineTargetFor(machineId);
      if (machine === null || answerOut.current) return;
      latest.current += 1;
      const ticket = latest.current;
      answerOut.current = true;
      setReading((current) => ({ ...current, busy: true }));
      readAccountUsage(machine, refresh).then(
        ({ accounts, order }) => {
          if (ticket !== latest.current) return;
          answerOut.current = false;
          setReading({ accounts, order, error: null, busy: false });
        },
        (error: unknown) => {
          if (ticket !== latest.current) return;
          answerOut.current = false;
          const message = error instanceof Error ? error.message : String(error);
          setReading((current) => ({ ...current, error: message, busy: false }));
        },
      );
    },
    [machineId],
  );

  // Refresh now on one account (CDXC:AgentProviders 2026-11-13 in server/src/accounts/usage_screen.rs): the computer
  // reads that account again, then the view reads the list. Usage-only accounts refresh through a fresh `list`, and
  // computers too old for `readUsageNow` fall back to a fresh `list` too.
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const refreshAccount = useCallback(
    (account: LimitsAccount) => {
      const machine = machineTargetFor(machineId);
      if (machine === null || refreshing !== null) return;
      if (account.usageOnly) {
        read(true);
        return;
      }
      setRefreshing(account.id);
      readAccountUsageNow(machine, account.id).then(
        () => {
          setRefreshing(null);
          read(false);
        },
        () => {
          setRefreshing(null);
          read(true);
        },
      );
    },
    [machineId, read, refreshing],
  );

  useEffect(() => {
    if (!limits) return undefined;
    read(false);
    const timer = setInterval(() => read(false), READ_EVERY_MS);
    const unsubscribe = onMeterChange((id) => {
      if (id !== machineId) return;
      // Discard a poll started before Pause, including a late failure.
      latest.current += 1;
      answerOut.current = false;
      read(false);
    });
    return () => {
      unsubscribe();
      clearInterval(timer);
      // The computer changed or the view is gone: the answer out is not this view's any more.
      latest.current += 1;
      answerOut.current = false;
    };
  }, [read, limits, machineId]);

  // A card held and dragged onto another takes its place (limitsDrag.ts): drawn there at once and saved on the
  // computer, which keeps the order for every client; a read already out is dropped so it can't put the old order back.
  const listRef = useRef<ViewInstance | null>(null);
  const cardFrames = useRef(new Map<string, CardFrame>());
  const [drag, setDrag] = useState<{ key: string; dy: number } | null>(null);
  const movable = known && reading.order !== null;
  const moveCard = useCallback(
    (key: string, finger: { x: number; y: number }) => {
      setDrag(null);
      const shown = (reading.accounts ?? []).map((account) => account.limitsKey).filter((k) => k.length > 0);
      measureInWindow(listRef, (frame) => {
        const target = cardUnderFinger(shown, cardFrames.current, frame, finger);
        const order = target === null ? null : orderAfterDrop(shown, key, target);
        const machine = machineTargetFor(machineId);
        if (order === null || machine === null) return;
        latest.current += 1;
        answerOut.current = false;
        setReading((current) => ({
          ...current,
          accounts:
            current.accounts === null
              ? null
              : current.accounts.slice().sort((a, b) => placeIn(order, a.limitsKey) - placeIn(order, b.limitsKey)),
        }));
        setLimitsOrder(machine, order).then(
          () => read(false),
          () => read(false),
        );
      });
    },
    [machineId, read, reading.accounts],
  );

  const inPane = placement.kind === 'pane';
  const laptopFold = useLaptopFold();
  const edges = useScrollToBarEdges(styles.content, inPane ? NO_BAR_INSETS : null);
  const inset = inPane ? placement.controlInset : NO_BAR_INSETS;
  const error = known ? reading.error : unreachableMessage(record === null ? 'the computer' : machineName(record));
  const { busy } = reading;
  const { accounts, others, refreshPeers } = useClaudeReadings(
    machineId,
    limits && known,
    reading.accounts,
    READ_EVERY_MS,
  );

  const strip = (
    <View style={[styles.tabs, { paddingLeft: inset.left, paddingRight: inset.right }]}>
      <SegmentedStrip
        items={TABS.map((key) => ({ key, label: UsageCopy.tabs[key] }))}
        selected={tab}
        onSelect={setTab}
        accessibilityLabel={UsageCopy.tabsLabel}
      />
    </View>
  );

  if (!limits) {
    return (
      <FoldListFrame fold={inPane ? null : laptopFold}>
        {strip}
        <CostView
          metric={tab === 'tokens' ? 'tokens' : 'cost'}
          horizontalInset={{ left: inset.left, right: inset.right }}
          barEdges={!inPane}
        />
      </FoldListFrame>
    );
  }

  return (
    <FoldListFrame fold={inPane ? null : laptopFold}>
      {strip}
      <ScrollView
        style={[styles.scroll, edges.scroll]}
        contentContainerStyle={[
          styles.content,
          edges.content,
          inPane && { paddingLeft: PADDING + inset.left, paddingRight: PADDING + inset.right },
        ]}
      >
        <View style={styles.head}>
          <Text style={styles.headTitle} accessibilityRole="header">
            {UsageCopy.head(computer)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={UsageCopy.refresh}
            accessibilityState={{ busy, disabled: busy || !known }}
            disabled={busy || !known}
            hitSlop={4}
            onPress={() => {
              read(true);
              refreshPeers.current();
            }}
            style={({ pressed }) => [styles.refresh, pressed && styles.pressed, (busy || !known) && styles.dim]}
          >
            <COMMAND_ICONS.refresh size={17} color={appearance.foreground} />
          </Pressable>
        </View>
        {error !== null ? (
          <View accessibilityRole="alert" style={styles.alert}>
            <Text style={styles.paragraph}>
              <Masked text={error} />
            </Text>
          </View>
        ) : null}
        {accounts === null && error === null ? (
          <View style={styles.pending}>
            <ActivityIndicator size="small" color={appearance.muted} accessibilityLabel={UsageCopy.loading} />
          </View>
        ) : null}
        {accounts !== null && accounts.length === 0 && others.length === 0 ? (
          <Text style={styles.paragraph}>{UsageCopy.noAccounts(computer)}</Text>
        ) : null}
        {/* The cards' frame is the cards and nothing else, which a drop's place (limitsDrag.ts) relies on. */}
        {accounts !== null && accounts.length > 0 ? (
        <View ref={listRef} collapsable={false} style={styles.cards}>
        {accounts.map((account, index) => (
          <MovableCard
            key={`${account.provider}:${account.id}`}
            movable={movable && account.limitsKey.length > 0}
            dy={drag !== null && drag.key === account.limitsKey ? drag.dy : null}
            onLayout={(frame) => cardFrames.current.set(account.limitsKey, frame)}
            onLift={() => setDrag({ key: account.limitsKey, dy: 0 })}
            onMove={(dy) => setDrag((was) => (was === null || was.key !== account.limitsKey ? was : { ...was, dy }))}
            onDrop={(finger) => moveCard(account.limitsKey, finger)}
            onCancel={() => setDrag(null)}
          >
          <AccountSection
            account={account}
            slotIndex={index}
            refreshing={refreshing === account.id || (account.usageOnly && busy)}
            onRefresh={
              known && refreshing === null && (!account.usageOnly || !busy)
                ? () => refreshAccount(account)
                : null
            }
            computer={computer}
            onIgnore={
              known && !account.usageOnly
                ? (ignored: boolean) => {
                    const machine = machineTargetFor(machineId);
                    if (machine === null) return;
                    // The computer's answer either way: a computer too old to keep it shows the warning again.
                    setSignInIgnored(machine, account.id, ignored).then(
                      () => read(false),
                      () => read(false),
                    );
                  }
                : null
            }
            onSignIn={
              known && !account.usageOnly
                ? () => navigation.navigate('Accounts', { machineId, reconnectAccountId: account.id })
                : null
            }
            onUseReset={
              known && !account.usageOnly
                ? async (reset: LimitReset, requestId: string) => {
                    const machine = machineTargetFor(machineId);
                    if (machine === null) throw new Error(UsageCopy.resetFailed);
                    try {
                      return await redeemLimitReset(machine, account.id, reset.id, requestId);
                    } finally {
                      // The computer read the account again before answering: show its new limits and count.
                      read(false);
                    }
                  }
                : null
            }
          />
          </MovableCard>
        ))}
        </View>
        ) : null}
        {others.map((account, index) => (
          <AccountSection
            key={account.id}
            account={account}
            slotIndex={(accounts?.length ?? 0) + index}
            computer={account.readingFrom ?? computer}
            refreshing={false}
            onRefresh={null}
            onIgnore={null}
            onSignIn={null}
            onUseReset={null}
          />
        ))}
        {known ? (
          <View style={styles.footerRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('Accounts', { machineId })}
              style={({ pressed }) => [styles.manage, pressed && styles.pressed]}
            >
              <Text style={styles.manageLabel}>{UsageCopy.manageAccounts}</Text>
            </Pressable>
            {accounts?.some((account) => account.hub.length > 0) ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate('CliProxyStatus', { machineId })}
                style={({ pressed }) => [styles.manage, pressed && styles.pressed]}
              >
                <Text style={styles.manageLabel}>{UsageCopy.cliProxyStatus}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </FoldListFrame>
  );
}

/** A key's place in `order`; keys it lacks go after, keeping their order (a stable sort). */
function placeIn(order: readonly string[], key: string): number {
  const at = order.indexOf(key);
  return at < 0 ? order.length : at;
}

/**
 * A Limits card that a hold then drag moves (the Session Tags rows' gesture: a pan that starts after a hold, its
 * callbacks on the JS thread). A short touch still reaches the card's buttons, and a swipe before the hold scrolls.
 */
function MovableCard({
  movable,
  dy,
  onLayout,
  onLift,
  onMove,
  onDrop,
  onCancel,
  children,
}: {
  movable: boolean;
  /** How far the held card follows the finger; null while it isn't held. */
  dy: number | null;
  onLayout: (frame: CardFrame) => void;
  onLift: () => void;
  onMove: (dy: number) => void;
  onDrop: (finger: { x: number; y: number }) => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const pan = usePanGesture({
    enabled: movable,
    activateAfterLongPress: LIFT_HOLD_MS,
    runOnJS: true,
    onActivate: onLift,
    onUpdate: (event) => onMove(event.translationY),
    onDeactivate: (event) => (event.canceled ? onCancel() : onDrop({ x: event.absoluteX, y: event.absoluteY })),
    // A touch the system took: the card goes back and nothing is saved.
    onFinalize: onCancel,
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        onLayout={(event) => {
          const { y, height } = event.nativeEvent.layout;
          onLayout({ y, height });
        }}
        style={dy === null ? null : [liftedStyles.lifted, { transform: [{ translateY: dy }] }]}
      >
        {children}
      </View>
    </GestureDetector>
  );
}

const liftedStyles = StyleSheet.create({ lifted: { zIndex: 1, opacity: 0.92 } });

function AccountSection({
  account,
  slotIndex,
  refreshing,
  onRefresh,
  computer,
  onIgnore,
  onSignIn,
  onUseReset,
}: {
  account: LimitsAccount;
  slotIndex: number;
  refreshing: boolean;
  /** Null while another account is being read, or the computer is unknown. */
  onRefresh: (() => void) | null;
  /** The computer the pane shows, as its title names it. */
  computer: string;
  /** "Don't use on <computer>" (true) and its Undo (false); null when the computer is unknown. */
  onIgnore: ((ignored: boolean) => void) | null;
  /** Opens the Accounts screen on this computer with the account's sign-in started; null when the computer is unknown. */
  onSignIn: (() => void) | null;
  /** Uses one of the account's limit resets on the computer; null when the computer is unknown. */
  onUseReset: ((reset: LimitReset, requestId: string) => Promise<{ outcome: string; message: string }>) | null;
}) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  // CDXC:AgentProviders 2026-11-21 DECISION: User: "change how we indicate that an account has issues: instead of the
  // text name of the account becoming yellow, add a small dot top right of the account's icon". A signed-out account
  // keeps its name and numbers in their usual colours and its icon wears the Space tile's dot in the amber its name
  // and numbers turned on 2026-11-19 (Q4198 A), the amber the computer's Settings > Accounts gives "Needs sign-in".
  const amber = account.signedOut ? (appearance.light ? NEEDS_SIGN_IN_AMBER.light : NEEDS_SIGN_IN_AMBER.dark) : null;
  // CDXC:AgentProviders 2026-12-04 DECISION: User (Q445): an account whose limits could not be read gets Try again,
  // which reads that account again (its Refresh now); the card then shows no refresh icon of its own, so the action
  // shows once.
  const unread =
    account.limits.length === 0 &&
    account.usageError.trim().length > 0 &&
    account.status !== 'loading' &&
    !account.signedOut;
  // Try again only where the computer can read that one account again (gx-chat-core `can_read_again`).
  const tryAgain = unread && account.tryAgain;
  const iconId = usageProviderIconId(account.provider);
  const Icon = AGENT_ICONS[iconId];
  const iconColor = usageProviderIconColor(iconId, appearance.light, appearance.foreground);
  const rawDisplayName = account.name.length > 0 ? account.name : usageProviderLabel(account.provider);
  const displayName = broadcastMode ? maskAccountSlot(slotIndex) : rawDisplayName;
  const subtitle = broadcastMode
    ? account.hub.length > 0
      ? UsageCopy.onHub('••••')
      : account.email.length > 0
        ? maskEmail(account.email)
        : ''
    : account.hub.length > 0
      ? UsageCopy.onHub(account.hub)
      : [account.email, account.plan].filter((part) => part.length > 0).join(' · ');
  const detailLine =
    !broadcastMode && account.details.length > 0
      ? account.details.map((entry) => `${entry.label} ${entry.value}`).join(' · ')
      : '';
  const shownUsageError = useWasmMaskedText(account.usageError);
  return (
    <View style={styles.account}>
      {/* CDXC:AgentProviders 2026-11-20 DECISION: User, of an amber account whose usage said nothing about it: "I see
          it's yellow so it's not connected, but when I open it it doesn't say anything about this so I can fix it with 1
          click". A signed-out account's section opens with where it is signed out and Sign in again, which runs that
          computer's sign-in (the Accounts screen's Reconnect, as the chat's Accounts & limits panel opens it). */}
      {amber !== null ? (
        <View accessibilityRole="alert" style={[styles.signIn, { borderColor: amber }]}>
          <Text style={[styles.signInText, { color: amber }]}>
            {account.usageOnly ? UsageCopy.signedOutUsageOnly(computer) : UsageCopy.signedOutOn(computer)}
          </Text>
          {onSignIn !== null ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${displayName}: ${UsageCopy.signInAgain}`}
              hitSlop={6}
              onPress={onSignIn}
              style={({ pressed }) => [styles.signInButton, pressed && styles.pressed]}
            >
              <Text style={styles.signInLabel}>{UsageCopy.signInAgain}</Text>
            </Pressable>
          ) : null}
          {/* CDXC:AgentProviders 2026-11-20 DECISION: User: "I want this account to actually not be signed in on arch,
              but I still see the warning. Can we have a button to dismiss the warning?". The x tells the computer the
              account isn't used there (gxserver's `signInIgnored`), which its desktop sidebar reads too. */}
          {onIgnore !== null ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={UsageCopy.dontUseOn(computer)}
              hitSlop={8}
              onPress={() => onIgnore(true)}
              style={({ pressed }) => [styles.signInDismiss, pressed && styles.pressed]}
            >
              <Text style={styles.signInDismissLabel}>×</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {account.signInIgnored ? (
        <View style={styles.ignoredLine}>
          <Text style={styles.paragraph}>{UsageCopy.notUsedOn(computer)}</Text>
          {onIgnore !== null ? (
            <>
              <Text style={styles.paragraph}>·</Text>
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => onIgnore(false)}>
                <Text style={styles.undo}>{UsageCopy.undo}</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}
      <View style={styles.nameLine}>
        {Icon !== undefined ? (
          <View style={styles.icon}>
            <Icon size={16} color={iconColor} />
            {amber !== null ? <CornerDot color={amber} ringColor={appearance.card} border={0} unit={(value) => value} /> : null}
          </View>
        ) : null}
        <Text style={styles.name} numberOfLines={1}>
          {displayName}
        </Text>
        <Text style={styles.email} numberOfLines={1}>
          {subtitle}
        </Text>
        {/* A hub account is read by the computer through its hub on its own schedule: it has no Refresh now. */}
        {account.readingFrom || account.hub.length > 0 || tryAgain ? null : refreshing ? (
          <ActivityIndicator size="small" color={appearance.muted} style={styles.accountRefresh} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={UsageCopy.refreshAccount(displayName)}
            accessibilityState={{ disabled: onRefresh === null }}
            disabled={onRefresh === null}
            hitSlop={10}
            onPress={onRefresh ?? undefined}
            style={({ pressed }) => [
              styles.accountRefresh,
              pressed && styles.pressed,
              onRefresh === null && styles.dim,
            ]}
          >
            <COMMAND_ICONS.refresh size={14} color={appearance.muted} />
          </Pressable>
        )}
      </View>
      {account.readingFrom ? (
        <Text style={styles.paragraph}>
          {account.readingOffline ? UsageCopy.readingOffline(account.readingFrom) : UsageCopy.readingFrom(account.readingFrom)}
          {account.stale ? ` · ${UsageCopy.lastReading}` : ''}
          {' · '}
          {account.readAt ? UsageCopy.readingAge(Math.max(0, Math.floor((Date.now() - account.readAt) / 60000))) : UsageCopy.readingUnknown}
        </Text>
      ) : null}
      {account.usageError.length > 0 && !unread ? (
        <Text style={styles.paragraph}>{shownUsageError}</Text>
      ) : null}
      {broadcastMode ? (
        <Text style={styles.paragraph}>Usage hidden in Broadcast mode.</Text>
      ) : account.limits.length > 0 ? (
        <LimitsList limits={account.limits} />
      ) : account.status === 'loading' ? (
        <Text style={styles.paragraph}>{UsageCopy.loadingAccount}</Text>
      ) : unread ? (
        <View style={styles.unread}>
          <View style={styles.unreadLine}>
            <View style={[styles.unreadDot, { backgroundColor: appearance.muted }]} />
            <Text style={styles.unreadText}>{UsageCopy.couldNotRead}</Text>
          </View>
          {tryAgain && (onRefresh !== null || refreshing) ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${displayName}: ${UsageCopy.tryAgain}`}
              accessibilityState={{ busy: refreshing, disabled: refreshing }}
              disabled={refreshing || onRefresh === null}
              onPress={onRefresh ?? undefined}
              style={({ pressed }) => [styles.manage, pressed && styles.pressed]}
            >
              <Text style={[styles.manageLabel, refreshing && { color: appearance.muted }]}>
                {refreshing ? UsageCopy.reading : UsageCopy.tryAgain}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : account.usageOnly && account.signedOut ? null : (
        <Text style={styles.paragraph}>{UsageCopy.unavailable}</Text>
      )}
      {detailLine.length > 0 ? <Text style={styles.paragraph}>{detailLine}</Text> : null}
      {account.resets !== null ? (
        <ResetsFooter
          count={account.resets}
          resets={account.limitResets}
          ready={account.status === 'ready'}
          onUse={onUseReset}
        />
      ) : null}
    </View>
  );
}

/** A limit's name column before the card has measured its names. */
const LIMIT_NAME_WIDTH = 84;
/** The shortest a bar may get beside the names before the card puts each name on its own line. */
const LIMIT_MIN_BAR = 40;
/** The value and reset columns and the three gaps between a row's four columns (`limitValue`, `limitReset`, `limitRow`). */
const LIMIT_FIXED_COLUMNS = 64 + 70 + 3 * 10;

/**
 * A Limits card's limits (CDXC:AgentProviders 2026-12-06 in gx-chat-core `menus/limits_cards.rs`, Q687): every limit the
 * same row in the same columns, so the bars start and end at the same x, the numbers sit right-aligned in one column and
 * the reset time in the same place on every row, as on the computer. A bar fills with what is used; a nearly used-up
 * limit has a full-strength bar and a bold number, and a used-up one also a bold name. No colour.
 *
 * CDXC:AgentProviders 2026-12-07 DECISION: User, of long limit names cut off on Usage's Limits cards ("Claude/GPT…" on
 * an Antigravity card; "wtf is this.. very bad man ... pls fix"), and yes to the same fix on the phone: names show in
 * full. The name column is as wide as the card's widest name (measured by a hidden copy the screen reader skips), so the
 * bars, numbers and reset times still line up within the card; when that would leave a bar shorter than
 * `LIMIT_MIN_BAR` (a narrow phone), every limit on the card puts its name on its own line with the bar, number and reset
 * under it, still in one set of columns. The computer's cards (usage_window/limits.rs) measure their names the same way.
 */
function LimitsList({ limits }: { limits: readonly LimitBar[] }) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [names, setNames] = useState<number | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const nameWidth = names === null ? LIMIT_NAME_WIDTH : Math.ceil(names) + 1;
  const stacked = width !== null && width - nameWidth - LIMIT_FIXED_COLUMNS < LIMIT_MIN_BAR;
  return (
    <View style={styles.limits} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View
        style={styles.limitNamesProbe}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={(event) => setNames(event.nativeEvent.layout.width)}
      >
        {limits.map((bar, index) => (
          <Text key={`${index}:${bar.name}`} style={[styles.limitName, styles.limitNameUsedUp, styles.limitNameFull]}>
            {bar.name}
          </Text>
        ))}
      </View>
      {limits.map((bar, index) => {
        const name = (
          <Text
            style={[
              styles.limitName,
              stacked ? styles.limitNameFull : { width: nameWidth },
              bar.usedUp && styles.limitNameUsedUp,
            ]}
            numberOfLines={stacked ? undefined : 1}
          >
            {bar.name}
          </Text>
        );
        const meter = (
          <>
            <View style={styles.limitMeter}>
              <LimitMeter bar={bar} />
            </View>
            <Text style={[styles.limitValue, bar.nearlyUsedUp && styles.limitValueHigh]} numberOfLines={1}>
              {bar.value}
            </Text>
            <View style={styles.limitReset}>
              {bar.resetIn !== null ? (
                <>
                  <COMMAND_ICONS.refresh size={11} color={appearance.muted} />
                  <Text style={styles.limitResetText} numberOfLines={1}>
                    {UsageCopy.resetTime(bar.resetIn)}
                  </Text>
                </>
              ) : null}
            </View>
          </>
        );
        return (
          <View
            key={`${index}:${bar.name}`}
            style={stacked ? styles.limitStacked : styles.limitRow}
            accessible
            accessibilityLabel={UsageCopy.limitUsed(bar.name, bar.value, bar.usedUp, bar.resetIn)}
          >
            {name}
            {stacked ? <View style={styles.limitRow}>{meter}</View> : meter}
          </View>
        );
      })}
    </View>
  );
}

/**
 * A Limits card's footer (Q688 in gx-chat-core `menus/limits_cards.rs`): "N limit resets left" and, behind a chevron
 * alone, the account's resets, each with when it expires and its own Use. Use asks "Use this reset now?" in place with
 * what the reset clears and how many are left after it; Reset uses it on the computer, as the computer's own Limits card
 * does (usage_window/limits_resets.rs).
 */
function ResetsFooter({
  count,
  resets,
  ready,
  onUse,
}: {
  count: number;
  resets: readonly LimitReset[];
  ready: boolean;
  onUse: ((reset: LimitReset, requestId: string) => Promise<{ outcome: string; message: string }>) | null;
}) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<{ outcome: string; message: string } | null>(null);
  // One idempotency key per reset, kept for its retries, so a retried claim never spends a second reset.
  const requestIds = useRef(new Map<string, string>());
  const shown = resets.filter((reset) => !claimed.has(reset.key));
  const listOpen = open && shown.length > 0;
  const busy = confirming !== null || claiming !== null;
  const use = (reset: LimitReset) => {
    if (onUse === null) return;
    const requestId = requestIds.current.get(reset.key) ?? randomUuid();
    requestIds.current.set(reset.key, requestId);
    setConfirming(null);
    setClaiming(reset.key);
    onUse(reset, requestId).then(
      (answer) => {
        if (answer.outcome === 'success' || answer.outcome === 'noCredit') {
          requestIds.current.delete(reset.key);
          setClaimed((was) => new Set(was).add(reset.key));
        }
        setResult({ outcome: answer.outcome, message: answer.message || UsageCopy.resetFailed });
        setClaiming(null);
      },
      (error: unknown) => {
        setResult({ outcome: 'failed', message: error instanceof Error ? error.message : UsageCopy.resetFailed });
        setClaiming(null);
      },
    );
  };
  // Hidden in Broadcast mode but kept mounted: a claim still under way keeps its key, so a retry never spends a second
  // reset.
  if (broadcastMode) return null;
  return (
    <View style={[styles.foot, { borderTopColor: appearance.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${UsageCopy.resetsLeft(count)}. ${listOpen ? UsageCopy.hideResets : UsageCopy.showResets}`}
        accessibilityState={{ expanded: listOpen, disabled: shown.length === 0 }}
        disabled={shown.length === 0}
        hitSlop={6}
        onPress={() => {
          setOpen((was) => !was);
          setConfirming(null);
        }}
        style={styles.footHead}
      >
        <Text style={styles.footText}>{UsageCopy.resetsLeft(count)}</Text>
        {shown.length > 0 ? <ChevronDownGlyph size={14} color={appearance.muted} rotated={listOpen} /> : null}
      </Pressable>
      {listOpen ? (
        <View style={styles.resetList}>
          {shown.map((reset, index) => {
            const asking = confirming === reset.key;
            const running = claiming === reset.key;
            return (
              <View key={reset.key} style={styles.resetGroup}>
                <View style={[styles.resetItem, { borderColor: appearance.border }]}>
                  <View style={[styles.resetNumber, { borderColor: appearance.border }]}>
                    <Text style={styles.resetNumberText}>{index + 1}</Text>
                  </View>
                  <View style={styles.resetText}>
                    <Text style={styles.resetExpires} numberOfLines={1}>
                      {UsageCopy.resetScoped(
                        reset.scope,
                        reset.expiresIn !== null ? UsageCopy.resetExpiresIn(reset.expiresIn) : UsageCopy.resetNoExpiry,
                      )}
                    </Text>
                    {reset.expiresAt !== null ? <Text style={styles.resetDate}>{localDate(reset.expiresAt)}</Text> : null}
                    {reset.note !== null ? <Text style={styles.resetNote}>{reset.note}</Text> : null}
                  </View>
                  {running ? (
                    <Text style={styles.resetDate}>{UsageCopy.resetting}</Text>
                  ) : !asking && ready && onUse !== null ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ disabled: busy }}
                      disabled={busy}
                      hitSlop={6}
                      onPress={() => {
                        setResult(null);
                        setConfirming(reset.key);
                      }}
                      style={({ pressed }) => [
                        styles.resetButton,
                        { borderColor: appearance.border },
                        pressed && styles.pressed,
                        busy && styles.dim,
                      ]}
                    >
                      <Text style={styles.resetButtonLabel}>{UsageCopy.useReset}</Text>
                    </Pressable>
                  ) : null}
                </View>
                {asking ? (
                  <View accessibilityRole="alert" style={[styles.confirm, { borderColor: appearance.border }]}>
                    <Text style={styles.confirmTitle}>{UsageCopy.useResetTitle(reset.scope)}</Text>
                    <Text style={styles.paragraph}>{reset.confirm}</Text>
                    <View style={styles.confirmActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => use(reset)}
                        style={({ pressed }) => [styles.confirmButton, styles.confirmReset, pressed && styles.pressed]}
                      >
                        <Text style={[styles.resetButtonLabel, styles.confirmResetLabel]}>{UsageCopy.confirmReset}</Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setConfirming(null)}
                        style={({ pressed }) => [
                          styles.confirmButton,
                          { borderColor: appearance.border, borderWidth: StyleSheet.hairlineWidth },
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.resetButtonLabel}>{UsageCopy.cancelReset}</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {result !== null ? (
        <Text style={[styles.resetResult, result.outcome === 'success' && { color: appearance.foreground }]}>
          {result.message}
        </Text>
      ) : null}
    </View>
  );
}

/** "Tue, Dec 8, 9:00 PM" in the phone's time zone. */
function localDate(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** A bar filled with what is used: muted, full-strength once nearly used up. */
function LimitMeter({ bar }: { bar: LimitBar }) {
  const appearance = useAppearance();
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: appearance.control, overflow: 'hidden' }}>
      <View
        style={{
          width: `${bar.used}%`,
          height: 6,
          borderRadius: 3,
          backgroundColor: bar.nearlyUsedUp ? appearance.foreground : appearance.muted,
        }}
      />
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    scroll: { flex: 1, backgroundColor: appearance.background },
    tabs: { paddingTop: 8, paddingBottom: 4, backgroundColor: appearance.background },
    content: { padding: PADDING, gap: 12, paddingBottom: 28 },
    cards: { gap: 12 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingLeft: 4 },
    // Takes the room the Refresh button leaves, so a long computer name wraps instead of pushing Refresh off-screen.
    headTitle: { flex: 1, minWidth: 0, color: appearance.foreground, fontSize: 16, fontWeight: '600' },
    refresh: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    pressed: { backgroundColor: appearance.cardActive },
    dim: { opacity: 0.45 },
    alert: {
      padding: 12,
      borderRadius: GhostexRadii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: appearance.border,
    },
    pending: { alignItems: 'center', paddingVertical: 16 },
    paragraph: { color: appearance.muted, fontSize: 13, lineHeight: 18 },
    account: { gap: 10, padding: 12, borderRadius: GhostexRadii.section, backgroundColor: appearance.card },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 20 },
    icon: { width: 16, height: 16 },
    name: { color: appearance.foreground, fontSize: 14, fontWeight: '600', flexShrink: 1 },
    email: { flex: 1, minWidth: 0, color: appearance.muted, fontSize: 12 },
    signIn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: GhostexRadii.control,
      borderWidth: StyleSheet.hairlineWidth,
    },
    signInText: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '600' },
    signInButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    signInLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    signInDismiss: { width: 28, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
    signInDismissLabel: { color: appearance.muted, fontSize: 18, lineHeight: 20 },
    ignoredLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    undo: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    accountRefresh: { width: 28, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
    footerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    manage: {
      alignSelf: 'flex-start',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
    },
    manageLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
    limits: { gap: 10, marginTop: 2 },
    limitRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    limitName: { color: appearance.muted, fontSize: 13 },
    limitNameUsedUp: { color: appearance.foreground, fontWeight: '600' },
    /** A name at its own width: in the hidden measuring copy, and on its own line in a stacked card. */
    limitNameFull: { alignSelf: 'flex-start' },
    limitNamesProbe: { position: 'absolute', top: 0, left: 0, opacity: 0, alignItems: 'flex-start' },
    limitStacked: { gap: 4 },
    limitMeter: { flex: 1, minWidth: 0 },
    limitValue: {
      width: 64,
      textAlign: 'right',
      color: appearance.foreground,
      fontSize: 13,
      fontVariant: ['tabular-nums'],
    },
    limitValueHigh: { fontWeight: '700' },
    limitReset: { width: 70, flexDirection: 'row', alignItems: 'center', gap: 4 },
    limitResetText: { flexShrink: 1, color: appearance.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
    foot: { paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, gap: 8 },
    footHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 },
    footText: { color: appearance.muted, fontSize: 12, lineHeight: 16 },
    resetList: { gap: 6 },
    resetGroup: { gap: 6 },
    resetItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 9,
      borderWidth: StyleSheet.hairlineWidth,
      backgroundColor: appearance.control,
    },
    resetNumber: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: 'center',
      justifyContent: 'center',
    },
    resetNumberText: { color: appearance.foreground, fontSize: 11, fontWeight: '600' },
    resetText: { flex: 1, minWidth: 0 },
    resetExpires: { color: appearance.foreground, fontSize: 13, fontWeight: '500' },
    resetDate: { color: appearance.muted, fontSize: 12 },
    resetNote: { color: appearance.muted, fontSize: 11 },
    resetButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: GhostexRadii.control,
      borderWidth: StyleSheet.hairlineWidth,
    },
    resetButtonLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '500' },
    confirm: {
      gap: 4,
      padding: 12,
      borderRadius: 10,
      borderWidth: StyleSheet.hairlineWidth,
      backgroundColor: appearance.control,
    },
    confirmTitle: { color: appearance.foreground, fontSize: 14, fontWeight: '600' },
    confirmActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
    confirmButton: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 9,
      borderRadius: GhostexRadii.control,
    },
    confirmReset: { backgroundColor: appearance.neutralFill },
    confirmResetLabel: { fontWeight: '600' },
    resetResult: { color: appearance.muted, fontSize: 12, lineHeight: 16 },
    unread: { gap: 10, alignItems: 'flex-start' },
    unreadLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    unreadDot: { width: 6, height: 6, borderRadius: 3 },
    unreadText: { color: appearance.muted, fontSize: 13 },
  });
