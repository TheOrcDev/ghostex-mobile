/**
 * Viewer session lifecycle hook: single `openStream` starter, Save-data reopen, 3 s status poll,
 * lease heartbeat, unexpected-disconnect view-only downgrade, and Close / Lock-on-end receipt flow.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { RemoteScreenCopy } from '../../copy';
import type { MachineConnectionTarget } from '../../machines/credentials';
import {
  controlRemoteScreen,
  leaveRemoteScreen,
  listRemoteScreenDisplays,
  lockRemoteScreen,
  readRemoteScreenStatus,
  startRemoteScreen,
  type RemoteScreenAccessLevel,
  type RemoteScreenStart,
  type RemoteScreenStopReason,
} from '../api';
import { LOCK_WATCH_START, nextLockWatch } from '../awayModel';
import { useRemoteScreenFilesStore } from '../filesApi';
import { useRemoteScreenHeartbeat } from '../security';
import {
  interpretLockOutcome,
  shouldRequestLockOnClose,
  type LockReceiptKind,
} from '../sessionState';
import { cancelRemoteScreenApproval } from '../useRemoteScreenHealthAndEntry';
import {
  buildViewerStartOptions,
  resolveCloseBehavior,
  type ViewerStreamTarget,
} from '../viewerSessionLogic';
import { NO_DISPLAYS, OPENING_TIMEOUT_MS, STATUS_POLL_MS } from './types';
import type { ViewerCore } from './useViewerCore';

export type OpenStreamFn = (
  targetMachine: MachineConnectionTarget,
  target: ViewerStreamTarget,
  opts: {
    saveData: boolean;
    accessLevel: RemoteScreenAccessLevel;
    takeControl: boolean;
    applyReady?: (answer: Extract<RemoteScreenStart, { kind: 'ready' }>) => boolean | void;
  },
) => Promise<RemoteScreenStart>;

export function useViewerSession(core: ViewerCore) {
  const coreRef = useRef(core);
  coreRef.current = core;
  const {
    machineId,
    machine,
    name,
    prefsHydrated,
    saveData,
    lockOnEnd,
    state,
    attempt,
    displays,
    activeTargetRef,
    leaseIdRef,
    isViewOnlyRef,
    hostReadOnlyRef,
    plannedRestart,
    plannedRestartRef,
    saveDataReopening,
    saveDataTimeoutRef,
    pageDisconnected,
    recordedSessionRef,
    autoGuideShownRef,
    webViewRecoveryCountRef,
    releaseAllInputsRef,
    dismissKeyboardRef,
  } = core;

  const [stoppedReason, setStoppedReason] = useState<RemoteScreenStopReason | null>(null);
  const [downgradedOnReconnect, setDowngradedOnReconnect] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [closingLockPending, setClosingLockPending] = useState(false);
  const [lockReceipt, setLockReceipt] = useState<LockReceiptKind>('not_requested');
  const [retryingLock, setRetryingLock] = useState(false);

  const closingRef = useRef(false);
  const exitedWhileLockingRef = useRef(false);
  const leavingExplicitlyRef = useRef(false);
  const wasDisconnectedRef = useRef(false);
  const downgradedOnReconnectRef = useRef(false);
  const stoppedReasonRef = useRef<RemoteScreenStopReason | null>(null);
  stoppedReasonRef.current = stoppedReason;

  const readySession = state.kind === 'ready' ? state : null;
  const readySessionRef = useRef<Extract<RemoteScreenStart, { kind: 'ready' }> | null>(null);
  readySessionRef.current = readySession;

  const lockOnEndRef = useRef(lockOnEnd);
  lockOnEndRef.current = lockOnEnd;
  const saveDataRef = useRef(saveData);
  saveDataRef.current = saveData;
  const appliedSaveDataRef = useRef<boolean | null>(null);
  const saveDataSeqRef = useRef(0);
  const liveSaveDataCtxRef = useRef({ machine, stateKind: state.kind, selectedDisplay: displays.selected });
  liveSaveDataCtxRef.current = { machine, stateKind: state.kind, selectedDisplay: displays.selected };

  const plannedRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPlannedRestartTimer = useCallback(() => {
    if (plannedRestartTimerRef.current !== null) {
      clearTimeout(plannedRestartTimerRef.current);
      plannedRestartTimerRef.current = null;
    }
  }, []);

  const beginPlannedRestart = useCallback(() => {
    clearPlannedRestartTimer();
    plannedRestartRef.current = true;
    wasDisconnectedRef.current = false;
    downgradedOnReconnectRef.current = false;
    coreRef.current.setPlannedRestart(true);
    setDowngradedOnReconnect(false);
    coreRef.current.setPageDisconnected(false);
  }, [clearPlannedRestartTimer, plannedRestartRef]);

  const endPlannedRestart = useCallback(() => {
    clearPlannedRestartTimer();
    plannedRestartRef.current = false;
    coreRef.current.setPlannedRestart(false);
  }, [clearPlannedRestartTimer, plannedRestartRef]);

  const armPlannedRestartTimeout = useCallback(
    (ms: number, onTimeout?: () => void) => {
      clearPlannedRestartTimer();
      plannedRestartTimerRef.current = setTimeout(() => {
        plannedRestartTimerRef.current = null;
        if (!plannedRestartRef.current) return;
        endPlannedRestart();
        onTimeout?.();
      }, ms);
    },
    [clearPlannedRestartTimer, endPlannedRestart, plannedRestartRef],
  );

  const heartbeat = useRemoteScreenHeartbeat({
    machine,
    leaseId: readySession?.leaseId ?? null,
    sharingEpoch: readySession?.sharingEpoch ?? null,
    idleTimeoutSecs: readySession?.idleTimeoutSecs ?? null,
    enabled: readySession !== null && stoppedReason === null && !plannedRestart,
    onHeartbeat: (hb) => {
      if (plannedRestartRef.current) return;
      if (leaseIdRef.current !== null && hb.leaseId !== leaseIdRef.current) return;
      const cur = coreRef.current;
      cur.setHostReadOnly(hb.grantedAccessLevel === 'view');
      if (downgradedOnReconnectRef.current) {
        cur.setLocalViewOnly(true);
      } else {
        cur.setLocalViewOnly(!hb.hasControl);
        if (hb.hasControl) cur.setControlRequestState('idle');
      }
      cur.syncActiveTargetRef.current(hb.scope, { windowScopeLocked: hb.windowScopeLocked });
    },
    onSessionEnded: () => {
      if (leavingExplicitlyRef.current || plannedRestartRef.current) return;
      const cur = coreRef.current;
      releaseAllInputsRef.current(false);
      cur.setActiveSheet('none');
      cur.setVoiceOpen(false);
      dismissKeyboardRef.current();
      if (cur.machine === null) {
        setStoppedReason('other');
        return;
      }
      void readRemoteScreenStatus(cur.machine).then((status) => {
        if (plannedRestartRef.current) return;
        setStoppedReason(status?.lastStopReason ?? 'hostStopped');
      });
    },
  });

  const heartbeatRef = useRef(heartbeat);
  heartbeatRef.current = heartbeat;

  // After an unexpected link drop recovers, stay watch-only AND release control on the computer
  // until the user explicitly taps Take control.
  useEffect(() => {
    if (state.kind !== 'ready') {
      wasDisconnectedRef.current = false;
      downgradedOnReconnectRef.current = false;
      setDowngradedOnReconnect(false);
      return;
    }
    if (plannedRestart || saveDataReopening) {
      wasDisconnectedRef.current = false;
      return;
    }
    if (pageDisconnected) {
      if (recordedSessionRef.current) wasDisconnectedRef.current = true;
    } else if (wasDisconnectedRef.current) {
      wasDisconnectedRef.current = false;
      downgradedOnReconnectRef.current = true;
      setDowngradedOnReconnect(true);
      coreRef.current.setLocalViewOnly(true);
      if (machine !== null && leaseIdRef.current !== null && !hostReadOnlyRef.current) {
        void controlRemoteScreen(machine, {
          action: 'release',
          leaseId: leaseIdRef.current,
          sharingEpoch: readySessionRef.current?.sharingEpoch ?? null,
        });
      }
    }
  }, [state.kind, pageDisconnected, plannedRestart, saveDataReopening, machine]);

  const openStream: OpenStreamFn = useCallback(
    async (targetMachine, target, streamOpts) => {
      const startOpts = buildViewerStartOptions(target, {
        saveData: streamOpts.saveData,
        accessLevel: streamOpts.accessLevel,
        takeControl: streamOpts.takeControl,
        leaseId: leaseIdRef.current,
      });
      const answer = await startRemoteScreen(targetMachine, startOpts);
      if (answer.kind === 'ready') {
        if (streamOpts.applyReady?.(answer) === false) return answer;
        leaseIdRef.current = answer.leaseId;
        const cur = coreRef.current;
        cur.setHostReadOnly(answer.grantedAccessLevel === 'view');
        cur.setLocalViewOnly(!answer.hasControl);
        cur.setState(answer);
      }
      return answer;
    },
    [leaseIdRef],
  );

  // Initial start (or retry on attempt change).
  useEffect(() => {
    const cur = coreRef.current;
    if (cur.machine === null || !prefsHydrated) return;
    let live = true;
    saveDataSeqRef.current += 1;
    if (saveDataTimeoutRef.current !== null) {
      clearTimeout(saveDataTimeoutRef.current);
      saveDataTimeoutRef.current = null;
    }
    cur.setSaveDataReopening(false);
    const initialSaveData = saveDataRef.current;
    appliedSaveDataRef.current = initialSaveData;
    cur.resetHealth();
    cur.resetDelayRef.current();
    recordedSessionRef.current = false;
    autoGuideShownRef.current = false;
    webViewRecoveryCountRef.current = 0;
    cur.setHasFirstRealFrame(false);
    cur.setOpeningTimedOut(false);
    cur.setControlRequestState('idle');
    cur.inputRefusedState.clear();
    cur.setActiveSheet('none');
    cur.setVoiceOpen(false);
    cur.setState({ kind: 'starting' });
    cur.setCopied(false);
    cur.setProblemHidden(false);
    cur.setBridgeMode('pending');
    cur.setHostSupportsSlowPointer(false);
    cur.setZoomScale(1);
    cur.setLiveFps(null);
    cur.setDragHeld(false);
    cur.setPageDisconnected(false);
    void openStream(cur.machine, activeTargetRef.current, {
      saveData: initialSaveData,
      accessLevel: 'control',
      takeControl: false,
      applyReady: (answer) => {
        if (!live) return false;
        if (answer.windowId !== null) {
          coreRef.current.syncActiveTargetRef.current(
            { kind: 'window', windowId: answer.windowId },
            { windowScopeLocked: answer.windowScopeLocked },
          );
        } else {
          coreRef.current.syncActiveTargetRef.current(answer.scope);
        }
      },
    }).then((answer) => {
      if (live && answer.kind !== 'ready') coreRef.current.setState(answer);
    });
    return () => {
      live = false;
    };
  }, [machineId, attempt, prefsHydrated, openStream]);

  // Live Save data toggle: keeps Session settings open and reopens the picture cleanly.
  useEffect(() => {
    if (!prefsHydrated) return;
    if (appliedSaveDataRef.current === null || appliedSaveDataRef.current === saveData) return;
    const prevSaveData = appliedSaveDataRef.current;
    appliedSaveDataRef.current = saveData;
    const ctx = liveSaveDataCtxRef.current;
    if (ctx.machine === null || ctx.stateKind !== 'ready') return;
    const seq = ++saveDataSeqRef.current;
    if (saveDataTimeoutRef.current !== null) {
      clearTimeout(saveDataTimeoutRef.current);
      saveDataTimeoutRef.current = null;
    }
    beginPlannedRestart();
    coreRef.current.setSaveDataReopening(true);
    const keepControl = !isViewOnlyRef.current;
    const targetForRestart: ViewerStreamTarget =
      activeTargetRef.current.scope === 'window'
        ? activeTargetRef.current
        : {
            scope: 'display',
            windowId: null,
            displayId: ctx.selectedDisplay ?? activeTargetRef.current.displayId,
            lockWindowScope: false,
          };
    void openStream(ctx.machine, targetForRestart, {
      saveData,
      accessLevel: keepControl ? 'control' : 'view',
      takeControl: keepControl,
      applyReady: () => {
        if (saveDataSeqRef.current !== seq) return false;
        const cur = coreRef.current;
        cur.resetHealth();
        cur.setZoomScale(1);
        cur.setLiveFps(null);
        cur.setDragHeld(false);
        saveDataTimeoutRef.current = setTimeout(() => {
          saveDataTimeoutRef.current = null;
          if (saveDataSeqRef.current === seq) {
            endPlannedRestart();
            coreRef.current.setSaveDataReopening(false);
            coreRef.current.setState({ kind: 'failed', code: 'pageFailed', message: '', problem: null });
          }
        }, OPENING_TIMEOUT_MS);
      },
    }).then((answer) => {
      if (saveDataSeqRef.current !== seq || answer.kind === 'ready') return;
      endPlannedRestart();
      const cur = coreRef.current;
      cur.setSaveDataReopening(false);
      if (readySessionRef.current !== null) {
        appliedSaveDataRef.current = prevSaveData;
        cur.setSaveData(prevSaveData);
        cur.toastState.show(RemoteScreenCopy.failedBody(answer.code, answer.message, name));
      } else {
        cur.setState(answer);
      }
    });
  }, [saveData, prefsHydrated, machineId, name, beginPlannedRestart, endPlannedRestart, openStream]);

  // While live: single 3 s status poll populates lock, problems, hostDetails, mic driver/mute, and window scope.
  useEffect(() => {
    const currentMachine = coreRef.current.machine;
    if (currentMachine === null || state.kind !== 'ready') return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = () => {
      void readRemoteScreenStatus(currentMachine).then((status) => {
        if (!live) return;
        if (status !== null) {
          const cur = coreRef.current;
          cur.setLocked(status.locked);
          const watching = cur.hasFirstRealFrame && !cur.pageDisconnected;
          cur.setLockWatch((prev) => nextLockWatch(prev, { kind: 'status', locked: status.locked, watching }));
          cur.setHostKeepsScreenUnlocked(status.keepsScreenUnlocked);
          cur.setHostLockOnEnd(status.lockOnEndEnabled);
          cur.setHostMicMuted(status.micMuted);
          cur.setHostMicActive(status.micActive);
          cur.setHostInputReleaseAfterMs(status.inputReleaseAfterMs);
          cur.setHostMacosVersion(status.macosVersion);
          // Nobody is watching there any more (stopped, removed, turned off): ask the lease now
          // instead of saying "Reconnecting" until the next heartbeat.
          if (!status.running && !plannedRestartRef.current && stoppedReasonRef.current === null) {
            void heartbeatRef.current.sendHeartbeatNow();
          }
          if (status.micDriver !== null) cur.setHostMicDriver(status.micDriver);
          // Same list as last time: keep the old array so nothing re-renders every poll.
          const shortcuts = status.voiceShortcuts;
          cur.setHostVoiceShortcuts((prev) =>
            JSON.stringify(prev) === JSON.stringify(shortcuts) ? prev : shortcuts,
          );
          cur.setHostDetails((prev) =>
            prev === null
              ? status.hostDetails
              : {
                  ...status.hostDetails,
                  quality: status.hostDetails.quality ?? prev.quality,
                },
          );
          if (status.hostDetails.platform !== '') {
            cur.setHostOs((prev) => (prev === '' ? status.hostDetails.platform : prev));
          }
          if (status.hostDetails.fileTransferEnabled === false) cur.setFilesOffered(false);
          cur.syncActiveTargetRef.current(status.scope, {
            windowScopeLocked: status.windowScopeLocked,
            updateTitle: true,
          });
          if (status.problem !== undefined && status.startedAtMs !== null) {
            const problem = status.problem;
            cur.setState((current) =>
              current.kind === 'ready' &&
              current.startedAtMs === status.startedAtMs &&
              (current.problem?.code !== problem?.code ||
                current.problem?.title !== problem?.title ||
                current.problem?.steps !== problem?.steps)
                ? { ...current, problem }
                : current,
            );
          }
        }
        timer = setTimeout(poll, STATUS_POLL_MS);
      });
    };
    poll();
    void listRemoteScreenDisplays(currentMachine).then((answer) => {
      if (live) coreRef.current.setDisplays(answer);
    });
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
      coreRef.current.setLocked(false);
      coreRef.current.setLockWatch(LOCK_WATCH_START);
      coreRef.current.setHostLockOnEnd(false);
      coreRef.current.setDisplays(NO_DISPLAYS);
    };
  }, [machineId, state.kind]);

  // Leave this phone's lease on unmount if not already closed explicitly.
  useEffect(() => {
    return () => {
      const currentReady = readySessionRef.current;
      if (currentReady !== null) {
        const store = useRemoteScreenFilesStore.getState();
        const existing = Object.values(store.transfersByViewer).flat();
        const hasRunning = existing.some((t) => t.status === 'running');
        if (!hasRunning) store.clearViewer(currentReady.uri);
      }
      const currentMachine = coreRef.current.machine;
      if (
        currentMachine === null ||
        leavingExplicitlyRef.current ||
        stoppedReasonRef.current !== null ||
        currentReady === null
      ) {
        return;
      }
      void leaveRemoteScreen(currentMachine, {
        leaseId: leaseIdRef.current,
        lock: lockOnEndRef.current && !hostReadOnlyRef.current,
      });
    };
  }, [machineId]);

  useEffect(() => {
    if (stoppedReason === null) return;
    leavingExplicitlyRef.current = true;
    releaseAllInputsRef.current(false);
    coreRef.current.setActiveSheet('none');
    coreRef.current.setVoiceOpen(false);
    dismissKeyboardRef.current();
  }, [stoppedReason]);

  useEffect(
    () => () => {
      if (saveDataTimeoutRef.current !== null) clearTimeout(saveDataTimeoutRef.current);
      clearPlannedRestartTimer();
    },
    [clearPlannedRestartTimer],
  );

  const exitWithoutWaitingForLock = useCallback(() => {
    exitedWhileLockingRef.current = true;
    setClosingLockPending(false);
    setLockReceipt('not_requested');
    coreRef.current.goBack();
  }, []);

  const beginLockAndLeave = useCallback(() => {
    const currentMachine = coreRef.current.machine;
    if (currentMachine === null) {
      coreRef.current.goBack();
      return;
    }
    exitedWhileLockingRef.current = false;
    setLeaving(true);
    setClosingLockPending(true);
    void leaveRemoteScreen(currentMachine, {
      leaseId: leaseIdRef.current,
      lock: true,
    })
      .then((res) => {
        if (exitedWhileLockingRef.current) return;
        setClosingLockPending(false);
        const receipt = interpretLockOutcome(res);
        if (receipt !== 'not_requested') {
          setLockReceipt(receipt);
        } else {
          coreRef.current.goBack();
        }
      })
      .catch(() => {
        if (exitedWhileLockingRef.current) return;
        setClosingLockPending(false);
        setLockReceipt('lock_unknown');
      });
  }, [leaseIdRef]);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    releaseAllInputsRef.current(false);
    leavingExplicitlyRef.current = true;
    setLeaving(true);
    coreRef.current.setActiveSheet('none');
    coreRef.current.setVoiceOpen(false);
    dismissKeyboardRef.current();

    const currentMachine = coreRef.current.machine;
    const shouldLock = shouldRequestLockOnClose(
      stoppedReasonRef.current,
      readySessionRef.current !== null && !hostReadOnlyRef.current,
      lockOnEndRef.current,
    );
    const behavior = resolveCloseBehavior({
      hasMachine: currentMachine !== null,
      hasReadySession: readySessionRef.current !== null,
      stoppedReason: stoppedReasonRef.current,
      lockRequested: shouldLock,
      hostReadOnly: hostReadOnlyRef.current,
    });
    if (behavior.kind === 'exitImmediately') {
      if (behavior.fireBackgroundLeave && currentMachine !== null) {
        void leaveRemoteScreen(currentMachine, { leaseId: leaseIdRef.current, lock: false }).catch(() => undefined);
      }
      coreRef.current.goBack();
      return;
    }
    beginLockAndLeave();
  }, [releaseAllInputsRef, dismissKeyboardRef, beginLockAndLeave, leaseIdRef, hostReadOnlyRef]);

  const handleRetryLock = useCallback(() => {
    const currentMachine = coreRef.current.machine;
    if (currentMachine === null || retryingLock) return;
    setRetryingLock(true);
    void lockRemoteScreen(currentMachine, { sharingEpoch: readySessionRef.current?.sharingEpoch ?? null })
      .then((res) => {
        setLockReceipt(
          interpretLockOutcome({
            lockRequested: true,
            lockStatus: res.lockStatus,
            locked: res.locked,
          }),
        );
      })
      .finally(() => setRetryingLock(false));
  }, [retryingLock]);

  const cancelPendingAndClose = useCallback(() => {
    leavingExplicitlyRef.current = true;
    const currentMachine = coreRef.current.machine;
    if (currentMachine !== null) {
      void cancelRemoteScreenApproval(currentMachine).catch(() => undefined);
    }
    coreRef.current.goBack();
  }, []);

  const resetForRetry = useCallback(() => {
    setStoppedReason(null);
    setDowngradedOnReconnect(false);
    setLeaving(false);
    coreRef.current.setControlAskStatus('idle');
    leaseIdRef.current = null;
    closingRef.current = false;
    leavingExplicitlyRef.current = false;
  }, [leaseIdRef]);

  return {
    readySession,
    readySessionRef,
    heartbeat,
    openStream,
    beginPlannedRestart,
    endPlannedRestart,
    armPlannedRestartTimeout,
    stoppedReason,
    setStoppedReason,
    downgradedOnReconnect,
    setDowngradedOnReconnect,
    downgradedOnReconnectRef,
    leaving,
    setLeaving,
    closingLockPending,
    lockReceipt,
    setLockReceipt,
    retryingLock,
    closingRef,
    leavingExplicitlyRef,
    exitWithoutWaitingForLock,
    beginLockAndLeave,
    close,
    handleRetryLock,
    cancelPendingAndClose,
    resetForRetry,
  };
}

export type ViewerSession = ReturnType<typeof useViewerSession>;
