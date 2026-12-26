/**
 * Agent events: what the computer reported (`HostEvent`), the session it belongs to as the phone's
 * session list knows it (`SessionFacts`), and the event the phone notifies about (`AttentionEvent`).
 *
 * The events that notify: finished, waiting for approval, has a question, waiting for you, ended
 * with an error. Nothing else notifies: no session start or end, no "agent runs", no user abort. Those reach the
 * phone only as summary changes, never as one of the notifying host kinds. A message the computer could not send
 * (`sendFailed`) is a row of the attention list only, as on the desktop, which shows no banner and plays no sound for
 * it.
 *
 * Top-level sessions only: an event notifies only when its session is in that computer's session list, the sessions
 * the user sees. Coordinator threads are listed sessions and notify; the host drops true subagents before they reach
 * its feed or summary, so a subagent event that ever arrived would name no listed session.
 * Kept free of React Native so it is testable under `bun test`.
 */

import {
  hasQuestion,
  resolveAgentIconId,
  sessionAgentName,
  type AgentIconId,
  type GhostexMobileSummary,
} from '../contract/mobileSummary';
import { attentionAlerts } from './attentionAlerts';
import { isSessionlessRow, type FeedRow } from './feedContract';
import type { PushScreenTarget, ScreenTarget } from './screenTarget';

export type AttentionKind = 'finished' | 'approval' | 'question' | 'waiting' | 'failed';

/**
 * The host kinds that can notify. An Expo push message names its event
 * with the same three values, so a push and a feed row of one event map through the same code.
 */
export const HOST_EVENT_KINDS = ['finished', 'needsInput', 'failed'] as const;

export type HostEventKind = (typeof HOST_EVENT_KINDS)[number];

/** One event the computer reported, from a feed row (and, with push, from a push message's data). */
export type HostEvent = {
  machineId: string;
  sessionId: string;
  /** Any host kind; only `HostEventKind` values can notify. */
  kind: string;
  /**
   * The feed row id. With push, a push carries it as `data.notificationId` (the identity contract in
   * `eventIdentity.ts`); '' when the source has none.
   */
  eventId: string;
  /** ISO time of the event. */
  occurredAt: string;
  /** The feed row reports an open approval or permission card (`awaitingApproval`); absent otherwise. */
  awaitingApproval?: boolean;
  /** Coordinator-owned `needsInput` row fired directly from a worker question in Inbox (`coordinatorAsk`). */
  coordinatorAsk?: boolean;
  /** The line of the Inbox a tap opens (`FeedRow.inboxItem`). */
  inboxItem?: string;
  /** The session a tap opens when it differs from `sessionId` (a worker's approval opens its coordinator). */
  openSessionId?: string;
  /** Optional waiting-window target carried from the feed row or push payload. */
  screenTarget?: PushScreenTarget | ScreenTarget;
};

/** What the phone's session list says about the event's session. */
export type SessionFacts = {
  projectId: string;
  /** The agent's name as the session list shows it (the launcher's name, else the session's agent). */
  agentLabel: string;
  agentIconId: AgentIconId;
  projectName: string;
  /** The session's title in the list ('' when it has none). */
  title: string;
  /** An approval or permission card waits for the user (takes precedence over questions and plain waits). */
  awaitingApproval?: boolean;
  /** Questions the agent waits on that the computer counts (Codex questions and question forms). */
  pendingQuestionCount: number;
  /**
   * An open question card waits for an answer; false also when the computer's summary does not announce the field
   * (`capabilities.awaitingAnswer`), so it is read only where the computer sends it.
   */
  awaitingAnswer: boolean;
  /** The session's current attention event (`attention.eventId`); '' outside attention or from an older computer. */
  attentionId: string;
  /** A finished turn of this session alerts under Needs you only (`attentionAlerts`); unknown alerts as before. */
  finishedNeedsYou?: boolean;
  /** When that attention began (`attention.enteredAt`, ISO); '' outside attention or when the computer omits it. */
  attentionEnteredAt: string;
  /**
   * A thread under a coordinator (a worker): its finished turns, questions and errors follow the Workers choice
   * (CDXC:Notifications 2026-11-14 in server/src/worker_alerts.rs).
   */
  worker?: boolean;
};

/** The normalised event: event kind plus session identity and names, no text. */
export type AttentionEvent = {
  eventId: string;
  kind: AttentionKind;
  hostKind: HostEventKind;
  machineId: string;
  projectId: string;
  sessionId: string;
  agentName: string;
  projectName: string;
  /** The session's title as the computer's session list has it ('' when it has none). */
  sessionTitle: string;
  occurredAt: string;
  /** A worker's own news (its finished turn, question or error, not an approval or a plain wait): Workers decides. */
  worker?: boolean;
  /** The session a tap opens when it differs from `sessionId` (a worker's approval opens its coordinator). */
  openSessionId?: string;
  /** The line of the Inbox a tap opens (`FeedRow.inboxItem`). */
  inboxItem?: string;
  /** Optional waiting-window target for landing on the fresh snapshot viewer. */
  screenTarget?: PushScreenTarget | ScreenTarget;
};

/** The session as the computer's session list has it, or undefined when it does not list it. */
export function sessionFacts(
  summary: GhostexMobileSummary | null | undefined,
  sessionId: string,
): SessionFacts | undefined {
  const session = summary?.sessions.find((entry) => entry.sessionId === sessionId);
  if (summary === null || summary === undefined || session === undefined) return undefined;
  const agentLabel = sessionAgentName(session, summary.agents);
  return {
    projectId: session.projectId,
    agentLabel,
    agentIconId: resolveAgentIconId(
      session.agentIcon,
      session.agentName.length > 0 ? session.agentName : session.agent,
    ),
    projectName: session.projectName,
    title: session.displayTitle,
    awaitingApproval: session.awaitingApproval,
    pendingQuestionCount: session.pendingQuestionCount,
    awaitingAnswer: summary.capabilities.awaitingAnswer && session.awaitingAnswer,
    attentionId: session.attentionEventId,
    attentionEnteredAt: session.attentionEnteredAt,
    finishedNeedsYou: attentionAlerts('needsYou', { ...session, attentionKind: 'finished' }),
    worker: session.coordinatorSessionId.trim().length > 0,
  };
}

/**
 * A feed row as a host event; account rows are no agent events and give none, and neither does a row that arrives
 * already read: the computer writes a row read when its alert rule keeps it quiet (a coordinator's thread finishing,
 * CDXC:Notifications 2026-11-08 in packages/gx-core/src/alert_rule.rs), and a row read before it reached the phone
 * was seen already.
 */
export function hostEventFromFeedRow(machineId: string, row: FeedRow): HostEvent | null {
  if (isSessionlessRow(row) || row.read) return null;
  return {
    machineId,
    sessionId: row.sessionId,
    kind: row.kind,
    eventId: row.id,
    occurredAt: row.createdAt,
    ...(row.awaitingApproval === true ? { awaitingApproval: true } : {}),
    ...(row.coordinatorAsk === true ? { coordinatorAsk: true } : {}),
    ...(row.inboxItem !== undefined ? { inboxItem: row.inboxItem } : {}),
    ...(row.openSessionId !== undefined && row.openSessionId.length > 0 ? { openSessionId: row.openSessionId } : {}),
    ...(row.screenTarget !== undefined ? { screenTarget: row.screenTarget } : {}),
  };
}

/**
 * The event to notify about, or null when this event never notifies. A needs-input event is, in this order, an
 * approval (the row or the session list reports an open approval card), a question (the session list shows a pending
 * question, `hasQuestion`) or a plain wait, as the computer files it (CDXC:Notifications 2026-12-02 in
 * server/src/push/events.rs, `classify_needs_input`).
 */
export function mapEvent(event: HostEvent, facts: SessionFacts | undefined): AttentionEvent | null {
  if (facts === undefined) return null;
  let kind: AttentionKind;
  if (event.kind === 'finished') kind = 'finished';
  else if (event.kind === 'failed') kind = 'failed';
  else if (event.kind === 'needsInput') {
    if (event.awaitingApproval === true || facts.awaitingApproval === true) kind = 'approval';
    else if (event.coordinatorAsk === true || hasQuestion(facts.pendingQuestionCount, facts.awaitingAnswer)) kind = 'question';
    else kind = 'waiting';
  } else return null;
  return {
    eventId: event.eventId,
    kind,
    hostKind: event.kind,
    machineId: event.machineId,
    projectId: facts.projectId,
    sessionId: event.sessionId,
    agentName: facts.agentLabel,
    projectName: facts.projectName,
    sessionTitle: facts.title,
    occurredAt: event.occurredAt,
    ...(facts.worker === true && kind !== 'waiting' && kind !== 'approval' ? { worker: true } : {}),
    ...(event.openSessionId !== undefined && event.openSessionId.length > 0
      ? { openSessionId: event.openSessionId }
      : {}),
    ...(event.inboxItem !== undefined ? { inboxItem: event.inboxItem } : {}),
    ...(event.screenTarget !== undefined ? { screenTarget: event.screenTarget } : {}),
  };
}
