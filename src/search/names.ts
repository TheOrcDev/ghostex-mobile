/**
 * The names the search looks through that the phone's list of chats does not hold: closed chats, Live pages and
 * automations, one set per computer (`/api/readSearchNames`). They are kept between openings and filtered here on each
 * key press; a computer sends a list again only when it changed (`known`). A computer from before the search answers
 * with an error, and has no names here: its closed chats come from `previous-sessions` as before (messages.ts).
 *
 * CDXC:Sessions 2026-12-25 SEE-ALSO: server/src/search_names.rs in the main repo writes the rows read here by position;
 * packages/gx-core/src/quick_access/names.rs is the desktop's copy. The GBots it also lists are already in the phone's
 * summary, so they are left out here.
 */

import { create } from 'zustand';

import { sessionChatRpc } from '../chat/rust/transport';
import type { GhostexMobileSummary, GhostexSession } from '../contract/mobileSummary';
import { isLeftOutOfSearch, visibleSessions } from '../contract/mobileSummary';
import type { MachineRecord } from '../machines/store';
import { isDefaultSessionSearchTitle, sessionSearchTitle, type ClosedSession } from '../sessions/sessionSearch';
import { nameOf, type Name } from './match';

const READ_TIMEOUT_MS = 20_000;

export type ClosedChat = {
  closed: ClosedSession;
  title: Name;
  project: Name;
  at: number;
  /**
   * Found by its messages only: it has no name of its own yet, or a newer chat of the same project and name stands for
   * it in the list.
   */
  unlisted: boolean;
};
export type PageName = { id: string; title: Name; at: number };
export type AutomationName = { projectId: string; automationId: string; name: Name; enabled: boolean };

export type ComputerNames = {
  revisions: Readonly<Record<string, string>>;
  chats: readonly ClosedChat[];
  /** By `chatId`. */
  byId: ReadonlyMap<string, ClosedChat>;
  pages: readonly PageName[];
  automations: readonly AutomationName[];
  /** Where the computer serves its Live pages (`http://127.0.0.1:<port>/visual/`). */
  visualBase: string;
};

const NO_NAMES: ComputerNames = {
  revisions: {},
  chats: [],
  byId: new Map(),
  pages: [],
  automations: [],
  visualBase: '',
};

export function chatId(projectId: string, sessionId: string): string {
  return `${projectId}\u0000${sessionId}`;
}

const text = (row: unknown[], at: number): string => {
  const value = row[at];
  return typeof value === 'string' ? value : '';
};

export function timeOf(value: unknown): number {
  if (typeof value === 'number') return value;
  const parsed = typeof value === 'string' && value.length > 0 ? Date.parse(value) : 0;
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Closed chats as the search lists them, newest first in and out. */
export function closedChats(sessions: readonly ClosedSession[]): ClosedChat[] {
  const seen = new Set<string>();
  return sessions.map((closed) => {
    const shown = [closed.displayTitle, closed.primaryTitle, closed.title].find((value) => value.length > 0) ?? '';
    const title = nameOf(shown);
    const named = chatId(closed.projectId, title.folded);
    const unlisted = isDefaultSessionSearchTitle(title.text) || (!closed.externalSession && seen.has(named));
    if (!closed.externalSession) seen.add(named);
    return { closed, title, project: nameOf(closed.projectTitle), at: timeOf(closed.closedAt), unlisted };
  });
}

function closedSession(row: unknown[]): ClosedSession {
  const outside = typeof row[6] === 'number' ? row[6] : 0;
  const title = text(row, 2).trim();
  return {
    projectId: text(row, 0),
    sessionId: text(row, 1),
    projectTitle: text(row, 5),
    displayTitle: title,
    primaryTitle: title,
    terminalTitle: '',
    title,
    agentIcon: text(row, 4),
    agentName: '',
    sessionTag: text(row, 7),
    isFavorite: false,
    closedAt: text(row, 3),
    lastActiveAt: '',
    isRestorable: outside < 2,
    restoreUnavailableReason: '',
    externalSession: outside > 0,
    forkBranchCount: 0,
    chatMatch: null,
  };
}

/** Takes an answer; a list without rows is the one held. */
function received(held: ComputerNames, answer: Record<string, unknown>): ComputerNames {
  const revisions = { ...held.revisions };
  const rowsOf = (list: string): unknown[][] | null => {
    const sent = answer[list] as { revision?: unknown; rows?: unknown } | undefined;
    if (!Array.isArray(sent?.rows)) return null;
    revisions[list] = typeof sent.revision === 'string' ? sent.revision : '';
    return sent.rows.filter((row): row is unknown[] => Array.isArray(row));
  };
  const chatRows = rowsOf('chats');
  const pageRows = rowsOf('pages');
  const automationRows = rowsOf('automations');
  const chats = chatRows === null ? held.chats : closedChats(chatRows.map(closedSession));
  return {
    chats,
    byId:
      chatRows === null
        ? held.byId
        : new Map(chats.map((chat) => [chatId(chat.closed.projectId, chat.closed.sessionId), chat])),
    pages:
      pageRows?.map((row) => ({ id: text(row, 0), title: nameOf(text(row, 1)), at: timeOf(row[2]) })) ?? held.pages,
    automations:
      automationRows?.map((row) => ({
        projectId: text(row, 0),
        automationId: text(row, 1),
        name: nameOf(text(row, 2)),
        enabled: row[3] === 1,
      })) ?? held.automations,
    visualBase: typeof answer.visualBase === 'string' ? answer.visualBase : held.visualBase,
    revisions,
  };
}

export const useSearchNames = create<{ byMachine: Readonly<Record<string, ComputerNames>> }>()(() => ({
  byMachine: {},
}));

const reading = new Map<string, Promise<void>>();
/** Computers that answered without their names: a Ghostex from before the search. */
const older = new Set<string>();

async function read(machine: MachineRecord): Promise<void> {
  const held = useSearchNames.getState().byMachine[machine.id] ?? NO_NAMES;
  const answer = await sessionChatRpc(machine, 'readSearchNames', { known: held.revisions }, READ_TIMEOUT_MS);
  if (answer.error !== null || typeof answer.result !== 'object' || answer.result === null) {
    if (answer.error?.code !== 'unreachable') older.add(machine.id);
    return;
  }
  older.delete(machine.id);
  const next = received(held, answer.result as Record<string, unknown>);
  useSearchNames.setState((state) => ({ byMachine: { ...state.byMachine, [machine.id]: next } }));
}

/** Asks a computer for the names that changed since they were last read; one request at a time. */
export function refreshSearchNames(machine: MachineRecord): Promise<void> {
  const running = reading.get(machine.id);
  if (running !== undefined) return running;
  const started = read(machine).finally(() => reading.delete(machine.id));
  reading.set(machine.id, started);
  return started;
}

/** Whether a computer is asked for its closed chats as before the search (messages.ts); waits for its first answer. */
export async function isOlderComputer(machine: MachineRecord): Promise<boolean> {
  if (useSearchNames.getState().byMachine[machine.id] === undefined) await reading.get(machine.id);
  return older.has(machine.id);
}

export function knownOlderComputer(machine: MachineRecord): boolean {
  return older.has(machine.id);
}

export type OpenChat = {
  session: GhostexSession;
  id: string;
  title: Name;
  project: Name;
  at: number;
  unlisted: boolean;
};

const openChatsOf = new WeakMap<GhostexMobileSummary, readonly OpenChat[]>();

/** The chats a computer's list has open. Workers are never searched (`isLeftOutOfSearch`). */
export function openChats(summary: GhostexMobileSummary): readonly OpenChat[] {
  const known = openChatsOf.get(summary);
  if (known !== undefined) return known;
  const chats = visibleSessions(summary.sessions)
    .filter((session) => !isLeftOutOfSearch(session))
    .map((session): OpenChat => {
      const title = nameOf(sessionSearchTitle(session));
      return {
        session,
        id: chatId(session.projectId, session.sessionId),
        title,
        project: nameOf(session.projectName),
        at: timeOf(session.lastInteractionAt),
        unlisted: isDefaultSessionSearchTitle(title.text),
      };
    });
  openChatsOf.set(summary, chats);
  return chats;
}
