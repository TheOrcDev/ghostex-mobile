/**
 * Remote screen phone-to-computer microphone controller, headless hook, and UI.
 * - Headless brain: `MicController`, `useRemoteScreenMic`, `createWebViewMicTransport`.
 * - Microphone UI (built on `src/remoteScreen/ui/`): `MicHoldBar`, `MicLandscapeRail`,
 *   `MicShortcutsSheet`, `MicHeaderStatus`, `MicVoiceTabDot`, `MicWaveform`.
 */

export {
  MicController,
  type MicControllerListener,
  type MicControllerOptions,
  type MicLevelListener,
} from './MicController';
export {
  useMicLevel,
  useRemoteScreenMic,
  type UseRemoteScreenMicOptions,
  type UseRemoteScreenMicResult,
} from './useRemoteScreenMic';
export {
  createWebViewMicTransport,
  parseMicPageMessage,
  remoteScreenMicWebViewProps,
  serializeMicCommandScript,
} from './webViewTransport';
export type {
  RemoteScreenMicCommand,
  RemoteScreenMicDriverInfo,
  RemoteScreenMicErrorCode,
  RemoteScreenMicHostContext,
  RemoteScreenMicInterruptionReason,
  RemoteScreenMicLevel,
  RemoteScreenMicMode,
  RemoteScreenMicPageMessage,
  RemoteScreenMicPermissions,
  RemoteScreenMicSnapshot,
  RemoteScreenMicStatus,
  RemoteScreenMicTransport,
} from './types';

export { MicHoldBar, type MicHoldBarProps } from './MicHoldBar';
export { MicLandscapeRail, type MicLandscapeRailProps } from './MicLandscapeRail';
export { MicShortcutsSheet, type MicShortcutsSheetProps } from './MicShortcutsSheet';
export {
  MIC_RED_FILL,
  MIC_RED_KEEP_BORDER,
  MIC_RED_KEEP_FILL,
  MIC_RED_KEEP_TEXT,
  MIC_RED_TEXT,
  MicHeaderStatus,
  MicWaveform,
  type MicHeaderStatusProps,
  type MicWaveformProps,
} from './MicWaveform';
export {
  MAX_MIC_SHORTCUTS,
  MIC_SHORTCUT_KEY_PRESETS,
  createEmptyMicShortcut,
  createFnMicShortcut,
  defaultMicShortcuts,
  formatMicElapsed,
  isMacPlatform,
  micShortcutKeyPresetsForPlatform,
  micShortcutsStorageKey,
  normalizeMicShortcuts,
  parseMicShortcutsJson,
  type MicComputerPlatform,
  type MicShortcut,
  type MicShortcutIconKind,
  type MicShortcutKeyPreset,
} from './micShortcutsModel';
export { useMicShortcuts, type UseMicShortcutsResult } from './useMicShortcuts';
