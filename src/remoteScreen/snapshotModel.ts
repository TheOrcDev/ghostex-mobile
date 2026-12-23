/**
 * Pure TypeScript contracts, parsers, freshness helpers, and double-tap protection for
 * Remote screen snapshots, window enumeration/switching, and typed one-tap approvals.
 *
 * Kept free of React Native imports so all rules run directly under `bun test`.
 */

import type { NotificationTargetMode } from '../notifications/screenTarget';
import { parseNotificationTargetMode } from '../notifications/screenTarget';
import type { RemoteScreenDisplays } from './api';
import { PHONE_MAX_PIXELS } from './sessionState';
import { SnapshotCopy } from './snapshotCopy';

export const DEFAULT_SNAPSHOT_MAX_PIXELS = PHONE_MAX_PIXELS;
export const THUMBNAIL_SNAPSHOT_MAX_PIXELS = 480 * 300;
export const DEFAULT_STALE_AFTER_MS = 15_000;
/** After one minute the still picture dims to 42% so stale pixels never look live. */
export const DIM_SNAPSHOT_AFTER_MS = 60_000;
/** Timeout before a source-switch spinner offers Go back. */
export const SOURCE_SWITCH_TIMEOUT_MS = 8_000;

export type WindowBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RemoteScreenWindowItem = {
  id: number;
  displayId: number;
  appName: string;
  bundleId: string | null;
  title: string;
  pid: number;
  bounds: WindowBounds;
  onScreen: boolean;
  active: boolean;
  protected: boolean;
};

export type SnapshotZoomRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** One styled run of approval display text produced by `gx-chat-core` `approval_text`. */
export type ApprovalTextSpan = {
  kind: 'text' | 'marker' | 'gap';
  text: string;
};

/** Display projection of one approval field (command or reason) with hidden/bidi markers. */
export type ApprovalDisplay = {
  short?: ApprovalTextSpan[];
  compact?: ApprovalTextSpan[];
  full: ApprovalTextSpan[];
  hasHidden?: boolean;
  hiddenCount?: number;
  omittedChars?: number;
  previewText: string;
  fullText: string;
};

/** Live, server-verified typed Ghostex approval bound to the current prompt. */
export type TypedApprovalTarget = {
  kind: 'sessionChatApproval';
  projectId: string;
  sessionId: string;
  tool: string;
  summary: string | null;
  toolUseId: string | null;
  reason: string | null;
  answerEndpoint: string;
  /** Optional display metadata when available from feed/server context. */
  actorName?: string | null;
  projectName?: string | null;
  /** `gx-chat-core` display projection for `summary` (compact start+gap+end + hidden markers). */
  commandDisplay?: ApprovalDisplay | null;
  /** Note describing characters the server omitted from `summary` before it reached the card. */
  commandCut?: string | null;
  /** `gx-chat-core` prose display projection for `reason`. */
  reasonDisplay?: ApprovalDisplay | null;
};

export type SnapshotRequestParams = {
  windowId?: number;
  expectedPid?: number;
  expectedBundleId?: string;
  displayId?: number;
  projectId?: string;
  sessionId?: string;
  notificationId?: string;
  mode?: NotificationTargetMode;
  maxPixels?: number;
};

export type SnapshotResponse =
  | {
      status: 'ok';
      scope: 'window' | 'display';
      notificationTargetMode: NotificationTargetMode;
      effectiveMode: string;
      inputEnabled: false;
      capturedAtMs: number;
      staleAfterMs: number;
      width: number;
      height: number;
      bytes: number;
      pngBase64: string;
      displayId: number;
      window: RemoteScreenWindowItem | null;
      zoomRect: SnapshotZoomRect | null;
      typedApproval: TypedApprovalTarget | null;
    }
  | {
      status: 'windowClosed' | 'windowProtected' | 'targetUnverified';
      windowId: number | null;
      notificationTargetMode: NotificationTargetMode;
      inputEnabled: false;
      typedApproval: TypedApprovalTarget | null;
    }
  | {
      status: 'error';
      code: string;
      message: string;
    };

export type WindowsListResponse =
  | {
      ok: true;
      windows: RemoteScreenWindowItem[];
      notificationTargetMode: NotificationTargetMode;
    }
  | {
      ok: false;
      code: string;
      message: string;
    };

export type TypedApprovalReceipt =
  | { status: 'approved'; answeredAtMs: number }
  | { status: 'denied'; answeredAtMs: number }
  | { status: 'alreadyAnswered'; message: string }
  | { status: 'expired'; message: string }
  | { status: 'permissionDenied'; message: string }
  | { status: 'failed'; message: string };

/** Params forwarded to `RemoteScreen` when transitioning from a snapshot to a live stream. */
export type LiveScreenLaunchParams = {
  machineId: string;
  windowId?: number;
  displayId?: number;
  lockWindowScope: boolean;
};

export type SnapshotFreshness = {
  ageMs: number;
  ageSeconds: number;
  stale: boolean;
  dimmed: boolean;
};

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function parseWindowBounds(value: unknown): WindowBounds | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const x = num(r.x);
  const y = num(r.y);
  const width = num(r.width);
  const height = num(r.height);
  if (x === null || y === null || width === null || height === null) return null;
  return { x, y, width, height };
}

export function parseWindowItem(value: unknown): RemoteScreenWindowItem | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const id = num(r.id) ?? num(r.windowId);
  if (id === null || !Number.isInteger(id) || id <= 0) return null;
  const bounds = parseWindowBounds(r.bounds) ?? { x: 0, y: 0, width: 0, height: 0 };
  return {
    id,
    displayId: num(r.displayId) ?? 0,
    appName: typeof r.appName === 'string' ? r.appName : '',
    bundleId: str(r.bundleId),
    title: typeof r.title === 'string' ? r.title : '',
    pid: num(r.pid) ?? 0,
    bounds,
    onScreen: r.onScreen === true,
    active: r.active === true,
    protected: r.protected === true,
  };
}

export function parseZoomRect(value: unknown): SnapshotZoomRect | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const x = num(r.x);
  const y = num(r.y);
  const width = num(r.width);
  const height = num(r.height);
  if (x === null || y === null || width === null || height === null) {
    return null;
  }
  return { x, y, width, height };
}

function parseApprovalSpans(value: unknown): ApprovalTextSpan[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const spans: ApprovalTextSpan[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const kind = r.kind;
    const text = r.text;
    if ((kind === 'text' || kind === 'marker' || kind === 'gap') && typeof text === 'string') {
      spans.push({ kind, text });
    }
  }
  return spans.length > 0 ? spans : undefined;
}

export function parseApprovalDisplay(value: unknown): ApprovalDisplay | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const full = parseApprovalSpans(r.full);
  if (full === undefined) return null;
  const short = parseApprovalSpans(r.short);
  const compact = parseApprovalSpans(r.compact);
  const fullText = typeof r.fullText === 'string' ? r.fullText : full.map((s) => s.text).join('');
  const previewText = typeof r.previewText === 'string' ? r.previewText : (short ?? full).map((s) => s.text).join('');
  return {
    ...(short !== undefined ? { short } : {}),
    ...(compact !== undefined ? { compact } : {}),
    full,
    ...(r.hasHidden === true ? { hasHidden: true } : {}),
    ...(typeof r.hiddenCount === 'number' && r.hiddenCount > 0 ? { hiddenCount: r.hiddenCount } : {}),
    ...(typeof r.omittedChars === 'number' && r.omittedChars > 0 ? { omittedChars: r.omittedChars } : {}),
    previewText,
    fullText,
  };
}

export function parseTypedApproval(value: unknown): TypedApprovalTarget | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r.kind !== 'sessionChatApproval') return null;
  const projectId = str(r.projectId);
  const sessionId = str(r.sessionId);
  const tool = str(r.tool);
  if (projectId === null || sessionId === null || tool === null) return null;
  return {
    kind: 'sessionChatApproval',
    projectId,
    sessionId,
    tool,
    summary: str(r.summary),
    toolUseId: str(r.toolUseId),
    reason: str(r.reason),
    answerEndpoint: str(r.answerEndpoint) ?? '/api/answerSessionChatPrompt',
    actorName: str(r.actorName),
    projectName: str(r.projectName),
    commandDisplay: parseApprovalDisplay(r.commandDisplay),
    commandCut: str(r.commandCut),
    reasonDisplay: parseApprovalDisplay(r.reasonDisplay),
  };
}

/** Stable identity key for one approval prompt, used to enforce single-execution double-tap protection. */
export function typedApprovalKey(approval: TypedApprovalTarget): string {
  return [approval.projectId, approval.sessionId, approval.toolUseId ?? '', approval.tool, approval.summary ?? ''].join(
    '\0',
  );
}

/** True once a captured snapshot has aged past its `staleAfterMs` freshness window. */
export function isSnapshotStale(
  capturedAtMs: number,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
  nowMs = Date.now(),
): boolean {
  if (!Number.isFinite(capturedAtMs) || capturedAtMs <= 0) return true;
  return nowMs - capturedAtMs >= Math.max(1_000, staleAfterMs);
}

/** Computes age, stale warning state, and 1-minute dimmed state for a still picture. */
export function snapshotFreshness(
  capturedAtMs: number,
  staleAfterMs = DEFAULT_STALE_AFTER_MS,
  nowMs = Date.now(),
): SnapshotFreshness {
  const ageMs =
    Number.isFinite(capturedAtMs) && capturedAtMs > 0 ? Math.max(0, nowMs - capturedAtMs) : Number.MAX_SAFE_INTEGER;
  const ageSeconds = Math.floor(ageMs / 1_000);
  return {
    ageMs,
    ageSeconds,
    stale: isSnapshotStale(capturedAtMs, staleAfterMs, nowMs),
    dimmed: ageMs >= DIM_SNAPSHOT_AFTER_MS,
  };
}

/** Short age wording for the header pill (`just now`, `3 s ago`, `2 min ago`). */
export function formatSnapshotAgeShort(ageSeconds: number): string {
  if (!Number.isFinite(ageSeconds) || ageSeconds < 2) return SnapshotCopy.ageJustNow;
  if (ageSeconds < 60) return SnapshotCopy.ageSecondsAgo(Math.floor(ageSeconds));
  const mins = Math.floor(ageSeconds / 60);
  return SnapshotCopy.ageMinutesAgo(mins);
}

/** Plain age wording for the stale notice (`2 minutes`, `45 seconds`). */
export function formatSnapshotAgeLong(ageSeconds: number): string {
  if (!Number.isFinite(ageSeconds) || ageSeconds < 2) return SnapshotCopy.ageOneSecond;
  if (ageSeconds < 60) {
    return SnapshotCopy.ageSecondsLong(Math.floor(ageSeconds));
  }
  const mins = Math.floor(ageSeconds / 60);
  return SnapshotCopy.ageMinutesLong(mins);
}

/** Resolves the display title for a whole-screen snapshot header (never repeating the computer name). */
export function resolveSnapshotDisplayTitle(
  displayId: number,
  displays: RemoteScreenDisplays,
  selectedDisplayLabel: string | null = null,
): string {
  const index = displays.available.findIndex((d) => d.id === displayId);
  if (index >= 0) {
    const raw = displays.available[index].name.trim();
    if (raw.length > 0) {
      const sep = raw.indexOf(' · ');
      return sep > 0 ? raw.slice(0, sep).trim() : raw;
    }
    return SnapshotCopy.displayFallbackName(index);
  }
  if (selectedDisplayLabel !== null && selectedDisplayLabel.trim().length > 0) {
    return selectedDisplayLabel.trim();
  }
  return SnapshotCopy.displayFallbackName(0);
}

/** True when a server error code reports that the computer's lock screen is up. */
export function isSnapshotLockedCode(code: string | null | undefined): boolean {
  return code === 'remoteScreenLocked' || code === 'locked' || code === 'computerLocked';
}

/** Parses `/api/remoteScreenSnapshot` RPC result JSON. */
export function parseSnapshotResponse(raw: unknown): SnapshotResponse {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { status: 'error', code: 'badAnswer', message: SnapshotCopy.invalidSnapshotAnswer };
  }
  const r = raw as Record<string, unknown>;
  const mode = parseNotificationTargetMode(r.notificationTargetMode) ?? 'windowOnly';
  const typedApproval = parseTypedApproval(r.typedApproval);
  const status = r.status;
  if (status === 'locked') {
    return { status: 'error', code: 'remoteScreenLocked', message: SnapshotCopy.lockedBody };
  }
  if (status === 'windowClosed' || status === 'windowProtected' || status === 'targetUnverified') {
    return {
      status,
      windowId: num(r.windowId),
      notificationTargetMode: mode,
      inputEnabled: false,
      typedApproval,
    };
  }
  if (status === 'ok') {
    const pngBase64 = str(r.pngBase64);
    if (pngBase64 === null) {
      return { status: 'error', code: 'badAnswer', message: SnapshotCopy.missingImageData };
    }
    const scope = r.scope === 'display' ? 'display' : 'window';
    return {
      status: 'ok',
      scope,
      notificationTargetMode: mode,
      effectiveMode: str(r.effectiveMode) ?? mode,
      inputEnabled: false,
      capturedAtMs: num(r.capturedAtMs) ?? Date.now(),
      staleAfterMs: num(r.staleAfterMs) ?? DEFAULT_STALE_AFTER_MS,
      width: num(r.width) ?? 0,
      height: num(r.height) ?? 0,
      bytes: num(r.bytes) ?? Math.floor((pngBase64.length * 3) / 4),
      pngBase64,
      displayId: num(r.displayId) ?? 0,
      window: parseWindowItem(r.window),
      zoomRect: parseZoomRect(r.zoomRect),
      typedApproval,
    };
  }
  return { status: 'error', code: 'badAnswer', message: SnapshotCopy.unexpectedSnapshotStatus };
}

/** Parses `/api/remoteScreenWindows` list result JSON. */
export function parseWindowsListResponse(raw: unknown): WindowsListResponse {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, code: 'badAnswer', message: SnapshotCopy.invalidWindowsAnswer };
  }
  const r = raw as Record<string, unknown>;
  const rawList = Array.isArray(r.windows) ? r.windows : [];
  const windows: RemoteScreenWindowItem[] = [];
  for (const item of rawList) {
    const parsed = parseWindowItem(item);
    if (parsed !== null) windows.push(parsed);
  }
  return {
    ok: true,
    windows,
    notificationTargetMode: parseNotificationTargetMode(r.notificationTargetMode) ?? 'windowOnly',
  };
}

/**
 * Builds the exact `/api/answerSessionChatPrompt` payload bound to a live `TypedApprovalTarget`.
 * Reuses the server's prompt-binding freshness checks (`promptTool`, `promptSummary`, `toolUseId`)
 * on both Allow once (`approvalSend: '1'`) and Deny (`approvalSend: ''`).
 */
export function buildTypedApprovalAnswerParams(
  approval: TypedApprovalTarget,
  decision: 'allow' | 'deny',
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    projectId: approval.projectId,
    sessionId: approval.sessionId,
    kind: 'approval',
    approvalSend: decision === 'allow' ? '1' : '',
    promptTool: approval.tool,
  };
  if (approval.summary !== null) params.promptSummary = approval.summary;
  if (approval.toolUseId !== null) params.toolUseId = approval.toolUseId;
  return params;
}

/** Maps an `/api/answerSessionChatPrompt` error into a user-visible approval receipt state. */
export function classifyApprovalError(code: string | undefined, message: string): TypedApprovalReceipt {
  // Codes only: a word in the message ("already", "changed") would make an unrelated error final.
  switch (code) {
    // gxserver refuses an answer whose prompt is gone or replaced with `invalidState`.
    case 'invalidState':
    case 'notFound':
    case 'promptChanged':
    case 'alreadyAnswered':
      return { status: 'alreadyAnswered', message: message || SnapshotCopy.approvalAlreadyAnswered };
    case 'expired':
    case 'timeout':
      return { status: 'expired', message: message || SnapshotCopy.approvalTimedOut };
    case 'forbidden':
    case 'unauthorized':
      return { status: 'permissionDenied', message: message || SnapshotCopy.approvalPermissionDenied };
  }
  return { status: 'failed', message: message || SnapshotCopy.approvalSendFailed };
}

/**
 * In-flight + answered-key guard that prevents accidental double-taps from sending two
 * approval answers for the same prompt card.
 */
export class ApprovalSubmitGuard {
  private readonly inFlight = new Set<string>();
  private readonly settled = new Map<string, { receipt: TypedApprovalReceipt; tick: number }>();
  /** Orders receipts against snapshots without a clock. */
  private tick = 0;

  async run(
    approval: TypedApprovalTarget,
    submit: () => Promise<TypedApprovalReceipt>,
  ): Promise<{ duplicate: boolean; receipt: TypedApprovalReceipt | null }> {
    const key = typedApprovalKey(approval);
    const existing = this.settled.get(key);
    if (existing !== undefined) {
      return { duplicate: true, receipt: existing.receipt };
    }
    if (this.inFlight.has(key)) {
      return { duplicate: true, receipt: null };
    }
    this.inFlight.add(key);
    try {
      const receipt = await submit();
      // Only permanent terminal outcomes lock out retry; transient network errors may be retried.
      if (receipt.status !== 'failed') {
        this.settled.set(key, { receipt, tick: ++this.tick });
      }
      return { duplicate: false, receipt };
    } finally {
      this.inFlight.delete(key);
    }
  }

  settledReceipt(approval: TypedApprovalTarget): TypedApprovalReceipt | null {
    return this.settled.get(typedApprovalKey(approval))?.receipt ?? null;
  }

  isInFlight(approval: TypedApprovalTarget): boolean {
    return this.inFlight.has(typedApprovalKey(approval));
  }

  /** Taken when a snapshot is asked for, and handed back to `noteSnapshot` with its answer. */
  snapshotStarted(): number {
    return ++this.tick;
  }

  /**
   * Forgets the receipts a snapshot asked for after them has overtaken. Claude's permission requests carry no id, so
   * the same command asked again has the key of the answered one and would otherwise show the old receipt while the
   * agent waits. A request the snapshot no longer shows is over; one that was refused as no longer waiting and is
   * still shown can be answered again.
   */
  noteSnapshot(startedTick: number, shown: TypedApprovalTarget | null): void {
    const shownKey = shown === null ? null : typedApprovalKey(shown);
    for (const [key, { receipt, tick }] of this.settled) {
      if (tick > startedTick) continue;
      const refused = receipt.status === 'alreadyAnswered' || receipt.status === 'expired';
      if (key !== shownKey || refused) this.settled.delete(key);
    }
  }
}

/**
 * Computes the route params to open the live viewer from a snapshot:
 * - Single-window scope locks `lockWindowScope: true` with `windowId` so the rest of the screen stays hidden.
 * - Full-screen scope (`scope === 'display'`) passes `displayId` with `lockWindowScope: false`.
 */
export function buildLiveScreenLaunchParams(
  machineId: string,
  snapshot: Extract<SnapshotResponse, { status: 'ok' }>,
): LiveScreenLaunchParams {
  if (snapshot.scope === 'window' && snapshot.window !== null) {
    return {
      machineId,
      windowId: snapshot.window.id,
      displayId: snapshot.displayId,
      lockWindowScope: true,
    };
  }
  return {
    machineId,
    displayId: snapshot.displayId,
    lockWindowScope: false,
  };
}

/** Whether picking a display while currently scoped to one window requires explicit user confirmation. */
export function requiresScopeUpgradeConfirm(
  currentScope: 'window' | 'display',
  targetKind: 'window' | 'display',
): boolean {
  return currentScope === 'window' && targetKind === 'display';
}

export type ApprovalUiState =
  | { kind: 'idle' }
  | { kind: 'submitting'; decision: 'allow' | 'deny' }
  | { kind: 'receipt'; decision: 'allow' | 'deny'; receipt: TypedApprovalReceipt };

/** Tracks approval UI state bound strictly to the specific approval key it belongs to. */
export type KeyedApprovalUiState = {
  key: string;
  state: ApprovalUiState;
} | null;

/**
 * Resolves the UI state for `approval`. Receipts and in-flight indicators ONLY apply when their
 * key matches `typedApprovalKey(approval)`; a brand-new approval request after an earlier
 * approval ALWAYS starts fresh as `{ kind: 'idle' }`.
 */
export function resolveApprovalUiForTarget(
  approval: TypedApprovalTarget | null,
  tracked: KeyedApprovalUiState,
  settled: TypedApprovalReceipt | null,
): ApprovalUiState {
  if (approval === null) return { kind: 'idle' };
  const key = typedApprovalKey(approval);
  if (tracked !== null && tracked.key === key) {
    return tracked.state;
  }
  if (settled !== null) {
    return {
      kind: 'receipt',
      decision: settled.status === 'denied' ? 'deny' : 'allow',
      receipt: settled,
    };
  }
  return { kind: 'idle' };
}

/**
 * Returns which decision (`'allow'` or `'deny'`) failed transiently so `"Try again"` retries
 * ONLY that exact decision — never approving a command whose `Deny` failed.
 */
export function resolveFailedRetryDecision(state: ApprovalUiState): 'allow' | 'deny' | null {
  if (state.kind === 'receipt' && state.receipt.status === 'failed') {
    return state.decision;
  }
  return null;
}

/**
 * Updates `retainedApproval` after a fresh snapshot response:
 * - If the server reports a live `next` approval, adopt it.
 * - If the server reports `null`, clear any stale pending card immediately, preserving the
 *   previous approval ONLY when the user already received a settled receipt for it.
 */
export function reconcileRetainedApproval(
  previous: TypedApprovalTarget | null,
  next: TypedApprovalTarget | null,
  settledForPrevious: TypedApprovalReceipt | null,
): TypedApprovalTarget | null {
  if (next !== null) return next;
  if (previous !== null && settledForPrevious !== null && settledForPrevious.status !== 'failed') {
    return previous;
  }
  return null;
}
