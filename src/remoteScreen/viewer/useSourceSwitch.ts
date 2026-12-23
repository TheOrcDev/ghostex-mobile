/**
 * Display and window source switching, Displays & windows picker refresh, scope synchronization,
 * and Go-back reversion for `RemoteScreenScreen`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { RemoteScreenCopy } from '../../copy';
import {
  listRemoteScreenDisplays,
  switchRemoteScreenDisplay,
  type RemoteScreenDisplay,
} from '../api';
import {
  listRemoteScreenWindows,
  switchRemoteScreenWindow,
  type RemoteScreenWindowItem,
} from '../snapshotApi';
import { SnapshotCopy } from '../snapshotCopy';
import { resolveSourceSwitchStrategy, type ViewerStreamTarget } from '../viewerSessionLogic';
import {
  SOURCE_SWITCH_TIMEOUT_MS,
  type PendingScopeUpgrade,
  type SourceSwitchState,
} from './types';
import type { ViewerCore } from './useViewerCore';
import type { ViewerSession } from './useViewerSession';

export function useSourceSwitch(core: ViewerCore, session: ViewerSession) {
  const coreRef = useRef(core);
  coreRef.current = core;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const { activeTargetRef, isViewOnlyRef } = core;

  const [activeWindowTitle, setActiveWindowTitle] = useState<string>('');
  const activeWindowTitleRef = useRef<string>('');
  activeWindowTitleRef.current = activeWindowTitle;
  const [pickerWindows, setPickerWindows] = useState<RemoteScreenWindowItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerWindowsError, setPickerWindowsError] = useState<string | null>(null);
  const [pendingScopeUpgrade, setPendingScopeUpgrade] = useState<PendingScopeUpgrade | null>(null);
  const [sourceSwitch, setSourceSwitch] = useState<SourceSwitchState>(null);

  const sourceSwitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sourceSwitchSeqRef = useRef(0);
  const prevSourceTargetRef = useRef<{
    target: ViewerStreamTarget;
    title: string;
    displayId: number | null;
  } | null>(null);
  const switchCommittedOnServerRef = useRef(false);
  const displaysSelectedRef = useRef<number | null>(null);
  displaysSelectedRef.current = core.displays.selected;

  useEffect(
    () => () => {
      if (sourceSwitchTimerRef.current !== null) clearTimeout(sourceSwitchTimerRef.current);
    },
    [],
  );

  const syncActiveTargetFromScope = useCallback(
    (
      scope:
        | { kind: 'window'; windowId?: number | null; title?: string | null; appName?: string | null }
        | { kind: 'display'; displayId?: number | null }
        | { kind: 'unknown' }
        | null
        | undefined,
      options: { windowScopeLocked?: boolean; updateTitle?: boolean } = {},
    ) => {
      if (scope?.kind === 'window') {
        const nextWinId = scope.windowId ?? activeTargetRef.current.windowId;
        coreRef.current.setActiveTarget((prev) => {
          const nextLocked = options.windowScopeLocked ?? prev.lockWindowScope;
          return prev.scope === 'window' && prev.windowId === nextWinId && prev.lockWindowScope === nextLocked
            ? prev
            : { scope: 'window', windowId: nextWinId, displayId: null, lockWindowScope: nextLocked };
        });
        if (options.updateTitle) {
          const label = scope.title?.trim() || scope.appName?.trim() || '';
          if (label.length > 0) setActiveWindowTitle(label);
        }
      } else if (scope?.kind === 'display') {
        const nextDispId = scope.displayId;
        coreRef.current.setActiveTarget((prev) => {
          const resolvedDispId = nextDispId !== undefined ? nextDispId : prev.displayId;
          return prev.scope === 'display' && prev.displayId === resolvedDispId && !prev.lockWindowScope
            ? prev
            : { scope: 'display', windowId: null, displayId: resolvedDispId, lockWindowScope: false };
        });
      }
    },
    [activeTargetRef],
  );

  const refreshWindowNames = useCallback(() => {
    const machine = coreRef.current.machine;
    if (machine === null) return;
    void listRemoteScreenWindows(machine, { includeProtected: true }).then((res) => {
      if (res.ok) setPickerWindows(res.windows);
    });
  }, []);

  const openDisplaysAndWindowsPicker = useCallback(() => {
    const cur = coreRef.current;
    if (cur.keyboardOpen) cur.dismissKeyboardRef.current();
    cur.setActiveSheet('displays');
    if (cur.machine === null) return;
    setPickerLoading(true);
    setPickerWindowsError(null);
    // Un-updated 13.10.x servers have `/api/remoteScreenDisplays` only; skip `/api/remoteScreenWindows`.
    if (cur.bridgeMode === 'legacy') {
      void listRemoteScreenDisplays(cur.machine)
        .then((nextDisplays) => coreRef.current.setDisplays(nextDisplays))
        .catch(() => undefined)
        .finally(() => setPickerLoading(false));
      return;
    }
    void Promise.all([
      listRemoteScreenDisplays(cur.machine),
      listRemoteScreenWindows(cur.machine, { includeProtected: true }),
    ])
      .then(([nextDisplays, nextWindows]) => {
        coreRef.current.setDisplays(nextDisplays);
        if (nextWindows.ok) {
          setPickerWindows(nextWindows.windows);
          setPickerWindowsError(null);
        } else {
          setPickerWindowsError(nextWindows.message || SnapshotCopy.windowsLoadFailed);
        }
      })
      .catch(() => {
        setPickerWindowsError(SnapshotCopy.windowsLoadFailed);
      })
      .finally(() => setPickerLoading(false));
  }, []);

  const beginSourceSwitch = useCallback(
    (label: string): number => {
      if (sourceSwitchTimerRef.current !== null) clearTimeout(sourceSwitchTimerRef.current);
      const seq = ++sourceSwitchSeqRef.current;
      prevSourceTargetRef.current = {
        target: activeTargetRef.current,
        title: activeWindowTitleRef.current,
        displayId: displaysSelectedRef.current,
      };
      switchCommittedOnServerRef.current = false;
      coreRef.current.inputRefusedState.clear();
      setSourceSwitch({ kind: 'opening', label, timedOut: false });
      sourceSwitchTimerRef.current = setTimeout(() => {
        sourceSwitchTimerRef.current = null;
        if (sourceSwitchSeqRef.current !== seq) return;
        sessionRef.current.endPlannedRestart();
        setSourceSwitch((prev) => (prev?.kind === 'opening' ? { ...prev, timedOut: true } : prev));
      }, SOURCE_SWITCH_TIMEOUT_MS);
      return seq;
    },
    [activeTargetRef],
  );

  const failSourceSwitch = useCallback((label: string) => {
    if (sourceSwitchTimerRef.current !== null) {
      clearTimeout(sourceSwitchTimerRef.current);
      sourceSwitchTimerRef.current = null;
    }
    switchCommittedOnServerRef.current = false;
    sessionRef.current.endPlannedRestart();
    setSourceSwitch({ kind: 'opening', label, timedOut: false, failed: true });
  }, []);

  const finishSourceSwitch = useCallback(() => {
    if (sourceSwitchTimerRef.current !== null) {
      clearTimeout(sourceSwitchTimerRef.current);
      sourceSwitchTimerRef.current = null;
    }
    prevSourceTargetRef.current = null;
    switchCommittedOnServerRef.current = false;
    sessionRef.current.endPlannedRestart();
    setSourceSwitch(null);
  }, []);

  const finishOpeningSourceSwitch = useCallback(() => {
    setSourceSwitch((prev) => {
      if (prev === null || prev.kind !== 'opening' || prev.failed) {
        return prev;
      }
      if (sourceSwitchTimerRef.current !== null) {
        clearTimeout(sourceSwitchTimerRef.current);
        sourceSwitchTimerRef.current = null;
      }
      prevSourceTargetRef.current = null;
      switchCommittedOnServerRef.current = false;
      return null;
    });
  }, []);

  const goBackFromSourceSwitch = useCallback(() => {
    const curCore = coreRef.current;
    const curSession = sessionRef.current;
    sourceSwitchSeqRef.current += 1;
    if (sourceSwitchTimerRef.current !== null) {
      clearTimeout(sourceSwitchTimerRef.current);
      sourceSwitchTimerRef.current = null;
    }
    const prev = prevSourceTargetRef.current;
    const mayHaveSwitched = switchCommittedOnServerRef.current;
    prevSourceTargetRef.current = null;
    switchCommittedOnServerRef.current = false;
    setSourceSwitch(null);

    const cur = activeTargetRef.current;
    const targetChanged =
      prev !== null &&
      (mayHaveSwitched ||
        cur.scope !== prev.target.scope ||
        cur.windowId !== prev.target.windowId ||
        cur.displayId !== prev.target.displayId);
    if (!targetChanged || prev === null) {
      curSession.endPlannedRestart();
      return;
    }

    curCore.setActiveTarget(prev.target);
    setActiveWindowTitle(prev.title);

    if (curCore.machine === null) {
      curSession.endPlannedRestart();
      return;
    }

    const machine = curCore.machine;
    curSession.beginPlannedRestart();
    const revertSeq = sourceSwitchSeqRef.current;
    sourceSwitchTimerRef.current = setTimeout(() => {
      sourceSwitchTimerRef.current = null;
      if (sourceSwitchSeqRef.current === revertSeq) {
        sessionRef.current.endPlannedRestart();
      }
    }, SOURCE_SWITCH_TIMEOUT_MS);
    const keepControl = !isViewOnlyRef.current;
    const revertWithOpenStream = () => {
      void sessionRef.current
        .openStream(machine, prev.target, {
          saveData: coreRef.current.saveData,
          accessLevel: keepControl ? 'control' : 'view',
          takeControl: keepControl,
        })
        .then((answer) => {
          if (answer.kind !== 'ready') sessionRef.current.endPlannedRestart();
        })
        .catch(() => sessionRef.current.endPlannedRestart());
    };
    if (prev.target.scope === 'window' && prev.target.windowId !== null) {
      const prevWinId = prev.target.windowId;
      if (cur.lockWindowScope || prev.target.lockWindowScope) {
        revertWithOpenStream();
        return;
      }
      void switchRemoteScreenWindow(machine, prevWinId)
        .then((res) => {
          if (!res.ok) {
            sessionRef.current.endPlannedRestart();
            return;
          }
          coreRef.current.sendCommandRef.current({
            t: 'expectFreshFrame',
            waitForHello: true,
            targetScope: 'window',
            targetWindowId: prevWinId,
          });
        })
        .catch(() => sessionRef.current.endPlannedRestart());
      return;
    }

    const prevDispId = prev.target.displayId ?? prev.displayId;
    if (cur.lockWindowScope) {
      revertWithOpenStream();
      return;
    }
    if (prevDispId !== null) {
      void switchRemoteScreenDisplay(machine, prevDispId)
        .then(async (switched) => {
          if (!switched) {
            sessionRef.current.endPlannedRestart();
            return;
          }
          coreRef.current.sendCommandRef.current({
            t: 'expectFreshFrame',
            waitForHello: true,
            targetScope: 'display',
            targetDisplayId: prevDispId,
          });
          coreRef.current.setDisplays(await listRemoteScreenDisplays(machine));
        })
        .catch(() => sessionRef.current.endPlannedRestart());
      return;
    }
    curSession.endPlannedRestart();
  }, [activeTargetRef, isViewOnlyRef]);

  const restartStreamForTarget = useCallback(
    (nextTarget: ViewerStreamTarget, label: string, nextWindowTitle: string, seq: number) => {
      const curCore = coreRef.current;
      const machine = curCore.machine;
      if (machine === null) return;
      sessionRef.current.beginPlannedRestart();
      switchCommittedOnServerRef.current = true;
      const keepControl = !isViewOnlyRef.current;
      void sessionRef.current
        .openStream(machine, nextTarget, {
          saveData: curCore.saveData,
          accessLevel: keepControl ? 'control' : 'view',
          takeControl: keepControl,
          applyReady: () => {
            if (sourceSwitchSeqRef.current !== seq) return false;
            coreRef.current.setActiveTarget(nextTarget);
            setActiveWindowTitle(nextWindowTitle);
            coreRef.current.setHasFirstRealFrame(false);
            coreRef.current.setOpeningTimedOut(false);
            void listRemoteScreenDisplays(machine).then((d) => coreRef.current.setDisplays(d));
          },
        })
        .then((answer) => {
          if (sourceSwitchSeqRef.current === seq && answer.kind !== 'ready') {
            failSourceSwitch(label);
          }
        })
        .catch(() => {
          if (sourceSwitchSeqRef.current !== seq) return;
          failSourceSwitch(label);
        });
    },
    [isViewOnlyRef, failSourceSwitch],
  );

  const commitDisplaySwitch = useCallback(
    (display: RemoteScreenDisplay, label: string) => {
      const curCore = coreRef.current;
      curCore.setActiveSheet('none');
      setPendingScopeUpgrade(null);
      if (activeTargetRef.current.scope === 'display' && display.id === displaysSelectedRef.current) return;
      const machine = curCore.machine;
      if (machine === null) return;
      // Un-updated 13.10.x pages do not speak `mobileHostV2` and never emit `firstFrame`; switch
      // displays directly with no waiting cover and keep the simple viewer interactive.
      if (curCore.bridgeMode === 'legacy') {
        const seq = ++sourceSwitchSeqRef.current;
        void switchRemoteScreenDisplay(machine, display.id)
          .then(async (switched) => {
            if (sourceSwitchSeqRef.current !== seq) return;
            if (!switched) {
              coreRef.current.toastState.show(RemoteScreenCopy.displaySwitchFailed);
              return;
            }
            coreRef.current.setActiveTarget({
              scope: 'display',
              windowId: null,
              displayId: display.id,
              lockWindowScope: false,
            });
            setActiveWindowTitle('');
            coreRef.current.setDisplays(await listRemoteScreenDisplays(machine));
          })
          .catch(() => {
            if (sourceSwitchSeqRef.current !== seq) return;
            coreRef.current.toastState.show(RemoteScreenCopy.displaySwitchFailed);
          });
        return;
      }
      curCore.releaseAllInputsRef.current(true);
      const seq = beginSourceSwitch(label);
      const nextTarget: ViewerStreamTarget = {
        scope: 'display',
        windowId: null,
        displayId: display.id,
        lockWindowScope: false,
      };
      const strategy = resolveSourceSwitchStrategy({
        currentScope: activeTargetRef.current.scope,
        windowScopeLocked: activeTargetRef.current.lockWindowScope,
        targetKind: 'display',
      });
      if (strategy === 'restart') {
        restartStreamForTarget(nextTarget, label, '', seq);
        return;
      }
      sessionRef.current.beginPlannedRestart();
      switchCommittedOnServerRef.current = true;
      void switchRemoteScreenDisplay(machine, display.id)
        .then(async (switched) => {
          if (sourceSwitchSeqRef.current !== seq) return;
          if (!switched) {
            failSourceSwitch(label);
            return;
          }
          coreRef.current.setActiveTarget(nextTarget);
          setActiveWindowTitle('');
          coreRef.current.sendCommandRef.current({
            t: 'expectFreshFrame',
            waitForHello: true,
            targetScope: 'display',
            targetDisplayId: display.id,
          });
          coreRef.current.setDisplays(await listRemoteScreenDisplays(machine));
        })
        .catch(() => {
          if (sourceSwitchSeqRef.current !== seq) return;
          failSourceSwitch(label);
        });
    },
    [activeTargetRef, beginSourceSwitch, restartStreamForTarget, failSourceSwitch],
  );

  const handleSelectDisplayFromPicker = useCallback(
    (display: RemoteScreenDisplay, label: string) => {
      if (activeTargetRef.current.scope === 'window') {
        setPendingScopeUpgrade({ display, label });
        return;
      }
      commitDisplaySwitch(display, label);
    },
    [activeTargetRef, commitDisplaySwitch],
  );

  const handleSelectWindowFromPicker = useCallback(
    (win: RemoteScreenWindowItem) => {
      const curCore = coreRef.current;
      curCore.setActiveSheet('none');
      if (activeTargetRef.current.scope === 'window' && activeTargetRef.current.windowId === win.id) return;
      curCore.releaseAllInputsRef.current(true);
      const machine = curCore.machine;
      if (machine === null) return;
      const label = win.title || win.appName || SnapshotCopy.onlyThisWindow;
      const seq = beginSourceSwitch(label);
      const nextTarget: ViewerStreamTarget = {
        scope: 'window',
        windowId: win.id,
        displayId: null,
        lockWindowScope: activeTargetRef.current.lockWindowScope || true,
      };
      const strategy = resolveSourceSwitchStrategy({
        currentScope: activeTargetRef.current.scope,
        windowScopeLocked: activeTargetRef.current.lockWindowScope,
        targetKind: 'window',
      });
      if (strategy === 'restart') {
        restartStreamForTarget(nextTarget, label, label, seq);
        return;
      }
      sessionRef.current.beginPlannedRestart();
      switchCommittedOnServerRef.current = true;
      void switchRemoteScreenWindow(machine, win.id)
        .then((res) => {
          if (sourceSwitchSeqRef.current !== seq) return;
          if (!res.ok) {
            if (res.code === 'remoteScreenScopeLocked') {
              restartStreamForTarget(nextTarget, label, label, seq);
              return;
            }
            failSourceSwitch(label);
            return;
          }
          const resolvedTitle = res.window?.title || res.window?.appName || label;
          coreRef.current.setActiveTarget({
            scope: 'window',
            windowId: win.id,
            displayId: null,
            lockWindowScope: false,
          });
          setActiveWindowTitle(resolvedTitle);
          coreRef.current.sendCommandRef.current({
            t: 'expectFreshFrame',
            waitForHello: true,
            targetScope: 'window',
            targetWindowId: win.id,
          });
        })
        .catch(() => {
          if (sourceSwitchSeqRef.current !== seq) return;
          failSourceSwitch(label);
        });
    },
    [activeTargetRef, beginSourceSwitch, restartStreamForTarget, failSourceSwitch],
  );

  return {
    activeWindowTitle,
    pickerWindows,
    pickerLoading,
    pickerWindowsError,
    pendingScopeUpgrade,
    setPendingScopeUpgrade,
    sourceSwitch,
    setSourceSwitch,
    syncActiveTargetFromScope,
    refreshWindowNames,
    openDisplaysAndWindowsPicker,
    finishSourceSwitch,
    finishOpeningSourceSwitch,
    goBackFromSourceSwitch,
    commitDisplaySwitch,
    handleSelectDisplayFromPicker,
    handleSelectWindowFromPicker,
  };
}

export type ViewerSourceSwitch = ReturnType<typeof useSourceSwitch>;
