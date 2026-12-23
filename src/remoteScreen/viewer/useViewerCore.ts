/**
 * Shared viewer state, refs, preferences, and transient notices owned by `RemoteScreenScreen` and
 * passed as a single typed object into the viewer lifecycle, bridge, source-switch, and control
 * hooks so sub-modules do not duplicate 60-field option bags.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';

import { chatMachineLink } from '../../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { DOUBLE_BACK_EXIT_WINDOW_MS } from '../android';
import type { RemoteScreenDisplays, RemoteScreenMicDriver } from '../api';
import {
  LOCK_WATCH_START,
  initialDisplayFor,
  opensDisplaysById,
  supportsRemoteScreenFnKey,
  type LockWatch,
} from '../awayModel';
import type { RemoteComputerClipboard } from '../ClipboardSheet';
import type { RemoteFilesCapabilities } from '../filesApi';
import type { RemoteHostOs, RemoteScreenHostDetails, VoxlHostCommand } from '../hostBridge';
import type { KeyChordController } from '../keyboard';
import type { ComputerVoiceShortcut } from '../mic/micShortcutsModel';
import { hydrateRemoteScreenPreferences, useRemoteScreenPrefs } from '../preferences';
import type { ControlAskStatus } from '../sessionState';
import { useRemoteScreenConnectionHealth } from '../useRemoteScreenHealthAndEntry';
import { useTimedNotice } from '../useTimedNotice';
import type { ViewerStreamTarget } from '../viewerSessionLogic';
import {
  INPUT_REFUSED_NOTICE_MS,
  NO_DISPLAYS,
  RELEASE_NOTICE_MS,
  type ActiveSheet,
  type BridgeMode,
  type ControlRequestState,
  type ViewerState,
} from './types';

export type UseViewerCoreParams = {
  machineId: string;
  machine: MachineConnectionTarget | null;
  name: string;
  initialWindowId?: number;
  initialDisplayId?: number;
  lockWindowScope?: boolean;
  goBack: () => void;
};

/** The computer's link is up and says it opens a display by its id; unknown yet reads as no. */
function linkOpensDisplaysById(machine: MachineConnectionTarget | null): boolean {
  return machine !== null && opensDisplaysById(chatMachineLink(machine).capabilities());
}

export function useViewerCore({
  machineId,
  machine,
  name,
  initialWindowId,
  initialDisplayId,
  lockWindowScope,
  goBack,
}: UseViewerCoreParams) {
  const webViewRef = useRef<WebView<object>>(null);

  const prefsHydrated = useRemoteScreenPrefs((s) => s.hydrated);
  const mode = useRemoteScreenPrefs((s) => s.mode);
  const setMode = useRemoteScreenPrefs((s) => s.setMode);
  const sessionCount = useRemoteScreenPrefs((s) => s.sessionCount);
  const recordSessionStarted = useRemoteScreenPrefs((s) => s.recordSessionStarted);
  const gestureGuideSeen = useRemoteScreenPrefs((s) => s.gestureGuideSeen);
  const markGestureGuideSeen = useRemoteScreenPrefs((s) => s.markGestureGuideSeen);
  const saveData = useRemoteScreenPrefs((s) => s.saveData);
  const setSaveData = useRemoteScreenPrefs((s) => s.setSaveData);
  const pointerSpeed = useRemoteScreenPrefs((s) => s.pointerSpeed);
  const setPointerSpeed = useRemoteScreenPrefs((s) => s.setPointerSpeed);
  const followPointerWhenZoomed = useRemoteScreenPrefs((s) => s.followPointerWhenZoomed);
  const setFollowPointerWhenZoomed = useRemoteScreenPrefs((s) => s.setFollowPointerWhenZoomed);
  const lockOnEndByMachine = useRemoteScreenPrefs((s) => s.lockOnEndByMachine);
  const setLockOnEnd = useRemoteScreenPrefs((s) => s.setLockOnEnd);
  const soundOn = useRemoteScreenPrefs((s) => s.soundOn);
  const setSoundOn = useRemoteScreenPrefs((s) => s.setSoundOn);

  useEffect(() => {
    void hydrateRemoteScreenPreferences();
  }, []);

  const [state, setState] = useState<ViewerState>({ kind: 'starting' });
  const [attempt, setAttempt] = useState(0);
  const [locked, setLocked] = useState(false);
  const [displays, setDisplays] = useState<RemoteScreenDisplays>(NO_DISPLAYS);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [freefallOpenedOnce, setFreefallOpenedOnce] = useState(false);
  const [filesSubLayerOpen, setFilesSubLayerOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problemHidden, setProblemHidden] = useState(false);
  const [hasFirstRealFrame, setHasFirstRealFrame] = useState(false);
  const [openingTimedOut, setOpeningTimedOut] = useState(false);
  const [webViewReloadKey, setWebViewReloadKey] = useState(0);
  const [hostSupportsSlowPointer, setHostSupportsSlowPointer] = useState(false);
  const [controlRequestState, setControlRequestState] = useState<ControlRequestState>('idle');
  const [controlAskStatus, setControlAskStatus] = useState<ControlAskStatus>('idle');

  // The display this person last looked at on this computer opens again (awayModel.ts
  // `initialDisplayFor`), on a computer that opens displays by id (`opensDisplaysById`); a route's
  // own display or window wins.
  const [activeTarget, setActiveTarget] = useState<ViewerStreamTarget>(() => {
    const prefs = useRemoteScreenPrefs.getState();
    return {
      scope: initialWindowId !== undefined ? 'window' : 'display',
      windowId: initialWindowId ?? null,
      displayId: initialDisplayFor({
        routeDisplayId: initialDisplayId,
        routeWindowId: initialWindowId,
        remembered:
          prefs.hydrated && linkOpensDisplaysById(machine) ? prefs.lastDisplayByMachine[machineId] : undefined,
      }),
      lockWindowScope: lockWindowScope ?? initialWindowId !== undefined,
    };
  });
  const activeTargetRef = useRef<ViewerStreamTarget>(activeTarget);
  activeTargetRef.current = activeTarget;
  const lastDisplayByMachine = useRemoteScreenPrefs((s) => s.lastDisplayByMachine);
  const setLastDisplay = useRemoteScreenPrefs((s) => s.setLastDisplay);
  const rememberedAppliedRef = useRef(useRemoteScreenPrefs.getState().hydrated);
  // Prefs that load after this screen mounted: put the remembered display in before the first
  // start reads `activeTargetRef` (this effect runs before the session hook's start effect).
  useEffect(() => {
    if (!prefsHydrated || rememberedAppliedRef.current) return;
    rememberedAppliedRef.current = true;
    const displayId = initialDisplayFor({
      routeDisplayId: initialDisplayId,
      routeWindowId: initialWindowId,
      remembered: linkOpensDisplaysById(machine) ? lastDisplayByMachine[machineId] : undefined,
    });
    if (displayId === null || activeTargetRef.current.displayId !== null) return;
    const next = { ...activeTargetRef.current, displayId };
    activeTargetRef.current = next;
    setActiveTarget(next);
  }, [prefsHydrated, lastDisplayByMachine, machine, machineId, initialDisplayId, initialWindowId]);
  // The display the computer actually shows (its helper falls back to the main one when the
  // remembered display is gone) is the one to open next time.
  useEffect(() => {
    if (activeTarget.scope !== 'display' || typeof displays.selected !== 'number') return;
    setLastDisplay(machineId, displays.selected);
  }, [activeTarget.scope, displays.selected, machineId, setLastDisplay]);

  const [bridgeMode, setBridgeMode] = useState<BridgeMode>('pending');
  const [deskSize, setDeskSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hostOs, setHostOs] = useState<RemoteHostOs>('');
  const [hostReadOnly, setHostReadOnly] = useState(false);
  const [localViewOnly, setLocalViewOnly] = useState(false);
  const [soundOffered, setSoundOffered] = useState(true);
  const [filesOffered, setFilesOffered] = useState(false);
  const [filesCapabilities, setFilesCapabilities] = useState<Partial<RemoteFilesCapabilities> | null>(null);
  const [remoteClipboard, setRemoteClipboard] = useState<RemoteComputerClipboard>({ kind: 'empty' });
  const [zoomScale, setZoomScale] = useState(1);
  const [liveFps, setLiveFps] = useState<number | null>(null);
  const [dragHeld, setDragHeld] = useState(false);
  const [keyboardSurface, setKeyboardSurface] = useState<'closed' | 'system' | 'keys'>('closed');
  const [pageDisconnected, setPageDisconnected] = useState(false);
  const [delaySilent, setDelaySilent] = useState(false);
  const [hostDetails, setHostDetails] = useState<RemoteScreenHostDetails | null>(null);
  const [hostLockOnEnd, setHostLockOnEnd] = useState(false);
  const [saveDataReopening, setSaveDataReopening] = useState(false);
  const [plannedRestart, setPlannedRestart] = useState(false);
  const [bridgeReadySeq, setBridgeReadySeq] = useState(0);
  const [hostMicDriver, setHostMicDriver] = useState<RemoteScreenMicDriver | null>(null);
  const [hostVoiceShortcuts, setHostVoiceShortcuts] = useState<ComputerVoiceShortcut[] | null>(null);
  const [hostMicMuted, setHostMicMuted] = useState(false);
  const [hostMicActive, setHostMicActive] = useState(false);
  /** From the status: held input let go after this much silence (null: an older computer). */
  const [hostInputReleaseAfterMs, setHostInputReleaseAfterMs] = useState<number | null>(null);
  /** From the status: the computer's macOS version, for what the opening timeout names. */
  const [hostMacosVersion, setHostMacosVersion] = useState<string | null>(null);
  /** From the status: Keep the screen from locking is on there (null: an older computer). */
  const [hostKeepsScreenUnlocked, setHostKeepsScreenUnlocked] = useState<boolean | null>(null);
  /** How the computer got locked, for the locked card's advice (awayModel.ts `nextLockWatch`). */
  const [lockWatch, setLockWatch] = useState<LockWatch>(LOCK_WATCH_START);
  const [qualityError, setQualityError] = useState<string | null>(null);

  const releaseNoticeState = useTimedNotice(RELEASE_NOTICE_MS);
  const toastState = useTimedNotice(2_400);
  const backAgainHintState = useTimedNotice(DOUBLE_BACK_EXIT_WINDOW_MS);
  const inputRefusedState = useTimedNotice(INPUT_REFUSED_NOTICE_MS);

  const leaseIdRef = useRef<string | null>(null);
  const plannedRestartRef = useRef(false);
  const recordedSessionRef = useRef(false);
  const autoGuideShownRef = useRef(false);
  const gestureGuideSeenRef = useRef(gestureGuideSeen);
  gestureGuideSeenRef.current = gestureGuideSeen;
  const webViewRecoveryCountRef = useRef(0);
  const saveDataTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragHeldRef = useRef(false);
  dragHeldRef.current = dragHeld;
  const isViewOnlyRef = useRef(false);
  const hostReadOnlyRef = useRef(false);
  hostReadOnlyRef.current = hostReadOnly;

  // Late-bound cross-hook bridges populated during render in `RemoteScreenScreen`.
  const releaseAllInputsRef = useRef<(reasonNotice?: boolean) => void>(() => undefined);
  const dismissKeyboardRef = useRef<() => void>(() => undefined);
  const resetDelayRef = useRef<() => void>(() => undefined);
  const sendCommandRef = useRef<(cmd: VoxlHostCommand) => void>(() => undefined);
  const micHandleWebViewMessageRef = useRef<(event: WebViewMessageEvent) => boolean>(() => false);
  const keyControllerRef = useRef<KeyChordController | null>(null);
  const clipboardHandleHostEventRef = useRef<
    (msg: { t: 'clipboard' | 'clipboardResult'; [k: string]: unknown }) => void
  >(() => undefined);
  const syncActiveTargetRef = useRef<
    (
      scope:
        | { kind: 'window'; windowId?: number | null; title?: string | null; appName?: string | null }
        | { kind: 'display'; displayId?: number | null }
        | { kind: 'unknown' }
        | null
        | undefined,
      options?: { windowScopeLocked?: boolean; updateTitle?: boolean },
    ) => void
  >(() => undefined);

  const {
    health: connectionHealth,
    onWebViewMessage: onHealthMessage,
    resetHealth,
  } = useRemoteScreenConnectionHealth({ isCellularActive: saveData });
  const onHealthMessageRef = useRef(onHealthMessage);
  onHealthMessageRef.current = onHealthMessage;

  const dismissActiveSheet = useCallback(() => {
    if (activeSheet === 'gestureGuide') markGestureGuideSeen();
    setActiveSheet('none');
  }, [activeSheet, markGestureGuideSeen]);

  const hostSupportsFnKey =
    machine !== null && supportsRemoteScreenFnKey(chatMachineLink(machine).capabilities());

  return {
    machineId,
    machine,
    name,
    goBack,
    webViewRef,
    hostSupportsFnKey,
    prefsHydrated,
    mode,
    setMode,
    sessionCount,
    recordSessionStarted,
    gestureGuideSeen,
    markGestureGuideSeen,
    saveData,
    setSaveData,
    pointerSpeed,
    setPointerSpeed,
    followPointerWhenZoomed,
    setFollowPointerWhenZoomed,
    lockOnEnd: lockOnEndByMachine[machineId] === true,
    setLockOnEnd,
    soundOn,
    setSoundOn,
    state,
    setState,
    attempt,
    setAttempt,
    locked,
    setLocked,
    displays,
    setDisplays,
    activeSheet,
    setActiveSheet,
    dismissActiveSheet,
    voiceOpen,
    setVoiceOpen,
    freefallOpenedOnce,
    setFreefallOpenedOnce,
    filesSubLayerOpen,
    setFilesSubLayerOpen,
    copied,
    setCopied,
    problemHidden,
    setProblemHidden,
    hasFirstRealFrame,
    setHasFirstRealFrame,
    openingTimedOut,
    setOpeningTimedOut,
    webViewReloadKey,
    setWebViewReloadKey,
    hostSupportsSlowPointer,
    setHostSupportsSlowPointer,
    controlRequestState,
    setControlRequestState,
    controlAskStatus,
    setControlAskStatus,
    activeTarget,
    setActiveTarget,
    activeTargetRef,
    currentScope: activeTarget.scope,
    activeWindowId: activeTarget.windowId,
    bridgeMode,
    setBridgeMode,
    deskSize,
    setDeskSize,
    hostOs,
    setHostOs,
    hostReadOnly,
    setHostReadOnly,
    localViewOnly,
    setLocalViewOnly,
    soundOffered,
    setSoundOffered,
    filesOffered,
    setFilesOffered,
    filesCapabilities,
    setFilesCapabilities,
    remoteClipboard,
    setRemoteClipboard,
    zoomScale,
    setZoomScale,
    liveFps,
    setLiveFps,
    dragHeld,
    setDragHeld,
    keyboardSurface,
    setKeyboardSurface,
    keyboardOpen: keyboardSurface !== 'closed',
    pageDisconnected,
    setPageDisconnected,
    delaySilent,
    setDelaySilent,
    hostDetails,
    setHostDetails,
    hostLockOnEnd,
    setHostLockOnEnd,
    saveDataReopening,
    setSaveDataReopening,
    plannedRestart,
    setPlannedRestart,
    bridgeReadySeq,
    setBridgeReadySeq,
    hostMicDriver,
    setHostMicDriver,
    hostVoiceShortcuts,
    setHostVoiceShortcuts,
    hostMicMuted,
    setHostMicMuted,
    hostMicActive,
    setHostMicActive,
    hostInputReleaseAfterMs,
    setHostInputReleaseAfterMs,
    hostMacosVersion,
    setHostMacosVersion,
    hostKeepsScreenUnlocked,
    setHostKeepsScreenUnlocked,
    lockWatch,
    setLockWatch,
    qualityError,
    setQualityError,
    releaseNoticeState,
    toastState,
    backAgainHintState,
    inputRefusedState,
    leaseIdRef,
    plannedRestartRef,
    recordedSessionRef,
    autoGuideShownRef,
    gestureGuideSeenRef,
    webViewRecoveryCountRef,
    saveDataTimeoutRef,
    dragHeldRef,
    isViewOnlyRef,
    hostReadOnlyRef,
    releaseAllInputsRef,
    dismissKeyboardRef,
    resetDelayRef,
    sendCommandRef,
    micHandleWebViewMessageRef,
    keyControllerRef,
    clipboardHandleHostEventRef,
    syncActiveTargetRef,
    connectionHealth,
    onHealthMessageRef,
    resetHealth,
  };
}

export type ViewerCore = ReturnType<typeof useViewerCore>;
