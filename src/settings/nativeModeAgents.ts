/** The agents Settings › Agents lists, each with a page of its own (screens/settings/AgentPage.tsx). Plain data. */

export type NativeModeFamily =
  | 'claude'
  | 'codex'
  | 'antigravity'
  | 'opencode'
  | 'grok'
  | 'hermes'
  | 'pi'
  | 'omp'
  | 'muse';

// CDXC:AgentLauncher 2026-12-03 DECISION: Cursor CLI is no longer offered for new chats, because
// Cursor's terminal agent is now part of Grok Build (the user's pick on the Cursor CLI page). Keep old saved mode keys intact.
export const NATIVE_MODE_AGENTS: readonly { family: NativeModeFamily; label: string }[] = [
  { family: 'claude', label: 'Claude Code' },
  { family: 'codex', label: 'Codex' },
  { family: 'antigravity', label: 'Antigravity' },
  { family: 'opencode', label: 'OpenCode' },
  { family: 'grok', label: 'Grok Build' },
  { family: 'hermes', label: 'Hermes Agent' },
  { family: 'pi', label: 'Pi Agent' },
  { family: 'omp', label: 'OMP' },
  { family: 'muse', label: 'Muse Code' },
];
