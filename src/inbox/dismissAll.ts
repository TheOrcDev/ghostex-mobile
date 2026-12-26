/**
 * Dismiss all pings in the Inbox of every project: of one project, or of all the projects shown. Each ping's own
 * Dismiss, behind one Undo (`takeMany.ts`); permissions and secrets stay, and the notice says how many and why.
 *
 * SEE-ALSO: the user's decision and the same rules in the main repo's
 * apps/desktop/src/app/gx_store/inbox/dismiss_all.rs and packages/gx-chat-core/src/extras/inbox_dismiss_all.rs.
 */

import { InboxCopy } from '../copy';
import { needsReply, type InboxItem, type InboxProject } from './list';
import { takeMany } from './takeMany';

type Stays = 'permission' | 'secret' | 'other';

/** Why a ping stays, by what it asks for; null for one that is dismissed. */
function stays({ kind, allows, dismiss }: InboxItem): Stays | null {
  if (kind === 'approval' || allows !== null) return 'permission';
  if (kind === 'secret') return 'secret';
  return dismiss === null ? 'other' : null;
}

export const canDismissAll = (projects: readonly InboxProject[]): boolean =>
  projects.some((project) => project.pings.some((item) => needsReply(item) && stays(item) === null));

/** The projects' pings leave the list now, and are dismissed once the Undo is over. */
export function dismissAllPings(projects: readonly InboxProject[]): void {
  const pings = projects.flatMap((project) => project.pings.filter(needsReply).map((item) => ({ project, item })));
  const going = pings.filter(({ item }) => stays(item) === null);
  const count = (why: Stays): number => pings.filter(({ item }) => stays(item) === why).length;
  takeMany(going, {
    command: (item) => (stays(item) === null ? item.dismiss?.command : null),
    words: InboxCopy.pingsDismissed(going.length, count('permission'), count('secret'), count('other')),
    failed: InboxCopy.pingsNotDismissed,
  });
}
