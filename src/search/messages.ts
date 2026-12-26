/**
 * What was said in the chats: each computer's own chat index answers (`/api/searchChats`, server/src/chat_search/). A
 * computer from before the search (one without names for names.ts) answers through `ghostex previous-sessions
 * --chat-search` instead, with the closed chats it found.
 */

import { sessionChatRpc } from '../chat/rust/transport';
import type { MachineRecord } from '../machines/store';
import { searchClosedSessions } from '../sessions/closedSessions';
import type { ChatMatch } from '../sessions/sessionSearch';
import { closedChats, isOlderComputer, timeOf, type ClosedChat } from './names';

const SEARCH_TIMEOUT_MS = 20_000;
/** Chats with matching messages asked of each computer, the most gxserver answers. */
const MESSAGE_HITS = 50;

export type MessageHit = {
  projectId: string;
  sessionId: string;
  /** '' from a computer that does not name it. */
  messageId: string;
  at: number;
  fromUser: boolean;
  snippet: string;
  quality: number;
};

export type ComputerMessages = {
  hits: readonly MessageHit[];
  /** The closed chats an older computer found, by name or by their words; null when the phone holds their names. */
  closed: readonly ClosedChat[] | null;
  /** Chats read so far and in all, while the computer's index is still being built. */
  building: { checked: number; total: number } | null;
};

function hitOf(entry: unknown): MessageHit[] {
  if (typeof entry !== 'object' || entry === null) return [];
  const row = entry as Record<string, unknown>;
  const word = (key: string): string => (typeof row[key] === 'string' ? row[key] : '');
  if (word('sessionId').length === 0 || word('snippet').length === 0) return [];
  return [
    {
      projectId: word('projectId'),
      sessionId: word('sessionId'),
      messageId: word('messageId'),
      at: timeOf(row.messageAtMs),
      fromUser: word('source') === 'user',
      snippet: word('snippet'),
      quality: typeof row.quality === 'number' ? row.quality : 0,
    },
  ];
}

function hitOfMatch(match: ChatMatch): MessageHit {
  return {
    projectId: match.projectId,
    sessionId: match.sessionId,
    messageId: '',
    at: 0,
    fromUser: match.source === 'user',
    snippet: match.snippet,
    quality: match.quality,
  };
}

async function searchOlder(machine: MachineRecord, query: string): Promise<ComputerMessages> {
  const found = await searchClosedSessions(machine, query, Date.now());
  const sessions = found.sessions.filter((session) => session.agentIcon !== 'browser');
  const matches = [...sessions.flatMap((session) => session.chatMatch ?? []), ...found.chatMatches];
  const seen = new Set<string>();
  const hits = matches.filter((match) => {
    const key = `${match.projectId}\u0000${match.sessionId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { hits: hits.map(hitOfMatch), closed: closedChats(sessions), building: null };
}

/** Throws when the computer does not answer. */
export async function searchMessages(machine: MachineRecord, query: string): Promise<ComputerMessages> {
  if (await isOlderComputer(machine)) return searchOlder(machine, query);
  const answer = await sessionChatRpc(machine, 'searchChats', { query, limit: MESSAGE_HITS }, SEARCH_TIMEOUT_MS);
  if (answer.error !== null) throw new Error(answer.error.message);
  const result = (answer.result ?? {}) as { results?: unknown; index?: Record<string, unknown> };
  const count = (key: string): number => (typeof result.index?.[key] === 'number' ? result.index[key] : 0);
  return {
    hits: Array.isArray(result.results) ? result.results.flatMap(hitOf) : [],
    closed: null,
    building:
      result.index?.ready === false && count('totalSessions') > 0
        ? { checked: count('checkedSessions'), total: count('totalSessions') }
        : null,
  };
}
