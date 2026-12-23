/**
 * The triage (the triage design): the Sessions list starts with "Waiting for you", the sessions that wait for the
 * user, the one waiting longest first, each a card with the answer that fits it (rules in `model.ts`), on every phone
 * and in every pose of the iPhone Duo. The cards stand in one row that scrolls sideways card by card when more wait
 * than fit (`layout.ts`); half folded as a book one card stands in each half, clear of the fold. The full list stays
 * below, where these sessions show a second time; a card's head opens its session exactly as its list row does. When
 * nothing waits, one quiet row says so.
 *
 * - Approval: the stored card's Deny and Allow (`approvalAnswer`) or the permission notice's folded rows, with their
 *   labels and answers from the chat core.
 * - Question with options one tap answers: the options, sent as the question card's option row sends them
 *   (`questionOptionAnswer`). Other questions: "Open Question" opens the session at its question card (the
 *   notification's `view=question` link).
 * - Any other waiting session: the short replies of Settings › Short Replies, under the last lines of its screen
 *   (`actions.ts` sends them).
 *
 * A tap locks the card's buttons at once. An answer is out once the chat takes its card away, a
 * short reply once the computer confirms it; the card then leaves and a message at the bottom says what went to which
 * session. While the computer cannot be reached the card keeps its locked buttons and the chat's reconnecting note.
 * An answer goes to the request the card showed when the finger came down (`AnswerButton`), and only once that
 * request and its answers have stood there for a moment (`ANSWER_ARM_MS`).
 * Question text and screen lines stay on this screen: nothing here is logged or notified.
 */

import { useAppearance } from '../../theme/useAppearance';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type PressableProps,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';

import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { useWasmMaskedTexts, wasmMaskGeneration } from '../../broadcast/wasmMask';
import { RECONNECTING_NOTE, questionOptionAnswer } from '../../chat/native/cards/answers';
import { Glyph } from '../../chat/native/cards/icons';
import { askColor, tint } from '../../chat/native/cards/askCard';
import { isShellTool, toneLook } from '../../chat/native/cards/ToneCard';
import { ApprovalCommandBox } from '../../chat/native/cards/ApprovalText';
import type * as DeepLinksModule from '../../app/deepLinks';
import { sessionDeepLink } from '../../app/deepLinkHandler';
import type { Notice } from '../../components/common/NoticeToast';
import { runGhostexCli } from '../../components/sessions/cli';
import { sessionChatRpc } from '../../chat/rust/transport';
import { NestedHorizontalScroll } from '../../components/common/HorizontalSwipe';
import { ChevronRightGlyph, CircleCheckGlyph } from '../../components/sessions/icons';
import { STATUS_DOT_SIZE, useSidebarInk } from '../../components/sessions/rows';
import { elapsedLabel } from '../../components/sessions/sessionStatus';
import { OverlappedDots } from '../../components/sessions/StatusDotStack';
import {
  agentIconTint,
  hasQuestion,
  resolveAgentIconId,
  type GhostexSession,
  type GhostexSummaryCapabilities,
} from '../../contract/mobileSummary';
import { TriageCopy, WallCopy } from '../../copy';
import type { MachineRecord } from '../../machines/store';
import { useSettingsStore } from '../../settings/store';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { acknowledgeSessionAttention } from '../../terminal/attention';
import { attachSessionKey } from '../../terminal/sessions';
import { colorOver, GhostexRadii, neutralButtonFills, SetupPalette } from '../../theme/palette';
import { readableSecondaryText, type SidebarAppearance } from '../../theme/sidebarAppearance';
import { sessionHasChatView, sessionOpensInChatView } from '../terminal-screen/session-lookups';
import { sessionTitle } from '../sessions-screen/session-actions';
import { statusBadge } from '../wall/badge';
import type { FoldDivision } from '../../../modules/ghostex-native/src/GhostexNative.types';
import { sendShortReply } from './actions';
import { foldInSection, frontAfterChange, nearestStop, stopAfterChange, triageRow } from './layout';
import { triageEntry, waitSignature, type TriageEntry, type TriageWait } from './model';
import { useTriageChats, useTriageTails, type TriageChat } from './useTriageData';

/** How often the cards' "waiting 5m" moves on while the triage is shown. */
const CLOCK_TICK_MS = 30_000;
/** Longer than the row takes to run on to a stop after a swipe. */
const COAST_LIMIT_MS = 1_500;
/** How long a request and its answers stand on a card before a tap counts, as for the approval rows of the chat's Inbox. */
const ANSWER_ARM_MS = 400;
const stoodLongEnough = (since: number): boolean => Date.now() - since >= ANSWER_ARM_MS;
const MONOSPACE = Platform.select({ ios: 'Menlo', default: 'monospace' });
const APPROVAL_HUE = toneLook('approval', false).hue ?? SetupPalette.WARN;

export type TriageSectionProps = {
  /**
   * The list's waiting sessions with their computers, the one waiting longest first (`model.ts`): every computer's above
   * the one Project list and the Unified list, the selected computer's with a tab each, as the list's own filter leaves
   * them.
   */
  waiting: readonly TriageWait<MachineRecord>[];
  appearance: SidebarAppearance;
  /** The fold's divisions in window points (`useFoldDivisions`): half folded as a book the row splits at the fold. */
  divisions?: readonly FoldDivision[];
  /** A card's head: the list row's own open. */
  onOpen: (machine: MachineRecord, session: GhostexSession) => void;
  /** The message at the bottom of the screen after a send. */
  onNotice: (notice: Omit<Notice, 'id'>) => void;
};

/** One waiting session as the row draws it. */
type RowCard = TriageWait<MachineRecord> & {
  /** The session's key across computers (`attachSessionKey`). */
  key: string;
  /** Its wait (`waitSignature`). */
  signature: string;
  chat: TriageChat | undefined;
  entry: TriageEntry;
  /** What the card asks now: the chat's request, else the session's wait; null once it waits no longer. */
  request: string | null;
};

export default function TriageSection({ waiting, appearance, divisions, onOpen, onNotice }: TriageSectionProps) {
  const shortReplies = useSettingsStore((state) => state.settings.shortReplies);
  const [nowMs, setNowMs] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(timer);
  }, []);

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
  const cards = waiting.map(({ machine, session, capabilities }): RowCard => {
    const key = attachSessionKey(machine.id, session.sessionId);
    const signature = waitSignature(session, capabilities);
    const chat = chats[key];
    const entry = triageEntry(session, capabilities, chat?.document ?? null);
    const request = entry.kind === 'approval' || entry.kind === 'question' ? `${chat?.asked}` : signature;
    return { key, machine, capabilities, session, signature, chat, entry, request };
  });
  // A card the chat still shows (a new approval or question) comes back even in the same wait.
  const shown = cards.filter(
    ({ key, signature, entry }) =>
      answered[key] !== signature || entry.kind === 'approval' || entry.kind === 'question',
  );
  const waits = cards.map(({ key, signature }) => `${key}\t${signature}`).join('\n');
  useEffect(() => {
    const now = new Set(waits.split('\n'));
    setAnswered((current) => {
      const kept = Object.entries(current).filter(([key, signature]) => now.has(`${key}\t${signature}`));
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept);
    });
  }, [waits]);

  /**
   * The places of the cards as a sideways swipe found them, until the row stands again: one that came or left meanwhile
   * would move the row under the finger. Each place draws its card as it is now; one that waits no longer stays as it
   * was last, with no request and its buttons locked. Null while the row stands.
   */
  const [held, setHeld] = useState<readonly RowCard[] | null>(null);
  const drawn =
    held === null ? shown : held.map((was) => shown.find(({ key }) => key === was.key) ?? { ...was, request: null });
  // What a place shows once its session waits no longer: the session and the request it was last drawn with.
  if (
    held !== null &&
    drawn.some(({ request, session }, index) => request !== held[index].request || session !== held[index].session)
  ) {
    setHeld(drawn);
  }

  const tails = useTriageTails(
    drawn
      .filter(({ entry }) => entry.kind === 'reply')
      .map(({ key, machine, session, signature }) => ({
        key,
        machine,
        projectId: session.projectId,
        sessionId: session.sessionId,
        signature,
      })),
  );

  const sentTo = useCallback(
    (key: string, signature: string, session: GhostexSession, title: string): void => {
      setAnswered((current) => ({ ...current, [key]: signature }));
      onNotice({ title, message: TriageCopy.sessionLine(sessionTitle(session), session.projectName), error: false });
    },
    [onNotice],
  );

  const reply = useCallback(
    async (key: string, signature: string, machine: MachineRecord, session: GhostexSession, text: string) => {
      try {
        await sendShortReply({ machine, session, chatView: sessionOpensInChatView(key, session) }, text, {
          run: runGhostexCli,
          sendToTerminal: async (target, terminalSession, reply) => {
            const answer = await sessionChatRpc(target, 'sendSessionMessage', {
              projectId: terminalSession.projectId,
              sessionId: terminalSession.sessionId,
              text: reply,
              submit: true,
            });
            if (answer.error !== null) throw new Error(answer.error.message);
          },
          acknowledge: acknowledgeSessionAttention,
        });
        sentTo(key, signature, session, TriageCopy.sent(text));
      } catch (error) {
        onNotice({
          title: TriageCopy.notSent,
          message: error instanceof Error ? error.message : String(error),
          error: true,
        });
        throw error;
      }
    },
    [onNotice, sentTo],
  );

  const openQuestion = useCallback((machine: MachineRecord, session: GhostexSession): void => {
    // The app's link module (with its navigation container) loads on the first question opened here, as on the
    // terminal screen's attention pane: the Sessions screen loads without it, as before.
    const { openDeepLink } = require('../../app/deepLinks') as typeof DeepLinksModule;
    openDeepLink(sessionDeepLink({ machineId: machine.id, sessionId: session.sessionId, view: 'question' }));
  }, []);

  // The row: its cards' width and stops from the section's measured width and, for the book's fold, its left edge in
  // the window; until measured it draws no card.
  const [width, setWidth] = useState(0);
  const [left, setLeft] = useState(0);
  const section = useRef<ViewInstance>(null);
  const windowSize = useWindowDimensions();
  useLayoutEffect(() => {
    // Which visible jump does this prevent? The row drawn without its cards, or at the old width, for one frame when
    // the section appears and when the phone turns or unfolds: the laid-out frame is read before the frame is shown.
    // `onLayout` below still follows any other change of the section's frame.
    section.current?.measureInWindow((x, _y, measured) => {
      if (measured <= 0) return;
      setWidth(measured);
      setLeft(x);
    });
  }, [windowSize.width, windowSize.height]);
  const row = triageRow(width, drawn.length, foldInSection(divisions, left, width));
  const rowScroll = useRef<ScrollViewInstance>(null);
  /**
   * Where the row stands: the card the user swiped to the front (null at the row's start, where the longest wait stays
   * in front), the stop and its offset `x`, and the cards it was put there with, by key. The card is kept when the row is
   * too short to put it in front, so it is in front again once the phone folds back.
   */
  const stand = useRef<{ front: string | null; stop: number; x: number; keys: string }>({
    front: null,
    stop: 0,
    x: 0,
    keys: '',
  });
  const stops = row.stops.join(',');
  const keys = drawn.map(({ key }) => key).join('\n');
  useLayoutEffect(() => {
    // Which visible jump does this prevent? Another card in front, or the row past its end or between two cards, for one
    // frame after its cards or stops changed (a card answered or new, the phone turned or unfolded): it stands on the
    // stop of the card that was in front, or at its end.
    const at = stand.current;
    const cardKeys = keys.split('\n');
    if (at.keys !== keys) {
      at.front = at.front === null || at.stop === 0 ? null : frontAfterChange(at.front, at.keys.split('\n'), cardKeys);
      at.keys = keys;
    }
    const index = at.front === null ? 0 : cardKeys.indexOf(at.front);
    const now = stops.split(',').map(Number);
    at.stop = Math.min(index, now.length - 1);
    at.x = stopAfterChange(index, now);
    rowScroll.current?.scrollTo({ x: at.x, animated: false });
  }, [stops, keys]);
  const coast = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(coast.current), []);
  /** The row is dragged: between the drag's begin and its end as the row reports them. */
  const dragging = useRef(false);
  /** The swipe is over, the row at `offset`: the card there is the one in front, and the row takes its cards as they are now. */
  const stands = (offset: number): void => {
    clearTimeout(coast.current);
    const stop = nearestStop(offset, row.stops);
    stand.current.front = stop === 0 ? null : drawn[stop].key;
    stand.current.stop = stop;
    stand.current.x = row.stops[stop];
    setHeld(null);
  };
  const grabbed = (): void => {
    clearTimeout(coast.current);
    dragging.current = true;
    setHeld(drawn);
  };
  /** The swipe counts for nothing: the row goes back to the card in front and takes its cards as they are now. */
  const goesBack = (): void => {
    dragging.current = false;
    rowScroll.current?.scrollTo({ x: stand.current.x, animated: false });
    setHeld(null);
  };
  /**
   * The gesture on the row is over. The row says so itself (`letGo`), except when the system takes the touch (Android
   * then ends the drag without a word) or the row stopped scrolling under the finger. iOS calls a finger that lifts
   * `canceled` too, so there the row's own word is waited for, as after any other end.
   */
  const gestureOver = ({ canceled }: { canceled: boolean }): void => {
    if (!dragging.current) return;
    if (canceled && Platform.OS === 'android') goesBack();
    else coast.current = setTimeout(goesBack, COAST_LIMIT_MS);
  };
  const letGo = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>): void => {
    // Late, after the system took the touch: the row stands already.
    if (!dragging.current) return;
    dragging.current = false;
    clearTimeout(coast.current);
    const offset = nativeEvent.contentOffset.x;
    // Where iOS says the row will come to rest; Android gives the speed alone.
    const target = nativeEvent.targetContentOffset?.x;
    const end = target ?? offset;
    const still = target !== undefined || !nativeEvent.velocity?.x;
    if (still && Math.abs(row.stops[nearestStop(end, row.stops)] - offset) < 1) stands(offset);
    // It runs on to a stop and says so (`onMomentumScrollEnd`); should it not, the cards are not held for good.
    else coast.current = setTimeout(() => stands(end), COAST_LIMIT_MS);
  };

  return (
    <View
      ref={section}
      accessibilityLabel={TriageCopy.section}
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width);
        section.current?.measureInWindow((x) => setLeft(x));
      }}
      style={[styles.section, { borderBottomColor: appearance.border }]}
    >
      {drawn.length === 0 ? (
        <View style={styles.empty}>
          <CircleCheckGlyph size={18} color={SetupPalette.OK} />
          <Text style={[styles.emptyText, { color: appearance.muted }]}>{TriageCopy.nothingWaiting}</Text>
        </View>
      ) : (
        <>
          <Text accessibilityRole="header" style={[styles.heading, { color: appearance.muted }]}>
            {TriageCopy.heading(shown.length)}
          </Text>
          {width > 0 ? (
            // Sideways only while more wait than fit; it then takes the drag from the Space swipe around the list.
            <NestedHorizontalScroll
              ref={rowScroll}
              scrollEnabled={row.stops.length > 1}
              snapToOffsets={row.stops}
              disableIntervalMomentum
              decelerationRate="fast"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[styles.row, { gap: row.gap }]}
              onScrollBeginDrag={grabbed}
              onScrollEndDrag={letGo}
              onMomentumScrollEnd={({ nativeEvent }) => stands(nativeEvent.contentOffset.x)}
              onFinalize={gestureOver}
            >
              {drawn.map(({ key, machine, session, capabilities, signature, chat, entry, request }) => (
                <TriageCard
                  key={key}
                  width={row.cardWidth}
                  session={session}
                  capabilities={capabilities}
                  request={request}
                  entry={entry}
                  chat={chat}
                  waited={elapsedLabel(session.attentionEnteredAt, nowMs)}
                  tail={tails[key] ?? []}
                  replies={shortReplies}
                  appearance={appearance}
                  onOpen={() => onOpen(machine, session)}
                  onAnswered={(title) => sentTo(key, signature, session, title)}
                  onReply={(text) => reply(key, signature, machine, session, text)}
                  onOpenQuestion={() => openQuestion(machine, session)}
                />
              ))}
            </NestedHorizontalScroll>
          ) : null}
        </>
      )}
    </View>
  );
}

type TriageCardProps = {
  /** The card's width in the row (`layout.ts`). */
  width: number;
  session: GhostexSession;
  /** The computer's summary capabilities, which the card's status dots read. */
  capabilities: GhostexSummaryCapabilities;
  /** What the card asks now; null once it waits no longer and only keeps its place in the row. */
  request: string | null;
  entry: TriageEntry;
  /** The session's chat, for the entries answered through it. */
  chat: TriageChat | undefined;
  waited: string | null;
  tail: readonly string[];
  replies: readonly string[];
  appearance: SidebarAppearance;
  onOpen: () => void;
  /** The chat took the answered card away: `title` says what went out. */
  onAnswered: (title: string) => void;
  /** Resolves once the computer took the reply; rejects (and has said why) when it did not. */
  onReply: (text: string) => Promise<void>;
  onOpenQuestion: () => void;
};

/**
 * An answer handed to the chat: the request it is for, how often the chat had given that back, the card it was given on
 * with the masks its words came under, its label, its message once out, and whether that was said.
 */
type Pending = {
  request: string | null;
  returned: number | undefined;
  entry: TriageEntry;
  masks: number | null;
  label: string;
  title: string;
  out: boolean;
};

function TriageCard({
  width,
  session,
  capabilities,
  request,
  entry: last,
  chat,
  waited,
  tail,
  replies,
  appearance,
  onOpen,
  onAnswered,
  onReply,
  onOpenQuestion,
}: TriageCardProps) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [replying, setReplying] = useState<{ request: string | null; text: string } | null>(null);
  const ink = useSidebarInk();
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const gone = request === null;
  // Read as the card is drawn: `useWasmMaskedTexts` below draws it again whenever the masks change.
  const masks = useBroadcastMode() ? wasmMaskGeneration() : null;
  /**
   * Whether Broadcast mode went on, or another value became private, after words came: the chat core masks nothing on a
   * card that waits no longer, and the phone's own read misses values that Markdown splits or a shortened command cuts.
   */
  const outdated = (cameUnder: number | null | undefined): boolean => masks !== null && cameUnder !== masks;
  // Then the card says what a waiting one says while its chat is held back.
  const asked = gone && outdated(chat?.masks) ? triageEntry(session, capabilities, null) : last;
  const returned = chat?.returned;
  const answering = asked.kind === 'approval' || asked.kind === 'question';
  /** The answer on its way: no longer once the chat gave its request back, unanswered, or asks something else. */
  const sending =
    pending !== null && (gone || !answering || (pending.request === request && pending.returned === returned))
      ? pending
      : null;
  // The answered card keeps its words until the triage lets it go, or they are outdated.
  const entry = sending !== null && !answering && !outdated(sending.masks) ? sending.entry : asked;
  const sendingLabel = sending === null || sending.out ? null : sending.label;
  const sendingReply = replying !== null && replying.request === request ? replying.text : null;
  const locked = gone || sending !== null || sendingReply !== null || (answering && asked.busy);
  /** The request with the answers the card offers for it: what a tap means. */
  const offer = asked.kind === 'reply' && !gone ? JSON.stringify([request, replies]) : request;
  /** What a tap meets on this card now, and since when; read when it happens, not as the button was drawn. */
  const now = useRef<{ offer: string | null; returned: number | undefined; locked: boolean; since: number }>({
    offer: null,
    returned: undefined,
    locked: true,
    since: 0,
  });
  useLayoutEffect(() => {
    // No visible jump: it runs before the frame is shown, so that a tap on it is never judged by the frame before.
    const since = now.current.offer === offer ? now.current.since : Date.now();
    now.current = { offer, returned, locked, since };
  });
  useLayoutEffect(() => {
    // Which visible jump does this prevent? The row one card further on for one frame: the answered card stands locked
    // only until the triage lets it go, and the row stands on its front card again in the same frame.
    if (pending === null || gone) return;
    if (!answering && !pending.out) {
      setPending({ ...pending, out: true });
      onAnswered(pending.title);
    } else if (!answering || sending === null) {
      setPending(null);
    }
  }, [answering, gone, pending, sending, onAnswered]);

  /** Whether the card still offers what it did as the button was drawn, long enough to have been read, and takes a tap. */
  const takes = (): boolean =>
    now.current.offer === offer &&
    now.current.returned === returned &&
    !now.current.locked &&
    stoodLongEnough(now.current.since);
  const answer = (label: string, title: string, action: Parameters<TriageChat['dispatch']>[0]): void => {
    if (chat === undefined || !takes() || chat.dispatch(action) === false) return;
    now.current.locked = true;
    setPending({ request, returned, entry, masks: chat.masks, label, title, out: false });
  };
  const sendReply = (text: string): void => {
    if (!takes()) return;
    now.current.locked = true;
    const sent = { request, text };
    setReplying(sent);
    onReply(text).catch(() => {
      if (mounted.current) setReplying((current) => (current === sent ? null : current));
    });
  };
  const title = sessionTitle(session);
  // Quoted agent text, so read as Markdown: a value split by `**` or a link is still found whole.
  const maskInputs = useMemo(() => [title, session.projectName, ...tail], [session.projectName, tail, title]);
  const maskText = useWasmMaskedTexts(maskInputs, { chat: true });

  const iconId = resolveAgentIconId(
    session.agentIcon,
    session.agentName.length > 0 ? session.agentName : session.agent,
  );
  const Icon = AGENT_ICONS[iconId] ?? AGENT_ICONS.terminal;
  const shownTitle = maskText(title);
  const shownProject = maskText(session.projectName);
  const shownTail = tail.map((line) => maskText(line));
  const dots = statusBadge(session, capabilities)?.dots ?? [];
  // The appearance's neutral fill.
  const fills = neutralButtonFills(ink.light);
  // The question's hue of the chat's ask card, its darker light-page tone on a light card.
  const askHue = askColor(ink.light);

  return (
    <View
      accessibilityLabel={shownTitle}
      style={[styles.card, { width, backgroundColor: appearance.card, borderColor: appearance.border }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={TriageCopy.open(shownTitle, waited)}
        disabled={gone}
        onPress={onOpen}
        style={({ pressed }) => [styles.head, pressed ? { backgroundColor: appearance.cardActive } : null]}
      >
        <Icon size={18} color={agentIconTint(iconId)} />
        <View style={styles.name}>
          <Text style={[styles.title, { color: appearance.foreground }]} numberOfLines={1}>
            {shownTitle}
          </Text>
          {shownProject.length > 0 ? (
            <Text style={[styles.project, { color: appearance.muted }]} numberOfLines={1}>
              {shownProject}
            </Text>
          ) : null}
        </View>
        {waited !== null ? <Text style={[styles.waited, { color: ink.time }]}>{waited}</Text> : null}
        <OverlappedDots colors={dots} size={STATUS_DOT_SIZE} ringColor={appearance.card} />
        <ChevronRightGlyph size={14} color={appearance.mutedGlyph} />
      </Pressable>
      <View style={styles.body}>
        {entry.kind === 'approval' ? (
          <>
            <ToneLine
              glyph="shield-check"
              hue={APPROVAL_HUE}
              title={entry.title}
              detail={entry.detail}
              appearance={appearance}
            />
            {entry.command.length > 0 ? (
              // CDXC:SessionChat 2026-11-29 WHY: The quick card drew the raw command cut to four lines with no count, so a long command's end and its hidden characters were out of sight one tap from Allow. It draws the chat core's display as the chat's approval cards do: markers, a counted gap, the real end and what the computer left out. Allow stays one tap away (Q183), so the command shows whole above it without scrolling: the core's compact view (start, counted gap and real end in about eight lines), not the chat's scroll box, which showed only its first eight lines (the third security review).
              <ApprovalCommandBox
                display={entry.commandDisplay}
                command={entry.command}
                shell={isShellTool(entry.tool)}
                cut={entry.commandCut}
                compact
              />
            ) : (
              <Text style={[styles.question, { color: appearance.foreground }]}>{entry.ask}</Text>
            )}
            <View style={styles.actions}>
              <CardButton
                label={sendingLabel === entry.deny.label ? TriageCopy.sending : entry.deny.label}
                appearance={appearance}
                accessibilityLabel={entry.deny.label}
                disabled={locked}
                onPress={() => answer(entry.deny.label, TriageCopy.sent(entry.deny.label), entry.deny.action)}
              />
              <CardButton
                primary
                label={sendingLabel === entry.approve.label ? TriageCopy.sending : entry.approve.label}
                appearance={appearance}
                accessibilityLabel={entry.approve.label}
                disabled={locked}
                onPress={() => answer(entry.approve.label, TriageCopy.sent(entry.approve.label), entry.approve.action)}
              />
            </View>
          </>
        ) : entry.kind === 'approvalInSession' ? (
          <ToneLine
            glyph="shield-check"
            hue={APPROVAL_HUE}
            title={WallCopy.badge.approval}
            detail={TriageCopy.approvalInSession}
            appearance={appearance}
          />
        ) : entry.kind === 'question' ? (
          <>
            <QuestionText header={entry.header} text={entry.text} appearance={appearance} />
            <View accessibilityLabel={TriageCopy.answers} style={styles.options}>
              {entry.options.map((option, index) => (
                <AnswerButton
                  key={index}
                  accessibilityLabel={option}
                  disabled={locked}
                  onPress={() => answer(option, TriageCopy.answered(option), questionOptionAnswer(index))}
                  style={({ pressed }) => [
                    styles.option,
                    { backgroundColor: pressed ? fills.pressed : fills.rest },
                    sendingLabel === option ? { borderColor: askHue } : null,
                    locked && sendingLabel !== option ? styles.disabled : null,
                  ]}
                >
                  <Text style={[styles.optionText, { color: appearance.foreground }]}>{option}</Text>
                  {sendingLabel === option ? (
                    // On the option's neutral fill (at rest, or pressed while the finger is still down).
                    <Text
                      style={[
                        styles.sending,
                        {
                          color: readableSecondaryText(appearance.muted, appearance.foreground, [
                            colorOver(fills.rest, appearance.card),
                            colorOver(fills.pressed, appearance.card),
                          ]),
                        },
                      ]}
                    >
                      {TriageCopy.sending}
                    </Text>
                  ) : null}
                </AnswerButton>
              ))}
            </View>
          </>
        ) : entry.kind === 'openQuestion' ? (
          <>
            {entry.text.length > 0 ? (
              <QuestionText
                header={entry.reason === 'steps' ? TriageCopy.stepHeader(entry.header, entry.steps) : entry.header}
                text={entry.text}
                appearance={appearance}
              />
            ) : null}
            {entry.reason !== null ? (
              <Text style={[styles.hint, { color: appearance.muted }]}>
                {entry.reason === 'steps'
                  ? TriageCopy.hint.steps(entry.steps)
                  : entry.reason === 'multiSelect'
                    ? TriageCopy.hint.multiSelect
                    : TriageCopy.hint.text}
              </Text>
            ) : null}
            <CardButton
              label={TriageCopy.openQuestion}
              appearance={appearance}
              glyph={<Glyph name="help-circle" size={16} color={appearance.foreground} />}
              disabled={gone}
              onPress={onOpenQuestion}
            />
          </>
        ) : (
          <>
            {shownTail.length > 0 ? (
              <View
                accessible
                accessibilityLabel={`${TriageCopy.lastOutput}: ${shownTail.join('\n')}`}
                style={[styles.tail, { borderColor: appearance.border }]}
              >
                {shownTail.map((line, index) => (
                  <Text key={index} style={[styles.tailLine, { color: appearance.foreground }]} numberOfLines={1}>
                    {line}
                  </Text>
                ))}
              </View>
            ) : null}
            <View accessibilityLabel={TriageCopy.shortReplies} style={styles.replies}>
              {replies.map((text, index) => (
                <AnswerButton
                  key={`${index}:${text}`}
                  accessibilityLabel={text}
                  disabled={locked}
                  onPress={() => sendReply(text)}
                  style={({ pressed }) => [
                    styles.reply,
                    {
                      backgroundColor: pressed ? fills.pressed : fills.rest,
                      borderColor: sendingReply === text ? askHue : appearance.border,
                    },
                    locked && sendingReply !== text ? styles.disabled : null,
                  ]}
                >
                  <Text style={[styles.replyText, { color: appearance.foreground }]}>
                    {sendingReply === text ? TriageCopy.sending : text}
                  </Text>
                </AnswerButton>
              ))}
            </View>
          </>
        )}
      </View>
      {!gone && answering && asked.reconnecting ? (
        <Text
          accessibilityRole="alert"
          style={[styles.note, { color: appearance.muted, borderTopColor: appearance.border }]}
        >
          {RECONNECTING_NOTE}
        </Text>
      ) : null}
    </View>
  );
}

/** The approval's line in the chat's approval tone: a tinted tile, the title and a muted detail. */
function ToneLine({
  glyph,
  hue,
  title,
  detail,
  appearance,
}: {
  glyph: 'shield-check';
  hue: string;
  title: string;
  detail: string;
  appearance: SidebarAppearance;
}) {
  return (
    <View style={styles.tone}>
      <View style={[styles.toneTile, { backgroundColor: tint(hue, 0.16), borderColor: tint(hue, 0.4) }]}>
        <Glyph name={glyph} size={16} color={hue} />
      </View>
      <View style={styles.name}>
        <Text style={[styles.toneTitle, { color: appearance.foreground }]}>{title}</Text>
        {detail.length > 0 ? (
          <Text style={[styles.project, { color: appearance.muted }]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function QuestionText({ header, text, appearance }: { header: string; text: string; appearance: SidebarAppearance }) {
  // The ask hue reads on the dark cards only; a light card's header takes its ink (the marks keep the hue).
  const ink = useSidebarInk();
  return (
    <View>
      {header.length > 0 ? (
        <Text style={[styles.questionHeader, { color: ink.light ? appearance.foreground : askColor(false) }]}>
          {header}
        </Text>
      ) : null}
      <Text style={[styles.question, { color: appearance.foreground }]}>{text}</Text>
    </View>
  );
}

/**
 * A button that does what it said when one finger came down on it. `onPress` belongs to the card as it was drawn; React
 * Native calls the newest one, also on a button locked or drawn anew under the finger, and reports the finger as down
 * again when it leaves the button and comes back. An accessibility service presses without a finger: it gets the card as
 * it is drawn now.
 */
function AnswerButton({ onPress, disabled, ...button }: Omit<PressableProps, 'onPress'> & { onPress: () => void }) {
  const touched = useRef<(() => void) | null>(null);
  const lifted = (): void => {
    touched.current = null;
  };
  return (
    <Pressable
      {...button}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      onPressIn={() => {
        touched.current ??= onPress;
      }}
      onPress={() => {
        const press = touched.current ?? onPress;
        lifted();
        press();
      }}
      onTouchEnd={lifted}
      onTouchCancel={lifted}
    />
  );
}

/**
 * A card's button: the primary one in the model's accent, the others the neutral fill of the appearance (a wash of white
 * on dark cards, of black on light ones) with the ink that reads on it.
 */
function CardButton({
  label,
  accessibilityLabel,
  primary = false,
  glyph,
  appearance,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  primary?: boolean;
  glyph?: ReactNode;
  appearance: SidebarAppearance;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useAppearance();
  const fills = neutralButtonFills(colors.light);
  return (
    <AnswerButton
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: primary
            ? pressed
              ? colors.primaryFillPressed
              : colors.primaryFill
            : pressed
              ? fills.pressed
              : fills.rest,
        },
        disabled ? styles.disabled : null,
      ]}
    >
      {glyph}
      <Text
        style={[
          styles.buttonLabel,
          {
            color: appearance.foreground,
          },
        ]}
      >
        {label}
      </Text>
    </AnswerButton>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
    paddingTop: 4,
    paddingBottom: 14,
    marginBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  heading: { paddingHorizontal: 4, fontSize: 13, fontWeight: '600' },
  // Cards of different heights stand top-aligned; the tallest sets the row's height. Their gap comes from the row.
  row: { alignItems: 'flex-start' },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 6 },
  emptyText: { fontSize: 14 },
  card: {
    borderRadius: GhostexRadii.section,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  name: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '600' },
  project: { fontSize: 12 },
  waited: { fontSize: 13, fontVariant: ['tabular-nums'] },
  body: { gap: 10, paddingHorizontal: 12, paddingBottom: 12 },
  tone: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toneTile: {
    width: 30,
    height: 30,
    borderRadius: GhostexRadii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toneTitle: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8 },
  button: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: GhostexRadii.control,
  },
  primaryPressed: { opacity: 0.88 },
  buttonLabel: { fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  questionHeader: { fontSize: 12, fontWeight: '600', marginBottom: 2 },
  question: { fontSize: 15, lineHeight: 20 },
  hint: { fontSize: 13 },
  options: { gap: 6 },
  option: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: GhostexRadii.control,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionText: { flex: 1, fontSize: 15 },
  sending: { fontSize: 12 },
  tail: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: GhostexRadii.control,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tailLine: { fontFamily: MONOSPACE, fontSize: 11, lineHeight: 15 },
  replies: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reply: {
    minHeight: 44,
    minWidth: 72,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: GhostexRadii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  replyText: { fontSize: 15, fontWeight: '500' },
  note: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
