/**
 * What Settings › Agents and its page per agent show of one computer: the default agent, each agent's model and
 * session mode, and when long chats are compacted. All of it is read at once, so a computer that does not answer is one
 * error with one Try again, and an agent's page opens with what the list already read. Saves go through
 * `updateSettingsPatch`, like any settings write.
 *
 * SEE-ALSO: server/src/agents/claude_idle_compaction.rs (`/api/readClaudeCompaction`),
 * server/src/feedback/agent_choice.rs (`/api/feedbackAgentOptions`: the agents with their names, logos and the model a
 * new chat starts on), server/src/settings_agent_writable.rs (what a phone may change).
 */

import { useCallback, useEffect } from 'react';
import { create } from 'zustand';

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import { parseFeedbackAgentOptions, type FeedbackAgentOption } from '../feedback/feedbackAgent';
import { machineDisplayLabel, machineName, type MachineRecord } from '../machines/store';
import { canonicalNativeModeFamily, extractAgentSessionModes, type AgentSessionMode } from './agentSessionMode';
import { readCompaction, type CompactionValues } from './agentCompaction';
import { settingsKnownBy } from './computerVersion';
import type { NativeModeFamily } from './nativeModeAgents';

const CALL_TIMEOUT_MS = 15_000;

export type AgentSettings = {
  /** `agentSessionMode`; null on a computer too old to change it from the phone. */
  modes: Record<string, AgentSessionMode> | null;
  /** Null on a computer whose Ghostex predates these settings. */
  compaction: CompactionValues | null;
  /**
   * `defaultAgentId`: '' until one is picked, and then new chats start with the agent picked last. Null on a computer
   * from before 13.9.0, which has no such setting.
   */
  defaultAgentId: string | null;
  /** The computer's agents; empty when it can't list them. */
  agents: readonly FeedbackAgentOption[];
  /** `readAloudHidden`, the other way round; null on a computer from before 10.31.0. */
  readAloud: boolean | null;
};

export type LoadedAgentSettings =
  | { kind: 'loading' }
  | { kind: 'values'; values: AgentSettings }
  | { kind: 'outdated' }
  | { kind: 'failed'; message: string };

/** The row whose save failed, and why: its error card sits in that row. */
export type AgentSettingsSaveError = { row: string; message: string };

type Entry = { loaded: LoadedAgentSettings; saveError: AgentSettingsSaveError | null };

const LOADING: Entry = { loaded: { kind: 'loading' }, saveError: null };

const useAgentSettingsStore = create<{ byMachineId: Record<string, Entry> }>(() => ({ byMachineId: {} }));

function put(machineId: string, entry: Partial<Entry>): void {
  useAgentSettingsStore.setState((state) => ({
    byMachineId: { ...state.byMachineId, [machineId]: { ...(state.byMachineId[machineId] ?? LOADING), ...entry } },
  }));
}

async function readAgentSettings(machine: MachineRecord): Promise<LoadedAgentSettings> {
  const link = chatMachineLink(machine);
  const route = await link.routeOrRepair();
  if (route === 'legacy') return { kind: 'outdated' };
  if (route !== 'socket') return { kind: 'failed', message: unreachableMessage(machineName(machine)) };
  const [shared, compaction, options] = await Promise.all([
    link.rpc('readSharedSettings', {}, CALL_TIMEOUT_MS),
    readCompaction(machine),
    link.rpc('feedbackAgentOptions', {}, CALL_TIMEOUT_MS),
  ]);
  if (shared.error !== null && shared.error.code !== 'notFound') {
    return { kind: 'failed', message: shared.error.message };
  }
  if (compaction.kind === 'failed') return compaction;
  const settings = (shared.result as { settings?: unknown } | null | undefined)?.settings;
  const saved = (settings ?? {}) as Record<string, unknown>;
  const canSwitchMode = shared.error === null && link.capabilities()?.includes('nativeModeSwitch') === true;
  if (!canSwitchMode && compaction.kind === 'outdated') return { kind: 'outdated' };
  const knows = await settingsKnownBy(machine, saved);
  return {
    kind: 'values',
    values: {
      modes: canSwitchMode ? extractAgentSessionModes(settings) : null,
      compaction: compaction.kind === 'values' ? compaction.values : null,
      defaultAgentId: !knows('defaultAgentId', '13.9.0')
        ? null
        : typeof saved.defaultAgentId === 'string'
          ? saved.defaultAgentId.trim()
          : '',
      agents: options.error === null ? (parseFeedbackAgentOptions(options.result)?.agents ?? []) : [],
      // Off by default (packages/settings-catalog `readAloudHidden`).
      readAloud: knows('readAloudHidden', '10.31.0') ? saved.readAloudHidden === false : null,
    },
  };
}

/** Only the latest read of a computer lands, and none that began before a save. */
const reads = new Map<string, number>();

function nextRead(machineId: string): number {
  const id = (reads.get(machineId) ?? 0) + 1;
  reads.set(machineId, id);
  return id;
}

/** Reads the computer's agent settings; what is on screen stays until the answer is in. */
export async function loadAgentSettings(machine: MachineRecord): Promise<void> {
  const id = nextRead(machine.id);
  const shown = useAgentSettingsStore.getState().byMachineId[machine.id];
  if (shown !== undefined && shown.loaded.kind !== 'values') put(machine.id, LOADING);
  const loaded = await readAgentSettings(machine).catch(
    (error: unknown): LoadedAgentSettings => ({
      kind: 'failed',
      message: error instanceof Error ? error.message : String(error),
    }),
  );
  if (reads.get(machine.id) === id) put(machine.id, { loaded, saveError: null });
}

/** The picked computer's agent settings, read again each time a page that shows them opens. */
export function useAgentSettings(machine: MachineRecord | null): Entry & { reload: () => void } {
  const machineId = machine?.id ?? '';
  const entry = useAgentSettingsStore((state) => state.byMachineId[machineId]) ?? LOADING;
  const reload = useCallback(() => {
    if (machine !== null) void loadAgentSettings(machine);
    // Another computer, not every store update of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);
  useEffect(() => reload(), [reload]);
  return { ...entry, reload };
}

/**
 * Shows `next` at once and saves `patch` on the computer; a refused or failed save puts back what the row showed and
 * leaves why in `row`.
 */
export async function saveAgentSettings(
  machine: MachineRecord,
  row: string,
  patch: Record<string, unknown>,
  next: (values: AgentSettings) => AgentSettings,
): Promise<boolean> {
  const before = useAgentSettingsStore.getState().byMachineId[machine.id]?.loaded;
  if (before?.kind !== 'values') return false;
  nextRead(machine.id);
  put(machine.id, { loaded: { kind: 'values', values: next(before.values) }, saveError: null });
  const answer = await chatMachineLink(machine).rpc(
    'dispatchRendererCommand',
    { action: 'updateSettingsPatch', payload: { patch, source: 'mobile:agents' } },
    CALL_TIMEOUT_MS,
  );
  if (answer.error === null) return true;
  put(machine.id, {
    loaded: before,
    saveError: { row, message: `Couldn't save it on ${machineDisplayLabel(machine)}: ${answer.error.message}` },
  });
  return false;
}

export function saveCompaction(
  machine: MachineRecord,
  row: keyof CompactionValues,
  patch: Partial<CompactionValues>,
): void {
  void saveAgentSettings(machine, row, patch, (values) =>
    values.compaction === null ? values : { ...values, compaction: { ...values.compaction, ...patch } },
  );
}

/** The computer's entry for one of the agents Settings lists: its name, logo and the model a new chat starts on. */
export function agentOption(values: AgentSettings, family: NativeModeFamily): FeedbackAgentOption | undefined {
  return values.agents.find((agent) => canonicalNativeModeFamily(agent.icon || agent.agentId) === family);
}
