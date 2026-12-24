/**
 * React hooks for the Remote screen voice/agent drawer:
 * - `useFreefallSession`: subscribes to `/api/events?stream=freefall` ONLY while `open` is true,
 *   recovers on foreground return, and exposes bound Freefall actions.
 * - `useRemoteVoiceAgent`: exposes Ghostex's existing Voice Agent (`src/voice/conversation.ts`)
 *   inside Remote screen without navigating away or stopping the screen stream.
 * - `useVoiceDockController`: combines Mac Mic, Freefall, Ghostex Voice Agent, and dictation into
 *   one headless controller for the drawer.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useStore } from 'zustand';

import type { MachineConnectionTarget } from '../../machines/credentials';
import { machineNameById } from '../../machines/store';
import {
  cancelVoiceTalking,
  dismissVoice,
  focusVoiceOn,
  hangUpVoice,
  interruptVoice,
  sendVoiceText,
  setCallMode,
  setVoiceMuted,
  setVoiceTalking,
  startVoice,
  useVoiceStore,
  voiceActive,
  voiceHoldMode,
  VOICE_SUPPORTED,
} from '../../voice/conversation';
import { voiceAgentOnIn } from '../../voice/featureSwitch';
import type { VoiceFocusTarget } from '../../voice/focus';
import {
  IDLE_MIC_HANDLE,
  type FreefallDictationController,
  type RemoteMicHandle,
  type RemoteVoiceAgentController,
  type VoiceDockTab,
} from './dockTypes';
import type { FreefallTransport } from './freefallApi';
import { freefallController, type FreefallStoreController, type FreefallStoreSnapshot } from './freefallStore';
import { createMachineFreefallTransport } from './machineTransport';
import { useFreefallDictation } from './useFreefallDictation';

export type UseFreefallSessionOptions = {
  /** Target computer from `useMachinesStore`. Ignored when `transport` is explicitly provided. */
  machine: MachineConnectionTarget | null;
  /** Optional custom transport (e.g. direct loopback transport for simulator QA or tests). */
  transport?: FreefallTransport | null;
  /** Optional display label override for error copy. */
  machineName?: string;
  /** Subscribes to `stream=freefall` ONLY while `open` is true. */
  open: boolean;
  /** Optional isolated controller (defaults to the shared `freefallController`). */
  controller?: FreefallStoreController;
};

export type FreefallSessionHandle = Omit<FreefallStoreSnapshot, 'machineId'> &
  Pick<
    FreefallStoreController,
    | 'refresh'
    | 'reconnectNow'
    | 'clearError'
    | 'start'
    | 'turnOff'
    | 'stopTask'
    | 'sendText'
    | 'setLive'
    | 'setInputMode'
    | 'setMuted'
    | 'setTalking'
    | 'answerConfirm'
    | 'install'
    | 'retry'
    | 'updateCuaDriver'
    | 'dismissCuaDriver'
  >;

export function useFreefallSession({
  machine,
  transport: customTransport = null,
  machineName,
  open,
  controller = freefallController,
}: UseFreefallSessionOptions): FreefallSessionHandle {
  const machineId = machine?.id ?? null;
  const resolvedLabel = machineName ?? (machine !== null ? machineNameById(machine.id) : '');

  const resolvedTransport = useMemo<FreefallTransport | null>(() => {
    if (customTransport !== null) return customTransport;
    if (machine === null) return null;
    return createMachineFreefallTransport(machine, resolvedLabel);
    // Recreate only when the custom transport or machine identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customTransport, machineId, resolvedLabel]);

  useEffect(() => {
    if (!open || resolvedTransport === null) {
      controller.closeSession();
      return;
    }
    controller.openSession(resolvedTransport);
    return () => {
      controller.closeSession();
    };
  }, [controller, open, resolvedTransport]);

  // Recover promptly when the phone returns to the foreground while the Freefall drawer stays open.
  useEffect(() => {
    if (!open || resolvedTransport === null) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      const snap = controller.store.getState();
      if (!snap.open) return;
      if (snap.connection === 'offline' || snap.connection === 'reconnecting') {
        controller.reconnectNow();
      } else if (snap.connection === 'live') {
        void controller.refresh();
      }
    });
    return () => sub.remove();
  }, [controller, open, resolvedTransport]);

  const snap = useStore(controller.store);

  return useMemo<FreefallSessionHandle>(() => ({ ...snap, ...controller }), [controller, snap]);
}

export type UseRemoteVoiceAgentOptions = {
  machine: MachineConnectionTarget | null;
  machineName?: string;
  computerSummary?: { builtInFeaturesOff?: readonly string[] } | null;
};

const VOICE_AGENT_ACTIONS = {
  hangUp: hangUpVoice,
  setMuted: setVoiceMuted,
  setTalking: setVoiceTalking,
  cancelTalking: cancelVoiceTalking,
  sendText: sendVoiceText,
  interrupt: interruptVoice,
  setCallMode,
  focusOn: focusVoiceOn,
  dismiss: dismissVoice,
};

/**
 * Headless hook wrapping Ghostex's existing manager Voice Agent so it can be driven from inside
 * Remote screen without leaving the screen or stopping the stream.
 */
export function useRemoteVoiceAgent({
  machine,
  machineName,
  computerSummary,
}: UseRemoteVoiceAgentOptions): RemoteVoiceAgentController {
  const voice = useVoiceStore();
  const label = machineName ?? (machine !== null ? machineNameById(machine.id) : '');
  const active = voiceActive(voice.phase);
  const activeOnThisMachine = active && machine !== null && voice.machineId === machine.id;
  const enabledOnComputer = voiceAgentOnIn(computerSummary);

  const start = useCallback(
    async (about?: VoiceFocusTarget) => {
      if (machine === null) return;
      await startVoice(machine, label, about);
    },
    [label, machine],
  );

  const holdMode = voiceHoldMode(voice);

  return useMemo<RemoteVoiceAgentController>(
    () => ({
      ...voice,
      ...VOICE_AGENT_ACTIONS,
      supported: VOICE_SUPPORTED,
      enabledOnComputer,
      active,
      activeOnThisMachine,
      activeMachineId: voice.machineId,
      activeMachineName: voice.machineName,
      holdMode,
      start,
    }),
    [active, activeOnThisMachine, enabledOnComputer, holdMode, start, voice],
  );
}

export type UseVoiceDockControllerOptions = {
  machine: MachineConnectionTarget | null;
  machineName?: string;
  transport?: FreefallTransport | null;
  open: boolean;
  initialTab?: VoiceDockTab;
  /** Active state + stop callback for the phone microphone channel. */
  mic?: RemoteMicHandle;
  computerSummary?: { builtInFeaturesOff?: readonly string[] } | null;
  controller?: FreefallStoreController;
};

export type VoiceDockController = {
  activeTab: VoiceDockTab;
  setActiveTab: (tab: VoiceDockTab) => void;
  mic: RemoteMicHandle;
  freefall: FreefallSessionHandle;
  voiceAgent: RemoteVoiceAgentController;
  dictation: FreefallDictationController;
  hasPendingFreefallConfirm: boolean;
  /** Stops the other two phone-microphone sources when `owner` starts capturing audio. */
  stopOtherMicSources: (owner: VoiceDockTab) => void;
};

const LAST_VOICE_TAB_KEY = 'ghostex:remote-screen:voice-tab';
/** How long another microphone source may take to open before a call muted for it is heard again. */
const OTHER_SOURCE_START_MS = 10_000;

function parseStoredTab(raw: string | null): VoiceDockTab | null {
  return raw === 'mic' || raw === 'freefall' || raw === 'agents' ? raw : null;
}

export function useVoiceDockController({
  machine,
  machineName,
  transport,
  open,
  initialTab,
  mic = IDLE_MIC_HANDLE,
  computerSummary,
  controller,
}: UseVoiceDockControllerOptions): VoiceDockController {
  const [activeTab, setActiveTabState] = useState<VoiceDockTab>(initialTab ?? 'freefall');
  const userPickedTabRef = useRef(initialTab !== undefined);

  // Restore last used Voice tab when no explicit `initialTab` was forced.
  useEffect(() => {
    if (initialTab !== undefined) return;
    let alive = true;
    void AsyncStorage.getItem(LAST_VOICE_TAB_KEY)
      .then((raw) => {
        if (!alive || userPickedTabRef.current) return;
        const parsed = parseStoredTab(raw);
        if (parsed !== null) setActiveTabState(parsed);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [initialTab]);

  const setActiveTab = useCallback((tab: VoiceDockTab) => {
    userPickedTabRef.current = true;
    setActiveTabState(tab);
    void AsyncStorage.setItem(LAST_VOICE_TAB_KEY, tab).catch(() => undefined);
  }, []);

  const freefall = useFreefallSession({
    machine,
    transport,
    machineName,
    open,
    controller,
  });

  const voiceAgent = useRemoteVoiceAgent({
    machine,
    machineName,
    computerSummary,
  });

  const dictation = useFreefallDictation({
    machine,
    active: open && activeTab === 'freefall',
  });

  // The call is muted while the phone microphone or dictation talks, and heard again when that ends. Unmuting it by
  // hand meanwhile clears the mark, so a later Mute of the person's own stays.
  const [callMutedForOther, setCallMutedForOther] = useState(false);
  const otherSourceActive = mic.active || dictation.phase === 'recording';
  const callMuted = voiceAgent.active && voiceAgent.muted;
  const setCallMuted = voiceAgent.setMuted;
  const otherSourceSeenRef = useRef(false);
  useEffect(() => {
    if (!callMutedForOther) {
      otherSourceSeenRef.current = false;
      return undefined;
    }
    if (!callMuted) {
      setCallMutedForOther(false);
      return undefined;
    }
    if (otherSourceActive) {
      otherSourceSeenRef.current = true;
      return undefined;
    }
    // The microphone takes a moment to open; one that never opened must not leave the call muted either.
    const timer = setTimeout(
      () => {
        setCallMutedForOther(false);
        setCallMuted(false);
      },
      otherSourceSeenRef.current ? 0 : OTHER_SOURCE_START_MS,
    );
    return () => clearTimeout(timer);
  }, [callMutedForOther, callMuted, otherSourceActive, setCallMuted]);

  const stopOtherMicSources = useCallback(
    (owner: VoiceDockTab) => {
      if (owner !== 'mic' && mic.active) {
        mic.stop();
      }
      if (owner !== 'freefall' && dictation.phase === 'recording') {
        void dictation.cancel();
      }
      if (owner !== 'agents' && voiceAgent.active) {
        if (voiceAgent.talking) voiceAgent.setTalking(false);
        if (!voiceAgent.muted) {
          voiceAgent.setMuted(true);
          setCallMutedForOther(true);
        }
      }
    },
    [dictation, mic, voiceAgent],
  );

  const hasPendingFreefallConfirm = freefall.state?.confirm !== null && freefall.state?.confirm !== undefined;

  return useMemo<VoiceDockController>(
    () => ({
      activeTab,
      setActiveTab,
      mic,
      freefall,
      voiceAgent,
      dictation,
      hasPendingFreefallConfirm,
      stopOtherMicSources,
    }),
    [activeTab, dictation, freefall, hasPendingFreefallConfirm, mic, setActiveTab, stopOtherMicSources, voiceAgent],
  );
}
