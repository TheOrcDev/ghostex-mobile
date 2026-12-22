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

export type PasswordOffer = {
  run: string;
  title: string;
  /** "Claude and Codex", for the titles after the first. */
  names: string;
  reason: string;
  computer: string;
  agentIds: string[];
  /** One of that user's sudo rules may need no password: try before asking. */
  tryWithout: boolean;
  /** That computer can't take the password from here; open the terminal. */
  terminal: boolean;
  skipText: string;
  skipLinks: { label: string; url: string }[];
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

export function readPasswordOffer(result: unknown): PasswordOffer {
  const answer = (result ?? {}) as Record<string, unknown>;
  const skip = (answer.skip ?? {}) as Record<string, unknown>;
  return {
    run: text(answer.run),
    title: text(answer.title),
    names: joined(records(answer.agents).map((agent) => text(agent.name))),
    reason: text(answer.reason),
    computer: text(answer.computer),
    agentIds: records(answer.agents).map((agent) => text(agent.id)),
    tryWithout: answer.tryWithout === true,
    terminal: answer.terminal === true,
    skipText: text(skip.text),
    skipLinks: records(skip.links)
      .map((link) => ({ label: text(link.label), url: text(link.url) }))
      .filter((link) => link.url.startsWith('https://')),
  };
}

export type PasswordStep =
  | { kind: 'opening' }
  | { kind: 'ask'; error: string | null }
  | { kind: 'running'; updating: boolean }
  | { kind: 'done'; message: string }
  /** `retry`: the update itself failed, so Try again can help. */
  | { kind: 'failed'; message: string; retry: boolean }
  | { kind: 'terminal' };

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

export function passwordOutput(result: unknown): string {
  return text((result as Record<string, unknown> | null)?.output);
}
