/**
 * What the search's preview shows of a chat: the found message with a few around it, or its last ones when the chat
 * was found by its name (`/api/readChatPreview`, server/src/chat_search/preview.rs). It reads the computer's chat index,
 * so nothing is opened, woken or brought back.
 */

import { sessionChatRpc } from '../chat/rust/transport';
import type { MachineRecord } from '../machines/store';
import { isOlderComputer, timeOf } from './names';
import type { ChatTarget } from './rows';

const READ_TIMEOUT_MS = 15_000;

export type PreviewMessage = { id: string; fromUser: boolean; at: number; text: string; found: boolean };

export type ChatPreview =
  | { state: 'messages'; messages: readonly PreviewMessage[]; earlier: boolean; later: boolean }
  /** Its computer cannot show messages here yet. */
  | { state: 'old' }
  | { state: 'failed' };

function messageOf(entry: unknown): PreviewMessage[] {
  const row = (entry ?? {}) as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.text !== 'string' || row.text.trim().length === 0) return [];
  return [
    { id: row.id, fromUser: row.role === 'user', at: timeOf(row.atMs), text: row.text, found: row.found === true },
  ];
}

export async function readChatPreview(machine: MachineRecord, { chat, find }: ChatTarget): Promise<ChatPreview> {
  if (await isOlderComputer(machine)) return { state: 'old' };
  const { projectId, sessionId } = 'open' in chat ? chat.open : chat.closed;
  const params = { projectId, sessionId, messageId: find?.messageId ?? '', query: find?.query ?? '' };
  const answer = await sessionChatRpc(machine, 'readChatPreview', params, READ_TIMEOUT_MS);
  if (answer.error !== null) return { state: 'failed' };
  const result = (answer.result ?? {}) as { messages?: unknown; earlier?: unknown; later?: unknown };
  return {
    state: 'messages',
    messages: Array.isArray(result.messages) ? result.messages.flatMap(messageOf) : [],
    earlier: result.earlier === true,
    later: result.later === true,
  };
}
