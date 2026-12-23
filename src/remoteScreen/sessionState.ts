/**
 * Pure, framework-agnostic state machines and helpers for Remote screen session security:
 * - heartbeat cadence from server `idleTimeoutSecs`,
 * - app-background privacy curtain gating,
 * - safe reconnect state machine (blank stage + input paused + view-only downgrade until fresh frame),
 * - honest lock-on-end receipt interpretation.
 *
 * Kept free of React Native imports so both the headless hooks (`useRemoteScreenSession.ts`) and
 * unit tests (`sessionState.test.ts`) share the exact same logic.
 */
import type {
  RemoteScreenAccessLevel,
  RemoteScreenLeaveResult,
  RemoteScreenLockStatus,
  RemoteScreenMicDriver,
  RemoteScreenMicMode,
  RemoteScreenNotificationTargetMode,
  RemoteScreenScope,
  RemoteScreenStartOptions,
  RemoteScreenStopReason,
} from './api';

/** About 1080p: a 16:9 screen streams 1920x1080, other shapes the same number of pixels. */
export const PHONE_MAX_PIXELS = 1920 * 1080;
/** Cellular / Save data 720p pixel cap. */
export const SAVE_DATA_MAX_PIXELS = 1280 * 720;

const KNOWN_STOP_REASONS: ReadonlySet<RemoteScreenStopReason> = new Set([
  'hostStopped',
  'viewerStopped',
  'allViewersLeft',
  'idleTimeout',
  'revoked',
  'sharingDisabled',
  'helperExited',
  'permissionRevoked',
  'other',
]);

const KNOWN_LOCK_STATUSES: ReadonlySet<RemoteScreenLockStatus> = new Set([
  'notRequested',
  'locked',
  'alreadyLocked',
  'unknown',
  'failed',
  'denied',
  'skipped',
  'other',
]);

/**
 * Parses an access level with fail-closed semantics for unknown non-null strings and `control`
 * fallback when absent (pre-accessLevel servers).
 */
export function parseAccessLevel(
  value: unknown,
  fallback: RemoteScreenAccessLevel = 'control',
): RemoteScreenAccessLevel {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return 'view';
  const normalized = value.trim().toLowerCase();
  if (normalized === 'control') return 'control';
  if (normalized === 'view') return 'view';
  return 'view';
}

export function parseOptionalAccessLevel(value: unknown): RemoteScreenAccessLevel | null {
  if (value === null || value === undefined) return null;
  return parseAccessLevel(value, 'view');
}

export function parseStopReason(value: unknown): RemoteScreenStopReason | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  return KNOWN_STOP_REASONS.has(value as RemoteScreenStopReason)
    ? (value as RemoteScreenStopReason)
    : 'other';
}

export function parseLockStatus(
  value: unknown,
  fallback: RemoteScreenLockStatus = 'notRequested',
): RemoteScreenLockStatus {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  return KNOWN_LOCK_STATUSES.has(value as RemoteScreenLockStatus)
    ? (value as RemoteScreenLockStatus)
    : 'other';
}

export function parseScope(value: unknown): RemoteScreenScope | null {
  if (typeof value === 'string') {
    if (value === 'display') return { kind: 'display', displayId: null, name: null };
    if (value === 'window') return { kind: 'window', windowId: 0, title: null, appName: null };
    return { kind: 'unknown' };
  }
  if (typeof value !== 'object' || value === null) return null;
  const obj = value as Record<string, unknown>;
  if (obj.kind === 'display') {
    return {
      kind: 'display',
      displayId: typeof obj.displayId === 'number' && Number.isFinite(obj.displayId) ? obj.displayId : null,
      name: typeof obj.name === 'string' && obj.name.length > 0 ? obj.name : null,
    };
  }
  if (obj.kind === 'window') {
    if (typeof obj.windowId !== 'number' || !Number.isFinite(obj.windowId)) return { kind: 'unknown' };
    return {
      kind: 'window',
      windowId: obj.windowId,
      title: typeof obj.title === 'string' && obj.title.length > 0 ? obj.title : null,
      appName: typeof obj.appName === 'string' && obj.appName.length > 0 ? obj.appName : null,
    };
  }
  if (typeof obj.kind === 'string') return { kind: 'unknown' };
  return null;
}

export function parseNotificationTargetMode(value: unknown): RemoteScreenNotificationTargetMode | null {
  if (value === 'windowOnly' || value === 'fullDisplayZoom') return value;
  return null;
}

export function parseMicMode(value: unknown): RemoteScreenMicMode | null {
  if (value === 'ptt' || value === 'live') return value;
  return null;
}

export function parseMicDriver(value: unknown): RemoteScreenMicDriver | null {
  if (typeof value !== 'object' || value === null) return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.platform !== 'string' && typeof rec.backend !== 'string') return null;
  const optStr = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);
  const driver: RemoteScreenMicDriver = {
    platform: typeof rec.platform === 'string' ? rec.platform : '',
    backend: typeof rec.backend === 'string' ? rec.backend : 'none',
    ready: rec.ready === true,
    deviceName: optStr(rec.deviceName),
    installHint: optStr(rec.installHint),
    setupUrl: optStr(rec.setupUrl),
  };
  if (typeof rec.driverInstalled === 'boolean') driver.driverInstalled = rec.driverInstalled;
  if (typeof rec.driverLoaded === 'boolean') driver.driverLoaded = rec.driverLoaded;
  return driver;
}

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
const MIN_HEARTBEAT_INTERVAL_MS = 10_000;
const MAX_HEARTBEAT_INTERVAL_MS = 45_000;

/** Computes a safe lease heartbeat interval (~1/3 of server idle timeout, clamped 10s..45s). */
export function heartbeatIntervalMs(idleTimeoutSecs: number | null | undefined): number {
  if (typeof idleTimeoutSecs !== 'number' || !Number.isFinite(idleTimeoutSecs) || idleTimeoutSecs <= 0) {
    return DEFAULT_HEARTBEAT_INTERVAL_MS;
  }
  const thirdMs = Math.floor((idleTimeoutSecs * 1_000) / 3);
  return Math.max(MIN_HEARTBEAT_INTERVAL_MS, Math.min(MAX_HEARTBEAT_INTERVAL_MS, thirdMs));
}

/**
 * Returns true whenever the app is not actively in the foreground (`inactive`, `background`,
 * `unknown`, `extension`), so the iOS/Android app switcher never retains a screenshot of the
 * remote computer.
 */
export function shouldCoverForAppState(appState: string): boolean {
  return appState !== 'active';
}

export type LockReceiptKind =
  | 'not_requested'
  | 'confirmed_locked'
  | 'lock_unknown'
  | 'lock_denied'
  | 'lock_skipped'
  | 'lock_failed';

/**
 * Classifies a leave/lock response without ever overclaiming a confirmed lock: only explicit
 * host `is_screen_locked()` confirmation (`locked` or `alreadyLocked` with `locked === true`)
 * yields `confirmed_locked`.
 */
export function interpretLockOutcome(
  result: Pick<RemoteScreenLeaveResult, 'lockRequested' | 'lockStatus' | 'locked'>,
): LockReceiptKind {
  if (!result.lockRequested && result.lockStatus === 'notRequested') {
    return 'not_requested';
  }
  const status: RemoteScreenLockStatus = result.lockStatus;
  if ((status === 'locked' || status === 'alreadyLocked') && result.locked) {
    return 'confirmed_locked';
  }
  if (status === 'denied') return 'lock_denied';
  if (status === 'skipped') return 'lock_skipped';
  if (status === 'failed') return 'lock_failed';
  return 'lock_unknown';
}

/**
 * Builds `/api/remoteScreenStart` parameters, always sending explicit `accessLevel` and
 * `takeControl` so newer servers distinguish modern clients from 13.10.0 clients that omit both
 * and rely on automatic control takeover.
 */
export function buildRemoteScreenStartParams(
  options: RemoteScreenStartOptions,
  deviceName: string,
  defaultMaxPixels: number,
): Record<string, unknown> {
  const accessLevel: RemoteScreenAccessLevel =
    options.accessLevel ?? (options.viewOnly === true ? 'view' : 'control');
  const params: Record<string, unknown> = {
    maxPixels: options.maxPixels ?? defaultMaxPixels,
    deviceName,
    waitForApproval: options.waitForApproval ?? true,
    accessLevel,
    takeControl: options.takeControl === true,
  };
  if (options.viewOnly !== undefined) params.viewOnly = options.viewOnly;
  if (options.leaseId !== undefined) params.leaseId = options.leaseId;
  if (options.display !== undefined) params.display = options.display;
  if (options.windowId !== undefined) params.windowId = options.windowId;
  if (options.lockWindowScope !== undefined) params.lockWindowScope = options.lockWindowScope;
  return params;
}

/**
 * Whether closing the viewer should request host lock: never request lock when the session was
 * already ended remotely (`stoppedReason !== null`) or never reached a live session.
 */
export function shouldRequestLockOnClose(
  stoppedReason: RemoteScreenStopReason | null,
  hasReadySession: boolean,
  lockOnEnd: boolean,
): boolean {
  return stoppedReason === null && hasReadySession && lockOnEnd;
}

export type ControlAskStatus = 'idle' | 'waiting' | 'declined' | 'timeout' | 'failed';

export type SecurityOverlayMode =
  | { kind: 'reconnecting'; timedOut?: boolean }
  | { kind: 'locked' }
  | {
      kind: 'downgraded';
      hostReadOnly?: boolean;
      takingControl?: boolean;
      controlAskStatus?: ControlAskStatus;
    }
  | { kind: 'controlHeld'; holderName: string | null; takingControl?: boolean }
  | { kind: 'stopped'; reason: RemoteScreenStopReason };

export type ResolveSecurityOverlayInput = {
  leaving: boolean;
  lockReceipt: LockReceiptKind;
  stoppedReason: RemoteScreenStopReason | null;
  hasReadySession: boolean;
  pageDisconnected: boolean;
  locked: boolean;
  effectiveHasControl: boolean;
  effectiveGranted: RemoteScreenAccessLevel;
  effectiveHolder: string | null;
  downgradedOnReconnect: boolean;
  hostReadOnly: boolean;
  takingControl: boolean;
  controlAskStatus: ControlAskStatus;
};

/**
 * Resolves the active security overlay mode:
 * - Suppresses every overlay once leaving or showing a post-session lock receipt so dropping the
 *   WebSocket on close never flashes "Reconnecting" behind the lock confirmation sheet.
 * - Routes computer-locked state into a proper lower-deck / side-panel card instead of floating
 *   over an active-looking trackpad.
 */
export function resolveSecurityOverlayMode(
  input: ResolveSecurityOverlayInput,
): SecurityOverlayMode | null {
  if (input.leaving || input.lockReceipt !== 'not_requested') {
    return null;
  }
  if (input.stoppedReason !== null) {
    return { kind: 'stopped', reason: input.stoppedReason };
  }
  if (!input.hasReadySession) {
    return null;
  }
  if (input.pageDisconnected) {
    return { kind: 'reconnecting' };
  }
  if (input.locked) {
    return { kind: 'locked' };
  }
  if (
    !input.effectiveHasControl &&
    input.effectiveHolder !== null &&
    input.effectiveGranted === 'control'
  ) {
    return {
      kind: 'controlHeld',
      holderName: input.effectiveHolder,
      takingControl: input.takingControl,
    };
  }
  if (input.downgradedOnReconnect) {
    return {
      kind: 'downgraded',
      hostReadOnly: input.hostReadOnly || input.effectiveGranted === 'view',
      takingControl: input.takingControl,
      controlAskStatus: input.controlAskStatus,
    };
  }
  return null;
}
