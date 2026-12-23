/**
 * Headless React Native hooks & RPC callers for Remote screen:
 * - `useRemoteScreenConnectionHealth`: live latency, stale-frame input pause, weak-link & cellular
 *   suggestions driven directly by `WebView.onMessage`.
 * - `readRemoteScreenEntry`, `cancelRemoteScreenApproval`, `useRemoteScreenEntry`,
 *   `useMachinesScreenEntries`, `useTerminalScreenEntry`: structured setup checklist, approval
 *   countdown, and Devices/Computer/Terminal entry state with older-gxserver fallback.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import { REMOTE_SCREEN_CAPABILITY } from './api';
import {
  INITIAL_CONNECTION_HEALTH,
  parseWebViewHealthMessage,
  reduceConnectionHealth,
  type RemoteScreenConnectionHealth,
} from './connectionHealth';
import {
  buildRemoteScreenEntryModel,
  computeApprovalRemainingMs,
  entryLivePollIntervalMs,
  parseRemoteScreenEntryStatus,
  REMOTE_SCREEN_MISSING_POLL_MS,
  REMOTE_SCREEN_UNSTREAMED_POLL_MS,
  resolveTerminalEntryButtonMode,
  synthesizeEntryFromLegacyStatus,
  type RemoteScreenEntryModel,
  type RemoteScreenEntrySource,
  type RemoteScreenEntryStatus,
  type TerminalScreenEntryButtonMode,
} from './entryModel';
import { subscribeRemoteScreenState } from './stateStream';

function useAppActive(): boolean {
  const [active, setActive] = useState(() => (AppState.currentState ?? 'active') === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next: AppStateStatus) => {
      setActive(next === 'active');
    });
    return () => subscription.remove();
  }, []);
  return active;
}

const SWITCH_TIMEOUT_MS = 15_000;

function machineDisplayName(machine: MachineConnectionTarget): string {
  const name = (machine as { name?: unknown }).name;
  return typeof name === 'string' && name.length > 0 ? name : machine.host;
}

function isOlderSwitchError(code: string | null | undefined): boolean {
  return (
    code === 'notFound' ||
    code === 'unknownEndpoint' ||
    code === 'badRequest' ||
    code === 'unknownAction' ||
    code === '' ||
    code === null
  );
}

// ---- Connection Health Hook ----

export type UseRemoteScreenConnectionHealthOptions = {
  isCellularActive?: boolean;
};

export type UseRemoteScreenConnectionHealthResult = {
  health: RemoteScreenConnectionHealth;
  /** Pass `event.nativeEvent.data` from `WebView.onMessage`; returns `true` when consumed. */
  onWebViewMessage: (raw: unknown) => boolean;
  resetHealth: () => void;
};

export function useRemoteScreenConnectionHealth(
  options: UseRemoteScreenConnectionHealthOptions = {},
): UseRemoteScreenConnectionHealthResult {
  const { isCellularActive = false } = options;
  const [health, setHealth] = useState<RemoteScreenConnectionHealth>(INITIAL_CONNECTION_HEALTH);
  const cellularRef = useRef(isCellularActive);
  cellularRef.current = isCellularActive;

  const onWebViewMessage = useCallback((raw: unknown): boolean => {
    const parsed = parseWebViewHealthMessage(raw);
    if (parsed === null) return false;
    setHealth((prev) =>
      reduceConnectionHealth(prev, parsed, Date.now(), {
        isCellularActive: cellularRef.current,
      }),
    );
    return true;
  }, []);

  const resetHealth = useCallback(() => {
    setHealth(INITIAL_CONNECTION_HEALTH);
  }, []);

  return { health, onWebViewMessage, resetHealth };
}

// ---- Entry Points RPC + Hooks (Devices, Computer & Terminal) ----

export type ReadRemoteScreenEntryOutcome = 'ok' | 'unsupported' | 'failed';

export type ReadRemoteScreenEntryResult = {
  outcome: ReadRemoteScreenEntryOutcome;
  status: RemoteScreenEntryStatus | null;
  source: RemoteScreenEntrySource;
  fetchedAtMs: number;
};

/**
 * Reads structured Remote screen entry readiness (`/api/remoteScreenSwitch { action: 'entry' }`)
 * with automatic fallback to `/api/remoteScreenStatus` on older gxservers. Distinguishes a
 * computer that genuinely lacks the `remoteScreen` capability (`unsupported`) from a transient
 * failure (`failed`) so callers preserve their last good state and retry cleanly.
 */
export async function readRemoteScreenEntry(
  machine: MachineConnectionTarget,
): Promise<ReadRemoteScreenEntryResult> {
  const fetchedAtMs = Date.now();
  const link = chatMachineLink(machine);
  if ((await link.route()) !== 'socket') {
    return { outcome: 'failed', status: null, source: 'none', fetchedAtMs };
  }
  if (link.capabilities()?.includes(REMOTE_SCREEN_CAPABILITY) !== true) {
    return { outcome: 'unsupported', status: null, source: 'none', fetchedAtMs };
  }

  const entryAnswer = await link.rpc('remoteScreenSwitch', { action: 'entry' }, SWITCH_TIMEOUT_MS);
  if (entryAnswer.error === null) {
    const parsed = parseRemoteScreenEntryStatus(entryAnswer.result);
    if (parsed !== null) {
      return { outcome: 'ok', status: parsed, source: 'entry', fetchedAtMs: Date.now() };
    }
  } else if (!isOlderSwitchError(entryAnswer.error.code)) {
    // Non-compatibility error (e.g. disconnected mid-call): still try legacy status before giving up.
  }

  const legacy = await link.rpc('remoteScreenStatus', {}, SWITCH_TIMEOUT_MS);
  if (legacy.error !== null) {
    return { outcome: 'failed', status: null, source: 'none', fetchedAtMs: Date.now() };
  }
  return {
    outcome: 'ok',
    status: synthesizeEntryFromLegacyStatus(machineDisplayName(machine), legacy.result),
    source: 'status-fallback',
    fetchedAtMs: Date.now(),
  };
}

/** Cancels this paired phone's own pending ask-once approval request on the computer. */
export async function cancelRemoteScreenApproval(
  machine: MachineConnectionTarget,
): Promise<{ cancelled: boolean; error: string | null }> {
  const answer = await chatMachineLink(machine).rpc(
    'remoteScreenSwitch',
    { action: 'cancelApproval' },
    SWITCH_TIMEOUT_MS,
  );
  if (answer.error !== null) {
    return { cancelled: false, error: answer.error.message };
  }
  const rec = (answer.result ?? {}) as { cancelled?: unknown };
  return { cancelled: rec.cancelled === true, error: null };
}

export type UseRemoteScreenEntryOptions = {
  enabled?: boolean;
  /**
   * Keep entry state synchronized with the computer while this screen is focused and visible:
   * listens to the computer's `remoteScreenStateChanged` stream and runs a light fallback check
   * only while something is still missing (or while the event stream is closed), stopping both
   * when the screen loses focus or the app leaves the foreground.
   */
  live?: boolean;
  /** Optional explicit refresh interval in ms while mounted (0 = event-driven + light missing check when `live`). */
  pollMs?: number;
};

export type UseRemoteScreenEntryResult = {
  model: RemoteScreenEntryModel;
  loading: boolean;
  refreshing: boolean;
  approvalRemainingSecs: number | null;
  refresh: () => Promise<RemoteScreenEntryModel>;
  cancelApproval: () => Promise<boolean>;
};

const EMPTY_MACHINES: readonly MachineConnectionTarget[] = [];
const EMPTY_ENTRY_MODEL: RemoteScreenEntryModel = buildRemoteScreenEntryModel(null, 'none', 0, null, '');

export type UseMachinesScreenEntriesOptions = {
  /**
   * Keep Devices card entries synchronized while the Devices page is focused and the app is
   * active: subscribes to each connected computer's `remoteScreenStateChanged` stream and runs a
   * light fallback check only for computers that still have something missing (or no open stream).
   */
  live?: boolean;
  /** Optional explicit polling interval in ms (used by single-computer approval waiting). */
  pollMs?: number;
};

function useMachinesScreenEntriesInternal(
  machines: readonly MachineConnectionTarget[],
  options: UseMachinesScreenEntriesOptions = {},
): {
  entriesByMachineId: Readonly<Record<string, RemoteScreenEntryModel>>;
  fetchedAtByMachineId: Readonly<Record<string, number>>;
  loading: boolean;
  refreshAll: () => Promise<void>;
} {
  const { live, pollMs = 0 } = options;
  const liveControlled = live !== undefined;
  const appActive = useAppActive();
  const isLive = live === true && appActive && machines.length > 0;

  const [entriesByMachineId, setEntriesByMachineId] = useState<Record<string, RemoteScreenEntryModel>>({});
  const [fetchedAtByMachineId, setFetchedAtByMachineId] = useState<Record<string, number>>({});
  const [failedInitialById, setFailedInitialById] = useState<Record<string, boolean>>({});
  const [streamOpenById, setStreamOpenById] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(machines.length > 0);
  const machinesRef = useRef(machines);
  machinesRef.current = machines;
  const liveAllowedRef = useRef(!liveControlled || isLive);
  liveAllowedRef.current = !liveControlled || isLive;
  const hasGoodByIdRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const inFlightRef = useRef<Set<string>>(new Set());
  const dirtyRef = useRef<Set<string>>(new Set());
  const seqRef = useRef<Map<string, number>>(new Map());
  const machineKey = machines.map((m) => m.id).join(',');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshOne = useCallback(async (machine: MachineConnectionTarget): Promise<void> => {
    const id = machine.id;
    if (inFlightRef.current.has(id)) {
      dirtyRef.current.add(id);
      return;
    }
    inFlightRef.current.add(id);
    dirtyRef.current.delete(id);
    const seq = (seqRef.current.get(id) ?? 0) + 1;
    seqRef.current.set(id, seq);
    try {
      const res = await readRemoteScreenEntry(machine);
      if (!mountedRef.current || seqRef.current.get(id) !== seq) return;
      if (res.outcome === 'ok' || res.outcome === 'unsupported') {
        if (res.status !== null) hasGoodByIdRef.current.add(id);
        else hasGoodByIdRef.current.delete(id);
        const model = buildRemoteScreenEntryModel(
          res.status,
          res.source,
          res.fetchedAtMs,
          res.fetchedAtMs,
          machineDisplayName(machine),
        );
        setEntriesByMachineId((prev) => ({ ...prev, [id]: model }));
        setFetchedAtByMachineId((prev) => ({ ...prev, [id]: res.fetchedAtMs }));
        setFailedInitialById((prev) => (prev[id] ? { ...prev, [id]: false } : prev));
      } else if (!hasGoodByIdRef.current.has(id)) {
        // Transient initial failure: keep retrying lightly while visible; if a good state already
        // exists in `hasGoodByIdRef`, keep it intact so Open screen does not vanish.
        const unavailable = buildRemoteScreenEntryModel(
          null,
          'none',
          res.fetchedAtMs,
          res.fetchedAtMs,
          machineDisplayName(machine),
        );
        setEntriesByMachineId((prev) => ({ ...prev, [id]: unavailable }));
        setFetchedAtByMachineId((prev) => ({ ...prev, [id]: res.fetchedAtMs }));
        setFailedInitialById((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
      }
    } finally {
      inFlightRef.current.delete(id);
      if (dirtyRef.current.has(id) && mountedRef.current && liveAllowedRef.current) {
        dirtyRef.current.delete(id);
        const latest = machinesRef.current.find((m) => m.id === id);
        if (latest !== undefined) {
          void refreshOne(latest);
        }
      }
    }
  }, []);

  const refreshAll = useCallback(async (): Promise<void> => {
    const list = machinesRef.current;
    if (list.length === 0) {
      hasGoodByIdRef.current.clear();
      setEntriesByMachineId({});
      setFetchedAtByMachineId({});
      setFailedInitialById({});
      setLoading(false);
      return;
    }
    const validIds = new Set(list.map((m) => m.id));
    for (const id of [...hasGoodByIdRef.current]) {
      if (!validIds.has(id)) hasGoodByIdRef.current.delete(id);
    }
    setFailedInitialById((prev) => {
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (validIds.has(k)) next[k] = v;
        else changed = true;
      }
      return changed ? next : prev;
    });
    setEntriesByMachineId((prev) => {
      let changed = false;
      const next: Record<string, RemoteScreenEntryModel> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (validIds.has(k)) next[k] = v;
        else changed = true;
      }
      return changed ? next : prev;
    });
    setLoading(true);
    try {
      await Promise.all(list.map((m) => refreshOne(m)));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [refreshOne]);

  // Fetch on mount, connected-machine changes, focus regain, or foreground return (never on blur/background).
  useEffect(() => {
    if (machinesRef.current.length === 0) {
      hasGoodByIdRef.current.clear();
      dirtyRef.current.clear();
      seqRef.current.clear();
      setEntriesByMachineId({});
      setFetchedAtByMachineId({});
      setFailedInitialById({});
      setLoading(false);
      return;
    }
    if (liveControlled && (!live || !appActive)) return;
    void refreshAll();
  }, [machineKey, liveControlled, live, appActive, refreshAll]);

  // Subscribe to each connected computer's `remoteScreenStateChanged` stream only while visible.
  useEffect(() => {
    if (!isLive) {
      setStreamOpenById({});
      return;
    }
    const unsubscribes = machinesRef.current.map((machine) =>
      subscribeRemoteScreenState(machine, {
        onChanged: () => {
          void refreshOne(machine);
        },
        onStreamStateChange: (open) => {
          setStreamOpenById((prev) => (prev[machine.id] === open ? prev : { ...prev, [machine.id]: open }));
        },
      }),
    );
    return () => {
      for (const unsub of unsubscribes) unsub();
    };
  }, [isLive, machineKey, refreshOne]);

  // Optional explicit polling interval (used while waiting for ask-once approval on opening).
  useEffect(() => {
    if (pollMs <= 0 || machinesRef.current.length === 0) return;
    if (liveControlled && !isLive) return;
    const id = setInterval(() => {
      for (const machine of machinesRef.current) void refreshOne(machine);
    }, pollMs);
    return () => clearInterval(id);
  }, [pollMs, machineKey, liveControlled, isLive, refreshOne]);

  // Light fallback checks only for computers with missing setup/permissions (4 s) or no open
  // state stream (10 s). Zero timers run once every visible computer is ready and streamed, or
  // whenever the page/app is not visible.
  const { missingPollKey, unstreamedPollKey } = useMemo(() => {
    if (!isLive || pollMs > 0) return { missingPollKey: '', unstreamedPollKey: '' };
    const missing: string[] = [];
    const unstreamed: string[] = [];
    for (const machine of machines) {
      const interval = entryLivePollIntervalMs(
        entriesByMachineId[machine.id],
        streamOpenById[machine.id] === true,
        failedInitialById[machine.id] === true,
      );
      if (interval === REMOTE_SCREEN_MISSING_POLL_MS) missing.push(machine.id);
      else if (interval === REMOTE_SCREEN_UNSTREAMED_POLL_MS) unstreamed.push(machine.id);
    }
    return { missingPollKey: missing.join(','), unstreamedPollKey: unstreamed.join(',') };
  }, [isLive, pollMs, machines, entriesByMachineId, streamOpenById, failedInitialById]);

  useEffect(() => {
    if (!isLive || missingPollKey.length === 0) return;
    const ids = new Set(missingPollKey.split(','));
    const id = setInterval(() => {
      for (const machine of machinesRef.current) {
        if (ids.has(machine.id)) void refreshOne(machine);
      }
    }, REMOTE_SCREEN_MISSING_POLL_MS);
    return () => clearInterval(id);
  }, [isLive, missingPollKey, refreshOne]);

  useEffect(() => {
    if (!isLive || unstreamedPollKey.length === 0) return;
    const ids = new Set(unstreamedPollKey.split(','));
    const id = setInterval(() => {
      for (const machine of machinesRef.current) {
        if (ids.has(machine.id)) void refreshOne(machine);
      }
    }, REMOTE_SCREEN_UNSTREAMED_POLL_MS);
    return () => clearInterval(id);
  }, [isLive, unstreamedPollKey, refreshOne]);

  return { entriesByMachineId, fetchedAtByMachineId, loading, refreshAll };
}

/**
 * Headless data hook for the Devices screen: fetches entry readiness across all
 * saved machines in parallel and exposes a map keyed by `machine.id`.
 */
export function useMachinesScreenEntries(
  machines: readonly MachineConnectionTarget[],
  options: UseMachinesScreenEntriesOptions = {},
): {
  entriesByMachineId: Readonly<Record<string, RemoteScreenEntryModel>>;
  loading: boolean;
  refreshAll: () => Promise<void>;
} {
  const { entriesByMachineId, loading, refreshAll } = useMachinesScreenEntriesInternal(machines, options);
  return { entriesByMachineId, loading, refreshAll };
}

export function useRemoteScreenEntry(
  machine: MachineConnectionTarget | null,
  options: UseRemoteScreenEntryOptions = {},
): UseRemoteScreenEntryResult {
  const { enabled = true, live, pollMs = 0 } = options;
  const machineId = machine?.id ?? null;
  const list = useMemo<readonly MachineConnectionTarget[]>(
    () => (enabled && machine !== null ? [machine] : EMPTY_MACHINES),
    // Keep identity stable while machine id and enabled flag stay unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, machineId],
  );
  const { entriesByMachineId, fetchedAtByMachineId, loading, refreshAll } =
    useMachinesScreenEntriesInternal(list, { live, pollMs });
  const [refreshing, setRefreshing] = useState(false);
  const [tickNowMs, setTickNowMs] = useState(() => Date.now());
  const machineRef = useRef(machine);
  machineRef.current = machine;

  const model = (machineId !== null ? entriesByMachineId[machineId] : undefined) ?? EMPTY_ENTRY_MODEL;
  const fetchedAtMs = machineId !== null ? (fetchedAtByMachineId[machineId] ?? null) : null;

  const isPending = model.status?.deviceApproval.state === 'pending';
  useEffect(() => {
    if (!isPending || (live !== undefined && !live)) return;
    const id = setInterval(() => setTickNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isPending, live]);

  const refresh = useCallback(async (): Promise<RemoteScreenEntryModel> => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
    return model;
  }, [refreshAll, model]);

  const cancelApproval = useCallback(async (): Promise<boolean> => {
    const target = machineRef.current;
    if (target === null) return false;
    const res = await cancelRemoteScreenApproval(target);
    if (res.cancelled) await refresh();
    return res.cancelled;
  }, [refresh]);

  const approvalRemainingMs =
    model.status !== null
      ? computeApprovalRemainingMs(model.status.deviceApproval, tickNowMs, fetchedAtMs)
      : null;
  const approvalRemainingSecs =
    approvalRemainingMs !== null ? Math.ceil(approvalRemainingMs / 1000) : null;

  return { model, loading, refreshing, approvalRemainingSecs, refresh, cancelApproval };
}

/**
 * Headless data hook for the Terminal screen entry point: tells the screen whether
 * to offer Open screen / Return to screen / Watch only / Setup / Approval pending, and supplies
 * the full setup & approval model.
 */
export function useTerminalScreenEntry(
  machine: MachineConnectionTarget | null,
  options: { hasActiveLocalSession?: boolean; enabled?: boolean } = {},
): UseRemoteScreenEntryResult & {
  showEntryButton: boolean;
  buttonMode: TerminalScreenEntryButtonMode;
} {
  const entry = useRemoteScreenEntry(machine, { enabled: options.enabled });
  const buttonMode = resolveTerminalEntryButtonMode(entry.model, options.hasActiveLocalSession === true);
  return {
    ...entry,
    buttonMode,
    showEntryButton: buttonMode !== 'hidden',
  };
}
