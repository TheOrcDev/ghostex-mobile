/**
 * Short-lived in-memory signal for opening the first open Needs you question's details sheet
 * when the user taps a phone notification (`deepLinks.ts` -> `WorkCards.tsx`).
 *
 * CDXC:Coordinators 2026-11-24 DECISION (ask-details-page, Q3):
 * Tapping a Needs you notification on the phone opens the session's chat view and slides up the
 * question's full details sheet instead of dropping the user at the bottom of the chat.
 */

const PENDING_TTL_MS = 8_000;

let pending: { sessionKey: string; item: string | null; at: number } | null = null;
let aimed: { sessionKey: string; item: string | null; at: number } | null = null;
const listeners = new Set<() => void>();

/** The next open of this session is for one of its asks (a tap on it in the Inbox), not the first open one; null opens
 * the chat with no ask's details (`inbox/tour.ts` starts Catch up over it). */
export function aimAskDetails(sessionKey: string, item: string | null): void {
  aimed = { sessionKey, item, at: Date.now() };
}

export function requestOpenAskDetails(sessionKey: string): void {
  if (sessionKey.length === 0) return;
  const aim = aimed !== null && aimed.sessionKey === sessionKey && Date.now() - aimed.at <= PENDING_TTL_MS;
  const item = aim ? (aimed?.item ?? null) : null;
  aimed = null;
  if (aim && item === null) return;
  pending = { sessionKey, item, at: Date.now() };
  for (const listener of listeners) listener();
}

export function subscribeOpenAskDetails(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hasPendingAskDetails(sessionKey: string): boolean {
  if (pending === null) return false;
  if (Date.now() - pending.at > PENDING_TTL_MS) {
    pending = null;
    return false;
  }
  return pending.sessionKey === sessionKey;
}

/** The ask the pending request names, or null for the first open one. */
export function pendingAskItem(): string | null {
  return pending?.item ?? null;
}

export function consumePendingAskDetails(sessionKey: string): boolean {
  if (!hasPendingAskDetails(sessionKey)) return false;
  pending = null;
  return true;
}
