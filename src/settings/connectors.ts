/**
 * A computer's Connectors Hub, read and connected from the phone: the map of each workspace (`/api/readConnectorsMap`,
 * the computer's Settings > Connectors), its Composio apps, connections, rules, sign-ins and main computer for
 * connectors (`/api/readConnectors`), and Connect for one app (`/api/connectComposioApp`, whose page opens in the
 * phone's browser and finishes with Composio; the computer notices the app on its own).
 *
 * CDXC:Connectors 2026-12-11 DECISION:
 * User (Connectors Hub, Q1103 A): the phone gets the map per workspace, the approval cards, and Connect / Sign in
 * again in the phone's browser; the Ask / Allow / Never rules stay on the computer. The approval cards were already
 * the chat's question cards (`connectorcard:` prompts), so this page is the map and Connect. Composio's own sign-in
 * returns to the computer's own address, which the phone's browser cannot reach, so Sign in again names the
 * computer's Settings instead of opening on the phone.
 *
 * CDXC:Connectors 2026-12-11 WHY:
 * Connectors is a switch on each computer (Settings > Extensions > Beta, off by default), and the
 * 2026-10-15 decision says a phone Connectors page follows the same gate. So the phone lists only computers whose
 * map answers: a computer with Connectors off refuses it, and one older than the map has no such endpoint, and both
 * stay off the page quietly.
 * SEE-ALSO: server/src/connectors/map/build.rs, server/src/connectors/api.rs and server/src/connectors/gate.rs in the
 * Ghostex repo.
 */

import { useEffect, useMemo } from 'react';
import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import { isDemoMachine } from '../demo/identity';
import type { MachineConnectionTarget } from '../machines/credentials';
import { isMachineEnabled, machineNameById, useMachinesStore, type MachineRecord } from '../machines/store';
import { pickSettingsComputer, settingsComputerAmong, useSettingsComputerPick } from './settingsComputer';

const READ_TIMEOUT_MS = 15_000;
const CONNECT_TIMEOUT_MS = 30_000;
/** How long a computer's answer to the probe is trusted before Settings asks again. */
const PROBE_FRESH_MS = 2 * 60_000;

/** How an agent reaches a service: through the hub, its Claude login's claude.ai connector, or its own settings. */
export type ConnectorWay = 'hub' | 'claudeAi' | 'own';

export type ConnectorsMapAgent = {
  id: string;
  agent: string;
  label: string;
  detail: string;
  getsHub: boolean;
  /** `all` sessions, `native` chats only, or null. */
  hubIn: 'all' | 'native' | null;
  /** A saved Claude login (its label is the account's name). */
  savedLogin: boolean;
  /** The settings file its own servers are read from; empty from a computer that doesn't send it. */
  settingsPath: string;
};

/** How one agent reaches one service; an agent may reach it several ways at once (both copies load). */
export type ConnectorsMapCell = { ways: ConnectorWay[] };

export type ConnectorsMapRow = {
  service: string;
  name: string;
  sources: string[];
  inHub: boolean;
  cells: Record<string, ConnectorsMapCell>;
};

/** A server in an agent's own settings. */
export type ConnectorsMapFound = {
  agentId: string;
  agentLabel: string;
  server: string;
  service: string;
  serviceName: string;
  address: string;
  /** The settings file it is in. */
  path: string;
  /** The hub has this service too. */
  inHub: boolean;
  /** Composio can hold it: Connect adds it to the hub. */
  moveToHub: { app: string } | null;
};

export type ConnectorsMapWorkspace = {
  workspaceId: string;
  name: string;
  agents: ConnectorsMapAgent[];
  rows: ConnectorsMapRow[];
  found: ConnectorsMapFound[];
};

export type ConnectorsMap = { signInsReadable: boolean; workspaces: ConnectorsMapWorkspace[] };

export type ComposioApp = { slug: string; name: string; connected: boolean };

/** One workspace's Composio, from `/api/readConnectors`. */
export type ComposioState = { signedIn: boolean; unreadable: boolean; apps: ComposioApp[] };

/** A connection to a service's own MCP server in a workspace (`servers.connections` in `/api/readConnectors`). */
export type ServerConnection = {
  id: string;
  name: string;
  service: string;
  signedIn: boolean;
  toolCount: number | null;
  error: string;
};

export type ConnectorRule = 'ask' | 'allow' | 'never';

/** What a workspace set for one app: everything in it, and its tools with a rule of their own. */
export type ConnectorAppRules = {
  key: string;
  name: string;
  through: string;
  everything: boolean;
  tools: { key: string; name: string; rule: ConnectorRule }[];
};

/** A workspace's rule for calls that change something, how many tools have their own, and the same by app (`apps`,
 *  empty from a computer older than 2026-12-26, which sends only the tools). */
export type ConnectorRules = { default: ConnectorRule; toolRules: number; apps: ConnectorAppRules[] };

/** A command-line tool's sign-in for a workspace (`cli.gh`, `cli.gws`). */
export type CliSignIn = { installed: boolean; signedIn: boolean };

/** The computer's Executor CLI (`executor` in `/api/readConnectors`). */
export type ExecutorState = { installed: boolean; signedIn: boolean; local: boolean; hostLabel: string };

/** The main computer for connectors (`connectorsMain`, newer computers only). */
export type ConnectorsMain = { name: string; thisComputer: boolean; state: string; message: string | null };

/** Read the computer's own recommendations. Older builds may not send a catalog. */
export type ConnectorGuide = { id: string; name: string; path: string; why: string; composioApp: string };
export type ConnectorsHub = {
  codexMcpFailures: { name: string; reason: string }[];
  catalog: ConnectorGuide[];
  /** Per workspace id. */
  composio: Record<string, ComposioState>;
  servers: Record<string, ServerConnection[]>;
  rules: Record<string, ConnectorRules>;
  cli: Record<string, { gh: CliSignIn | null; gws: CliSignIn | null }>;
  executor: ExecutorState | null;
  main: ConnectorsMain | null;
};

export type ConnectorsReading =
  | { kind: 'values'; map: ConnectorsMap }
  /** Connectors is off on the computer, or its Ghostex predates the map: the phone shows nothing for it. */
  | { kind: 'hidden' }
  | { kind: 'failed'; message: string };

type JsonRecord = Record<string, unknown>;

function record(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function list(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(record).filter((entry): entry is JsonRecord => entry !== null) : [];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function ruleOf(value: unknown): ConnectorRule {
  return value === 'allow' || value === 'never' ? value : 'ask';
}

const WAYS: readonly ConnectorWay[] = ['hub', 'claudeAi', 'own'];

function parseCell(value: unknown): ConnectorsMapCell {
  const cell = record(value) ?? {};
  return {
    ways: strings(cell.ways).filter((way): way is ConnectorWay => (WAYS as readonly string[]).includes(way)),
  };
}

function parseWorkspace(value: JsonRecord): ConnectorsMapWorkspace {
  return {
    workspaceId: text(value.workspaceId),
    name: text(value.name),
    agents: list(value.agents).map((agent) => ({
      id: text(agent.id),
      agent: text(agent.agent),
      label: text(agent.label),
      detail: text(agent.detail),
      getsHub: agent.getsHub === true,
      hubIn: agent.hubIn === 'all' || agent.hubIn === 'native' ? agent.hubIn : null,
      savedLogin: agent.savedLogin === true,
      settingsPath: text(agent.settingsPath),
    })),
    rows: list(value.rows).map((row) => ({
      service: text(row.service),
      name: text(row.name) || text(row.service),
      sources: strings(row.sources),
      inHub: row.inHub === true,
      cells: Object.fromEntries(Object.entries(record(row.cells) ?? {}).map(([id, cell]) => [id, parseCell(cell)])),
    })),
    found: list(value.found).map((found) => {
      const move = record(found.moveToHub);
      return {
        agentId: text(found.agentId),
        agentLabel: text(found.agentLabel),
        server: text(found.server),
        service: text(found.service),
        serviceName: text(found.serviceName) || text(found.server),
        address: text(found.address),
        path: text(found.path),
        inHub: found.inHub === true,
        moveToHub: move !== null && text(move.app).length > 0 ? { app: text(move.app) } : null,
      };
    }),
  };
}

function parseMap(result: unknown): ConnectorsMap | null {
  const answer = record(result);
  if (answer === null || !Array.isArray(answer.workspaces)) return null;
  return {
    signInsReadable: answer.signInsReadable !== false,
    workspaces: list(answer.workspaces)
      .map(parseWorkspace)
      .filter((workspace) => workspace.workspaceId.length > 0),
  };
}

/** The computer's map, or why the phone can't show it. */
export async function readConnectorsMap(machine: MachineConnectionTarget): Promise<ConnectorsReading> {
  try {
    const answer = await chatMachineLink(machine).rpc('readConnectorsMap', {}, READ_TIMEOUT_MS);
    if (answer.error !== null) {
      if (answer.error.code === 'unreachable') return { kind: 'failed', message: answer.error.message };
      // An older computer has no such endpoint (notFound); one with Connectors off refuses it (badRequest).
      return { kind: 'hidden' };
    }
    const map = parseMap(answer.result);
    return map === null ? { kind: 'hidden' } : { kind: 'values', map };
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Each workspace's Composio and the main computer for connectors, or null when the computer doesn't answer
 * (the page then leaves Connect out). `recheck` asks Composio again which apps are connected, in the background.
 */
export async function readConnectorsHub(
  machine: MachineConnectionTarget,
  recheck: boolean,
): Promise<ConnectorsHub | null> {
  try {
    const answer = await chatMachineLink(machine).rpc(
      'readConnectors',
      recheck ? { recheckApps: 'background' } : {},
      READ_TIMEOUT_MS,
    );
    const result = record(answer.result);
    if (answer.error !== null || result === null) return null;
    const composio: Record<string, ComposioState> = {};
    const servers: Record<string, ServerConnection[]> = {};
    const rules: Record<string, ConnectorRules> = {};
    const cli: Record<string, { gh: CliSignIn | null; gws: CliSignIn | null }> = {};
    for (const workspace of list(result.workspaces)) {
      const id = text(workspace.workspaceId);
      servers[id] = list(record(workspace.servers)?.connections)
        .map((connection) => ({
          id: text(connection.id),
          name: text(connection.name) || text(connection.serviceName),
          service: text(connection.service),
          signedIn: connection.signedIn === true,
          toolCount: typeof connection.toolCount === 'number' ? connection.toolCount : null,
          error: text(connection.error),
        }))
        .filter((connection) => connection.id.length > 0);
      const workspaceRules = record(workspace.rules);
      if (workspaceRules !== null) {
        rules[id] = {
          default: ruleOf(workspaceRules.default),
          toolRules: Object.keys(record(workspaceRules.tools) ?? {}).length,
          apps: list(workspaceRules.apps).map((app) => ({
            key: text(app.key),
            name: text(app.name),
            through: text(app.through),
            everything: app.everything === true,
            tools: list(app.tools).map((tool) => ({
              key: text(tool.key),
              name: text(tool.name),
              rule: ruleOf(tool.rule),
            })),
          })),
        };
      }
      const tools = record(workspace.cli);
      const signIn = (value: unknown): CliSignIn | null => {
        const tool = record(value);
        return tool === null ? null : { installed: tool.installed !== false, signedIn: tool.signedIn === true };
      };
      if (tools !== null) cli[id] = { gh: signIn(tools.gh), gws: signIn(tools.gws) };
      const state = record(workspace.composio);
      if (state === null) continue;
      composio[id] = {
        signedIn: state.signedIn === true,
        unreadable: state.unreadable === true,
        apps: list(state.apps)
          .map((app) => ({
            slug: text(app.slug),
            name: text(app.name) || text(app.slug),
            connected: app.connected === true,
          }))
          .filter((app) => app.slug.length > 0),
      };
    }
    const main = record(result.connectorsMain);
    const executor = record(result.executor);
    return {
      composio,
      servers,
      rules,
      cli,
      executor:
        executor === null
          ? null
          : {
              installed: executor.installed === true,
              signedIn: executor.signedIn === true,
              local: executor.local === true,
              hostLabel: text(executor.hostLabel),
            },
      codexMcpFailures: list(result.codexMcpFailures)
        .map((row) => ({ name: text(row.name), reason: text(row.reason) }))
        .filter((row) => row.name && row.reason),
      catalog: list(result.serverCatalog)
        .map((entry) => ({
          id: text(entry.id),
          name: text(entry.name),
          path: text(entry.path),
          why: text(entry.why),
          composioApp: text(entry.composioApp),
        }))
        .filter((entry) => entry.id && entry.name),
      main:
        main === null
          ? null
          : {
              name: text(main.name),
              thisComputer: main.thisComputer === true,
              state: text(main.state),
              message: text(main.message) || null,
            },
    };
  } catch {
    return null;
  }
}

export type ConnectStart = { kind: 'open'; url: string } | { kind: 'already' } | { kind: 'failed'; message: string };

/** Asks the computer for the sign-in page that connects `app` (a Composio toolkit slug) to the workspace. */
export async function startConnect(
  machine: MachineConnectionTarget,
  workspaceId: string,
  app: string,
): Promise<ConnectStart> {
  try {
    const answer = await chatMachineLink(machine).rpc('connectComposioApp', { workspaceId, app }, CONNECT_TIMEOUT_MS);
    if (answer.error !== null) return { kind: 'failed', message: answer.error.message };
    const result = record(answer.result) ?? {};
    if (result.alreadyConnected === true) return { kind: 'already' };
    const url = text(result.url);
    if (!url.startsWith('https://')) {
      return { kind: 'failed', message: `Ghostex on ${machineNameById(machine.id)} didn't send a sign-in page.` };
    }
    return { kind: 'open', url };
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

type ProbeState = {
  /** Per computer: whether its map answered, and when it was asked. */
  probes: Record<string, { on: boolean; at: number }>;
  /** The computer a chat opened the page for, listed even before its map answered. */
  askedId: string | null;
};

const useConnectorsProbe = create<ProbeState>(() => ({ probes: {}, askedId: null }));

const probing = new Set<string>();

function usableMachines(all: MachineRecord[]): MachineRecord[] {
  return all.filter((entry) => isMachineEnabled(entry) && !isDemoMachine(entry));
}

/** Records what a read of `machine`'s map said, so Settings lists the page by it. */
export function noteConnectorsReading(machineId: string, reading: ConnectorsReading): void {
  if (reading.kind === 'failed') return;
  useConnectorsProbe.setState((state) => ({
    probes: { ...state.probes, [machineId]: { on: reading.kind === 'values', at: Date.now() } },
  }));
}

/** Asks each computer not asked lately whether it shows a Connectors map. A computer that can't be reached keeps its last answer. */
export function probeConnectorsComputers(machines: MachineRecord[]): void {
  const now = Date.now();
  for (const machine of usableMachines(machines)) {
    const known = useConnectorsProbe.getState().probes[machine.id];
    if (probing.has(machine.id) || (known !== undefined && now - known.at < PROBE_FRESH_MS)) continue;
    probing.add(machine.id);
    void readConnectorsMap(machine)
      .then((reading) => noteConnectorsReading(machine.id, reading))
      .finally(() => probing.delete(machine.id));
  }
}

/** Opens Settings › Connectors at `machineId` (the chat's Session details › Connectors › Manage). */
export function pickConnectorsComputer(machineId: string): void {
  useConnectorsProbe.setState({ askedId: machineId });
  pickSettingsComputer(machineId);
}

/** Whether Settings lists Connectors: some computer answered its map. Asks the computers as Settings shows. */
export function useConnectorsListed(): boolean {
  const all = useMachinesStore((state) => state.machines);
  const probes = useConnectorsProbe((state) => state.probes);
  useEffect(() => {
    probeConnectorsComputers(all);
  }, [all]);
  return usableMachines(all).some((machine) => probes[machine.id]?.on === true);
}

/**
 * The computers Settings › Connectors offers (the ones whose map answered, plus the one a chat opened it for even
 * before its answer), and the one it shows: the computer Settings changes, while it is one of them. `probe` off reads
 * what is already known, without asking the computers.
 */
export function useConnectorsComputer(probe = true): {
  machine: MachineRecord | null;
  machines: MachineRecord[];
} {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const probes = useConnectorsProbe((state) => state.probes);
  const askedId = useConnectorsProbe((state) => state.askedId);
  const pickedId = useSettingsComputerPick();
  useEffect(() => {
    if (probe) probeConnectorsComputers(all);
  }, [all, probe]);
  return useMemo(() => {
    const usable = usableMachines(all);
    const machines = usable.filter((entry) => probes[entry.id]?.on === true || entry.id === askedId);
    return { machine: settingsComputerAmong(machines, pickedId, selectedId), machines };
  }, [all, probes, askedId, pickedId, selectedId]);
}
