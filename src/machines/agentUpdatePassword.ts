/**
 * The password sheet of an agent CLI update that needs sudo, without the app around it: what the
 * computer's answers (`/api/agentCliMaintenance`, `passwordPrompt…`) mean for the sheet.
 * SEE-ALSO: server/src/agent_cli/password_prompt.rs (what answers),
 * apps/desktop/src/app/window/agent_update_password_modal.rs (the desktop's twin).
 */

const COMMAND_PREFIX = 'agentSystemUpdate:';

/** The agents of a Run in terminal id that is a password update, or null for every other command. */
export function passwordUpdateAgentIds(commandId: string): string[] | null {
  if (!commandId.startsWith(COMMAND_PREFIX)) return null;
  const ids = commandId
    .slice(COMMAND_PREFIX.length)
    .split(',')
    .filter((id) => id !== '');
  return ids.length > 0 ? ids : null;
}

/** A Ghostex from before the sheet: it knows no such action and asks for an agent id first. */
export function tooOldForPasswordSheet(message: string): boolean {
  return message === 'Missing agent id.' || message === 'Unknown CLI action.';
}

export type OfferedUpdate = {
  id: string;
  name: string;
  /** Empty from a Ghostex that doesn't say. */
  from: string;
  to: string;
  /** The switch to the agent's own installer, which ends the password prompts; null when it has none. */
  switchTo: { manager: string; folder: string } | null;
};

export type PasswordOffer = {
  run: string;
  computer: string;
  /** "Claude and Codex", for the titles. */
  names: string;
  agents: OfferedUpdate[];
  /** One of that user's sudo rules may need no password: try before asking. */
  tryWithout: boolean;
  /** That computer can't take the password from here; open the terminal. */
  terminal: boolean;
};

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === 'object' && entry !== null) : [];
}

/** The computer's own wording of a list (password_runs.rs `joined`). */
function joined(names: string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function offeredUpdate(agent: Record<string, unknown>): OfferedUpdate {
  const offered = agent.switch as Record<string, unknown> | null | undefined;
  return {
    id: text(agent.id),
    name: text(agent.name),
    from: text(agent.from),
    to: text(agent.to) || text(agent.version),
    switchTo:
      typeof offered === 'object' && offered !== null
        ? { manager: text(offered.manager), folder: text(offered.folder) }
        : null,
  };
}

export function readPasswordOffer(result: unknown): PasswordOffer {
  const answer = (result ?? {}) as Record<string, unknown>;
  const agents = records(answer.agents).map(offeredUpdate);
  return {
    run: text(answer.run),
    computer: text(answer.computer),
    names: joined(agents.map((agent) => agent.name)),
    agents,
    tryWithout: answer.tryWithout === true,
    terminal: answer.terminal === true,
  };
}

export type PasswordStep =
  | { kind: 'opening' }
  | { kind: 'ask'; error: string | null }
  | { kind: 'running'; updating: boolean }
  | { kind: 'done'; message: string }
  /** `retry`: the update itself failed, so Try again can help. */
  | { kind: 'failed'; message: string; retry: boolean }
  | { kind: 'terminal' }
  /** "Set it up" on the finished sheet: what this agent's switch does. */
  | { kind: 'setUp'; agent: OfferedUpdate };

/** One reading of a sent update, as the sheet's next step. */
export function passwordStep(result: unknown): PasswordStep {
  const answer = (result ?? {}) as Record<string, unknown>;
  const message = text(answer.message);
  switch (answer.phase) {
    case 'updating':
      return { kind: 'running', updating: true };
    case 'succeeded':
      return { kind: 'done', message };
    case 'failed':
      return { kind: 'failed', message, retry: true };
    case 'wrongPassword':
      return { kind: 'ask', error: message };
    case 'password':
      return { kind: 'ask', error: null };
    case 'terminal':
      return { kind: 'terminal' };
    default:
      return { kind: 'running', updating: false };
  }
}

/** The offered agents with the versions the update ended on: the computer plans it again when it
 * starts, so it can install a newer one. A Ghostex that doesn't say keeps the offered ones. */
export function installedAgents(agents: OfferedUpdate[], result: unknown): OfferedUpdate[] {
  const versions = ((result as Record<string, unknown> | null)?.versions ?? {}) as Record<string, unknown>;
  return agents.map((agent) => ({ ...agent, to: text(versions[agent.id]) || agent.to }));
}

export function passwordOutput(result: unknown): string {
  return text((result as Record<string, unknown> | null)?.output);
}
