/**
 * Run with `bun test src/remoteScreen/sessionState.test.ts`.
 * Uses ambient `bun test` globals typed for `tsc --noEmit` (matching `src/contract/sessionTagList.test.ts`).
 */
import {
  buildRemoteScreenStartParams,
  DEFAULT_HEARTBEAT_INTERVAL_MS,
  heartbeatIntervalMs,
  interpretLockOutcome,
  parseAccessLevel,
  parseLockStatus,
  parseMicDriver,
  parseMicMode,
  parseNotificationTargetMode,
  parseOptionalAccessLevel,
  parseScope,
  parseStopReason,
  resolveSecurityOverlayMode,
  shouldCoverForAppState,
  shouldRequestLockOnClose,
  type ResolveSecurityOverlayInput,
} from './sessionState';
import { resolveLockReceiptCopy } from './securityCopy';

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

describe('remoteScreen sessionState', () => {
  test('heartbeatIntervalMs clamps to 10s..45s and defaults to 30s', () => {
    expect(heartbeatIntervalMs(null)).toBe(DEFAULT_HEARTBEAT_INTERVAL_MS);
    expect(heartbeatIntervalMs(undefined)).toBe(DEFAULT_HEARTBEAT_INTERVAL_MS);
    expect(heartbeatIntervalMs(0)).toBe(DEFAULT_HEARTBEAT_INTERVAL_MS);
    expect(heartbeatIntervalMs(15)).toBe(10_000);
    expect(heartbeatIntervalMs(90)).toBe(30_000);
    expect(heartbeatIntervalMs(600)).toBe(45_000);
  });

  test('shouldCoverForAppState hides screen on inactive and background states', () => {
    expect(shouldCoverForAppState('active')).toBe(false);
    expect(shouldCoverForAppState('inactive')).toBe(true);
    expect(shouldCoverForAppState('background')).toBe(true);
    expect(shouldCoverForAppState('unknown')).toBe(true);
  });

  test('interpretLockOutcome never reports confirmed_locked without host locked=true', () => {
    expect(interpretLockOutcome({ lockRequested: false, lockStatus: 'notRequested', locked: false })).toBe(
      'not_requested',
    );
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'locked', locked: true })).toBe('confirmed_locked');
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'alreadyLocked', locked: true })).toBe(
      'confirmed_locked',
    );
    // Inconsistent locked=false never overclaims lock confirmation.
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'locked', locked: false })).toBe('lock_unknown');
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'unknown', locked: false })).toBe('lock_unknown');
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'denied', locked: false })).toBe('lock_denied');
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'skipped', locked: false })).toBe('lock_skipped');
    expect(interpretLockOutcome({ lockRequested: true, lockStatus: 'failed', locked: false })).toBe('lock_failed');
  });

  test('wire parsers handle legacy defaults and fail closed on unknown access levels', () => {
    expect(parseAccessLevel(undefined)).toBe('control');
    expect(parseAccessLevel(null)).toBe('control');
    expect(parseAccessLevel('view')).toBe('view');
    expect(parseAccessLevel('control')).toBe('control');
    expect(parseAccessLevel('future-mode')).toBe('view');
    expect(parseOptionalAccessLevel(null)).toBeNull();
    expect(parseOptionalAccessLevel('bogus')).toBe('view');

    expect(parseStopReason('idleTimeout')).toBe('idleTimeout');
    expect(parseStopReason('futureStopReason')).toBe('other');
    expect(parseStopReason(null)).toBeNull();

    expect(parseLockStatus('alreadyLocked')).toBe('alreadyLocked');
    expect(parseLockStatus('futureStatus')).toBe('other');
    expect(parseLockStatus(undefined)).toBe('notRequested');

    expect(parseScope({ kind: 'display', displayId: 1, name: 'Main' })).toEqual({
      kind: 'display',
      displayId: 1,
      name: 'Main',
    });
    expect(parseScope({ kind: 'window', windowId: 42, title: 'Finder', appName: 'Finder' })).toEqual({
      kind: 'window',
      windowId: 42,
      title: 'Finder',
      appName: 'Finder',
    });
    expect(parseScope({ kind: 'futureKind' })).toEqual({ kind: 'unknown' });
    expect(parseScope('display')).toEqual({ kind: 'display', displayId: null, name: null });
    expect(parseScope(null)).toBeNull();

    expect(parseNotificationTargetMode('windowOnly')).toBe('windowOnly');
    expect(parseNotificationTargetMode('fullDisplayZoom')).toBe('fullDisplayZoom');
    expect(parseNotificationTargetMode('other')).toBeNull();

    expect(parseMicMode('ptt')).toBe('ptt');
    expect(parseMicMode('live')).toBe('live');
    expect(parseMicMode('unknown')).toBeNull();
    expect(
      parseMicDriver({
        platform: 'macos',
        backend: 'ghostex-driver',
        ready: true,
        deviceName: 'Ghostex Microphone',
      }),
    ).toEqual({
      platform: 'macos',
      backend: 'ghostex-driver',
      ready: true,
      deviceName: 'Ghostex Microphone',
      installHint: null,
      setupUrl: null,
    });
    expect(parseMicDriver(null)).toBeNull();
  });

  test('resolveLockReceiptCopy stays honest across confirmed, unconfirmed, denied and skipped locks', () => {
    expect(resolveLockReceiptCopy('confirmed_locked', 'MacBook Pro')).toEqual({
      tone: 'confirmed',
      title: 'MacBook Pro is locked',
      body: 'Screen sharing ended. MacBook Pro confirmed it.',
      canRetryLock: false,
    });
    expect(resolveLockReceiptCopy('lock_unknown', 'MacBook Pro')).toEqual({
      tone: 'warning',
      title: 'MacBook Pro may not be locked',
      body: "Screen sharing ended, but MacBook Pro didn't say that it locked. Lock it again, or check it when you can.",
      canRetryLock: true,
    });
    expect(resolveLockReceiptCopy('lock_denied', 'MacBook Pro')).toEqual({
      tone: 'warning',
      title: 'MacBook Pro is not locked',
      body: "This phone may only watch, so it can't lock it.",
      canRetryLock: false,
    });
    expect(resolveLockReceiptCopy('lock_skipped', 'MacBook Pro')).toEqual({
      tone: 'warning',
      title: 'MacBook Pro is not locked',
      body: 'Another device is still watching.',
      canRetryLock: false,
    });
  });

  test('buildRemoteScreenStartParams always sends explicit accessLevel and takeControl on first start', () => {
    expect(buildRemoteScreenStartParams({}, 'Test iPhone', 1920 * 1080)).toEqual({
      maxPixels: 1920 * 1080,
      deviceName: 'Test iPhone',
      waitForApproval: true,
      accessLevel: 'control',
      takeControl: false,
    });
    expect(buildRemoteScreenStartParams({ viewOnly: true }, 'Test iPhone', 1920 * 1080)).toEqual({
      maxPixels: 1920 * 1080,
      deviceName: 'Test iPhone',
      waitForApproval: true,
      accessLevel: 'view',
      takeControl: false,
      viewOnly: true,
    });
    expect(
      buildRemoteScreenStartParams({ accessLevel: 'control', takeControl: true, display: 2 }, 'Test iPhone', 1280 * 720),
    ).toEqual({
      maxPixels: 1280 * 720,
      deviceName: 'Test iPhone',
      waitForApproval: true,
      accessLevel: 'control',
      takeControl: true,
      display: 2,
    });
  });

  test('shouldRequestLockOnClose never requests lock when the session already ended remotely', () => {
    expect(shouldRequestLockOnClose(null, true, true)).toBe(true);
    expect(shouldRequestLockOnClose(null, true, false)).toBe(false);
    expect(shouldRequestLockOnClose(null, false, true)).toBe(false);
    expect(shouldRequestLockOnClose('hostStopped', true, true)).toBe(false);
    expect(shouldRequestLockOnClose('idleTimeout', true, true)).toBe(false);
    expect(shouldRequestLockOnClose('revoked', true, true)).toBe(false);
  });

  test('resolveSecurityOverlayMode hides reconnecting behind lock receipt and moves computer lock to deck', () => {
    const base: ResolveSecurityOverlayInput = {
      leaving: false,
      lockReceipt: 'not_requested',
      stoppedReason: null,
      hasReadySession: true,
      pageDisconnected: false,
      locked: false,
      effectiveHasControl: true,
      effectiveGranted: 'control',
      effectiveHolder: null,
      downgradedOnReconnect: false,
      hostReadOnly: false,
      takingControl: false,
      controlAskStatus: 'idle',
    };

    // Closing or displaying the lock verification sheet suppresses Reconnecting underneath.
    expect(resolveSecurityOverlayMode({ ...base, leaving: true, pageDisconnected: true })).toBeNull();
    expect(
      resolveSecurityOverlayMode({ ...base, lockReceipt: 'confirmed_locked', pageDisconnected: true }),
    ).toBeNull();
    expect(
      resolveSecurityOverlayMode({ ...base, lockReceipt: 'lock_unknown', stoppedReason: 'hostStopped' }),
    ).toBeNull();

    // Computer locked renders the dedicated lower-deck / panel state instead of a floating box.
    expect(resolveSecurityOverlayMode({ ...base, locked: true })).toEqual({ kind: 'locked' });

    // Host stop takes priority over disconnect and lets the person leave cleanly.
    expect(
      resolveSecurityOverlayMode({ ...base, stoppedReason: 'hostStopped', pageDisconnected: true }),
    ).toEqual({ kind: 'stopped', reason: 'hostStopped' });

    // Downgraded view-only session preserves Ask for control feedback status.
    expect(
      resolveSecurityOverlayMode({
        ...base,
        downgradedOnReconnect: true,
        hostReadOnly: true,
        effectiveGranted: 'view',
        effectiveHasControl: false,
        controlAskStatus: 'declined',
      }),
    ).toEqual({
      kind: 'downgraded',
      hostReadOnly: true,
      takingControl: false,
      controlAskStatus: 'declined',
    });
  });
});
