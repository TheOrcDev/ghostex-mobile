/**
 * Remote screen: the computer's screen, full screen on the phone, driven by touch. The viewer is the
 * computer's screen helper's own page (voxl), reached through the computer's gxserver on the same
 * loopback forward the chat uses; WebCodecs decodes it, which needs the page's `http://127.0.0.1`
 * origin (a secure context). CDXC:RemoteScreen 2026-11-26 in remoteScreen/api.ts.
 * CDXC:RemoteScreen 2026-12-06 DECISION: the user asked for the phone to catch up with the computer's
 * remote screen (Q672, over the air): "Waiting for approval" while the computer's ask-once prompt is up,
 * a notice over the screen while the computer is locked, and switching between its displays. All of it
 * is drawn here in React Native over the viewer page, so it ships without a new app build.
 * CDXC:RemoteScreen 2026-12-23 DECISION: every device allowed to open the screen controls it; there
 * is no View only (user, Q2384: "I own all the devices in my mesh. so this is a weird limitation?").
 * CDXC:RemoteScreen 2026-12-21 WHY: opening from a notification starts in single-window scope until
 * the person widens it, so a tap on one window's notice does not show the rest of the screen.
 * CDXC:RemoteScreen 2026-12-21 WHY: trackpad glides pass straight to the viewer page via a
 * `pointerEvents="none"` deck to avoid per-frame RN bridge hops, and closing without a lock
 * request exits immediately while telling the computer in the background so a dropped link never
 * blocks the Close button.
 */

import * as Clipboard from 'expo-clipboard';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { usePlaceBroadcastPill } from '../components/common/broadcastPillPlace';
import { useKeyboardFrame, useKeyboardTop } from '../components/common/keyboard/keyboardFrame';
import { useReduceMotion } from '../components/common/reduceMotion';
import { RemoteScreenCopy } from '../copy';
import { useInventoryStore } from '../inventory/store';
import { machineName, useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { useRemoteScreenAndroidBack } from '../remoteScreen/android';
import { readRemoteScreenStatus, SCREEN_RECORDING_PROBLEM_CODE, type RemoteScreenProblem } from '../remoteScreen/api';
import { asksAgainFromEntry, waitedForAnswer } from '../remoteScreen/awayModel';
import { viewerPillPlace, type ViewerSidePanel } from '../remoteScreen/broadcastPill';
import { createVoxlClipboardBridge } from '../remoteScreen/ClipboardSheet';
import { useHasActiveRemoteTransfers } from '../remoteScreen/filesApi';
import {
  HeldKeysRibbon,
  computeKeyboardDockHeight,
  computeKeyboardHeight,
  computeLandscapeKeyboardPictureFrame,
  createWebViewKeyTransport,
  normalizeRemoteOs,
  useKeyChordController,
} from '../remoteScreen/keyboard';
import { MicHoldBar, useMicShortcuts, useRemoteScreenMic } from '../remoteScreen/mic';
import { shouldShowOnboardingHints } from '../remoteScreen/preferences';
import type { ReconnectOverlayMode } from '../remoteScreen/security';
import { resolveSecurityOverlayMode } from '../remoteScreen/sessionState';
import { reportWithPhone } from '../remoteScreen/problemReport';
import { SnapshotCopy } from '../remoteScreen/snapshotCopy';
import {
  DEFAULT_DESKTOP_ASPECT,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  type PictureFrame,
} from '../remoteScreen/ui';
import { readRemoteScreenEntry, useRemoteScreenEntry } from '../remoteScreen/useRemoteScreenHealthAndEntry';
import type { ViewerBarTab } from '../remoteScreen/ViewerChrome';
import { OPENING_TIMEOUT_MS, STATUS_POLL_MS, stateCard, type ViewerRenderContext } from '../remoteScreen/viewer/types';
import { useSourceSwitch } from '../remoteScreen/viewer/useSourceSwitch';
import { useViewerControl } from '../remoteScreen/viewer/useViewerControl';
import { useViewerCore } from '../remoteScreen/viewer/useViewerCore';
import { useViewerSession } from '../remoteScreen/viewer/useViewerSession';
import { useViewerWebViewBridge } from '../remoteScreen/viewer/useViewerWebViewBridge';
import { renderViewerDeck, renderViewerToast } from '../remoteScreen/viewer/ViewerDeck';
import { renderViewerSheets } from '../remoteScreen/viewer/ViewerSheets';
import { renderViewerStage } from '../remoteScreen/viewer/ViewerStage';
import { viewerStyles as styles } from '../remoteScreen/viewer/viewerStyles';
import {
  resolveFrontWindowTarget,
  resolveHeaderStatusOverride,
  shouldSuppressReconnectOverlay,
} from '../remoteScreen/viewerSessionLogic';
import { FreefallOverlay, deriveFreefallOverlay, useVoiceDockController } from '../remoteScreen/voice';
import { WaitingApprovalView } from '../remoteScreen/WaitingApprovalView';
import { holdAutoReload } from '../updates/autoApplyGuard';

type Props = NativeStackScreenProps<RootStackParamList, 'RemoteScreen'>;

export default function RemoteScreenScreen({ navigation, route }: Props) {
  const { machineId, windowId: initialWindowId, displayId: initialDisplayId, lockWindowScope } = route.params;
  const machine = useMachinesStore((store) => store.machines.find((entry) => entry.id === machineId) ?? null);
  const computerSummary = useInventoryStore((store) => store.inventoriesByMachineId[machineId]?.summary ?? null);
  const appearance = useRemoteScreenAppearance();
  const reduceMotion = useReduceMotion();
  // The plain name everywhere on this screen, the top pill included ("Talk into Studio Mac").
  const name = machine === null ? '' : machineName(machine);
  const goBack = useCallback(() => navigation.goBack(), [navigation]);

  const core = useViewerCore({
    machineId,
    machine,
    name,
    initialWindowId,
    initialDisplayId,
    lockWindowScope,
    goBack,
  });

  const startingEntry = useRemoteScreenEntry(machine, {
    enabled: core.state.kind === 'starting',
    pollMs: STATUS_POLL_MS,
  });
  const isWaitingApproval = core.state.kind === 'starting' && startingEntry.model.deviceApproval.state === 'pending';
  // Whether this start waited for an answer at the computer (Allow once or Always allow).
  const [waitedForApproval, setWaitedForApproval] = useState(false);
  const startingApproval = startingEntry.model.deviceApproval.state;
  useEffect(() => {
    if (core.state.kind !== 'starting') return;
    if (waitedForAnswer(startingApproval)) setWaitedForApproval(true);
    else if (startingApproval === 'approved') setWaitedForApproval(false);
  }, [core.state.kind, startingApproval]);

  const session = useViewerSession(core);

  // When such a session ends, the computer is asked once whether it will ask again: only its own
  // answer puts "asks again next time" on the end card (awayModel.ts `asksAgainFromEntry`).
  const [asksAgainNextTime, setAsksAgainNextTime] = useState(false);
  const sessionEnded = session.stoppedReason !== null;
  const machineRef = useRef(machine);
  machineRef.current = machine;
  useEffect(() => {
    setAsksAgainNextTime(false);
    const target = machineRef.current;
    if (!sessionEnded || !waitedForApproval || target === null) return;
    let current = true;
    readRemoteScreenEntry(target).then(
      (entry) => {
        if (current) setAsksAgainNextTime(asksAgainFromEntry(entry));
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [sessionEnded, waitedForApproval]);

  // The computer's screen helper ended by itself: the end card shows its reason and report.
  const [stopProblem, setStopProblem] = useState<RemoteScreenProblem | null>(null);
  const helperExited = session.stoppedReason === 'helperExited';
  const { setCopied } = core;
  const startedAtMs = session.readySession?.startedAtMs ?? null;
  const startedAtMsRef = useRef(startedAtMs);
  if (startedAtMs !== null) startedAtMsRef.current = startedAtMs;
  useEffect(() => {
    setStopProblem(null);
    const target = machineRef.current;
    if (!helperExited || target === null) return;
    setCopied(false);
    let current = true;
    void readRemoteScreenStatus(target).then((status) => {
      if (!current || status?.stopProblem == null) return;
      // An older stop's reason is not this screen's.
      if ((status.stopProblemAtMs ?? 0) >= (startedAtMsRef.current ?? 0)) setStopProblem(status.stopProblem);
    });
    return () => {
      current = false;
    };
  }, [helperExited, setCopied]);

  const desktopAspect =
    core.deskSize.w > 0 && core.deskSize.h > 0 ? core.deskSize.w / core.deskSize.h : DEFAULT_DESKTOP_ASPECT;
  const layout = useRemoteScreenLayout(desktopAspect);
  const keyboardTop = useKeyboardTop();
  const keyboardFrame = useKeyboardFrame();

  const { cannotControl } = core;

  // Locked says why there is no picture (none may ever come), so it neither waits for the first
  // one nor counts as an opening that failed. Older pages never report a first picture at all.
  const isLockedReady = core.state.kind === 'ready' && core.locked;

  const isStaleLive =
    core.state.kind === 'ready' &&
    core.hasFirstRealFrame &&
    !core.locked &&
    core.connectionHealth.connected &&
    core.connectionHealth.stale &&
    core.connectionHealth.staleReason !== 'connecting' &&
    core.connectionHealth.staleReason !== 'hidden';

  const isWaitingScreenAccess =
    core.state.kind === 'ready' &&
    !core.hasFirstRealFrame &&
    core.state.problem?.code === SCREEN_RECORDING_PROBLEM_CODE;

  const openingPhase: 'live' | 'opening' | 'failed' =
    core.state.kind === 'failed' ||
    (core.openingTimedOut && !core.hasFirstRealFrame && !isWaitingScreenAccess && !isLockedReady)
      ? 'failed'
      : core.state.kind === 'starting' ||
          isWaitingScreenAccess ||
          (core.state.kind === 'ready' && !core.hasFirstRealFrame && core.bridgeMode !== 'legacy')
        ? 'opening'
        : 'live';

  const rememberedKeyboardHeightsRef = useRef<{ portrait: number; landscape: number }>({
    portrait: 0,
    landscape: 0,
  });
  const liveKeyboardHeight = computeKeyboardHeight(layout, keyboardTop, keyboardFrame);
  if (liveKeyboardHeight > 0) {
    if (layout.isLandscape) {
      rememberedKeyboardHeightsRef.current.landscape = liveKeyboardHeight;
    } else {
      rememberedKeyboardHeightsRef.current.portrait = liveKeyboardHeight;
    }
  }
  const rememberedKeyboardHeight = layout.isLandscape
    ? rememberedKeyboardHeightsRef.current.landscape
    : rememberedKeyboardHeightsRef.current.portrait;

  // Hold the remembered keyboard height briefly while transitioning `keys -> system` so the strip
  // does not dip to 0 pt during the ~30–80 ms before iOS reports the returning keyboard frame.
  const prevKeyboardSurfaceRef = useRef(core.keyboardSurface);
  const [holdingKeysDock, setHoldingKeysDock] = useState(false);
  const justSwitchedFromKeys =
    prevKeyboardSurfaceRef.current === 'keys' && core.keyboardSurface === 'system' && liveKeyboardHeight === 0;
  useEffect(() => {
    const prev = prevKeyboardSurfaceRef.current;
    prevKeyboardSurfaceRef.current = core.keyboardSurface;
    if (prev === 'keys' && core.keyboardSurface === 'system' && liveKeyboardHeight === 0) {
      setHoldingKeysDock(true);
      const timer = setTimeout(() => setHoldingKeysDock(false), 450);
      return () => clearTimeout(timer);
    }
    if (core.keyboardSurface !== 'system' || liveKeyboardHeight > 0) {
      setHoldingKeysDock(false);
    }
    return undefined;
  }, [core.keyboardSurface, liveKeyboardHeight]);
  const holdRememberedDock = (holdingKeysDock || justSwitchedFromKeys) && liveKeyboardHeight === 0;

  const keyboardDockHeight = useMemo(
    () =>
      core.keyboardOpen && !cannotControl && !isStaleLive
        ? computeKeyboardDockHeight(
            layout,
            core.keyboardSurface,
            keyboardTop,
            keyboardFrame,
            rememberedKeyboardHeight,
            undefined,
            holdRememberedDock,
          )
        : 0,
    [
      layout,
      core.keyboardOpen,
      cannotControl,
      isStaleLive,
      core.keyboardSurface,
      keyboardTop,
      keyboardFrame,
      rememberedKeyboardHeight,
      holdRememberedDock,
    ],
  );

  const landscapeKeyboardFrame = useMemo(
    () =>
      layout.isLandscape && core.keyboardOpen && !cannotControl && !isStaleLive
        ? computeLandscapeKeyboardPictureFrame(
            layout,
            core.keyboardSurface,
            keyboardTop,
            keyboardFrame,
            rememberedKeyboardHeight,
            undefined,
            holdRememberedDock,
          )
        : null,
    [
      layout,
      core.keyboardOpen,
      cannotControl,
      isStaleLive,
      core.keyboardSurface,
      keyboardTop,
      keyboardFrame,
      rememberedKeyboardHeight,
      holdRememberedDock,
    ],
  );

  useEffect(() => {
    if (openingPhase !== 'opening' || isWaitingApproval || isWaitingScreenAccess || isLockedReady) return;
    const timer = setTimeout(() => core.setOpeningTimedOut(true), OPENING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [openingPhase, isWaitingApproval, isWaitingScreenAccess, isLockedReady, core.attempt, core.webViewReloadKey]);

  const activePictureFrame: PictureFrame = useMemo(() => {
    if (landscapeKeyboardFrame !== null) return landscapeKeyboardFrame;
    if (layout.isLandscape) return layout.landscapePictureFrame;
    // The locked and reconnecting cards take the deck's place, so the picture leaves them that room.
    const cardInDeck = core.locked || core.pageDisconnected;
    if (openingPhase !== 'live' || cardInDeck || cannotControl || isStaleLive || core.voiceOpen || core.keyboardOpen) {
      return layout.trackpadPictureFrame;
    }
    return core.mode === 'touch' ? layout.touchPictureFrame : layout.trackpadPictureFrame;
  }, [
    landscapeKeyboardFrame,
    layout,
    core.mode,
    openingPhase,
    core.locked,
    core.pageDisconnected,
    cannotControl,
    isStaleLive,
    core.voiceOpen,
    core.keyboardOpen,
  ]);

  useLayoutEffect(() => {
    navigation.setOptions({ autoHideHomeIndicator: layout.isLandscape });
  }, [navigation, layout.isLandscape]);

  const keyTransport = useMemo(
    () => createWebViewKeyTransport((script) => core.webViewRef.current?.injectJavaScript(script)),
    [core.webViewRef],
  );
  const { controller: keyController, snapshot: keySnapshot } = useKeyChordController({
    transport: keyTransport,
    os: normalizeRemoteOs(core.hostOs),
    fnKeySupported: core.hostSupportsFnKey,
    connected: core.state.kind === 'ready' && !core.pageDisconnected,
    cannotControl,
    displayId: core.displays.selected,
    onAutoReleased: () => core.releaseNoticeState.show(RemoteScreenCopy.releasedHeldKeys),
  });
  core.keyControllerRef.current = keyController;

  const stopVoiceSourcesForMicRef = useRef<() => void>(() => undefined);
  const mic = useRemoteScreenMic({
    webViewRef: core.webViewRef,
    hostContext: {
      connected: core.state.kind === 'ready' && !core.pageDisconnected && session.stoppedReason === null,
      cannotControl,
      micEnabled: core.hostDetails?.micEnabled ?? null,
      micMuted: core.hostMicMuted,
      computerLocked: core.locked,
      hostMicActive: core.hostMicActive,
      micDriver: core.hostMicDriver,
    },
    onBeforeStart: () => stopVoiceSourcesForMicRef.current(),
  });
  const micRef = useRef(mic);
  micRef.current = mic;
  core.micHandleWebViewMessageRef.current = mic.handleWebViewMessage;
  // Close may stay up while the computer locks, and another screen can open over this one: the
  // microphone is off in both.
  useEffect(() => {
    if (session.leaving) micRef.current.stop();
  }, [session.leaving]);
  useEffect(() => navigation.addListener('blur', () => micRef.current.stop()), [navigation]);
  const micShortcuts = useMicShortcuts(machineId, core.hostVoiceShortcuts);

  const micHandle = useMemo(
    () => ({
      active: mic.isTalking,
      stop: () => {
        if (micRef.current.keptOn) void micRef.current.toggleKeepOn();
        else micRef.current.pttUp();
      },
    }),
    [mic.isTalking],
  );

  const voiceDock = useVoiceDockController({
    machine,
    machineName: name,
    open: core.state.kind === 'ready' && (core.voiceOpen || core.freefallOpenedOnce),
    mic: micHandle,
    computerSummary,
  });
  const voiceDockRef = useRef(voiceDock);
  voiceDockRef.current = voiceDock;
  stopVoiceSourcesForMicRef.current = () => voiceDock.stopOtherMicSources('mic');

  const clipboardController = useMemo(
    () =>
      createVoxlClipboardBridge({
        postCommand: (command) => {
          // As in `handleSendKeys`: a held modifier would be added to the paste keys and then look held.
          if (command.t === 'keys') core.keyControllerRef.current?.releaseAll('user');
          core.sendCommandRef.current(command);
        },
        onRemoteChange: (next) => core.setRemoteClipboard(next),
      }),
    [core.sendCommandRef, core.keyControllerRef],
  );
  core.clipboardHandleHostEventRef.current = (msg) => clipboardController.handleHostEvent(msg);
  useEffect(() => () => clipboardController.dispose(), [clipboardController]);

  const sourceSwitch = useSourceSwitch(core, session);
  core.syncActiveTargetRef.current = sourceSwitch.syncActiveTargetFromScope;

  const bridge = useViewerWebViewBridge(core, session, sourceSwitch, {
    activePictureFrame,
    landscapeKeyboardFrame,
    reduceMotion,
    isLandscape: layout.isLandscape,
    cannotControl,
    isStaleLive,
  });
  core.sendCommandRef.current = bridge.sendCommand;
  core.resetDelayRef.current = bridge.resetDelay;

  const control = useViewerControl(core, session, sourceSwitch, bridge, {
    cannotControl,
    isStaleLive,
    isLandscape: layout.isLandscape,
  });
  core.releaseAllInputsRef.current = control.releaseAllInputs;
  core.dismissKeyboardRef.current = control.dismissWebViewKeyboard;

  const autoReloadBlockState =
    core.state.kind === 'ready' && !cannotControl
      ? 'remote-screen-control'
      : mic.isTalking || mic.isArmed || mic.keptOn
        ? 'remote-screen-mic'
        : (voiceDock.dictation?.phase ?? 'idle') !== 'idle'
          ? 'remote-screen-dictation'
          : 'remote-screen-open';
  useEffect(
    () => holdAutoReload(`remote-screen:${machineId}`, autoReloadBlockState),
    [machineId, autoReloadBlockState],
  );

  const clearBackAgainHint = core.backAgainHintState.clear;
  useEffect(() => {
    if (core.state.kind !== 'ready') clearBackAgainHint();
  }, [core.state.kind, clearBackAgainHint]);

  useRemoteScreenAndroidBack({
    live: core.state.kind === 'ready',
    dismissTopLayer: (nativeKeyboardVisible) => {
      if (session.closingLockPending || session.lockReceipt !== 'not_requested') {
        session.exitWithoutWaitingForLock();
        return true;
      }
      if (sourceSwitch.pendingScopeUpgrade !== null) {
        sourceSwitch.setPendingScopeUpgrade(null);
        return true;
      }
      if (keySnapshot.pendingConfirm !== null) {
        keyController.cancelPendingShortcut();
        return true;
      }
      if (core.filesSubLayerOpen) return true;
      if (core.activeSheet !== 'none') {
        core.dismissActiveSheet();
        return true;
      }
      if (core.voiceOpen) {
        core.setVoiceOpen(false);
        return true;
      }
      if (core.keyboardOpen || nativeKeyboardVisible) {
        Keyboard.dismiss();
        control.dismissWebViewKeyboard();
        return true;
      }
      return false;
    },
    onBackAgainHint: () => core.backAgainHintState.show(RemoteScreenCopy.pressBackAgainToClose),
    onClose: session.close,
  });

  const copyFixSteps = useCallback((text: string) => {
    void Clipboard.setStringAsync(reportWithPhone(text)).then(() => core.setCopied(true));
  }, []);

  const transfersActive = useHasActiveRemoteTransfers(core.state.kind === 'ready' ? core.state.uri : null);
  const suppressReconnectOverlay = shouldSuppressReconnectOverlay({
    closingLockPending: session.closingLockPending,
    lockReceipt: session.lockReceipt,
  });
  const securityOverlayMode: ReconnectOverlayMode | null = useMemo(
    () =>
      resolveSecurityOverlayMode({
        leaving: session.leaving || suppressReconnectOverlay || core.plannedRestart,
        lockReceipt: session.lockReceipt,
        stoppedReason: session.stoppedReason,
        hasReadySession: session.readySession !== null,
        pageDisconnected: !core.plannedRestart && core.hasFirstRealFrame && core.pageDisconnected,
        locked: core.locked,
      }),
    [
      session.leaving,
      suppressReconnectOverlay,
      core.plannedRestart,
      session.lockReceipt,
      session.stoppedReason,
      session.readySession,
      core.hasFirstRealFrame,
      core.pageDisconnected,
      core.locked,
    ],
  );

  const headerStatusOverride = useMemo(
    () =>
      resolveHeaderStatusOverride({
        openingPhase,
        pageDisconnected: !core.plannedRestart && core.hasFirstRealFrame && core.pageDisconnected,
      }),
    [openingPhase, core.plannedRestart, core.hasFirstRealFrame, core.pageDisconnected],
  );

  const frontWindow = useMemo(
    () =>
      resolveFrontWindowTarget(
        sourceSwitch.pickerWindows,
        core.currentScope,
        core.activeWindowId,
        sourceSwitch.activeWindowTitle,
      ),
    [sourceSwitch.pickerWindows, core.currentScope, core.activeWindowId, sourceSwitch.activeWindowTitle],
  );

  const effectiveLiveFps =
    core.connectionHealth.updatedAtMs !== null && core.connectionHealth.fps > 0
      ? Math.round(core.connectionHealth.fps)
      : core.liveFps;
  const selectedDisplayIndex = core.displays.available.findIndex((d) => d.id === core.displays.selected);
  const selectedDisplayLabel =
    core.currentScope === 'window'
      ? SnapshotCopy.onlyThisWindow
      : selectedDisplayIndex >= 0
        ? RemoteScreenCopy.displayLabel(core.displays.available[selectedDisplayIndex].name, selectedDisplayIndex)
        : RemoteScreenCopy.displayLabel('', 0);
  const showV2Chrome = core.bridgeMode !== 'legacy';
  const isOpeningOrFailed = openingPhase !== 'live';
  const controlsSheetActive =
    core.activeSheet === 'controls' ||
    core.activeSheet === 'actions' ||
    core.activeSheet === 'settings' ||
    core.activeSheet === 'screenshot' ||
    core.activeSheet === 'files' ||
    core.activeSheet === 'clipboard';
  const activeTab: ViewerBarTab | null = isOpeningOrFailed
    ? null
    : controlsSheetActive
      ? 'controls'
      : core.voiceOpen
        ? 'voice'
        : cannotControl || isStaleLive
          ? null
          : core.keyboardOpen
            ? 'keyboard'
            : core.mode;
  const showHints = shouldShowOnboardingHints(core.sessionCount);
  const freefallOverlayModel = useMemo(
    () => deriveFreefallOverlay(voiceDock.freefall.state),
    [voiceDock.freefall.state],
  );
  const showFreefallStrip = !isOpeningOrFailed && !core.voiceOpen && freefallOverlayModel.kind !== 'hidden';
  const showLandscapeMicRail =
    !isOpeningOrFailed &&
    layout.isLandscape &&
    !cannotControl &&
    !isStaleLive &&
    (core.voiceOpen || mic.isTalking || mic.keptOn);
  const card = stateCard(core.state, name, core.openingTimedOut, core.hostMacosVersion);
  // The microphone panel is on screen: the computer switches its input to Ghostex Microphone and
  // the page keeps the capture warm, so a press sends at once (nothing is sent before a press).
  // Freefall dictation and a Ghostex call record on this phone themselves: the panel lets go
  // while they run, also in landscape where the panel's rail stays beside their tabs.
  const otherVoiceSource = voiceDock.voiceAgent.active || voiceDock.dictation?.phase === 'recording';
  const micPanelOpen =
    !isOpeningOrFailed &&
    !cannotControl &&
    !isStaleLive &&
    core.voiceOpen &&
    !otherVoiceSource &&
    (voiceDock.activeTab === 'mic' || layout.isLandscape);
  const setMicPanelOpen = mic.setPanelOpen;
  useEffect(() => {
    setMicPanelOpen(micPanelOpen);
  }, [micPanelOpen, setMicPanelOpen]);
  // The person's own choice, not the link: the panel also hides while the picture is stale, and
  // a Keep on that a short drop ended must come back then; leaving Voice or its microphone tab
  // keeps it off.
  const micPanelChosen = core.voiceOpen && (voiceDock.activeTab === 'mic' || layout.isLandscape);
  const setMicPanelChosen = mic.setPanelChosen;
  useEffect(() => {
    setMicPanelChosen(micPanelChosen);
  }, [micPanelChosen, setMicPanelChosen]);
  const setMicOtherVoiceSource = mic.setOtherVoiceSource;
  useEffect(() => {
    setMicOtherVoiceSource(otherVoiceSource);
  }, [otherVoiceSource, setMicOtherVoiceSource]);
  const whenMicRouted = mic.whenRouted;
  const sendShortcutWhenRouted = useCallback(
    (shortcut: Parameters<typeof control.sendMicShortcut>[0]) => {
      // A shortcut such as Skydive must reach an app that already hears Ghostex Microphone.
      void whenMicRouted().then(() => control.sendMicShortcut(shortcut));
    },
    [control.sendMicShortcut, whenMicRouted],
  );

  // The panels that stand over the picture in landscape, for Broadcast mode's pill to keep clear of.
  const sidePanel: ViewerSidePanel =
    core.activeSheet === 'displays'
      ? 'left'
      : core.activeSheet !== 'none' ||
          core.voiceOpen ||
          isStaleLive ||
          isWaitingScreenAccess ||
          openingPhase === 'failed' ||
          securityOverlayMode?.kind === 'reconnecting' ||
          securityOverlayMode?.kind === 'locked'
        ? 'right'
        : null;
  usePlaceBroadcastPill(showV2Chrome ? viewerPillPlace(layout, sidePanel) : null);

  if (isWaitingApproval) {
    return (
      <WaitingApprovalView
        computerName={name}
        remainingSecs={startingEntry.approvalRemainingSecs}
        onCancel={session.cancelPendingAndClose}
      />
    );
  }

  const renderMicTab = () => (
    <MicHoldBar
      mic={mic}
      computerName={name}
      computerPlatform={core.hostOs || 'macos'}
      micSupported={core.hostDetails === null || core.hostDetails.micEnabled !== null || mic.pageOffered === true}
      micEnabled={core.hostDetails?.micEnabled ?? null}
      micDriver={core.hostMicDriver}
      shortcuts={core.hostDetails === null ? null : micShortcuts.shortcuts}
      onSendShortcut={sendShortcutWhenRouted}
      onEditShortcuts={() => core.setActiveSheet('micShortcuts')}
    />
  );

  const freefallStripNode = showFreefallStrip ? (
    <FreefallOverlay
      state={voiceDock.freefall.state}
      onOpenFreefall={() => {
        voiceDock.setActiveTab('freefall');
        core.setActiveSheet('none');
        core.setVoiceOpen(true);
      }}
      onStopTask={() => {
        void voiceDock.freefall.stopTask();
      }}
    />
  ) : null;

  const deckRibbonNode =
    keySnapshot.stillHeld.length > 0 || freefallStripNode !== null ? (
      <View style={styles.ribbonStack} pointerEvents="box-none">
        {keySnapshot.stillHeld.length > 0 ? (
          <HeldKeysRibbon
            chips={keySnapshot.stillHeld}
            variant="deck"
            onReleaseModifier={(mod) => keyController.releaseModifier(mod)}
            onReleaseAll={() => keyController.releaseAll('user')}
          />
        ) : null}
        {freefallStripNode}
      </View>
    ) : undefined;

  const renderCtx: ViewerRenderContext = {
    core,
    session,
    sourceSwitch,
    bridge,
    control,
    appearance,
    layout,
    desktopAspect,
    activePictureFrame,
    showV2Chrome,
    openingPhase,
    isOpeningOrFailed,
    isWaitingScreenAccess,
    cannotControl,
    isStaleLive,
    effectiveLiveFps,
    selectedDisplayLabel,
    activeTab,
    showHints,
    showFreefallStrip,
    showLandscapeMicRail,
    transfersActive,
    securityOverlayMode,
    headerStatusOverride,
    frontWindow,
    card,
    mic,
    micShortcuts: micShortcuts.shortcuts,
    saveMicShortcuts: (next) => {
      void micShortcuts.saveShortcuts(next);
    },
    voiceDock,
    keyController,
    keySnapshot,
    keyboardDockHeight,
    clipboardBridge: clipboardController.bridge,
    renderMicTab,
    freefallStripNode,
    deckRibbonNode,
    copyFixSteps,
    onBackground: () => {
      micRef.current.handleAppStateChange('background');
      void voiceDockRef.current.dictation?.cancel?.();
    },
    onForeground: () => {
      // The panel, if still open, warms again; a press that was cut keeps its notice.
      micRef.current.handleAppStateChange('active');
    },
    asksAgainNextTime,
    stopProblem,
  };

  // Android's TalkBack ignores `accessibilityViewIsModal`, so what is behind a sheet or dialog is hidden from it here.
  const coveredByLayer =
    core.activeSheet !== 'none' ||
    keySnapshot.pendingConfirm !== null ||
    sourceSwitch.pendingScopeUpgrade !== null ||
    session.closingLockPending ||
    session.lockReceipt !== 'not_requested' ||
    securityOverlayMode?.kind === 'stopped';

  return (
    <View style={styles.page}>
      <StatusBar style="light" hidden={layout.isLandscape} />
      <View
        // Never flattened: the page would move to another parent each time a sheet opens.
        collapsable={false}
        style={styles.behindSheets}
        pointerEvents="box-none"
        importantForAccessibility={coveredByLayer ? 'no-hide-descendants' : 'auto'}
      >
        {renderViewerStage(renderCtx)}
        {renderViewerDeck(renderCtx)}
      </View>
      {renderViewerToast(renderCtx)}
      {renderViewerSheets(renderCtx)}
    </View>
  );
}
