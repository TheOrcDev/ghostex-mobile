/**
 * Single boundary connecting `RemoteScreenScreen` to the viewer page message contract
 * (`hostBridge.ts` and `remoteScreenAndroidWebViewProps`).
 *
 * The phone injects no compatibility or touch scripts into the page; it posts typed commands via
 * `window.voxlHost(command)` and parses JSON events from `onMessage`. Un-updated computers that
 * never emit `bridgeReady` fall back cleanly on `onLoadEnd` to their own simple viewer.
 */

import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type {
  ShouldStartLoadRequest,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
} from 'react-native-webview/lib/WebViewTypes';

import { remoteScreenAndroidWebViewProps } from '../android';
import { readRemoteScreenStatus, SCREEN_RECORDING_PROBLEM_CODE } from '../api';
import { shouldCheckSessionNow } from '../awayModel';
import {
  buildHostCommandScript,
  meanDelayMs,
  normalizeHostOs,
  parseHostMessage,
  probeScreenDelayMs,
  setRemoteScreenQuality,
  withHostBarParam,
  type VoxlHostCommand,
} from '../hostBridge';
import { LANDSCAPE_TYPING_FOCUS_ZOOM, parseVoxlKeyboardMessage } from '../keyboard';
import type { PictureFrame } from '../ui';
import {
  formatInputRefusedNotice,
  isMainViewerDocumentUrl,
  shouldOpenWebViewSoftKeyboard,
} from '../viewerSessionLogic';
import { DELAY_POLL_MS } from './types';
import type { ViewerCore } from './useViewerCore';
import type { ViewerSession } from './useViewerSession';
import type { ViewerSourceSwitch } from './useSourceSwitch';

export { setRemoteScreenQuality };

export type ViewerBridgeDerived = {
  activePictureFrame: PictureFrame;
  landscapeKeyboardFrame: PictureFrame | null;
  reduceMotion: boolean;
  isLandscape: boolean;
  cannotControl: boolean;
  isStaleLive: boolean;
};

const LEGACY_FALLBACK_GRACE_MS = 300;

export function useViewerWebViewBridge(
  core: ViewerCore,
  session: ViewerSession,
  sourceSwitch: ViewerSourceSwitch,
  derived: ViewerBridgeDerived,
) {
  const coreRef = useRef(core);
  coreRef.current = core;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const sourceRef = useRef(sourceSwitch);
  sourceRef.current = sourceSwitch;

  const {
    webViewRef,
    state,
    mode,
    voiceOpen,
    locked,
    pointerSpeed,
    followPointerWhenZoomed,
    reverseMouseScroll,
    reverseTrackpadScroll,
    soundOn,
    currentScope,
    bridgeMode,
    bridgeReadySeq,
    hostSupportsSlowPointer,
  } = core;
  const { activePictureFrame, landscapeKeyboardFrame, reduceMotion, isLandscape, cannotControl, isStaleLive } = derived;

  const [delaySamples, setDelaySamples] = useState<number[]>([]);
  const bridgeModeRef = useRef(bridgeMode);
  bridgeModeRef.current = bridgeMode;
  const legacyFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageLoadedWithoutBridgeRef = useRef(false);

  const clearLegacyFallbackTimer = useCallback(() => {
    if (legacyFallbackTimerRef.current !== null) {
      clearTimeout(legacyFallbackTimerRef.current);
      legacyFallbackTimerRef.current = null;
    }
  }, []);

  const resetDelay = useCallback(() => {
    setDelaySamples([]);
  }, []);

  const sendCommand = useCallback(
    (command: VoxlHostCommand) => {
      webViewRef.current?.injectJavaScript(buildHostCommandScript(command));
    },
    [webViewRef],
  );

  const notifyKeyboardHidden = useCallback(() => {
    sendCommand({ t: 'keyboard', open: false });
  }, [sendCommand]);

  // Measure loopback `healthz` latency every 3 seconds (mean of last 3 samples).
  useEffect(() => {
    if (state.kind !== 'ready') return;
    const uri = state.uri;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const measure = () => {
      void probeScreenDelayMs(uri).then((ms) => {
        if (!live) return;
        // A slow or lost check only hides the number: on a busy link it waits behind the picture. Whether the screen
        // is connected is the page's own word (`pageDisconnected`).
        setDelaySamples((prev) => (ms === null ? [] : [...prev.slice(-2), ms]));
        timer = setTimeout(measure, DELAY_POLL_MS);
      });
    };
    measure();
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [state]);

  // Sync picture frame, trackpad mode, pointer settings, sound, and paused input with the page.
  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (state.kind !== 'ready' || bridgeMode !== 'v2') return;
    const modeChanged = prevModeRef.current !== mode;
    prevModeRef.current = mode;
    sendCommand({
      t: 'frame',
      ...activePictureFrame,
      focusZoom: landscapeKeyboardFrame !== null ? LANDSCAPE_TYPING_FOCUS_ZOOM : undefined,
      animate: modeChanged && !reduceMotion && !isLandscape,
    });
  }, [
    state.kind,
    bridgeMode,
    bridgeReadySeq,
    activePictureFrame,
    landscapeKeyboardFrame,
    mode,
    reduceMotion,
    isLandscape,
    sendCommand,
  ]);

  useEffect(() => {
    if (state.kind !== 'ready' || bridgeMode !== 'v2') return;
    sendCommand({ t: 'trackpad', on: (mode === 'trackpad' || voiceOpen) && !cannotControl });
  }, [state.kind, bridgeMode, bridgeReadySeq, mode, voiceOpen, cannotControl, sendCommand]);

  useEffect(() => {
    if (state.kind !== 'ready' || bridgeMode !== 'v2') return;
    const effectiveSpeed = hostSupportsSlowPointer ? pointerSpeed : Math.max(1.0, pointerSpeed);
    sendCommand({ t: 'pointer', speed: effectiveSpeed, follow: followPointerWhenZoomed });
  }, [
    state.kind,
    bridgeMode,
    bridgeReadySeq,
    pointerSpeed,
    hostSupportsSlowPointer,
    followPointerWhenZoomed,
    sendCommand,
  ]);

  useEffect(() => {
    if (state.kind !== 'ready' || bridgeMode !== 'v2') return;
    // A computer with an older page ignores it.
    sendCommand({ t: 'scrolling', reverseMouse: reverseMouseScroll, reverseTrackpad: reverseTrackpadScroll });
  }, [state.kind, bridgeMode, bridgeReadySeq, reverseMouseScroll, reverseTrackpadScroll, sendCommand]);

  useEffect(() => {
    if (state.kind !== 'ready' || bridgeMode !== 'v2') return;
    // The page's name for "send no input": a stale picture and a locked computer pause it too.
    sendCommand({ t: 'viewOnly', on: cannotControl || isStaleLive || locked });
  }, [state.kind, bridgeMode, bridgeReadySeq, cannotControl, isStaleLive, locked, sendCommand]);

  useEffect(() => {
    if (state.kind !== 'ready' || bridgeMode !== 'v2') return;
    sendCommand({ t: 'sound', on: currentScope === 'window' ? false : soundOn, volume: 80 });
  }, [state.kind, bridgeMode, bridgeReadySeq, soundOn, currentScope, sendCommand]);

  // Auto-reload the WebView once if iOS (`onContentProcessDidTerminate`) or Android
  // (`onRenderProcessGone`) terminates the page; fall back to Opening-failed on repeat crash.
  const handleWebViewProcessCrash = useCallback(() => {
    const cur = coreRef.current;
    cur.releaseAllInputsRef.current(false);
    if (cur.webViewRecoveryCountRef.current < 1) {
      cur.webViewRecoveryCountRef.current += 1;
      cur.setHasFirstRealFrame(false);
      cur.setOpeningTimedOut(false);
      cur.setBridgeMode('pending');
      cur.setHostSupportsSlowPointer(false);
      cur.setWebViewReloadKey((n) => n + 1);
      return;
    }
    // The simple viewer draws no failure card, so its mode goes with its page.
    bridgeModeRef.current = 'pending';
    cur.setBridgeMode('pending');
    cur.setState({ kind: 'failed', code: 'pageFailed', message: '', problem: null });
  }, []);

  const androidWebViewProps = useMemo(
    () => remoteScreenAndroidWebViewProps({ onRenderProcessGone: handleWebViewProcessCrash }),
    [handleWebViewProcessCrash],
  );

  const viewerUri = useMemo(() => {
    if (state.kind !== 'ready') return '';
    return withHostBarParam(state.uri);
  }, [state]);

  useEffect(() => {
    pageLoadedWithoutBridgeRef.current = false;
    clearLegacyFallbackTimer();
    return clearLegacyFallbackTimer;
  }, [viewerUri, core.webViewReloadKey, clearLegacyFallbackTimer]);

  // Un-updated 13.10.x servers return no `leaseId` and their viewer page never emits `bridgeReady`.
  // Updated computers always return a `leaseId` (and may serve a plain HTML waiting page while
  // waiting for Screen Recording permission), so never drop them into the simple viewer.
  // For un-updated computers, waiting for Screen Recording only delays the 300 ms simple-viewer
  // fallback rather than cancelling it: the switch runs once the page has loaded AND the permission
  // waiting problem has cleared, whichever arrives last.
  const scheduleLegacyFallbackIfEligible = useCallback(() => {
    const cur = coreRef.current;
    const isWaitingScreenAccess =
      cur.state.kind === 'ready' && cur.state.problem?.code === SCREEN_RECORDING_PROBLEM_CODE;
    const isOldServerWithoutLease =
      cur.state.kind === 'ready' ? cur.state.leaseId === null : cur.leaseIdRef.current === null;
    if (
      bridgeModeRef.current !== 'pending' ||
      !pageLoadedWithoutBridgeRef.current ||
      !isOldServerWithoutLease ||
      isWaitingScreenAccess
    ) {
      return;
    }
    clearLegacyFallbackTimer();
    legacyFallbackTimerRef.current = setTimeout(() => {
      legacyFallbackTimerRef.current = null;
      const latest = coreRef.current;
      const stillWaitingPermission =
        latest.state.kind === 'ready' && latest.state.problem?.code === SCREEN_RECORDING_PROBLEM_CODE;
      const stillOldServer =
        latest.state.kind === 'ready' ? latest.state.leaseId === null : latest.leaseIdRef.current === null;
      if (
        bridgeModeRef.current !== 'pending' ||
        !pageLoadedWithoutBridgeRef.current ||
        !stillOldServer ||
        stillWaitingPermission
      ) {
        return;
      }
      bridgeModeRef.current = 'legacy';
      latest.setBridgeMode('legacy');
      latest.setHostSupportsSlowPointer(false);
    }, LEGACY_FALLBACK_GRACE_MS);
  }, [clearLegacyFallbackTimer]);

  const handleWebViewLoadEnd = useCallback(() => {
    if (bridgeModeRef.current !== 'pending') return;
    pageLoadedWithoutBridgeRef.current = true;
    scheduleLegacyFallbackIfEligible();
  }, [scheduleLegacyFallbackIfEligible]);

  const waitingScreenAccess = state.kind === 'ready' && state.problem?.code === SCREEN_RECORDING_PROBLEM_CODE;
  useEffect(() => {
    if (waitingScreenAccess) {
      clearLegacyFallbackTimer();
    } else {
      scheduleLegacyFallbackIfEligible();
    }
  }, [waitingScreenAccess, clearLegacyFallbackTimer, scheduleLegacyFallbackIfEligible]);

  const handleWebViewError = useCallback(() => {
    pageLoadedWithoutBridgeRef.current = false;
    clearLegacyFallbackTimer();
    sessionRef.current.endPlannedRestart();
    if (bridgeModeRef.current === 'legacy') {
      bridgeModeRef.current = 'pending';
      coreRef.current.setBridgeMode('pending');
    }
    coreRef.current.setState({ kind: 'failed', code: 'pageFailed', message: '', problem: null });
  }, [clearLegacyFallbackTimer]);

  const handleWebViewHttpError = useCallback(
    (event: WebViewHttpErrorEvent) => {
      const { statusCode, url } = event.nativeEvent;
      if (typeof statusCode !== 'number' || statusCode < 400) return;
      const cur = coreRef.current;
      const ses = sessionRef.current;
      if (ses.leavingExplicitlyRef.current || cur.state.kind !== 'ready') return;
      const activeUri = withHostBarParam(cur.state.uri);
      if (!isMainViewerDocumentUrl(url, activeUri)) return;
      pageLoadedWithoutBridgeRef.current = false;
      clearLegacyFallbackTimer();
      ses.endPlannedRestart();
      if (statusCode === 404 || statusCode === 410) {
        // Proxy returns 404 when the ticket expired or sharing ended ("This screen session has ended").
        // Show the ended state with Try again immediately instead of raw plain text, then refine the
        // stop reason if the computer reports a more specific one.
        ses.setStoppedReason('helperExited');
        if (cur.machine !== null) {
          const failedUri = cur.state.uri;
          void readRemoteScreenStatus(cur.machine).then((status) => {
            const latest = coreRef.current;
            if (latest.state.kind !== 'ready' || latest.state.uri !== failedUri) return;
            if (status?.lastStopReason != null) {
              sessionRef.current.setStoppedReason(status.lastStopReason);
            }
          });
        }
        return;
      }
      handleWebViewError();
    },
    [clearLegacyFallbackTimer, handleWebViewError],
  );

  const shouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest) => state.kind === 'ready' && request.url.startsWith(state.uri),
    [state],
  );

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const cur = coreRef.current;
      const src = sourceRef.current;
      if (cur.micHandleWebViewMessageRef.current(event)) return;
      if (cur.onHealthMessageRef.current(event.nativeEvent.data)) return;
      const keyEvent = parseVoxlKeyboardMessage(event.nativeEvent.data);
      if (
        keyEvent !== null &&
        (keyEvent.t === 'softKey' ||
          keyEvent.t === 'softText' ||
          keyEvent.t === 'modifierUsed' ||
          keyEvent.t === 'oneShotConsumed' ||
          keyEvent.t === 'releasedAll')
      ) {
        cur.keyControllerRef.current?.handleHostEvent(keyEvent);
        return;
      }
      const msg = parseHostMessage(event.nativeEvent.data);
      if (msg === null) return;
      if ('type' in msg && msg.type === 'voxl-haptic') {
        if (Platform.OS === 'android') {
          const effect =
            msg.style === 'light' ? Haptics.AndroidHaptics.Keyboard_Tap : Haptics.AndroidHaptics.Context_Click;
          void Haptics.performAndroidHapticsAsync(effect).catch(() => undefined);
        } else {
          const style = msg.style === 'light' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium;
          void Haptics.impactAsync(style).catch(() => undefined);
        }
        return;
      }
      if (!('t' in msg)) return;
      switch (msg.t) {
        case 'bridgeReady':
          pageLoadedWithoutBridgeRef.current = false;
          clearLegacyFallbackTimer();
          bridgeModeRef.current = 'v2';
          cur.setBridgeMode('v2');
          cur.setBridgeReadySeq((n) => n + 1);
          if (msg.deskW > 0 && msg.deskH > 0) cur.setDeskSize({ w: msg.deskW, h: msg.deskH });
          if (msg.os !== '') cur.setHostOs(normalizeHostOs(msg.os));
          if (typeof msg.pointerSpeedSupported === 'boolean') {
            cur.setHostSupportsSlowPointer(msg.pointerSpeedSupported);
          } else if (msg.capabilities !== undefined) {
            cur.setHostSupportsSlowPointer(msg.capabilities.includes('pointerSpeedV1'));
          }
          break;
        case 'bridgeUnsupported':
          pageLoadedWithoutBridgeRef.current = false;
          clearLegacyFallbackTimer();
          bridgeModeRef.current = 'legacy';
          cur.setBridgeMode('legacy');
          cur.setHostSupportsSlowPointer(false);
          break;
        case 'state':
          if (msg.capabilities?.includes('mobileHostV2')) {
            pageLoadedWithoutBridgeRef.current = false;
            clearLegacyFallbackTimer();
            if (bridgeModeRef.current !== 'v2') {
              bridgeModeRef.current = 'v2';
              cur.setBridgeMode('v2');
              cur.setBridgeReadySeq((n) => n + 1);
            }
          }
          if (
            shouldCheckSessionNow({
              wasConnected: !cur.pageDisconnected,
              connected: msg.connected,
              ended: msg.ended === true,
              plannedRestart: cur.plannedRestartRef.current,
            })
          ) {
            // Ask the computer now whether this session still lives: a stopped one shows its end
            // card at once instead of "Reconnecting" until the next heartbeat (awayModel.ts).
            void sessionRef.current.heartbeat.sendHeartbeatNow();
          }
          if (!cur.plannedRestartRef.current) {
            cur.setPageDisconnected(!msg.connected);
          }
          if (msg.os !== '') cur.setHostOs(normalizeHostOs(msg.os));
          if (msg.capabilities !== undefined) {
            cur.setHostSupportsSlowPointer(msg.capabilities.includes('pointerSpeedV1'));
          }
          cur.setCannotControl(msg.readOnly);
          cur.setSoundOffered(msg.sound.offered);
          if (msg.clipboard !== undefined) {
            const nextClipboard = msg.clipboard;
            cur.setHostDetails((prev) => (prev === null ? prev : { ...prev, clipboardEnabled: nextClipboard }));
          }
          if (msg.files !== undefined) {
            cur.setFilesOffered(msg.files.download || msg.files.upload);
            cur.setFilesCapabilities(msg.files);
          }
          if (msg.displays !== undefined) {
            cur.setDisplays({ selected: msg.displays.selected, available: msg.displays.available });
          }
          if (msg.source !== undefined) {
            src.syncActiveTargetFromScope(msg.source, { updateTitle: true });
            if (msg.source.kind === 'window') {
              if (msg.source.state === 'closed') src.setSourceSwitch({ kind: 'closed' });
              else if (msg.source.state === 'protected') src.setSourceSwitch({ kind: 'protected' });
            }
          }
          break;
        case 'firstFrame': {
          if (
            msg.source?.kind === 'window' &&
            cur.activeTargetRef.current.scope === 'window' &&
            cur.activeTargetRef.current.windowId !== null &&
            msg.source.windowId !== undefined &&
            msg.source.windowId !== cur.activeTargetRef.current.windowId
          ) {
            break;
          }
          if (msg.deskW > 0 && msg.deskH > 0) cur.setDeskSize({ w: msg.deskW, h: msg.deskH });
          cur.setHasFirstRealFrame(true);
          cur.setOpeningTimedOut(false);
          cur.setPageDisconnected(false);
          sessionRef.current.endPlannedRestart();
          if (cur.saveDataTimeoutRef.current !== null) {
            clearTimeout(cur.saveDataTimeoutRef.current);
            cur.saveDataTimeoutRef.current = null;
          }
          cur.setSaveDataReopening(false);
          src.finishOpeningSourceSwitch();
          if (!cur.recordedSessionRef.current) {
            cur.recordedSessionRef.current = true;
            cur.recordSessionStarted();
          }
          if (!cur.gestureGuideSeenRef.current && !cur.autoGuideShownRef.current) {
            cur.autoGuideShownRef.current = true;
            cur.setActiveSheet('gestureGuide');
          }
          break;
        }
        case 'sourceState':
          if (msg.state === 'closed') {
            cur.releaseAllInputsRef.current(false);
            cur.inputRefusedState.clear();
            src.setSourceSwitch({ kind: 'closed' });
          } else if (msg.state === 'protected') {
            cur.releaseAllInputsRef.current(false);
            cur.inputRefusedState.clear();
            src.setSourceSwitch({ kind: 'protected' });
          } else if (msg.state === 'live') {
            src.finishSourceSwitch();
          }
          break;
        case 'inputRefused':
          if (msg.reason === 'closed') {
            cur.releaseAllInputsRef.current(false);
            src.setSourceSwitch({ kind: 'closed' });
          } else if (msg.reason === 'protected') {
            cur.releaseAllInputsRef.current(false);
            src.setSourceSwitch({ kind: 'protected' });
          } else {
            cur.inputRefusedState.show(formatInputRefusedNotice(msg.reason, msg.coveredBy, msg.detail));
          }
          break;
        case 'inputReady':
          cur.inputRefusedState.clear();
          break;
        case 'zoom':
          cur.setZoomScale(msg.scale);
          break;
        case 'dragState':
          cur.setDragHeld(msg.dragging);
          break;
        case 'keyboardState':
          if (msg.open && shouldOpenWebViewSoftKeyboard(Platform.OS)) {
            cur.setKeyboardSurface('system');
          }
          break;
        case 'clipboard':
        case 'clipboardResult':
          cur.clipboardHandleHostEventRef.current(msg);
          break;
        case 'clipRefused':
          cur.setHostDetails((prev) => (prev === null ? prev : { ...prev, clipboardEnabled: false }));
          break;
      }
    },
    [clearLegacyFallbackTimer],
  );

  return {
    viewerUri,
    androidWebViewProps,
    shouldStartLoad,
    sendCommand,
    notifyKeyboardHidden,
    handleWebViewLoadEnd,
    handleWebViewMessage,
    handleWebViewProcessCrash,
    handleWebViewError,
    handleWebViewHttpError,
    meanDelay: meanDelayMs(delaySamples),
    resetDelay,
  };
}

export type ViewerWebViewBridge = ReturnType<typeof useViewerWebViewBridge>;
