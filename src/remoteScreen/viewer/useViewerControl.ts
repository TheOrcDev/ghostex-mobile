/**
 * Viewer interactive control handlers: pointer/button actions, keyboard open/dismiss, tab
 * selection, View-only / Take-control / Ask-for-control handoff, computer lock, quality changes,
 * microphone shortcut dispatch, and destructive action confirmations.
 */

import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

import { RemoteScreenCopy } from '../../copy';
import { fallbackLockKeysyms } from '../ActionsSheet';
import { controlRemoteScreen, lockRemoteScreen } from '../api';
import { nextLockWatch } from '../awayModel';
import type { RemoteScreenQuality, ScrollStripRect } from '../hostBridge';
import { XK, charKeysym, type DangerousShortcutKind } from '../keyboard';
import type { MicShortcut } from '../mic';
import type { ViewerBarTab } from '../ViewerChrome';
import { resolveTakeControlAction } from '../viewerSessionLogic';
import { OPENING_TIMEOUT_MS, resolveMicShortcutKeysyms } from './types';
import type { ViewerCore } from './useViewerCore';
import type { ViewerSession } from './useViewerSession';
import type { ViewerSourceSwitch } from './useSourceSwitch';
import { setRemoteScreenQuality, type ViewerWebViewBridge } from './useViewerWebViewBridge';

export type ViewerControlDerived = {
  isViewOnly: boolean;
  isStaleLive: boolean;
  isLandscape: boolean;
};

export function useViewerControl(
  core: ViewerCore,
  session: ViewerSession,
  sourceSwitch: ViewerSourceSwitch,
  bridge: ViewerWebViewBridge,
  derived: ViewerControlDerived,
) {
  const coreRef = useRef(core);
  coreRef.current = core;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const sourceRef = useRef(sourceSwitch);
  sourceRef.current = sourceSwitch;
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  const derivedRef = useRef(derived);
  derivedRef.current = derived;

  const { state, keyboardOpen } = core;
  const { isViewOnly, isStaleLive, isLandscape } = derived;
  const [takingControl, setTakingControl] = useState(false);
  const micShortcutTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    const timers = micShortcutTimersRef.current;
    return () => {
      for (const id of timers) clearTimeout(id);
      timers.clear();
    };
  }, []);

  const releaseAllInputs = useCallback((reasonNotice?: boolean) => {
    for (const id of micShortcutTimersRef.current) clearTimeout(id);
    micShortcutTimersRef.current.clear();
    const cur = coreRef.current;
    const hadKeys = cur.keyControllerRef.current?.releaseAll('user') ?? false;
    if (cur.dragHeldRef.current) {
      cur.setDragHeld(false);
      bridgeRef.current.sendCommand({ t: 'button', button: 1, down: false });
      if (reasonNotice === true) cur.releaseNoticeState.show(RemoteScreenCopy.releasedMouseButton);
    } else if (hadKeys && reasonNotice === true) {
      cur.releaseNoticeState.show(RemoteScreenCopy.releasedHeldKeys);
    }
  }, []);

  // Let go of held inputs on rotation (AppState backgrounding is handled once by SessionGuard).
  const prevLandscapeRef = useRef(isLandscape);
  useEffect(() => {
    if (prevLandscapeRef.current !== isLandscape) {
      prevLandscapeRef.current = isLandscape;
      releaseAllInputs(true);
    }
  }, [isLandscape, releaseAllInputs]);

  const openSystemKeyboard = useCallback(() => {
    coreRef.current.setKeyboardSurface('system');
  }, []);

  const dismissWebViewKeyboard = useCallback(() => {
    coreRef.current.keyControllerRef.current?.releaseFingerDownInputs();
    coreRef.current.setKeyboardSurface('closed');
    Keyboard.dismiss();
    bridgeRef.current.notifyKeyboardHidden();
  }, []);

  // Close any open keyboard / special keys deck immediately if control is lost or stream goes stale.
  useEffect(() => {
    if ((isViewOnly || isStaleLive) && keyboardOpen) {
      dismissWebViewKeyboard();
    }
  }, [isViewOnly, isStaleLive, keyboardOpen, dismissWebViewKeyboard]);

  useEffect(() => {
    if (state.kind !== 'ready') return;
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      if (coreRef.current.keyboardSurface === 'system') {
        coreRef.current.keyControllerRef.current?.releaseFingerDownInputs();
        coreRef.current.setKeyboardSurface('closed');
      }
    });
    return () => sub.remove();
  }, [state.kind]);

  const handleRightClick = useCallback(() => {
    if (derivedRef.current.isViewOnly || derivedRef.current.isStaleLive) return;
    bridgeRef.current.sendCommand({ t: 'button', button: 3, down: true });
    bridgeRef.current.sendCommand({ t: 'button', button: 3, down: false });
    if (Platform.OS === 'ios') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    } else {
      void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click).catch(() => undefined);
    }
  }, []);

  const handleToggleDrag = useCallback(() => {
    if (derivedRef.current.isViewOnly || derivedRef.current.isStaleLive) return;
    const cur = coreRef.current;
    const next = !cur.dragHeldRef.current;
    cur.setDragHeld(next);
    bridgeRef.current.sendCommand({ t: 'button', button: 1, down: next });
    if (Platform.OS === 'ios') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    } else {
      void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Keyboard_Tap).catch(() => undefined);
    }
  }, []);

  const handleScrollStripRect = useCallback((rect: ScrollStripRect | null) => {
    const cur = coreRef.current;
    if (cur.state.kind !== 'ready' || cur.bridgeMode !== 'v2') return;
    bridgeRef.current.sendCommand({ t: 'scrollStrip', rect });
  }, []);

  const handleFit = useCallback(() => {
    bridgeRef.current.sendCommand({ t: 'fit' });
    coreRef.current.setZoomScale(1);
  }, []);

  const handleToggleSound = useCallback(() => {
    const cur = coreRef.current;
    if (cur.currentScope === 'window') return;
    cur.setSoundOn(!cur.soundOn);
  }, []);

  const handleToggleViewOnly = useCallback(
    (nextViewOnly: boolean) => {
      const cur = coreRef.current;
      const ses = sessionRef.current;
      if (cur.hostReadOnly) return;
      if (nextViewOnly) {
        releaseAllInputs(true);
        if (cur.keyboardOpen) dismissWebViewKeyboard();
        cur.setVoiceOpen(false);
        cur.setLocalViewOnly(true);
        if (cur.machine !== null && cur.leaseIdRef.current !== null) {
          void controlRemoteScreen(cur.machine, {
            action: 'release',
            leaseId: cur.leaseIdRef.current,
            sharingEpoch: ses.readySessionRef.current?.sharingEpoch ?? null,
          }).then(() => {
            void sessionRef.current.heartbeat.sendHeartbeatNow();
          });
        }
      } else {
        if (cur.machine === null || cur.leaseIdRef.current === null) {
          ses.downgradedOnReconnectRef.current = false;
          cur.setLocalViewOnly(false);
          ses.setDowngradedOnReconnect(false);
          return;
        }
        setTakingControl(true);
        void controlRemoteScreen(cur.machine, {
          action: 'acquire',
          leaseId: cur.leaseIdRef.current,
          takeControl: true,
          sharingEpoch: ses.readySessionRef.current?.sharingEpoch ?? null,
        })
          .then((res) => {
            const latest = coreRef.current;
            const latestSes = sessionRef.current;
            if (res.kind === 'ok') {
              latest.setHostReadOnly(res.grantedAccessLevel === 'view');
              if (res.hasControl) {
                latestSes.downgradedOnReconnectRef.current = false;
                latestSes.setDowngradedOnReconnect(false);
                latest.setLocalViewOnly(false);
                latest.setControlRequestState('idle');
                void latestSes.heartbeat.sendHeartbeatNow();
              } else {
                latest.setLocalViewOnly(true);
                latest.toastState.show("Couldn't take control. Try again.");
              }
            } else if (res.kind === 'heldByOther') {
              latest.setLocalViewOnly(true);
              latest.toastState.show(RemoteScreenCopy.viewOnlyDeck.controlHeldByOther(res.holderName ?? ''));
            } else if (res.kind === 'viewOnly') {
              latest.setHostReadOnly(true);
              latest.setLocalViewOnly(true);
              latest.toastState.show(res.message || 'This phone can only watch.');
            } else if (res.kind === 'ended') {
              latestSes.setStoppedReason('hostStopped');
            } else {
              latest.setLocalViewOnly(true);
              latest.toastState.show(res.message || "Couldn't take control. Try again.");
            }
          })
          .catch(() => {
            coreRef.current.setLocalViewOnly(true);
            coreRef.current.toastState.show("Couldn't take control. Try again.");
          })
          .finally(() => setTakingControl(false));
      }
    },
    [releaseAllInputs, dismissWebViewKeyboard],
  );

  const handleTakeOrAskControl = useCallback(() => {
    if (takingControl) return;
    const cur = coreRef.current;
    const ses = sessionRef.current;
    const action = resolveTakeControlAction({
      hasMachine: cur.machine !== null,
      hostReadOnly: cur.hostReadOnly,
      hasLease: cur.leaseIdRef.current !== null,
    });
    if (action === 'noop') return;
    if (action === 'local') {
      ses.downgradedOnReconnectRef.current = false;
      cur.setLocalViewOnly(false);
      ses.setDowngradedOnReconnect(false);
      return;
    }
    if (action === 'acquire') {
      handleToggleViewOnly(false);
      return;
    }
    if (cur.machine === null) return;
    const prevUri = ses.readySessionRef.current?.uri ?? null;
    ses.beginPlannedRestart();
    setTakingControl(true);
    cur.setControlRequestState('waiting');
    cur.setControlAskStatus('waiting');
    void ses
      .openStream(cur.machine, cur.activeTargetRef.current, {
        saveData: cur.saveData,
        accessLevel: 'control',
        takeControl: true,
        applyReady: (answer) => {
          const latest = coreRef.current;
          const latestSes = sessionRef.current;
          const stillViewOnly = answer.grantedAccessLevel === 'view';
          if (answer.hasControl) {
            latestSes.downgradedOnReconnectRef.current = false;
            latestSes.setDowngradedOnReconnect(false);
            latest.setControlRequestState('idle');
            latest.setControlAskStatus('idle');
          } else {
            latest.setControlRequestState('declined');
            latest.setControlAskStatus(stillViewOnly ? 'declined' : 'idle');
          }
          if (prevUri !== null && prevUri === answer.uri) {
            latestSes.endPlannedRestart();
          } else {
            latestSes.armPlannedRestartTimeout(OPENING_TIMEOUT_MS, () => {
              coreRef.current.setPageDisconnected(true);
            });
          }
        },
      })
      .then((answer) => {
        if (answer.kind === 'ready') return;
        const latest = coreRef.current;
        sessionRef.current.endPlannedRestart();
        if (answer.code === 'remoteScreenDeclined') {
          latest.setControlRequestState('declined');
          latest.setControlAskStatus('declined');
        } else if (answer.code === 'remoteScreenApprovalTimeout') {
          latest.setControlRequestState('timeout');
          latest.setControlAskStatus('timeout');
        } else {
          latest.setControlRequestState('timeout');
          latest.setControlAskStatus('failed');
        }
      })
      .catch(() => {
        sessionRef.current.endPlannedRestart();
        coreRef.current.setControlRequestState('timeout');
        coreRef.current.setControlAskStatus('failed');
      })
      .finally(() => setTakingControl(false));
  }, [takingControl, handleToggleViewOnly]);

  const handleSendKeys = useCallback((keys: readonly number[]) => {
    if (derivedRef.current.isViewOnly || derivedRef.current.isStaleLive || keys.length === 0) return;
    bridgeRef.current.sendCommand({ t: 'keys', keys });
  }, []);

  const handleLockComputer = useCallback(() => {
    releaseAllInputs(false);
    const cur = coreRef.current;
    if (cur.machine === null) return;
    // This phone's own Lock: the locked card then gives no advice about locking by itself.
    cur.setLockWatch((prev) => nextLockWatch(prev, { kind: 'phoneLocked' }));
    void lockRemoteScreen(cur.machine, {
      sharingEpoch: sessionRef.current.readySessionRef.current?.sharingEpoch ?? null,
    }).then((res) => {
      if (res.lockStatus === 'failed') {
        const keys = fallbackLockKeysyms(coreRef.current.hostOs);
        if (keys !== null) bridgeRef.current.sendCommand({ t: 'keys', keys });
      }
    });
  }, [releaseAllInputs]);

  const handleLockAndEndSession = useCallback(() => {
    const cur = coreRef.current;
    const ses = sessionRef.current;
    if (ses.closingRef.current) return;
    ses.closingRef.current = true;
    releaseAllInputs(false);
    ses.leavingExplicitlyRef.current = true;
    ses.setLeaving(true);
    cur.setActiveSheet('none');
    cur.setVoiceOpen(false);
    dismissWebViewKeyboard();
    if (cur.machine !== null) {
      ses.beginLockAndLeave();
    } else {
      const keys = fallbackLockKeysyms(cur.hostOs);
      if (keys !== null) bridgeRef.current.sendCommand({ t: 'keys', keys });
      cur.goBack();
    }
  }, [releaseAllInputs, dismissWebViewKeyboard]);

  const handleChangeQuality = useCallback((nextQuality: RemoteScreenQuality) => {
    const cur = coreRef.current;
    cur.setQualityError(null);
    const prevQuality = cur.hostDetails?.quality ?? 'balanced';
    cur.setHostDetails((prev) =>
      prev === null
        ? {
            platform: cur.hostOs,
            quality: nextQuality,
            soundEnabled: true,
            fileTransferEnabled: cur.filesOffered,
            clipboardEnabled: null,
            micEnabled: null,
            micActive: false,
            lockOnEndEnabled: cur.hostLockOnEnd,
            reportsAllowedFlags: false,
          }
        : { ...prev, quality: nextQuality },
    );
    if (cur.machine === null) return;
    void setRemoteScreenQuality(cur.machine, nextQuality).then((res) => {
      if (!res.ok) {
        coreRef.current.setHostDetails((prev) => (prev === null ? prev : { ...prev, quality: prevQuality }));
        coreRef.current.setQualityError(RemoteScreenCopy.settings.qualityChangeFailed);
      }
    });
  }, []);

  const sendMicShortcut = useCallback((shortcut: MicShortcut) => {
    if (derivedRef.current.isViewOnly || derivedRef.current.isStaleLive || shortcut.keys.length === 0) return;
    const syms = resolveMicShortcutKeysyms(shortcut.keys);
    if (syms === null) return;
    const schedule = (ms: number, fn: () => void, allowWhenViewOnly = false) => {
      const id = setTimeout(() => {
        micShortcutTimersRef.current.delete(id);
        if (!allowWhenViewOnly && (derivedRef.current.isViewOnly || derivedRef.current.isStaleLive)) return;
        fn();
      }, ms);
      micShortcutTimersRef.current.add(id);
    };
    const isRepeatedTap =
      shortcut.keys.length >= 2 && shortcut.keys.every((k) => k === shortcut.keys[0]);
    if (isRepeatedTap) {
      const sym = syms[0];
      const useSeparateDownUp = coreRef.current.bridgeMode === 'v2';
      // Space repeated taps (e.g. Esc Esc for Stop, or double-tap modifier shortcuts configured by
      // the user) like a crisp human double-tap so event listeners do not collapse 0 ms bursts.
      const TAP_HOLD_MS = 30;
      const TAP_STRIDE_MS = 110;
      for (let i = 0; i < shortcut.keys.length; i += 1) {
        const startMs = i * TAP_STRIDE_MS;
        if (useSeparateDownUp) {
          if (startMs === 0) {
            bridgeRef.current.sendCommand({ t: 'keyDown', keysym: sym });
          } else {
            schedule(startMs, () => bridgeRef.current.sendCommand({ t: 'keyDown', keysym: sym }));
          }
          schedule(startMs + TAP_HOLD_MS, () => bridgeRef.current.sendCommand({ t: 'keyUp', keysym: sym }), true);
        } else if (startMs === 0) {
          bridgeRef.current.sendCommand({ t: 'keys', keys: [sym] });
        } else {
          schedule(startMs, () => bridgeRef.current.sendCommand({ t: 'keys', keys: [sym] }));
        }
      }
      return;
    }
    if (syms.length === 1 && syms[0] === XK.Fn && coreRef.current.bridgeMode === 'v2') {
      bridgeRef.current.sendCommand({ t: 'keyDown', keysym: XK.Fn });
      schedule(30, () => bridgeRef.current.sendCommand({ t: 'keyUp', keysym: XK.Fn }), true);
      return;
    }
    bridgeRef.current.sendCommand({ t: 'keys', keys: syms });
  }, []);

  const handleRequestDangerousAction = useCallback(
    (kind: DangerousShortcutKind) => {
      const keyCtrl = coreRef.current.keyControllerRef.current;
      if (keyCtrl === null) return;
      if (kind === 'lock') {
        keyCtrl.triggerDangerousAction('lock', () => {
          handleLockComputer();
          coreRef.current.setActiveSheet('none');
        });
        return;
      }
      if (kind === 'lockAndEnd') {
        keyCtrl.triggerDangerousAction('lockAndEnd', () => {
          handleLockAndEndSession();
        });
        return;
      }
      keyCtrl.triggerDangerousAction(kind, () => {
        const isMac = coreRef.current.hostOs === 'macos' || coreRef.current.hostOs === '';
        if (kind === 'closeWindow') {
          handleSendKeys(isMac ? [XK.SuperL, charKeysym('w')] : [XK.AltL, XK.F4]);
        } else if (kind === 'quit') {
          handleSendKeys([XK.SuperL, charKeysym('q')]);
        } else if (kind === 'forceQuit') {
          handleSendKeys([XK.AltL, XK.SuperL, XK.Escape]);
        }
        coreRef.current.setActiveSheet('none');
      });
    },
    [handleLockComputer, handleLockAndEndSession, handleSendKeys],
  );

  const handleSelectTab = useCallback(
    (tab: ViewerBarTab) => {
      const cur = coreRef.current;
      if ((derivedRef.current.isViewOnly || derivedRef.current.isStaleLive) && tab !== 'controls') return;
      if (tab === 'controls') {
        if (cur.keyboardOpen) dismissWebViewKeyboard();
        cur.setVoiceOpen(false);
        cur.setActiveSheet((prev) => {
          const next = prev === 'controls' ? 'none' : 'controls';
          if (next === 'controls') sourceRef.current.refreshWindowNames();
          return next;
        });
        return;
      }
      if (tab === 'voice') {
        if (cur.keyboardOpen) dismissWebViewKeyboard();
        cur.setActiveSheet('none');
        cur.setFreefallOpenedOnce(true);
        cur.setVoiceOpen((prev) => !prev);
        return;
      }
      cur.setActiveSheet('none');
      cur.setVoiceOpen(false);
      if (tab === 'trackpad') {
        if (cur.keyboardOpen) dismissWebViewKeyboard();
        cur.setMode('trackpad');
      } else if (tab === 'touch') {
        if (cur.keyboardOpen) dismissWebViewKeyboard();
        if (cur.dragHeldRef.current) releaseAllInputs(true);
        cur.setMode('touch');
      } else if (tab === 'keyboard') {
        if (cur.keyboardOpen) {
          dismissWebViewKeyboard();
        } else {
          sourceRef.current.refreshWindowNames();
          openSystemKeyboard();
        }
      }
    },
    [dismissWebViewKeyboard, openSystemKeyboard, releaseAllInputs],
  );

  return {
    takingControl,
    releaseAllInputs,
    openSystemKeyboard,
    dismissWebViewKeyboard,
    handleRightClick,
    handleToggleDrag,
    handleScrollStripRect,
    handleFit,
    handleToggleSound,
    handleToggleViewOnly,
    handleTakeOrAskControl,
    handleSendKeys,
    handleLockComputer,
    handleLockAndEndSession,
    handleChangeQuality,
    sendMicShortcut,
    handleRequestDangerousAction,
    handleSelectTab,
  };
}

export type ViewerControl = ReturnType<typeof useViewerControl>;
