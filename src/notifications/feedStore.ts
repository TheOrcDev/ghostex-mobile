/**
 * Agent notifications and the attention list, wired to the app: one `FeedEventSource` for the app's
 * lifetime reads every enabled computer's notification feed over the warm link on every screen, keeps the
 * rows for the attention list, turns new rows into local notifications (`processHostEvents`),
 * runs the one-time ask and opens the session a notification names when it is tapped.
 *
 * Pushes go through the same gate. A push that comes while the app is in front, or inactive, is one iOS asks the
 * app about: the app takes it, iOS shows nothing of it, and its event goes through `processHostEvents` like a
 * feed row, with the feed row id it carries (`notificationId`) as the event's id, so the push and the row of one
 * event announce once and share the one rate limit; the finished, waiting and error switches apply to it as to
 * any notification the running app posts. A push whose computer the phone cannot name is left to iOS. While the
 * app is out of front (in the background, or inactive) it posts nothing of its own for a feed row of a computer
 * that confirmed it accepted this phone's push registration (`pushComputers`, kept across launches in the record of
 * announced events): only the push announces that event, or the app takes it while inactive. That holds for a row
 * read out of front and for a row read in front whose session list still waited when the app left the front (each
 * read keeps the stretch in front it began in), and it is judged once the stored record is read. A row of any other
 * computer keeps the app's own notification, also one whose registration has no answer yet or whose acceptance was
 * lost with a stored record that could not be read (a push of an older registration can then come as well).
 * Back in front from inactive (without a background phase, which rebaselines every computer), every computer is
 * read again at once and the rows that read brings count as read out of front, because iOS may have shown their
 * pushes itself; every later read is in front again. A push iOS showed while the app was in the background is
 * handed to the record as that event's notification by the background run (`recordPushShownByIos`, `pushStore.ts`),
 * with the channels it used; so is a worker's push iOS shows while the app is in front, unless its event had its
 * notification already, which the app then takes (`takeForegroundPush`).
 * A tapped notification opens its session and a tapped push marks its row read like a
 * tapped notification of the app; a waiting event's push opens the question card when the session's fresh list
 * shows a pending question (`openWaitingPush`). A tap's opening holds while no later tap came and the person did
 * not leave for another screen or session (`personNavigations`), and each of its steps checks that. At a cold start
 * both wait for the saved computers. A needs-input event that an Off choice kept quiet is held while the app runs and
 * mapped again after every read of its computer's session list, so a wait that turns out to be a question notifies
 * once Questions lets it (`heldByChoice`).
 *
 * Host contracts it reads (feature-detected): the feed endpoints over the
 * warm link (an older computer on the exec route has no feed for the phone: `legacy`), the
 * `stream=notifications` channel when the computer lists `notificationStream`, the feed kind `failed`, and in
 * the session list `pendingQuestionCount` and the question-card field `awaitingAnswer`, the latter only when
 * the summary's `capabilities` announce it (`sessionFacts`).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { logAppEvent } from '../app/appLog';
import {
  accountsDeepLink,
  approvalsDeepLink,
  computerLoadDeepLink,
  notificationsSettingsDeepLink,
  parseAccountsLink,
  parseApprovalsLink,
  parseComputerLoadLink,
  sessionDeepLink,
} from '../app/deepLinkHandler';
import { openDeepLink, personNavigations, setSessionOpenedMarker, tapOpens } from '../app/deepLinks';
import { chatMachineLink, onChatLinkHandshake } from '../chat/rust/machine-link';
import { hasQuestion } from '../contract/mobileSummary';
import { useInventoryStore } from '../inventory/store';
import { enabledMachines, machineDisplayLabel, useMachinesStore, type MachineRecord } from '../machines/store';
import { useSettingsStore } from '../settings/store';
import { fetchClosedSessions, restoreClosedSession } from '../sessions/closedSessions';
import type { ClosedSession } from '../sessions/sessionSearch';
import { sessionOnScreen } from '../terminal/zmxDisplay';
import {
  endedCandidates,
  listsCurrently,
  machineFeed,
  sessionKey,
  unreadRowIds,
  type AttentionRow,
} from './attentionRows';
import {
  HOST_EVENT_KINDS,
  hostEventFromFeedRow,
  mapEvent,
  sessionFacts,
  type HostEvent,
  type HostEventKind,
  type SessionFacts,
} from './events';
import { FeedEventSource, FeedUnavailableError, type FeedReadFailure } from './eventSource';
import {
  FeedRequestError,
  markRowsRead,
  markShownRowsRead,
  readFeed,
  updateFeed,
  updateWholeFeed,
  type FeedRpc,
  type FeedUpdate,
} from './feedClient';
import { ACCOUNT_SESSION_PREFIX, COMPUTER_SESSION_PREFIX, isAccountRow, isSessionlessRow, type FeedRow, type FeedSnapshot } from './feedContract';
import { inboxChanged } from '../inbox/inboxChanges';
import { metersChanged } from '../usage/meterChanges';
import {
  noteNotificationStreamOpen,
  notifyRemoteScreenStateEvent,
  registerNotificationStreamEnsurer,
} from '../remoteScreen/stateStream';
import { NOTIFICATION_STREAM_CAPABILITY, openFeedStream } from './feedStream';
import { noteSwitchRequestFrame } from './switchRequestStore';
import { catchUpApprovalAlerts, noteApprovalFrame } from '../security/approvalAlerts';
import { listApprovals } from '../security/approvals';
import { redialAfterServerStop } from '../app/autoReconnect';
import { installAskAfterPairing } from './askAfterPairing';
import { runFirstAsk, type PermissionState } from './firstAsk';
import {
  ensureProvidesAppNotificationSettings,
  expoNotificationCentre,
  expoPermission,
  installNotificationCentre,
  NOTIFICATIONS_SUPPORTED,
} from './notificationCentre';
import { announcedEvents, provenAttention, type AnnouncedEventsStorage, type EventIdentity } from './eventIdentity';
import { processHostEvents, type NotificationData, type NotificationOutcome, type NotifyDeps } from './notify';
import { pushEventFromData, pushMachineId, type PushEvent } from './pushMessage';
import { isRemoteScreenLink, resolveTappedNotificationScreenTarget } from './screenTarget';
import { alertChoiceFor } from './settings';

const FEED_REQUEST_TIMEOUT_MS = 10_000;
/** How long new events wait for the computer's fresh session list before they are mapped with what is there. */
const SESSION_LIST_WAIT_MS = 5_000;

export type MachineFeedStatus = 'loading' | 'ready' | FeedReadFailure;

export type MachineFeedState = {
  status: MachineFeedStatus;
  rows: readonly FeedRow[];
};

type AttentionFeedState = {
  /** Per enabled computer; a computer appears once its first read finished. */
  feeds: Record<string, MachineFeedState>;
  /** The system's notification permission; null until read. */
  permission: PermissionState | null;
  /**
   * The computers that confirmed they accepted this phone's push registration, as the record of announced events
   * keeps them across launches (`pushAccepted`); null until the stored record is read. While the app is out of front
   * only their pushes announce their events, and Settings says that these computers can notify while Ghostex is
   * closed.
   */
  pushComputers: readonly string[] | null;
  /**
   * Enabled push computers that registered without `pushSeparateNeedsYou` in this launch, so Settings › Notifications
   * can name them when Approvals, Questions and Waiting do not share one choice.
   */
  legacySplitComputers: readonly string[];
  /**
   * Per computer: the sessions it lists as closed, read for the attention list when it shows sessions its session
   * list does not hold (`endedCandidates`), the last good read kept through a failed one (`readClosedSessions`); a
   * Done or Failed session reads "Ended" only when it is here.
   */
  closed: Record<string, readonly ClosedSession[]>;
  /** Restores of ended sessions under way or failed, by `sessionKey`; a success leaves no entry. */
  restores: Record<string, 'running' | 'failed'>;
};

export const useAttentionFeedStore = create<AttentionFeedState>()(() => ({
  feeds: {},
  permission: null,
  pushComputers: null,
  legacySplitComputers: [],
  closed: {},
  restores: {},
}));

/** The computers the source reads: enabled ones whose sign-in the inventory has not seen fail. */
function feedMachines(): MachineRecord[] {
  const inventories = useInventoryStore.getState().inventoriesByMachineId;
  return enabledMachines(useMachinesStore.getState()).filter((machine) => {
    const failure = inventories[machine.id]?.lastErrorCode;
    return failure !== 'authFailed' && failure !== 'hostKeyChanged';
  });
}

function machineById(machineId: string): MachineRecord | undefined {
  return enabledMachines(useMachinesStore.getState()).find((machine) => machine.id === machineId);
}

/** Requests to this computer's gxserver over the warm link; throws `FeedUnavailableError` without one. */
async function feedRpc(machine: MachineRecord): Promise<FeedRpc> {
  const link = chatMachineLink(machine);
  const route = await link.route();
  if (route === 'legacy') throw new FeedUnavailableError('legacy');
  if (route !== 'socket') throw new FeedUnavailableError('unreachable');
  return async (method, params) => {
    const answer = await link.rpc(method, params, FEED_REQUEST_TIMEOUT_MS);
    if (answer.error?.code === 'unreachable') throw new FeedUnavailableError('unreachable');
    if (answer.error?.code === 'notFound') throw new FeedUnavailableError('legacy');
    return answer;
  };
}

type PendingFeedOpKind =
  | { type: 'markRead'; ids: readonly string[] }
  | { type: 'markUnread'; id: string }
  | { type: 'dismiss'; id: string }
  | { type: 'markAllRead'; ids: readonly string[] }
  | { type: 'clearAll'; ids: readonly string[] }
  | { type: 'markFinishedSeen'; ids: readonly string[] };

type PendingFeedOp = {
  id: number;
  epoch: number;
  kind: PendingFeedOpKind;
  superseded: boolean;
  seenOnSuccess: readonly Pick<FeedRow, 'id' | 'kind'>[];
};

/** Per-computer monotonic epoch bumped on local optimistic edits so stale reads/markAllSeen never overwrite them. */
const feedEpochs = new Map<string, number>();

/** Per-computer rows (`${id}\n${kind}`) already seen in the Notifications list (cleared on explicit markUnread). */
const optimisticallySeen = new Map<string, Set<string>>();

/** Per-computer last raw server rows, used to re-overlay active ops and roll back failed ops instantly. */
const rawFeedRows = new Map<string, readonly FeedRow[]>();

/** Per-computer ordered in-flight optimistic operations, replayed on top of every incoming snapshot. */
const pendingFeedOps = new Map<string, PendingFeedOp[]>();
const lastAppliedFeedEpoch = new Map<string, number>();
let nextFeedOpId = 0;

function seenRowStamp(row: Pick<FeedRow, 'id' | 'kind'>): string {
  return `${row.id}\n${row.kind}`;
}

function feedEpoch(machineId: string): number {
  return feedEpochs.get(machineId) ?? 0;
}

function bumpFeedEpoch(machineId: string): number {
  const next = feedEpoch(machineId) + 1;
  feedEpochs.set(machineId, next);
  return next;
}

function noteAppliedFeedEpoch(machineId: string, epoch: number): void {
  const prev = lastAppliedFeedEpoch.get(machineId) ?? 0;
  if (epoch > prev) lastAppliedFeedEpoch.set(machineId, epoch);
}

function sameOpKind(a: PendingFeedOpKind, b: PendingFeedOpKind): boolean {
  if (a.type !== b.type) return false;
  if ('id' in a && 'id' in b) return a.id === b.id;
  if ('ids' in a && 'ids' in b) {
    return a.ids.length === b.ids.length && a.ids.every((id, index) => id === b.ids[index]);
  }
  return false;
}

function opAffectsId(kind: PendingFeedOpKind, id: string): boolean {
  return 'id' in kind ? kind.id === id : kind.ids.includes(id);
}

function isBulkOp(kind: PendingFeedOpKind): boolean {
  return kind.type === 'markAllRead' || kind.type === 'clearAll' || kind.type === 'markFinishedSeen';
}

function opsOverlap(a: PendingFeedOpKind, b: PendingFeedOpKind): boolean {
  if (isBulkOp(a) || isBulkOp(b)) return true;
  if ('id' in a) return opAffectsId(b, a.id);
  return a.ids.some((id) => opAffectsId(b, id));
}

function stripSupersededTargets(older: PendingFeedOp, newer: PendingFeedOpKind): void {
  if ('id' in older.kind) {
    if (opAffectsId(newer, older.kind.id)) older.superseded = true;
    return;
  }
  const remaining = older.kind.ids.filter((id) => !opAffectsId(newer, id));
  if (remaining.length === 0) {
    older.superseded = true;
  } else {
    older.kind = { ...older.kind, ids: remaining };
  }
}

function beginFeedOp(
  machineId: string,
  kind: PendingFeedOpKind,
  seenOnSuccess: readonly Pick<FeedRow, 'id' | 'kind'>[] = [],
): { opId: number; epoch: number } | null {
  const existing = pendingFeedOps.get(machineId);
  if (existing !== undefined) {
    for (let i = existing.length - 1; i >= 0; i -= 1) {
      const candidate = existing[i];
      if (!candidate.superseded && opsOverlap(candidate.kind, kind)) {
        if (sameOpKind(candidate.kind, kind)) return null;
        break;
      }
    }
  }
  nextFeedOpId += 1;
  const opId = nextFeedOpId;
  const epoch = bumpFeedEpoch(machineId);
  const entry: PendingFeedOp = { id: opId, epoch, kind, superseded: false, seenOnSuccess };
  if (existing === undefined) pendingFeedOps.set(machineId, [entry]);
  else existing.push(entry);
  republishFeedFromRaw(machineId);
  return { opId, epoch };
}

function finishFeedOp(machineId: string, opId: number, snapshot: FeedSnapshot | null): void {
  const ops = pendingFeedOps.get(machineId);
  let completed: PendingFeedOp | undefined;
  if (ops !== undefined) {
    const remaining: PendingFeedOp[] = [];
    for (const op of ops) {
      if (op.id === opId) completed = op;
      else remaining.push(op);
    }
    if (completed !== undefined && snapshot !== null) {
      for (const older of remaining) {
        if (older.id < completed.id && !older.superseded) {
          stripSupersededTargets(older, completed.kind);
        }
      }
    }
    if (remaining.length === 0) pendingFeedOps.delete(machineId);
    else pendingFeedOps.set(machineId, remaining);
  }
  if (snapshot !== null) {
    if (completed !== undefined && completed.seenOnSuccess.length > 0) {
      noteRowsSeen(machineId, completed.seenOnSuccess);
    }
    const opEpoch = completed?.epoch ?? 0;
    const last = lastAppliedFeedEpoch.get(machineId) ?? 0;
    if (opEpoch >= last) {
      lastAppliedFeedEpoch.set(machineId, opEpoch);
      applySnapshot(machineId, snapshot);
      return;
    }
  }
  republishFeedFromRaw(machineId);
}

function republishFeedFromRaw(machineId: string): void {
  const feed = useAttentionFeedStore.getState().feeds[machineId];
  const raw = rawFeedRows.get(machineId) ?? feed?.rows;
  if (raw === undefined || feed === undefined) return;
  setFeed(machineId, { ...feed, rows: overlayOptimisticRows(machineId, raw) });
}

function noteRowsSeen(machineId: string, rows: readonly Pick<FeedRow, 'id' | 'kind'>[]): void {
  if (rows.length === 0) return;
  let set = optimisticallySeen.get(machineId);
  if (set === undefined) {
    set = new Set();
    optimisticallySeen.set(machineId, set);
  }
  for (const row of rows) set.add(seenRowStamp(row));
}

function clearRowSeen(machineId: string, notificationId: string): void {
  const seen = optimisticallySeen.get(machineId);
  if (seen !== undefined) {
    const prefix = `${notificationId}\n`;
    for (const stamp of [...seen]) {
      if (stamp.startsWith(prefix)) seen.delete(stamp);
    }
    if (seen.size === 0) optimisticallySeen.delete(machineId);
  }
}

function overlayOptimisticRows(machineId: string, rows: readonly FeedRow[]): readonly FeedRow[] {
  const ops = pendingFeedOps.get(machineId);
  const inFlight = ops !== undefined && ops.length > 0;
  const seen = optimisticallySeen.get(machineId);
  if (seen !== undefined) {
    const liveStamps = new Set<string>();
    for (const row of rows) {
      if (inFlight || !row.read) liveStamps.add(seenRowStamp(row));
    }
    for (const stamp of [...seen]) {
      if (!liveStamps.has(stamp)) seen.delete(stamp);
    }
    if (seen.size === 0) optimisticallySeen.delete(machineId);
  }
  const activeSeen = optimisticallySeen.get(machineId);
  if ((activeSeen === undefined || activeSeen.size === 0) && !inFlight) {
    return rows;
  }
  let next: FeedRow[] = rows.map((row) =>
    activeSeen?.has(seenRowStamp(row)) === true && row.seen !== true ? { ...row, seen: true } : row,
  );
  if (ops !== undefined) {
    for (const op of ops) {
      if (op.superseded) continue;
      if (op.seenOnSuccess.length > 0) {
        const opSeen = new Set(op.seenOnSuccess.map(seenRowStamp));
        next = next.map((row) => (opSeen.has(seenRowStamp(row)) && row.seen !== true ? { ...row, seen: true } : row));
      }
      switch (op.kind.type) {
        case 'markRead':
        case 'markAllRead':
        case 'markFinishedSeen': {
          const ids = new Set(op.kind.ids);
          next = next.map((row) =>
            row.awaitingApproval !== true && ids.has(row.id)
              ? row.read && row.seen === true
                ? row
                : { ...row, read: true, seen: true }
              : row,
          );
          break;
        }
        case 'markUnread': {
          const id = op.kind.id;
          next = next.map((row) =>
            row.id === id ? { ...row, read: false, seen: false } : row,
          );
          break;
        }
        case 'dismiss': {
          const id = op.kind.id;
          next = next.filter((row) => row.awaitingApproval === true || row.id !== id);
          break;
        }
        case 'clearAll': {
          const ids = new Set(op.kind.ids);
          next = next.filter((row) => row.awaitingApproval === true || !ids.has(row.id));
          break;
        }
      }
    }
  }
  return next;
}

function setFeed(machineId: string, feed: MachineFeedState): void {
  useAttentionFeedStore.setState((state) => ({ feeds: { ...state.feeds, [machineId]: feed } }));
}

/** The computer's feed as just read or changed: the list shows it, the event record keeps its rows. */
function applySnapshot(machineId: string, snapshot: FeedSnapshot): void {
  rawFeedRows.set(machineId, snapshot.rows);
  const rows = overlayOptimisticRows(machineId, snapshot.rows);
  setFeed(machineId, { status: 'ready', rows });
  announcedEvents.retainFeed(machineId, rows);
}

/**
 * Why a request to a computer failed, as a fixed word for the app log. Never the computer's or the
 * system's own error text: the app log can be exported, and that text can carry paths or agent output.
 */
function failureCategory(error: unknown): string {
  if (error instanceof FeedUnavailableError) return error.reason;
  if (error instanceof FeedRequestError) return error.category;
  return 'unexpected';
}

const notifyDeps: NotifyDeps = {
  centre: expoNotificationCentre,
  announced: announcedEvents,
  settings: () => useSettingsStore.getState().settings.notifications,
  soundOn: () => useSettingsStore.getState().settings.doneNotificationSound,
  needsYouOnly: () => useSettingsStore.getState().settings.attentionAlertsFor === 'needsYou',
  onScreen: sessionOnScreen,
  sessionNames: () => useSettingsStore.getState().settings.liveActivitySessionNames,
  hideProjectNames: () => useSettingsStore.getState().settings.hideProjectNames,
  log: logAppEvent,
};

/** Where the record of announced events (`eventIdentity.ts`, rule 4) is kept across launches. */
const ANNOUNCED_EVENTS_STORAGE_KEY = 'notifications.announced.v1';

const announcedEventsStorage: AnnouncedEventsStorage = {
  read: () => AsyncStorage.getItem(ANNOUNCED_EVENTS_STORAGE_KEY),
  write: (record) => AsyncStorage.setItem(ANNOUNCED_EVENTS_STORAGE_KEY, record),
  failed: (problem) =>
    logAppEvent(
      problem === 'read'
        ? 'Notifications: the stored record of announced events was not read; it is written anew'
        : problem === 'write'
          ? 'Notifications: the record of announced events was not saved'
          : 'Notifications: the record of announced events holds more than its bound; it keeps them all',
    ),
};

/** The record keeps the computers on the phone (hidden ones too); a removed one's feed is read no more. */
function keepKnownComputers(): void {
  const { hydrated, machines } = useMachinesStore.getState();
  if (!hydrated) return;
  announcedEvents.keepComputers(new Set(machines.map((machine) => machine.id)));
  showPushComputers();
}

/** The stored record of announced events was read: what it knows of the computers' push tokens can be shown. */
let recordRead = false;

/** Settings shows the computers that accepted this phone's push registration, once the stored record is read. */
function showPushComputers(): void {
  if (!recordRead) return;
  const next = announcedEvents.pushAcceptedBy();
  const shown = useAttentionFeedStore.getState().pushComputers;
  if (shown === null || next.length !== shown.length || next.some((id, index) => shown[index] !== id)) {
    useAttentionFeedStore.setState({ pushComputers: next });
  }
}

/**
 * What a computer confirmed about this phone's push token (`pushToken.ts`): it holds it, or it holds none. Kept in
 * the record of announced events across launches, after what an earlier launch stored was read.
 */
export function pushAccepted(machineId: string, holds: boolean): void {
  announcedEvents.whenLoaded(() => {
    announcedEvents.setPushAccepted(machineId, holds);
    showPushComputers();
  });
}

/**
 * Records whether a registered push computer supports separate Approvals, Questions and Waiting choices
 * (`pushSeparateNeedsYou`): false lists it for the older-computer notice in Settings › Notifications.
 */
export function setPushSplitSupported(machineId: string, supported: boolean): void {
  useAttentionFeedStore.setState((state) => {
    const has = state.legacySplitComputers.includes(machineId);
    if (supported && !has) return state;
    if (!supported && has) return state;
    return {
      legacySplitComputers: supported
        ? state.legacySplitComputers.filter((id) => id !== machineId)
        : [...state.legacySplitComputers, machineId],
    };
  });
}

function sessionFactsFor(machineId: string, sessionId: string) {
  return sessionFacts(useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary, sessionId);
}

/** Waits for `promise` at most `ms`. */
function within(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    void promise.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Per computer: how many feed snapshots arrived, so a session-list read can tell which rows it is newer than. */
const feedSnapshots = new Map<string, number>();

/** The session-list read under way per computer: the snapshots it is newer than, and one queued after it. */
type SessionListRead = { promise: Promise<void>; newerThan: number; next: Promise<void> | null };
const sessionListReads = new Map<string, SessionListRead>();

/**
 * Reads a computer's session list anew, so that the answer is newer than the feed rows that asked for it.
 * The attention list joins its rows to that list (agent, project, "has a question") and
 * new events are mapped with it, whether or not notifications are on. A caller joins
 * the read under way when that read started after the caller's feed snapshot arrived; otherwise it waits for
 * one more read after it, shared by every such caller (a row that came during an older
 * read is not mapped with that read's answer). At most one read runs per computer, one more waits.
 */
function readSessionList(machineId: string): Promise<void> {
  const machine = machineById(machineId);
  if (machine === undefined) return Promise.resolve();
  const running = sessionListReads.get(machineId);
  if (running === undefined) return startSessionListRead(machine);
  if (running.newerThan >= (feedSnapshots.get(machineId) ?? 0)) return running.promise;
  running.next ??= running.promise.then(() => startSessionListRead(machine));
  return running.next;
}

function startSessionListRead(machine: MachineRecord): Promise<void> {
  const read: SessionListRead = {
    promise: Promise.resolve(),
    newerThan: feedSnapshots.get(machine.id) ?? 0,
    next: null,
  };
  read.promise = Promise.resolve()
    // `refreshMachineFresh` lets an inventory read already under way finish and then asks again.
    .then(() => useInventoryStore.getState().refreshMachineFresh(machine))
    .catch((error: unknown) => {
      logAppEvent(
        `${machineDisplayLabel(machine)}: session list for notifications not read (${failureCategory(error)})`,
      );
    })
    .finally(() => {
      if (sessionListReads.get(machine.id) === read && read.next === null) sessionListReads.delete(machine.id);
    });
  sessionListReads.set(machine.id, read);
  return read.promise;
}

/** Whether `rows` hold a session's row that `before` did not have as it is now (a new row, or a new kind). */
function hasRowsToJoin(before: readonly FeedRow[], rows: readonly FeedRow[]): boolean {
  const kinds = new Map(before.map((row) => [row.id, row.kind]));
  return rows.some((row) => !isSessionlessRow(row) && kinds.get(row.id) !== row.kind);
}

/** Counts the times the app left the front (inactive or background): a stretch in front ends at each. */
let frontStretch = 0;
/** True while the reads that the return from inactive starts begin: they read what came while inactive. */
let readingTheReturn = false;

/** The stretch in front a read starts in, or null while the app is out of front or the read is the return's. */
function frontNow(): number | null {
  return AppState.currentState === 'active' && !readingTheReturn ? frontStretch : null;
}

/** Per computer: the stretch in front its feed read under way began in (`frontNow`). */
const readFronts = new Map<string, number | null>();

/**
 * New events of one computer (feed rows, a push while the app is in front): its session list is read first,
 * because only sessions it lists notify and "has a question" depends on its question count. Feed rows the app was
 * out of front for (`front`, the stretch their read began in, is null or no longer the stretch in front: read while
 * out of front or as the return's, or the app left the front while they waited) post nothing of their own for a
 * computer that confirmed it accepted this phone's push registration: iOS shows the push itself, or asks the app
 * about it while inactive (`takeForegroundPush`); a push that does not come leaves the event to the attention list.
 * That is judged once the stored record is read.
 */
async function notifyHostEvents(
  machineId: string,
  events: readonly HostEvent[],
  route: 'feed' | 'push',
  front: number | null,
): Promise<void> {
  const settings = useSettingsStore.getState().settings.notifications;
  if (!NOTIFICATIONS_SUPPORTED || settings.askedAt === undefined || !settings.enabled) return;
  if (events.length === 0) return;
  // The events count as arrived now, not when the session list answers (`eventIdentity.ts`, rule 4).
  const arrival = announcedEvents.arrive();
  await within(readSessionList(machineId), SESSION_LIST_WAIT_MS);
  announcedEvents.whenLoaded(() => {
    const outOfFront = route === 'feed' && (front === null || front !== frontNow());
    if (outOfFront && announcedEvents.acceptsPush(machineId)) return;
    processHostEvents(events, sessionFactsFor, notifyDeps, arrival, noteOutcome);
  }, arrival);
}

/*
CDXC:Notifications 2026-12-01 DECISION: User picked, for a question whose details reach the phone after the 5 s a new
event waits for the session list: notify it late once its question facts arrive ("notify late, cleanly"; option
"notify again on later question facts"), not a longer wait. With Waiting Off and Questions not Off such a question
would otherwise never notify.
*/
/*
CDXC:Notifications 2026-12-04 WHY: a wait can turn out to be a question only once the session list shows the
question: the list answered later than the 5 s a new event waits for it, or the question came with a later read.
So a needs-input event that an Off choice kept quiet is held while the app runs and mapped again after each finished, successful read of its computer's session
list, with the facts that read brought and its feed row's approval card as the feed shows it then. Only new facts
notify late: a held event that was no question and now maps to one goes through the same gate as a new event and
notifies once when Questions lets it. A changed choice alone notifies nothing late, as on `main`: a held question stays
quiet when Questions is turned on, a held wait or approval when Waiting or Approvals is. A read that failed, that the
phone cut off itself or that a re-pair made void maps nothing.
Held are only needs-input events with a feed row id that an Off choice kept quiet; none that the rate limit, the
session open on screen or an earlier announcement held back. Nothing is stored and no clock decides: a held event
goes when it is announced or held back for another reason, when its row is no longer an unread needs-input row of
the computer's feed as read, when the session list does not list its session, when the computer is removed, or when
the app leaves the front for a computer whose pushes then announce its events. A hidden computer keeps its held
events, unmapped, until it is shown again.
*/
/** A needs-input event an Off choice kept quiet, and whether it mapped to a question when it was last mapped. */
type HeldEvent = { event: HostEvent; question: boolean };

/** Per computer, by `sessionId\nrowId`: the needs-input events an Off choice kept quiet. */
const heldByChoice = new Map<string, Map<string, HeldEvent>>();

function heldKey(event: Pick<HostEvent, 'sessionId' | 'eventId'>): string {
  return `${event.sessionId}\n${event.eventId}`;
}

/** Lets one held event of a computer go (`key`), or all of them. */
function dropHeld(machineId: string, key?: string): void {
  const held = heldByChoice.get(machineId);
  if (held === undefined) return;
  if (key !== undefined) held.delete(key);
  if (key !== undefined && held.size > 0) return;
  heldByChoice.delete(machineId);
}

/** Holds a needs-input event with a row id that an Off choice kept quiet; any other outcome lets it go. */
function noteOutcome(event: HostEvent, outcome: NotificationOutcome): void {
  if (event.kind !== 'needsInput' || event.eventId.length === 0) return;
  if (outcome !== 'choiceOff') {
    dropHeld(event.machineId, heldKey(event));
    return;
  }
  let held = heldByChoice.get(event.machineId);
  if (held === undefined) {
    held = new Map();
    heldByChoice.set(event.machineId, held);
  }
  // The Off choice was judged right now, on the event as mapped with the facts there are now (`processHostEvents`).
  const question = mapEvent(event, sessionFactsFor(event.machineId, event.sessionId))?.kind === 'question';
  held.set(heldKey(event), { event, question });
}

/** The held event's row while it is still an unread needs-input row of `rows`. */
function waitingRow(rows: readonly FeedRow[], event: HostEvent): FeedRow | undefined {
  return rows.find((row) => row.id === event.eventId && row.kind === 'needsInput' && !row.read);
}

/** The held event with its row's approval card as the feed shows it now: the card can close without a new row. */
function withCurrentApproval(event: HostEvent, row: FeedRow): HostEvent {
  if ((event.awaitingApproval === true) === (row.awaitingApproval === true)) return event;
  const current: HostEvent = { ...event };
  if (row.awaitingApproval === true) current.awaitingApproval = true;
  else delete current.awaitingApproval;
  return current;
}

/**
 * After a successful read of the computer's session list: its held events (`heldByChoice`) whose rows still wait are
 * mapped again, with their rows' approval cards as they are now. One that was no question and now maps to a question
 * goes the way of a new event again (`processHostEvents`), so it is announced once when Questions lets it; the others
 * stay held as they map now. One whose row no longer waits, or whose session the list no longer lists, goes.
 */
function announceHeld(machineId: string): void {
  const held = heldByChoice.get(machineId);
  if (held === undefined) return;
  // Out of front, a computer that accepted this phone's push registration announces its events by push.
  if (AppState.currentState !== 'active' && announcedEvents.acceptsPush(machineId)) {
    dropHeld(machineId);
    return;
  }
  // A hidden computer has no feed here (its feed is read no more): its held events wait, unmapped, until it is shown
  // and its feed read again; so does one whose feed was not read yet.
  const feed = useAttentionFeedStore.getState().feeds[machineId];
  if (feed === undefined || feed.status === 'loading') return;
  // With notifications off nothing is announced: a question that shows meanwhile is no news once they are on again.
  const settings = useSettingsStore.getState().settings.notifications;
  const notifying = NOTIFICATIONS_SUPPORTED && settings.askedAt !== undefined && settings.enabled;
  const questions: HostEvent[] = [];
  for (const [key, entry] of held) {
    const row = waitingRow(feed.rows, entry.event);
    if (row === undefined) {
      held.delete(key);
      continue;
    }
    const event = withCurrentApproval(entry.event, row);
    const mapped = mapEvent(event, sessionFactsFor(machineId, event.sessionId));
    if (mapped === null) {
      held.delete(key);
      continue;
    }
    const question = mapped.kind === 'question';
    if (question && !entry.question && notifying) questions.push(event);
    else held.set(key, { event, question });
  }
  if (held.size === 0) {
    dropHeld(machineId);
    return;
  }
  if (questions.length === 0) return;
  processHostEvents(questions, sessionFactsFor, notifyDeps, announcedEvents.arrive(), noteOutcome);
}

/** A push of a thread's turn under a coordinator (`threadReport`, CDXC:Notifications 2026-11-27 in pushToken.ts). */
const THREAD_REPORT_KIND = 'threadReport';

/** The kinds a push can notify with (a push without alert, when an agent starts, never does). */
const NOTIFYING_KINDS: ReadonlySet<string> = new Set(HOST_EVENT_KINDS);

/**
 * A push as a host event of the phone's computer it names, or null when it names none. It happened when its row
 * was written, as far as the feed already shows that row, else now (the push comes right after the row).
 */
function pushHostEvent(push: PushEvent): HostEvent | null {
  const machineId = pushMachineId(push.machineId, enabledMachines(useMachinesStore.getState()));
  if (machineId === null) return null;
  const row =
    push.notificationId.length > 0
      ? useAttentionFeedStore.getState().feeds[machineId]?.rows.find((entry) => entry.id === push.notificationId)
      : undefined;
  const openSessionId = push.openSessionId ?? row?.openSessionId;
  const screenTarget = row?.screenTarget ?? push.screenTarget;
  const inboxItem = row?.inboxItem ?? push.inboxItem;
  return {
    machineId,
    sessionId: push.sessionId,
    kind: push.kind,
    eventId: push.notificationId,
    occurredAt: row?.createdAt ?? new Date().toISOString(),
    ...(row?.awaitingApproval === true ? { awaitingApproval: true } : {}),
    ...(inboxItem !== undefined ? { coordinatorAsk: true, inboxItem } : {}),
    ...(openSessionId !== undefined && openSessionId.length > 0 ? { openSessionId } : {}),
    ...(screenTarget !== undefined ? { screenTarget } : {}),
  };
}

/**
 * A push iOS asks the app about (the app is in front, or inactive), with `sound` when it carries one: true when the
 * app takes it (iOS then shows nothing of it), false when iOS is to show it as it came (data the app cannot read, a
 * computer it cannot name: nothing is lost).
 */
function takeForegroundPush(data: unknown, sound: boolean): boolean {
  const push = pushEventFromData(data);
  if (push === null) return false;
  if (push.kind === THREAD_REPORT_KIND || push.worker === true) {
    // A worker's news (a thread's turn, question or error under a coordinator): the computer sends it only for a
    // Workers choice that is not Off (a worker's question also for Questions while Include worker questions is on,
    // the more alerting of the two), and with or without its sound as chosen, so iOS shows it as it came, unless that
    // choice is Off by now or its session is open here. A worker's question, finished turn or error gets one notice:
    // when its feed row announced it already the app takes the push, else iOS shows it and it is the event's
    // notification in the record, so its feed row announces nothing again.
    const settings = useSettingsStore.getState().settings.notifications;
    const machineId = pushMachineId(push.machineId, enabledMachines(useMachinesStore.getState()));
    const choice =
      push.worker === true && push.kind === 'needsInput'
        ? alertChoiceFor('question', settings, { worker: true })
        : alertChoiceFor('threadReport', settings);
    if (choice === 'off' || !settings.enabled) return true;
    if (machineId !== null && sessionOnScreen(machineId, push.sessionId)) return true;
    const kind = HOST_EVENT_KINDS.find((known) => known === push.kind);
    const event = kind === undefined ? null : pushHostEvent(push);
    if (kind === undefined || event === null) return false;
    if (announcedEvents.hadNotification(pushIdentity(event, kind))) return true;
    recordPushShownByIos(push, sound, false, true);
    return false;
  }
  if (!NOTIFYING_KINDS.has(push.kind)) return true;
  // A per-pool account push (`account:pool:<provider>`) belongs to no session, so let iOS display
  // the server's push banner as sent (when failed alerts are enabled) instead of dropping it in `mapEvent`.
  // So does a computer short of disk or memory (`computer:load`): the computer's push is its one notification.
  if (push.sessionId.startsWith(ACCOUNT_SESSION_PREFIX) || push.sessionId.startsWith(COMPUTER_SESSION_PREFIX)) {
    const settings = useSettingsStore.getState().settings.notifications;
    return !settings.enabled || alertChoiceFor('failed', settings) === 'off';
  }
  const event = pushHostEvent(push);
  if (event === null) return false;
  void notifyHostEvents(event.machineId, [event], 'push', null).catch((error: unknown) => {
    logAppEvent(`Notifications: a push not handled (${failureCategory(error)})`);
  });
  return true;
}

/**
 * A push with an alert that iOS showed while the app was in the background, with its sound when `sound`: the
 * record of announced events takes it as its event's notification whatever the switches and the rate limit say
 * now (`shownBySystem`), so a copy of the event that comes later, from the feed or the Sessions list, announces
 * nothing more, and a push without a sound leaves the event's attention sound to the Sessions list. It counts as
 * shown from now (its arrival), once: `again` is the same presentation recorded once more. A worker's push iOS shows
 * while the app is in front (`inFront`, `takeForegroundPush`) is not counted itself: its event's later copies (the
 * Sessions list's sound, the feed row) count as they count when no push was shown.
 */
export function recordPushShownByIos(push: PushEvent, sound: boolean, again: boolean, inFront = false): void {
  const kind = HOST_EVENT_KINDS.find((known) => known === push.kind);
  if (kind === undefined) return;
  const event = pushHostEvent(push);
  if (event === null) return;
  const arrival = announcedEvents.arrive();
  announcedEvents.whenLoaded(() => {
    announcedEvents.shownBySystem(pushIdentity(event, kind), sound, { at: arrival.at, again, inFront });
  }, arrival);
}

/** The record's identity of a push's event, in the attention the session list shows it came in (rules 1 to 3). */
function pushIdentity(event: HostEvent, kind: HostEventKind): EventIdentity {
  return {
    machineId: event.machineId,
    sessionId: event.sessionId,
    kind,
    rowId: event.eventId,
    episode: provenAttention(event.occurredAt, sessionFactsFor(event.machineId, event.sessionId)),
  };
}

/** Open live feed channels per computer, as their close functions. */
const streams = new Map<string, () => void>();

const source = new FeedEventSource({
  machines: () => feedMachines().map((machine) => ({ id: machine.id, label: machineDisplayLabel(machine) })),
  read: async (machineId) => {
    readFronts.set(machineId, frontNow());
    const machine = machineById(machineId);
    if (machine === undefined) throw new FeedUnavailableError('unreachable');
    const snapshot = await readFeed(await feedRpc(machine));
    feedSnapshots.set(machineId, (feedSnapshots.get(machineId) ?? 0) + 1);
    return snapshot;
  },
  onRead: (machineId, outcome) => {
    if (outcome.kind === 'ready') {
      const before = useAttentionFeedStore.getState().feeds[machineId]?.rows ?? [];
      applySnapshot(machineId, outcome.snapshot);
      // The list's join is read for new rows also on a baseline read and with notifications off.
      if (hasRowsToJoin(before, outcome.snapshot.rows)) void readSessionList(machineId);
      ensureStream(machineId);
      return;
    }
    const previous = useAttentionFeedStore.getState().feeds[machineId];
    // Rows already read stay visible under the notice that the computer cannot be reached now.
    setFeed(machineId, { ...previous, status: outcome.reason, rows: previous?.rows ?? [] });
  },
  onNewRows: (machineId, rows) => {
    const events = rows
      .map((row) => hostEventFromFeedRow(machineId, row))
      .filter((event): event is HostEvent => event !== null);
    void notifyHostEvents(machineId, events, 'feed', readFronts.get(machineId) ?? null).catch((error: unknown) => {
      logAppEvent(`Notifications: new notification rows not handled (${failureCategory(error)})`);
    });
  },
  log: logAppEvent,
  now: Date.now,
  setInterval: (run, ms) => setInterval(run, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
});

/**
 * Opens the live channel of a computer that offers it, while the app is in front. While the forward is looked up the
 * computer's entry is a reservation of this call: hiding or removing the computer, or the app leaving the front,
 * closes it like an open channel (it leaves the map), and the lookup's answer opens the channel only while that same
 * reservation still stands, so neither a hidden computer nor a later call's reservation gets a channel from it.
 */
function ensureStream(machineId: string): void {
  if (streams.has(machineId) || AppState.currentState !== 'active') return;
  const machine = machineById(machineId);
  if (machine === undefined) return;
  const link = chatMachineLink(machine);
  if (link.capabilities()?.includes(NOTIFICATION_STREAM_CAPABILITY) !== true) return;
  // Reserved while the forward is looked up, so a second read does not open a second socket.
  const reservation = (): void => {
    if (streams.get(machineId) === reservation) streams.delete(machineId);
  };
  streams.set(machineId, reservation);
  void link
    .gxserverLink()
    .then((gxserver) => {
      if (streams.get(machineId) !== reservation) return;
      if (gxserver === null) {
        reservation();
        return;
      }
      const close = openFeedStream(
        gxserver,
        () => void source.refresh(machineId),
        () => {
          if (streams.get(machineId) === close) streams.delete(machineId);
          source.setStreamed(machineId, false);
          noteNotificationStreamOpen(machineId, false);
        },
        () => redialAfterServerStop(machineId),
        () => {
          logAppEvent(`gxserver: ${machineId} says it started`);
          catchUpApprovals(machineId);
          notifyRemoteScreenStateEvent(machineId);
        },
        (frame) => noteApprovalFrame(machineId, frame),
        (frame) => noteSwitchRequestFrame(machineId, frame),
        () => metersChanged(machineId),
        () => inboxChanged(machineId),
        (frame) => notifyRemoteScreenStateEvent(machineId, frame),
        () => noteNotificationStreamOpen(machineId, true),
      );
      streams.set(machineId, close);
      source.setStreamed(machineId, true);
      catchUpApprovals(machineId);
      inboxChanged(machineId);
    })
    .catch(reservation);
}

registerNotificationStreamEnsurer(ensureStream);

/**
 * The requests waiting on `machineId` as its live channel opens, as cards (CDXC:Security 2026-12-03 in
 * `security/approvalAlerts.ts`): only frames sent while the channel is open reach the phone, so one made while it was
 * away would otherwise show only on that computer's Approvals page. Kept only while that channel still stands.
 */
function catchUpApprovals(machineId: string): void {
  const machine = machineById(machineId);
  if (machine === undefined) return;
  const askedAtMs = Date.now();
  listApprovals(machine)
    .then((pending) => {
      if (streams.has(machineId)) catchUpApprovalAlerts(machineId, pending, askedAtMs);
    })
    .catch((error: unknown) => {
      logAppEvent(`Approvals: ${machineId}'s waiting requests not read (${failureCategory(error)})`);
    });
}

function closeStreams(): void {
  for (const close of [...streams.values()]) close();
  streams.clear();
}

/**
 * Reads every computer's feed now (the attention list came into view or was pulled, the app came back). A
 * waiting row's "has a question" follows its session's question fields (an open question card, a counted
 * pending question), which can change while the row stays as it is: so this also reads the session list of a
 * computer whose feed has a needsInput row, one read per computer and refresh, not on every poll. A computer whose
 * Done or Failed sessions its session list does not hold has its closed-session list read once (`readClosedSessions`),
 * after the session list this refresh reads (`refreshSessionList`), so a session that list no longer holds is checked.
 * The refresh is done once the feeds are read: it does not wait for that session list, which can take long, and the
 * closed-session check follows the list when it comes.
 */
export function refreshAttentionFeeds(): Promise<void> {
  return Promise.all(
    feedMachines().map(async (machine) => {
      await source.refresh(machine.id);
      const sessions = refreshSessionList(machine.id);
      // Neither read rejects: each leaves its failure in the app log.
      if (sessions === null) await readClosedSessions(machine);
      else void sessions.then(() => readClosedSessions(machine));
    }),
  ).then(() => undefined);
}

/**
 * The session-list read a refresh makes before its closed-session check, or null when it makes none: for a computer
 * whose feed answered, the read its new rows started (`hasRowsToJoin`), the one a needsInput row asks for, or the first
 * one while the list was not read yet. A computer whose feed did not answer only gets the needsInput row's read; its
 * closed list is not read, so nothing waits for that read.
 */
function refreshSessionList(machineId: string): Promise<void> | null {
  const feed = useAttentionFeedStore.getState().feeds[machineId];
  const asks = (feed?.rows ?? []).some((row) => row.kind === 'needsInput' && !isAccountRow(row));
  if (feed?.status !== 'ready') {
    if (asks) void readSessionList(machineId);
    return null;
  }
  const inventory = useInventoryStore.getState().inventoriesByMachineId[machineId];
  const unread = inventory === undefined || !inventory.hasLoaded || inventory.fromCache || inventory.summary === null;
  return asks || unread || sessionListReads.has(machineId) ? readSessionList(machineId) : null;
}

function setClosed(machineId: string, sessions: readonly ClosedSession[] | null): void {
  useAttentionFeedStore.setState((state) => {
    const closed = { ...state.closed };
    if (sessions === null) delete closed[machineId];
    else closed[machineId] = sessions;
    return { closed };
  });
}

/**
 * The computer's closed-session list (the Sessions search's, `fetchClosedSessions`), read only while the list shows
 * sessions its session list does not hold (`endedCandidates`): only that list proves a session ended, since the session
 * list also leaves out live sessions of inactive projects. The last list read stays through a failed read, as the
 * feed keeps its rows, so an Ended row never turns back into one whose tap attaches a dead session; it also stays
 * while the computer cannot be reached or its session list is not read, which cannot tell whether candidates are left.
 * It goes once the computer has no candidates any more, or when the computer leaves the enabled ones. A failed read
 * leaves a log line with a fixed word; the refresh goes on.
 */
async function readClosedSessions(machine: MachineRecord): Promise<void> {
  try {
    const feed = machineFeed(
      { id: machine.id, label: machineDisplayLabel(machine) },
      useAttentionFeedStore.getState().feeds[machine.id],
      useInventoryStore.getState().inventoriesByMachineId[machine.id],
      [],
    );
    if (!listsCurrently(feed)) return;
    setClosed(machine.id, endedCandidates(feed).length === 0 ? null : await fetchClosedSessions(machine, '', Date.now()));
  } catch (error) {
    logAppEvent(`${machineDisplayLabel(machine)}: closed sessions for notifications not read (${failureCategory(error)})`);
  }
}

/** Sends one change to a computer's feed; false (and a log line) when it did not take it. */
export async function updateAttentionFeed(machineId: string, update: FeedUpdate): Promise<boolean> {
  const machine = machineById(machineId);
  if (machine === undefined) return false;
  try {
    applySnapshot(machineId, await updateFeed(await feedRpc(machine), update));
    return true;
  } catch (error) {
    logAppEvent(`${machineDisplayLabel(machine)}: notification ${update.action} failed (${failureCategory(error)})`);
    return false;
  }
}

/**
 * A security row's Remove: takes the phone it names off the row's computer (`/api/removePairedDevice`), which ends
 * its Easy Connect and its token there, then reads that computer's feed again. The button goes at once; when the
 * computer did not take it, the read brings it back. False then.
 */
export async function removeFeedRowDevice(machineId: string, notificationId: string, deviceId: string): Promise<boolean> {
  const machine = machineById(machineId);
  if (machine === undefined) return false;
  editFeed(machineId, (rows) =>
    rows.map((row) => {
      if (row.id !== notificationId) return row;
      const { removeDevice: _removed, ...rest } = row;
      return rest;
    }),
  );
  try {
    const rpc = await feedRpc(machine);
    const answer = await rpc('removePairedDevice', { deviceId });
    if (answer.error !== null && answer.error !== undefined) throw new Error(answer.error.message);
    logAppEvent(`${machineDisplayLabel(machine)}: removed a phone from its notification`);
    applySnapshot(machineId, await readFeed(rpc));
    return true;
  } catch (error) {
    logAppEvent(`${machineDisplayLabel(machine)}: removing a phone from its notification failed (${failureCategory(error)})`);
    void source.refresh(machineId);
    return false;
  }
}

/**
 * One row's change from the Notifications list, as the desktop's panel sends it (`titlebar_notifications_panel.rs`):
 * the phone's copy of the feed changes at once, so the tap feels instant, then the computer's answer replaces it. When
 * the computer did not take it, its feed is read again so the row comes back as it is there; false then.
 */
export async function changeFeedRow(machineId: string, update: FeedUpdate): Promise<boolean> {
  const opKind: PendingFeedOpKind =
    update.action === 'dismiss'
      ? { type: 'dismiss', id: update.notificationId }
      : update.action === 'markUnread'
        ? { type: 'markUnread', id: update.notificationId }
        : { type: 'markRead', ids: [update.notificationId] };
  const existing =
    update.action === 'markRead'
      ? useAttentionFeedStore.getState().feeds[machineId]?.rows.find((row) => row.id === update.notificationId)
      : undefined;
  const started = beginFeedOp(machineId, opKind, existing !== undefined ? [existing] : []);
  if (started === null) return true;
  if (update.action === 'markUnread') {
    clearRowSeen(machineId, update.notificationId);
  }
  const machine = machineById(machineId);
  if (machine === undefined) {
    finishFeedOp(machineId, started.opId, null);
    return false;
  }
  try {
    const snapshot = await updateFeed(await feedRpc(machine), update);
    finishFeedOp(machineId, started.opId, snapshot);
    return true;
  } catch (error) {
    finishFeedOp(machineId, started.opId, null);
    logAppEvent(`${machineDisplayLabel(machine)}: notification ${update.action} failed (${failureCategory(error)})`);
    return false;
  }
}

/**
 * Marks unseen rows seen on every listed computer when the Notifications list opens (or a new row arrives while open):
 * the bell badge clears right away while each unread row keeps its highlight until marked read or the list closes.
 */
export async function markEveryFeedSeen(machineIds: readonly string[]): Promise<boolean> {
  const results = await Promise.all(
    machineIds.map(async (machineId) => {
      const startedEpoch = bumpFeedEpoch(machineId);
      const currentRows = useAttentionFeedStore.getState().feeds[machineId]?.rows ?? [];
      noteRowsSeen(
        machineId,
        currentRows.filter((row) => !row.read),
      );
      editFeed(machineId, (rows) => rows.map((row) => (row.seen === true ? row : { ...row, seen: true })));
      const machine = machineById(machineId);
      if (machine === undefined) return false;
      try {
        const snapshot = await updateWholeFeed(await feedRpc(machine), 'markAllSeen');
        // Ignore a late `markAllSeen` answer if a newer local mutation (such as closing the list) already started.
        if (feedEpoch(machineId) === startedEpoch) {
          noteAppliedFeedEpoch(machineId, startedEpoch);
          applySnapshot(machineId, snapshot);
        }
        return true;
      } catch (error) {
        logAppEvent(`${machineDisplayLabel(machine)}: notification markAllSeen failed (${failureCategory(error)})`);
        return false;
      }
    }),
  );
  return results.every(Boolean);
}

/**
 * Marks the shown unread rows read on their owning computers when the Notifications list closes, without acknowledging
 * their sessions. Falls back to per-row `markRead` for an older computer that predates `markShownRead`.
 */
export async function markShownFeedRowsRead(
  byMachine: ReadonlyMap<string, readonly string[]>,
  seenOnlyByMachine?: ReadonlyMap<string, readonly Pick<FeedRow, 'id' | 'kind'>[]>,
): Promise<boolean> {
  if (seenOnlyByMachine !== undefined) {
    for (const [machineId, rows] of seenOnlyByMachine) {
      noteRowsSeen(machineId, rows);
      const seenIds = new Set(rows.map((row) => row.id));
      editFeed(machineId, (current) =>
        current.map((row) => (seenIds.has(row.id) && row.seen !== true ? { ...row, seen: true } : row)),
      );
    }
  }
  const entries = [...byMachine.entries()].filter(([, ids]) => ids.length > 0);
  if (entries.length === 0) return true;
  const results = await Promise.all(
    entries.map(async ([machineId, ids]) => {
      const idSet = new Set(ids);
      const currentRows = useAttentionFeedStore.getState().feeds[machineId]?.rows ?? [];
      const started = beginFeedOp(
        machineId,
        { type: 'markRead', ids },
        currentRows.filter((row) => idSet.has(row.id)),
      );
      if (started === null) return true;
      const machine = machineById(machineId);
      if (machine === undefined) {
        finishFeedOp(machineId, started.opId, null);
        return false;
      }
      try {
        const snapshot = await markShownRowsRead(await feedRpc(machine), ids);
        finishFeedOp(machineId, started.opId, snapshot);
        return true;
      } catch {
        try {
          const snapshot = await markRowsRead(await feedRpc(machine), ids);
          finishFeedOp(machineId, started.opId, snapshot);
          return true;
        } catch (error) {
          finishFeedOp(machineId, started.opId, null);
          logAppEvent(`${machineDisplayLabel(machine)}: notification markRead failed (${failureCategory(error)})`);
          return false;
        }
      }
    }),
  );
  return results.every(Boolean);
}

/**
 * Mark all read, Mark finished seen or Clear all on every computer the list shows (the desktop panel's header actions, on its All tab):
 * each one's copy changes at once and its answer replaces it. An open approval stays unread and stays in the list, as
 * the computer keeps it. False when a computer did not take it (its feed is read again).
 */
export async function changeEveryFeed(machineIds: readonly string[], action: 'markAllRead' | 'markFinishedSeen' | 'clearAll'): Promise<boolean> {
  const results = await Promise.all(
    machineIds.map(async (machineId) => {
      const currentRows = useAttentionFeedStore.getState().feeds[machineId]?.rows ?? [];
      const approvalRows = currentRows.filter((row) => row.awaitingApproval === true);
      // A computer on an older gxserver refuses markFinishedSeen: its unread "finished" rows are then marked read one
      // by one (taken before the optimistic edit below reads them here).
      const finishedIds =
        action === 'markFinishedSeen'
          ? currentRows
              .filter((row) => row.kind === 'finished' && !row.read && row.awaitingApproval !== true)
              .map((row) => row.id)
          : [];
      const targetIds =
        action === 'markFinishedSeen'
          ? finishedIds
          : currentRows.filter((row) => row.awaitingApproval !== true).map((row) => row.id);
      const opKind: PendingFeedOpKind =
        action === 'clearAll'
          ? { type: 'clearAll', ids: targetIds }
          : action === 'markFinishedSeen'
            ? { type: 'markFinishedSeen', ids: targetIds }
            : { type: 'markAllRead', ids: targetIds };
      const started = beginFeedOp(machineId, opKind, action === 'markFinishedSeen' ? [] : approvalRows);
      if (started === null) return true;
      const machine = machineById(machineId);
      if (machine === undefined) {
        finishFeedOp(machineId, started.opId, null);
        return false;
      }
      try {
        const snapshot = await updateWholeFeed(await feedRpc(machine), action);
        finishFeedOp(machineId, started.opId, snapshot);
        return true;
      } catch (error) {
        if (action === 'markFinishedSeen') {
          try {
            const snapshot = await markRowsRead(await feedRpc(machine), finishedIds);
            finishFeedOp(machineId, started.opId, snapshot);
            return true;
          } catch (fallbackError) {
            finishFeedOp(machineId, started.opId, null);
            logAppEvent(`${machineDisplayLabel(machine)}: notification ${action} failed (${failureCategory(fallbackError)})`);
            return false;
          }
        }
        finishFeedOp(machineId, started.opId, null);
        logAppEvent(`${machineDisplayLabel(machine)}: notification ${action} failed (${failureCategory(error)})`);
        return false;
      }
    }),
  );
  return results.every(Boolean);
}

/** Changes the phone's copy of one computer's rows, ahead of the computer's answer. */
function editFeed(machineId: string, edit: (rows: readonly FeedRow[]) => readonly FeedRow[]): void {
  const feed = useAttentionFeedStore.getState().feeds[machineId];
  if (feed === undefined) return;
  setFeed(machineId, { ...feed, rows: edit(feed.rows) });
}

/** Marks rows of a computer's feed read, one `markRead` each; false (and a log line) when it did not take them all. */
export async function markAttentionRowsRead(machineId: string, notificationIds: readonly string[]): Promise<boolean> {
  if (notificationIds.length === 0) return true;
  const machine = machineById(machineId);
  if (machine === undefined) return false;
  try {
    const snapshot = await markRowsRead(await feedRpc(machine), notificationIds);
    if (snapshot !== null) applySnapshot(machineId, snapshot);
    return true;
  } catch (error) {
    logAppEvent(`${machineDisplayLabel(machine)}: notification markRead failed (${failureCategory(error)})`);
    return false;
  }
}

/** How long a tapped notification row waits for its computer's feed before it marks nothing. */
const OPENED_FEED_WAIT_MS = 30_000;

/**
 * A session opened from outside the bell's list as a tap in it opens one (an Android persistent notification row):
 * its rows that `readOnOpen` names are marked read on the computer, once the saved computers are loaded and its feed
 * is read (a cold start from the notification reads it first). A feed that cannot be read marks nothing.
 */
export function markSessionOpened(machineId: string, sessionId: string): void {
  let settled = false;
  const tryMark = (): boolean => {
    if (settled) return true;
    const feed = useAttentionFeedStore.getState().feeds[machineId];
    if (feed === undefined || feed.status === 'loading') return false;
    settled = true;
    if (feed.status === 'ready') void markAttentionRowsRead(machineId, unreadRowIds(feed.rows, sessionId));
    return true;
  };
  whenComputersLoaded(() => {
    if (tryMark()) return;
    const unsubscribe = useAttentionFeedStore.subscribe(() => {
      if (tryMark()) unsubscribe();
    });
    setTimeout(() => {
      settled = true;
      unsubscribe();
    }, OPENED_FEED_WAIT_MS);
  });
}

/**
 * Clear Done: the `finished` rows that hold the Done sessions, marked read on each computer whose list is shown, and
 * nothing else; false when a computer did not take it, also when Done holds rows of a computer whose feed cannot be
 * read now (they are sent nowhere, and the rows of the computers that answer are still marked read).
 */
export async function clearDone(done: readonly AttentionRow[]): Promise<boolean> {
  const feeds = useAttentionFeedStore.getState().feeds;
  const byMachine = new Map<string, string[]>();
  let unsent = false;
  for (const row of done) {
    if (feeds[row.machineId]?.status !== 'ready') {
      unsent = true;
      continue;
    }
    byMachine.set(row.machineId, [...(byMachine.get(row.machineId) ?? []), ...row.stateIds]);
  }
  const results = await Promise.all(
    [...byMachine].map(([machineId, ids]) => markAttentionRowsRead(machineId, ids)),
  );
  return !unsent && results.every(Boolean);
}

function setRestore(key: string, state: 'running' | 'failed' | null): void {
  useAttentionFeedStore.setState((current) => {
    const restores = { ...current.restores };
    if (state === null) delete restores[key];
    else restores[key] = state;
    return { restores };
  });
}

/** Restores under way, by `sessionKey`: a second Restore of the same session joins the first. */
const restoring = new Map<string, Promise<boolean>>();

/**
 * Restore of an ended session's row: the computer's closed-session restore (`restoreClosedSession`, with the closed
 * session its list gave), then the ended session's row leaves this phone's list as Remove takes it off
 * (`removeEndedRow`), its rows that opening marks read are marked read (`readOnOpen`: its failure rows stay unread on
 * the computer) and the new session opens. The phone cannot stop a restore the computer started, so it runs on
 * whatever the sheet does, and its result applies; true when it succeeded. A failure stays in `restores` for the sheet
 * and goes to the app log.
 */
export function restoreEndedSession(machineId: string, ended: ClosedSession): Promise<boolean> {
  const key = sessionKey(machineId, ended.sessionId);
  const running = restoring.get(key);
  if (running !== undefined) return running;
  const machine = machineById(machineId);
  if (machine === undefined) return Promise.resolve(false);
  setRestore(key, 'running');
  const restore = restoreClosedSession(machine, ended)
    .then(async (restored) => {
      setRestore(key, null);
      removeEndedRow(machineId, ended.sessionId);
      const rows = useAttentionFeedStore.getState().feeds[machineId]?.rows ?? [];
      if (!(await markAttentionRowsRead(machineId, unreadRowIds(rows, ended.sessionId)))) {
        logAppEvent(`${machineDisplayLabel(machine)}: a restored session's notifications not marked read`);
      }
      openDeepLink(sessionDeepLink({ machineId, sessionId: restored.sessionId }));
      return true;
    })
    .catch((error: unknown) => {
      setRestore(key, 'failed');
      logAppEvent(`${machineDisplayLabel(machine)}: an ended session not restored (${failureCategory(error)})`);
      return false;
    })
    .finally(() => restoring.delete(key));
  restoring.set(key, restore);
  return restore;
}

/**
 * Remove: an ended session's row leaves this phone's list, kept across launches in Settings
 * (`attentionRemovedSessions`); nothing is sent to the computer. The mark holds whatever the closed list later says,
 * since the session was proven ended when it was made. A mark whose session the computer's feed no longer holds
 * unread is dropped, so the record stays as small as the feeds.
 */
export function removeEndedRow(machineId: string, sessionId: string): void {
  const { feeds } = useAttentionFeedStore.getState();
  const settings = useSettingsStore.getState();
  const kept = settings.settings.attentionRemovedSessions.filter((key) => {
    const [machine = '', session = ''] = key.split('\n');
    const feed = feeds[machine];
    return (
      feed === undefined ||
      feed.status !== 'ready' ||
      feed.rows.some((row) => !row.read && row.sessionId === session)
    );
  });
  settings.setSetting('attentionRemovedSessions', [...kept, sessionKey(machineId, sessionId)]);
}

export async function refreshNotificationPermission(): Promise<void> {
  if (!NOTIFICATIONS_SUPPORTED) return;
  try {
    const permission = await expoPermission.current();
    useAttentionFeedStore.setState({ permission });
    if (permission === 'granted') void ensureProvidesAppNotificationSettings();
  } catch {
    // The page keeps the last known state.
  }
}

/** The one-time ask, also when the master switch is turned on before it ever ran. */
export async function askForNotificationsOnce(): Promise<void> {
  if (!NOTIFICATIONS_SUPPORTED) return;
  const settings = useSettingsStore.getState();
  try {
    await runFirstAsk(
      expoPermission,
      {
        get: () => useSettingsStore.getState().settings.notifications,
        set: (next) => settings.setSetting('notifications', next),
      },
      () => new Date(),
    );
  } catch (error) {
    logAppEvent(`Notifications: the permission ask failed (${failureCategory(error)})`);
  }
  await refreshNotificationPermission();
}

/** Taps on notifications so far: a later tap supersedes an earlier tap's opening. */
let taps = 0;

/**
 * A waiting event's push carries no link: the session opens at its question card when the session's fresh list
 * shows a pending question (`hasQuestion`, the rule of a "has a question" notification) and no open approval card
 * (an approval comes first, as `mapEvent` files it), else as a tap in the
 * Sessions list opens it. The list is read anew at the tap and waited for at most `SESSION_LIST_WAIT_MS`, so the
 * session never waits longer to open. When the read ends within that, the session opens once, as the list then
 * says. When it does not, the session opens then, as the list last read says, and the tap keeps its question
 * intent: once the fresh list comes and shows a pending question, the question link opens the session's question
 * card in place of what opened. A fresh list without a question or a read that failed (the computer cannot be
 * reached) ends that wait without a further step. Every opening, the question card's too, happens only while the
 * tap's opening is `current` (no later tap, and the person did not leave for another screen or session); otherwise
 * nothing opens, and the question stays in the attention list and the session. No question text is read or carried.
 * `opening` is the tap's entry-path opening (`tapOpens`), which an attach ended at its time limit also needs.
 */
async function openWaitingPush(
  machineId: string,
  sessionId: string,
  current: () => boolean,
  opening: () => boolean,
): Promise<void> {
  const open = (question: boolean): void => {
    if (!current()) return;
    openDeepLink(
      sessionDeepLink({ machineId, sessionId, ...(question ? { view: 'question' as const } : {}) }),
      current,
      opening,
    );
  };
  const asksQuestion = (facts: SessionFacts | undefined): boolean =>
    facts?.awaitingApproval !== true && hasQuestion(facts?.pendingQuestionCount ?? 0, facts?.awaitingAnswer ?? false);
  // Superseded while it waited for the saved computers: no session list is read for it.
  if (!current()) return;
  const machine = machineById(machineId);
  if (machine === undefined) {
    open(asksQuestion(sessionFactsFor(machineId, sessionId)));
    return;
  }
  let ended = false;
  // True when the read brought the computer's list; false when it failed.
  const fresh = useInventoryStore
    .getState()
    .refreshMachineFresh(machine)
    .then(
      () => useInventoryStore.getState().inventoriesByMachineId[machineId]?.lastErrorCode === null,
      (error: unknown) => {
        logAppEvent(
          `${machineDisplayLabel(machine)}: session list for a tapped push not read (${failureCategory(error)})`,
        );
        return false;
      },
    )
    .finally(() => {
      ended = true;
    });
  await within(fresh, SESSION_LIST_WAIT_MS);
  const question = asksQuestion(sessionFactsFor(machineId, sessionId));
  open(question);
  if (ended || question) return;
  if (!(await fresh)) return;
  if (!asksQuestion(sessionFactsFor(machineId, sessionId))) return;
  open(true);
}

/**
 * A tap on a notification: the app's own carries its link; a push opens its session (a waiting event's push:
 * `openWaitingPush`, once the saved computers are loaded). Both mark their row read once the computer is there. The
 * opening is current while no later tap came and the person did not leave for another screen or session since the
 * tap (`personNavigations`; the app's own opening of this session is not theirs, `tapOpens`); the link handler
 * checks that at each of its steps, up to the navigation. The tap also begins its entry-path opening (`tapOpens`),
 * which an attach that ended at the terminal open's time limit needs as well before it opens the terminal.
 */
function openTapped(data: Partial<NotificationData>): void {
  const { machineId, sessionId, notificationId } = data;
  if (machineId === undefined || sessionId === undefined) return;
  taps += 1;
  const tap = taps;
  const isAccount = sessionId.startsWith(ACCOUNT_SESSION_PREFIX);
  const accountsLink = typeof data.url === 'string' ? parseAccountsLink(data.url) : null;
  // A waiting pairing or server link (CDXC:Security 2026-12-05 in app/deepLinkHandler.ts): the computer that pushed
  // it, never one the link names.
  const approvalsLink = typeof data.url === 'string' && parseApprovalsLink(data.url) !== null;
  // A computer short of disk or memory (`ghostex://computer-load`): the fix chat on the computer that pushed it.
  const computerLoad =
    sessionId.startsWith(COMPUTER_SESSION_PREFIX) || (typeof data.url === 'string' && parseComputerLoadLink(data.url) !== null);
  // A waiting desktop window notification (CDXC:Security 2026-12-05 in app/deepLinkHandler.ts): always pin
  // `machineId` to the computer that pushed it, never one `data.url` names; enrich from or clear by the
  // cached feed row when present, and never let a rejected `ghostex://remote-screen` URL fall through raw.
  const hasRemoteScreenUrl = typeof data.url === 'string' && isRemoteScreenLink(data.url);
  const cachedRow =
    notificationId !== undefined && notificationId.length > 0
      ? useAttentionFeedStore.getState().feeds[machineId]?.rows.find((entry) => entry.id === notificationId)
      : undefined;
  const screenTargetUrl = resolveTappedNotificationScreenTarget({
    machineId,
    sessionId,
    notificationId,
    url: hasRemoteScreenUrl ? data.url : undefined,
    screenTarget: data.screenTarget,
    cachedRow,
  });
  const opening =
    isAccount || accountsLink !== null || approvalsLink || computerLoad || screenTargetUrl !== null
      ? undefined
      : tapOpens(machineId, sessionId);
  const navigations = personNavigations();
  const current = (): boolean => tap === taps && personNavigations() === navigations;
  if (computerLoad) openDeepLink(computerLoadDeepLink(machineId), current);
  else if (approvalsLink) openDeepLink(approvalsDeepLink(machineId), current);
  else if (accountsLink !== null) openDeepLink(accountsDeepLink(accountsLink.machineId ?? machineId), current);
  else if (screenTargetUrl !== null) openDeepLink(screenTargetUrl, current);
  else if (typeof data.url === 'string' && !hasRemoteScreenUrl) openDeepLink(data.url, current, opening);
  else if (isAccount) openDeepLink(accountsDeepLink(machineId), current);
  else if (data.inboxItem !== undefined) {
    openDeepLink(sessionDeepLink({ machineId, sessionId, view: 'question', item: data.inboxItem }), current, opening);
  } else if (data.kind === 'needsInput' && opening !== undefined) {
    whenComputersLoaded(() => void openWaitingPush(machineId, sessionId, current, opening));
  } else openDeepLink(sessionDeepLink({ machineId, sessionId }), current, opening);
  if (notificationId !== undefined && notificationId.length > 0) {
    whenComputersLoaded(() => void updateAttentionFeed(machineId, { action: 'markRead', notificationId }));
  }
}

/** Runs `run` once the saved computers are loaded: at once when they are, else when they come (a cold start). */
function whenComputersLoaded(run: () => void): void {
  if (useMachinesStore.getState().hydrated) {
    run();
    return;
  }
  let ran = false;
  const unsubscribe = useMachinesStore.subscribe((state) => {
    if (ran || !state.hydrated) return;
    ran = true;
    unsubscribe();
    run();
  });
}

let installed = false;

/** Install once at app startup; runs for the app's lifetime. */
export function initAttentionNotifications(): void {
  if (installed) return;
  installed = true;
  installNotificationCentre(openTapped, takeForegroundPush, () => openDeepLink(notificationsSettingsDeepLink()));
  // A tapped Android persistent notification row opens its session as the bell's row does.
  setSessionOpenedMarker(markSessionOpened);
  // What was announced before this launch, so a late copy of it stays silent (`eventIdentity.ts`, rule 4).
  // Every notification and attention sound waits until it is read (invariant I1), then goes out in order. The
  // record names the computers by their id, so it is read once the saved computers are loaded: that load can merge
  // duplicate records and move what the phone saved under a dropped id, this record included, to the one it keeps.
  whenComputersLoaded(() => {
    void announcedEvents
      .load(announcedEventsStorage)
      .catch((error: unknown) => {
        logAppEvent(`Notifications: events that waited for the record not all handled (${failureCategory(error)})`);
      })
      .then(() => {
        recordRead = true;
        keepKnownComputers();
        showPushComputers();
      });
  });
  // The notifications question waits for the first paired computer and says why first (askAfterPairing.ts).
  installAskAfterPairing(askForNotificationsOnce);
  // A removed or hidden computer leaves the list and closes its channel; the event record keeps a hidden one's
  // record and a removed one's events of the last two hours (`eventIdentity.ts`, rule 4). A removed computer's held
  // events go; a hidden one keeps them (`heldByChoice`).
  useMachinesStore.subscribe(() => {
    const saved = new Set(useMachinesStore.getState().machines.map((machine) => machine.id));
    for (const id of [...heldByChoice.keys()]) if (!saved.has(id)) dropHeld(id);
    keepKnownComputers();
    const ids = new Set(enabledMachines(useMachinesStore.getState()).map((machine) => machine.id));
    const feeds = useAttentionFeedStore.getState().feeds;
    const legacySplit = useAttentionFeedStore.getState().legacySplitComputers;
    if (Object.keys(feeds).some((id) => !ids.has(id)) || legacySplit.some((id) => !ids.has(id))) {
      for (const id of Object.keys(feeds)) {
        if (ids.has(id)) continue;
        feedSnapshots.delete(id);
        readFronts.delete(id);
      }
      useAttentionFeedStore.setState((state) => ({
        feeds: Object.fromEntries(Object.entries(feeds).filter(([id]) => ids.has(id))),
        legacySplitComputers: state.legacySplitComputers.filter((id) => ids.has(id)),
        closed: Object.fromEntries(Object.entries(state.closed).filter(([id]) => ids.has(id))),
      }));
    }
    // A hidden or removed computer's feed is read no more.
    for (const [id, close] of [...streams]) if (!ids.has(id)) close();
  });
  // After each successful read of a computer's session list its held events are mapped again (`announceHeld`). Only
  // a successful read sets `loadedAt`: the start of a read, a failed one, one the phone cut off itself and one a
  // re-pair made void keep it, with the facts of the last read.
  useInventoryStore.subscribe((state, previous) => {
    for (const id of [...heldByChoice.keys()]) {
      const nextInv = state.inventoriesByMachineId[id];
      const prevInv = previous.inventoriesByMachineId[id];
      const loadedAt = nextInv !== undefined && nextInv.hasLoaded && !nextInv.fromCache ? nextInv.loadedAt : null;
      const prevLoadedAt = prevInv !== undefined && prevInv.hasLoaded && !prevInv.fromCache ? prevInv.loadedAt : null;
      if (loadedAt !== null && loadedAt !== prevLoadedAt) announceHeld(id);
    }
  });
  // Back from the background iOS goes through `inactive` before `active`: the source forgets what it saw at
  // the first state that is no longer `background`, so no read from then on (the return's own, the poll
  // timer's, an announcement's) reports rows written while the app was away (the first-fetch rule); the
  // attention list shows them. Once the app is active it reads every computer at once.
  let away = AppState.currentState === 'background';
  let returning = false;
  // Back in front from inactive without a background phase in between (Control Center, a call, the app switcher,
  // Notification Centre): iOS may have shown the pushes of a computer that accepted this phone's push registration
  // itself meanwhile, without asking the app, and a run then records nothing. So every computer is read again at once
  // (a read from before is dropped), and every row that read brings counts as read out of front (`frontNow`), also
  // one written after the return but before that read answered: such a computer's rows stay their pushes' (or the
  // attention list's), every other computer keeps the app's own notification for them. Every later read is in front
  // again, also while the stored record is still read.
  let inactiveInFront = AppState.currentState === 'inactive';
  AppState.addEventListener('change', (next) => {
    if (next !== 'active') {
      frontStretch += 1;
      // Out of front a computer that accepted this phone's push registration announces its events by push.
      for (const id of [...heldByChoice.keys()]) if (announcedEvents.acceptsPush(id)) dropHeld(id);
    }
    if (next === 'background') {
      away = true;
      inactiveInFront = false;
      closeStreams();
      return;
    }
    if (away) {
      away = false;
      returning = true;
      source.rebaseline();
    } else if (next === 'inactive') inactiveInFront = true;
    if (next === 'active' && inactiveInFront) {
      inactiveInFront = false;
      readingTheReturn = true;
      for (const machine of feedMachines()) void source.readAgain(machine.id);
      readingTheReturn = false;
    }
    if (next !== 'active' || !returning) return;
    returning = false;
    void refreshAttentionFeeds();
    void refreshNotificationPermission();
  });
  source.start();
  // As the app opens, the first read can meet a link that is not up yet. The next one would be half a minute away, and
  // until then the computer counts as out of reach and its Inbox stays unread.
  onChatLinkHandshake(({ id }) => {
    if (feedMachines().some((machine) => machine.id === id)) void source.refresh(id);
  });
}
