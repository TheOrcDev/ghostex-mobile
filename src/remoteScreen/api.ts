/**
 * Remote screen: this computer's screen on the phone, through its gxserver (`/api/remoteScreenStart`
 * starts the computer's screen helper and answers a viewer path holding a fresh per-viewer ticket
 * and lease id).
 *
 * CDXC:RemoteScreen 2026-11-26 DECISION: the user chose a remote screen built on voxl, kept behind
 * an off-by-default setting (Q5110 to Q5115). The switch is the computer's own `remoteScreenEnabled`:
 * the phone shows Open screen only when that computer advertises `remoteScreen` and
 * `/api/remoteScreenStatus` says it is on, so there is one switch, never a second one on the phone.
 *
 * CDXC:RemoteScreen 2026-11-26 WHY: the phone asks for about 1080p (`maxPixels`). A 4K PC otherwise
 * streams 3840x2160 H.264 (level 5.2), which a phone decodes slowly or not at all; the computer's
 * helper scales its picture down and maps touches back to the full screen.
 */
import { useEffect, useState } from 'react';

import { logAppEvent } from '../app/appLog';
import type { ChatRpcProblem } from '../chat/rust/core-types';
import { chatMachineLink, readRpcProblem } from '../chat/rust/machine-link';
import { RemoteScreenMiscCopy } from '../copy/remoteScreen';
import type { MachineConnectionTarget } from '../machines/credentials';
import { pairingDeviceName } from '../machines/pairing';
import { parseComputerVoiceShortcuts, type ComputerVoiceShortcut } from './mic/micShortcutsModel';
import {
  parseHostDetailsFromStatusRecord,
  type RemoteScreenHostDetails,
} from './hostBridge';
import {
  buildRemoteScreenStartParams,
  parseAccessLevel,
  parseLockStatus,
  parseMicDriver,
  parseMicMode,
  parseNotificationTargetMode,
  parseOptionalAccessLevel,
  parseScope,
  parseStopReason,
  PHONE_MAX_PIXELS,
  SAVE_DATA_MAX_PIXELS,
} from './sessionState';

export {
  buildRemoteScreenStartParams,
  parseAccessLevel,
  parseLockStatus,
  parseMicDriver,
  parseMicMode,
  parseNotificationTargetMode,
  parseOptionalAccessLevel,
  parseScope,
  parseStopReason,
  PHONE_MAX_PIXELS,
  SAVE_DATA_MAX_PIXELS,
};

/** gxserver's capability for the remote screen calls. */
export const REMOTE_SCREEN_CAPABILITY = 'remoteScreen';
const STATUS_TIMEOUT_MS = 15_000;
/**
 * CDXC:RemoteScreen 2026-12-06 WHY: a phone the computer has not allowed yet waits in
 * `/api/remoteScreenStart` for its ask-once prompt (up to 60 s, server/src/remote_screen/approvals.rs),
 * then up to 15 s for the helper's first frame. The request keeps waiting (`waitForApproval` stays on)
 * because an Allow once answer reaches only a request that is still waiting.
 */
const START_TIMEOUT_MS = 80_000;
const DISPLAYS_TIMEOUT_MS = 15_000;
const LOCK_TIMEOUT_MS = 15_000;

export type RemoteScreenAccessLevel = 'view' | 'control';

export type RemoteScreenScope =
  | { kind: 'display'; displayId: number | null; name: string | null }
  | { kind: 'window'; windowId: number; title: string | null; appName: string | null }
  | { kind: 'unknown' };

export type RemoteScreenMicMode = 'ptt' | 'live';

export type RemoteScreenMicDriver = {
  platform: string;
  backend: string;
  ready: boolean;
  driverInstalled?: boolean;
  driverLoaded?: boolean;
  deviceName: string | null;
  installHint: string | null;
  setupUrl: string | null;
};

export type RemoteScreenStopReason =
  | 'hostStopped'
  | 'viewerStopped'
  | 'allViewersLeft'
  | 'idleTimeout'
  | 'revoked'
  | 'sharingDisabled'
  | 'helperExited'
  | 'permissionRevoked'
  | 'other';

export type RemoteScreenLockStatus =
  | 'notRequested'
  | 'locked'
  | 'alreadyLocked'
  | 'unknown'
  | 'failed'
  | 'denied'
  | 'skipped'
  | 'other';

export type RemoteScreenNotificationTargetMode = 'windowOnly' | 'fullDisplayZoom';

export type RemoteScreenStartOptions = {
  accessLevel?: RemoteScreenAccessLevel;
  viewOnly?: boolean;
  takeControl?: boolean;
  leaseId?: string;
  maxPixels?: number;
  display?: string | number;
  windowId?: number;
  lockWindowScope?: boolean;
  waitForApproval?: boolean;
};

/** Server problem code (`server/src/remote_screen/diagnose.rs`) while waiting for Screen Recording. */
export const SCREEN_RECORDING_PROBLEM_CODE = 'remoteScreenNeedsScreenRecording';

/** Remote screen problem from `/api/remoteScreenStart` or `/api/remoteScreenStatus`. */
export type RemoteScreenProblem = ChatRpcProblem & { code?: string | null };

/**
 * CDXC:RemoteScreen 2026-12-17 DECISION: the user asked to always learn why a screen is not
 * connecting, with steps or a text to give an agent on that computer. The computer works it out
 * (server/src/remote_screen/diagnose.rs) and answers a `problem` (title, steps, fixSteps): a failed
 * start shows it in place of the screen, and an open screen that works only in part (watch without
 * control) shows it over the screen. The desktop viewer shows the same (apps/desktop
 * src/app/window/remote_screen/window.rs in the main repo).
 */
export type RemoteScreenStart =
  | {
      kind: 'ready';
      uri: string;
      problem: RemoteScreenProblem | null;
      startedAtMs: number | null;
      leaseId: string | null;
      accessLevel: RemoteScreenAccessLevel;
      grantedAccessLevel: RemoteScreenAccessLevel;
      hasControl: boolean;
      expiresAtMs: number | null;
      idleTimeoutSecs: number | null;
      viewerCount: number;
      controlHolderName: string | null;
      windowId: number | null;
      scope: RemoteScreenScope | null;
      windowScopeLocked: boolean;
      /** Host `switch_offs` epoch active when this lease started (`null` from older gxservers). */
      sharingEpoch?: number | null;
    }
  | { kind: 'failed'; code: string; message: string; problem: RemoteScreenProblem | null };

/** What the computer's `/api/remoteScreenStatus` says, as far as the viewer cares. */
export type RemoteScreenStatus = {
  /** Whether Remote screen is turned on on the computer (additive; undefined on minimal mocks). */
  enabled: boolean;
  /** Monotonic host sharing epoch (`switch_offs` generation), or null from older gxservers. */
  sharingEpoch?: number | null;
  /** Someone sees the screen right now. */
  running: boolean;
  /** The computer's lock screen is up, so the stream shows nothing until it is unlocked. */
  locked: boolean;
  /** True while the running session currently has no active control holder (null when idle or older). */
  viewOnly: boolean | null;
  /** Effective access level of the running stream, or null when idle / older gxserver. */
  accessLevel: RemoteScreenAccessLevel | null;
  controlHolderName: string | null;
  viewerCount: number;
  /** Screen requests that wait on the computer's ask-once prompt (any device's). */
  pendingApprovals: number;
  /** When the running stream started (the start's `startedAtMs`); null while none runs. */
  startedAtMs: number | null;
  /**
   * What works only in part on the running stream now (the first one), or null when nothing
   * does; `undefined` from a computer that doesn't say. CDXC:RemoteScreen 2026-12-18 in the main
   * repo's server/src/remote_screen/watch.rs: the computer takes the Accessibility problem off once
   * it is allowed, and the open screen drops its notice.
   */
  problem: RemoteScreenProblem | null | undefined;
  clipboardEnabled: boolean;
  micEnabled: boolean;
  /** True while the host muted the phone microphone for this sharing session only. */
  micMuted: boolean;
  micActive: boolean;
  micMode: RemoteScreenMicMode | null;
  micDriver: RemoteScreenMicDriver | null;
  /** The computer's voice app shortcuts (`voiceShortcuts`); `null` from a computer that doesn't say. */
  voiceShortcuts: ComputerVoiceShortcut[] | null;
  lockOnEndEnabled: boolean;
  idleTimeoutSecs: number | null;
  /** A silent controlling viewer's held keys and button are let go within this; null from an older computer. */
  inputReleaseAfterMs: number | null;
  /** Keep the screen from locking is on at the computer; null from an older computer. */
  keepsScreenUnlocked: boolean | null;
  /** The computer's macOS version (`27.3`); null elsewhere or from an older computer. */
  macosVersion: string | null;
  lastStopReason: RemoteScreenStopReason | null;
  scope: RemoteScreenScope | null;
  windowId: number | null;
  windowScopeLocked: boolean;
  notificationTargetMode: RemoteScreenNotificationTargetMode | null;
  /** Parsed static and dynamic host metadata from the same `/api/remoteScreenStatus` answer. */
  hostDetails: RemoteScreenHostDetails;
};

export type RemoteScreenLeaveResult = {
  stopped: boolean;
  left: boolean;
  remainingViewers: number;
  lockRequested: boolean;
  lockStatus: RemoteScreenLockStatus;
  locked: boolean;
  lockError: string | null;
};

export type RemoteScreenHeartbeatResult =
  | {
      kind: 'ok';
      leaseId: string;
      accessLevel: RemoteScreenAccessLevel;
      grantedAccessLevel: RemoteScreenAccessLevel;
      hasControl: boolean;
      viewOnly: boolean;
      expiresAtMs: number | null;
      idleTimeoutSecs: number | null;
      locked: boolean;
      viewerCount: number;
      controlHolderName: string | null;
      windowId: number | null;
      scope: RemoteScreenScope | null;
      windowScopeLocked: boolean;
      sharingEpoch?: number | null;
    }
  | { kind: 'ended'; code: string; message: string }
  | { kind: 'unreachable'; code: string; message: string };

export type RemoteScreenControlAction = 'acquire' | 'release' | 'status';

export type RemoteScreenControlResult =
  | {
      kind: 'ok';
      leaseId: string;
      accessLevel: RemoteScreenAccessLevel;
      grantedAccessLevel: RemoteScreenAccessLevel;
      hasControl: boolean;
      viewOnly: boolean;
      changed: boolean;
      controlHolderName: string | null;
      windowId: number | null;
      scope: RemoteScreenScope | null;
      windowScopeLocked: boolean;
      sharingEpoch?: number | null;
    }
  | { kind: 'viewOnly'; message: string }
  | { kind: 'heldByOther'; holderName: string | null; message: string }
  | { kind: 'ended'; code: string; message: string }
  | { kind: 'failed'; code: string; message: string };

export type RemoteScreenLockResult = {
  lockStatus: RemoteScreenLockStatus;
  locked: boolean;
  lockError: string | null;
};

function readOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readOptionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readRemoteScreenProblem(value: Record<string, unknown>): RemoteScreenProblem | null {
  const base = readRpcProblem(value);
  if (base === null) return null;
  const code = readOptionalString(value.code);
  return code !== null ? { ...base, code } : base;
}

/** The first problem that still lets the screen show (watch without control) of a `problems` list. */
function readPartialProblem(value: unknown): RemoteScreenProblem | null {
  if (!Array.isArray(value)) return null;
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (record.blocking === true) continue;
    const problem = readRemoteScreenProblem(record);
    if (problem !== null) return problem;
  }
  return null;
}

export type RemoteScreenDisplay = { id: number; name: string };
export type RemoteScreenDisplays = { selected: number | null; available: RemoteScreenDisplay[] };

/**
 * Whether Remote screen is on there, and what that Mac still has to allow first: a newer computer
 * answers `permissions` (GhostexScreen's Screen Recording and Accessibility, macOS only; CDXC:RemoteScreen
 * 2026-12-17 in the main repo's server/src/remote_screen/permissions.rs).
 */
export type RemoteScreenAvailability = { enabled: boolean; missing: string | null; canSee: boolean };

const UNAVAILABLE: RemoteScreenAvailability = { enabled: false, missing: null, canSee: true };

export async function readRemoteScreenAvailability(
  machine: MachineConnectionTarget,
): Promise<RemoteScreenAvailability> {
  const link = chatMachineLink(machine);
  if ((await link.route()) !== 'socket') return UNAVAILABLE;
  if (link.capabilities()?.includes(REMOTE_SCREEN_CAPABILITY) !== true) return UNAVAILABLE;
  const answer = await link.rpc('remoteScreenStatus', {}, STATUS_TIMEOUT_MS);
  if (answer.error !== null) return UNAVAILABLE;
  const result = (answer.result ?? {}) as { enabled?: unknown; permissions?: unknown };
  const permissions = (result.permissions ?? null) as { screenRecording?: unknown; accessibility?: unknown } | null;
  const screen = permissions === null || permissions.screenRecording !== false;
  const input = permissions === null || permissions.accessibility !== false;
  const missing =
    !screen && !input
      ? 'Screen & System Audio Recording and Accessibility'
      : !screen
        ? 'Screen & System Audio Recording'
        : !input
          ? 'Accessibility'
          : null;
  return { enabled: result.enabled === true, missing, canSee: screen };
}

export async function readRemoteScreenEnabled(machine: MachineConnectionTarget): Promise<boolean> {
  return (await readRemoteScreenAvailability(machine)).enabled;
}

/** `readRemoteScreenAvailability` for a page: off until it answers. */
export function useRemoteScreenAvailability(machine: MachineConnectionTarget | null): RemoteScreenAvailability {
  const [availability, setAvailability] = useState<RemoteScreenAvailability>(UNAVAILABLE);
  const machineId = machine?.id ?? null;
  useEffect(() => {
    if (machine === null) return;
    let live = true;
    void readRemoteScreenAvailability(machine).then((value) => {
      if (live) setAvailability(value);
    });
    return () => {
      live = false;
    };
    // The machine record changes identity on every store write; its id is what matters here.
  }, [machineId]);
  return availability;
}

/** `readRemoteScreenEnabled` for a page: false until it answers. */
export function useRemoteScreenEnabled(machine: MachineConnectionTarget | null): boolean {
  return useRemoteScreenAvailability(machine).enabled;
}

/** Starts (or joins) the computer's screen at phone size and answers the viewer's address and lease. */
export async function startRemoteScreen(
  machine: MachineConnectionTarget,
  options: RemoteScreenStartOptions = {},
): Promise<RemoteScreenStart> {
  const link = chatMachineLink(machine);
  const gxserver = await link.gxserverLink();
  if (gxserver === null) return { kind: 'failed', code: 'unreachable', message: '', problem: null };
  const params = buildRemoteScreenStartParams(options, pairingDeviceName(), PHONE_MAX_PIXELS);

  const answer = await link.rpc('remoteScreenStart', params, START_TIMEOUT_MS);
  if (answer.error !== null) {
    const code = answer.error.code ?? 'failed';
    logAppEvent(`Remote screen did not open: ${code}: ${answer.error.message}`);
    return { kind: 'failed', code, message: answer.error.message, problem: answer.error.problem ?? null };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  const path = result.path;
  if (typeof path !== 'string' || !path.startsWith('/api/remoteScreen/')) {
    return { kind: 'failed', code: 'badAnswer', message: '', problem: null };
  }
  const first = Array.isArray(result.problems) ? (result.problems[0] as unknown) : null;
  const problem =
    typeof first === 'object' && first !== null ? readRemoteScreenProblem(first as Record<string, unknown>) : null;
  if (problem !== null) logAppEvent(`Remote screen opened in part: ${problem.title}`);
  const startedAtMs = readOptionalNumber(result.startedAtMs);
  const viewOnlyFallback: RemoteScreenAccessLevel = result.viewOnly === true ? 'view' : 'control';
  const accessLevel = parseAccessLevel(result.accessLevel, viewOnlyFallback);
  const grantedAccessLevel = parseAccessLevel(result.grantedAccessLevel, accessLevel);
  const hasControl = typeof result.hasControl === 'boolean' ? result.hasControl : accessLevel === 'control';
  return {
    kind: 'ready',
    uri: `http://127.0.0.1:${gxserver.localPort}${path}`,
    problem,
    startedAtMs,
    leaseId: readOptionalString(result.leaseId),
    accessLevel,
    grantedAccessLevel,
    hasControl,
    expiresAtMs: readOptionalNumber(result.expiresAtMs),
    idleTimeoutSecs: readOptionalNumber(result.idleTimeoutSecs),
    viewerCount: readOptionalNumber(result.viewerCount) ?? 1,
    controlHolderName: readOptionalString(result.controlHolderName),
    windowId: readOptionalNumber(result.windowId),
    scope: parseScope(result.scope),
    windowScopeLocked: result.windowScopeLocked === true,
    sharingEpoch: readOptionalNumber(result.sharingEpoch),
  };
}

/**
 * Leaves this phone's own viewer lease without disrupting other viewers, optionally locking the
 * computer once confirmed by `is_screen_locked()`. Falls back cleanly to `/api/remoteScreenStop`
 * when talking to an older gxserver (never claiming the computer locked when unsupported).
 */
export async function leaveRemoteScreen(
  machine: MachineConnectionTarget,
  options: { leaseId?: string | null; lock?: boolean } = {},
): Promise<RemoteScreenLeaveResult> {
  const link = chatMachineLink(machine);
  const params: Record<string, unknown> = {};
  if (typeof options.leaseId === 'string' && options.leaseId.length > 0) params.leaseId = options.leaseId;
  if (options.lock === true) params.lock = true;
  const answer = await link.rpc('remoteScreenLeave', params, options.lock ? LOCK_TIMEOUT_MS : STATUS_TIMEOUT_MS);
  if (answer.error !== null) {
    const code = answer.error.code ?? '';
    const olderServer = code === 'notFound' || code === 'unknownEndpoint' || code === '';
    if (olderServer) {
      await link.rpc('remoteScreenStop', {}, STATUS_TIMEOUT_MS);
      return {
        stopped: true,
        left: true,
        remainingViewers: 0,
        lockRequested: options.lock === true,
        lockStatus: options.lock === true ? 'failed' : 'notRequested',
        locked: false,
        lockError: options.lock === true ? RemoteScreenMiscCopy.updateToLockOnEnd : null,
      };
    }
    return {
      stopped: false,
      left: false,
      remainingViewers: 0,
      lockRequested: options.lock === true,
      lockStatus: options.lock === true ? 'failed' : 'notRequested',
      locked: false,
      lockError: options.lock === true ? answer.error.message : null,
    };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  return {
    stopped: result.stopped === true,
    left: result.left === true,
    remainingViewers: readOptionalNumber(result.remainingViewers) ?? 0,
    lockRequested: result.lockRequested === true || options.lock === true,
    lockStatus: parseLockStatus(result.lockStatus, options.lock === true ? 'unknown' : 'notRequested'),
    locked: result.locked === true,
    lockError: readOptionalString(result.lockError),
  };
}

/** Ends the phone's screen session (legacy alias; on newer servers only leaves this device's lease). */
export async function stopRemoteScreen(machine: MachineConnectionTarget): Promise<void> {
  await chatMachineLink(machine).rpc('remoteScreenStop', {}, STATUS_TIMEOUT_MS);
}

/** Renews this viewer's lease and returns updated control and lock state. */
export async function heartbeatRemoteScreen(
  machine: MachineConnectionTarget,
  options: { leaseId?: string | null; sharingEpoch?: number | null } = {},
): Promise<RemoteScreenHeartbeatResult> {
  const params: Record<string, unknown> = {};
  if (typeof options.leaseId === 'string' && options.leaseId.length > 0) params.leaseId = options.leaseId;
  if (typeof options.sharingEpoch === 'number' && Number.isInteger(options.sharingEpoch) && options.sharingEpoch >= 0) {
    params.sharingEpoch = options.sharingEpoch;
  }
  const answer = await chatMachineLink(machine).rpc('remoteScreenHeartbeat', params, STATUS_TIMEOUT_MS);
  if (answer.error !== null) {
    const code = answer.error.code ?? 'failed';
    if (code === 'notFound' || code === 'remoteScreenOff' || code === 'forbidden') {
      return { kind: 'ended', code, message: answer.error.message };
    }
    return { kind: 'unreachable', code, message: answer.error.message };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  const accessLevel = parseAccessLevel(result.accessLevel, 'view');
  return {
    kind: 'ok',
    leaseId: readOptionalString(result.leaseId) ?? options.leaseId ?? '',
    accessLevel,
    grantedAccessLevel: parseAccessLevel(result.grantedAccessLevel, accessLevel),
    hasControl: result.hasControl === true,
    viewOnly: result.viewOnly === true || result.hasControl !== true,
    expiresAtMs: readOptionalNumber(result.expiresAtMs),
    idleTimeoutSecs: readOptionalNumber(result.idleTimeoutSecs),
    locked: result.locked === true,
    viewerCount: readOptionalNumber(result.viewerCount) ?? 1,
    controlHolderName: readOptionalString(result.controlHolderName),
    windowId: readOptionalNumber(result.windowId),
    scope: parseScope(result.scope),
    windowScopeLocked: result.windowScopeLocked === true,
    sharingEpoch: readOptionalNumber(result.sharingEpoch),
  };
}

/** Acquires, releases, or queries the exclusive server-side control lease. */
export async function controlRemoteScreen(
  machine: MachineConnectionTarget,
  options: {
    action: RemoteScreenControlAction;
    leaseId?: string | null;
    takeControl?: boolean;
    sharingEpoch?: number | null;
  },
): Promise<RemoteScreenControlResult> {
  const params: Record<string, unknown> = { action: options.action };
  if (typeof options.leaseId === 'string' && options.leaseId.length > 0) params.leaseId = options.leaseId;
  if (options.takeControl === true) params.takeControl = true;
  if (typeof options.sharingEpoch === 'number' && Number.isInteger(options.sharingEpoch) && options.sharingEpoch >= 0) {
    params.sharingEpoch = options.sharingEpoch;
  }
  const answer = await chatMachineLink(machine).rpc('remoteScreenControl', params, STATUS_TIMEOUT_MS);
  if (answer.error !== null) {
    const code = answer.error.code ?? 'failed';
    if (code === 'remoteScreenViewOnly') {
      return { kind: 'viewOnly', message: answer.error.message };
    }
    if (code === 'remoteScreenControlHeld') {
      return {
        kind: 'heldByOther',
        holderName: null,
        message: answer.error.message,
      };
    }
    if (code === 'notFound' || code === 'remoteScreenOff') {
      return { kind: 'ended', code, message: answer.error.message };
    }
    return { kind: 'failed', code, message: answer.error.message };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  const accessLevel = parseAccessLevel(result.accessLevel, 'view');
  return {
    kind: 'ok',
    leaseId: readOptionalString(result.leaseId) ?? options.leaseId ?? '',
    accessLevel,
    grantedAccessLevel: parseAccessLevel(result.grantedAccessLevel, accessLevel),
    hasControl: result.hasControl === true,
    viewOnly: result.viewOnly === true || result.hasControl !== true,
    changed: result.changed === true,
    controlHolderName: readOptionalString(result.controlHolderName),
    windowId: readOptionalNumber(result.windowId),
    scope: parseScope(result.scope),
    windowScopeLocked: result.windowScopeLocked === true,
    sharingEpoch: readOptionalNumber(result.sharingEpoch),
  };
}

/** Locks the computer directly and waits for host `is_screen_locked()` verification. */
export async function lockRemoteScreen(
  machine: MachineConnectionTarget,
  options: { sharingEpoch?: number | null } = {},
): Promise<RemoteScreenLockResult> {
  const params: Record<string, unknown> = {};
  if (typeof options.sharingEpoch === 'number' && Number.isInteger(options.sharingEpoch) && options.sharingEpoch >= 0) {
    params.sharingEpoch = options.sharingEpoch;
  }
  const answer = await chatMachineLink(machine).rpc('remoteScreenLock', params, LOCK_TIMEOUT_MS);
  if (answer.error !== null) {
    const code = answer.error.code ?? 'failed';
    const lockStatus: RemoteScreenLockStatus =
      code === 'remoteScreenViewOnly' || code === 'remoteScreenOff' || code === 'forbidden' ? 'denied' : 'failed';
    return { lockStatus, locked: false, lockError: answer.error.message };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  return {
    lockStatus: parseLockStatus(result.lockStatus, 'unknown'),
    locked: result.locked === true,
    lockError: readOptionalString(result.lockError),
  };
}

/** Parses `/api/remoteScreenStatus` JSON into [`RemoteScreenStatus`] (tolerates older gxservers). */
export function parseRemoteScreenStatus(raw: unknown): RemoteScreenStatus {
  const result = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const viewerListLen = Array.isArray(result.viewers) ? result.viewers.length : 0;
  return {
    enabled: result.enabled === true,
    sharingEpoch: readOptionalNumber(result.sharingEpoch),
    running: result.running === true,
    locked: result.locked === true,
    viewOnly: typeof result.viewOnly === 'boolean' ? result.viewOnly : null,
    accessLevel: parseOptionalAccessLevel(result.accessLevel),
    controlHolderName: readOptionalString(result.controlHolderName),
    viewerCount: readOptionalNumber(result.viewerCount) ?? viewerListLen,
    pendingApprovals: Array.isArray(result.pendingApprovals) ? result.pendingApprovals.length : 0,
    startedAtMs: readOptionalNumber(result.startedAtMs),
    problem: Array.isArray(result.problems) ? readPartialProblem(result.problems) : undefined,
    clipboardEnabled: result.clipboardEnabled === true,
    micEnabled: result.micEnabled === true,
    micMuted: result.micMuted === true || result.micMutedForSession === true,
    micActive: result.micActive === true,
    micMode: parseMicMode(result.micMode),
    micDriver: parseMicDriver(result.micDriver),
    voiceShortcuts: parseComputerVoiceShortcuts(result.voiceShortcuts),
    lockOnEndEnabled: result.lockOnEndEnabled === true,
    idleTimeoutSecs: readOptionalNumber(result.idleTimeoutSecs),
    inputReleaseAfterMs: readOptionalNumber(result.inputReleaseAfterMs),
    keepsScreenUnlocked: typeof result.keepsScreenUnlocked === 'boolean' ? result.keepsScreenUnlocked : null,
    macosVersion: readOptionalString(result.macosVersion),
    lastStopReason: parseStopReason(result.lastStopReason),
    scope: parseScope(result.scope),
    windowId: readOptionalNumber(result.windowId),
    windowScopeLocked: result.windowScopeLocked === true,
    notificationTargetMode: parseNotificationTargetMode(result.notificationTargetMode),
    hostDetails: parseHostDetailsFromStatusRecord(result),
  };
}

/** The computer's screen status, `null` when it doesn't answer (an older computer answers no `locked`). */
export async function readRemoteScreenStatus(machine: MachineConnectionTarget): Promise<RemoteScreenStatus | null> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenStatus', {}, STATUS_TIMEOUT_MS);
  if (answer.error !== null) return null;
  return parseRemoteScreenStatus(answer.result);
}

function readDisplays(value: unknown): RemoteScreenDisplays {
  const result = (value ?? {}) as { selected?: unknown; available?: unknown };
  const available = Array.isArray(result.available)
    ? result.available.flatMap((entry: unknown) => {
        const display = (entry ?? {}) as { id?: unknown; name?: unknown };
        if (typeof display.id !== 'number' || !Number.isInteger(display.id) || display.id < 0) return [];
        return [{ id: display.id, name: typeof display.name === 'string' ? display.name : '' }];
      })
    : [];
  return { selected: typeof result.selected === 'number' ? result.selected : null, available };
}

/** The computer's displays while its screen is open; empty when it can't say (one display, or an older computer). */
export async function listRemoteScreenDisplays(machine: MachineConnectionTarget): Promise<RemoteScreenDisplays> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenDisplays', {}, DISPLAYS_TIMEOUT_MS);
  if (answer.error !== null) return { selected: null, available: [] };
  return readDisplays(answer.result);
}

/** Shows display `id` to every viewer; `false` when the computer refused. */
export async function switchRemoteScreenDisplay(machine: MachineConnectionTarget, id: number): Promise<boolean> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenDisplays', { id }, DISPLAYS_TIMEOUT_MS);
  return answer.error === null;
}
