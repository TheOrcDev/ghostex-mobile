/**
 * Which sessions wait for the user, for the line above the Sessions screen's bottom bar (`InboxLine.tsx`) and the
 * attention list. Free of React Native.
 *
 * - Waiting is what the list's dots say, less the finished turns: the blue attention dot of a wait for the
 *   user (a finished turn stays in the normal list only; an attention whose kind the computer does not send still
 *   counts, since it cannot tell the two apart), the red approval dot, and a pending question (an open question card
 *   from a computer that announces `awaitingAnswer`, or a counted question, the "has a question" rule of
 *   notifications and the Live Activity). A finished turn that still holds an approval or a question waits. The one
 *   waiting longest comes first.
 * - Which sessions: the list's own. The Project list as One list holds every connected computer's, with A tab each the
 *   selected computer's, either way in the shown workspace and Space and narrowed by the list's tag filter; the Unified
 *   list shows every computer the phone holds, narrowed by its filter and search. Where the list spans computers the
 *   triage does too, each session read by its own computer's rules and answered on it. A coordinator's
 *   worker or a lead's linked session counts by the same rule as any other, in the list or folded under its supervisor.
 */

import type { SessionOrigin } from '../../contract/mergedComputers';
import {
  hasQuestion,
  isCoordinatorWorker,
  type GhostexMobileSummary,
  type GhostexSession,
  type GhostexSummaryCapabilities,
} from '../../contract/mobileSummary';
import type { InboxList } from '../../inbox/list';
import type { UnifiedView } from '../../contract/unified/build';
import { rowsInTree } from '../../contract/unified/tree';

/**
 * Waits for the user: an approval, a question, or an attention that is not a finished turn. An attention
 * without a kind (a computer that does not send it) cannot be told from a finished turn and keeps counting.
 */
export function waitsForUser(session: GhostexSession, capabilities: GhostexSummaryCapabilities): boolean {
  return (
    session.awaitingApproval ||
    hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer) ||
    (session.activity === 'attention' && session.attentionKind !== 'finished')
  );
}

/** A waiting session with the computer it is on, read by that computer's capabilities. */
export type TriageWait<M> = { machine: M; session: GhostexSession; capabilities: GhostexSummaryCapabilities };

/**
 * The waiting ones of `candidates`, the one waiting longest first; a wait without a known start after them. The
 * attention list's Needs you section orders by it as well.
 */
export function longestWaitFirst<T extends { session: GhostexSession; capabilities: GhostexSummaryCapabilities }>(
  candidates: readonly T[],
): T[] {
  return candidates
    .filter(({ session, capabilities }) => waitsForUser(session, capabilities))
    .map((candidate, index) => {
      const since = Date.parse(candidate.session.attentionEnteredAt);
      return { candidate, index, since: Number.isNaN(since) ? Number.POSITIVE_INFINITY : since };
    })
    .sort((a, b) => (a.since === b.since ? a.index - b.index : a.since - b.since))
    .map(({ candidate }) => candidate);
}

/** The summary's waiting sessions (the classic list's), the one waiting longest first. */
export function triageSessions(summary: GhostexMobileSummary): GhostexSession[] {
  return longestWaitFirst(summary.sessions.map((session) => ({ session, capabilities: summary.capabilities }))).map(
    ({ session }) => session,
  );
}

/**
 * The Unified list's waiting sessions: every row its `view` holds that its filter and search match (on any shelf, a card
 * or a thread nested under one, open or folded), each by its own computer's capabilities, the one waiting longest first
 * across computers. A supervisor kept only because a thread under it matches is no match itself.
 */
export function unifiedTriageWaits<M extends { id: string }>(
  view: UnifiedView<GhostexSession>,
  machines: readonly M[],
  summaryOf: (machineId: string) => GhostexMobileSummary | null,
): TriageWait<M>[] {
  const candidates: TriageWait<M>[] = [];
  const cards = [...view.drafts, ...view.pinned, ...view.active, ...view.working, ...view.snoozed, ...view.parked];
  for (const row of cards.flatMap(rowsInTree)) {
    if (!row.matched) continue;
    const machine = machines.find((entry) => entry.id === row.machine);
    const summary = summaryOf(row.machine);
    if (machine === undefined || summary === null || row.session.source === undefined) continue;
    candidates.push({ machine, session: row.session.source, capabilities: summary.capabilities });
  }
  return longestWaitFirst(candidates);
}

/**
 * The waiting sessions of the one list of every computer (`everyComputerSessions`), each with its own computer and
 * capabilities, the one waiting longest first across computers.
 */
export function mergedTriageWaits<M extends { id: string }>(
  sessions: readonly SessionOrigin[],
  machines: readonly M[],
): TriageWait<M>[] {
  const candidates: TriageWait<M>[] = [];
  for (const { machineId, session, capabilities } of sessions) {
    const machine = machines.find((entry) => entry.id === machineId);
    if (machine !== undefined) candidates.push({ machine, session, capabilities });
  }
  return longestWaitFirst(candidates);
}

/** The last wait of a session the Inbox had a ping for, by computer and session (`waitSignature`). */
const inboxWaits = new Map<string, string>();

/**
 * The waits the Inbox does not speak for: of `waits`, those of a session with no ping in it, open or snoozed, in a
 * project that is neither muted nor left out of it. What a coordinator's thread needs is in its coordinator's Inbox.
 * What stays needs a written reply, or its computer's Ghostex has no Inbox. A wait the Inbox once had stays the Inbox's:
 * an answer given there waits out its Undo while the session still says that it waits.
 */
export function withoutInbox<M extends { id: string }>(
  waits: readonly TriageWait<M>[],
  inbox: InboxList,
): TriageWait<M>[] {
  return waits.filter(({ machine, session, capabilities }) => {
    if (isCoordinatorWorker(session) && inbox.machines.includes(machine.id)) return false;
    const project = inbox.projects.find(
      (entry) => entry.machineId === machine.id && entry.projectId === session.projectId,
    );
    const key = `${machine.id}:${session.sessionId}`;
    // Its answer is on its way, while the session can still say that it waits.
    if (project?.muted === true || project?.leftOut === true || inbox.answered.has(key)) return false;
    const signature = waitSignature(session, capabilities);
    const held = [...(project?.pings ?? []), ...(project?.snoozed ?? [])];
    if (held.some(({ sessionId }) => sessionId === session.sessionId)) {
      inboxWaits.set(key, signature);
      return false;
    }
    return inboxWaits.get(key) !== signature;
  });
}

/**
 * What the computer says about a session's wait: another one counts as something new. The attention's kind is part of
 * it: the computer keeps the attention's id when a wait for the user turns into a finished turn (its question answered,
 * the turn done).
 */
export function waitSignature(session: GhostexSession, capabilities: GhostexSummaryCapabilities): string {
  return [
    session.attentionEventId || session.attentionEnteredAt,
    session.attentionKind,
    session.activity,
    session.awaitingApproval,
    hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer),
  ].join('|');
}
