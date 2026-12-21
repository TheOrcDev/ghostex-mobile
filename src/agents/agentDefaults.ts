/**
 * Which agent a new chat starts on when nothing was picked yet: the computer's default agent, then
 * Claude, never an agent whose CLI the computer says is missing.
 *
 * CDXC:AgentLauncher 2026-12-06 DECISION: the user approved (Q6 `phone_agent_fallback`) that the
 * phone's new-session fallback respects the computer's default agent and installed CLIs, puts Claude
 * ahead of Codex, and never defaults to a Codex CLI that isn't installed. The computer's agent list
 * comes in its own order (gxserver's `DEFAULT_SIDEBAR_AGENTS` starts with Codex) and says nothing about
 * installs, so taking its first entry started Codex on computers that never installed it. The default
 * agent and the installed CLIs come from `ghostex chief status --json` (`defaultAgentId`: the agent Chief of
 * Staff runs on, else the user's default agent, a missing CLI skipped; `gbotAgents[].installed`), read once per computer every
 * 30 minutes while it is connected. A computer whose Ghostex predates those fields, or that can't
 * answer, keeps the order fallback alone (Claude first), with nothing shown to the user.
 * SEE-ALSO: src/components/sessions/agentChoice.ts (`resolveAgentChoice`), server/src/chief/endpoint.rs (`status`),
 * server/src/sidebar_hud/model.rs (`DEFAULT_SIDEBAR_AGENTS`).
 */

import { useEffect } from 'react';
import { create } from 'zustand';

import { lookupMachineTarget } from '../analytics/recordEvent';
import { chiefStatusCommand } from '../commands/ghostexCli';
import { runGhostexCli } from '../components/sessions/cli';
import type { MachineConnectionTarget } from '../machines/credentials';
import { UNKNOWN_AGENT_DEFAULTS, type AgentDefaults } from './agentFallback';

const READ_INTERVAL_MS = 30 * 60 * 1000;
const READ_TIMEOUT_MS = 15_000;

type Entry = AgentDefaults & { readAt: number };

export const useAgentDefaultsStore = create<{ byMachineId: Record<string, Entry> }>(() => ({ byMachineId: {} }));

const reading = new Set<string>();

/** Reads `ghostex chief status --json`'s default agent and installed flags. Exported for the reader only. */
export function parseAgentDefaults(json: unknown): AgentDefaults {
  const root = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
  const defaultAgentId =
    typeof root.defaultAgentId === 'string' && root.defaultAgentId.length > 0 ? root.defaultAgentId : null;
  const rows = Array.isArray(root.gbotAgents) ? root.gbotAgents : null;
  let missing: string[] | null = null;
  if (rows !== null) {
    missing = [];
    for (const row of rows) {
      if (typeof row !== 'object' || row === null) continue;
      const { agentId, installed } = row as { agentId?: unknown; installed?: unknown };
      if (typeof agentId === 'string' && agentId.length > 0 && installed === false) missing.push(agentId);
    }
  }
  return { defaultAgentId, missing };
}

/** What the phone knows about `machineId`'s agents now. */
export function agentDefaultsFor(machineId: string): AgentDefaults {
  return useAgentDefaultsStore.getState().byMachineId[machineId] ?? UNKNOWN_AGENT_DEFAULTS;
}

/** Reads a connected computer's default agent and installed CLIs, at most every 30 minutes. Never throws. */
export async function refreshAgentDefaults(machine: MachineConnectionTarget): Promise<void> {
  const before = useAgentDefaultsStore.getState().byMachineId[machine.id];
  if (before !== undefined && Date.now() - before.readAt < READ_INTERVAL_MS) return;
  if (reading.has(machine.id)) return;
  reading.add(machine.id);
  let next: AgentDefaults = UNKNOWN_AGENT_DEFAULTS;
  try {
    const status = await runGhostexCli(machine, chiefStatusCommand(), { timeoutMs: READ_TIMEOUT_MS });
    next = parseAgentDefaults(status.json);
  } catch {
    // An older computer without `chief status`, or one that did not answer: the order fallback alone.
  } finally {
    reading.delete(machine.id);
  }
  useAgentDefaultsStore.setState((state) => ({
    byMachineId: { ...state.byMachineId, [machine.id]: { ...next, readAt: Date.now() } },
  }));
}

/** Keeps each connected computer's agent defaults fresh (every 30 minutes at most) while Sessions is mounted. */
export function useAgentDefaultsRefresh(
  inventoriesByMachineId: Readonly<
    Record<string, { summary: unknown; lastError: string | null; hasLoaded?: boolean; fromCache?: boolean }>
  >,
): void {
  useEffect(() => {
    for (const [machineId, inventory] of Object.entries(inventoriesByMachineId)) {
      if (
        inventory.summary === null ||
        inventory.lastError !== null ||
        inventory.hasLoaded === false ||
        inventory.fromCache === true
      ) {
        continue;
      }
      const target = lookupMachineTarget(machineId);
      if (target !== null) void refreshAgentDefaults(target);
    }
  }, [inventoriesByMachineId]);
}
