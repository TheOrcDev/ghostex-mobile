/**
 * What agents changed in Ghostex on a computer, newest first, each with Undo: the phone's copy of the computer's
 * Settings > Permissions > Changes by agents (`/api/agentControls` `changes` and `undo`).
 * SEE-ALSO: server/src/agent_controls/ and apps/desktop/src/app/window/settings_modal/tabs/security/agent_changes.rs
 * in the Ghostex repo.
 */

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import { machineNameById } from '../machines/store';

const READ_TIMEOUT_MS = 12_000;
/** Undoing can write settings or files, which takes longer than reading the list. */
const UNDO_TIMEOUT_MS = 30_000;
/** Every change the computer keeps. */
const READ_LIMIT = 500;

export type AgentChange = {
  id: number;
  atMs: number;
  who: string;
  title: string;
  detail: string;
  canUndo: boolean;
  /** Who took it back, once someone did. */
  undoneBy: string | null;
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function changeOf(value: unknown): AgentChange | null {
  const row = (value ?? {}) as Record<string, unknown>;
  if (typeof row.id !== 'number') return null;
  return {
    id: row.id,
    atMs: typeof row.atMs === 'number' ? row.atMs : 0,
    who: text(row.who),
    title: text(row.title),
    detail: text(row.detail),
    canUndo: row.canUndo === true,
    undoneBy: typeof row.undoneAtMs === 'number' ? text(row.undoneBy) : null,
  };
}

/** The list, or null when the computer's Ghostex keeps none or can't be reached: the phone then shows no section. */
export async function readAgentChanges(machine: MachineConnectionTarget): Promise<AgentChange[] | null> {
  try {
    const answer = await chatMachineLink(machine).rpc(
      'agentControls',
      { op: 'changes', limit: READ_LIMIT },
      READ_TIMEOUT_MS,
    );
    const rows = (answer.result as { changes?: unknown } | null | undefined)?.changes;
    if (answer.error !== null || !Array.isArray(rows)) return null;
    return rows.map(changeOf).filter((row): row is AgentChange => row !== null);
  } catch {
    return null;
  }
}

/** Takes one change back. Returns why it couldn't, or null once it is undone. */
export async function undoAgentChange(machine: MachineConnectionTarget, id: number): Promise<string | null> {
  try {
    const answer = await chatMachineLink(machine).rpc('agentControls', { op: 'undo', id }, UNDO_TIMEOUT_MS);
    return answer.error === null ? null : answer.error.message;
  } catch (error) {
    return error instanceof Error ? error.message : unreachableMessage(machineNameById(machine.id));
  }
}
