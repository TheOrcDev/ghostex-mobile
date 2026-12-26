/**
 * The relayed approval cards a coordinator's chat document carries (`relayedApprovals`, gx-chat-core
 * `extras/relayed_approvals.rs`), read without React so the transcript, the board and the pill
 * sheet agree on which card goes where. Drawn by `RelayedApprovalCard.tsx`.
 */

import type { ChatDocument } from '../../rust/document';
import { arr, isTrue, obj, str, type JsonRecord } from './json';

/** The relayed cards in the document, open ones first. */
export function relayedCards(document: ChatDocument | null): JsonRecord[] {
  return arr(document?.relayedApprovals)
    .map(obj)
    .filter((card): card is JsonRecord => card !== null && str(card, 'key').length > 0);
}

/**
 * The open card of the thread `sessionId`, which its board row and its Needs you row answer, when it
 * has buttons: a card with none (one from an older computer) leaves the row its Open. OMP's approval left to its
 * terminal has one, Open terminal.
 */
export function openRelayedCardForThread(document: ChatDocument | null, sessionId: string): JsonRecord | null {
  if (sessionId.length === 0) return null;
  return (
    relayedCards(document).find(
      (card) => isTrue(card, 'open') && str(card, 'sessionId') === sessionId && arr(card.choices).length > 0,
    ) ?? null
  );
}

/** The Inbox's notice of what the thread `sessionId` waits on (`title`, `open`): null when it waits on none, or an older chat core sends none. */
export function noticeOfThread(document: ChatDocument | null, sessionId: string): JsonRecord | null {
  if (sessionId.trim().length === 0) return null;
  const row = arr(obj(document?.workDock)?.rows)
    .map(obj)
    .find((entry) => obj(obj(entry?.notice)?.open) !== null && str(obj(entry?.open), 'sessionId') === sessionId);
  return obj(row?.notice);
}

/** The Inbox's notice of an open card (`title`, `open`), or null while the Inbox has no row for it. */
export function noticeOfCard(document: ChatDocument | null, card: JsonRecord): JsonRecord | null {
  const row = arr(obj(document?.workDock)?.rows)
    .map(obj)
    .find((entry) => obj(obj(entry?.notice)?.open) !== null && str(entry, 'card') === str(card, 'key'));
  return obj(row?.notice);
}

/** Each card by the report row it is drawn under (`anchorId`), open or ended. */
export function relayedByReport(document: ChatDocument | null): { [messageId: string]: JsonRecord } {
  const byReport: { [messageId: string]: JsonRecord } = {};
  for (const card of relayedCards(document)) {
    const anchor = str(card, 'anchorId');
    if (anchor.length > 0 && byReport[anchor] === undefined) byReport[anchor] = card;
  }
  return byReport;
}

/**
 * The Approvals sheet's detail under its title: how many threads wait for the user, in the desktop
 * menu's words (`relayed_approval.rs`, "1 thread waiting for you").
 */
export function approvalsWaitingLine(document: ChatDocument | null): string {
  const count = relayedCards(document).filter((card) => isTrue(card, 'open')).length;
  return `${count} ${count === 1 ? 'thread' : 'threads'} waiting for you`;
}
