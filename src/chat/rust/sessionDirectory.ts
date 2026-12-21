/**
 * The session list the chat core names the other session from on a message between agents
 * (`Event::SessionDirectoryChanged` in `packages/gx-chat-core/src/event.rs`): every session the
 * phone's inventory knows, on every machine. The desktop host builds the same list from its
 * sidebar store (`apps/desktop/src/app/gx_chat/session_directory.rs`).
 */

import type { ChatKnownSession } from './core-types';
import { isCoordinatorWorker, type GhostexMobileSummary } from '../../contract/mobileSummary/session';
import { useInventoryStore, type MachineInventory } from '../../inventory/store';
import { machineDisplayLabel, useMachinesStore, type MachineRecord } from '../../machines/store';

type MachineDirectoryStamp = { summary: GhostexMobileSummary | null; offline: boolean };

let cachedSessions: ChatKnownSession[] = [];
let lastInventories: Record<string, MachineInventory> | null = null;
let lastMachines: readonly MachineRecord[] | null = null;
let lastStamps = new Map<string, MachineDirectoryStamp>();

function sameKnownSession(a: ChatKnownSession, b: ChatKnownSession): boolean {
  return (
    a.globalRef === b.globalRef &&
    a.projectId === b.projectId &&
    a.sessionId === b.sessionId &&
    a.title === b.title &&
    a.agentId === b.agentId &&
    a.agentName === b.agentName &&
    a.coordinator === b.coordinator &&
    a.mainCoordinator === b.mainCoordinator &&
    a.coordinatorWorker === b.coordinatorWorker &&
    a.activity === b.activity &&
    a.lifecycleState === b.lifecycleState &&
    a.activeAt === b.activeAt &&
    a.computer === b.computer &&
    a.projectName === b.projectName &&
    a.offline === b.offline
  );
}

function sameKnownSessions(a: readonly ChatKnownSession[], b: readonly ChatKnownSession[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!sameKnownSession(a[i]!, b[i]!)) return false;
  }
  return true;
}

/** The inventory's sessions as the core reads them. */
export function currentSessionDirectory(): ChatKnownSession[] {
  const inventories = useInventoryStore.getState().inventoriesByMachineId;
  const machines = useMachinesStore.getState().machines;
  // Shared across every warm chat's subscriber: the first computes once, the rest hit O(1).
  if (inventories === lastInventories && machines === lastMachines) return cachedSessions;
  const entries = Object.entries(inventories);
  // A `loadedAt` heartbeat or `refreshing` toggle leaves every computer's summary and offline bit unchanged.
  if (machines === lastMachines && entries.length === lastStamps.size) {
    let unchanged = true;
    for (let i = 0; i < entries.length; i += 1) {
      const [machineId, inventory] = entries[i]!;
      const stamp = lastStamps.get(machineId);
      const offline = !inventory.hasLoaded || inventory.lastError !== null;
      if (stamp === undefined || stamp.summary !== inventory.summary || stamp.offline !== offline) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) {
      lastInventories = inventories;
      return cachedSessions;
    }
  }

  const sessions: ChatKnownSession[] = [];
  const nextStamps = new Map<string, MachineDirectoryStamp>();
  for (let i = 0; i < entries.length; i += 1) {
    const [machineId, inventory] = entries[i]!;
    // The `+` picker offers sessions on the other computers by name, and none on a computer whose
    // last poll failed (the sessions list's own test for a computer that is not connected).
    const machine = machines.find((candidate) => candidate.id === machineId);
    const computer = machine !== undefined ? machineDisplayLabel(machine) : '';
    const offline = !inventory.hasLoaded || inventory.lastError !== null;
    nextStamps.set(machineId, { summary: inventory.summary, offline });
    const list = inventory.summary?.sessions;
    if (list === undefined) continue;
    for (let j = 0; j < list.length; j += 1) {
      const session = list[j]!;
      sessions.push({
        globalRef: session.globalRef,
        projectId: session.projectId,
        sessionId: session.sessionId,
        title: session.displayTitle || session.title,
        agentId: session.agent,
        agentName: session.agentName,
        coordinator: session.isCoordinator === true,
        // The `+` picker's "Main" (gx-chat-core `choice_detail`).
        mainCoordinator: session.isMainCoordinator === true,
        // Its own chat draws messages between agents as bubbles (gx-chat-core `extras::agent_message_bubbles`).
        coordinatorWorker: isCoordinatorWorker(session),
        // The composer's `+` picker shows each session's state, newest first.
        activity: session.activity,
        // A released Native chat reads like any idle chat (CDXC:SessionSleep 2026-11-27 in components/sessions/SessionRow.tsx).
        lifecycleState: session.isSleeping ? (session.nonCliMode === true ? 'running' : 'sleeping') : session.status,
        activeAt: session.lastInteractionAt || session.lastActiveAt,
        computer,
        projectName: session.projectName,
        offline,
      });
    }
  }
  lastInventories = inventories;
  lastMachines = machines;
  lastStamps = nextStamps;
  if (!sameKnownSessions(sessions, cachedSessions)) cachedSessions = sessions;
  return cachedSessions;
}

/** Calls `listener` with the directory whenever a session is added, removed or renamed. */
export function subscribeSessionDirectory(listener: (sessions: ChatKnownSession[]) => void): () => void {
  let last = currentSessionDirectory();
  return useInventoryStore.subscribe((state, previous) => {
    if (state.inventoriesByMachineId === previous.inventoriesByMachineId) return;
    const next = currentSessionDirectory();
    if (next === last) return;
    last = next;
    listener(next);
  });
}

/**
 * The phone's computer a session on another computer than the chat's runs on, by its Global Ref
 * (`<serverId>:<projectId>:<sessionId>`), for a mention pill's `openAgentSession` that names a
 * `serverId` (`open_mentioned_session` in gx-chat-core `transcript/actions.rs`); `null` when no
 * computer the phone polls has it.
 */
export function machineIdOfGlobalRef(globalRef: string): string | null {
  for (const [machineId, inventory] of Object.entries(useInventoryStore.getState().inventoriesByMachineId)) {
    if ((inventory.summary?.sessions ?? []).some((session) => session.globalRef === globalRef)) return machineId;
  }
  return null;
}
