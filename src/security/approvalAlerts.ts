/**
 * The live card for a computer's approval request (`ApprovalAlerts.tsx`): gxserver announces each
 * request made, approved, denied or expired as `approvalRequestsChanged` on the socket the phone
 * keeps open per computer for its notification feed (`notifications/feedStream.ts`).
 *
 * CDXC:Security 2026-11-20 FIX:
 * The user pasted M7-Desktop's computer code on m7-arch and no device showed an Approve: the phone
 * listed the waiting request only on Settings > M7-Desktop > Approvals, which nothing pointed at. The
 * user (11.12.0): "The phone shows a live card/notification when a connected computer's approval
 * request comes in (not only on the computer's Approvals page)." A request made on a computer this
 * phone keeps a feed socket with shows as a card naming the computer and the plain question, with
 * Open (that computer's Approvals, where the phone approves it as before) and Hide; it goes when the
 * request is answered anywhere or lapses. A gxserver from before 11.12.0 doesn't pass these on that
 * socket, so its requests stay on the Approvals page only.
 *
 * CDXC:Security 2026-12-03 FIX:
 * A new Linux computer asked to link its agents with an existing one ("Let … link its agents with …?") and the
 * phone offered no Approve: the card came only from a `requested` frame on a socket the phone opens while it is in
 * front, so a request made while the phone was locked, in the background or reconnecting never showed, and nothing
 * pushes a waiting request. Each time that socket opens (the app opened or back in front, a reconnect, the computer
 * restarted) the phone now reads the computer's waiting requests and shows a card for each (`catchUpApprovalAlerts`,
 * called from `notifications/feedStore.ts`). The card still only opens the Approvals page; approving stays there, by
 * the user's own tap, with Face ID when the computer requires it and `understands: serverLink` (`approvals.ts`).
 * A request answered, lapsed or hidden here is remembered for a while, so a catch-up read that crossed its frame
 * doesn't bring its card back.
 */
import { create } from 'zustand';

import { AUTOPILOT_HELD_STEP, MESH_CHANGE, type ApprovalRequest } from './approvalPayload';

/** `shownAtMs`: when this phone added the card (its own clock), which a catch-up read compares with its own start. */
export type ApprovalAlert = { machineId: string; request: ApprovalRequest; shownAtMs?: number };

type AlertsState = { alerts: ApprovalAlert[] };

export const useApprovalAlerts = create<AlertsState>(() => ({ alerts: [] }));

function isRequest(value: unknown): value is ApprovalRequest {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Partial<ApprovalRequest>;
  // Only a computer answers those.
  if (request.action === MESH_CHANGE) return false;
  // Nothing waits for the answer: it stands first in the Inbox instead.
  if (request.action === AUTOPILOT_HELD_STEP) return false;
  return typeof request.id === 'string' && typeof request.action === 'string' && typeof request.summary === 'string';
}

/** At most this many cards are kept; the oldest go first. */
const MAX_ALERTS = 20;

function lapsed(alert: ApprovalAlert, now: number): boolean {
  return alert.request.expiresAtMs > 0 && alert.request.expiresAtMs <= now;
}

/** How long a request answered, lapsed or hidden here keeps its card from coming back (longer than a request waits). */
const SETTLED_KEEP_MS = 60 * 60 * 1000;

/** Requests this phone shows no card for any more, by `machineId` and id, with when that was decided here. */
const settled = new Map<string, number>();

function settledKey(machineId: string, requestId: string): string {
  return `${machineId}\u0000${requestId}`;
}

function settle(machineId: string, requestId: string, now: number): void {
  for (const [key, at] of settled) {
    if (at + SETTLED_KEEP_MS <= now) settled.delete(key);
  }
  settled.set(settledKey(machineId, requestId), now);
}

/** A frame from `machineId`'s feed socket: `approvalRequestsChanged` adds or drops its card. */
export function noteApprovalFrame(machineId: string, frame: { change?: unknown; request?: unknown }): void {
  if (!isRequest(frame.request)) return;
  const request = frame.request;
  const now = Date.now();
  const requested = frame.change === 'requested';
  if (!requested) settle(machineId, request.id, now);
  useApprovalAlerts.setState((state) => {
    const others = state.alerts.filter(
      (alert) => !(alert.machineId === machineId && alert.request.id === request.id) && !lapsed(alert, now),
    );
    const next = requested ? [...others, { machineId, request, shownAtMs: now }] : others;
    return { alerts: next.slice(-MAX_ALERTS) };
  });
}

/**
 * `machineId`'s waiting requests as its `/api/listApprovalRequests` answered them, read from `askedAtMs` on (this
 * phone's clock) as its feed socket opened: a card for each one not yet shown, and the cards of this computer shown
 * before that read that it no longer lists go (answered or lapsed while the phone was away). A card a frame added
 * during the read stays, and a request answered, lapsed or hidden here doesn't come back.
 */
export function catchUpApprovalAlerts(machineId: string, pending: readonly unknown[], askedAtMs: number): void {
  const now = Date.now();
  const waiting = pending.filter(
    (request): request is ApprovalRequest =>
      isRequest(request) &&
      (request.status === undefined || request.status === 'pending') &&
      !settled.has(settledKey(machineId, request.id)) &&
      !(request.expiresAtMs > 0 && request.expiresAtMs <= now),
  );
  const listed = new Set(waiting.map((request) => request.id));
  useApprovalAlerts.setState((state) => {
    const kept = state.alerts.filter(
      (alert) =>
        !lapsed(alert, now) &&
        (alert.machineId !== machineId || listed.has(alert.request.id) || (alert.shownAtMs ?? 0) >= askedAtMs),
    );
    const shown = new Set(kept.filter((alert) => alert.machineId === machineId).map((alert) => alert.request.id));
    const added = waiting
      .filter((request) => !shown.has(request.id))
      .map((request) => ({ machineId, request, shownAtMs: now }));
    return { alerts: [...kept, ...added].slice(-MAX_ALERTS) };
  });
}

/** Drops the cards whose request lapsed (one whose answer this phone missed, the socket away). */
export function pruneLapsedApprovalAlerts(now: number = Date.now()): void {
  const { alerts } = useApprovalAlerts.getState();
  if (alerts.some((alert) => lapsed(alert, now))) {
    useApprovalAlerts.setState({ alerts: alerts.filter((alert) => !lapsed(alert, now)) });
  }
}

/** Hide (or Open): the card goes; the request still waits on the computer's Approvals page. */
export function dismissApprovalAlert(machineId: string, requestId: string): void {
  settle(machineId, requestId, Date.now());
  useApprovalAlerts.setState((state) => ({
    alerts: state.alerts.filter((alert) => !(alert.machineId === machineId && alert.request.id === requestId)),
  }));
}
