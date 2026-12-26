/**
 * What the reader just answered, which the Inbox no longer shows: on its way to its computer, and for a while after,
 * as a list read then can still be from before it. Every way an item leaves (an answer, Approve, Seen, Dismiss, Snooze,
 * a reply, a sent Live page, an answer in its chat) goes through here. Free of React Native.
 *
 * CDXC:Inbox 2026-12-25 DECISION: User, of the Inbox card after a Live page was answered: "The page closed but it
 * didn't go to the next card except after 5 seconds... do optimistic update please!" An item leaves on the tap, and only
 * one that did not go through comes back, with a line that says what was not sent.
 */

/** An item, or a Live page whatever item it is about. */
export type Gone = {
  readonly machineId: string;
  /** Its chat, which has no card of its own meanwhile (`screens/triage/model.ts`); empty once that is over. */
  readonly sessionId: string;
  /** What it asked, and the refusal it already showed; null when that is not known (a page, a chat). */
  readonly asked: { readonly offer: string; readonly refused: string } | null;
  /** Null while it is on its way. */
  readonly taken: { readonly call: number; readonly until: number } | null;
  /** A Live page that was answered or marked seen, which gxserver takes only once: no list brings it back. */
  readonly final?: boolean;
  /** Answered in its chat, which shows it again when that did not go through. */
  readonly inChat: boolean;
};

/** How a list was asked for: its place among all calls, and when. */
export type Read = { readonly call: number; readonly at: number };
type Row = { readonly offer: string; readonly refused?: string; readonly busy?: boolean };

/**
 * How long after an answer was taken a list may still hold the item. A chat takes seconds to read an answer and its
 * computer up to 12 seconds to look at the chat again (server/src/inbox_list/watch.rs).
 */
export const SETTLES_MS = 20_000;

/** `call` is the newest one made: any list asked for up to now may be older than the answer. */
export function takenAt(gone: Gone, call: number, now: number, heldFor = 0): Gone {
  return { ...gone, taken: { call, until: now + heldFor + SETTLES_MS } };
}

/** Whether the item stays hidden after this list, which has it as `row` or not at all. */
export function staysGone({ taken, asked, final }: Gone, row: Row | undefined, read: Read): boolean {
  if (taken === null || read.call <= taken.call) return true;
  if (row !== undefined && asked !== null && row.busy !== true) {
    const refused = row.refused ?? '';
    // It asks something else now, or its computer says why the answer did not go through.
    if (row.offer !== asked.offer || (refused.length > 0 && refused !== asked.refused)) return false;
  }
  return read.at < taken.until || (final === true && row !== undefined);
}
