/**
 * Shared headless contracts for the Remote screen voice and agent drawer.
 */

import type { VoiceFocusTarget } from '../../voice/focus';
import type {
  VoiceAgentState,
  VoiceCallMode,
  VoiceHoldMode,
  VoiceLine,
  VoicePhase,
  VoiceProblem,
} from '../../voice/conversation';

/** The three tabs of the Remote Screen voice & agent dock. */
export type VoiceDockTab = 'mic' | 'freefall' | 'agents';

/** Minimal handle the Voice drawer needs for the phone microphone: active indicator + stop. */
export type RemoteMicHandle = {
  active: boolean;
  stop: () => void;
};

export const IDLE_MIC_HANDLE: RemoteMicHandle = {
  active: false,
  stop: () => undefined,
};

/** Reactive headless controller wrapping Ghostex's existing Voice Agent for use inside Remote Screen. */
export type RemoteVoiceAgentController = {
  supported: boolean;
  enabledOnComputer: boolean;
  phase: VoicePhase;
  active: boolean;
  /** True when the running voice call targets the computer currently shown in Remote Screen. */
  activeOnThisMachine: boolean;
  activeMachineId: string | null;
  activeMachineName: string;
  agentState: VoiceAgentState;
  muted: boolean;
  paused: boolean;
  pushToTalk: boolean;
  callMode: VoiceCallMode;
  talking: boolean;
  holdMode: VoiceHoldMode;
  toolLabel: string | null;
  lines: VoiceLine[];
  problem: VoiceProblem | null;
  endedMessage: string | null;
  hint: string | null;
  start: (about?: VoiceFocusTarget) => Promise<void>;
  hangUp: () => void;
  setMuted: (muted: boolean) => void;
  setTalking: (talking: boolean) => void;
  cancelTalking: () => void;
  sendText: (text: string) => Promise<string | null>;
  interrupt: () => void;
  setCallMode: (mode: VoiceCallMode) => void;
  focusOn: (target: VoiceFocusTarget) => void;
  dismiss: () => void;
};

/** Phase of hold-to-dictate speech input into the Freefall instruction box. */
export type FreefallDictationPhase = 'idle' | 'recording' | 'transcribing' | 'error';

/** Headless controller for dictating an instruction into Freefall's text box. */
export type FreefallDictationController = {
  available: boolean;
  phase: FreefallDictationPhase;
  partialText: string;
  lastTranscript: { id: number; text: string } | null;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<string | null>;
  cancel: () => Promise<void>;
  clearError: () => void;
};
