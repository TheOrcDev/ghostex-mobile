/**
 * SSH auto-reconnect (Settings › SSH connection).
 * - Watches native onConnectionState. When a machine's shared SSH connection
 *   drops for an enabled machine, reconnects in the foreground with capped backoff
 *   (in the background only Read aloud's Voice mode computer does, see `canRecover`).
 *   Manual disconnects and credential/host-key failures wait for explicit action.
 * - After a successful reconnect, re-attaches closed/failed zmx attach tabs
 *   (their sessionKeys are stable, so re-attaching cannot duplicate sessions).
 *   Plain shell tabs are left to the explicit Retry button: their remote
 *   processes died with the channel and silently respawning a fresh shell
 *   would masquerade as the old one.
 */

import { AppState, Platform } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import type { FailureReasonCode } from '../inventory/client';
import { useInventoryStore } from '../inventory/store';
import { chatLinkKeptInBackground, onChatLinkCutOff, onChatLinkStuck } from '../chat/rust/machine-link';
import { hasEasyConnectRoute, tailscaleOnPhone, useMachineRoutes } from '../machines/easyConnectRoute';
import { enabledMachines, useMachinesStore } from '../machines/store';
import { cancelConnectionAttempt, ensureConnected, isDialling } from '../remote/connection';
import { isDemoMachineId } from '../demo/identity';
import { useSettingsStore } from '../settings/store';
import { restoreAttachTabs, useTerminalStore } from '../terminal/sessions';
import { commandsInFlight } from '../remote/channelBudget';
import {
  channelSnapshot,
  channelSnapshotAtEnd,
  clearChannelPressure,
  installChannelPressure,
  offerConnectionReset,
  startStuckCloseChecks,
} from '../remote/channelPressure';
import { installStallWatch, plainShellsOpen, resetStallWatch } from '../remote/stallWatch';
import { clearDialBackoff, dialWaitMs } from '../remote/dialBackoff';
import { noteConnectionEnded, startChannelSnapshots } from '../remote/connectionTrace';
import {
  isTailscaleOffError,
  machinesWaitingForTailscale,
  stopWaitingForTailscale,
  tailscaleOffNote,
} from '../remote/tailscaleOff';
import { checkStalledConnection, reconnectMachine } from '../remote/connection';
import { logAppEvent } from './appLog';

const RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];
let installed = false;
const manualDisconnects = new Set<string>();
const permanentFailures = new Set<string>();
const attemptsByMachineId = new Map<string, number>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const recovering = new Map<string, Promise<void>>();
/** Computers on the short ladder of `redialAfterServerStop`, which no other automatic retry interrupts. */
const restarting = new Set<string>();

/**
 * Refused sign-ins in a row of a computer that signed in before in this app run.
 *
 * CDXC:RemoteMachines 2026-12-24 WHY:
 * On Android a connection that drops while it signs in arrives as `E_AUTH_FAILED`, like a real refusal: SSHJ wraps
 * the dropped connection in a `UserAuthException`, which `mapSshError` (GhostexErrors.kt) tests first (iOS tells the
 * two apart itself). One bad moment on the way back then read as "Can't sign in", and nothing dialled again until
 * the person tapped Retry. A computer that signed in earlier in this run is therefore tried again before the refusal
 * counts. No more than that: a computer can lock an account after a few wrong passwords.
 */
const signInRefusals = new Map<string, number>();
const SIGN_IN_RETRIES = 2;
const signedInThisRun = new Set<string>();

/** Whether a refused sign-in may only have been a dropped connection, and is tried again. */
function signInMayRetry(machineId: string): boolean {
  if (Platform.OS !== 'android' || !signedInThisRun.has(machineId)) return false;
  const refusals = (signInRefusals.get(machineId) ?? 0) + 1;
  signInRefusals.set(machineId, refusals);
  return refusals <= SIGN_IN_RETRIES;
}

function foreground(): boolean {
  return AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
}

export function markManualDisconnect(machineId: string): void {
  cancelConnectionAttempt(machineId);
  manualDisconnects.add(machineId);
  resetStallWatch(machineId);
  cancelRetry(machineId);
  attemptsByMachineId.delete(machineId);
}

function cancelRetry(machineId: string): void {
  const timer = retryTimers.get(machineId);
  if (timer !== undefined) clearTimeout(timer);
  retryTimers.delete(machineId);
  restarting.delete(machineId);
}

function machineTarget(machineId: string) {
  return enabledMachines(useMachinesStore.getState()).find((machine) => machine.id === machineId);
}

/**
 * In front every enabled computer recovers; in the background only the one Read aloud's Voice mode
 * reads a chat of (`keepChatLinkInBackground`), and only its SSH connection: tabs and the session
 * list wait for the foreground.
 */
function canRecover(machineId: string): boolean {
  if (isDemoMachineId(machineId)) return false;
  return (
    (foreground() || chatLinkKeptInBackground(machineId)) &&
    useSettingsStore.getState().settings.autoReconnect &&
    !manualDisconnects.has(machineId) &&
    !permanentFailures.has(machineId) &&
    machineTarget(machineId) !== undefined
  );
}

function scheduleReconnect(machineId: string): void {
  if (retryTimers.has(machineId) || restarting.has(machineId) || !canRecover(machineId)) return;
  const attempt = attemptsByMachineId.get(machineId) ?? 0;
  attemptsByMachineId.set(machineId, attempt + 1);
  // A computer that did not answer its last dials is tried again when its wait ends (dialBackoff.ts), not before.
  const delay = Math.max(
    RECONNECT_DELAYS_MS[Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)]!,
    dialWaitMs(machineId),
  );
  retryTimers.set(
    machineId,
    setTimeout(() => {
      retryTimers.delete(machineId);
      void recoverMachine(machineId, true, `retry ${attempt + 1}`);
    }, delay),
  );
}

function recoverMachine(machineId: string, verify = false, reason = 'retry'): Promise<void> {
  const existing = recovering.get(machineId);
  if (existing) return existing;
  const target = machineTarget(machineId);
  if (!target || !canRecover(machineId)) return Promise.resolve();
  logAppEvent(`Connection: ${machineId} recovering (${reason}${verify ? ', checking first' : ''})`);
  cancelRetry(machineId);
  // Global Actions are shown and run only from a summary read over the recovered connection.
  // When `onConnectionState('connected')` fires because an in-flight refresh initiated this
  // connect, keep that refresh alive instead of discarding it and downloading a second summary.
  useInventoryStore.getState().dropGlobalQuickActions(machineId, { keepInFlight: reason === 'connected' });
  const request = (async () => {
    try {
      await ensureConnected(target, { verify, reason });
      if (!canRecover(machineId)) return;
      if (!foreground()) {
        // Voice mode: the chat link reconnects on `connected`; the rest waits for the foreground.
        attemptsByMachineId.delete(machineId);
        return;
      }
      // A slow/offline second computer must not delay restoring this one's tabs.
      await restoreAttachTabs(machineId);
      // Skip a redundant summary download when `onConnectionState('connected')` fired for a
      // connection whose live summary already succeeded on this same connection generation.
      if (reason !== 'connected' || !useInventoryStore.getState().loadedOnCurrentConnection(machineId)) {
        await useInventoryStore.getState().refreshMachine(target);
      }
      const failedTabs = useTerminalStore
        .getState()
        .tabs.some((tab) => tab.machineId === machineId && tab.kind === 'attach' && tab.state === 'failed');
      if (useInventoryStore.getState().inventoriesByMachineId[machineId]?.lastError || failedTabs) {
        scheduleReconnect(machineId);
      } else {
        attemptsByMachineId.delete(machineId);
      }
    } catch (error) {
      // Not dialled because Tailscale is off on this phone: no ladder, it dials once Tailscale is on.
      if (isTailscaleOffError(error)) watchForTailscale();
      else scheduleReconnect(machineId);
    }
  })();
  recovering.set(machineId, request);
  const clear = () => {
    if (recovering.get(machineId) === request) recovering.delete(machineId);
  };
  void request.then(clear, clear);
  return request;
}

/** How often the phone looks whether Tailscale is on again while a computer waits for it. */
const TAILSCALE_WATCH_MS = 5_000;
let tailscaleWatch: ReturnType<typeof setInterval> | null = null;

/**
 * While a Tailscale computer waits because Tailscale is off on this phone (src/remote/tailscaleOff.ts), looks every
 * 5 s in the foreground whether it is on, and then recovers each waiting computer. A network change (Android brings
 * the VPN up as one) and coming back to the front recover every computer anyway (`recoverConnections`).
 */
function watchForTailscale(): void {
  if (tailscaleWatch !== null) return;
  tailscaleWatch = setInterval(() => {
    const ids = machinesWaitingForTailscale();
    if (ids.length === 0) {
      if (tailscaleWatch !== null) clearInterval(tailscaleWatch);
      tailscaleWatch = null;
      return;
    }
    if (!foreground()) return;
    void tailscaleOnPhone().then((on) => {
      if (on !== true) return;
      for (const machineId of machinesWaitingForTailscale()) {
        stopWaitingForTailscale(machineId);
        logAppEvent(`Connection: ${machineId} may dial now (Tailscale is on)`);
        void recoverMachine(machineId, false, 'Tailscale is on');
      }
    });
  }, TAILSCALE_WATCH_MS);
}

/**
 * When a computer's gxserver said it is stopping, how long each re-dial waits: its Easy Connect helper stops
 * with it and comes back with the new gxserver a few seconds later. Then the usual ladder takes over.
 */
const RESTART_REDIAL_DELAYS_MS = [2_500, 2_000, 2_500, 3_000, 5_000, 8_000];

/**
 * A computer's gxserver said it is stopping (`serverStopping` on its notification stream).
 *
 * CDXC:RemoteMachines 2026-11-10 WHY: gxserver stops its Easy Connect helpers when it stops, so every phone's
 * tunnel to it dies without closing, and the phone noticed only when its chat went quiet and a probe ran out,
 * about 15 s after the restart, then waited out the reconnect ladder. The computer says so first: an Easy
 * Connect phone drops the dead tunnel and dials again on a short ladder until the new helper answers. Over
 * Tailscale or SSH the connection outlives a gxserver restart, so nothing is done there, except for a
 * Tailscale computer that is on its Easy Connect route at the time.
 */
export function redialAfterServerStop(machineId: string): void {
  logAppEvent(`gxserver: ${machineId} says it is stopping`);
  const target = machineTarget(machineId);
  if (target === undefined || !canRecover(machineId)) return;
  // A Tailscale computer on its Easy Connect route rides the same helper (`easyConnectRoute.ts`).
  if (!onTunnel(target)) return;
  cancelRetry(machineId);
  // A failed dial reports its own `failed` first, which would put the computer on the slower usual ladder.
  restarting.add(machineId);
  const redial = (attempt: number): void => {
    const delay = RESTART_REDIAL_DELAYS_MS[attempt];
    if (delay === undefined) {
      restarting.delete(machineId);
      scheduleReconnect(machineId);
      return;
    }
    retryTimers.set(
      machineId,
      setTimeout(() => {
        retryTimers.delete(machineId);
        const current = machineTarget(machineId);
        if (current === undefined || !canRecover(machineId)) {
          restarting.delete(machineId);
          return;
        }
        void (async () => {
          try {
            if (attempt === 0) await GhostexNative.stopTailcatForward(machineId).catch(() => undefined);
            await ensureConnected(current, { reset: true, reason: 'its gxserver said it is stopping' });
            attemptsByMachineId.delete(machineId);
            await recoverMachine(machineId);
          } catch {
            if (restarting.has(machineId)) redial(attempt + 1);
            else scheduleReconnect(machineId);
          }
        })();
      }, delay),
    );
  };
  redial(0);
}

/** Whether `target` is reached through its Easy Connect tunnel now (an Easy Connect computer, or a Tailscale one on its Easy Connect route). */
function onTunnel(target: NonNullable<ReturnType<typeof machineTarget>>): boolean {
  return (
    target.transport === 'tailcat' ||
    (hasEasyConnectRoute(target) && useMachineRoutes.getState().active[target.id] === 'easyConnect')
  );
}

const freshDials = new Map<string, Promise<void>>();

/**
 * Ends `machineId`'s connection (and its Easy Connect tunnel) and dials it again from nothing, as a cold start does,
 * then restores its tabs and sessions list. `asked` is the person's own Retry: it dials even when the automatic rules
 * would wait.
 *
 * CDXC:RemoteMachines 2026-12-17 WHY:
 * Issue #1163 (reopened): back from the background the iPhone sat on "Reconnecting…" until a force-quit, while the
 * computer's log showed the phone never dialled again; every dial it did make reached the computer in 3 s. A check
 * of the old connection can come back `busy` or `unknown`, which keeps it, and a recovery stuck on the old attempt
 * held the next one back. A fresh dial replaces the attempt (`reset`), so nothing the old one still waits on can hold
 * it, and the recovery that follows does not wait for the old one either.
 */
export function redialFresh(machineId: string, reason: string, asked = false): Promise<void> {
  const running = freshDials.get(machineId);
  if (running) return running;
  const target = machineTarget(machineId);
  if (target === undefined || isDemoMachineId(machineId)) return Promise.resolve();
  if (!asked && !canRecover(machineId)) return Promise.resolve();
  if (asked) {
    manualDisconnects.delete(machineId);
    permanentFailures.delete(machineId);
  }
  logAppEvent(`Connection: ${machineId} dialled fresh (${reason})`);
  cancelRetry(machineId);
  const stale = recovering.get(machineId);
  const request = (async () => {
    try {
      if (onTunnel(target)) await GhostexNative.stopTailcatForward(machineId).catch(() => undefined);
      await ensureConnected(target, { reset: true, reason });
      attemptsByMachineId.delete(machineId);
      // A recovery begun on the old connection may still wait on it: this one does not wait for it.
      if (stale !== undefined && recovering.get(machineId) === stale) recovering.delete(machineId);
      await recoverMachine(machineId, false, reason);
    } catch (error) {
      if (isTailscaleOffError(error)) watchForTailscale();
      else scheduleReconnect(machineId);
    }
  })();
  freshDials.set(machineId, request);
  const clear = () => {
    if (freshDials.get(machineId) === request) freshDials.delete(machineId);
  };
  void request.then(clear, clear);
  return request;
}

/**
 * Back in front after this long, a computer reached through Easy Connect is dialled fresh instead of checked.
 *
 * CDXC:RemoteMachines 2026-12-17 WHY:
 * gxserver ends a phone's chat link that has said nothing for 120 s (`PHONE_SILENT_LIMIT`, server/src/server/
 * phone_link_log.rs), and iOS suspends the app well before that, so after about two minutes away the tunnel under
 * the connection is dead whatever the phone's SSH still reports (issue #1163: 29 of 35 links ended `noAnswer` at
 * 120 s). Checking it first only waited out the check before dialling, or kept it. Over Tailscale or SSH the
 * connection can outlive the background, so those are still checked first.
 */
const AWAY_FRESH_DIAL_MS = 100_000;

/** Validate existing sockets after resume or route changes, then resume bounded retries. */
export function recoverConnections(
  reason = 'back in front',
  machineIds?: readonly string[],
  awayMs: number | null = null,
  /** The network changed: a dial still running is replaced, not joined. */
  replaceDials = false,
): void {
  const filter = machineIds === undefined ? null : new Set(machineIds);
  for (const machine of enabledMachines(useMachinesStore.getState())) {
    if (filter !== null && !filter.has(machine.id)) continue;
    // Back in front, a network change or a new start may reach a computer that did not answer before.
    clearDialBackoff(machine.id, reason);
    attemptsByMachineId.delete(machine.id);
    const target = machineTarget(machine.id);
    if (
      awayMs !== null &&
      awayMs >= AWAY_FRESH_DIAL_MS &&
      target !== undefined &&
      onTunnel(target) &&
      // Voice mode kept this one alive in the background.
      !chatLinkKeptInBackground(machine.id)
    ) {
      void redialFresh(machine.id, `${reason} after ${Math.round(awayMs / 1000)} s away`);
      continue;
    }
    // A dial begun on the network before this one can't arrive any more, and joining it would wait out its time
    // limit (up to half a minute) before the first dial on the new network.
    if (replaceDials && isDialling(machine.id)) {
      cancelConnectionAttempt(machine.id);
      freshDials.delete(machine.id);
      void redialFresh(machine.id, reason);
      continue;
    }
    void recoverMachine(machine.id, true, reason);
  }
}

export function initAutoReconnect(): void {
  if (installed) return;
  installed = true;
  installChannelPressure({
    detachIdleTerminals: (machineId, keep) => useTerminalStore.getState().detachIdleTerminals(machineId, keep),
    openTerminals: (machineId) => {
      const open = useTerminalStore
        .getState()
        .tabs.filter((tab) => tab.machineId === machineId && (tab.state === 'open' || tab.state === 'opening'));
      return {
        agents: open.filter((tab) => tab.kind === 'attach').length,
        shells: open.filter((tab) => tab.kind !== 'attach').length,
      };
    },
    commandsInFlight,
    // An automatic reset (refusals, stuck closes) follows the same recovery rules as the stall watch, checked again
    // before the tabs come back; the user's own Reset connection does not come through here.
    reset: async (machineId, reason) => {
      const target = machineTarget(machineId);
      if (target === undefined || !canRecover(machineId)) return false;
      await reconnectMachine(target, reason);
      if (canRecover(machineId)) await restoreAttachTabs(machineId);
      return true;
    },
    mayRecover: canRecover,
    // iPhone builds with the SSH send queue and Android builds with the probe lane (`sshChannelStats`); elsewhere
    // nothing is read.
    stuckCloses: async (machineId) => {
      const read = GhostexNative.sshChannelStats;
      if (typeof read !== 'function') return null;
      return read.call(GhostexNative, machineId);
    },
  });
  installStallWatch({
    check: checkStalledConnection,
    replace: async (machineId, reason) => {
      const target = machineTarget(machineId);
      if (target === undefined || !canRecover(machineId)) return;
      await reconnectMachine(target, reason);
      if (canRecover(machineId)) await restoreAttachTabs(machineId);
    },
    mayRecover: canRecover,
    plainShells: (machineId) =>
      useTerminalStore
        .getState()
        .tabs.filter(
          (tab) =>
            tab.machineId === machineId && tab.kind !== 'attach' && (tab.state === 'open' || tab.state === 'opening'),
        ).length,
    offerReset: offerConnectionReset,
  });
  startChannelSnapshots(
    () =>
      enabledMachines(useMachinesStore.getState())
        .map((machine) => machine.id)
        .filter((machineId) => !isDemoMachineId(machineId)),
    channelSnapshot,
  );
  startStuckCloseChecks(
    () =>
      enabledMachines(useMachinesStore.getState())
        .map((machine) => machine.id)
        .filter((machineId) => !isDemoMachineId(machineId)),
    () => AppState.currentState === 'active',
  );
  GhostexNative.addListener('onConnectionState', (event) => {
    const ended =
      event.state === 'disconnected' || event.state === 'failed'
        ? `, ${noteConnectionEnded(event.machineId)}${tailscaleOffNote(machineTarget(event.machineId))}. ${channelSnapshotAtEnd(event.machineId)}`
        : '';
    logAppEvent(
      `Connection: ${event.machineId} ${event.state}${'errorCode' in event && event.errorCode ? ` (${event.errorCode})` : ''}${ended}`,
    );
    // Any change of the connection (up, ending, dialling again) ends what the stall watch held for the one before.
    resetStallWatch(event.machineId);
    if (event.state === 'connected') clearChannelPressure(event.machineId);
    if (event.state === 'connecting') {
      permanentFailures.delete(event.machineId);
      return;
    }
    if (event.state === 'connected') {
      cancelRetry(event.machineId);
      attemptsByMachineId.delete(event.machineId);
      manualDisconnects.delete(event.machineId);
      permanentFailures.delete(event.machineId);
      signedInThisRun.add(event.machineId);
      signInRefusals.delete(event.machineId);
      if (canRecover(event.machineId)) void recoverMachine(event.machineId, false, 'connected');
      return;
    }
    if (event.state !== 'disconnected' && event.state !== 'failed') return;
    if (
      event.errorCode === 'E_HOST_KEY_MISMATCH' ||
      (event.errorCode === 'E_AUTH_FAILED' && !signInMayRetry(event.machineId))
    ) {
      permanentFailures.add(event.machineId);
      cancelRetry(event.machineId);
      return;
    }
    scheduleReconnect(event.machineId);
  });
  AppState.addEventListener('change', () => {
    if (foreground()) return;
    for (const machineId of retryTimers.keys()) if (!chatLinkKeptInBackground(machineId)) cancelRetry(machineId);
  });
  /**
   * CDXC:RemoteMachines 2026-10-16 WHY:
   * A connection that dies without a socket error (iOS suspended the app, a NAT or tunnel
   * dropped it silently) still answers isConnected, so the 5 s inventory poll only times out
   * against it and no connection-state event ever starts a reconnect. A poll that starts
   * failing for a connection reason runs the same recovery as returning to the foreground:
   * probe, replace the dead connection, retry on the ladder until it works.
   */
  useInventoryStore.subscribe((state, previous) => {
    for (const [machineId, inventory] of Object.entries(state.inventoriesByMachineId)) {
      const code = inventory.lastErrorCode;
      if (code === null || code === previous.inventoriesByMachineId[machineId]?.lastErrorCode) continue;
      if (!CONNECTION_FAILURES.has(code)) continue;
      if (restarting.has(machineId)) continue;
      if (canRecover(machineId)) void recoverMachine(machineId, true, `sessions list failed: ${code}`);
    }
  });
  // An open chat that went silent is the earliest sign of a stalled tunnel (CDXC:RemoteMachines 2026-11-07 in
  // chat/rust/machine-link.ts): check and replace the connection now, as the Sessions poll's failure would later.
  onChatLinkCutOff((machineId) => {
    if (canRecover(machineId) && !restarting.has(machineId)) void recoverMachine(machineId, true, 'chat went silent');
  });
  // An open chat still reconnecting after a while: give up on the old connection and dial again from nothing
  // (`onChatLinkStuck`). A plain terminal over Tailscale or SSH would end with it, so that one keeps its Retry.
  onChatLinkStuck((machineId) => {
    const target = machineTarget(machineId);
    if (target === undefined || !canRecover(machineId) || restarting.has(machineId)) return;
    if (!onTunnel(target) && plainShellsOpen(machineId) > 0) return;
    void redialFresh(machineId, 'the chat kept reconnecting');
  });
}

/** Inventory failures that mean the SSH connection itself may be dead. */
const CONNECTION_FAILURES: ReadonlySet<FailureReasonCode> = new Set([
  'timeout',
  'connectionDropped',
  'noRoute',
  'sshRefused',
  'unknown',
]);
