/**
 * The Inbox on a card right above the Sessions screen's bottom bar, one item at a time: everything the Inbox of every
 * project shows, in Catch up's order (`inbox/list.ts` `inboxInOrder`, `InboxItemCard.tsx`), then the sessions that wait
 * without anything in it (`model.ts`, `TriageCard.tsx`). A swipe sideways brings the next or the one before, a swipe
 * down tucks the card into one line that a tap or a swipe up opens again, and See all opens the Inbox. The list runs
 * behind it and scrolls clear of it. Nothing shows while nothing waits.
 *
 * CDXC:Inbox 2026-12-24 DECISION: User, of the Inbox row at the top of the Sessions list above the "Waiting for you"
 * card: "they need to be at the bottom of the screen ... so I can swipe and do all of this from the bottom of the
 * screen", "the order of the cards at the bottom needs to be the same as the order that we have for Catch Up", "At the
 * bottom, it's for quick actions, or you can click to go to the actual full thing". Both are the Inbox now: the card
 * takes finished work too, over only what needs the user, and the row at the top is gone (the Inbox is also in the ☰
 * menu, for when no card shows). It supersedes the phone's half of "Sidebar row" (2026-12-23); the desktop keeps its row.
 *
 * CDXC:Sessions 2026-12-23 DECISION: User, of the row of cards that stood above the Sessions list: "i really don't like
 * the waiting on you ui"; then, of one tidy card in its place: "allow swiping between them and let's show them at the
 * bottom above the bar at the bottom". They picked a stack of cards ("2 of 4") over dots, swiping down to tuck the card
 * away over a card that always stays full size, and an "Open Live page" button on a card a Live page waits behind.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from 'react-native';
import { GestureDetector, GestureStateManager, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { FoldDivision } from '../../../modules/ghostex-native/src/GhostexNative.types';
import type * as DeepLinksModule from '../../app/deepLinks';
import { sessionDeepLink } from '../../app/deepLinkHandler';
import {
  SWIPE_ACTIVATE_SLOP,
  SWIPE_FLICK_MIN_DISTANCE,
  SWIPE_FLICK_VELOCITY,
} from '../../components/common/HorizontalSwipe';
import { Glyph } from '../../chat/native/cards/icons';
import type { Notice } from '../../components/common/NoticeToast';
import { ChevronDownGlyph, ChevronRightGlyph } from '../../components/sessions/icons';
import { elapsedLabel } from '../../components/sessions/sessionStatus';
import { hasQuestion, type GhostexSession } from '../../contract/mobileSummary';
import { InboxCopy, TriageCopy } from '../../copy';
import { inboxInOrder, inboxItemKey, type InboxItem, type InboxProject } from '../../inbox/list';
import { useInbox, useInboxStore } from '../../inbox/store';
import { machineDisplayLabel, useMachinesStore, type MachineRecord } from '../../machines/store';
import { attachSessionKey } from '../../terminal/sessions';
import { colorOver } from '../../theme/palette';
import type { SidebarAppearance } from '../../theme/sidebarAppearance';
import { FloatingGlass, RADIUS, SIDE_GAP, useAboveBottomBar, useFloatingFrame } from '../sessions-screen/BottomBar';
import { sessionTitle } from '../sessions-screen/session-actions';
import { sessionHasChatView } from '../terminal-screen/session-lookups';
import { cardPlace, foldInSection, frontAfterChange } from './layout';
import { triageEntry, waitSignature, withoutInbox, type TriageEntry, type TriageWait } from './model';
import InboxItemCard from './InboxItemCard';
import TriageCard from './TriageCard';
import { useTriageChats, type TriageChat } from './useTriageData';
import { useWaitingCard } from './waitingCard';
import type * as WaitingPageModule from './WaitingPage';

/** How often the cards' "waiting 5m" moves on while the triage is shown. */
const CLOCK_TICK_MS = 30_000;
/** How far each card behind the front one shows above it, and how many show. */
const STACK_STEP = 7;
const STACK_INSET = 12;
const STACK_SHOWN = 2;
/** The most of the screen's height a card takes; a longer one scrolls. */
const MAX_HEIGHT_SHARE = 0.6;
/** How far down a slow drag tucks the card, and how far sideways one changes it, as a share of its width. */
const TUCK_DISTANCE = 60;
const STEP_SHARE = 0.3;
const SLIDE_MS = 180;
const SETTLE = { damping: 24, stiffness: 280, mass: 0.8 };

export type TriageDockProps = {
  /**
   * The list's waiting sessions with their computers, the one waiting longest first (`model.ts`): every computer's over
   * the one Project list and the Unified list, the selected computer's with a tab each, as the list's own filter leaves
   * them.
   */
  waiting: readonly TriageWait<MachineRecord>[];
  appearance: SidebarAppearance;
  /** The fold's divisions in window points (`useFoldDivisions`): half folded as a book the card keeps off the fold. */
  divisions?: readonly FoldDivision[];
  /** A card's head: the list row's own open. */
  onOpen: (machine: MachineRecord, session: GhostexSession) => void;
  /** The message at the bottom of the screen after a send. */
  onNotice: (notice: Omit<Notice, 'id'>) => void;
  /** Opens the whole Inbox. */
  onSeeAll: () => void;
  /** The room the dock takes above the bar, which the list and the message leave free; 0 once nothing shows. */
  onHeight: (height: number) => void;
};

type DockCard =
  { kind: 'item'; key: string; project: InboxProject; item: InboxItem } | { kind: 'wait'; key: string; wait: WaitCard };
type WaitCard = TriageWait<MachineRecord> & {
  key: string;
  signature: string;
  chat: TriageChat | undefined;
  entry: TriageEntry;
  request: string;
};

export default function TriageDock({
  waiting: listed,
  appearance,
  divisions,
  onOpen,
  onNotice,
  onSeeAll,
  onHeight,
}: TriageDockProps) {
  const inbox = useInbox();
  const items = useMemo(() => inboxInOrder(inbox), [inbox]);
  // What the Inbox holds, put off or leaves out has its card there or none.
  const waiting = useMemo(() => withoutInbox(listed, inbox), [listed, inbox]);
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const severalComputers = useMachinesStore((state) => state.machines.length > 1);

  const chatTargets = useMemo(
    () =>
      waiting
        .filter(
          ({ session, capabilities }) =>
            sessionHasChatView(session) &&
            (session.awaitingApproval ||
              hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer)),
        )
        .map(({ machine, session }) => ({
          key: attachSessionKey(machine.id, session.sessionId),
          machine,
          projectId: session.projectId,
          sessionId: session.sessionId,
        })),
    [waiting],
  );
  const chats = useTriageChats(chatTargets);

  /** Sessions answered here, by key, with the wait they were answered in: hidden until the computer's list moves on. */
  const [answered, setAnswered] = useState<Readonly<Record<string, string>>>({});
  const cards = waiting.map(({ machine, session, capabilities }) => {
    const key = attachSessionKey(machine.id, session.sessionId);
    const signature = waitSignature(session, capabilities);
    const chat = chats[key];
    const entry = triageEntry(session, capabilities, chat?.document ?? null);
    const request = entry.kind === 'approval' || entry.kind === 'question' ? `${chat?.asked}` : signature;
    return { key, machine, capabilities, session, signature, chat, entry, request };
  });
  // A card the chat still shows (a new approval, question or Live page) comes back even in the same wait.
  const shown = cards.filter(
    ({ key, signature, entry }) =>
      answered[key] !== signature ||
      entry.kind === 'approval' ||
      entry.kind === 'question' ||
      (entry.kind === 'openQuestion' && entry.page !== null),
  );
  const waits = cards.map(({ key, signature }) => `${key}\t${signature}`).join('\n');
  useEffect(() => {
    const now = new Set(waits.split('\n'));
    setAnswered((current) => {
      const kept = Object.entries(current).filter(([key, signature]) => now.has(`${key}\t${signature}`));
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept);
    });
  }, [waits]);

  // The card in front stays there while its session waits, whatever comes or goes around it; then the next one follows.
  const { front, tucked } = useWaitingCard();
  const cardsShown: DockCard[] = [
    ...items.map(({ project, item }): DockCard => {
      return { kind: 'item', key: inboxItemKey(project.machineId, item), project, item };
    }),
    ...shown.map((wait): DockCard => ({ kind: 'wait', key: wait.key, wait })),
  ];
  const order = cardsShown.map(({ key }) => key);
  const keys = order.join('\n');
  const before = useRef<readonly string[]>(order);
  // What stood here before the Inbox was first read gives way to the Inbox's first card.
  const read = useRef(inbox.loaded);
  const stays = front !== null && read.current === inbox.loaded;
  // An answer taken back brings its card to the front again.
  const back = useInboxStore((state) => state.returned);
  const returned = back !== null && order.includes(back) && !before.current.includes(back) ? back : null;
  const frontKey = returned ?? (stays ? frontAfterChange(front, before.current, order) : null) ?? order[0] ?? null;
  const index = frontKey === null ? 0 : order.indexOf(frontKey);
  useLayoutEffect(() => {
    // No visible jump: it only keeps what this frame already shows.
    read.current = inbox.loaded;
    before.current = keys.length === 0 ? [] : keys.split('\n');
    // Once nothing waits the next wait starts with its whole card again.
    useWaitingCard.setState(frontKey === null ? { front: null, tucked: false } : { front: frontKey });
  }, [frontKey, keys, inbox.loaded]);

  const sentTo = useCallback(
    (key: string, signature: string, session: GhostexSession, title: string): void => {
      setAnswered((current) => ({ ...current, [key]: signature }));
      onNotice({ title, message: TriageCopy.sessionLine(sessionTitle(session), session.projectName), error: false });
    },
    [onNotice],
  );
  const openQuestion = useCallback((machine: MachineRecord, session: GhostexSession): void => {
    // The app's link module (with its navigation container) loads on the first question opened here, as on the
    // terminal screen's attention pane: the Sessions screen loads without it, as before.
    const { openDeepLink } = require('../../app/deepLinks') as typeof DeepLinksModule;
    openDeepLink(sessionDeepLink({ machineId: machine.id, sessionId: session.sessionId, view: 'question' }));
  }, []);
  /** The Live page open over the screen; it stays while its card goes, as a page only waiting to be seen does at once. */
  const [openPage, setOpenPage] = useState<Pick<WaitingPageModule.WaitingPageProps, 'target' | 'page'> | null>(null);
  const pageSheet = openPage === null ? null : <OpenPage {...openPage} onClose={() => setOpenPage(null)} />;

  const bottom = useAboveBottomBar();
  const windowSize = useWindowDimensions();
  const dock = useRef<ViewInstance>(null);
  const [left, setLeft] = useState(SIDE_GAP);
  const [width, setWidth] = useState(windowSize.width - 2 * SIDE_GAP);
  const place = cardPlace(width, foldInSection(divisions, left, width));
  const count = order.length;
  const behind = tucked ? 0 : Math.min(count - 1, STACK_SHOWN);

  const reduceMotion = useReducedMotion();
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const opacity = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const decided = useSharedValue(false);
  const sideways = useSharedValue(false);
  const headHeight = useSharedValue(0);
  const bodyScrolls = useSharedValue(false);

  const latest = useRef({ order, index });
  latest.current = { order, index };
  /** Brings the next card (1) or the one before (-1) to the front, sliding in from its side. */
  const step = useCallback(
    (delta: -1 | 1): void => {
      const { order: now, index: at } = latest.current;
      const next = now[at + delta];
      if (next !== undefined) {
        useWaitingCard.setState({ front: next });
        if (!reduceMotion) {
          dragX.value = delta * place.width * STEP_SHARE;
          opacity.value = 0.25;
        }
      }
      dragX.value = reduceMotion ? 0 : withTiming(0, { duration: SLIDE_MS, easing: Easing.out(Easing.cubic) });
      opacity.value = reduceMotion ? 1 : withTiming(1, { duration: SLIDE_MS });
    },
    [dragX, opacity, place.width, reduceMotion],
  );
  const tuck = useCallback(
    (next: boolean): void => {
      useWaitingCard.setState({ tucked: next });
      dragY.value = 0;
    },
    [dragY],
  );
  const onScrolls = useCallback((scrolls: boolean) => (bodyScrolls.value = scrolls), [bodyScrolls]);
  const onHeadHeight = useCallback(
    (height: number) => {
      if (height > 0) headHeight.value = height;
    },
    [headHeight],
  );

  const canPrev = !tucked && index > 0;
  const canNext = !tucked && index < count - 1;
  const cardWidth = place.width;
  // It decides by the first few points of travel: sideways and up or down are the dock's, except up or down over a body
  // that scrolls. A drag it takes cancels the press on the button under the finger.
  const pan = usePanGesture({
    manualActivation: true,
    maxPointers: 1,
    onTouchesDown: (event) => {
      'worklet';
      const touch = event.changedTouches[0] ?? event.allTouches[0];
      if (touch === undefined) return;
      decided.value = event.numberOfTouches > 1;
      startX.value = touch.absoluteX;
      startY.value = touch.absoluteY;
      if (event.numberOfTouches > 1) GestureStateManager.fail(event.handlerTag);
      else if (bodyScrolls.value && !tucked && touch.y > headHeight.value) sideways.value = true;
      else sideways.value = false;
    },
    onTouchesMove: (event) => {
      'worklet';
      const touch = event.changedTouches[0] ?? event.allTouches[0];
      if (touch === undefined || decided.value) return;
      const dx = touch.absoluteX - startX.value;
      const dy = touch.absoluteY - startY.value;
      if (dx * dx + dy * dy < SWIPE_ACTIVATE_SLOP * SWIPE_ACTIVATE_SLOP) return;
      decided.value = true;
      const across = Math.abs(dx) > Math.abs(dy);
      const onlyAcross = sideways.value;
      sideways.value = across;
      if (across ? !tucked : !onlyAcross) GestureStateManager.activate(event.handlerTag);
      else GestureStateManager.fail(event.handlerTag);
    },
    onUpdate: (event) => {
      'worklet';
      if (sideways.value) {
        const free = event.translationX < 0 ? canNext : canPrev;
        dragX.value = free ? event.translationX : event.translationX * 0.2;
      } else {
        dragY.value = tucked ? Math.min(0, event.translationY * 0.4) : Math.max(0, event.translationY);
      }
    },
    onDeactivate: (event) => {
      'worklet';
      const flick = (speed: number, travel: number): boolean =>
        Math.abs(speed) >= SWIPE_FLICK_VELOCITY &&
        Math.abs(travel) >= SWIPE_FLICK_MIN_DISTANCE &&
        Math.sign(speed) === Math.sign(travel);
      if (sideways.value) {
        const dx = event.translationX;
        const free = dx < 0 ? canNext : canPrev;
        if (!event.canceled && free && (Math.abs(dx) >= cardWidth * STEP_SHARE || flick(event.velocityX, dx))) {
          runOnJS(step)(dx < 0 ? 1 : -1);
          return;
        }
        dragX.value = withSpring(0, SETTLE);
        return;
      }
      const dy = event.translationY;
      const far = Math.abs(dy) >= TUCK_DISTANCE || flick(event.velocityY, dy);
      if (!event.canceled && far && (tucked ? dy < 0 : dy > 0)) {
        runOnJS(tuck)(!tucked);
        return;
      }
      dragY.value = withSpring(0, SETTLE);
    },
  });
  const moved = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: dragX.value }, { translateY: dragY.value }],
  }));

  const { frame, onLayout } = useFloatingFrame(bottom);
  const cardFrame = frame === null ? null : { ...frame, x: frame.x + place.left, y: frame.y + behind * STACK_STEP };
  const report = useRef(onHeight);
  report.current = onHeight;
  useEffect(() => {
    if (count === 0) report.current(0);
  }, [count]);
  useEffect(() => () => report.current(0), []);

  const actions = [
    ...(canNext ? [{ name: 'next', label: TriageCopy.next }] : []),
    ...(canPrev ? [{ name: 'previous', label: TriageCopy.previous }] : []),
    { name: 'tuck', label: TriageCopy.tuck },
  ];
  const act = (name: string): void => (name === 'tuck' ? tuck(true) : step(name === 'next' ? 1 : -1));
  const inFront = cardsShown[index];
  const summary = [
    InboxCopy.summary(inbox.pings, inbox.finished, inbox.review),
    shown.length > 0 ? TriageCopy.more(shown.length, items.length > 0) : '',
  ]
    .filter((part) => part.length > 0)
    .join(', ');
  const heading = (
    <View style={styles.heading}>
      <Glyph name="inbox" size={15} color={appearance.foreground} />
      <Text accessibilityRole="header" style={[styles.headingText, { color: appearance.foreground }]}>
        {inbox.loaded ? InboxCopy.title : TriageCopy.section}
      </Text>
      {count > 1 ? (
        <Text style={[styles.place, { color: appearance.muted }]}>{TriageCopy.place(index + 1, count)}</Text>
      ) : null}
      {inbox.loaded ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={InboxCopy.seeAllLabel}
          testID="inbox-card-see-all"
          hitSlop={{ left: 12, right: 12 }}
          onPress={onSeeAll}
          style={({ pressed }) => [styles.seeAll, pressed ? { opacity: 0.6 } : null]}
        >
          <Text style={[styles.seeAllText, { color: appearance.foreground }]}>{InboxCopy.seeAll}</Text>
          <ChevronRightGlyph size={14} color={appearance.foreground} />
        </Pressable>
      ) : null}
    </View>
  );
  const shell = {
    appearance,
    heading,
    actions,
    onAction: act,
    maxHeight: windowSize.height * MAX_HEIGHT_SHARE,
    onScrolls,
    onHeadHeight,
  };
  const surface = { backgroundColor: appearance.card, borderColor: colorOver(appearance.border, appearance.card) };

  const card = (): ReactNode => (
    <View
      ref={dock}
      pointerEvents="box-none"
      testID="waiting-for-you"
      style={[styles.dock, { bottom }]}
      onLayout={(event) => {
        onLayout(event);
        setWidth(event.nativeEvent.layout.width);
        report.current(event.nativeEvent.layout.height + 8);
        dock.current?.measureInWindow((x) => setLeft(x));
      }}
    >
      {Array.from({ length: behind }, (_, layer) => {
        // The farthest one first, narrower and higher than the one before it.
        const depth = behind - layer;
        const top = layer * STACK_STEP;
        const edge = place.left + depth * STACK_INSET;
        return (
          <View
            key={depth}
            pointerEvents="none"
            style={[styles.behind, surface, { top, left: edge, width: place.width - 2 * depth * STACK_INSET }]}
          >
            <FloatingGlass frame={frame === null ? null : { ...frame, x: frame.x + edge, y: frame.y + top }} />
          </View>
        );
      })}
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.card,
            surface,
            { marginLeft: place.left, width: place.width, marginTop: behind * STACK_STEP },
            moved,
          ]}
        >
          <View style={styles.clip}>
            <FloatingGlass frame={cardFrame} />
            {tucked ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${inbox.loaded ? InboxCopy.title : TriageCopy.section}, ${summary}`}
                accessibilityState={{ expanded: false }}
                onPress={() => tuck(false)}
                style={({ pressed }) => [styles.line, pressed ? { backgroundColor: appearance.cardActive } : null]}
              >
                <Glyph name="inbox" size={18} color={appearance.foreground} />
                <Text numberOfLines={1} style={[styles.lineText, { color: appearance.foreground }]}>
                  {inbox.loaded ? InboxCopy.title : TriageCopy.section}
                </Text>
                <Text numberOfLines={1} style={[styles.lineCount, { color: appearance.muted }]}>
                  {summary}
                </Text>
                <ChevronDownGlyph size={16} color={appearance.mutedGlyph} rotated />
              </Pressable>
            ) : null}
            {!tucked && inFront?.kind === 'item' ? (
              <InboxItemCard
                key={inFront.key}
                project={inFront.project}
                item={inFront.item}
                nowMs={nowMs}
                onOpenPage={(target, page) => setOpenPage({ target, page })}
                {...shell}
              />
            ) : null}
            {/* A session's card stays mounted, so an answer on its way from one is followed while another is in front. */}
            {shown.map(({ key, machine, session, capabilities, signature, chat, entry, request }) => {
              const front = !tucked && key === frontKey;
              return (
                <View key={key} style={front ? null : styles.hidden}>
                  <TriageCard
                    front={front}
                    computer={severalComputers ? machineDisplayLabel(machine) : ''}
                    session={session}
                    capabilities={capabilities}
                    request={request}
                    entry={entry}
                    chat={chat}
                    waited={elapsedLabel(session.attentionEnteredAt, nowMs)}
                    onOpen={() => onOpen(machine, session)}
                    onAnswered={(title) => sentTo(key, signature, session, title)}
                    onOpenQuestion={() => openQuestion(machine, session)}
                    onOpenPage={(page) => {
                      // Once its answers are out the card goes, before the computer's list follows.
                      setAnswered((current) => ({ ...current, [key]: signature }));
                      const { projectId, sessionId } = session;
                      setOpenPage({ target: { key, machine, projectId, sessionId }, page: { id: page } });
                    }}
                    {...shell}
                  />
                </View>
              );
            })}
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
  // The page keeps its place beside the card, so it stays as it is when the last card goes.
  return (
    <>
      {count === 0 ? null : card()}
      {pageSheet}
    </>
  );
}

/** The page's sheet, with its WebView, loads on the first page opened here: the Sessions screen starts without it. */
function OpenPage(props: WaitingPageModule.WaitingPageProps) {
  const { default: WaitingPage } = require('./WaitingPage') as typeof WaitingPageModule;
  return <WaitingPage {...props} />;
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: SIDE_GAP, right: SIDE_GAP },
  behind: { position: 'absolute', height: 2 * RADIUS, borderRadius: RADIUS, borderWidth: 1, overflow: 'hidden' },
  card: {
    borderRadius: RADIUS,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  clip: { borderRadius: RADIUS - 1, overflow: 'hidden' },
  hidden: { display: 'none' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14 },
  lineText: { marginLeft: 4, fontSize: 15, fontWeight: '500' },
  lineCount: { flex: 1, minWidth: 0, fontSize: 13, textAlign: 'right' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 40, paddingHorizontal: 14 },
  headingText: { fontSize: 13, fontWeight: '600' },
  place: { fontSize: 13, fontVariant: ['tabular-nums'] },
  seeAll: { marginLeft: 'auto', minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAllText: { fontSize: 13, fontWeight: '500' },
});
