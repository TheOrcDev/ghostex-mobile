/**
 * One item of a computer's Inbox opened from outside it: the tap of the alert about it (`item` of a session's link in
 * src/app/deepLinkHandler.ts).
 */

import { navigateWhenReady, navigationRef } from '../app/deepLinks';
import { inboxItemKey, itemsOf } from './list';
import { openInInboxRun } from './runStore';
import { currentInbox, refreshInbox } from './store';

/** How long the list is waited for before the chat opens instead. */
const LIST_WAIT_MS = 5000;

function keyOf(machineId: string, id: string): string | null {
  const key = (item: { sessionId: string }): string => inboxItemKey(machineId, { sessionId: item.sessionId, id });
  for (const project of currentInbox().shown) {
    if (project.machineId !== machineId) continue;
    const item = itemsOf(project).find((entry) => entry.id === id);
    if (item !== undefined) return key(item);
  }
  return null;
}

/** False when it is not in the list any more, or the list can't be read. */
export async function openInboxItem(machineId: string, id: string, current?: () => boolean): Promise<boolean> {
  let key = keyOf(machineId, id);
  if (key === null) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => (timer = setTimeout(resolve, LIST_WAIT_MS)));
    await Promise.race([refreshInbox(machineId, true), waited]);
    clearTimeout(timer);
    key = keyOf(machineId, id);
  }
  if (key === null) return false;
  const item = key;
  navigateWhenReady(() => {
    if (current?.() === false) return;
    openInInboxRun({ item });
    navigationRef.navigate('InboxCatchUp');
  });
  return true;
}
