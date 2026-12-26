/**
 * Session-attention acknowledgement (desktop parity): tapping a session row in
 * the sessions drawer or a terminal tab clears that session's attention
 * status, exactly like clicking a session in the desktop gpui sidebar. Runs
 * `ghostex acknowledge-session-attention` and optimistically clears the local
 * inventory dot; the poll loop restores server truth if the CLI call fails.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import { acknowledgeAttentionCommand, acknowledgeCoordinatorThreadsCommand } from '../commands/ghostexCli';
import { runGhostexCli } from '../components/sessions/cli';
import {
  displayStatus,
  hasQuestion,
  NO_SUMMARY_CAPABILITIES,
  type GhostexSession,
  type GhostexSummaryCapabilities,
} from '../contract/mobileSummary';
import { isDemoMachine } from '../demo/identity';
import { useInventoryStore } from '../inventory/store';
import { useMachinesStore } from '../machines/store';
import type { MachineRecord } from '../machines/store';
import { useTerminalStore } from './sessions';

const TERMINAL_ESCAPE_RPC_TIMEOUT_MS = 5_000;

/**
 * Fire-and-forget: no-op unless the session's current display status is
 * `attention` (matching the desktop's acknowledge guard, which never clears
 * working/done/error states on click).
 */
export function acknowledgeSessionAttention(machineId: string, sessionId: string): void {
  const summary = useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary;
  const sessions = summary?.sessions ?? [];
  const session = sessions.find((entry) => entry.sessionId === sessionId);
  if (session === undefined) return;
  const machine = useMachinesStore.getState().machines.find((entry) => entry.id === machineId);
  if (machine === undefined) return;
  acknowledgeRemoteSubworkers(machineId, session);
  if (hasFinishedThread(sessions, session, summary?.capabilities ?? NO_SUMMARY_CAPABILITIES)) {
    void runGhostexCli(machine, acknowledgeCoordinatorThreadsCommand(session.globalRef))
      .then(() => useInventoryStore.getState().refreshMachine(machine))
      .catch(() => {
        // Best effort, like the desktop's: the threads keep their dot until the next view.
      });
  }
  if (displayStatus(session) !== 'attention') return;
  clearAttention(machine, sessionId);
}

function clearAttention(machine: MachineRecord, sessionId: string): void {
  useInventoryStore.getState().acknowledgeAttentionLocally(machine.id, sessionId);
  void runGhostexCli(machine, acknowledgeAttentionCommand(sessionId))
    .then(() => useInventoryStore.getState().refreshMachine(machine))
    .catch(() => {
      // Failed acknowledge: the cleared fingerprint makes the next poll
      // restore the server-side attention state.
    });
}

/**
 * Bare Escape pressed in the phone's SSH terminal (key bar or command pad): clears any local
 * attention dot immediately and reports `event: "escape"` to gxserver over the computer's HTTP
 * forward so an interrupted turn settles to idle without raising a blue finished dot or
 * notification, matching desktop (`gx_store_terminal_escape`) and web (`terminal_ws.rs`).
 */
export function reportTerminalEscape(sessionKey: string): void {
  const tab = useTerminalStore.getState().tabs.find((entry) => entry.sessionKey === sessionKey);
  if (tab === undefined || tab.kind !== 'attach' || tab.ghostexSessionId === undefined) return;
  const sessionId = tab.ghostexSessionId;
  const machine = useMachinesStore.getState().machines.find((entry) => entry.id === tab.machineId);
  if (machine === undefined || isDemoMachine(machine)) return;
  const session = useInventoryStore
    .getState()
    .inventoriesByMachineId[machine.id]?.summary?.sessions.find((entry) => entry.sessionId === sessionId);
  const projectId = tab.ghostexProjectId?.trim() || session?.projectId.trim() || '';
  if (projectId.length === 0) return;
  if (session !== undefined && displayStatus(session) === 'attention') {
    useInventoryStore.getState().acknowledgeAttentionLocally(machine.id, sessionId);
  }
  void (async () => {
    const link = chatMachineLink(machine);
    const route = await link.routeOrRepair();
    if (route !== 'socket') return;
    await link.rpc(
      'updateAgentActivity',
      {
        projectId,
        sessionId,
        event: 'escape',
      },
      TERMINAL_ESCAPE_RPC_TIMEOUT_MS,
    );
  })().catch(() => {
    // Best effort: the Escape keystroke already went straight to the SSH terminal.
  });
}

/**
 * Viewing a session marks the finished turns of its subworkers on other computers seen, each on its own computer
 * (gx-core `attention::acknowledge_remote_subworkers`).
 */
function acknowledgeRemoteSubworkers(machineId: string, session: GhostexSession): void {
  const refs = new Set(
    session.coordinatorRemoteThreads.filter((thread) => thread.isSubworker).map((thread) => thread.globalRef),
  );
  if (refs.size === 0) return;
  const { inventoriesByMachineId } = useInventoryStore.getState();
  for (const machine of useMachinesStore.getState().machines) {
    if (machine.id === machineId) continue;
    const { sessions = [], capabilities = NO_SUMMARY_CAPABILITIES } = inventoriesByMachineId[machine.id]?.summary ?? {};
    for (const subworker of sessions) {
      // Not `acknowledgeSessionAttention`: a helper asleep after its turn shows as asleep there, dot or not.
      if (refs.has(subworker.globalRef) && isFinishedUnseen(subworker, capabilities))
        clearAttention(machine, subworker.sessionId);
    }
  }
}

/** A finished turn the user may not have seen: no question card, and not gxserver's `waiting`. */
function isFinishedUnseen(session: GhostexSession, capabilities: GhostexSummaryCapabilities): boolean {
  return (
    session.activity === 'attention' &&
    !session.awaitingApproval &&
    !hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer) &&
    session.coordinatorThreadState !== 'waiting'
  );
}

/**
 * Whether the session is an orchestrator, or a chat that opened subworkers, with one under it (at any depth) that may hold a
 * finished turn the user has not seen: in attention, no question card, and not gxserver's `waiting` (a permission
 * prompt or a bell). gxserver decides
 * which really finished, since only it knows why a session is in attention.
 * CDXC:Coordinators 2026-10-24 SEE-ALSO: the user's decision on `acknowledge_coordinator_threads` in server/src/coordinators/seen_threads.rs ("when i see the main thread itself then that should clear the blue dot on all the sub threads below it"); the desktop's twin is gx-core `attention::has_finished_thread`.
 */
function hasFinishedThread(
  sessions: readonly GhostexSession[],
  coordinator: GhostexSession,
  capabilities: GhostexSummaryCapabilities,
): boolean {
  if ((!coordinator.isCoordinator && !coordinator.isLead) || coordinator.globalRef.length === 0) return false;
  const key = (projectId: string, sessionId: string) => JSON.stringify([projectId, sessionId]);
  // A subworker nests by the lead fields; a session merely linked to a lead keeps its own row and dot.
  const isUnder = (thread: GhostexSession, parent: GhostexSession) =>
    thread.coordinatorSessionId !== '' || !thread.isSubworker
      ? thread.coordinatorProjectId === parent.projectId && thread.coordinatorSessionId === parent.sessionId
      : thread.leadProjectId === parent.projectId && thread.leadSessionId === parent.sessionId;
  const visited = new Set([key(coordinator.projectId, coordinator.sessionId)]);
  const pending = [coordinator];
  for (let parent = pending.pop(); parent !== undefined; parent = pending.pop()) {
    for (const thread of sessions) {
      if (!isUnder(thread, parent)) continue;
      const threadKey = key(thread.projectId, thread.sessionId);
      if (visited.has(threadKey)) continue;
      visited.add(threadKey);
      if (isFinishedUnseen(thread, capabilities)) return true;
      pending.push(thread);
    }
  }
  return false;
}
