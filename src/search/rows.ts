/** A row of the search: what it shows and what a tap opens. */

import type { GhostexCustomSessionTags, GhostexSession } from '../contract/mobileSummary';
import { SearchCopy } from '../copy/search';
import type { InboxItem } from '../inbox/list';
import type { SettingsSearchResult } from '../screens/settings/search/settingsSearchIndex';
import type { ProjectFileHit } from '../sessions/projectFileSearch';
import { chatFindQuery, type ClosedSession, type SessionSearchRow } from '../sessions/sessionSearch';
import type { Ranges } from './match';

/** Where a found message is: the words to mark in its chat and, when its computer names it, the message. */
export type ChatFind = { query: string; messageId: string };

export type ChatTarget = {
  kind: 'chat';
  machineId: string;
  /** An open chat, or the closed one to bring back. */
  chat: { open: GhostexSession } | { closed: ClosedSession };
  /** Null for a chat found by its name. */
  find: ChatFind | null;
  tags: GhostexCustomSessionTags | undefined;
};

/** Everything a tap opens that is no chat (screens/sessions-screen/use-search-targets.ts). */
export type OtherTarget =
  | { kind: 'project'; machineId: string; projectId: string; title: string; closed: boolean }
  | { kind: 'inbox'; machineId: string; item: InboxItem }
  | { kind: 'page'; machineId: string; url: string }
  | { kind: 'setting'; result: SettingsSearchResult }
  | { kind: 'file'; file: ProjectFileHit }
  | { kind: 'bot'; machineId: string; botId: string; name: string; face: string; picture: string; color: string }
  | { kind: 'automation'; machineId: string; projectId: string; projectName: string }
  | { kind: 'prompt'; content: string };

export type SearchTarget = ChatTarget | OtherTarget;

/** The words of a message, whose they are, and where the typed words are in them. */
export type MessageLine = { who: string; text: string; hits: Ranges };

export type SearchRow = {
  key: string;
  title: string;
  titleHits: Ranges;
  /** Where it is: its project, its computer when there are several, its state. */
  detail: string;
  /** When it was last used, closed or written; 0 shows no time. */
  at: number;
  line: MessageLine | null;
  target: SearchTarget;
};

export function detailOf(parts: readonly string[]): string {
  return parts.filter((part) => part.length > 0).join(' · ');
}

/** Whether a tap can open the row: a closed chat whose folder or transcript is gone cannot come back. */
export function canOpen(row: SearchRow): boolean {
  return row.target.kind !== 'chat' || !('closed' in row.target.chat) || row.target.chat.closed.isRestorable;
}

/** A row of the lists of chats by day (sessionSearch.ts); `query` is what a project's History looks for. */
export function rowOfSession(row: SessionSearchRow, query: string, sayClosed: boolean): SearchRow {
  const find = chatFindQuery(query, row.chatLine);
  return {
    key: row.key,
    title: row.title,
    titleHits: row.titleHighlights,
    detail: detailOf([row.projectLabel, row.kind === 'closed' && sayClosed ? SearchCopy.closed : '']),
    at: row.timestamp,
    line:
      row.chatLine === null ? null : { who: row.chatLine.who, text: row.chatLine.text, hits: row.chatLine.highlights },
    target: {
      kind: 'chat',
      machineId: row.machineId,
      chat: row.kind === 'open' ? { open: row.session } : { closed: row.closed },
      find: find === null ? null : { query: find, messageId: '' },
      tags: row.customSessionTags,
    },
  };
}
