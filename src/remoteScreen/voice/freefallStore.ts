/**
 * Headless Zustand store and stream lifecycle controller for Remote Freefall.
 *
 * Guarantees:
 * - Opens `/api/events?stream=freefall` ONLY while `open` is true (`openSession` / `closeSession`).
 * - Immediately tears down sockets and reconnect timers when closed, leaving zero idle subscriptions.
 * - Guards monotonic `revision` ordering (resets cleanly on reconnect or `serverStarted`).
 * - Enforces strict `confirm.id` matching and duplicate-tap debouncing for one-tap confirmations.
 * - Handles offline, reconnect backoff, and older servers lacking `freefallRemote`.
 */

import { createStore, type StoreApi } from 'zustand/vanilla';

import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';

import {
  answerFreefallConfirm,
  dismissFreefallCuaDriver,
  freefallErrorMessage,
  hasFreefallRemoteCapability,
  installFreefall,
  openFreefallStream,
  readFreefallStatus,
  retryFreefall,
  sendFreefallText,
  setFreefallInputMode,
  setFreefallLive,
  setFreefallMuted,
  setFreefallTalking,
  startFreefall,
  stopFreefallTask,
  turnOffFreefall,
  updateFreefallCuaDriver,
  type FreefallCommandError,
  type FreefallCommandResult,
  type FreefallInputMode,
  type FreefallRemoteState,
  type FreefallStartIn,
  type FreefallTransport,
} from './freefallApi';

export type FreefallConnectionState = 'closed' | 'connecting' | 'live' | 'reconnecting' | 'offline' | 'unsupported';

export type FreefallBusyAction = 'starting' | 'sending' | 'confirming' | 'switching' | 'stopping' | 'installing';

export type FreefallStoreSnapshot = {
  open: boolean;
  machineId: string | null;
  machineName: string;
  connection: FreefallConnectionState;
  state: FreefallRemoteState | null;
  hasLoadedOnce: boolean;
  busyAction: FreefallBusyAction | null;
  pendingConfirmId: string | null;
  lastError: FreefallCommandError | null;
  reconnectAttempt: number;
};

export interface FreefallStoreController {
  readonly store: StoreApi<FreefallStoreSnapshot>;
  openSession(transport: FreefallTransport): void;
  closeSession(): void;
  reconnectNow(): void;
  clearError(): void;
  refresh(): Promise<FreefallCommandResult>;
  start(options?: {
    startIn?: FreefallStartIn;
    inputMode?: Exclude<FreefallInputMode, ''>;
  }): Promise<FreefallCommandResult>;
  turnOff(): Promise<FreefallCommandResult>;
  stopTask(): Promise<FreefallCommandResult>;
  sendText(text: string, options?: { autoStart?: boolean; startIn?: FreefallStartIn }): Promise<FreefallCommandResult>;
  setLive(live: boolean): Promise<FreefallCommandResult>;
  setInputMode(inputMode: Exclude<FreefallInputMode, ''>): Promise<FreefallCommandResult>;
  setMuted(muted: boolean): Promise<FreefallCommandResult>;
  setTalking(down: boolean): Promise<FreefallCommandResult>;
  answerConfirm(id: string, approved: boolean): Promise<FreefallCommandResult>;
  install(): Promise<FreefallCommandResult>;
  retry(): Promise<FreefallCommandResult>;
  updateCuaDriver(): Promise<FreefallCommandResult>;
  dismissCuaDriver(): Promise<FreefallCommandResult>;
}

export type FreefallStoreOptions = {
  reconnectDelaysMs?: readonly number[];
  stoppingReconnectMs?: number;
};

const DEFAULT_RECONNECT_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000] as const;
const DEFAULT_STOPPING_RECONNECT_MS = 1_000;
const OFFLINE_AFTER_ATTEMPTS = 2;

const INITIAL_SNAPSHOT: FreefallStoreSnapshot = {
  open: false,
  machineId: null,
  machineName: '',
  connection: 'closed',
  state: null,
  hasLoadedOnce: false,
  busyAction: null,
  pendingConfirmId: null,
  lastError: null,
  reconnectAttempt: 0,
};

function disconnectedError(computerName: string): FreefallCommandError {
  return {
    code: 'unreachable',
    message: freefallErrorMessage({ code: 'unreachable', message: '' }, computerName),
  };
}

/**
 * Creates a standalone headless Freefall store + stream controller.
 * The app exports one shared instance (`freefallController`), and tests create fresh instances.
 */
export function createFreefallStore(options: FreefallStoreOptions = {}): FreefallStoreController {
  const reconnectDelays = options.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS;
  const stoppingReconnectMs = options.stoppingReconnectMs ?? DEFAULT_STOPPING_RECONNECT_MS;

  const store = createStore<FreefallStoreSnapshot>(() => ({ ...INITIAL_SNAPSHOT }));

  let activeTransport: FreefallTransport | null = null;
  let closeSocket: (() => void) | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let epoch = 0;
  let allowNextRevisionReset = true;

  function clearTimer(): void {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function tearDownSocket(): void {
    clearTimer();
    const closer = closeSocket;
    closeSocket = null;
    if (closer !== null) closer();
  }

  function applyState(incoming: FreefallRemoteState, forceReset = false): void {
    const current = store.getState().state;
    const allowReset = forceReset || allowNextRevisionReset;
    if (!allowReset && current !== null && incoming.revision < current.revision) {
      return;
    }
    allowNextRevisionReset = false;
    const pendingConfirmId = store.getState().pendingConfirmId;
    const keepPending =
      pendingConfirmId !== null && incoming.confirm?.id === pendingConfirmId ? pendingConfirmId : null;
    store.setState({
      state: incoming,
      hasLoadedOnce: true,
      pendingConfirmId: keepPending,
    });
  }

  function scheduleReconnect(runEpoch: number, delayOverrideMs?: number): void {
    if (runEpoch !== epoch || !store.getState().open || activeTransport === null) return;
    clearTimer();
    const attempt = store.getState().reconnectAttempt;
    const idx = Math.min(attempt, Math.max(0, reconnectDelays.length - 1));
    const delayMs = delayOverrideMs ?? reconnectDelays[idx] ?? 2_000;
    const nextAttempt = attempt + 1;
    const connection: FreefallConnectionState = nextAttempt >= OFFLINE_AFTER_ATTEMPTS ? 'offline' : 'reconnecting';
    store.setState({ connection, reconnectAttempt: nextAttempt });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (runEpoch !== epoch || !store.getState().open || activeTransport === null) return;
      void connect(runEpoch, activeTransport);
    }, delayMs);
  }

  /**
   * CDXC:RemoteScreen 2026-12-23 WHY: a dropped Freefall socket reopens only itself. Repairing the link would close the
   * phone's forward to the computer, and the live picture, file transfers and phone microphone use that same forward
   * (on an iPhone the new one has another port, so the open picture stays dead).
   */
  async function connect(runEpoch: number, transport: FreefallTransport): Promise<void> {
    tearDownSocket();
    if (runEpoch !== epoch || !store.getState().open) return;

    const currentConnection = store.getState().connection;
    if (currentConnection === 'closed' || currentConnection === 'unsupported') {
      store.setState({ connection: 'connecting' });
    }

    const link = await transport.gxserverLink().catch(() => null);
    if (runEpoch !== epoch || !store.getState().open) return;

    if (link === null) {
      scheduleReconnect(runEpoch);
      return;
    }

    if (!hasFreefallRemoteCapability(link)) {
      store.setState({
        connection: 'unsupported',
        lastError: {
          code: 'unsupported',
          message: RemoteScreenVoiceCopy.errUpdateToControl(transport.label),
        },
        reconnectAttempt: 0,
      });
      return;
    }

    allowNextRevisionReset = true;
    closeSocket = openFreefallStream(
      link,
      {
        onOpen: () => {
          if (runEpoch !== epoch || !store.getState().open) return;
          store.setState({ connection: 'live', reconnectAttempt: 0, lastError: null });
        },
        onState: (state) => {
          if (runEpoch !== epoch || !store.getState().open) return;
          applyState(state);
          if (store.getState().connection !== 'live') {
            store.setState({ connection: 'live', reconnectAttempt: 0 });
          }
        },
        onStopping: () => {
          if (runEpoch !== epoch || !store.getState().open) return;
          tearDownSocket();
          store.setState({ connection: 'reconnecting', reconnectAttempt: 0 });
          scheduleReconnect(runEpoch, stoppingReconnectMs);
        },
        onStarted: () => {
          if (runEpoch !== epoch || !store.getState().open) return;
          allowNextRevisionReset = true;
          void refresh();
        },
        onClosed: () => {
          closeSocket = null;
          if (runEpoch !== epoch || !store.getState().open) return;
          scheduleReconnect(runEpoch);
        },
      },
      transport.openSocket,
    );
  }

  function openSession(transport: FreefallTransport): void {
    const prev = store.getState();
    const sameTarget = prev.open && prev.machineId === transport.id && activeTransport === transport;
    if (sameTarget && (prev.connection === 'live' || prev.connection === 'connecting')) {
      return;
    }
    const switchedMachine = prev.machineId !== transport.id;
    epoch += 1;
    const runEpoch = epoch;
    activeTransport = transport;
    tearDownSocket();
    allowNextRevisionReset = true;
    store.setState({
      open: true,
      machineId: transport.id,
      machineName: transport.label,
      connection: 'connecting',
      state: switchedMachine ? null : prev.state,
      hasLoadedOnce: switchedMachine ? false : prev.hasLoadedOnce,
      busyAction: null,
      pendingConfirmId: null,
      lastError: null,
      reconnectAttempt: 0,
    });
    void connect(runEpoch, transport);
  }

  function closeSession(): void {
    epoch += 1;
    activeTransport = null;
    tearDownSocket();
    store.setState({
      open: false,
      connection: 'closed',
      busyAction: null,
      pendingConfirmId: null,
      reconnectAttempt: 0,
    });
  }

  function reconnectNow(): void {
    if (!store.getState().open || activeTransport === null) return;
    epoch += 1;
    const runEpoch = epoch;
    // The new epoch drops the answer of a command still running, so nothing else would clear its busy mark.
    store.setState({
      connection: 'connecting',
      reconnectAttempt: 0,
      lastError: null,
      busyAction: null,
      pendingConfirmId: null,
    });
    void connect(runEpoch, activeTransport);
  }

  function clearError(): void {
    if (store.getState().lastError !== null) {
      store.setState({ lastError: null });
    }
  }

  async function runCommand(
    busy: FreefallBusyAction | null,
    fn: (transport: FreefallTransport) => Promise<FreefallCommandResult>,
    options: { allowRevisionReset?: boolean } = {},
  ): Promise<FreefallCommandResult> {
    const transport = activeTransport;
    const runEpoch = epoch;
    if (transport === null) {
      const error = disconnectedError(store.getState().machineName);
      store.setState({ lastError: error });
      return { ok: false, error };
    }
    if (busy !== null) {
      store.setState({ busyAction: busy, lastError: null });
    }
    const result = await fn(transport);
    if (runEpoch !== epoch) return result;
    if (result.ok) {
      applyState(result.state, options.allowRevisionReset === true);
      store.setState({
        busyAction: busy !== null ? null : store.getState().busyAction,
        lastError: null,
      });
    } else {
      const normalized: FreefallCommandError = {
        code: result.error.code,
        message: freefallErrorMessage(result.error, transport.label),
      };
      store.setState({
        busyAction: busy !== null ? null : store.getState().busyAction,
        lastError: normalized,
      });
      return { ok: false, error: normalized };
    }
    return result;
  }

  function refresh(): Promise<FreefallCommandResult> {
    return runCommand(null, (t) => readFreefallStatus(t), { allowRevisionReset: true });
  }

  function start(opts?: {
    startIn?: FreefallStartIn;
    inputMode?: Exclude<FreefallInputMode, ''>;
  }): Promise<FreefallCommandResult> {
    return runCommand('starting', (t) => startFreefall(t, opts));
  }

  function turnOff(): Promise<FreefallCommandResult> {
    return runCommand('stopping', (t) => turnOffFreefall(t));
  }

  function stopTask(): Promise<FreefallCommandResult> {
    return runCommand('stopping', (t) => stopFreefallTask(t));
  }

  function sendText(
    text: string,
    opts?: { autoStart?: boolean; startIn?: FreefallStartIn },
  ): Promise<FreefallCommandResult> {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      const error: FreefallCommandError = { code: 'invalidParams', message: RemoteScreenVoiceCopy.errTypeFirst };
      store.setState({ lastError: error });
      return Promise.resolve({ ok: false, error });
    }
    return runCommand('sending', async (t) => {
      const result = await sendFreefallText(t, trimmed, opts);
      // No answer does not mean it didn't run, and the text is back in the box: say to look first.
      if (result.ok || result.error.code !== 'unreachable') return result;
      return { ok: false, error: { code: 'unreachable', message: RemoteScreenVoiceCopy.errNoAnswerToText(t.label) } };
    });
  }

  function setLive(live: boolean): Promise<FreefallCommandResult> {
    return runCommand('switching', (t) => setFreefallLive(t, live));
  }

  function setInputMode(inputMode: Exclude<FreefallInputMode, ''>): Promise<FreefallCommandResult> {
    return runCommand('switching', (t) => setFreefallInputMode(t, inputMode));
  }

  function setMuted(muted: boolean): Promise<FreefallCommandResult> {
    return runCommand('switching', (t) => setFreefallMuted(t, muted));
  }

  function setTalking(down: boolean): Promise<FreefallCommandResult> {
    // Hold-to-talk should stay responsive without putting the whole drawer into a busy spinner.
    return runCommand(null, (t) => setFreefallTalking(t, down));
  }

  async function answerConfirm(id: string, approved: boolean): Promise<FreefallCommandResult> {
    const trimmedId = id.trim();
    const snapshot = store.getState();
    if (trimmedId.length === 0) {
      const error: FreefallCommandError = { code: 'invalidParams', message: RemoteScreenVoiceCopy.errMissingConfirmId };
      store.setState({ lastError: error });
      return { ok: false, error };
    }
    if (snapshot.pendingConfirmId === trimmedId) {
      return {
        ok: false,
        error: { code: 'confirmInFlight', message: RemoteScreenVoiceCopy.errConfirmInFlight },
      };
    }
    if (snapshot.state !== null && snapshot.state.confirm?.id !== trimmedId) {
      const error: FreefallCommandError = {
        code: 'confirmExpired',
        message: RemoteScreenVoiceCopy.errConfirmExpired,
      };
      store.setState({ lastError: error });
      return { ok: false, error };
    }
    store.setState({ pendingConfirmId: trimmedId });
    const runEpoch = epoch;
    const result = await runCommand('confirming', (t) => answerFreefallConfirm(t, trimmedId, approved));
    if (runEpoch === epoch) {
      if (store.getState().pendingConfirmId === trimmedId) {
        store.setState({ pendingConfirmId: null });
      }
      if (!result.ok && (result.error.code === 'confirmExpired' || result.error.code === 'confirmMismatch')) {
        void refresh();
      }
    }
    return result;
  }

  function install(): Promise<FreefallCommandResult> {
    return runCommand('installing', (t) => installFreefall(t));
  }

  function retry(): Promise<FreefallCommandResult> {
    return runCommand('starting', (t) => retryFreefall(t));
  }

  function updateCuaDriver(): Promise<FreefallCommandResult> {
    return runCommand(null, (t) => updateFreefallCuaDriver(t));
  }

  function dismissCuaDriver(): Promise<FreefallCommandResult> {
    return runCommand(null, (t) => dismissFreefallCuaDriver(t));
  }

  return {
    store,
    openSession,
    closeSession,
    reconnectNow,
    clearError,
    refresh,
    start,
    turnOff,
    stopTask,
    sendText,
    setLive,
    setInputMode,
    setMuted,
    setTalking,
    answerConfirm,
    install,
    retry,
    updateCuaDriver,
    dismissCuaDriver,
  };
}

/** Shared singleton controller for the Remote Screen Freefall drawer. */
export const freefallController = createFreefallStore();
