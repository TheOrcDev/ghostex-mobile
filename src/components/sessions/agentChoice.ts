/**
 * Which agent a project's agent button starts on the phone: the one last picked in that project, in
 * its Space, or anywhere, as the computer's Settings > Agents > Remember the agent you pick says.
 *
 * CDXC:AgentLauncher 2026-10-30 DECISION: User: the phone remembers its agent pick per project too,
 * following the same "Remember the agent you pick" setting (Per project, Per Space, Everywhere), with
 * the desktop's fallbacks: a project with no pick yet starts the last agent picked anywhere, and a
 * turned-off agent falls back to the last pick, then the computer's default agent (since 2026-12-06,
 * see below). The setting reaches the
 * phone in the computer's session summary (`newSessionAgentScope`, absent = per project). Every pick
 * is remembered for its project, its Space and as the last pick, so changing the setting later starts
 * from what was really picked; with Spaces off there is no Space, so Per Space reads as Everywhere.
 * SEE-ALSO: packages/gx-core/src/sidebar_menu/agent_choice.rs (the desktop's same rule),
 * server/src/ghostex_cli/sessions/mobile_summary.rs (`newSessionAgentScope`).
 *
 * CDXC:AgentLauncher 2026-12-06 DECISION: supersedes "then the first agent offered" above (Q6
 * `phone_agent_fallback`): with no remembered pick offered, a launch takes the computer's default agent,
 * then Claude, then the others in order, and skips a remembered pick or fallback whose CLI the computer
 * says is missing (src/agents/agentDefaults.ts).
 *
 * CDXC:AgentLauncher 2026-12-20 DECISION: User: "how do i pick a default agent?" (Q2039 "Add the picker"): once
 * the computer has a Default agent (Settings > Agents, the summary's `defaultAgentId`), a project with no pick of
 * its own starts it instead of the last agent picked anywhere, as on the desktop. Starting the default there
 * records no pick, so the project follows the next default too. With one choice for every project, the pick made
 * last wins until the computer's default changes (`pickedOver`).
 */

import {
  fallbackAgent,
  knownMissing,
  startsByItself,
  UNKNOWN_AGENT_DEFAULTS,
  type AgentDefaults,
} from '../../agents/agentFallback';

/** The computer's `newSessionAgentScope`. */
export type AgentChoiceScope = 'project' | 'space' | 'everywhere';

/** Where a launch happens: the keys its project and its Space are remembered under. */
export type AgentChoicePlace = {
  /** `${machineId}:${projectId}` (a worktree counts as its parent project), or null. */
  project: string | null;
  /** `${machineId}:${spaceId}` while the computer has Spaces, otherwise null. */
  space: string | null;
};

/** What a project's launch reads: the computer's setting and where the project is remembered. */
export type AgentChoiceContext = {
  scope: AgentChoiceScope;
  place: AgentChoicePlace;
  /** The computer's Default agent ('' = none picked, or an older computer). */
  defaultAgentId: string;
  /** The project is on GitHub, where Claude (cloud) gets its code. */
  onGithub?: boolean;
};

/** The phone's remembered picks. */
export type AgentChoices = {
  /** The agent picked last anywhere ('' = none yet). */
  last: string;
  byProject: Record<string, string>;
  bySpace: Record<string, string>;
  /** The computer's Default agent when `last` was picked ('' = none). */
  pickedOver: string;
};

/** How many projects (and, separately, Spaces) keep a pick; the first-named one gives way. */
export const MAX_REMEMBERED_AGENT_CHOICES = 250;

export const EMPTY_AGENT_CHOICES: AgentChoices = { last: '', byProject: {}, bySpace: {}, pickedOver: '' };

/** The summary's `newSessionAgentScope`; anything else (absent on an older computer) is per project. */
export function parseAgentChoiceScope(value: unknown): AgentChoiceScope {
  return value === 'space' || value === 'everywhere' ? value : 'project';
}

/** The place of a project on a machine: its own key and the Space the drawer shows it in. */
export function agentChoicePlace(
  machineId: string,
  projectId: string,
  worktreeParentProjectId: string,
  spaceId: string | null,
): AgentChoicePlace {
  const owner = worktreeParentProjectId.length > 0 ? worktreeParentProjectId : projectId;
  return {
    project: owner.length > 0 ? `${machineId}:${owner}` : null,
    space: spaceId !== null && spaceId.length > 0 ? `${machineId}:${spaceId}` : null,
  };
}

/**
 * The agents a launch tries, in order: the remembered one (as the setting says), the computer's Default agent, then
 * the last pick. A remembered Claude (cloud) is left out where it can't start (`startsByItself`).
 */
export function agentChoiceCandidates(choices: AgentChoices, context: AgentChoiceContext): string[] {
  return wantedAgents(choices, context).filter(
    (agentId) => agentId === context.defaultAgentId || startsByItself(agentId, context.onGithub === true),
  );
}

/**
 * Whether `agentId`, started by the project's own button, only stands in for a Claude (cloud) that can't start there.
 * It is no pick then: remembering it would take Claude (cloud) away from the projects it works in.
 */
export function standsIn(agentId: string, choices: AgentChoices, context: AgentChoiceContext): boolean {
  const candidates = agentChoiceCandidates(choices, context);
  const wanted = wantedAgents(choices, context);
  const at = wanted.indexOf(agentId);
  return wanted.slice(0, at < 0 ? undefined : at).some((other) => !candidates.includes(other));
}

/** `agentChoiceCandidates` before any is left out. */
function wantedAgents(choices: AgentChoices, context: AgentChoiceContext): string[] {
  const { scope, place, defaultAgentId } = context;
  const remembered =
    scope === 'project' && place.project !== null
      ? choices.byProject[place.project]
      : scope === 'space' && place.space !== null
        ? choices.bySpace[place.space]
        : scope === 'everywhere' && defaultAgentId.length > 0 && choices.pickedOver === defaultAgentId
          ? choices.last
          : undefined;
  return [...new Set([remembered ?? '', defaultAgentId, choices.last])].filter((agentId) => agentId.length > 0);
}

/**
 * The agent a project's button starts: the first candidate still offered and not known to be missing,
 * else the computer's fallback (`fallbackAgent`: its default agent, then Claude), or null when every
 * offered agent is known to be missing.
 */
export function resolveAgentChoice<T extends { agentId: string }>(
  agents: readonly T[],
  choices: AgentChoices,
  context: AgentChoiceContext,
  defaults: AgentDefaults = UNKNOWN_AGENT_DEFAULTS,
): T | null {
  for (const agentId of agentChoiceCandidates(choices, context)) {
    const agent = agents.find((candidate) => candidate.agentId === agentId);
    if (agent !== undefined && !knownMissing(agent.agentId, defaults)) return agent;
  }
  return fallbackAgent(agents, defaults, context.onGithub);
}

function withBounded(map: Record<string, string>, key: string | null, agentId: string): Record<string, string> {
  if (key === null) return map;
  const next = { ...map };
  if (!(key in next)) {
    const keys = Object.keys(next).sort();
    while (keys.length >= MAX_REMEMBERED_AGENT_CHOICES) {
      const dropped = keys.shift();
      if (dropped !== undefined) delete next[dropped];
    }
  }
  next[key] = agentId;
  return next;
}

/**
 * Remembers a pick at `place`: for its project, for its Space, and as the last pick anywhere. The Default agent
 * started where nothing was picked is no pick.
 */
export function rememberAgentChoice(
  choices: AgentChoices,
  agentId: string,
  place: AgentChoicePlace,
  defaultAgentId: string,
): AgentChoices {
  const trimmed = agentId.trim();
  if (trimmed.length === 0) return choices;
  const remember = (map: Record<string, string>, key: string | null): Record<string, string> =>
    trimmed === defaultAgentId && (key === null || !(key in map)) ? map : withBounded(map, key, trimmed);
  return {
    last: trimmed,
    byProject: remember(choices.byProject, place.project),
    bySpace: remember(choices.bySpace, place.space),
    pickedOver: defaultAgentId,
  };
}

/** Reads a persisted map, keeping only string values. */
export function readAgentChoiceMap(value: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return map;
  for (const [key, agentId] of Object.entries(value)) {
    if (key.length > 0 && typeof agentId === 'string' && agentId.trim().length > 0) map[key] = agentId.trim();
  }
  return map;
}
