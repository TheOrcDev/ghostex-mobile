/**
 * A secret request answered in Catch up through the Inbox of every project (`screens/inbox/SecretFoot.tsx`).
 *
 * The value goes once, straight to the gxserver of the chat that asked, as the card in that chat sends it, and never
 * through `updateInbox`: that holds an answer for its Undo and reads chats around it, and a value has no business in
 * either. Over SSH alone it is refused (`rust/transport.ts` `linkOnlyButton`), as it is there.
 *
 * CDXC:Secrets 2026-12-25 SEE-ALSO: the desktop's twin is apps/desktop/src/app/gx_store/inbox/secret.rs in the main repo.
 */

import { sessionChatRpc } from '../chat/rust/transport';
import { InboxCopy } from '../copy';
import { enabledMachines, useMachinesStore } from '../machines/store';
import { inboxItemKey, type InboxItem } from './list';
import type { InboxRunProject } from './run';
import { changeInboxRun } from './runStore';
import { refreshInbox } from './store';

export type SecretAnswer =
  | { type: 'save'; secret: string; keep?: string }
  | { type: 'decline' }
  /** Words to the agent that asked: the request stays open. */
  | { type: 'reply'; text: string };

/** Why it did not go through, or null when it did. */
export async function answerInboxSecret(
  project: InboxRunProject,
  item: InboxItem,
  answer: SecretAnswer,
): Promise<string | null> {
  const { machineId, projectId } = project;
  const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === machineId);
  if (machine === undefined || item.secret === null) return InboxCopy.unreachable;
  const { error } = await sessionChatRpc(machine, 'answerSecretRequest', {
    projectId,
    sessionId: item.sessionId,
    requestId: item.secret.requestId,
    answer,
  });
  if (error === null || error === undefined) {
    if (answer.type !== 'reply') changeInboxRun((run) => run.secretSettled(inboxItemKey(machineId, item)));
    void refreshInbox(machineId, true);
    return null;
  }
  void refreshInbox(machineId, true);
  return error.message || InboxCopy.unreachable;
}
