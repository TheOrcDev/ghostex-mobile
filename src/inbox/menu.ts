/**
 * An item's menu: the hold menu of its row in the Inbox, and its ⋯ while it is open in Catch up. Which rows there are
 * and in what order comes with the item (gx-chat-core `extras/inbox_menu.rs`), the same ones its row has in the chat.
 * The desktop's twin is `item_menu` in apps/desktop/src/app/native_inbox/menus.rs.
 */
import { InboxCopy } from '../copy';
import type { InboxItem, InboxMenuEntry } from './list';
import type { InboxMark } from './run';

/** What Catch up's bar does for the item on screen. */
const IN_BAR: ReadonlySet<string | null> = new Set(['approve', 'reply', 'snooze']);
/** What a Live page's own ⋯ has as well. */
const ON_PAGE: ReadonlySet<string | null> = new Set([
  'askForChanges',
  'copyReference',
  'shareLink',
  'openInBrowser',
  'more',
  'takeBack',
  'putBack',
]);

/** Leaves out a heading with nothing under it, and the only one there is. */
function headed(rows: InboxMenuEntry[]): InboxMenuEntry[] {
  const filled = rows.filter((row, at) => row.action !== null || (rows[at + 1]?.action ?? null) !== null);
  const several = filled.filter((row) => row.action === null && row.label.length > 0).length > 1;
  const kept = several ? filled : filled.filter((row) => row.action !== null || row.label.length === 0);
  // A line with nothing over it.
  return kept[0]?.action === null && kept[0].label.length === 0 ? kept.slice(1) : kept;
}

/** What only the computer's own menu of a page has: its web browser. */
const NOT_HERE: ReadonlySet<string | null> = new Set(['openInBrowser']);

/** The rows of a page's own menu this phone has: `shares` where the computer can make links. */
export function onThisPhone(rows: readonly InboxMenuEntry[], shares: boolean): InboxMenuEntry[] {
  return rows.filter(({ action }) => !NOT_HERE.has(action) && (shares || action !== 'shareLink'));
}

/** `onScreen` for the item open in Catch up; `gone` when it was answered somewhere else. */
export function inboxMenu(item: InboxItem, { onScreen, gone = false }: { onScreen: boolean; gone?: boolean }): InboxMenuEntry[] {
  if (item.menu !== null && !gone && !item.busy) {
    const seenInBar = item.review === null;
    return headed(
      item.menu.filter(
        ({ action }) =>
          !onScreen ||
          !(IN_BAR.has(action) || (action === 'seen' && seenInBar) || (item.page !== null && ON_PAGE.has(action))),
      ),
    );
  }
  const rows: InboxMenuEntry[] = [{ action: 'openChat', label: InboxCopy.showInChat }];
  if (gone || item.busy) return rows;
  if (!onScreen && item.review !== null && item.review.approve !== null) {
    rows.push({ action: 'approve', label: InboxCopy.approve });
  } else if (!onScreen && item.finished && item.read !== null) {
    rows.push({ action: 'seen', label: InboxCopy.read });
  }
  if (item.dismiss !== null) rows.push({ action: 'dismiss', label: item.dismiss.label });
  return rows;
}

/** What a row that settles the item does: its mark in Catch up, the words before its title in Undo, and its command. */
export function menuAnswer(
  action: string,
  { review }: InboxItem,
): { mark: InboxMark; label: string; command: (item: InboxItem) => unknown } | null {
  switch (action) {
    case 'approve':
      return { mark: 'approved', label: InboxCopy.approved, command: (item) => item.review?.approve };
    case 'markAnswered':
      return { mark: 'answered', label: InboxCopy.markedAnswered, command: (item) => item.markAnswered };
    case 'dismiss':
      return { mark: 'notNeeded', label: InboxCopy.dismissed, command: (item) => item.dismiss?.command };
    case 'seen':
      // Something to review that is put away is dismissed: nothing of it is approved.
      return review === null
        ? { mark: 'read', label: InboxCopy.read, command: (item) => item.read }
        : { mark: 'notNeeded', label: InboxCopy.dismissed, command: (item) => item.read };
    default:
      return null;
  }
}
