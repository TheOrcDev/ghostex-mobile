/**
 * An answer given in an open chat: its item leaves the Inbox in the same moment (`gone.ts`), as the chat's own list of
 * what needs the reader (gx-chat-core `extras/inbox_catch_up/items.rs`, whose ids these are) no longer has it. Imported
 * by the Sessions screen's card, for its effect.
 */

import type { ChatDocument } from '../chat/rust/document';
import { onRustChatHostStarted, type RustChatHost } from '../chat/rust/host';
import { noteInChat } from './store';

/** How long after a tap in the chat an item that leaves it counts as answered there, not by a reload. */
const ACTED_MS = 15_000;

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {});
const rows = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fields) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** What the chat still asks or shows as finished, by the ids the Inbox has for it; one being sent is out already. */
export function openInChat(document: Pick<ChatDocument, 'workDock' | 'prompt'>): Set<string> {
  const dock = fields(document.workDock);
  const open = new Set<string>();
  for (const row of rows(dock.rows)) if (row.busy !== true && row.settled !== true) open.add(text(row.key));
  for (const row of rows(fields(dock.statuses).rows)) open.add(text(row.pageId) || text(row.key));
  const prompt = fields(document.prompt);
  const [question] = rows(prompt.questions);
  if (question !== undefined) {
    open.add(`question-card:${text(prompt.toolUseId) || text(question.question).trim() || text(question.header)}`);
  }
  return open;
}

const followed = new WeakSet<RustChatHost>();

onRustChatHostStarted((machineId, host) => {
  const [, , sessionId, box] = JSON.parse(host.retainedKey) as (string | undefined)[];
  if (sessionId === undefined || box !== undefined || followed.has(host)) return;
  followed.add(host);
  let dock: unknown;
  let prompt: unknown;
  let open: Set<string> | null = null;
  host.subscribe(() => {
    const { document } = host.getState();
    if (document === null) {
      open = null;
      return;
    }
    if (open !== null && document.workDock === dock && document.prompt === prompt) return;
    ({ workDock: dock, prompt } = document);
    const before = open;
    open = openInChat(document);
    if (before === null) return;
    for (const id of open) if (!before.has(id)) noteInChat(machineId, sessionId, id, true);
    if (Date.now() - host.actedAt > ACTED_MS) return;
    for (const id of before) if (!open.has(id)) noteInChat(machineId, sessionId, id, false);
  });
});
