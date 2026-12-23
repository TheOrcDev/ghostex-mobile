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

import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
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
import {
  freefallController,
  type FreefallStoreController,
  type FreefallStoreSnapshot,
} from './freefallStore';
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
  /** When true, blocks driving Freefall or answering confirmations (status/stop/turnOff stay allowed). */
  viewOnly?: boolean;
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
  >;

export function useFreefallSession({
  machine,
  transport: customTransport = null,
  machineName,
  open,
  viewOnly = false,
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
    controller.setViewOnly(viewOnly);
  }, [controller, viewOnly]);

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

  return useMemo<FreefallSessionHandle>(
    () => ({ ...snap, ...controller }),
    [controller, snap],
  );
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
  /** When true, view-only session: blocks Freefall commands/approvals locally (server also enforces). */
  viewOnly?: boolean;
  initialTab?: VoiceDockTab;
  /** Active state + stop callback for the phone microphone channel. */
  mic?: RemoteMicHandle;
  computerSummary?: { builtInFeaturesOff?: readonly string[] } | null;
  controller?: FreefallStoreController;
  /** Called when Freefall dictation produces recognized text (defaults to sending directly to Freefall). */
  onDictatedFreefallText?: (text: string) => void;
};

export type VoiceDockController = {
  activeTab: VoiceDockTab;
  setActiveTab: (tab: VoiceDockTab) => void;
  mic: RemoteMicHandle;
  freefall: FreefallSessionHandle;
  voiceAgent: RemoteVoiceAgentController;
  dictation: FreefallDictationController;
  hasPendingFreefallConfirm: boolean;
  /** Short badge label for a collapsed dock pill, or null when idle. */
  activeSummary: string | null;
  /** Stops the other two phone-microphone sources when `owner` starts capturing audio. */
  stopOtherMicSources: (owner: VoiceDockTab) => void;
};

const LAST_VOICE_TAB_KEY = 'ghostex:remote-screen:voice-tab';

function parseStoredTab(raw: string | null): VoiceDockTab | null {
  return raw === 'mic' || raw === 'freefall' || raw === 'agents' ? raw : null;
}

export function useVoiceDockController({
  machine,
  machineName,
  transport,
  open,
  viewOnly = false,
  initialTab,
  mic = IDLE_MIC_HANDLE,
  computerSummary,
  controller,
  onDictatedFreefallText,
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
    viewOnly,
    controller,
  });

  const voiceAgent = useRemoteVoiceAgent({
    machine,
    machineName,
    computerSummary,
  });

  const handleDictated = useCallback(
    (text: string) => {
      onDictatedFreefallText?.(text);
    },
    [onDictatedFreefallText],
  );

  const dictation = useFreefallDictation({
    machine,
    active: open && !viewOnly && activeTab === 'freefall',
    onTranscript: handleDictated,
  });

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
        if (!voiceAgent.muted) voiceAgent.setMuted(true);
      }
    },
    [dictation, mic, voiceAgent],
  );

  const hasPendingFreefallConfirm = freefall.state?.confirm !== null && freefall.state?.confirm !== undefined;

  const activeSummary = useMemo(() => {
    if (hasPendingFreefallConfirm) return RemoteScreenVoiceCopy.summaryConfirmWaiting;
    if (mic.active) return RemoteScreenVoiceCopy.summaryMacMicLive;
    if (freefall.state?.active) return freefall.state.statusText || RemoteScreenVoiceCopy.summaryFreefallOn;
    if (voiceAgent.active) return voiceAgent.toolLabel ?? RemoteScreenVoiceCopy.summaryVoiceAgentLive;
    return null;
  }, [freefall.state?.active, freefall.state?.statusText, hasPendingFreefallConfirm, mic.active, voiceAgent.active, voiceAgent.toolLabel]);

  return useMemo<VoiceDockController>(
    () => ({
      activeTab,
      setActiveTab,
      mic,
      freefall,
      voiceAgent,
      dictation,
      hasPendingFreefallConfirm,
      activeSummary,
      stopOtherMicSources,
    }),
    [activeSummary, activeTab, dictation, freefall, hasPendingFreefallConfirm, mic, setActiveTab, stopOtherMicSources, voiceAgent],
  );
}
