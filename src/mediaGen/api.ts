/**
 * RPC client for Ghostex Media Gen (JS-only OTA; keys stay sealed on the main computer and are
 * never stored on the phone). Gracefully detects older gxservers that predate Media Gen.
 */

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import { uploadSessionChatLocalFile } from '../chat/session-chat-helpers';
import { pictureFile } from '../files/handToPhone';
import { pairingEpoch } from '../machines/pairingEpoch';
import type { MachineRecord } from '../machines/store';

const SHORT_TIMEOUT_MS = 18_000;
const KEY_TIMEOUT_MS = 90_000;
const GENERATE_TIMEOUT_MS = 14 * 60 * 1000;
/** A picture at its full size is several megabytes. */
const FULL_PICTURE_TIMEOUT_MS = 90_000;

export type MediaKind = 'image' | 'edit' | 'video';

export type MediaProviderStatus = {
  id: string;
  label: string;
  mode: 'api' | 'worker';
  modeLabel: string;
  costBadge: string;
  summary: string;
  kinds: MediaKind[];
  configured: boolean;
  ready: boolean;
  unreadable?: boolean;
  reference?: string | null;
  status: string;
  detail: string;
  enabled: boolean;
};

export type MediaModelRef = {
  provider: string;
  model: string;
};

export type MediaKindChoice = {
  primary?: MediaModelRef | null;
  secondary?: MediaModelRef | null;
};

export type MediaConfig = {
  image: MediaKindChoice;
  edit: MediaKindChoice;
  video: MediaKindChoice;
  videoAskBeforePick: boolean;
  antigravityEnabled: boolean;
  codexEnabled: boolean;
  confirmAboveUsd: number;
  dailyCapUsd: number;
  outputDir?: string | null;
};

export type MediaCatalogModel = {
  provider: string;
  id: string;
  spec: string;
  label: string;
  kinds: MediaKind[];
  qualityTier: string;
  priceLabel: string;
  includedInPlan: boolean;
  estCostUsd?: number | null;
  estCostPerSecUsd?: number | null;
  notes: string;
  recommended?: boolean;
};

export type MediaMainChoice = {
  serverId: string;
  name: string;
  thisComputer: boolean;
  connected: boolean;
};

export type MediaMainStatus = {
  serverId: string;
  name: string;
  thisComputer: boolean;
  pick: string;
  state: string;
  message: string;
  syncMain?: { serverId: string; name: string } | null;
  choices: MediaMainChoice[];
};

export type MediaGenSnapshot = {
  mediaMain?: MediaMainStatus;
  paused?: boolean;
  pauseMessage?: string;
  config: MediaConfig;
  providers: MediaProviderStatus[];
  models: MediaCatalogModel[];
  todaySpendUsd: number;
  totalCount: number;
  effectiveOutputDir?: string;
  computerName?: string;
};

export type MediaGenerationItem = {
  id: string;
  kind: MediaKind;
  prompt: string;
  provider: string;
  model: string;
  fallbackFrom?: string | null;
  status: string;
  error?: string | null;
  fileName?: string | null;
  filePath?: string | null;
  mimeType?: string | null;
  hasThumb?: boolean;
  bytesLen?: number;
  width?: number | null;
  height?: number | null;
  durationSecs?: number | null;
  resolution?: string | null;
  estCostUsd: number;
  actualCostUsd?: number | null;
  includedInPlan: boolean;
  originComputer: string;
  createdAtMs: number;
};

export type MediaRpcOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; unsupported?: boolean; error: string };

function classifyError(machine: MachineRecord, err: unknown): { unsupported?: boolean; error: string } {
  const msg =
    err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : err instanceof Error
        ? err.message
        : String(err ?? '');
  const lower = msg.toLowerCase();
  if (lower.includes('not found') || lower.includes('unknown endpoint') || lower.includes('404')) {
    return {
      unsupported: true,
      error: `Update Ghostex on ${machine.name} to use Media Gen.`,
    };
  }
  return { error: msg || unreachableMessage(machine.name) };
}

async function callMediaRpc<T>(
  machine: MachineRecord,
  endpoint: string,
  params: Record<string, unknown>,
  timeoutMs: number,
): Promise<MediaRpcOutcome<T>> {
  try {
    const answer = await chatMachineLink(machine).rpc(endpoint, params, timeoutMs);
    if (answer.error) {
      return { ok: false, ...classifyError(machine, answer.error) };
    }
    return { ok: true, data: answer.result as T };
  } catch (err) {
    return { ok: false, ...classifyError(machine, err) };
  }
}

export function formatModelSpec(ref?: MediaModelRef | null): string {
  if (!ref || !ref.provider || !ref.model) return '';
  return `${ref.provider}:${ref.model}`;
}

export function estimateVideoCost(
  model: MediaCatalogModel,
  durationSecs: number,
  resolution: string,
): number {
  if (model.includedInPlan) return 0;
  const perSec = model.estCostPerSecUsd ?? 0.1;
  const mult = resolution === '1080p' ? 1.35 : resolution === '480p' ? 0.75 : 1.0;
  return Math.round(perSec * durationSecs * mult * 100) / 100;
}

export async function readMediaGen(machine: MachineRecord): Promise<MediaRpcOutcome<MediaGenSnapshot>> {
  return callMediaRpc<MediaGenSnapshot>(machine, 'readMediaGen', {}, SHORT_TIMEOUT_MS);
}

export async function setMediaGenKey(
  machine: MachineRecord,
  provider: string,
  opts: { apiKey?: string; remove?: boolean },
): Promise<MediaRpcOutcome<{ saved?: boolean; removed?: boolean; detail?: string }>> {
  return callMediaRpc(machine, 'setMediaGenKey', { provider, ...opts }, KEY_TIMEOUT_MS);
}

export async function setMediaGenConfig(
  machine: MachineRecord,
  patch: Record<string, unknown>,
): Promise<MediaRpcOutcome<{ config: MediaConfig }>> {
  return callMediaRpc(machine, 'setMediaGenConfig', patch, SHORT_TIMEOUT_MS);
}

export async function setMediaMainComputer(
  machine: MachineRecord,
  pick: string,
): Promise<MediaRpcOutcome<{ mediaMain: MediaMainStatus }>> {
  return callMediaRpc(machine, 'setMediaMainComputer', { pick }, SHORT_TIMEOUT_MS);
}

export async function listMediaHistory(
  machine: MachineRecord,
  params: { kind?: MediaKind; search?: string; limit?: number } = {},
): Promise<MediaRpcOutcome<{ items: MediaGenerationItem[]; total: number; todaySpendUsd: number }>> {
  return callMediaRpc(machine, 'listMediaHistory', { limit: 60, ...params }, SHORT_TIMEOUT_MS);
}

export async function generateMedia(
  machine: MachineRecord,
  params: {
    kind: MediaKind;
    prompt: string;
    model: string;
    durationSecs?: number;
    resolution?: string;
    /** Pictures as files on that computer (`uploadMediaPicture`): Edit changes the first, Video starts from it. */
    inputImages?: string[];
    spendApproved?: boolean;
  },
): Promise<MediaRpcOutcome<{ item: MediaGenerationItem; path?: string }>> {
  return callMediaRpc(machine, 'generateMedia', params, GENERATE_TIMEOUT_MS);
}

export async function deleteMediaItem(
  machine: MachineRecord,
  id: string,
): Promise<MediaRpcOutcome<{ deleted: boolean }>> {
  return callMediaRpc(machine, 'deleteMediaItem', { id }, SHORT_TIMEOUT_MS);
}

export async function readMediaFileDataUri(
  machine: MachineRecord,
  id: string,
  thumb = true,
): Promise<string | null> {
  const res = await callMediaRpc<{ mimeType?: string; dataBase64?: string }>(
    machine,
    'readMediaFile',
    { id, thumb },
    thumb ? 30_000 : FULL_PICTURE_TIMEOUT_MS,
  );
  if (!res.ok || !res.data?.dataBase64) return null;
  const mime = res.data.mimeType || 'image/png';
  return `data:${mime};base64,${res.data.dataBase64}`;
}

/** The picture Edit changes or Video starts from: a file of the phone, or a gallery picture's `data:` address. */
export type MediaPicture = { uri: string; name: string };

/**
 * Puts `picture` on the computer and answers its path there, for `generateMedia`'s `inputImages`.
 *
 * CDXC:Clipboard 2026-12-24 WHY: `/api/generateMedia` takes at most 1 MB per request and a phone photo is larger, so
 * the picture can't travel inside it (`inputImagesBase64`). It goes the way a chat's pictures do and is named by path.
 */
export async function uploadMediaPicture(machine: MachineRecord, picture: MediaPicture): Promise<string> {
  const epoch = pairingEpoch(machine.id);
  const file = await pictureFile(picture.uri, picture.name);
  try {
    return await uploadSessionChatLocalFile(
      machine,
      file.file.uri,
      file.file.name,
      'image',
      { origin: 'media gen' },
      epoch,
    );
  } finally {
    file.drop();
  }
}
