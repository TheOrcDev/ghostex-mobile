/**
 * Public entry point for Remote screen security UI and headless hooks
 * (reconnect overlay, app-switcher privacy cover, post-session lock verification sheet).
 */

export { default as EndSessionSheet, type EndSessionSheetProps } from './EndSessionSheet';
export {
  default as ReconnectOverlay,
  RECONNECT_TIMEOUT_MS,
  type ReconnectOverlayMode,
  type ReconnectOverlayProps,
} from './ReconnectOverlay';
export {
  RemoteScreenSecurityCopy,
  resolveAskControlCopy,
  resolveLockReceiptCopy,
  resolveStoppedStateCopy,
  type AskControlCopy,
  type LockReceiptCopy,
  type StoppedScreenCopy,
} from './securityCopy';
export type { ControlAskStatus } from './sessionState';
export { default as SessionGuard, type SessionGuardProps } from './SessionGuard';
export {
  useRemoteScreenHeartbeat,
  useRemoteScreenPrivacyGuard,
  type UseRemoteScreenHeartbeatOptions,
  type UseRemoteScreenHeartbeatResult,
  type UseRemoteScreenPrivacyGuardOptions,
  type UseRemoteScreenPrivacyGuardResult,
} from './useRemoteScreenSession';
