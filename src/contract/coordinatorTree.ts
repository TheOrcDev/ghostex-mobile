/**
 * Coordinator trees in the sessions drawer: each thread drawn right under its coordinator,
 * indented, the crew badge on the coordinator row, and which threads wait behind its "N older
 * threads" row.
 *
 * The phone's mirror of the desktop sidebar's rules in gx-core
 * (packages/gx-core/src/sidebar_view/threads.rs `nest_threads` and `tally_threads`, and
 * `RowNesting::coordinator_badge` in view.rs). The phone cannot link gx-core and builds its drawer
 * order in grouping.ts, so the nesting runs here, after that order; keep the two in step.
 * The fields come from gxserver (server/src/coordinators/presentation.rs) through the mobile summary.
 *
 * An expanded coordinator lists its threads that are working, waiting, or were active in the last
 * two hours; the older ones, resolved threads included, wait behind one "N older threads" row at the
 * end of its children (the user's 2026-10-07 decision in gx-chat-core coordinator_threads.rs: "Don't
 * actually 'hide' them please"). Both change only when the user taps them.
 */

import { hasQuestion, type GhostexSession, type GhostexSummaryCapabilities } from './mobileSummary';

/** Deeper trees are drawn flat past this, as on the desktop. */
const MAX_THREAD_DEPTH = 3;

/** How long after its last activity a thread that neither works nor waits is still listed. */
const RECENT_THREAD_MS = 2 * 60 * 60 * 1000;

/**
 * The `passingLines` a row at `depth` hands to the rows directly under it: the ones that run past the
 * row itself, plus its own level's line while a sibling of it follows (gx-core `passing_lines_below`).
 */
export function passingLinesBelow(passingLines: number, depth: number, last: boolean): number {
  return depth > 0 && !last ? passingLines | (1 << depth) : passingLines;
}

/** Where one row of a coordinator tree is drawn (gx-core `TreeSpot`). */
export type TreeSpot = { depth: number; last: boolean; passingLines: number; linesBelow: number };

/** What `layOutTree` reads about a row: its threads in order, how many of the first are drawn, and whether it shows them. */
export type TreeChildren<N> = { list: readonly N[]; drawn: number; open: boolean };

/** One step of `layOutTree`'s walk: a row, and later the end of its threads (where its older row goes). */
export type TreeStep<N> = { kind: 'row' | 'done'; node: N; spot: TreeSpot };

export const TREE_ROOT: TreeSpot = { depth: 0, last: false, passingLines: 0, linesBelow: 0 };

/**
 * The coordinator tree's layout, shared by the project list (`nestCoordinatorThreads`) and the Unified list
 * (unified/tree.ts `drawnLines`), as gx-core `lay_out_tree` is: walks `node` and its threads depth first.
 */
export function layOutTree<N>(
  node: N,
  spot: TreeSpot,
  children: (node: N) => TreeChildren<N>,
  visit: (step: TreeStep<N>) => void,
): void {
  const threads = children(node);
  const linesBelow = passingLinesBelow(spot.passingLines, spot.depth, spot.last);
  // Past the depth limit the row's threads are drawn at its own level, so the line it would end runs on to them;
  // the line the threads take is still the one handed down in `linesBelow`.
  const last = spot.depth === MAX_THREAD_DEPTH && threads.open && threads.drawn > 0 ? false : spot.last;
  const placed: TreeSpot = { depth: spot.depth, last, passingLines: spot.passingLines, linesBelow };
  visit({ kind: 'row', node, spot: placed });
  threads.list.forEach((child, position) =>
    layOutTree(
      child,
      {
        depth: Math.min(spot.depth + 1, MAX_THREAD_DEPTH),
        last: position + 1 === threads.drawn,
        passingLines: linesBelow,
        linesBelow: 0,
      },
      children,
      visit,
    ),
  );
  visit({ kind: 'done', node, spot: placed });
}

/** Where a row sits in its coordinator's tree. */
export type RowNesting = {
  /** How deep under a coordinator the row is drawn; 0 for a top-level row. */
  depth: number;
  /**
   * The last thread directly under its coordinator, where the tree line ends. Not set on a last
   * thread at the depth limit whose own threads are drawn flat under it: its line runs on to them
   * (gx-core `RowNesting::last_child`).
   */
  lastChild: boolean;
  /**
   * The tree lines that run on past this row: bit `k` is set when the row's ancestor drawn at depth
   * `k` has a sibling drawn further down, so the line of that level goes on beside this row to reach
   * it. Past the depth limit a row is drawn at its parent's depth, so a bit can be the row's own
   * depth (gx-core `RowNesting::passing_lines`).
   */
  passingLines: number;
  /** The `passingLines` this row hands to its threads and to its "N older threads" row (gx-core `RowNesting::passing_lines_below`). */
  passingLinesBelow: number;
  /** On a coordinator row: the open threads drawn under it (the fold chevron shows when > 0). */
  threadCount: number;
  /** On a coordinator row with threads under it: the user folded them away. */
  collapsed: boolean;
  /**
   * On a thread row: a coordinator above it is folded, or the row waits behind its coordinator's
   * "N older threads" row, so it is not drawn.
   */
  folded: boolean;
  /** On a coordinator row: its older threads, which its "N older threads" row lists. */
  olderThreads: number;
  /** On a coordinator row: the user listed its older threads. */
  olderShown: boolean;
  /**
   * On a coordinator row: how many of its older threads are finished (`isFinishedThread`); when they all are, its
   * older-threads row reads "N finished threads" (gx-core `RowNesting::finished_threads`).
   */
  finishedThreads: number;
  /** Every one of its older threads is a subworker, so that row says subworkers (gx-core `RowNesting::older_are_subworkers`). */
  olderAreSubworkers: boolean;
  /**
   * On a coordinator row: its threads whose merged-PR Clean up / Keep offer its banner answers for all of them at once
   * (`offerInBanner`, gx-core `RowNesting::cleanup_offers`).
   */
  cleanupOffers: number;
  /** On a coordinator row: its threads cleaned up by themselves that the banner reports, and how many Undo can put back. */
  autoCleaned: number;
  autoCleanedUndo: number;
  /** On a coordinator row: its banner's threads the pass kept, and every reason why (`autoKept` codes, in order). */
  autoKept: number;
  autoKeptReasons: string[];
  /** On a thread row: its merged-PR offer is answered in its coordinator's banner, so the row draws none of its own. */
  cleanupInBanner: boolean;
  /**
   * On a coordinator row: the selected session is one of its threads that a fold hides, so this row
   * carries the active highlight and the hollow ring in the crown's place (gx-core
   * `RowNesting::contains_active_session`, the user's 2026-10-22 decision there).
   */
  containsActive: boolean;
  /** On a row with threads whose threads are folded: `teamStatus`. */
  foldedStatus?: FoldedStatus;
  /**
   * On a row with threads, folded or not: the dots it draws in place of its own (gx-core `RowNesting::team_status`): a
   * coordinator only the red dot while a worker under it waits on the user alone, a lead its linked sessions' stack
   * with its own; absent when neither applies (CDXC:Coordinators 2026-12-04 in gx-core view.rs
   * `SessionRow::is_worker`, which replaces the 2026-10-24 folded stack and the 2026-11-15 team dots).
   */
  teamStatus?: FoldedStatus;
};

/**
 * Which dots a folded coordinator's stack draws, counted as the machine tabs count them: a row with a question
 * (`hasQuestion`), or a thread waiting on the user, is pink, not blue.
 */
export type FoldedStatus = {
  working: boolean;
  attention: boolean;
  backgroundWork: boolean;
  question: boolean;
  /** A row waiting for approval: the red dot, in place of that row's other dots (gx-core `FoldedStatus::add`). */
  approval: boolean;
};

function addFoldedStatus(
  status: FoldedStatus,
  session: GhostexSession,
  capabilities: GhostexSummaryCapabilities,
): void {
  // Stuck, or failed, is the same red: it needs someone to look (gx-core `FoldedStatus::add`). A program's
  // error counts once its turn is over, as the Unified list reads it (contract/unified/fromSummary.ts).
  if (
    session.awaitingApproval ||
    (session.stuckSince ?? '').length > 0 ||
    session.modelSelectionFailed === true ||
    (session.programStatusFailed && session.activity === 'attention')
  ) {
    status.approval = true;
    return;
  }
  const question = hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer);
  // A row waiting on the user (a thread in gxserver's `waiting` state, or any row whose
  // `attentionKind` is `needsInput` such as a terminal bell or prompt) is the pink needs-you dot
  // (gx-core `FoldedStatus::add`); only a finished turn is the stack's blue, so working threads
  // hide blue finished dots without hiding the coordinator's own `needsInput` alert.
  const waiting =
    session.activity === 'attention' &&
    (session.coordinatorThreadState === 'waiting' || session.attentionKind === 'needsInput');
  status.working ||= session.activity === 'working';
  status.question ||= question || waiting;
  status.attention ||= !question && session.activity === 'attention' && !waiting;
  if (status.working) status.attention = false;
  status.backgroundWork ||=
    session.backgroundWorkDetectedAt.length > 0 && session.activity !== 'working' && session.activity !== 'attention';
}

/**
 * Sets `status` to the yellow working dot a coordinator draws in place of its own while a worker under it works and none
 * waits on the user, unless its own dot is red or pink; says whether it did (gx-core `SessionRow::crew_working_dot`).
 *
 * CDXC:Coordinators 2026-12-05 SEE-ALSO: the user's decision on gx-core `SessionRow::is_worker` in
 * packages/gx-core/src/sidebar_view/view.rs ("this one should also show yellow dot not white one when it has workers
 * working").
 */
function crewWorkingDot(
  status: FoldedStatus,
  coordinator: GhostexSession,
  capabilities: GhostexSummaryCapabilities,
): boolean {
  const own: FoldedStatus = { working: false, attention: false, backgroundWork: false, question: false, approval: false };
  addFoldedStatus(own, coordinator, capabilities);
  if (own.approval || own.question) return false;
  status.working = true;
  return true;
}

export type CoordinatorBadgeTone = 'idle' | 'working' | 'approval';

/**
 * The coordinator row's badge: the crew icon and one number: the sessions under it (at any depth)
 * waiting for approval, else the threads working, else the threads it lists by default (working,
 * waiting or active in the last two hours). The tint follows the number: red for approval, orange
 * for working, neutral otherwise (gx-core `coordinator_badge`, CDXC:Coordinators 2026-12-02 Q5654).
 */
export type CoordinatorBadge = { count: number; tone: CoordinatorBadgeTone };

/** A session's key in the tree, and the key a coordinator's fold is remembered under. */
export function coordinatorRowKey(session: Pick<GhostexSession, 'projectId' | 'sessionId'>): string {
  return JSON.stringify([session.projectId, session.sessionId]);
}

/** The coordinatorRowKey() of the row a session nests under (its coordinator, else its lead), or `null`. */
export function parentKey(session: GhostexSession): string | null {
  if ((session.coordinatorProjectId ?? '').length > 0 && (session.coordinatorSessionId ?? '').length > 0) {
    return JSON.stringify([session.coordinatorProjectId, session.coordinatorSessionId]);
  }
  // A lead link nests the session under its lead the same way (gx-core rows.rs).
  if ((session.leadProjectId ?? '').length > 0 && (session.leadSessionId ?? '').length > 0) {
    return JSON.stringify([session.leadProjectId, session.leadSessionId]);
  }
  return null;
}

function isBrowser(session: GhostexSession): boolean {
  return session.kind === 'browser' || session.surface === 'browser';
}

/**
 * A coordinator's own thread (not a session linked to a lead): it always shows under its coordinator, so it offers no
 * Park, Pin or Snooze (gx-core `SessionRow::stays_under_coordinator`).
 *
 * CDXC:Coordinators 2026-11-25 SEE-ALSO: the user's decision in server/src/coordinators/thread_shelves.rs ("i want
 * threads that are under a coordinator to not be able to be away from it. they always appear below it. and no
 * parking/pinning for those, no need").
 */
export function staysUnderCoordinator(session: {
  coordinatorProjectId?: string | null;
  coordinatorSessionId?: string | null;
  kind?: string;
  surface?: string;
}): boolean {
  return (
    (session.coordinatorProjectId ?? '').length > 0 &&
    (session.coordinatorSessionId ?? '').length > 0 &&
    session.kind !== 'browser' &&
    session.surface !== 'browser'
  );
}

/**
 * A coordinator's worker (its thread, at any depth): its row draws only the yellow working dot (`showsWorkerWorkingDot`),
 * and the computer tabs, Spaces and headers count it only while it waits on something only the user can fix
 * (`needsUserOnly`), which its coordinator's row draws as the red dot instead (gx-core `SessionRow::is_worker`).
 *
 * CDXC:Coordinators 2026-12-07 SEE-ALSO: the user's decision on gx-core `SessionRow::is_worker` in
 * packages/gx-core/src/sidebar_view/view.rs ("pls show yellow (working) dot for the workers that are running here in
 * the sidebar", and of the phone, Q751 "Yes, same on the phone"): a worker row draws the yellow working dot while its
 * thread works and no other dot, the coordinator turns red while a worker waits on the user alone, and tabs, Spaces and
 * headers don't count workers. It replaces the 2026-12-04 rule that worker rows draw no dot.
 */
export function isWorker(session: Parameters<typeof staysUnderCoordinator>[0]): boolean {
  return staysUnderCoordinator(session);
}

/**
 * Whether a worker's row draws the yellow working dot: while its thread works, as its coordinator's crew badge counts
 * it (gx-core `SessionRow::shows_worker_working_dot`).
 */
export function showsWorkerWorkingDot(
  session: Parameters<typeof staysUnderCoordinator>[0] & {
    coordinatorThreadState?: string | null;
    activity?: string | null;
  },
): boolean {
  return isWorker(session) && (session.coordinatorThreadState === 'working' || session.activity === 'working');
}

/**
 * Waits on something only the user can fix, which notifies them even for a worker: an approval, or a red dot
 * (blocked or stuck) nobody else handles (gx-core `SessionRow::needs_user_only`, alert_rule.rs `blocked_alerts` and
 * `stuck_alerts`). A computer that predates `blockedAlertedBy` and `stuckHandledBy` makes every blocked or stuck
 * worker count.
 */
export function needsUserOnly(session: GhostexSession): boolean {
  return (
    session.awaitingApproval ||
    ((session.blockedSince ?? '').length > 0 && (session.blockedAlertedBy ?? '').length === 0) ||
    ((session.stuckSince ?? '').length > 0 && (session.stuckHandledBy ?? '').length === 0)
  );
}

/**
 * A coordinator's thread always joins the tree, parked or snoozed too (gx-core threads.rs `is_nestable_thread`); a
 * lead's parked or snoozed linked session stays in its own section (parking read through the section: a parked
 * session is an ordinary one while parking is off).
 */
function isNestableThread(session: GhostexSession, ownSection: unknown): boolean {
  if (staysUnderCoordinator(session)) return true;
  return parentKey(session) !== null && !isBrowser(session) && ownSection !== 'parked' && ownSection !== 'snoozed';
}

function isBusyThread(session: GhostexSession): boolean {
  return (
    session.coordinatorThreadState === 'working' ||
    session.coordinatorThreadState === 'waiting' ||
    session.activity === 'working'
  );
}

/**
 * A thread whose work is over: its PR is merged (or its worktree was cleaned up for it), and it neither works nor
 * waits on the user (gx-core threads.rs `is_finished_thread`).
 *
 * CDXC:WorkMode 2026-11-20 SEE-ALSO: the user's decision in server/src/server/work_cleanup_threads.rs (Q4286, B and C): finished threads fold away behind the coordinator's older-threads row however recently they were active, the row reads "N finished threads" while every thread it holds is finished, and a coordinator's merged-PR offers go in one "N merged worktrees" banner after its threads (`offerInBanner`; drawn by src/components/sessions/CleanupBanner.tsx, the desktop's in apps/desktop/src/app/native_sidebar/cleanup_banner.rs).
 */
export function isFinishedThread(session: GhostexSession, capabilities: GhostexSummaryCapabilities): boolean {
  // A subworker has no PR to wait for: it is finished once it rests, unseen reply or not (gx-core `is_finished_thread`).
  if (session.isSubworker) {
    return (
      !isBusyThread(session) &&
      !needsUserOnly(session) &&
      !hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer)
    );
  }
  const work = session.work;
  if (work === undefined || !(work.cleanedUp || work.pullRequestState === 'merged')) return false;
  const needsYou =
    session.awaitingApproval ||
    hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer) ||
    session.activity === 'attention';
  return !isBusyThread(session) && !needsYou;
}

/** A thread an expanded coordinator lists without its "N older threads" row; a finished one never is. */
function isRecentThread(session: GhostexSession, nowMs: number, capabilities: GhostexSummaryCapabilities): boolean {
  if (session.isSubworker) return !isFinishedThread(session, capabilities);
  if (isBusyThread(session)) return true;
  if (isFinishedThread(session, capabilities)) return false;
  const activeAt = Date.parse(session.lastActiveAt);
  return Number.isFinite(activeAt) && activeAt + RECENT_THREAD_MS > nowMs;
}

/**
 * A thread whose merged-PR offer its coordinator's banner answers: its computer answers it for all the coordinator's
 * threads at once, and it runs on the coordinator's computer, which is the one that answers (gx-core
 * `offer_in_banner`). In one computer's list every row is on that computer; in the one list of every computer a
 * thread on another computer is one the coordinator names in `coordinatorRemoteThreads` (mergedComputers.ts).
 */
function offerInBanner(thread: GhostexSession, coordinator: GhostexSession): boolean {
  if (thread.work?.offerCleanup !== true || !thread.work.offerCleanupAll) return false;
  const ref = thread.globalRef;
  return ref.length === 0 || !(coordinator.coordinatorRemoteThreads ?? []).some((remote) => remote.globalRef === ref);
}

/**
 * Whether a thread counts as working on its coordinator's crew badge (gx-core threads.rs `counts_as_working`). A
 * session linked to a lead has no coordinator thread state, so its own activity stands in.
 */
function countsAsWorking(session: GhostexSession): boolean {
  const state = session.coordinatorThreadState ?? undefined;
  const leadLinked =
    !((session.coordinatorProjectId ?? '').length > 0 && (session.coordinatorSessionId ?? '').length > 0) &&
    (session.leadProjectId ?? '').length > 0 &&
    (session.leadSessionId ?? '').length > 0;
  if ((state !== undefined && state.length > 0) || !leadLinked) return state === 'working';
  return session.activity === 'working';
}

/**
 * The crew badge a row draws: a coordinator's always, a lead's while its linked sessions nest under it or while an
 * active linked session lives in another project or worktree (gx-core `SessionRow::folds_threads`, the desktop's
 * sidebar_snapshot.rs); a list that draws the linked sessions as their own rows does not call this.
 *
 * CDXC:LeadLinks 2026-11-22 DECISION: the user's decision on gx-core `folds_threads`: a lead's child count uses the
 * coordinator's icon and style, and the link icon is kept for PR, issue and ticket links.
 */
export function crewBadgeOf(
  session: GhostexSession,
  badges: Map<string, CoordinatorBadge>,
  nesting?: RowNesting,
): CoordinatorBadge | undefined {
  const badge = badges.get(coordinatorRowKey(session));
  const lead =
    session.isLead === true &&
    ((nesting?.threadCount ?? 0) > 0 || (badge !== undefined && badge.tone !== 'idle'));
  if (!session.isCoordinator && !lead) return undefined;
  return badge ?? { count: 0, tone: 'idle' };
}

/** Every coordinator's badge, from all of the machine's sessions (a worktree thread sits in another project). */
export function coordinatorBadges(
  sessions: readonly GhostexSession[],
  capabilities: GhostexSummaryCapabilities,
  nowMs: number = Date.now(),
): Map<string, CoordinatorBadge> {
  const seen = new Set<string>();
  type Tally = { total: number; working: number; approval: number };
  const tallies = new Map<string, Tally>();
  const tallyOf = (key: string): Tally => {
    const tally = tallies.get(key) ?? { total: 0, working: 0, approval: 0 };
    tallies.set(key, tally);
    return tally;
  };
  const parents = new Map<string, string>();
  const approvals: string[] = [];
  for (const session of sessions) {
    const parent = parentKey(session);
    if (parent === null || isBrowser(session)) continue;
    const key = coordinatorRowKey(session);
    if (seen.has(key)) continue;
    seen.add(key);
    parents.set(key, parent);
    if (session.coordinatorThreadState !== 'done' && session.awaitingApproval) approvals.push(parent);
    const tally = tallyOf(parent);
    if (isRecentThread(session, nowMs, capabilities)) tally.total += 1;
    if (countsAsWorking(session)) tally.working += 1;
  }
  // A session waiting for approval counts on every orchestrator above it (gx-core `tally_threads`); the walk stops at
  // a loop or past any real depth.
  for (const parent of approvals) {
    const visited = new Set<string>();
    for (let ancestor: string | undefined = parent; ancestor !== undefined; ancestor = parents.get(ancestor)) {
      if (visited.has(ancestor) || visited.size >= 32) break;
      visited.add(ancestor);
      tallyOf(ancestor).approval += 1;
    }
  }
  const badges = new Map<string, CoordinatorBadge>();
  for (const [key, tally] of tallies) {
    badges.set(
      key,
      tally.approval > 0
        ? { count: tally.approval, tone: 'approval' }
        : tally.working > 0
          ? { count: tally.working, tone: 'working' }
          : { count: tally.total, tone: 'idle' },
    );
  }
  return badges;
}

export type NestedSessions<S> = {
  /** The rows in display order: each thread right after its coordinator (folded ones included). */
  sessions: GhostexSession[];
  /** The section each row is drawn under, by coordinatorRowKey: a thread takes its coordinator's. */
  sections: Map<string, S>;
  /** Rows that sit in a tree, by coordinatorRowKey; a row absent here is an ordinary top-level row. */
  nesting: Map<string, RowNesting>;
};

/**
 * Reorders one list's rows (already in display order) so each thread follows its coordinator, its
 * recent threads before its older ones. A pinned coordinator takes its threads to Pinned, a parked
 * one to Parked. The threads of a folded coordinator (every one not in `expandedCoordinators`), and the older threads of one not in
 * `olderShown`, stay in the list, marked folded, so the section headings above still count them.
 * `capabilities` are the computer's, which a folded stack's question dot reads.
 */
export function nestCoordinatorThreads<S>(
  sessions: readonly GhostexSession[],
  capabilities: GhostexSummaryCapabilities,
  expandedCoordinators: ReadonlySet<string>,
  sectionOf: (session: GhostexSession) => S,
  olderShown: ReadonlySet<string> = new Set<string>(),
  nowMs: number = Date.now(),
  isActive: (session: GhostexSession) => boolean = () => false,
): NestedSessions<S> {
  const keys = sessions.map(coordinatorRowKey);
  const baseSections = sessions.map(sectionOf);
  const flat = (): NestedSessions<S> => ({
    sessions: [...sessions],
    sections: new Map(keys.map((key, index) => [key, baseSections[index]])),
    nesting: new Map(),
  });
  const coordinators = new Map<string, number>();
  sessions.forEach((session, index) => {
    if (session.isCoordinator || session.isLead === true) coordinators.set(keys[index], index);
  });
  if (coordinators.size === 0) return flat();

  const children = new Map<number, number[]>();
  const parentOf: (number | null)[] = sessions.map(() => null);
  sessions.forEach((session, index) => {
    if (!isNestableThread(session, baseSections[index])) return;
    const parent = coordinators.get(parentKey(session) ?? '');
    if (parent === undefined || parent === index) return;
    children.set(parent, [...(children.get(parent) ?? []), index]);
    parentOf[index] = parent;
  });
  if (children.size === 0) return flat();

  // A cycle (two coordinators that are each other's thread) never reaches a root; such rows stay top-level.
  const reachesRoot = (start: number): boolean => {
    let index = start;
    for (let step = 0; step <= parentOf.length; step += 1) {
      const parent = parentOf[index];
      if (parent === null) return true;
      index = parent;
    }
    return false;
  };
  for (let index = 0; index < sessions.length; index += 1) {
    if (parentOf[index] !== null && !reachesRoot(index)) parentOf[index] = null;
  }
  for (const [parent, list] of children) {
    const kept = list.filter((child) => parentOf[child] !== null);
    if (kept.length === 0) children.delete(parent);
    else children.set(parent, kept);
  }

  const isOlder = sessions.map((session) => !isRecentThread(session, nowMs, capabilities));
  for (const [parent, list] of children) {
    children.set(parent, [...list.filter((child) => !isOlder[child]), ...list.filter((child) => isOlder[child])]);
  }
  // A coordinator, or a lead (gx-core `SessionRow::folds_threads`), starts folded, on every launch and when a
  // computer's sessions first appear; only the ones the user unfolded during this run (`expandedCoordinators`) are open.
  const isCollapsed = sessions.map(
    (session, index) =>
      children.has(index) &&
      (session.isCoordinator || session.isLead === true) &&
      !expandedCoordinators.has(keys[index]),
  );
  // What a row with threads draws in place of its own dot: a lead's linked sessions with its own, and the red dot
  // while a worker under it waits on the user alone; never a worker's own dot (gx-core threads.rs, `isWorker`). No red
  // dot while a worker waits for approval: the crew badge is red then and says it already (Q477). A coordinator draws
  // the yellow dot while a worker under it works and none waits on the user (`crewWorkingDot`).
  const teamStatus = (index: number): FoldedStatus | undefined => {
    if (!children.has(index)) return undefined;
    const status: FoldedStatus = {
      working: false,
      attention: false,
      backgroundWork: false,
      question: false,
      approval: false,
    };
    let linked = false;
    let workersNeedYou = false;
    let workersWorking = false;
    let badgeIsRed = false;
    const stack = [...(children.get(index) ?? [])];
    for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
      const thread = sessions[next];
      if (thread.coordinatorThreadState !== 'done') {
        if (isWorker(thread)) {
          workersNeedYou ||= needsUserOnly(thread);
          workersWorking ||= thread.coordinatorThreadState === 'working' || thread.activity === 'working';
          badgeIsRed ||= thread.awaitingApproval;
        } else {
          addFoldedStatus(status, thread, capabilities);
          linked = true;
        }
      }
      stack.push(...(children.get(next) ?? []));
    }
    if (linked) addFoldedStatus(status, sessions[index], capabilities);
    else if (workersWorking && !workersNeedYou && crewWorkingDot(status, sessions[index], capabilities)) {
      return status;
    }
    status.approval ||= workersNeedYou && !badgeIsRed;
    return status.working || status.attention || status.backgroundWork || status.question || status.approval
      ? status
      : undefined;
  };
  const foldedStatus = (index: number): FoldedStatus | undefined =>
    isCollapsed[index] ? teamStatus(index) : undefined;
  const result: NestedSessions<S> = { sessions: [], sections: new Map(), nesting: new Map() };
  const foldedOf = sessions.map(() => false);
  const sectionOfRow = [...baseSections];
  // A lead (lead links) folds like a coordinator but has no "N older threads" row, so all its linked sessions stay
  // listed while it is open; only its finished subworkers wait behind one (gx-core threads.rs).
  const leadParent = sessions.map((session) => session.isLead === true && !session.isCoordinator);
  const tucks = (parent: number, child: number): boolean =>
    isOlder[child] && (!leadParent[parent] || sessions[child].isSubworker === true);
  // The coordinator banner's counts over its direct threads, folded or not (a lead has only finished subworkers).
  type Banner = {
    offers: number;
    autoCleaned: number;
    autoCleanedUndo: number;
    finished: number;
    kept: number;
    keptReasons: string[];
  };
  const banners = new Map<number, Banner>();
  const inBanner = sessions.map(() => false);
  for (const [parent, list] of children) {
    const banner: Banner = {
      offers: 0,
      autoCleaned: 0,
      autoCleanedUndo: 0,
      finished: 0,
      kept: 0,
      keptReasons: [],
    };
    for (const child of list) {
      const thread = sessions[child];
      if (tucks(parent, child) && isFinishedThread(thread, capabilities)) banner.finished += 1;
      if (leadParent[parent]) continue;
      if (offerInBanner(thread, sessions[parent])) {
        inBanner[child] = true;
        banner.offers += 1;
        const kept = thread.work?.autoKept ?? null;
        if (kept !== null) {
          if (!banner.keptReasons.includes(kept)) banner.keptReasons.push(kept);
          banner.kept += 1;
        }
      }
      const autoCleaned = thread.work?.autoCleaned ?? null;
      if (autoCleaned !== null) {
        banner.autoCleaned += 1;
        if (autoCleaned) banner.autoCleanedUndo += 1;
      }
    }
    banners.set(parent, banner);
  }
  const hidden = (parent: number, child: number): boolean =>
    !olderShown.has(keys[parent]) && tucks(parent, child);
  const threadsOf = (index: number): TreeChildren<number> => {
    const list = children.get(index) ?? [];
    return { list, drawn: list.filter((child) => !hidden(index, child)).length, open: !isCollapsed[index] };
  };
  const place = (step: TreeStep<number>): void => {
    if (step.kind !== 'row') return;
    const { node: index, spot } = step;
    const parent = parentOf[index];
    // A thread takes its coordinator's section, and is folded when a coordinator above it is folded or it waits
    // behind its coordinator's "N older threads" row.
    if (parent !== null) {
      sectionOfRow[index] = sectionOfRow[parent];
      foldedOf[index] = foldedOf[parent] || isCollapsed[parent] || hidden(parent, index);
    }
    const list = children.get(index) ?? [];
    result.sessions.push(sessions[index]);
    result.sections.set(keys[index], sectionOfRow[index]);
    if (spot.depth > 0 || list.length > 0) {
      result.nesting.set(keys[index], {
        depth: spot.depth,
        lastChild: spot.depth > 0 && spot.last,
        passingLines: spot.passingLines,
        passingLinesBelow: spot.linesBelow,
        threadCount: list.length,
        collapsed: isCollapsed[index],
        folded: foldedOf[index],
        olderThreads: list.filter((child) => tucks(index, child)).length,
        olderAreSubworkers: list.every((child) => sessions[child].isSubworker === true || !tucks(index, child)),
        olderShown: olderShown.has(keys[index]),
        finishedThreads: banners.get(index)?.finished ?? 0,
        cleanupOffers: banners.get(index)?.offers ?? 0,
        autoCleaned: banners.get(index)?.autoCleaned ?? 0,
        autoCleanedUndo: banners.get(index)?.autoCleanedUndo ?? 0,
        autoKept: banners.get(index)?.kept ?? 0,
        autoKeptReasons: banners.get(index)?.keptReasons ?? [],
        cleanupInBanner: inBanner[index],
        containsActive: false,
        foldedStatus: foldedStatus(index),
        teamStatus: teamStatus(index),
      });
    }
  };
  for (let index = 0; index < sessions.length; index += 1) {
    if (parentOf[index] === null) layOutTree(index, TREE_ROOT, threadsOf, place);
  }
  // The drawn row that stands for the selected thread when a folded coordinator hides it: its nearest drawn ancestor.
  const focused = sessions.findIndex(isActive);
  if (focused !== -1 && foldedOf[focused]) {
    let ancestor = parentOf[focused];
    while (ancestor !== null && foldedOf[ancestor]) ancestor = parentOf[ancestor];
    const holder = ancestor === null ? undefined : result.nesting.get(keys[ancestor]);
    if (holder !== undefined) holder.containsActive = true;
  }
  return result;
}
