/**
 * A computer's Agents Hub, read and changed from the phone: its skills, instruction files, hooks and agents' settings
 * files (`/api/readAgentsHub` and the routes beside it, the same ones the desktop's Agents Hub uses), and which
 * computer and project Settings › Agents Hub shows.
 *
 * CDXC:AgentLauncher 2026-12-21 WHY:
 * The Hub's routes are new in gxserver, and phones must keep working with older computers. A computer whose Ghostex
 * predates them answers `notFound` ("No gxserver endpoint for …"), so the page shows "Update Ghostex on your
 * computer" for it instead of an error or a spinner, and every other screen keeps what it did before.
 * SEE-ALSO: server/src/agents_hub/ in the Ghostex repo (the routes and their answers).
 */

import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import { useInventoryStore } from '../inventory/store';
import type { MachineConnectionTarget } from '../machines/credentials';

const READ_TIMEOUT_MS = 30_000;
const CHANGE_TIMEOUT_MS = 30_000;
/** Search, preview and add fetch from skills.sh and GitHub on the computer. */
const FETCH_TIMEOUT_MS = 60_000;

export type HubAgent = { id: string; syncId: string; name: string; icon: string; canTurnOff: boolean };

export type HubAttention = {
  id: string;
  kind: string;
  title: string;
  detail: string;
  agentId: string | null;
  action: string | null;
  actionLabel: string | null;
};

export type HubFile = { path: string; name: string; folder: string; readers: string[]; modifiedMs: number | null };

export type HubEveryProject = {
  path: string;
  exists: boolean;
  readers: string[];
  notReading: string[];
};

/** `auto` = When it fits, `typed` = Only when you type /name, `off`, or `varies` between agents. */
export type SkillMode = 'auto' | 'typed' | 'off' | 'varies';

export type SkillCopy = {
  agentId: string;
  copy: 'shared' | 'project' | 'own';
  differs: boolean;
  mode: SkillMode;
  skillFile: string;
  /** The own copy sits in another agent's folder (Cursor and OpenCode read Claude's). */
  folderOf: string | null;
};

export type HubSkill = {
  name: string;
  description: string;
  scope: 'project' | 'shared' | 'agent';
  skillFile: string;
  mode: SkillMode;
  agents: SkillCopy[];
  ghostex: boolean;
};

export type BuiltInSkill = { name: string; description: string; plugin: string | null; skillFile: string };
export type HubBuiltIn = { agentId: string; skills: BuiltInSkill[] };
export type HubCommand = { agentId: string; name: string; kind: 'command' | 'subagent'; path: string; scope: string };
export type HubHook = { agentId: string; event: string; command: string; path: string };
export type HubGhostexHooks = { agentId: string; state: 'installed' | 'outdated' | 'missing'; paths: string[] };
export type HubSettingsFile = { agentId: string; name: string; path: string; language: string; internal: boolean };

export type AgentsHub = {
  project: { path: string; name: string } | null;
  agents: HubAgent[];
  attention: HubAttention[];
  instructions: { project: HubFile[]; folders: HubFile[]; everyProject: HubEveryProject | null };
  skills: HubSkill[];
  builtIn: HubBuiltIn[];
  commands: HubCommand[];
  hooks: { yours: HubHook[]; ghostex: HubGhostexHooks[] };
  settingsFiles: HubSettingsFile[];
};

export type HubSkillPage = {
  skill: HubSkill;
  folder: string;
  files: { path: string; relative: string }[];
  cannotTurnOff: string[];
};

export type HubFileText =
  | { kind: 'text'; path: string; content: string; revision: string; exists: boolean }
  | { kind: 'tooBig' };

export type HubSkillSource =
  | { kind: 'skillsSh'; id: string }
  | { kind: 'url'; url: string }
  | { kind: 'new'; name: string; description: string };

export type HubSearchResult = { id: string; name: string; source: string; installs: number | null };
export type HubPreviewSkill = { folder: string; name: string; description: string; content: string; fileCount: number };
export type HubPreview = { repository: string; skills: HubPreviewSkill[] };
export type HubCompare = { shared: string; own: string; changedFiles: string[] };

/** What a call came back with: its answer, a computer too old for it, or why it failed (one plain message). */
export type HubAnswer<T> = { kind: 'ok'; value: T } | { kind: 'tooOld' } | { kind: 'failed'; message: string };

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

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function mode(value: unknown): SkillMode {
  return value === 'typed' || value === 'off' || value === 'varies' ? value : 'auto';
}

/**
 * A route an older Ghostex doesn't have: it answers `notFound` with "No gxserver endpoint for POST …". The home read
 * has no `notFound` of its own, so its code alone is enough; the other reads go by the words.
 */
function unknownRoute(method: string, code: string | null, message: string): boolean {
  return /no gxserver endpoint/i.test(message) || (method === 'readAgentsHub' && code === 'notFound');
}

/** One Hub route on `machine`: its answer as a record, or the computer is too old for it, or why it failed. */
async function call(
  machine: MachineConnectionTarget,
  method: string,
  params: JsonRecord,
  timeoutMs: number,
  { routeIsNew = false }: { routeIsNew?: boolean } = {},
): Promise<HubAnswer<JsonRecord>> {
  try {
    const answer = await chatMachineLink(machine).rpc(method, params, timeoutMs);
    if (answer.error !== null) {
      if (answer.error.code === 'unreachable') return { kind: 'failed', message: answer.error.message };
      // Only the reads say the computer is too old; a change is never sent to a computer whose home read failed.
      if (routeIsNew && unknownRoute(method, answer.error.code ?? null, answer.error.message))
        return { kind: 'tooOld' };
      return { kind: 'failed', message: answer.error.message };
    }
    return { kind: 'ok', value: record(answer.result) ?? {} };
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

function then<T>(answer: HubAnswer<JsonRecord>, parse: (value: JsonRecord) => T): HubAnswer<T> {
  return answer.kind === 'ok' ? { kind: 'ok', value: parse(answer.value) } : answer;
}

function withProject(projectPath: string | null, params: JsonRecord): JsonRecord {
  return projectPath === null ? params : { ...params, projectPath };
}

function parseFile(value: JsonRecord): HubFile {
  return {
    path: text(value.path),
    name: text(value.name),
    folder: text(value.folder),
    readers: strings(value.readers),
    modifiedMs: count(value.modifiedMs),
  };
}

function parseCopy(value: JsonRecord): SkillCopy {
  const copy = text(value.copy);
  return {
    agentId: text(value.agentId),
    copy: copy === 'own' || copy === 'project' ? copy : 'shared',
    differs: value.differs === true,
    mode: mode(value.mode),
    skillFile: text(value.skillFile),
    folderOf: text(value.folderOf) || null,
  };
}

function parseSkill(value: JsonRecord): HubSkill {
  const scope = text(value.scope);
  return {
    name: text(value.name),
    description: text(value.description),
    scope: scope === 'project' || scope === 'agent' ? scope : 'shared',
    skillFile: text(value.skillFile),
    mode: mode(value.mode),
    agents: list(value.agents)
      .map(parseCopy)
      .filter((copy) => copy.agentId.length > 0),
    ghostex: value.ghostex === true,
  };
}

function parseHub(value: JsonRecord): AgentsHub {
  const project = record(value.project);
  const instructions = record(value.instructions) ?? {};
  const every = record(instructions.everyProject);
  const hooks = record(value.hooks) ?? {};
  return {
    project: project !== null && text(project.path) ? { path: text(project.path), name: text(project.name) } : null,
    agents: list(value.agents)
      .map((agent) => ({
        id: text(agent.id),
        syncId: text(agent.syncId),
        name: text(agent.name) || text(agent.id),
        icon: text(agent.icon),
        canTurnOff: agent.canTurnOff === true,
      }))
      .filter((agent) => agent.id.length > 0),
    attention: list(value.attention)
      .map((item) => ({
        id: text(item.id),
        kind: text(item.kind),
        title: text(item.title),
        detail: text(item.detail),
        agentId: text(item.agentId) || null,
        action: text(item.action) || null,
        actionLabel: text(item.actionLabel) || null,
      }))
      .filter((item) => item.id.length > 0 && item.title.length > 0),
    instructions: {
      project: list(instructions.project).map(parseFile),
      folders: list(instructions.folders).map(parseFile),
      everyProject:
        every === null || !text(every.path)
          ? null
          : {
              path: text(every.path),
              exists: every.exists === true,
              readers: strings(every.readers),
              notReading: strings(every.notReading),
            },
    },
    skills: list(value.skills)
      .map(parseSkill)
      .filter((skill) => skill.name.length > 0),
    builtIn: list(value.builtIn)
      .map((entry) => ({
        agentId: text(entry.agentId),
        skills: list(entry.skills)
          .map((skill) => ({
            name: text(skill.name),
            description: text(skill.description),
            plugin: text(skill.plugin) || null,
            skillFile: text(skill.skillFile),
          }))
          .filter((skill) => skill.name.length > 0),
      }))
      .filter((entry) => entry.agentId.length > 0 && entry.skills.length > 0),
    commands: list(value.commands)
      .map((entry) => ({
        agentId: text(entry.agentId),
        name: text(entry.name),
        kind: entry.kind === 'subagent' ? ('subagent' as const) : ('command' as const),
        path: text(entry.path),
        scope: text(entry.scope),
      }))
      .filter((entry) => entry.name.length > 0),
    hooks: {
      yours: list(hooks.yours).map((hook) => ({
        agentId: text(hook.agentId),
        event: text(hook.event),
        command: text(hook.command),
        path: text(hook.path),
      })),
      ghostex: list(hooks.ghostex).map((entry) => {
        const state = text(entry.state);
        return {
          agentId: text(entry.agentId),
          state: state === 'outdated' || state === 'missing' ? state : ('installed' as const),
          paths: strings(entry.paths),
        };
      }),
    },
    settingsFiles: list(value.settingsFiles)
      .map((file) => ({
        agentId: text(file.agentId),
        name: text(file.name),
        path: text(file.path),
        language: text(file.language),
        internal: file.internal === true,
      }))
      .filter((file) => file.path.length > 0),
  };
}

/** The Hub's home for `projectPath` (null: no project, so only home skills and rules). */
export async function readAgentsHub(
  machine: MachineConnectionTarget,
  projectPath: string | null,
): Promise<HubAnswer<AgentsHub>> {
  const answer = await call(machine, 'readAgentsHub', withProject(projectPath, {}), READ_TIMEOUT_MS, {
    routeIsNew: true,
  });
  return then(answer, parseHub);
}

export async function readAgentsHubSkill(
  machine: MachineConnectionTarget,
  name: string,
  projectPath: string | null,
): Promise<HubAnswer<HubSkillPage>> {
  const answer = await call(machine, 'readAgentsHubSkill', withProject(projectPath, { name }), READ_TIMEOUT_MS, {
    routeIsNew: true,
  });
  return then(answer, (value) => ({
    skill: parseSkill(record(value.skill) ?? {}),
    folder: text(value.folder),
    files: list(value.files)
      .map((file) => ({ path: text(file.path), relative: text(file.relative) }))
      .filter((file) => file.path.length > 0),
    cannotTurnOff: strings(value.cannotTurnOff),
  }));
}

export async function readAgentsHubFile(
  machine: MachineConnectionTarget,
  path: string,
  projectPath: string | null,
): Promise<HubAnswer<HubFileText>> {
  const answer = await call(machine, 'readAgentsHubFile', withProject(projectPath, { path }), READ_TIMEOUT_MS, {
    routeIsNew: true,
  });
  return then(
    answer,
    (value): HubFileText =>
      value.tooBig === true
        ? { kind: 'tooBig' }
        : {
            kind: 'text',
            path: text(value.path) || path,
            content: text(value.content),
            revision: text(value.revision),
            exists: value.exists !== false,
          },
  );
}

export type HubSave = { kind: 'saved'; revision: string } | { kind: 'conflict'; content: string; revision: string };

/** Saves unless the file changed since `baseRevision` ("" for a file that doesn't exist yet); then both versions. */
export async function saveAgentsHubFile(
  machine: MachineConnectionTarget,
  path: string,
  content: string,
  baseRevision: string,
  projectPath: string | null,
): Promise<HubAnswer<HubSave>> {
  const answer = await call(
    machine,
    'saveAgentsHubFile',
    withProject(projectPath, { path, content, baseRevision }),
    CHANGE_TIMEOUT_MS,
  );
  return then(
    answer,
    (value): HubSave =>
      value.conflict === true
        ? { kind: 'conflict', content: text(value.content), revision: text(value.revision) }
        : { kind: 'saved', revision: text(value.revision) },
  );
}

/** Sets when agents use a skill, for every agent or only `agentId`; answers the agent names Off could not reach. */
export async function setAgentsHubSkillMode(
  machine: MachineConnectionTarget,
  name: string,
  next: Exclude<SkillMode, 'varies'>,
  agentId: string | null,
  projectPath: string | null,
): Promise<HubAnswer<{ notReached: string[] }>> {
  const params: JsonRecord = { name, mode: next };
  if (agentId !== null) params.agentId = agentId;
  const answer = await call(machine, 'setAgentsHubSkillMode', withProject(projectPath, params), CHANGE_TIMEOUT_MS);
  return then(answer, (value) => ({ notReached: strings(value.notReached) }));
}

/** Moves the skill to a backup folder and takes its links away. */
export async function removeAgentsHubSkill(
  machine: MachineConnectionTarget,
  name: string,
  projectPath: string | null,
): Promise<HubAnswer<null>> {
  return then(
    await call(machine, 'removeAgentsHubSkill', withProject(projectPath, { name }), CHANGE_TIMEOUT_MS),
    () => null,
  );
}

export async function compareAgentsHubSkill(
  machine: MachineConnectionTarget,
  name: string,
  agentId: string,
  projectPath: string | null,
): Promise<HubAnswer<HubCompare>> {
  const answer = await call(
    machine,
    'compareAgentsHubSkill',
    withProject(projectPath, { name, agentId }),
    READ_TIMEOUT_MS,
  );
  return then(answer, (value) => ({
    shared: text(record(value.shared)?.content),
    own: text(record(value.own)?.content),
    changedFiles: strings(value.changedFiles),
  }));
}

/** Give `agentId` the shared copy: its own copy goes to a backup folder. */
export async function giveSharedAgentsHubSkill(
  machine: MachineConnectionTarget,
  name: string,
  agentId: string,
  projectPath: string | null,
): Promise<HubAnswer<null>> {
  const answer = await call(
    machine,
    'useSharedAgentsHubSkill',
    withProject(projectPath, { name, agentId }),
    CHANGE_TIMEOUT_MS,
  );
  return then(answer, () => null);
}

export async function searchAgentsHubSkills(
  machine: MachineConnectionTarget,
  query: string,
): Promise<HubAnswer<HubSearchResult[]>> {
  const answer = await call(machine, 'searchAgentsHubSkills', { query }, FETCH_TIMEOUT_MS);
  return then(answer, (value) =>
    list(value.results)
      .map((result) => ({
        id: text(result.id),
        name: text(result.name),
        source: text(result.source),
        installs: count(result.installs),
      }))
      .filter((result) => result.id.length > 0 && result.name.length > 0),
  );
}

export async function previewAgentsHubSkill(
  machine: MachineConnectionTarget,
  source: HubSkillSource,
): Promise<HubAnswer<HubPreview>> {
  const answer = await call(machine, 'previewAgentsHubSkill', { source }, FETCH_TIMEOUT_MS);
  return then(answer, (value) => ({
    repository: text(value.repository),
    skills: list(value.skills).map((skill) => ({
      folder: text(skill.folder),
      name: text(skill.name),
      description: text(skill.description),
      content: text(skill.content),
      fileCount: count(skill.fileCount) ?? 1,
    })),
  }));
}

/** Adds a skill to the shared folder (every project) or the project's; answers its name and SKILL.md. */
export async function addAgentsHubSkill(
  machine: MachineConnectionTarget,
  source: HubSkillSource,
  folder: string | null,
  where: 'shared' | 'project',
  projectPath: string | null,
): Promise<HubAnswer<{ name: string; skillFile: string }>> {
  const params: JsonRecord = { source, where };
  if (folder !== null) params.folder = folder;
  const answer = await call(machine, 'addAgentsHubSkill', withProject(projectPath, params), FETCH_TIMEOUT_MS);
  return then(answer, (value) => ({ name: text(value.name), skillFile: text(value.skillFile) }));
}

/** One of Needs attention's fixes (`addClaudeImport`, `keepSeparate`, `fixBrokenLinks`, `createEveryProjectRules`). */
export async function fixAgentsHubProblem(
  machine: MachineConnectionTarget,
  action: string,
  id: string | null,
  projectPath: string | null,
): Promise<HubAnswer<{ removed: number; path: string; failed: string[] }>> {
  const params: JsonRecord = { action };
  if (id !== null) params.id = id;
  const answer = await call(machine, 'fixAgentsHubProblem', withProject(projectPath, params), CHANGE_TIMEOUT_MS);
  return then(answer, (value) => ({
    removed: count(value.removed) ?? 0,
    path: text(value.path),
    failed: strings(value.failed),
  }));
}

/** The id Ghostex's hook installer knows a Hub agent by (Hermes' is `hermes-agent`). */
function hookAgentId(agentId: string): string {
  return agentId === 'hermes' ? 'hermes-agent' : agentId;
}

/** Repair or Update: puts Ghostex's own hooks back into `agentId` (the existing `/api/installAgentHooks`). */
export async function installAgentHooks(machine: MachineConnectionTarget, agentId: string): Promise<HubAnswer<null>> {
  const answer = await call(machine, 'installAgentHooks', { agentIds: [hookAgentId(agentId)] }, CHANGE_TIMEOUT_MS);
  return then(answer, () => null);
}

type TargetState = {
  /** The computer picked at the top of Settings › Agents Hub. */
  pickedId: string | null;
  /** Per computer: the project folder picked, '' for no project. A computer not in it starts on no project. */
  projects: Record<string, string>;
  /** A skill's page to open once the page shows that computer (the chat's Session details). */
  openSkill: { machineId: string; name: string } | null;
};

export const useAgentsHubTarget = create<TargetState>(() => ({ pickedId: null, projects: {}, openSkill: null }));

/** Settings › Agents Hub shows `machineId`. */
export function pickAgentsHubComputer(machineId: string): void {
  useAgentsHubTarget.setState({ pickedId: machineId });
}

/** Settings › Agents Hub shows `projectPath` (null: no project) on `machineId`. */
export function pickAgentsHubProject(machineId: string, projectPath: string | null): void {
  useAgentsHubTarget.setState((state) => ({ projects: { ...state.projects, [machineId]: projectPath ?? '' } }));
}

/**
 * Opens Settings › Agents Hub on `machineId` and `projectPath` (the chat's skill buttons, the terminal's Skills menu),
 * at `skill`'s page when one is named. The caller navigates to the page.
 */
export function openAgentsHubAt(machineId: string, projectPath: string | null, skill?: string): void {
  useAgentsHubTarget.setState((state) => ({
    pickedId: machineId,
    projects: { ...state.projects, [machineId]: projectPath ?? '' },
    openSkill: skill !== undefined && skill.length > 0 ? { machineId, name: skill } : null,
  }));
}

/** Takes the skill page `openAgentsHubAt` asked for on `machineId`, once. */
export function takeAgentsHubSkillToOpen(machineId: string): string | null {
  const wanted = useAgentsHubTarget.getState().openSkill;
  if (wanted === null || wanted.machineId !== machineId) return null;
  useAgentsHubTarget.setState({ openSkill: null });
  return wanted.name;
}

/** A chat's project folder for the Hub: null for No project, the home folder, or a project the phone doesn't know. */
export function agentsHubProjectPath(machineId: string, projectId: string): string | null {
  const projects = useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary?.projects ?? [];
  const project = projects.find((candidate) => candidate.projectId === projectId);
  if (project === undefined || project.isNoProject === true || project.isHome === true) return null;
  return project.path !== undefined && project.path.length > 0 ? project.path : null;
}
