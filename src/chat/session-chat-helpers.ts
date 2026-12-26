/**
 * The phone's Session Chat plumbing that sits outside the Rust chat core: which agents have a chat
 * view and the upload route for chat attachments. Every call goes to the machine over its SSH channel; the phone has no
 * HTTP path to gxserver.
 */

import { File } from 'expo-file-system';

import { logAppEvent } from '../app/appLog';
import {
  assertPairedSince,
  localPathFromUri,
  logUploadFailure,
  remoteSessionChatUploadPathScript,
  sanitizeSessionChatAttachmentName,
  sendFileToComputer,
  sessionChatImageExtension,
  uploadSizeText,
  UploadStepError,
  type UploadOrigin,
} from '../components/terminal/uploads';
import { ensureConnected } from '../inventory/client';
import type { MachineConnectionTarget } from '../machines/credentials';
import { samePairing } from '../machines/pairingEpoch';
import { cachedRemoteEnvironment, type RemoteEnvironment } from '../remote/commands';
import { windowsChatUploadPath } from '../remote/files';
import { SESSION_CHAT_SUPPORTED_AGENT_IDS } from './session-chat-agents.generated';

/**
 * Agent icon ids whose sessions have a chat projection. Generated from
 * SESSION_CHAT_SUPPORTED_AGENTS in the main repo's packages/shared/session-chat.ts by
 * `bun run generate:chat-agents` (scripts/generate-chat-agents.mjs; the shared module
 * itself is outside this submodule's compile scope).
 */
const SESSION_CHAT_AGENT_IDS = new Set(SESSION_CHAT_SUPPORTED_AGENT_IDS);

export function isSessionChatSupportedAgent(agentId: string): boolean {
  const normalized = agentId.trim().toLowerCase();
  // A saved Any ACP agent runs as `acp-<id>` and reads the `acp` mirror, as the desktop's
  // `session_chat_transcript_family` matches it by prefix.
  const transcriptAgentId =
    normalized === 'cursor-cli' || normalized === 'cursor-agent' || normalized === 'cursor cli'
      ? 'cursor'
      : normalized.startsWith('acp-') && normalized.length > 4
        ? 'acp'
        : normalized;
  return SESSION_CHAT_AGENT_IDS.has(transcriptAgentId);
}

/** Filename used when a non-image attachment arrives without one. */
const ATTACHMENT_FALLBACK_NAME = 'attachment.bin';

/**
 * Sends a local file to the Ghostex `i` or `f` folder on the machine. Connecting first is part of the path step; a
 * failed step throws an `UploadStepError`. The file's path joins `fileNames` once known.
 */
async function uploadStagedChatFile(
  machine: MachineConnectionTarget,
  epoch: number,
  localUri: string,
  kind: 'image' | 'file',
  prefix: string,
  tail: string,
  fileNames: string[],
): Promise<string> {
  assertPairedSince(machine.id, epoch);
  try {
    await ensureConnected(machine, { dialNow: true, reason: 'sending a file' });
  } catch (error) {
    throw new UploadStepError('path', error);
  }
  assertPairedSince(machine.id, epoch);
  const folder = kind === 'image' ? 'i' : 'f';
  const pathScript = {
    posix: remoteSessionChatUploadPathScript(folder, prefix, tail),
    powershell: windowsChatUploadPath(folder, prefix, tail),
  };
  return sendFileToComputer(machine.id, epoch, localUri, { folder, head: prefix, tail, pathScript }, fileNames);
}

/**
 * A file already on the phone (a picker or camera result) uploaded as a chat attachment; answers the
 * machine path. gxserver's image and attachment save endpoints have no CLI verb (base64 bytes on an
 * SSH command line would blow past ARG_MAX), so the file takes the terminal attach flow's route
 * (`sendFileToComputer`) into the machine's Ghostex data directory (`i` for images, `f` for everything
 * else, the folders those endpoints use). Used by the Rust chat host for the core's
 * `importNativeAttachments` request, which carries local paths. A failed attempt is logged once (`log`:
 * where it started, and whether it is tried again or was the retry) and thrown as an `UploadStepError`.
 * `epoch` is the entry's pairing when the user picked the file. It has no default: read here, it would be the pairing
 * at the time of the upload, and a file could go to a computer paired meanwhile.
 */
export async function uploadSessionChatLocalFile(
  machine: MachineConnectionTarget,
  localUri: string,
  suggestedName: string | undefined,
  kind: 'image' | 'file',
  log: { origin: UploadOrigin; retry?: 'retried' | 'retry' } = { origin: 'chat' },
  epoch: number,
): Promise<string> {
  const prefix = String(Date.now());
  const tail =
    kind === 'image'
      ? `.${sessionChatImageExtension('', suggestedName)}`
      : `-${sanitizeSessionChatAttachmentName(suggestedName ?? '') ?? ATTACHMENT_FALLBACK_NAME}`;
  // This upload's own names, kept out of its log entry (`logUploadFailure`).
  const fileNames = [
    suggestedName ?? '',
    sanitizeSessionChatAttachmentName(suggestedName ?? '') ?? '',
    `${prefix}${tail}`,
    localUri,
    localPathFromUri(localUri),
  ];
  const startedAt = Date.now();
  logAppEvent(`Upload: ${machine.id}: ${log.origin}: started (${uploadStartDetail(machine.id, localUri, kind)})`);
  try {
    const remotePath = await uploadStagedChatFile(machine, epoch, localUri, kind, prefix, tail, fileNames);
    logAppEvent(`Upload: ${machine.id}: ${log.origin}: sent in ${Math.round((Date.now() - startedAt) / 1000)} s`);
    return remotePath;
  } catch (error) {
    // Paired again since: no second try follows.
    const retry = samePairing(machine.id, epoch) ? log.retry : undefined;
    if (error instanceof UploadStepError) logUploadFailure(machine.id, log.origin, error, fileNames, retry);
    throw error;
  }
}

/** The computer's side as the app log names it, once the phone has learned it. */
const ENVIRONMENT_NAMES: { [kind in RemoteEnvironment['kind']]: string } = {
  posix: 'Mac or Linux',
  powershell: 'Windows',
  wsl: 'Windows WSL',
};

/**
 * CDXC:SessionChat 2026-12-16 WHY: a Windows computer's log showed no upload from a Xiaomi phone (issue #1694)
 * because the phone never calls gxserver to save a picture: it copies the file over its own connection. The phone's
 * log now says each chat upload started (kind, size, which kind of computer) and when it arrived, beside the failure
 * line `logUploadFailure` already wrote, so Logs › Send to developer shows where a picture stopped.
 */
function uploadStartDetail(machineId: string, localUri: string, kind: 'image' | 'file'): string {
  let size: number | null = null;
  try {
    const bytes = new File(localUri).size;
    size = typeof bytes === 'number' && bytes >= 0 ? bytes : null;
  } catch {
    // An address the file API cannot read; the send step says what is wrong with it.
  }
  const environment = cachedRemoteEnvironment(machineId);
  return [
    kind,
    size === null ? 'size unknown' : uploadSizeText(size),
    ...(environment === undefined ? [] : [`to ${ENVIRONMENT_NAMES[environment.kind]}`]),
  ].join(', ');
}

