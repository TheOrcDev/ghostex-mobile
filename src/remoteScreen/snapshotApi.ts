/**
 * Remote screen snapshot, window enumeration/switching, and typed one-tap approval client.
 *
 * Re-exports all pure parsers and double-tap protection helpers from `snapshotModel.ts` and
 * binds them to the computer's warm `chatMachineLink` RPC channel.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import {
  buildTypedApprovalAnswerParams,
  classifyApprovalError,
  DEFAULT_SNAPSHOT_MAX_PIXELS,
  parseSnapshotResponse,
  parseWindowItem,
  parseWindowsListResponse,
  type RemoteScreenWindowItem,
  type SnapshotRequestParams,
  type SnapshotResponse,
  type TypedApprovalReceipt,
  type TypedApprovalTarget,
  type WindowsListResponse,
} from './snapshotModel';
import { listRemoteScreenDisplays, type RemoteScreenDisplays } from './api';

export * from './snapshotModel';

const SNAPSHOT_TIMEOUT_MS = 20_000;
const WINDOWS_TIMEOUT_MS = 15_000;
const APPROVAL_TIMEOUT_MS = 15_000;

/** Fetches a fresh, uncached snapshot via `/api/remoteScreenSnapshot`. */
export async function fetchRemoteScreenSnapshot(
  machine: MachineConnectionTarget,
  params: SnapshotRequestParams = {},
): Promise<SnapshotResponse> {
  const payload: Record<string, unknown> = {
    maxPixels: params.maxPixels ?? DEFAULT_SNAPSHOT_MAX_PIXELS,
  };
  if (params.windowId !== undefined) payload.windowId = params.windowId;
  if (params.expectedPid !== undefined) payload.expectedPid = params.expectedPid;
  if (params.expectedBundleId !== undefined) payload.expectedBundleId = params.expectedBundleId;
  if (params.displayId !== undefined) payload.displayId = params.displayId;
  if (params.projectId !== undefined) payload.projectId = params.projectId;
  if (params.sessionId !== undefined) payload.sessionId = params.sessionId;
  if (params.notificationId !== undefined) payload.notificationId = params.notificationId;
  if (params.mode !== undefined) payload.mode = params.mode;

  const answer = await chatMachineLink(machine).rpc('remoteScreenSnapshot', payload, SNAPSHOT_TIMEOUT_MS);
  if (answer.error !== null) {
    const code = answer.error.code ?? 'failed';
    if (code === 'windowClosed' || code === 'windowProtected' || code === 'targetUnverified') {
      return {
        status: code,
        windowId: params.windowId ?? null,
        notificationTargetMode: params.mode ?? 'windowOnly',
        inputEnabled: false,
        typedApproval: null,
      };
    }
    return {
      status: 'error',
      code,
      message: answer.error.message,
    };
  }
  return parseSnapshotResponse(answer.result);
}

/** Lists shareable windows via `/api/remoteScreenWindows`. */
export async function listRemoteScreenWindows(
  machine: MachineConnectionTarget,
  options: { includeProtected?: boolean } = {},
): Promise<WindowsListResponse> {
  const params: Record<string, unknown> = {};
  if (options.includeProtected === true) params.includeProtected = true;
  const answer = await chatMachineLink(machine).rpc('remoteScreenWindows', params, WINDOWS_TIMEOUT_MS);
  if (answer.error !== null) {
    return {
      ok: false,
      code: answer.error.code ?? 'failed',
      message: answer.error.message,
    };
  }
  return parseWindowsListResponse(answer.result);
}

/** Lists displays for the Displays and windows picker (delegates to `/api/remoteScreenDisplays`). */
export async function listPickerDisplays(machine: MachineConnectionTarget): Promise<RemoteScreenDisplays> {
  return listRemoteScreenDisplays(machine);
}

/** Switches a live helper to `windowId` via `/api/remoteScreenWindows`. */
export async function switchRemoteScreenWindow(
  machine: MachineConnectionTarget,
  windowId: number,
): Promise<{ ok: true; window: RemoteScreenWindowItem | null } | { ok: false; code: string; message: string }> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenWindows', { windowId }, WINDOWS_TIMEOUT_MS);
  if (answer.error !== null) {
    return { ok: false, code: answer.error.code ?? 'failed', message: answer.error.message };
  }
  const r = (answer.result ?? {}) as Record<string, unknown>;
  return { ok: true, window: parseWindowItem(r.window) };
}

/** Submits a one-tap Allow once or Deny answer for a live typed Ghostex approval card. */
export async function answerTypedApproval(
  machine: MachineConnectionTarget,
  approval: TypedApprovalTarget,
  decision: 'allow' | 'deny',
): Promise<TypedApprovalReceipt> {
  const params = buildTypedApprovalAnswerParams(approval, decision);
  const answer = await chatMachineLink(machine).rpc('answerSessionChatPrompt', params, APPROVAL_TIMEOUT_MS);
  if (answer.error !== null) {
    return classifyApprovalError(answer.error.code ?? undefined, answer.error.message);
  }
  return decision === 'allow'
    ? { status: 'approved', answeredAtMs: Date.now() }
    : { status: 'denied', answeredAtMs: Date.now() };
}
