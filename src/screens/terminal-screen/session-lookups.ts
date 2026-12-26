/**
 * TerminalScreen overlay/constant model and the pure session-lookup helpers,
 * moved verbatim from src/screens/TerminalScreen.tsx.
 */

import { useRef } from 'react';

import { findMachineRecord } from '../../cloudBoxes/store';
import { resolveAgentIconId, type GhostexMobileSummary, type GhostexSession } from '../../contract/mobileSummary';
import { isSessionChatSupportedAgent } from '../../chat/session-chat-helpers';
import { claudeCloudTakesTask } from '../../contract/claudeCloud';
import { useInventoryStore } from '../../inventory/store';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { useMachinesStore, type MachineRecord } from '../../machines/store';
import { attachSessionKey, useTerminalStore, type TerminalTab } from '../../terminal/sessions';

/** Which Agent Actions surface (if any) is on top of the terminal screen. */
export type AgentOverlay =
  | { kind: 'none' }
  | { kind: 'rename'; error: string | null }
  | { kind: 'delayedSend' }
  /** The ⋯ menu's Skills list; `rows` is null while gxserver's skill read runs. */
  | { kind: 'skills'; rows: TerminalSkillRow[] | null; error: string | null };

/** One Ghostex skill the terminal's Skills list types into the agent's input. */
export type TerminalSkillRow = { name: string; invocation: string };

/**
 * The Ghostex skills among `ghostex read-session-chat-skills` output: the ones gxserver marks
 * `ghostex`, each once, by name (gx-chat-core `composer/ghostex_skills.rs` keeps the same rule).
 */
export function terminalSkillRows(output: unknown): TerminalSkillRow[] {
  const skills = (output as { skills?: unknown } | null)?.skills;
  const rows: TerminalSkillRow[] = [];
  for (const skill of Array.isArray(skills) ? skills : []) {
    const { ghostex, name, invocation } = (skill ?? {}) as { ghostex?: unknown; name?: unknown; invocation?: unknown };
    if (ghostex !== true || typeof name !== 'string' || typeof invocation !== 'string') continue;
    if (!rows.some((row) => row.name === name)) rows.push({ name, invocation });
  }
  return rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export const AGENT_OVERLAY_NONE: AgentOverlay = { kind: 'none' };

/**
 * A finished Export run, as the result sheet needs it. The markdown file lives
 * on the machine.
 */
export type ExportedTranscript = {
  /** Session the transcript came from — the sheet's subtitle. */
  sessionTitle: string;
  /** Absolute path of the exported markdown file on the machine. */
  path: string;
};

export const HEADER_HEIGHT = 44;
/** The header row's side padding. */
export const HEADER_PADDING = 4;
/** Deliberate separation between the Android IME boundary and the screen's bottom edge. */
export const ANDROID_KEYBOARD_GAP = 3;
/** How long an onSingleTap keeps the key bar optimistic before keyboard events decide. */
export const TAP_KEYBOARD_HINT_TIMEOUT_MS = 1500;

/** A saved computer, or a Cloud Box's hidden machine (`cloudbox:<boxId>`, cloudBoxes/store.ts). */
export function machineRecordFor(machineId: string): MachineRecord | null {
  return findMachineRecord(machineId);
}

export function machineTargetFor(machineId: string): MachineConnectionTarget | null {
  const record = machineRecordFor(machineId);
  if (record === null) return null;
  return {
    id: record.id,
    host: record.host,
    username: record.username,
    port: record.port,
    transport: record.transport,
  };
}

/**
 * `machineTargetFor` for a component: the same object across renders while the machine's
 * connection fields stay the same, so props and hook dependencies built on it stay put.
 *
 * CDXC:SavedPrompts 2026-11-03 WHY:
 * The terminal screen re-renders every few seconds while an agent works (the transcript, the
 * working timer), and a fresh target each time re-ran every effect keyed on it: the Saved prompts
 * sheet went back to its loading spinner and reloaded on each render, so on Android it flashed
 * between its full height and the spinner's short one.
 */
export function useMachineTarget(machineId: string | null): MachineConnectionTarget | null {
  const next = machineId === null ? null : machineTargetFor(machineId);
  const kept = useRef(next);
  if (!sameMachineTarget(kept.current, next)) kept.current = next;
  return kept.current;
}

function sameMachineTarget(a: MachineConnectionTarget | null, b: MachineConnectionTarget | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.id === b.id &&
    a.host === b.host &&
    a.username === b.username &&
    a.port === b.port &&
    a.transport === b.transport &&
    a.tailscaleSsh === b.tailscaleSsh
  );
}

/**
 * Folder of the session shown in `tab` ('' when unknown): a shell tab reuses
 * its own starting directory; an attach tab resolves its session's project
 * path from the machine inventory.
 */
export function sessionFolderFor(tab: TerminalTab | null): string {
  if (tab === null) return '';
  if (tab.kind === 'shell') return tab.cwd ?? '';
  if (tab.ghostexSessionId === undefined) return '';
  const summary = useInventoryStore.getState().inventoriesByMachineId[tab.machineId]?.summary;
  if (summary === null || summary === undefined) return '';
  const session = summary.sessions.find((entry) => entry.sessionId === tab.ghostexSessionId);
  if (session === undefined) return '';
  const project = summary.projects.find((entry) => entry.projectId === session.projectId);
  return project?.path ?? '';
}

/**
 * Resolved agent icon id of the session shown in `tab` ('terminal' when it is
 * a shell tab or the session is unknown) — drives the Befehlspad's Agent
 * layer (iOS) and the key bar's agent-hotkey page (Android). Pure so the
 * screen can subscribe to it as an inventory selector.
 */
export function sessionAgentIdFor(tab: TerminalTab | null, summary: GhostexMobileSummary | null | undefined): string {
  if (tab === null || tab.ghostexSessionId === undefined) return 'terminal';
  const session = summary?.sessions.find((entry) => entry.sessionId === tab.ghostexSessionId);
  if (session === undefined) return tab.ghostexAgentId ?? 'terminal';
  return resolveAgentIconId(session.agentIcon, session.agentName.length > 0 ? session.agentName : session.agent);
}

/**
 * Whether `session` has a Chat View at all: a chat-supported agent with a project, not running in an
 * agentbox box, or a Claude cloud session waiting for its task (CDXC:ClaudeCloud in
 * contract/claudeCloud.ts). The Terminal screen's `chatCapable` rule.
 */
export function sessionHasChatView(session: GhostexSession): boolean {
  if (session.projectId.length === 0) return false;
  if (claudeCloudTakesTask(session.claudeCloud)) return true;
  const agentId = resolveAgentIconId(
    session.agentIcon,
    session.agentName.length > 0 ? session.agentName : session.agent,
  );
  if (!isSessionChatSupportedAgent(agentId)) return false;
  return session.agentbox === undefined || session.agentbox.pending === true;
}

/**
 * Whether tapping `session` opens it in Chat View: the same rule as the Terminal screen's
 * `chatCapable` and `chatModeActive` (`sessionHasChatView`, and Chat View chosen for the tab or by the
 * Default Agent View setting).
 */
export function sessionOpensInChatView(sessionKey: string, session: GhostexSession): boolean {
  if (!sessionHasChatView(session)) return false;
  // A Claude cloud session waiting for its task takes it in Chat View, unless this session was
  // switched to its terminal.
  if (claudeCloudTakesTask(session.claudeCloud)) {
    return useTerminalStore.getState().sessionViewModeBySessionKey[sessionKey] !== 'terminal';
  }
  return useTerminalStore.getState().chatModeArmed(sessionKey);
}

/**
 * gxserver projectId of the session shown in `tab` ('' while the inventory
 * has not resolved it) — the Session Chat CLI verbs address sessions by the
 * (projectId, sessionId) pair.
 */
export function sessionProjectIdFor(tab: TerminalTab | null, summary: GhostexMobileSummary | null | undefined): string {
  if (tab === null || tab.ghostexSessionId === undefined) return '';
  const held = heldProjects.get(attachSessionKey(tab.machineId, tab.ghostexSessionId));
  if (held !== undefined) return held;
  const session = summary?.sessions.find((entry) => entry.sessionId === tab.ghostexSessionId);
  return session?.projectId ?? tab.ghostexProjectId ?? '';
}

const heldProjects = new Map<string, string>();

/**
 * Shows a chat in `projectId`, whatever its computer lists, until the returned function is called.
 *
 * CDXC:Drafts 2026-12-26 WHY: while a new chat's move is not known yet, the list can already have it in its new project. The screen then closed the chat that holds the message and opened an empty one, and the message went to the closed one.
 */
export function holdSessionProject(machineId: string, sessionId: string, projectId: string): () => void {
  const key = attachSessionKey(machineId, sessionId);
  heldProjects.set(key, projectId);
  return () => {
    heldProjects.delete(key);
  };
}

/**
 * Full inventory record of the session shown in `tab` (null while unknown) —
 * the Agent Actions menu needs its live title, sleep state, delayed-send
 * countdown, and activity. Pure so the screen can subscribe to it: the record
 * is the same object identity until the machine's inventory changes.
 */
export function sessionRecordFor(
  tab: TerminalTab | null,
  summary: GhostexMobileSummary | null | undefined,
): GhostexSession | null {
  if (tab === null || tab.ghostexSessionId === undefined) return null;
  if (summary === null || summary === undefined) return null;
  return summary.sessions.find((entry) => entry.sessionId === tab.ghostexSessionId) ?? null;
}

/**
 * Whether the session shown in `tab` offers its Chat View on the Terminal screen (the chat/terminal toggle): an agent
 * session with a resolved (projectId, sessionId) identity whose agent has a chat projection. CDXC:AgentBox 2026-10-01
 * SEE-ALSO: gx-core's `session_chat_view_unavailable`. A box session's agent runs in its box, so no transcript exists
 * here and it stays on its terminal; a draft whose box only starts with its first message (`pending`) keeps chat until
 * that message.
 */
export function tabChatCapable(tab: TerminalTab | null, summary: GhostexMobileSummary | null | undefined): boolean {
  if (tab === null || tab.kind !== 'attach' || tab.ghostexSessionId === undefined) return false;
  if (sessionProjectIdFor(tab, summary).length === 0) return false;
  if (!isSessionChatSupportedAgent(sessionAgentIdFor(tab, summary))) return false;
  const session = sessionRecordFor(tab, summary);
  return !(session?.agentbox !== undefined && session.agentbox.pending !== true);
}

export function patchTab(sessionKey: string, patch: Partial<TerminalTab>): void {
  useTerminalStore.setState((state) => ({
    tabs: state.tabs.map((tab) => (tab.sessionKey === sessionKey ? { ...tab, ...patch } : tab)),
  }));
}
