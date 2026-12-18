/**
 * Whether each connected computer is short of free disk or memory, as its gxserver says (`/api/readComputerLoad`,
 * `server/src/computer_load.rs`), for the notice at the bottom of the Sessions list. Read over the warm link only,
 * about once a minute while Sessions is on screen and the app is in front; a computer whose Ghostex predates the
 * endpoint is not asked again until the app restarts.
 *
 * CDXC:Resources 2026-12-16 DECISION: User: "move disk full and similar notifications to the bottom of the sidebar
 * please and show it as notification on phone and pc also for which machine has this issue. make clicking on it start
 * a session in "no project" folder with text written but not sent about fixing the storage being full". The phone
 * shows one notice per short computer at the bottom of its Sessions list, naming the computer, with Fix it.
 * SEE-ALSO: server/src/computer_load.rs (the reading and `fixDraft`), apps/desktop/src/app/computer_load_warning.rs
 * (the desktop's notice), src/machines/computerLoadFix.ts (Fix it).
 */

import { useEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { lookupMachineTarget } from '../analytics/recordEvent';
import { chatMachineLink } from '../chat/rust/machine-link';
import type { RpcAnswer } from '../chat/rust/transport';
import { showToast } from '../components/common/appToast';
import { ComputerLoadCopy } from '../copy';
import { useInventoryStore } from '../inventory/store';
import type { MachineConnectionTarget } from './credentials';

export const COMPUTER_LOAD_METHOD = 'readComputerLoad';
/** Hides what is low now until it clears, and answers the new reading (gxserver from 2026-12-16 on). */
export const DISMISS_COMPUTER_LOAD_METHOD = 'dismissComputerLoad';

const POLL_MS = 60_000;
/** A read newer than this is kept (a re-render or a second tick does not ask again). */
const FRESH_MS = 50_000;
const READ_TIMEOUT_MS = 10_000;

export type ComputerLoadMemorySummary = {
  usedMb: number;
  totalMb: number;
  swapUsedMb: number;
  tmpfsMb: number;
  topItemLabel: string | null;
  topItemMb: number | null;
};

export type ComputerLoad = {
  lowMemory: boolean;
  lowDisk: boolean;
  /** Free bytes on the home folder's volume; null when the computer could not read it. */
  freeDiskBytes: number | null;
  /** The computer's own name; null from a computer that predates it. */
  computerName: string | null;
  /** The fix message typed (never sent) into the new chat; null while the computer has room, or from an older one. */
  fixDraft: string | null;
  /** The fix chat Fix it already started while the computer is short, which a second Fix it opens; null when none (or an older computer). */
  fixSession: { projectId: string; sessionId: string } | null;
  /** Optional click action hint (`"resources"` when only memory is low on newer gxserver). */
  memoryAction: 'resources' | 'fixAgent' | null;
  /** Optional memory breakdown summary for the notice detail line. */
  memorySummary: ComputerLoadMemorySummary | null;
};

type Entry = { load: ComputerLoad | null; readAt: number; unsupported: boolean };

/** The lows the phone hides itself: while a hide is being sent, and for this app run on a computer that predates it. */
export type HiddenLows = { disk: boolean; memory: boolean };

export const useComputerLoadStore = create<{
  byMachineId: Record<string, Entry>;
  hiddenByMachineId: Record<string, HiddenLows>;
}>(() => ({ byMachineId: {}, hiddenByMachineId: {} }));

const reading = new Set<string>();

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

/** gxserver's answer, or null when it is no reading. */
export function parseComputerLoad(value: unknown): ComputerLoad | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.lowMemory !== 'boolean' && typeof raw.lowDisk !== 'boolean') return null;
  const free = raw.freeDiskBytes;
  return {
    lowMemory: raw.lowMemory === true,
    lowDisk: raw.lowDisk === true,
    freeDiskBytes: typeof free === 'number' && Number.isFinite(free) && free >= 0 ? free : null,
    computerName: text(raw.computerName)?.trim() ?? null,
    fixDraft: text(raw.fixDraft),
    fixSession: parseFixSession(raw.fixSession),
    memoryAction: raw.memoryAction === 'resources' ? 'resources' : raw.memoryAction === 'fixAgent' ? 'fixAgent' : null,
    memorySummary: parseMemorySummary(raw.memorySummary),
  };
}

function parseMemorySummary(value: unknown): ComputerLoadMemorySummary | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const usedMb = num(raw.usedMb);
  const totalMb = num(raw.totalMb);
  if (usedMb === null || totalMb === null || totalMb <= 0) return null;
  return {
    usedMb,
    totalMb,
    swapUsedMb: num(raw.swapUsedMb) ?? 0,
    tmpfsMb: num(raw.tmpfsMb) ?? 0,
    topItemLabel: text(raw.topItemLabel)?.trim() ?? null,
    topItemMb: num(raw.topItemMb),
  };
}

function parseFixSession(value: unknown): ComputerLoad['fixSession'] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const projectId = text(raw.projectId);
  const sessionId = text(raw.sessionId);
  return projectId === null || sessionId === null ? null : { projectId, sessionId };
}

/** Whether the reading asks for the notice. */
export function computerIsShort(load: ComputerLoad | null | undefined): load is ComputerLoad {
  return load != null && (load.lowDisk || load.lowMemory);
}

/** The reading as the notice shows it: without the lows the phone hides itself. */
export function visibleComputerLoad(
  load: ComputerLoad | null | undefined,
  hidden: HiddenLows | undefined,
): ComputerLoad | null {
  if (load == null) return null;
  if (hidden === undefined) return load;
  return { ...load, lowDisk: load.lowDisk && !hidden.disk, lowMemory: load.lowMemory && !hidden.memory };
}

/** Keeps `machineId`'s reading; a low the phone hid stays hidden only while the reading still has it. */
function keepReading(machineId: string, load: ComputerLoad | null, unsupported: boolean): void {
  useComputerLoadStore.setState((state) => {
    const hiddenByMachineId = { ...state.hiddenByMachineId };
    const hidden = hiddenByMachineId[machineId];
    if (hidden !== undefined) {
      const still = { disk: hidden.disk && load?.lowDisk === true, memory: hidden.memory && load?.lowMemory === true };
      if (still.disk || still.memory) hiddenByMachineId[machineId] = still;
      else delete hiddenByMachineId[machineId];
    }
    return {
      byMachineId: { ...state.byMachineId, [machineId]: { load, readAt: Date.now(), unsupported } },
      hiddenByMachineId,
    };
  });
}

function setHidden(machineId: string, hidden: HiddenLows | undefined): void {
  useComputerLoadStore.setState((state) => {
    const hiddenByMachineId = { ...state.hiddenByMachineId };
    if (hidden === undefined || (!hidden.disk && !hidden.memory)) delete hiddenByMachineId[machineId];
    else hiddenByMachineId[machineId] = hidden;
    return { hiddenByMachineId };
  });
}

/** Keeps a fix chat just started, so a second Fix it opens it before the next reading names it. */
export function noteFixSession(machineId: string, fixSession: { projectId: string; sessionId: string }): void {
  useComputerLoadStore.setState((state) => {
    const entry = state.byMachineId[machineId];
    if (entry?.load == null) return state;
    return { byMachineId: { ...state.byMachineId, [machineId]: { ...entry, load: { ...entry.load, fixSession } } } };
  });
}

/**
 * The notice's x: hides what is low on `machineId` now until it clears (`/api/dismissComputerLoad`). The card goes at
 * once; a computer that could not be reached shows it again with a toast, and one whose Ghostex predates the hide
 * keeps it hidden on this phone until the app restarts or that low clears. Never throws.
 *
 * CDXC:Resources 2026-12-16 WHY: any answered error counts as an older computer (an unknown endpoint answers
 * `notFound`, or a refusal for a path it does not allow remotely), so the card cannot be stuck on screen there.
 */
export async function dismissComputerLoad(machineId: string, name: string): Promise<void> {
  const state = useComputerLoadStore.getState();
  const load = state.byMachineId[machineId]?.load;
  const before = state.hiddenByMachineId[machineId];
  if (!computerIsShort(load)) return;
  setHidden(machineId, {
    disk: (before?.disk ?? false) || load.lowDisk,
    memory: (before?.memory ?? false) || load.lowMemory,
  });
  const target = lookupMachineTarget(machineId);
  if (target === null) return;
  let answer: RpcAnswer | null;
  try {
    answer = await chatMachineLink(target).rpc(DISMISS_COMPUTER_LOAD_METHOD, {}, READ_TIMEOUT_MS);
  } catch {
    answer = null;
  }
  if (answer === null || answer.error?.code === 'unreachable') {
    setHidden(machineId, before);
    showToast(ComputerLoadCopy.hideFailed(name), { error: true });
    return;
  }
  if (answer.error != null) return;
  const next = parseComputerLoad(answer.result);
  if (next !== null) keepReading(machineId, next, false);
}

/** Snoozes memory-low notices and pushes on `machineId` for `minutes` (default 120 = 2 hours). */
export async function snoozeComputerLoad(machineId: string, name: string, minutes = 120): Promise<void> {
  const state = useComputerLoadStore.getState();
  const before = state.hiddenByMachineId[machineId];
  setHidden(machineId, { disk: before?.disk ?? false, memory: true });
  const target = lookupMachineTarget(machineId);
  if (target === null) return;
  try {
    const answer = await chatMachineLink(target).rpc(
      DISMISS_COMPUTER_LOAD_METHOD,
      { snoozeMinutes: minutes },
      READ_TIMEOUT_MS,
    );
    if (answer.error == null) {
      const next = parseComputerLoad(answer.result);
      if (next !== null) keepReading(machineId, next, false);
    }
  } catch {
    setHidden(machineId, before);
    showToast(ComputerLoadCopy.hideFailed(name), { error: true });
  }
}

/** Free disk as the desktop writes it (`gigabytes` in computer_load_warning.rs): "4.2 GB", "12 GB". */
export function freeDiskLabel(bytes: number): string {
  const gigabytes = bytes / (1024 * 1024 * 1024);
  return gigabytes < 10 ? `${gigabytes.toFixed(1)} GB` : `${gigabytes.toFixed(0)} GB`;
}

/**
 * Reads one computer's load now over the warm link, and keeps it; the reading, or null when it gave none. A link that
 * is not up gives null without asking over SSH.
 */
export async function readComputerLoad(machine: MachineConnectionTarget): Promise<ComputerLoad | null> {
  const link = chatMachineLink(machine);
  if ((await link.route()) !== 'socket') return null;
  const answer = await link.rpc(COMPUTER_LOAD_METHOD, {}, READ_TIMEOUT_MS);
  const unsupported = answer.error?.code === 'notFound';
  const load = answer.error == null ? parseComputerLoad(answer.result) : null;
  // An unreachable computer keeps its last reading; the list hides it while it is not connected.
  if (answer.error?.code === 'unreachable') return null;
  keepReading(machine.id, load, unsupported);
  return load;
}

/** Reads `machineId` unless a fresh reading is kept, one read at a time. Never throws. */
async function refreshComputerLoad(machineId: string): Promise<void> {
  const before = useComputerLoadStore.getState().byMachineId[machineId];
  if (before?.unsupported === true) return;
  if (before !== undefined && Date.now() - before.readAt < FRESH_MS) return;
  if (reading.has(machineId)) return;
  const target = lookupMachineTarget(machineId);
  if (target === null) return;
  reading.add(machineId);
  try {
    await readComputerLoad(target);
  } catch {
    // Not read this time; the next tick asks again.
  } finally {
    reading.delete(machineId);
  }
}

/** The computers whose session list came from the computer just now (not from the cache, no error). */
export function useConnectedMachineIds(): string[] {
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  const key = Object.entries(inventories)
    .filter(([, inventory]) => inventory.summary !== null && inventory.lastError === null && !inventory.fromCache)
    .map(([machineId]) => machineId)
    .sort()
    .join('\n');
  return useMemo(() => (key.length === 0 ? [] : key.split('\n')), [key]);
}

/** Reads each connected computer's load about once a minute while `active` (Sessions focused) and the app is in front. */
export function useComputerLoadPolling(machineIds: readonly string[], active: boolean): void {
  const key = machineIds.join('\n');
  useEffect(() => {
    if (!active || key.length === 0) return undefined;
    const ids = key.split('\n');
    let inFront = AppState.currentState === 'active';
    const tick = (): void => {
      if (!inFront) return;
      for (const machineId of ids) void refreshComputerLoad(machineId);
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      inFront = state === 'active';
      tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [active, key]);
}
