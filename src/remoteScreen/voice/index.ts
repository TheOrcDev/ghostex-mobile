export {
  FREEFALL_COMMAND_METHOD,
  FREEFALL_REMOTE_CAPABILITY,
  FREEFALL_STATE_CHANGED_EVENT,
  FREEFALL_STREAM_NAME,
  answerFreefallConfirm,
  freefallErrorMessage,
  hasFreefallRemoteCapability,
  installFreefall,
  openFreefallStream,
  parseFreefallState,
  readFreefallStatus,
  retryFreefall,
  sendFreefallCommand,
  sendFreefallText,
  setFreefallInputMode,
  setFreefallLive,
  setFreefallMuted,
  setFreefallTalking,
  startFreefall,
  stopFreefallTask,
  turnOffFreefall,
  type FreefallCommandError,
  type FreefallCommandParams,
  type FreefallCommandResult,
  type FreefallConfirm,
  type FreefallErrorDetail,
  type FreefallInputMode,
  type FreefallPhase,
  type FreefallRemoteState,
  type FreefallRow,
  type FreefallRowKind,
  type FreefallSocketFactory,
  type FreefallSocketLike,
  type FreefallStartIn,
  type FreefallStreamCallbacks,
  type FreefallTransport,
} from './freefallApi';

export {
  createFreefallStore,
  freefallController,
  type FreefallBusyAction,
  type FreefallConnectionState,
  type FreefallStoreController,
  type FreefallStoreOptions,
  type FreefallStoreSnapshot,
} from './freefallStore';

export {
  IDLE_MIC_HANDLE,
  type FreefallDictationController,
  type FreefallDictationPhase,
  type RemoteMicHandle,
  type RemoteVoiceAgentController,
  type VoiceDockTab,
} from './dockTypes';

export { createMachineFreefallTransport } from './machineTransport';
export { useFreefallDictation, type UseFreefallDictationOptions } from './useFreefallDictation';
export {
  useFreefallSession,
  useRemoteVoiceAgent,
  useVoiceDockController,
  type FreefallSessionHandle,
  type UseFreefallSessionOptions,
  type UseRemoteVoiceAgentOptions,
  type UseVoiceDockControllerOptions,
  type VoiceDockController,
} from './hooks';
export {
  default as VoiceAgentDock,
  type VoiceAgentDockProps,
} from './VoiceAgentDock';
export {
  default as FreefallOverlay,
  deriveFreefallOverlay,
  type FreefallOverlayModel,
  type FreefallOverlayProps,
} from './FreefallOverlay';
export { FreefallAppIcon, GhostexAppIcon } from './voiceIcons';
