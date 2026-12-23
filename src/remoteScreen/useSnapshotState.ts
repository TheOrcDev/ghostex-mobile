/**
 * State hook for the waiting-window snapshot viewer, one-tap typed approval card,
 * and Displays and windows source switching.
 *
 * Enforces:
 * - Fresh uncached snapshots on mount, manual refresh, pull-to-refresh, and foreground return.
 * - Live age counter (`stale` at `staleAfterMs`, `dimmed` at 60 s).
 * - Single-execution double-tap protection via `ApprovalSubmitGuard` keyed strictly per approval.
 * - Automatic fresh recapture right after an approval answer succeeds, clearing stale pending
 *   cards when the server reports `typedApproval: null`.
 * - Single snapshot request per source switch with a clean 8 s timeout + Go back.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { MachineConnectionTarget } from '../machines/credentials';
import type { NotificationTargetMode, RemoteScreenLink } from '../notifications/screenTarget';
import type { RemoteScreenDisplays } from './api';
import {
  answerTypedApproval,
  ApprovalSubmitGuard,
  buildLiveScreenLaunchParams,
  DEFAULT_STALE_AFTER_MS,
  fetchRemoteScreenSnapshot,
  isSnapshotLockedCode,
  listPickerDisplays,
  listRemoteScreenWindows,
  reconcileRetainedApproval,
  resolveApprovalUiForTarget,
  snapshotFreshness,
  SOURCE_SWITCH_TIMEOUT_MS,
  typedApprovalKey,
  type ApprovalUiState,
  type KeyedApprovalUiState,
  type LiveScreenLaunchParams,
  type RemoteScreenWindowItem,
  type SnapshotFreshness,
  type SnapshotRequestParams,
  type SnapshotResponse,
  type TypedApprovalReceipt,
  type TypedApprovalTarget,
} from './snapshotApi';
import { SnapshotCopy } from './snapshotCopy';

export type { ApprovalUiState } from './snapshotApi';

export type SnapshotTargetSelection = {
  windowId?: number;
  displayId?: number;
  expectedPid?: number;
  expectedBundleId?: string;
  notificationId?: string;
  mode: NotificationTargetMode;
};

export type SourceSwitchState =
  | { kind: 'idle' }
  | { kind: 'opening'; label: string; timedOut: boolean; failed?: boolean };

export type UseSnapshotStateResult = {
  snapshot: SnapshotResponse | null;
  loading: boolean;
  refreshing: boolean;
  freshness: SnapshotFreshness | null;
  target: SnapshotTargetSelection;
  /** Currently active typed approval card (cleared if server returns null and no settled receipt exists). */
  typedApproval: TypedApprovalTarget | null;
  approvalState: ApprovalUiState;
  /** Available displays and windows for the picker sheet. */
  displays: RemoteScreenDisplays;
  /** Explicit display label chosen from the picker (keeps display title crisp while list refreshes). */
  selectedDisplayLabel: string | null;
  windows: readonly RemoteScreenWindowItem[];
  sourcesLoading: boolean;
  windowsError: string | null;
  switchState: SourceSwitchState;
  /** Live launch params when ready to transition into `RemoteScreen`. */
  liveLaunchParams: LiveScreenLaunchParams | null;
  refresh: () => void;
  loadSources: () => void;
  selectWindow: (win: RemoteScreenWindowItem) => void;
  selectDisplay: (displayId: number, label: string) => void;
  cancelSourceSwitch: () => void;
  submitApproval: (decision: 'allow' | 'deny') => void;
};

const EMPTY_DISPLAYS: RemoteScreenDisplays = { selected: null, available: [] };

export function useSnapshotState(
  machine: MachineConnectionTarget | null,
  link: RemoteScreenLink,
): UseSnapshotStateResult {
  const [target, setTarget] = useState<SnapshotTargetSelection>(() => ({
    windowId: link.windowId,
    displayId: link.displayId,
    expectedPid: link.pid,
    expectedBundleId: link.bundleId,
    notificationId: link.notificationId,
    mode: link.mode,
  }));
  /** Monotonic trigger bumped when re-selecting the previous target after cancelling a switch. */
  const [fetchEpoch, setFetchEpoch] = useState(0);
  const [snapshot, setSnapshot] = useState<SnapshotResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [displays, setDisplays] = useState<RemoteScreenDisplays>(EMPTY_DISPLAYS);
  const [selectedDisplayLabel, setSelectedDisplayLabel] = useState<string | null>(null);
  const [windows, setWindows] = useState<readonly RemoteScreenWindowItem[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [windowsError, setWindowsError] = useState<string | null>(null);
  const [switchState, setSwitchState] = useState<SourceSwitchState>({ kind: 'idle' });
  const [keyedApprovalUi, setKeyedApprovalUi] = useState<KeyedApprovalUiState>(null);
  const [retainedApproval, setRetainedApproval] = useState<TypedApprovalTarget | null>(null);

  // The store replaces the machine's object on every regular check of the computer; only its id starts a new picture.
  const machineRef = useRef(machine);
  machineRef.current = machine;
  const machineId = machine?.id ?? null;

  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const guardRef = useRef(new ApprovalSubmitGuard());
  /** The answered request whose receipt the card shows; it outlives the guard's own record of it. */
  const shownReceiptRef = useRef<{ key: string; receipt: TypedApprovalReceipt } | null>(null);
  const linkSeenRef = useRef(false);
  const previousTargetRef = useRef<SnapshotTargetSelection>(target);
  const pendingSwitchLabelRef = useRef<string | undefined>(undefined);
  const switchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (switchTimerRef.current !== null) clearTimeout(switchTimerRef.current);
    };
  }, []);

  // Reset target cleanly if the route receives a new notification deep link while mounted.
  useEffect(() => {
    // The first run is the mount: the state already holds this link.
    if (!linkSeenRef.current) {
      linkSeenRef.current = true;
      return;
    }
    pendingSwitchLabelRef.current = undefined;
    guardRef.current = new ApprovalSubmitGuard();
    shownReceiptRef.current = null;
    const next: SnapshotTargetSelection = {
      windowId: link.windowId,
      displayId: link.displayId,
      expectedPid: link.pid,
      expectedBundleId: link.bundleId,
      notificationId: link.notificationId,
      mode: link.mode,
    };
    previousTargetRef.current = next;
    setTarget(next);
    setSnapshot(null);
    setFetchEpoch((n) => n + 1);
    setKeyedApprovalUi(null);
    setRetainedApproval(null);
    setSwitchState({ kind: 'idle' });
    setSelectedDisplayLabel(null);
  }, [
    link.machineId,
    link.windowId,
    link.displayId,
    link.mode,
    link.notificationId,
    link.sessionId,
    link.pid,
    link.bundleId,
  ]);

  const clearSwitchTimer = useCallback(() => {
    if (switchTimerRef.current !== null) {
      clearTimeout(switchTimerRef.current);
      switchTimerRef.current = null;
    }
  }, []);

  const fetchWithTarget = useCallback(
    async (nextTarget: SnapshotTargetSelection, options: { isRefresh?: boolean; switchLabel?: string } = {}) => {
      const machine = machineRef.current;
      if (machine === null) {
        setLoading(false);
        return;
      }
      const seq = ++reqSeqRef.current;
      const guard = guardRef.current;
      const startedTick = guard.snapshotStarted();
      if (options.switchLabel !== undefined) {
        const label = options.switchLabel;
        setSnapshot(null);
        setSwitchState({ kind: 'opening', label, timedOut: false });
        clearSwitchTimer();
        switchTimerRef.current = setTimeout(() => {
          if (mountedRef.current && reqSeqRef.current === seq) {
            setSwitchState({ kind: 'opening', label, timedOut: true });
          }
        }, SOURCE_SWITCH_TIMEOUT_MS);
      } else if (options.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const params: SnapshotRequestParams = {
        windowId: nextTarget.windowId,
        expectedPid: nextTarget.expectedPid,
        expectedBundleId: nextTarget.expectedBundleId,
        // Never send a fallback displayId alongside a waiting windowId: if that window is gone,
        // the server must report windowClosed/targetUnverified instead of widening to the display.
        displayId: nextTarget.windowId === undefined ? nextTarget.displayId : undefined,
        projectId: link.projectId,
        sessionId: link.sessionId,
        notificationId: nextTarget.notificationId,
        mode: nextTarget.mode,
      };
      const result = await fetchRemoteScreenSnapshot(machine, params);
      if (!mountedRef.current || reqSeqRef.current !== seq) return;

      clearSwitchTimer();
      setNowMs(Date.now());
      setLoading(false);
      setRefreshing(false);

      if (options.switchLabel !== undefined && result.status === 'error' && !isSnapshotLockedCode(result.code)) {
        setSwitchState({ kind: 'opening', label: options.switchLabel, timedOut: false, failed: true });
        return;
      }

      setSwitchState({ kind: 'idle' });
      setSnapshot(result);

      if (
        result.status === 'ok' ||
        result.status === 'windowClosed' ||
        result.status === 'windowProtected' ||
        result.status === 'targetUnverified'
      ) {
        const shown = result.typedApproval;
        guard.noteSnapshot(startedTick, shown);
        const receipt = shownReceiptRef.current;
        if (shown !== null && receipt !== null && guard.settledReceipt(shown) === null) {
          // A request is waiting that nobody answered yet, even when it reads like the last one.
          shownReceiptRef.current = null;
          setKeyedApprovalUi((prev) => (prev?.key === receipt.key ? null : prev));
        }
        setRetainedApproval((prev) =>
          reconcileRetainedApproval(
            prev,
            shown,
            prev !== null && receipt?.key === typedApprovalKey(prev) ? receipt.receipt : null,
          ),
        );
      }
    },
    [link.projectId, link.sessionId, clearSwitchTimer],
  );

  // Single fetch trigger for mount, target changes, and source switches (never double-fires).
  useEffect(() => {
    const switchLabel = pendingSwitchLabelRef.current;
    pendingSwitchLabelRef.current = undefined;
    void fetchWithTarget(target, { isRefresh: false, switchLabel });
  }, [machineId, target.windowId, target.displayId, target.mode, fetchEpoch, fetchWithTarget]);

  // Populate display names automatically when viewing a whole-screen snapshot so the header shows
  // the real display name without waiting for the user to open the picker.
  useEffect(() => {
    const machine = machineRef.current;
    if (machine === null || displays.available.length > 0) return;
    const isDisplayScope =
      (snapshot?.status === 'ok' && snapshot.scope === 'display') ||
      (target.mode === 'fullDisplayZoom' && target.windowId === undefined);
    if (!isDisplayScope) return;
    let live = true;
    void listPickerDisplays(machine).then((disp) => {
      if (live && mountedRef.current && disp.available.length > 0) {
        setDisplays(disp);
      }
    });
    return () => {
      live = false;
    };
  }, [
    machineId,
    snapshot?.status,
    snapshot?.status === 'ok' ? snapshot.scope : null,
    target.mode,
    target.windowId,
    displays.available.length,
  ]);

  // 1-second freshness ticker while a picture is displayed.
  useEffect(() => {
    if (snapshot?.status !== 'ok') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [snapshot?.status, snapshot?.status === 'ok' ? snapshot.capturedAtMs : 0]);

  // Refresh automatically when the app returns to the foreground.
  useEffect(() => {
    let previous: string = AppState.currentState ?? 'active';
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (previous !== 'active' && nextState === 'active') {
        void fetchWithTarget(target, { isRefresh: true });
      }
      previous = nextState;
    });
    return () => subscription.remove();
  }, [fetchWithTarget, target]);

  const refresh = useCallback(() => {
    void fetchWithTarget(target, { isRefresh: true });
  }, [fetchWithTarget, target]);

  const loadSources = useCallback(() => {
    const machine = machineRef.current;
    if (machine === null) return;
    setSourcesLoading(true);
    setWindowsError(null);
    void Promise.all([listPickerDisplays(machine), listRemoteScreenWindows(machine, { includeProtected: true })])
      .then(([disp, winRes]) => {
        if (!mountedRef.current) return;
        setDisplays(disp);
        if (winRes.ok) {
          setWindows(winRes.windows);
          setWindowsError(null);
        } else {
          setWindowsError(
            isSnapshotLockedCode(winRes.code)
              ? `${SnapshotCopy.lockedTitle}. ${SnapshotCopy.lockedBody}`
              : winRes.message || SnapshotCopy.windowsLoadFailed,
          );
        }
      })
      .catch(() => {
        if (mountedRef.current) setWindowsError(SnapshotCopy.windowsLoadFailed);
      })
      .finally(() => {
        if (mountedRef.current) setSourcesLoading(false);
      });
  }, []);

  const selectWindow = useCallback(
    (win: RemoteScreenWindowItem) => {
      previousTargetRef.current = target;
      const next: SnapshotTargetSelection = {
        windowId: win.id,
        displayId: win.displayId,
        expectedPid: win.pid > 0 ? win.pid : undefined,
        expectedBundleId: win.bundleId ?? undefined,
        mode: 'windowOnly',
      };
      pendingSwitchLabelRef.current =
        win.title.trim().length > 0 ? win.title : win.appName || SnapshotCopy.windowFallback;
      setSelectedDisplayLabel(null);
      setTarget(next);
      setFetchEpoch((n) => n + 1);
    },
    [target],
  );

  const selectDisplay = useCallback(
    (displayId: number, label: string) => {
      previousTargetRef.current = target;
      const next: SnapshotTargetSelection = {
        displayId,
        mode: 'fullDisplayZoom',
      };
      pendingSwitchLabelRef.current = label;
      setSelectedDisplayLabel(label);
      setTarget(next);
      setFetchEpoch((n) => n + 1);
    },
    [target],
  );

  const cancelSourceSwitch = useCallback(() => {
    clearSwitchTimer();
    pendingSwitchLabelRef.current = undefined;
    setSwitchState({ kind: 'idle' });
    setTarget(previousTargetRef.current);
    setFetchEpoch((n) => n + 1);
  }, [clearSwitchTimer]);

  const typedApproval = useMemo(() => {
    if (snapshot !== null && snapshot.status !== 'error' && snapshot.typedApproval !== null) {
      return snapshot.typedApproval;
    }
    return retainedApproval;
  }, [snapshot, retainedApproval]);

  const approvalState = useMemo(() => {
    const settled = typedApproval !== null ? guardRef.current.settledReceipt(typedApproval) : null;
    return resolveApprovalUiForTarget(typedApproval, keyedApprovalUi, settled);
  }, [typedApproval, keyedApprovalUi]);

  const submitApproval = useCallback(
    (decision: 'allow' | 'deny') => {
      const machine = machineRef.current;
      if (machine === null || typedApproval === null) return;
      const guard = guardRef.current;
      const approval = typedApproval;
      const approvalKey = typedApprovalKey(approval);
      if (guard.isInFlight(approval) || guard.settledReceipt(approval) !== null) {
        return;
      }
      setKeyedApprovalUi({ key: approvalKey, state: { kind: 'submitting', decision } });
      void guard
        .run(approval, () => answerTypedApproval(machine, approval, decision))
        .then(({ duplicate, receipt }) => {
          // A guard replaced meanwhile belongs to the link of an earlier notification.
          if (!mountedRef.current || receipt === null || guardRef.current !== guard) return;
          if (receipt.status !== 'failed') shownReceiptRef.current = { key: approvalKey, receipt };
          if (duplicate && receipt.status !== 'failed') {
            setKeyedApprovalUi({
              key: approvalKey,
              state: {
                kind: 'receipt',
                decision: receipt.status === 'denied' ? 'deny' : 'allow',
                receipt,
              },
            });
            return;
          }
          setKeyedApprovalUi({
            key: approvalKey,
            state: { kind: 'receipt', decision, receipt },
          });
          // Refresh right after answering, so the user sees the updated window or the request that replaced this one.
          if (receipt.status !== 'failed') {
            void fetchWithTarget(target, { isRefresh: true });
          }
        });
    },
    [typedApproval, fetchWithTarget, target],
  );

  const freshness = useMemo(() => {
    if (snapshot?.status !== 'ok') return null;
    return snapshotFreshness(snapshot.capturedAtMs, snapshot.staleAfterMs || DEFAULT_STALE_AFTER_MS, nowMs);
  }, [snapshot, nowMs]);

  const liveLaunchParams = useMemo(() => {
    if (machineId === null || snapshot?.status !== 'ok') return null;
    return buildLiveScreenLaunchParams(machineId, snapshot);
  }, [machineId, snapshot]);

  return {
    snapshot,
    loading,
    refreshing,
    freshness,
    target,
    typedApproval,
    approvalState,
    displays,
    selectedDisplayLabel,
    windows,
    sourcesLoading,
    windowsError,
    switchState,
    liveLaunchParams,
    refresh,
    loadSources,
    selectWindow,
    selectDisplay,
    cancelSourceSwitch,
    submitApproval,
  };
}
