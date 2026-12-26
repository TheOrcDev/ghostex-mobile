/**
 * The new-chat agent fallback's pure rules (no native imports, so it can be checked on its own).
 * Where the computer's defaults come from, and the user's decision behind them: ./agentDefaults.ts.
 */

/** What the phone knows about a computer's agents for the fallback; `null` fields are unknown. */
export type AgentDefaults = {
  /** The computer's default agent (installed), or null when it did not say. */
  defaultAgentId: string | null;
  /** Agents the computer says are not installed, or null when it did not say. */
  missing: readonly string[] | null;
};

export const UNKNOWN_AGENT_DEFAULTS: AgentDefaults = { defaultAgentId: null, missing: null };

/** The agent a computer's fallback puts first after its default one. */
const FALLBACK_FIRST_AGENT_ID = 'claude';

/** Claude on claude.ai's computers, which gets the code from GitHub. */
const CLOUD_AGENT_ID = 'claude-cloud';

/** Whether an `origin` remote is a repository on github.com. */
export function isGithubRemote(url: string | null | undefined): boolean {
  return /github\.com[/:][^/]+\/[^/]/.test(url ?? '');
}

/**
 * Whether a launch may start `agentId` when the user didn't pick it for this launch.
 *
 * CDXC:ClaudeCloud 2026-12-26 DECISION: User ("Do it", to "Coordinator and New session: don't pick Claude (cloud)
 * for a project without GitHub"): in a project that isn't on GitHub, Claude (cloud) isn't started by itself, also
 * not as a remembered pick. Picked for a launch, or as the Default agent, it still starts and says why it can't.
 * SEE-ALSO: packages/gx-core/src/sidebar_menu/agent_choice.rs (`starts_by_itself`, the desktop's same rule).
 */
export function startsByItself(agentId: string, onGithub: boolean): boolean {
  return onGithub || agentId !== CLOUD_AGENT_ID;
}

/**
 * The agent a launch falls back to when no remembered pick is offered: the computer's default agent,
 * then Claude, then the others in the computer's order, skipping every agent it says is not installed.
 * Null when every offered agent is known to be missing (the caller opens the agent menu instead).
 */
export function fallbackAgent<T extends { agentId: string }>(
  agents: readonly T[],
  defaults: AgentDefaults,
  onGithub = false,
): T | null {
  const usable = (agent: T): boolean =>
    startsByItself(agent.agentId, onGithub) &&
    (defaults.missing === null || !defaults.missing.includes(agent.agentId));
  const byId = (agentId: string | null): T | undefined =>
    agentId === null ? undefined : agents.find((agent) => agent.agentId === agentId && usable(agent));
  return byId(defaults.defaultAgentId) ?? byId(FALLBACK_FIRST_AGENT_ID) ?? agents.find(usable) ?? null;
}

/** Whether `agentId` is known to be missing on the computer, so a remembered pick of it is skipped. */
export function knownMissing(agentId: string, defaults: AgentDefaults): boolean {
  return defaults.missing !== null && defaults.missing.includes(agentId);
}
