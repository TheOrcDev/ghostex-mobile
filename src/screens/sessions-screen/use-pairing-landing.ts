/**
 * Ends a new computer's pairing in a ready Native Chat (CDXC:RemotePairing 2026-12-06 in src/machines/justPaired.ts).
 *
 * Sessions opens first, as before. Once the new computer's first list arrives (and the first-run Experience card,
 * when it shows, has been answered), this opens the computer's newest running session that has a chat view, through
 * the list's own tap (so the person's Default Agent View still decides chat or terminal), or else an empty chat draft
 * on that computer (`openPairingChat`: deferred, so no agent starts until the first message). Nothing is opened when
 * the person has left Sessions meanwhile, when the list does not arrive within `LANDING_WINDOW_MS`, or when the
 * computer has no project to start in: the person stays on Sessions, as before.
 */

import { useEffect, useRef } from 'react';

import { visibleSessions, type GhostexMobileSummary, type GhostexSession } from '../../contract/mobileSummary';
import type { MachineInventory } from '../../inventory/store';
import { useJustPairedStore } from '../../machines/justPaired';
import { useMachinesStore, type MachineRecord } from '../../machines/store';
import { useSettingsStore } from '../../settings/store';
import { sessionHasChatView } from '../terminal-screen/session-lookups';
import { isBrowserSession, isRunningSession } from './sidebar-menus';

/** How long after pairing a landing may still happen (the Experience card can hold it this long too). */
const LANDING_WINDOW_MS = 3 * 60 * 1000;

function newestOf(session: GhostexSession): number {
  let newest = 0;
  for (const value of [session.lastInteractionAt, session.lastActiveAt, session.updatedAt, session.createdAt]) {
    const at = value.length > 0 ? Date.parse(value) : Number.NaN;
    if (!Number.isNaN(at) && at > newest) newest = at;
  }
  return newest;
}

/** The computer's most recently used running session that has a chat view, or null. */
export function newestChatSession(summary: GhostexMobileSummary): GhostexSession | null {
  let best: GhostexSession | null = null;
  let bestAt = -1;
  for (const session of visibleSessions(summary.sessions)) {
    if (isBrowserSession(session) || !isRunningSession(session) || !sessionHasChatView(session)) continue;
    const at = newestOf(session);
    if (at > bestAt) {
      best = session;
      bestAt = at;
    }
  }
  return best;
}

export function usePairingLanding({
  focused,
  inventoriesByMachineId,
  openSession,
  openNewChat,
}: {
  focused: boolean;
  inventoriesByMachineId: Readonly<Record<string, MachineInventory>>;
  openSession: (target: MachineRecord, session: GhostexSession) => void;
  openNewChat: (machineId: string) => boolean;
}): void {
  const landing = useJustPairedStore((state) => state.landing);
  const experiencePending = useSettingsStore((state) => !state.hydrated || !state.settings.experienceAsked);
  /** Sessions was on screen while this landing waited: leaving it afterwards cancels the landing. */
  const seenFocused = useRef<number | null>(null);

  useEffect(() => {
    if (landing === null) return;
    const clear = () => useJustPairedStore.getState().clearLanding();
    const left = LANDING_WINDOW_MS - (Date.now() - landing.at);
    if (left <= 0) {
      clear();
      return;
    }
    if (!focused) {
      if (seenFocused.current === landing.at) clear();
      return;
    }
    seenFocused.current = landing.at;
    const expire = setTimeout(clear, left);
    if (experiencePending) return () => clearTimeout(expire);
    const inventory = inventoriesByMachineId[landing.machineId];
    const summary = inventory?.summary ?? null;
    if (!inventory?.hasLoaded || inventory.fromCache || summary === null || inventory.lastError !== null) {
      return () => clearTimeout(expire);
    }
    clearTimeout(expire);
    clear();
    const machine = useMachinesStore.getState().machines.find((entry) => entry.id === landing.machineId) ?? null;
    if (machine === null) return;
    const session = newestChatSession(summary);
    if (session !== null) openSession(machine, session);
    else openNewChat(machine.id);
    return undefined;
  }, [landing, focused, experiencePending, inventoriesByMachineId, openSession, openNewChat]);
}
