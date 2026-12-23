/**
 * Additive `screenTarget` contract and `ghostex://remote-screen` routing helpers for
 * waiting-window notifications.
 *
 * By default (`mode: 'windowOnly'`), tapping a waiting-window notification opens only that
 * waiting window's fresh snapshot (the rest of the computer stays hidden). Full-screen zoomed
 * framing (`mode: 'fullDisplayZoom'`) is an explicit host setting, never the default.
 *
 * Kept free of React Native so it is testable under `bun test`.
 */

export type NotificationTargetMode = 'windowOnly' | 'fullDisplayZoom';

export type ScreenTargetReason = 'waitingWindow' | 'approval' | 'needsInput';

/** Full authenticated screenTarget attached to notification feed rows by gxserver. */
export type ScreenTarget = {
  reason: ScreenTargetReason;
  windowId?: number;
  displayId?: number;
  appName?: string;
  bundleId?: string;
  pid?: number;
  verified: boolean;
  mode?: NotificationTargetMode;
  hasTypedApproval?: boolean;
};

/** Privacy-safe subset carried in Expo push `data.screenTarget` (never titles, pixels, or secrets). */
export type PushScreenTarget = {
  reason: ScreenTargetReason;
  windowId?: number;
  displayId?: number;
  appName?: string;
  mode?: NotificationTargetMode;
  hasTypedApproval?: boolean;
};

/** Parsed target carried by a `ghostex://remote-screen?...` deep link. */
export type RemoteScreenLink = {
  machineId: string;
  windowId?: number;
  displayId?: number;
  projectId?: string;
  sessionId?: string;
  notificationId?: string;
  appName?: string;
  bundleId?: string;
  pid?: number;
  mode: NotificationTargetMode;
  reason?: ScreenTargetReason;
  hasTypedApproval?: boolean;
};

const REMOTE_SCREEN_LINK = 'ghostex://remote-screen';
const MAX_APP_NAME_CHARS = 64;
const MAX_BUNDLE_ID_CHARS = 128;
const BUNDLE_ID_RE = /^[A-Za-z0-9._-]+$/;

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return undefined;
  return value;
}

function nonNegInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return undefined;
  return value;
}

function parsePositiveIntString(raw: string | null): number | undefined {
  if (raw === null || !/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function parseNonNegIntString(raw: string | null): number | undefined {
  if (raw === null || !/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

export function parseNotificationTargetMode(value: unknown): NotificationTargetMode | undefined {
  if (value === 'windowOnly') return 'windowOnly';
  if (value === 'fullDisplayZoom') return 'fullDisplayZoom';
  return undefined;
}

function parseReason(value: unknown): ScreenTargetReason | undefined {
  if (value === 'waitingWindow' || value === 'approval' || value === 'needsInput') return value;
  return undefined;
}

function cleanAppName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (cleaned.length === 0) return undefined;
  return cleaned.length <= MAX_APP_NAME_CHARS ? cleaned : cleaned.slice(0, MAX_APP_NAME_CHARS);
}

function cleanBundleId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_BUNDLE_ID_CHARS || !BUNDLE_ID_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

/** Parses `data.screenTarget` from an Expo push payload, returning undefined if absent or invalid. */
export function parsePushScreenTarget(value: unknown): PushScreenTarget | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const reason = parseReason(raw.reason);
  if (reason === undefined) return undefined;
  const windowId = positiveInt(raw.windowId);
  const displayId = nonNegInt(raw.displayId);
  const appName = cleanAppName(raw.appName);
  const mode = parseNotificationTargetMode(raw.mode);
  const hasTypedApproval = raw.hasTypedApproval === true;
  return {
    reason,
    ...(windowId !== undefined ? { windowId } : {}),
    ...(displayId !== undefined ? { displayId } : {}),
    ...(appName !== undefined ? { appName } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(hasTypedApproval ? { hasTypedApproval: true } : {}),
  };
}

/** Parses `item.screenTarget` from an authenticated notification feed row. */
export function parseScreenTarget(value: unknown): ScreenTarget | undefined {
  const base = parsePushScreenTarget(value);
  if (base === undefined) return undefined;
  const raw = value as Record<string, unknown>;
  const bundleId = cleanBundleId(raw.bundleId);
  const pid = positiveInt(raw.pid);
  const verified = raw.verified === true && base.windowId !== undefined;
  return {
    ...base,
    ...(bundleId !== undefined ? { bundleId } : {}),
    ...(pid !== undefined ? { pid } : {}),
    verified,
  };
}

/**
 * Whether tapping a notification carrying `target` should land on the waiting-window snapshot
 * viewer instead of the ordinary chat/terminal view.
 *
 * Only notifications pointing at a waiting desktop window (`reason === 'waitingWindow'` or an
 * explicit `windowId`) route to RemoteScreenSnapshot; ordinary chat notifications keep opening
 * their chat/terminal directly.
 */
export function shouldRouteTapToRemoteScreen(
  target: Pick<ScreenTarget, 'reason' | 'windowId'> | undefined,
): boolean {
  if (target === undefined) return false;
  return target.reason === 'waitingWindow' || target.windowId !== undefined;
}

/** Builds a `ghostex://remote-screen?...` deep link for a waiting window / snapshot view. */
export function remoteScreenDeepLink(params: {
  machineId: string;
  windowId?: number;
  displayId?: number;
  projectId?: string;
  sessionId?: string;
  notificationId?: string;
  appName?: string;
  bundleId?: string;
  pid?: number;
  mode?: NotificationTargetMode;
  reason?: ScreenTargetReason;
  hasTypedApproval?: boolean;
}): string {
  const mode: NotificationTargetMode = params.mode ?? 'windowOnly';
  const query: string[] = [
    `machineId=${encodeURIComponent(params.machineId)}`,
    `mode=${encodeURIComponent(mode)}`,
  ];
  if (params.windowId !== undefined && params.windowId > 0) query.push(`windowId=${params.windowId}`);
  if (params.displayId !== undefined && params.displayId >= 0) query.push(`displayId=${params.displayId}`);
  if (params.projectId !== undefined && params.projectId.length > 0) {
    query.push(`projectId=${encodeURIComponent(params.projectId)}`);
  }
  if (params.sessionId !== undefined && params.sessionId.length > 0) {
    query.push(`sessionId=${encodeURIComponent(params.sessionId)}`);
  }
  if (params.notificationId !== undefined && params.notificationId.length > 0) {
    query.push(`notificationId=${encodeURIComponent(params.notificationId)}`);
  }
  if (params.appName !== undefined && params.appName.length > 0) {
    query.push(`appName=${encodeURIComponent(params.appName)}`);
  }
  if (params.bundleId !== undefined && params.bundleId.length > 0) {
    query.push(`bundleId=${encodeURIComponent(params.bundleId)}`);
  }
  if (params.pid !== undefined && params.pid > 0) query.push(`pid=${params.pid}`);
  if (params.reason !== undefined) query.push(`reason=${encodeURIComponent(params.reason)}`);
  if (params.hasTypedApproval === true) query.push('hasTypedApproval=1');
  return `${REMOTE_SCREEN_LINK}?${query.join('&')}`;
}

function queryParam(url: string, name: string): string | null {
  const match = new RegExp(`[?&]${name}=([^&#]*)`).exec(url);
  if (match === null) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** Whether `url` uses the `ghostex://remote-screen` scheme/host (with or without `machineId`). */
export function isRemoteScreenLink(url: string): boolean {
  return (
    url === REMOTE_SCREEN_LINK ||
    url.startsWith(`${REMOTE_SCREEN_LINK}?`) ||
    url.startsWith(`${REMOTE_SCREEN_LINK}/`)
  );
}

type RemoteScreenLinkParams = Omit<RemoteScreenLink, 'machineId'>;

function parseRemoteScreenParams(url: string): RemoteScreenLinkParams {
  const windowId = parsePositiveIntString(queryParam(url, 'windowId'));
  const displayId = parseNonNegIntString(queryParam(url, 'displayId'));
  const projectId = queryParam(url, 'projectId') ?? undefined;
  const sessionId = queryParam(url, 'sessionId') ?? undefined;
  const notificationId = queryParam(url, 'notificationId') ?? undefined;
  const appName = cleanAppName(queryParam(url, 'appName'));
  const bundleId = cleanBundleId(queryParam(url, 'bundleId'));
  const pid = parsePositiveIntString(queryParam(url, 'pid'));
  const mode = parseNotificationTargetMode(queryParam(url, 'mode')) ?? 'windowOnly';
  const reason = parseReason(queryParam(url, 'reason'));
  const hasTypedApproval = queryParam(url, 'hasTypedApproval') === '1';
  return {
    mode,
    ...(windowId !== undefined ? { windowId } : {}),
    ...(displayId !== undefined ? { displayId } : {}),
    ...(projectId !== undefined && projectId.length > 0 ? { projectId } : {}),
    ...(sessionId !== undefined && sessionId.length > 0 ? { sessionId } : {}),
    ...(notificationId !== undefined && notificationId.length > 0 ? { notificationId } : {}),
    ...(appName !== undefined ? { appName } : {}),
    ...(bundleId !== undefined ? { bundleId } : {}),
    ...(pid !== undefined ? { pid } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(hasTypedApproval ? { hasTypedApproval: true } : {}),
  };
}

/** Parses `ghostex://remote-screen?...`, defaulting mode to `'windowOnly'` when omitted. */
export function parseRemoteScreenLink(url: string): RemoteScreenLink | null {
  if (!isRemoteScreenLink(url)) return null;
  const machineId = queryParam(url, 'machineId') ?? '';
  if (machineId.length === 0) return null;
  return {
    machineId,
    ...parseRemoteScreenParams(url),
  };
}

/**
 * Resolves the `ghostex://remote-screen` URL for a tapped notification if it targets a waiting
 * desktop window, or `null` when the notification should keep opening its session/chat.
 */
export function resolveNotificationScreenTargetUrl(input: {
  machineId: string;
  sessionId?: string;
  projectId?: string;
  notificationId?: string;
  screenTarget?: PushScreenTarget | ScreenTarget;
}): string | null {
  const target = input.screenTarget;
  if (!shouldRouteTapToRemoteScreen(target) || target === undefined) return null;
  const full = target as Partial<ScreenTarget>;
  return remoteScreenDeepLink({
    machineId: input.machineId,
    windowId: target.windowId,
    // Never carry a bare displayId when no waiting window is identified.
    displayId: target.windowId !== undefined ? target.displayId : undefined,
    projectId: input.projectId,
    sessionId: input.sessionId,
    notificationId: input.notificationId,
    appName: target.appName,
    bundleId: full.bundleId,
    pid: full.pid,
    mode: target.mode ?? 'windowOnly',
    reason: target.reason,
    hasTypedApproval: target.hasTypedApproval,
  });
}

export type TappedNotificationScreenTargetInput = {
  /** The computer that sent this notification (CDXC:Security 2026-12-05: never overridden by `url`). */
  machineId: string;
  sessionId?: string;
  notificationId?: string;
  url?: string;
  screenTarget?: PushScreenTarget | ScreenTarget;
  /** Matching cached attention feed row for `(machineId, notificationId)`, if already loaded. */
  cachedRow?: {
    projectId?: string;
    screenTarget?: ScreenTarget;
  };
};

/**
 * Resolves the `ghostex://remote-screen` URL for a tapped notification (`openTapped` in
 * `notifications/feedStore.ts`), enforcing `CDXC:Security 2026-12-05`:
 * - Always binds `machineId` to the computer that pushed or posted the notification, never to
 *   a `machineId` carried inside `data.url`.
 * - Drops any `displayId` when `windowId` is absent and refuses bare display-only links.
 * - When the authenticated feed already holds the row for `notificationId`, enriches `pid`,
 *   `bundleId` and `projectId` from `cachedRow.screenTarget`, or returns `null` (so the tap
 *   opens the chat directly) if the server has already cleared that row's waiting window.
 */
export function resolveTappedNotificationScreenTarget(
  input: TappedNotificationScreenTargetInput,
): string | null {
  const remoteUrl =
    typeof input.url === 'string' && isRemoteScreenLink(input.url) ? parseRemoteScreenParams(input.url) : null;

  if (input.cachedRow !== undefined) {
    const liveTarget = input.cachedRow.screenTarget;
    if (!shouldRouteTapToRemoteScreen(liveTarget) || liveTarget === undefined) {
      return null;
    }
    return resolveNotificationScreenTargetUrl({
      machineId: input.machineId,
      sessionId: input.sessionId ?? remoteUrl?.sessionId,
      projectId: input.cachedRow.projectId ?? remoteUrl?.projectId,
      notificationId: input.notificationId ?? remoteUrl?.notificationId,
      screenTarget: liveTarget,
    });
  }

  if (remoteUrl !== null) {
    if (remoteUrl.windowId === undefined && remoteUrl.reason !== 'waitingWindow') {
      return null;
    }
    return remoteScreenDeepLink({
      machineId: input.machineId,
      windowId: remoteUrl.windowId,
      displayId: remoteUrl.windowId !== undefined ? remoteUrl.displayId : undefined,
      projectId: remoteUrl.projectId,
      sessionId: input.sessionId ?? remoteUrl.sessionId,
      notificationId: input.notificationId ?? remoteUrl.notificationId,
      appName: remoteUrl.appName,
      bundleId: remoteUrl.bundleId,
      pid: remoteUrl.pid,
      mode: remoteUrl.mode,
      reason: remoteUrl.reason,
      hasTypedApproval: remoteUrl.hasTypedApproval,
    });
  }

  return resolveNotificationScreenTargetUrl({
    machineId: input.machineId,
    sessionId: input.sessionId,
    notificationId: input.notificationId,
    screenTarget: input.screenTarget,
  });
}
