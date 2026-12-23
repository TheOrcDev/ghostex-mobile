/**
 * Headless React Native hook for the phone-to-computer Remote screen microphone.
 * No visual chrome is rendered here — Voice deck and (`MicHoldBar`)
 * dress the returned state, level meter values, and action callbacks.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Platform } from 'react-native';
import type { WebView, WebViewProps } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';

import { GhostexNative } from '../../../modules/ghostex-native/src';
import {
  checkRemoteScreenMicPermission,
  openRemoteScreenPermissionSettings,
  requestRemoteScreenMicPermission,
} from '../android/permissions';
import { MicController } from './MicController';
import { createWebViewMicTransport, remoteScreenMicWebViewProps } from './webViewTransport';
import type {
  RemoteScreenMicErrorCode,
  RemoteScreenMicHostContext,
  RemoteScreenMicInterruptionReason,
  RemoteScreenMicLevel,
  RemoteScreenMicMode,
  RemoteScreenMicPermissions,
  RemoteScreenMicSnapshot,
  RemoteScreenMicTransport,
} from './types';

export type UseRemoteScreenMicOptions = {
  /** Viewer `<WebView>` ref. */
  webViewRef?: RefObject<Pick<WebView<object>, 'injectJavaScript'> | null>;
  /** Optional custom transport. */
  transport?: RemoteScreenMicTransport;
  /** Optional permission adapter override. */
  permissions?: RemoteScreenMicPermissions;
  /** Live connection, access-level, and host mic driver context. */
  hostContext: RemoteScreenMicHostContext;
  /** Initial mode (`'ptt'` by default, matching Push-to-Talk first for voice assistants). */
  initialMode?: RemoteScreenMicMode;
  /** Fired right before the phone microphone starts so Freefall dictation or Agents calls can yield. */
  onBeforeStart?: () => void;
  /** Fired whenever an OS call, headset change, backgrounding, or host revocation stops the mic. */
  onInterruption?: (reason: RemoteScreenMicInterruptionReason) => void;
  /** Fired on capture or transport error. */
  onError?: (message: string, code: RemoteScreenMicErrorCode | null) => void;
};

export type UseRemoteScreenMicResult = RemoteScreenMicSnapshot & {
  pttDown: () => Promise<boolean>;
  pttUp: () => void;
  startLive: () => Promise<boolean>;
  stop: (reason?: RemoteScreenMicInterruptionReason) => void;
  toggleLive: () => Promise<boolean>;
  toggleKeepOn: () => Promise<boolean>;
  toggleKeepOnMute: () => Promise<boolean>;
  setMode: (mode: RemoteScreenMicMode) => void;
  /** Call with `true` while the Voice > Microphone panel is on screen (warms the computer and the capture). */
  setPanelOpen: (open: boolean) => void;
  /** Resolves when the computer has switched its input for the open panel (at most ~600 ms). */
  whenRouted: () => Promise<void>;
  /** Call with `true` while Freefall dictation or a Ghostex call records on this phone. */
  setOtherVoiceSource: (active: boolean) => void;
  /** Call when the person leaves the microphone panel: Keep on that a link drop ended stays off. */
  cancelKeepOnResume: () => void;
  clearInterruption: () => void;
  openPermissionSettings: () => Promise<boolean>;
  /** Pass to `<WebView onMessage>` (returns `true` if the event was a `voxl-mic` payload). */
  handleWebViewMessage: (eventOrRaw: WebViewMessageEvent | string) => boolean;
  /** Stop microphone immediately when the viewer's SessionGuard reports leaving foreground. */
  handleAppStateChange: (nextState: string) => void;
  /** Call from `<WebView onLoadEnd>` to pull initial `hello.mic` state from the viewer page. */
  onWebViewLoadEnd: () => void;
  /** Spread onto `<WebView>` so iOS grants same-host `getUserMedia` smoothly. */
  webViewProps: Partial<WebViewProps>;
  /** Underlying controller instance for advanced orchestration or QA probes. */
  controller: MicController;
};

const DEFAULT_PERMISSIONS: RemoteScreenMicPermissions = {
  check: checkRemoteScreenMicPermission,
  request: requestRemoteScreenMicPermission,
  openSettings: openRemoteScreenPermissionSettings,
};

export function useRemoteScreenMic(options: UseRemoteScreenMicOptions): UseRemoteScreenMicResult {
  const {
    webViewRef,
    transport,
    permissions,
    hostContext,
    initialMode = 'ptt',
    onBeforeStart,
    onInterruption,
    onError,
  } = options;

  const onBeforeStartRef = useRef(onBeforeStart);
  onBeforeStartRef.current = onBeforeStart;
  const onInterruptionRef = useRef(onInterruption);
  onInterruptionRef.current = onInterruption;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const fallbackRef = useRef<Pick<WebView<object>, 'injectJavaScript'> | null>(null);
  const resolvedTransport = useMemo(
    () => transport ?? createWebViewMicTransport(webViewRef ?? fallbackRef),
    [transport, webViewRef],
  );
  const resolvedPermissions = permissions ?? DEFAULT_PERMISSIONS;

  const controllerRef = useRef<MicController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new MicController({
      transport: resolvedTransport,
      permissions: resolvedPermissions,
      initialMode,
      hostContext,
      onBeforeStart: () => onBeforeStartRef.current?.(),
      onInterruption: (reason) => onInterruptionRef.current?.(reason),
      onError: (message, code) => onErrorRef.current?.(message, code),
    });
  }
  const controller = controllerRef.current;

  const [snapshot, setSnapshot] = useState<RemoteScreenMicSnapshot>(() => controller.getState());

  // Subscribe to controller snapshots and dispose cleanly on unmount.
  useEffect(() => {
    setSnapshot(controller.getState());
    const unsubscribe = controller.subscribe(setSnapshot);
    void controller.refreshPermissionSilent();
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  // Keep host/session context synchronized without rebuilding the controller.
  useEffect(() => {
    controller.updateHostContext(hostContext);
  }, [
    controller,
    hostContext.connected,
    hostContext.viewOnly,
    hostContext.micEnabled,
    hostContext.micSupported,
    hostContext.micMuted,
    hostContext.computerLocked,
    hostContext.hostMicActive,
    hostContext.micDriver?.ready,
    hostContext.micDriver?.deviceName,
    hostContext.micDriver?.installHint,
    hostContext.micDriver?.setupUrl,
    hostContext.micDriver?.backend,
  ]);

  // Yield the microphone if native Ghostex Voice / CallKit / audio focus reports a call or takeover.
  useEffect(() => {
    let subscription: { remove: () => void } | null = null;
    try {
      if (typeof GhostexNative?.addListener === 'function') {
        subscription = GhostexNative.addListener('onVoiceEvent', (event) => {
          if (event && event.kind === 'status' && typeof event.status === 'string') {
            controller.handleNativeVoiceStatus(event.status);
          }
        });
      }
    } catch {
      // Ignore in test environments without the native module.
    }
    return () => {
      subscription?.remove();
    };
  }, [controller]);

  const pttDown = useCallback(() => controller.pttDown(), [controller]);
  const pttUp = useCallback(() => controller.pttUp(), [controller]);
  const startLive = useCallback(() => controller.startLive(), [controller]);
  const stop = useCallback(
    (reason?: RemoteScreenMicInterruptionReason) => controller.stop(reason),
    [controller],
  );
  const toggleLive = useCallback(() => controller.toggleLive(), [controller]);
  const toggleKeepOn = useCallback(() => controller.toggleKeepOn(), [controller]);
  const toggleKeepOnMute = useCallback(() => controller.toggleKeepOnMute(), [controller]);
  const setMode = useCallback((nextMode: RemoteScreenMicMode) => controller.setMode(nextMode), [controller]);
  const setPanelOpen = useCallback((open: boolean) => controller.setPanelOpen(open), [controller]);
  const whenRouted = useCallback(() => controller.whenRouted(), [controller]);
  const setOtherVoiceSource = useCallback(
    (active: boolean) => controller.setOtherVoiceSource(active),
    [controller],
  );
  const cancelKeepOnResume = useCallback(() => controller.cancelKeepOnResume(), [controller]);
  const clearInterruption = useCallback(() => controller.clearInterruption(), [controller]);
  const openPermissionSettings = useCallback(() => controller.openPermissionSettings(), [controller]);
  const handleAppStateChange = useCallback(
    (nextState: string) => controller.handleAppStateChange(nextState),
    [controller],
  );
  const onWebViewLoadEnd = useCallback(() => controller.syncFromPage(), [controller]);

  const handleWebViewMessage = useCallback(
    (eventOrRaw: WebViewMessageEvent | string): boolean => {
      const raw = typeof eventOrRaw === 'string' ? eventOrRaw : eventOrRaw.nativeEvent.data;
      return controller.handleWebViewMessage(raw);
    },
    [controller],
  );

  const webViewProps = useMemo(() => remoteScreenMicWebViewProps(Platform.OS), []);

  // Memoized on discrete state only so 20 Hz level-meter ticks never cause parent re-renders
  // or recreate AppState / WebView.onMessage listeners while talking.
  return useMemo(
    () => ({
      ...snapshot,
      pttDown,
      pttUp,
      startLive,
      stop,
      toggleLive,
      toggleKeepOn,
      toggleKeepOnMute,
      setMode,
      setPanelOpen,
      whenRouted,
      setOtherVoiceSource,
      cancelKeepOnResume,
      clearInterruption,
      openPermissionSettings,
      handleAppStateChange,
      handleWebViewMessage,
      onWebViewLoadEnd,
      webViewProps,
      controller,
    }),
    [
      snapshot,
      pttDown,
      pttUp,
      startLive,
      stop,
      toggleLive,
      toggleKeepOn,
      toggleKeepOnMute,
      setMode,
      setPanelOpen,
      whenRouted,
      setOtherVoiceSource,
      cancelKeepOnResume,
      clearInterruption,
      openPermissionSettings,
      handleAppStateChange,
      handleWebViewMessage,
      onWebViewLoadEnd,
      webViewProps,
      controller,
    ],
  );
}

/**
 * Isolated high-frequency (~20 Hz) audio level subscription for waveform meters (`MicWaveform`)
 * so talking only re-renders the tiny waveform component, never the parent viewer screen.
 */
export function useMicLevel(
  controller?: MicController | null,
  fallbackLevel = 0,
): RemoteScreenMicLevel {
  const [meter, setMeter] = useState<RemoteScreenMicLevel>(() =>
    controller
      ? controller.getLevel()
      : { level: fallbackLevel, peakLevel: fallbackLevel, computerLevel: null },
  );

  useEffect(() => {
    if (!controller) {
      setMeter({ level: fallbackLevel, peakLevel: fallbackLevel, computerLevel: null });
      return;
    }
    setMeter(controller.getLevel());
    return controller.subscribeLevel(setMeter);
  }, [controller, fallbackLevel]);

  return controller ? meter : { level: fallbackLevel, peakLevel: fallbackLevel, computerLevel: null };
}
