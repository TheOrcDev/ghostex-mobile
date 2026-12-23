/**
 * Pure entry-point data models and parsers for Remote screen on the Devices, Computer,
 * and Terminal screens.
 * Consumes `/api/remoteScreenSwitch` (`{ action: 'entry' }`) with a lossless fallback synthesizer
 * from legacy `/api/remoteScreenStatus` answers so older gxservers still populate setup steps,
 * readiness, and entry actions cleanly.
 */
import { RemoteScreenMiscCopy } from '../copy/remoteScreen';

export type RemoteScreenSetupStepStatus = 'ready' | 'missing' | 'optional';

export type RemoteScreenSetupStep = {
  id: string;
  title: string;
  detail: string;
  status: RemoteScreenSetupStepStatus;
  required: boolean;
};

export type RemoteScreenApprovalState = 'notRequired' | 'approved' | 'pending' | 'ask';

export type RemoteScreenDeviceApproval = {
  state: RemoteScreenApprovalState;
  approvalId: string | null;
  expiresAtMs: number | null;
  remainingMs: number | null;
};

export type RemoteScreenEntryStatus = {
  computer: string;
  platform: string;
  enabled: boolean;
  helperInstalled: boolean;
  running: boolean;
  locked: boolean;
  ready: boolean;
  canSee: boolean;
  canControl: boolean;
  deviceApproval: RemoteScreenDeviceApproval;
  setupSteps: RemoteScreenSetupStep[];
};

export type RemoteScreenEntrySource = 'entry' | 'status-fallback' | 'none';

export type RemoteScreenEntryKind =
  | 'ready'
  | 'watch_only'
  | 'pending_approval'
  | 'needs_approval'
  | 'locked'
  | 'needs_setup'
  | 'disabled'
  | 'unavailable';

export type RemoteScreenEntryModel = {
  kind: RemoteScreenEntryKind;
  status: RemoteScreenEntryStatus | null;
  canOpenScreen: boolean;
  deviceApproval: RemoteScreenDeviceApproval;
};

export type TerminalScreenEntryButtonMode =
  | 'hidden'
  | 'open'
  | 'return'
  | 'watch_only'
  | 'pending'
  | 'locked'
  | 'setup';

const DEFAULT_APPROVAL: RemoteScreenDeviceApproval = {
  state: 'notRequired',
  approvalId: null,
  expiresAtMs: null,
  remainingMs: null,
};

function readStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function readOptStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readOptNum(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseSetupStepStatus(value: unknown): RemoteScreenSetupStepStatus {
  if (value === 'ready' || value === 'missing' || value === 'optional') return value;
  return 'missing';
}

function parseSetupSteps(value: unknown): RemoteScreenSetupStep[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const rec = entry as Record<string, unknown>;
    const id = readOptStr(rec.id);
    if (id === null) return [];
    return [
      {
        id,
        title: readStr(rec.title, id),
        detail: readStr(rec.detail),
        status: parseSetupStepStatus(rec.status),
        required: rec.required !== false,
      },
    ];
  });
}

function parseApprovalState(value: unknown): RemoteScreenApprovalState {
  if (value === 'notRequired' || value === 'approved' || value === 'pending' || value === 'ask') {
    return value;
  }
  return 'notRequired';
}

function parseDeviceApproval(value: unknown): RemoteScreenDeviceApproval {
  if (typeof value !== 'object' || value === null) return DEFAULT_APPROVAL;
  const rec = value as Record<string, unknown>;
  return {
    state: parseApprovalState(rec.state),
    approvalId: readOptStr(rec.approvalId),
    expiresAtMs: readOptNum(rec.expiresAtMs),
    remainingMs: readOptNum(rec.remainingMs),
  };
}

/**
 * Parses `/api/remoteScreenSwitch` (`action: 'entry'`) or the additive `entry` object nested
 * inside `action: 'status'` / `action: 'quality'`.
 */
export function parseRemoteScreenEntryStatus(raw: unknown): RemoteScreenEntryStatus | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const target =
    typeof obj.entry === 'object' && obj.entry !== null ? (obj.entry as Record<string, unknown>) : obj;

  if (typeof target.enabled !== 'boolean' && !Array.isArray(target.setupSteps)) {
    return null;
  }

  const enabled = target.enabled === true;
  const helperInstalled = target.helperInstalled !== false;
  const locked = target.locked === true;
  const canSee = typeof target.canSee === 'boolean' ? target.canSee : enabled && helperInstalled;
  const canControl = typeof target.canControl === 'boolean' ? target.canControl : canSee;
  const ready = typeof target.ready === 'boolean' ? target.ready : canSee && !locked;

  return {
    computer: readStr(target.computer, readStr(obj.computer)),
    platform: readStr(target.platform),
    enabled,
    helperInstalled,
    running: target.running === true,
    locked,
    ready,
    canSee,
    canControl,
    deviceApproval: parseDeviceApproval(target.deviceApproval),
    setupSteps: parseSetupSteps(target.setupSteps),
  };
}

/**
 * Synthesizes a `RemoteScreenEntryStatus` from a legacy `/api/remoteScreenStatus` response when
 * connected to an older gxserver that predates `remoteScreenSwitch { action: 'entry' }`.
 */
export function synthesizeEntryFromLegacyStatus(
  computerName: string,
  rawStatus: unknown,
): RemoteScreenEntryStatus {
  const rec = (typeof rawStatus === 'object' && rawStatus !== null ? rawStatus : {}) as Record<string, unknown>;
  const enabled = rec.enabled === true;
  const helperInstalled = rec.helperInstalled !== false;
  const running = rec.running === true;
  const locked = rec.locked === true;
  const platform = readStr(rec.platform);
  const perms =
    typeof rec.permissions === 'object' && rec.permissions !== null
      ? (rec.permissions as { screenRecording?: unknown; accessibility?: unknown })
      : null;

  const setupSteps: RemoteScreenSetupStep[] = [
    {
      id: 'helper',
      title: RemoteScreenMiscCopy.stepHelperInstalledTitle,
      detail: helperInstalled
        ? RemoteScreenMiscCopy.stepHelperInstalledReady(computerName)
        : RemoteScreenMiscCopy.stepHelperInstalledMissing(computerName),
      status: helperInstalled ? 'ready' : 'missing',
      required: true,
    },
    {
      id: 'enabled',
      title: RemoteScreenMiscCopy.stepRemoteOnTitle,
      detail: enabled
        ? RemoteScreenMiscCopy.stepRemoteOnReady(computerName)
        : RemoteScreenMiscCopy.stepRemoteOnMissing(computerName),
      status: enabled ? 'ready' : 'missing',
      required: true,
    },
  ];

  let canSeePerm = true;
  let canControlPerm = true;
  if (platform === 'macos' || perms !== null) {
    const screenOk = perms === null || perms.screenRecording !== false;
    const inputOk = perms === null || perms.accessibility !== false;
    canSeePerm = screenOk;
    canControlPerm = inputOk;
    setupSteps.push(
      {
        id: 'screenRecording',
        title: RemoteScreenMiscCopy.stepScreenRecordingTitle,
        detail: screenOk
          ? RemoteScreenMiscCopy.stepScreenRecordingReady(computerName)
          : RemoteScreenMiscCopy.stepScreenRecordingMissing(computerName),
        status: screenOk ? 'ready' : 'missing',
        required: true,
      },
      {
        id: 'accessibility',
        title: RemoteScreenMiscCopy.stepAccessibilityTitle,
        detail: inputOk
          ? RemoteScreenMiscCopy.stepAccessibilityReady(computerName)
          : RemoteScreenMiscCopy.stepAccessibilityMissing(computerName),
        status: inputOk ? 'ready' : 'missing',
        required: false,
      },
    );
  }

  const canSee = helperInstalled && enabled && canSeePerm;
  const canControl = canSee && canControlPerm;
  const hasPendingApproval = Array.isArray(rec.pendingApprovals) && rec.pendingApprovals.length > 0;

  return {
    computer: computerName,
    platform,
    enabled,
    helperInstalled,
    running,
    locked,
    ready: canSee && !locked,
    canSee,
    canControl,
    deviceApproval: hasPendingApproval
      ? { state: 'pending', approvalId: null, expiresAtMs: null, remainingMs: null }
      : DEFAULT_APPROVAL,
    setupSteps,
  };
}

/**
 * Computes live remaining milliseconds for a pending ask-once approval countdown without relying
 * on host/phone clock synchronization when `remainingMs` + `fetchedAtMs` are available.
 */
export function computeApprovalRemainingMs(
  approval: RemoteScreenDeviceApproval,
  nowMs: number,
  fetchedAtMs?: number | null,
): number | null {
  if (approval.state !== 'pending') return null;
  if (approval.remainingMs !== null && typeof fetchedAtMs === 'number' && Number.isFinite(fetchedAtMs)) {
    const elapsed = Math.max(0, nowMs - fetchedAtMs);
    return Math.max(0, approval.remainingMs - elapsed);
  }
  if (approval.expiresAtMs !== null) {
    return Math.max(0, approval.expiresAtMs - nowMs);
  }
  return approval.remainingMs;
}

export function classifyEntryKind(status: RemoteScreenEntryStatus | null): RemoteScreenEntryKind {
  if (status === null) return 'unavailable';
  if (!status.helperInstalled) return 'needs_setup';
  if (!status.enabled) return 'disabled';
  if (!status.canSee) return 'needs_setup';
  if (status.deviceApproval.state === 'pending') return 'pending_approval';
  if (status.locked) return 'locked';
  if (status.deviceApproval.state === 'ask') return 'needs_approval';
  if (!status.canControl) return 'watch_only';
  return 'ready';
}

export function buildRemoteScreenEntryModel(
  status: RemoteScreenEntryStatus | null,
  _source: RemoteScreenEntrySource = 'none',
  _nowMs = 0,
  _fetchedAtMs: number | null = null,
  _fallbackComputer = '',
): RemoteScreenEntryModel {
  if (status === null) {
    return {
      kind: 'unavailable',
      status: null,
      canOpenScreen: false,
      deviceApproval: DEFAULT_APPROVAL,
    };
  }
  return {
    kind: classifyEntryKind(status),
    status,
    canOpenScreen: status.enabled && status.canSee && !status.locked,
    deviceApproval: status.deviceApproval,
  };
}

export type DevicesCardScreenActionKind = 'open' | 'open_locked' | 'setup' | 'hidden';

/** Light fallback check interval while something is still missing on the computer (e.g. macOS permissions). */
export const REMOTE_SCREEN_MISSING_POLL_MS = 4_000;
/** Slower fallback check interval used only while the live state event stream is not open. */
export const REMOTE_SCREEN_UNSTREAMED_POLL_MS = 10_000;

/**
 * Derives the Devices card Remote screen action (`Open screen`, `Open screen` with the locked
 * hint, `Set up screen`, or hidden). A locked computer keeps `Open screen` visible with its
 * locked hint instead of hiding the button without explanation.
 */
export function resolveDevicesCardScreenActionKind(
  model: RemoteScreenEntryModel | undefined,
): DevicesCardScreenActionKind {
  if (model?.status?.enabled !== true) return 'hidden';
  if (model.canOpenScreen) return 'open';
  if (model.kind === 'needs_setup') return 'setup';
  if (model.kind === 'locked' || model.status.locked) return 'open_locked';
  return 'hidden';
}

/**
 * True while something is still missing on the computer (permissions, helper, pending approval,
 * or screen lock) that may clear while the user watches the Devices or Computer page. Once the
 * computer is ready (or Remote screen is off), returns `false` so no poll runs beside the live
 * state event stream.
 */
export function entryNeedsLivePoll(model: RemoteScreenEntryModel | undefined): boolean {
  const status = model?.status;
  if (status === undefined || status === null) return false;
  if (!status.enabled) return false;
  if (!status.helperInstalled || !status.canSee || !status.canControl || status.locked) return true;
  if (status.deviceApproval.state === 'pending') return true;
  return status.setupSteps.some((step) => step.status !== 'ready' && step.id !== 'phoneAllowed');
}

/**
 * Fallback poll interval for one computer while a screen showing its entry is open and visible,
 * or `null` when no timer should run.
 * - While an initial read failed transiently (`failedInitialRead`), retries lightly (`4 s`) until
 *   the first good state arrives instead of leaving `Open screen` hidden.
 * - While something is still missing on the computer (permissions, helper, lock, pending approval),
 *   checks lightly (`4 s`) even when the live event stream is open (direct macOS System Settings
 *   changes do not push a server event while no screen session is running).
 * - When nothing is missing and the live event stream is open, returns `null` (events handle
 *   sharing changes, lock/unlock on modern daemons, and guided permission changes without polling).
 * - If the live event stream is not open, falls back to a light `10 s` check so turning sharing
 *   or permissions off is still noticed while the page stays visible.
 */
export function entryLivePollIntervalMs(
  model: RemoteScreenEntryModel | undefined,
  streamOpen: boolean,
  failedInitialRead = false,
): number | null {
  if (model === undefined || model.status === null) {
    return failedInitialRead ? REMOTE_SCREEN_MISSING_POLL_MS : null;
  }
  if (entryNeedsLivePoll(model)) return REMOTE_SCREEN_MISSING_POLL_MS;
  if (!streamOpen) return REMOTE_SCREEN_UNSTREAMED_POLL_MS;
  return null;
}

/**
 * Derives `RemoteScreenAvailability` (`enabled`, `missing`, `canSee`) from a live
 * `RemoteScreenEntryStatus` so `ComputerPage`'s `Open screen` row stays in lockstep with
 * `SetupStatusCard` without issuing a second status RPC.
 */
export function availabilityFromEntryStatus(status: RemoteScreenEntryStatus): {
  enabled: boolean;
  missing: string | null;
  canSee: boolean;
} {
  const stepById = new Map(status.setupSteps.map((step) => [step.id, step]));
  const isMac =
    status.platform.toLowerCase() === 'macos' ||
    stepById.has('screenRecording') ||
    stepById.has('accessibility');
  if (!isMac) {
    return { enabled: status.enabled, missing: null, canSee: status.canSee };
  }
  const screenStep = stepById.get('screenRecording');
  const accessStep = stepById.get('accessibility');
  const screen = screenStep ? screenStep.status === 'ready' : status.canSee;
  const input = accessStep ? accessStep.status === 'ready' : status.canControl;
  const missing =
    !screen && !input
      ? 'Screen & System Audio Recording and Accessibility'
      : !screen
        ? 'Screen & System Audio Recording'
        : !input
          ? 'Accessibility'
          : null;
  return { enabled: status.enabled, missing, canSee: screen };
}

export type RemoteScreenStateEventKind = 'stateChanged' | 'serverStarted' | 'serverStopping';

/** Classifies a decoded `/api/events` frame relevant to live Remote screen entry state. */
export function parseRemoteScreenStateEvent(raw: unknown): RemoteScreenStateEventKind | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const type = (raw as { type?: unknown }).type;
  if (type === 'remoteScreenStateChanged') return 'stateChanged';
  if (type === 'serverStarted') return 'serverStarted';
  if (type === 'serverStopping') return 'serverStopping';
  return null;
}

/**
 * Derives the Terminal screen header/drawer entry action mode from the computer's
 * entry status and whether this phone already has a running screen session.
 */
export function resolveTerminalEntryButtonMode(
  model: RemoteScreenEntryModel,
  hasActiveLocalSession = false,
): TerminalScreenEntryButtonMode {
  if (hasActiveLocalSession && model.canOpenScreen) return 'return';
  switch (model.kind) {
    case 'unavailable':
    case 'disabled':
      return 'hidden';
    case 'pending_approval':
      return 'pending';
    case 'locked':
      return 'locked';
    case 'needs_setup':
      return 'setup';
    case 'watch_only':
      return 'watch_only';
    case 'ready':
    case 'needs_approval':
      return 'open';
  }
}
