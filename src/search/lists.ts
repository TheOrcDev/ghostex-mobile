/**
 * The saved prompts and the closed projects of each computer, read when the search opens and kept between openings, so
 * they are filtered here on each key press.
 */

import { create } from 'zustand';

import { sessionChatRpc } from '../chat/rust/transport';
import { recentProjectsWithoutGbots } from '../contract/gbotsFilter';
import type { GhostexMobileSummary, GhostexRecentProject } from '../contract/mobileSummary';
import { parseRecentProjects } from '../contract/mobileSummary/parseSummary';
import type { MachineRecord } from '../machines/store';
import { nameOf, type Name } from './match';
import { timeOf } from './names';

const READ_TIMEOUT_MS = 30_000;

export type SavedPromptName = { promptId: string; content: string; line: Name; project: Name; at: number };

type SearchLists = {
  prompts: Readonly<Record<string, readonly SavedPromptName[]>>;
  /** Only of a computer whose summary leaves some out (`moreRecentProjects`). */
  closedProjects: Readonly<Record<string, readonly GhostexRecentProject[]>>;
};

export const useSearchLists = create<SearchLists>()(() => ({ prompts: {}, closedProjects: {} }));

function promptsOf(result: unknown): SavedPromptName[] {
  const rows = (result as { prompts?: unknown } | null)?.prompts;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const word = (key: string): string => (typeof row[key] === 'string' ? row[key] : '');
    if (word('promptId').length === 0 || word('content').trim().length === 0) return [];
    return [
      {
        promptId: word('promptId'),
        content: word('content'),
        line: nameOf(word('content').replace(/\s+/gu, ' ')),
        project: nameOf(word('projectName')),
        at: timeOf(row.updatedAt),
      },
    ];
  });
}

/** Reads both again; a computer that does not answer keeps the lists it had. */
export function refreshSearchLists(machine: MachineRecord, summary: GhostexMobileSummary | null): void {
  void sessionChatRpc(
    machine,
    'listStashedPrompts',
    { includeDelivered: false, includeRecovery: false },
    READ_TIMEOUT_MS,
  ).then((answer) => {
    if (answer.error !== null) return;
    const prompts = promptsOf(answer.result);
    useSearchLists.setState((state) => ({ prompts: { ...state.prompts, [machine.id]: prompts } }));
  });
  if (summary?.moreRecentProjects !== true) return;
  void sessionChatRpc(machine, 'listRecentProjects', {}, READ_TIMEOUT_MS).then((answer) => {
    const rows = (answer.result as { recentProjects?: unknown } | null | undefined)?.recentProjects;
    if (answer.error !== null || !Array.isArray(rows)) return;
    const projects = parseRecentProjects(rows);
    useSearchLists.setState((state) => ({ closedProjects: { ...state.closedProjects, [machine.id]: projects } }));
  });
}

/** A computer's closed projects: the full list once it was read, else the ones its summary carries. */
export function closedProjectsOf(
  summary: GhostexMobileSummary,
  read: readonly GhostexRecentProject[] | undefined,
): GhostexRecentProject[] {
  return recentProjectsWithoutGbots(
    read !== undefined && summary.moreRecentProjects === true
      ? { projects: summary.projects, recentProjects: [...read] }
      : summary,
  );
}
