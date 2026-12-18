/**
 * Each connected computer's link health: its round trip, measured with one small request every 15 s while the
 * Sessions poll runs (every 10 s while a computer is marked slow so recovery clears promptly), the times its link
 * dropped, and the Easy Connect path it is on. `connectionHealthModel.ts` holds the slow rule; the Sessions screen's
 * computer icons and the Connections sheet read this store.
 *
 * CDXC:RemoteMachines 2026-11-12 WHY:
 * The round trip is timed on what the phone already asks of every computer, never a new kind of request: gxserver's
 * open `GET /api/health` over the chat link's port forward when the computer has one (the chat's own quiet check), else
 * an `echo` over SSH on legacy computers (the reconnect's probe, so it adds a process start to the time). Nothing is
 * measured while a heavy transfer holds the link (`linkActivity.ts`): a probe queued behind an upload measures the
 * upload.
 *
 * CDXC:RemoteMachines 2026-12-17 WHY:
 * Issue #1806: probing at T+0 ms on every foreground return measured the recovery/WebSocket/sync burst instead of the
 * link, a global `running` lock let one reconnecting computer starve health checks for every other computer, and
 * `slowSince` never reset on background return, disconnect, reconnect, or network change. Probes now wait out a short
 * foreground/connect settle window, run staggered per computer without dialing SSH, discard samples overlapped by a
 * transfer, backgrounding, or connection change, and reset cleanly on lifecycle/route transitions.
 */

import { AppState, Platform, type AppStateStatus } from 'react-native';
import { create } from 'zustand';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { logAppEvent } from '../app/appLog';
import { networkChangesHeard } from '../app/networkChanges';
import { chatMachineLink, onChatLinkCutOff } from '../chat/rust/machine-link';
import { isCloudBoxMachineId } from '../cloudBoxes/types';
import { isDemoMachine } from '../demo/identity';
import { useInventoryStore, type MachineInventory } from '../inventory/store';
import { connectionGeneration, withCommandChannel } from '../remote/channelBudget';
import { linkTransferring, linkTransferVersion } from '../remote/linkActivity';
import {
  emptyHealth,
  evaluateHealth,
  onAppResume,
  onConnectionReset,
  SLOW_ROUND_TRIP_MS,
  withDrop,
  withSample,
  type MachineHealth,
} from './connectionHealthModel';
import { readEasyConnectPath, type EasyConnectPath } from './easyConnectPathModel';
import { useMachineRoutes } from './easyConnectRoute';
import { onPairingChanged } from './pairingEpoch';
import { machineDisplayLabel, useMachinesStore, type MachineRecord } from './store';

const CHECK_EVERY_MS = 15_000;
/** Recheck faster while any computer is flagged slow so genuine recovery clears promptly. */
const SLOW_CHECK_EVERY_MS = 10_000;
/** A check with no answer by then counts as this slow. */
const CHECK_TIMEOUT_MS = 5_000;
/** Wait after startup, foreground return, or network change so recovery bursts settle before timing RTT. */
const RESUME_SETTLE_MS = 5_000;
/** Wait after a computer connects or recovers so its initial stream/sync burst settles before timing RTT. */
const CONNECT_SETTLE_MS = 5_000;
/** Small stagger between computers so multi-machine probes do not contend on the same uplink or JS tick. */
const MACHINE_STAGGER_MS = 250;

type HealthState = {
  byId: Record<string, MachineHealth>;
  /** The Easy Connect path each computer on Easy Connect is on; absent when unknown. */
  paths: Record<string, EasyConnectPath>;
};

export const useConnectionHealth = create<HealthState>(() => ({ byId: {}, paths: {} }));

function machineLabel(machineId: string, machine?: MachineRecord): string {
  const resolved = machine ?? useMachinesStore.getState().machines.find((entry) => entry.id === machineId);
  return resolved === undefined ? machineId : machineDisplayLabel(resolved);
}

function logSlowTransition(
  machineId: string,
  before: MachineHealth,
  after: MachineHealth,
  machine?: MachineRecord,
  clearedWhy?: string,
): void {
  if ((before.slowSince === null) === (after.slowSince === null)) return;
  const name = machineLabel(machineId, machine);
  logAppEvent(
    after.slowSince === null
      ? `Connection: ${name} is fine again${clearedWhy ? ` (${clearedWhy})` : ''}`
      : `Connection: ${name} is slow (${after.slowReason === 'drops' ? 'dropped twice in 5 min' : `round trip over ${SLOW_ROUND_TRIP_MS} ms for 30 s`})`,
  );
}

function update(machineId: string, change: (health: MachineHealth) => MachineHealth, machine?: MachineRecord): void {
  const before = useConnectionHealth.getState().byId[machineId] ?? emptyHealth();
  const after = evaluateHealth(change(before), Date.now());
  if (after === before) return;
  logSlowTransition(machineId, before, after, machine);
  useConnectionHealth.setState((state) => ({ byId: { ...state.byId, [machineId]: after } }));
}

function updateExisting(
  machineId: string,
  change: (health: MachineHealth) => MachineHealth,
  clearedWhy?: string,
): void {
  const before = useConnectionHealth.getState().byId[machineId];
  if (before === undefined) return;
  const after = change(before);
  if (after === before) return;
  logSlowTransition(machineId, before, after, undefined, clearedWhy);
  useConnectionHealth.setState((state) => ({ byId: { ...state.byId, [machineId]: after } }));
}

function updateAllExisting(change: (health: MachineHealth) => MachineHealth, clearedWhy?: string): void {
  const current = useConnectionHealth.getState().byId;
  let next: Record<string, MachineHealth> | null = null;
  for (const [machineId, before] of Object.entries(current)) {
    const after = change(before);
    if (after === before) continue;
    logSlowTransition(machineId, before, after, undefined, clearedWhy);
    next ??= { ...current };
    next[machineId] = after;
  }
  if (next !== null) useConnectionHealth.setState({ byId: next });
}

function healthy(inventory: MachineInventory | undefined): boolean {
  return (
    inventory !== undefined &&
    inventory.hasLoaded &&
    !inventory.fromCache &&
    inventory.summary !== null &&
    inventory.lastError === null
  );
}

function checked(machine: MachineRecord): boolean {
  return machine.disabled !== true && !isDemoMachine(machine) && !isCloudBoxMachineId(machine.id);
}

async function timed(run: (signal: AbortSignal) => Promise<unknown>): Promise<number> {
  const startedAt = Date.now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOutFlag = false;
  const timedOut = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      timedOutFlag = true;
      controller.abort();
      resolve();
    }, CHECK_TIMEOUT_MS);
  });
  const guarded = run(controller.signal).catch((error: unknown) => {
    if (timedOutFlag) return;
    throw error;
  });
  try {
    await Promise.race([guarded, timedOut]);
  } finally {
    clearTimeout(timer);
  }
  return Math.min(Date.now() - startedAt, CHECK_TIMEOUT_MS);
}

async function roundTrip(machine: MachineRecord): Promise<number | null> {
  const link = chatMachineLink(machine);
  const route = link.current();
  try {
    if (route === 'socket') {
      const localPort = await link.healthLocalPort(CHECK_TIMEOUT_MS);
      if (localPort === null) return null;
      return await timed(async (signal) => {
        const response = await fetch(`http://127.0.0.1:${localPort}/api/health`, { signal });
        await response.text();
      });
    }
    // Skip RTT while a modern computer's socket handshake is still settling or unavailable: falling back to SSH
    // `echo` competes with startup/reconnect commands on Android's 2 command slots and measures queue/shell wait.
    if (route !== 'legacy') return null;
    if (!(await GhostexNative.isConnected(machine.id).catch(() => false))) return null;
    // Timed from when the echo gets its slot; the slot is held until the echo itself settles. A check that never got
    // one (`E_BUSY`) is no sample, like any other failed check below.
    return await new Promise<number>((resolve, reject) => {
      withCommandChannel(machine.id, CHECK_TIMEOUT_MS, () => {
        const echo = GhostexNative.exec(machine.id, 'echo __GHOSTEX_CONNECTED__', CHECK_TIMEOUT_MS);
        timed(() => echo).then(resolve, reject);
        return echo;
      }).catch(reject);
    });
  } catch {
    // A check that failed outright is the list poll's to report, not a slow link.
    return null;
  }
}

async function readPath(machine: MachineRecord): Promise<void> {
  const onEasyConnect =
    machine.transport === 'tailcat' || useMachineRoutes.getState().active[machine.id] === 'easyConnect';
  const read = GhostexNative.tailcatPath;
  let path: EasyConnectPath | null = null;
  if (onEasyConnect && typeof read === 'function') {
    path = await read
      .call(GhostexNative, machine.id)
      .then(readEasyConnectPath)
      .catch(() => null);
  }
  const known = useConnectionHealth.getState().paths[machine.id];
  if (path === null && known === undefined) return;
  if (path !== null && known !== undefined && JSON.stringify(path) === JSON.stringify(known)) return;
  useConnectionHealth.setState((state) => {
    const { [machine.id]: _was, ...rest } = state.paths;
    return { paths: path === null ? rest : { ...rest, [machine.id]: path } };
  });
}

const inFlight = new Set<string>();
const machineEpochs = new Map<string, number>();
const machineSettleUntil = new Map<string, number>();
const staggerTimers = new Set<ReturnType<typeof setTimeout>>();
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let foregroundEpoch = 0;
let resumeSettleUntil = 0;
let backgroundedAt: number | null = AppState.currentState === 'background' ? Date.now() : null;

function bumpMachineEpoch(machineId: string): void {
  machineEpochs.set(machineId, (machineEpochs.get(machineId) ?? 0) + 1);
}

function noteMachineSettling(machineId: string, ms: number): void {
  const until = Date.now() + ms;
  machineSettleUntil.set(machineId, Math.max(machineSettleUntil.get(machineId) ?? 0, until));
}

function anySlow(): boolean {
  return Object.values(useConnectionHealth.getState().byId).some((health) => health.slowSince !== null);
}

function stopTimers(): void {
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  for (const timer of staggerTimers) clearTimeout(timer);
  staggerTimers.clear();
}

function scheduleNext(delayMs: number): void {
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (!useInventoryStore.getState().polling || AppState.currentState === 'background') return;
  pollTimer = setTimeout(() => {
    pollTimer = null;
    runPass();
  }, Math.max(0, delayMs));
}

async function checkMachine(machine: MachineRecord, capturedForegroundEpoch: number): Promise<void> {
  if (capturedForegroundEpoch !== foregroundEpoch) return;
  if (AppState.currentState !== 'active' || !useInventoryStore.getState().polling) return;
  if (inFlight.has(machine.id)) return;
  const now = Date.now();
  if (now < resumeSettleUntil || now < (machineSettleUntil.get(machine.id) ?? 0)) return;
  if (!healthy(useInventoryStore.getState().inventoriesByMachineId[machine.id])) return;

  inFlight.add(machine.id);
  try {
    await readPath(machine);
    if (
      capturedForegroundEpoch !== foregroundEpoch ||
      AppState.currentState !== 'active' ||
      !useInventoryStore.getState().polling
    ) {
      return;
    }
    if (linkTransferring(machine.id)) return;
    const mEpoch = machineEpochs.get(machine.id) ?? 0;
    const generation = connectionGeneration(machine.id);
    const transferVersion = linkTransferVersion(machine.id);
    const ms = await roundTrip(machine);
    if (ms === null) return;
    if (
      capturedForegroundEpoch !== foregroundEpoch ||
      AppState.currentState !== 'active' ||
      !useInventoryStore.getState().polling
    ) {
      return;
    }
    if ((machineEpochs.get(machine.id) ?? 0) !== mEpoch || connectionGeneration(machine.id) !== generation) return;
    if (linkTransferring(machine.id) || linkTransferVersion(machine.id) !== transferVersion) return;
    if (!healthy(useInventoryStore.getState().inventoriesByMachineId[machine.id])) return;
    if (ms > SLOW_ROUND_TRIP_MS) logAppEvent(`Connection: ${machineDisplayLabel(machine)} round trip ${ms} ms`);
    update(machine.id, (health) => withSample(health, { at: Date.now(), ms }), machine);
  } finally {
    inFlight.delete(machine.id);
  }
}

function runPass(): void {
  if (!useInventoryStore.getState().polling || AppState.currentState === 'background') return;
  if (AppState.currentState !== 'active') {
    scheduleNext(CHECK_EVERY_MS);
    return;
  }
  const settleRemaining = resumeSettleUntil - Date.now();
  if (settleRemaining > 0) {
    scheduleNext(settleRemaining);
    return;
  }
  const capturedEpoch = foregroundEpoch;
  const inventories = useInventoryStore.getState().inventoriesByMachineId;
  const machines = useMachinesStore
    .getState()
    .machines.filter((machine) => checked(machine) && healthy(inventories[machine.id]));
  for (const [index, machine] of machines.entries()) {
    if (index === 0) {
      void checkMachine(machine, capturedEpoch);
    } else {
      const timer = setTimeout(() => {
        staggerTimers.delete(timer);
        void checkMachine(machine, capturedEpoch);
      }, index * MACHINE_STAGGER_MS);
      staggerTimers.add(timer);
    }
  }
  scheduleNext(anySlow() ? SLOW_CHECK_EVERY_MS : CHECK_EVERY_MS);
}

function noteDrop(machineId: string): void {
  const machine = useMachinesStore.getState().machines.find((entry) => entry.id === machineId);
  if (machine === undefined || !checked(machine)) return;
  update(machineId, (health) => withDrop(health, Date.now()), machine);
}

function clearMachineHealth(machineId: string): void {
  bumpMachineEpoch(machineId);
  machineSettleUntil.delete(machineId);
  const state = useConnectionHealth.getState();
  if (!(machineId in state.byId) && !(machineId in state.paths)) return;
  const { [machineId]: _oldHealth, ...byId } = state.byId;
  const { [machineId]: _oldPath, ...paths } = state.paths;
  useConnectionHealth.setState({ byId, paths });
}

let installed = false;

/** Starts the checks for the app's lifetime: every 15 s (10 s while slow) while the Sessions poll runs. */
export function startConnectionHealth(): void {
  if (installed) return;
  installed = true;
  const evaluate = (polling: boolean): void => {
    if (polling) {
      if (pollTimer === null && AppState.currentState !== 'background') {
        resumeSettleUntil = Math.max(resumeSettleUntil, Date.now() + RESUME_SETTLE_MS);
        scheduleNext(resumeSettleUntil - Date.now());
      }
    } else {
      foregroundEpoch += 1;
      stopTimers();
    }
  };
  AppState.addEventListener('change', (next: AppStateStatus) => {
    if (next === 'background') {
      backgroundedAt ??= Date.now();
      foregroundEpoch += 1;
      stopTimers();
      return;
    }
    if (next === 'active' && backgroundedAt !== null) {
      const now = Date.now();
      const awayMs = Math.max(0, now - backgroundedAt);
      backgroundedAt = null;
      foregroundEpoch += 1;
      stopTimers();
      updateAllExisting((health) => onAppResume(health, now, awayMs), 'returned after background');
      resumeSettleUntil = now + RESUME_SETTLE_MS;
      if (useInventoryStore.getState().polling) scheduleNext(RESUME_SETTLE_MS);
    }
  });
  GhostexNative.addListener('onConnectionState', (event) => {
    bumpMachineEpoch(event.machineId);
    if (event.state === 'connected') noteMachineSettling(event.machineId, CONNECT_SETTLE_MS);
    if (
      event.state === 'disconnected' ||
      event.state === 'failed' ||
      event.state === 'connecting' ||
      event.state === 'connected'
    ) {
      const clearedWhy = event.state === 'connected' ? 'reconnected' : 'connection reset';
      updateExisting(event.machineId, (health) => onConnectionReset(health, Date.now()), clearedWhy);
    }
  });
  if (networkChangesHeard(Platform.OS, GhostexNative)) {
    GhostexNative.addListener('onNetworkChanged', () => {
      const now = Date.now();
      foregroundEpoch += 1;
      stopTimers();
      updateAllExisting((health) => onConnectionReset(health, now), 'network changed');
      resumeSettleUntil = now + RESUME_SETTLE_MS;
      if (useInventoryStore.getState().polling && AppState.currentState !== 'background') {
        scheduleNext(RESUME_SETTLE_MS);
      }
    });
  }
  onPairingChanged(clearMachineHealth);
  // A computer whose list read failed after it was connected dropped its link; so did a chat link that went silent.
  let wasHealthy: Record<string, boolean> = Object.fromEntries(
    Object.entries(useInventoryStore.getState().inventoriesByMachineId).map(([id, inv]) => [id, healthy(inv)]),
  );
  useInventoryStore.subscribe((state, previous) => {
    if (state.polling !== previous.polling) evaluate(state.polling);
    if (state.inventoriesByMachineId === previous.inventoriesByMachineId) return;
    const next: Record<string, boolean> = {};
    for (const [machineId, inventory] of Object.entries(state.inventoriesByMachineId)) {
      const nowHealthy = healthy(inventory);
      next[machineId] = nowHealthy;
      if (wasHealthy[machineId] === true && inventory.lastError !== null && inventory.lastErrorCode !== 'channelsBusy') {
        noteDrop(machineId);
      } else if (wasHealthy[machineId] !== true && nowHealthy) {
        noteMachineSettling(machineId, CONNECT_SETTLE_MS);
      }
    }
    wasHealthy = next;
  });
  onChatLinkCutOff(noteDrop);
  evaluate(useInventoryStore.getState().polling);
}
