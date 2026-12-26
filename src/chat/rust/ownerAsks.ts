/**
 * The answer pressed in a chat's Inbox to what only the user may allow (gx-chat-core `extras/owner_asks.rs`), given
 * as the Approvals screen's buttons give it. The desktop's is apps/desktop/src/app/owner_security/chat_asks.rs.
 */

import { showToast } from '../../components/common/appToast';
import { giveOwnerAnswer } from '../../inbox/approvals';
import { InboxCopy } from '../../copy';
import type { MachineConnectionTarget } from '../../machines/credentials';
import type { ApprovalRequest } from '../../security/approvalPayload';

/** Done once its computer has answered; an answer that was not taken says why, and can be given again. */
export async function answerOwnerAsk(
  machine: MachineConnectionTarget,
  fields: Record<string, unknown>,
): Promise<{ id: string; taken: boolean }> {
  // The core hands over the request as its computer sent it.
  const request = fields.request as ApprovalRequest;
  try {
    await giveOwnerAnswer(machine, request, {
      approve: fields.approve === true,
      ...(typeof fields.choice === 'string' ? { choice: fields.choice } : {}),
    });
  } catch (failure) {
    showToast(failure instanceof Error ? failure.message : String(failure), {
      error: true,
      title: InboxCopy.answerNotSent,
    });
    return { id: request.id, taken: false };
  }
  return { id: request.id, taken: true };
}
