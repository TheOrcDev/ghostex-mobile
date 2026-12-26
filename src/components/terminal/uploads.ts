import {
  execRemoteScript,
  localFileSize,
  OwnUploadError,
  remoteEnvironment,
  remoteUploadPath,
  reprobeEnvironment,
  uploadOverLink,
  type RemoteScript,
} from '../../remote/commands';
import { windowsAttachmentPath } from '../../remote/files';
import { afterMarker, FULL_PATH, REMOTE_PATH_MARKER } from '../../remote/loginText';
/**
 * File attach & send flow (terminal-screen.md §5):
 * document picker (Files) or image picker (photo library) → the file in the
 * computer's temp folder under its sanitized name (`sendFileToComputer`) →
 * insert `[<title>](<remotePath>)` into the terminal, where
 * title = "Image #N" / "File #N" with module-scoped per-kind counters. Both
 * pickers share the same post-pick pipeline; only the source differs.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { logAppEvent } from '../../app/appLog';
import { keepScreenOn } from '../../app/keepScreenOn';
import { UploadFailedCopy } from '../../copy/terminal';
import { isDemoMachineId } from '../../demo/identity';
import { pairingEpoch, samePairing } from '../../machines/pairingEpoch';
import { RECEIVE_EXIT, type ReceiveFolder } from '../../remote/posixReceive';
import {
  connectionGone,
  IN_PIECES_ABOVE_BYTES,
  NoRoomError,
  NotReceivedError,
  sendFileInPieces,
  uploadRefused,
} from '../../remote/posixUpload';
import { sendNamedText } from '../../terminal/notSentText';

const REMOTE_PATH_EXEC_TIMEOUT_MS = 20000;

/** Per-kind attachment title counters, module-scoped for the app run. */
let imageCounter = 0;
let fileCounter = 0;

/** Sanitize to [A-Za-z0-9._-]; every other character becomes '-'. */
export function sanitizeAttachmentFilename(name: string): string {
  const trimmed = name.trim();
  const base = trimmed.length > 0 ? trimmed : 'upload.bin';
  return base.replace(/[^A-Za-z0-9._-]/g, '-');
}

/**
 * Remote temp-path creation script, as the spec has it (§5). `set -e`: a step that fails (a name too long for the
 * computer's file system, a full disk) ends the script with that step's error instead of printing a path that is not
 * there, so the failure is the path step's and not the send's.
 */
export function remoteAttachmentPathScript(sanitizedFilename: string): string {
  return [
    'set -e',
    'tmp_base="${TMPDIR:-/tmp}"',
    'attachment_dir="${tmp_base%/}/ghostex-ios-attachments"',
    'mkdir -p "$attachment_dir"',
    'tmp_path="$(mktemp "$attachment_dir/upload-XXXXXX")"',
    `target_path="\${tmp_path}-${sanitizedFilename}"`,
    'mv "$tmp_path" "$target_path"',
    `printf '${REMOTE_PATH_MARKER}%s\\n' "$target_path"`,
  ].join('\n');
}

/*
 * Session Chat upload destinations. The desktop and web hosts reach gxserver
 * over HTTP, so their chat attachments are written by saveSessionChatImage /
 * saveSessionChatAttachment into the resolved Ghostex data directory's `i`
 * and `f` folders on the machine that runs the session. The phone has no HTTP
 * path to gxserver and sends the bytes itself, so it stages
 * the same two directories with the same naming instead of dropping chat
 * attachments in the terminal flow's temp directory — the reference the agent
 * receives has to name a stable Ghostex path, not a file the OS may reap.
 */

/** Image extensions gxserver's session_chat_image_extension recognizes. */
const CHAT_IMAGE_EXTENSIONS = [
  'avif',
  'bmp',
  'gif',
  'heic',
  'heif',
  'ico',
  'jpeg',
  'jpg',
  'png',
  'svg',
  'tif',
  'tiff',
  'webp',
];

/**
 * Extension for a chat image, mirroring gxserver: the suggested name's
 * extension when it is a known image one (jpeg normalized to jpg), otherwise
 * sniffed from the payload's leading bytes, otherwise png.
 */
export function sessionChatImageExtension(base64Data: string, suggestedName?: string): string {
  const suggested = suggestedName?.split('.').pop()?.toLowerCase() ?? '';
  if (CHAT_IMAGE_EXTENSIONS.includes(suggested)) {
    return suggested === 'jpeg' ? 'jpg' : suggested;
  }
  // Base64 is deterministic per leading byte triple, so the magic numbers can
  // be matched on the encoded prefix without decoding the whole payload.
  if (base64Data.startsWith('iVBORw0KGgo')) return 'png';
  if (base64Data.startsWith('/9j/')) return 'jpg';
  if (base64Data.startsWith('R0lGOD')) return 'gif';
  if (base64Data.startsWith('UklGR')) return 'webp';
  if (base64Data.startsWith('Qk')) return 'bmp';
  return 'png';
}

/**
 * Flat, portable file name for a chat attachment, mirroring gxserver's
 * sanitized_session_chat_attachment_name (path segments dropped, everything
 * outside [A-Za-z0-9._-] replaced, leading/trailing dots and dashes trimmed,
 * capped at 80 characters). Returns null when nothing usable remains.
 */
export function sanitizeSessionChatAttachmentName(suggestedName: string): string | null {
  const base = suggestedName.split(/[/\\]/).pop()?.trim() ?? '';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^[.-]+|[.-]+$/g, '');
  return cleaned.length === 0 ? null : cleaned.slice(0, 80);
}

/**
 * Script that creates the resolved Ghostex data subdirectory on the machine
 * and prints the first free `<prefix><tail>` path in it, falling back to `<prefix>-<n><tail>`
 * exactly like gxserver's unique_session_chat_*_path helpers. Both arguments
 * are already sanitized to [A-Za-z0-9._-], so they interpolate safely.
 */
export function remoteSessionChatUploadPathScript(directory: 'i' | 'f', prefix: string, tail: string): string {
  return [
    'case "${GHOSTEX_HOME:-}" in',
    '  /*) ghostex_data_dir="${GHOSTEX_HOME%/}" ;;',
    '  *) case "${XDG_DATA_HOME:-}" in',
    '       /*) ghostex_data_dir="${XDG_DATA_HOME%/}/ghostex" ;;',
    '       *) ghostex_data_dir="$HOME/.local/share/ghostex" ;;',
    '     esac ;;',
    'esac',
    `upload_dir="$ghostex_data_dir/${directory}"`,
    'mkdir -p "$upload_dir" || exit 1',
    `target_path="$upload_dir/${prefix}${tail}"`,
    'index=2',
    'while [ -e "$target_path" ] && [ "$index" -lt 100 ]; do',
    `  target_path="$upload_dir/${prefix}-\${index}${tail}"`,
    '  index=$((index + 1))',
    'done',
    `printf '${REMOTE_PATH_MARKER}%s\\n' "$target_path"`,
  ].join('\n');
}

/** file:// URI → local filesystem path. */
export function localPathFromUri(uri: string): string {
  const withoutScheme = uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
  try {
    return decodeURIComponent(withoutScheme);
  } catch {
    return withoutScheme;
  }
}

/** The steps of an upload: making its path on the computer, sending the bytes there, delivering its reference. */
export type UploadStep = 'path' | 'send' | 'reference';

/**
 * An upload that failed at `step`, carrying that step's own error (`failure`), or, for a path script that ran and
 * failed, its exit code and error output (`script`). Its message is the step error's, so a caller that shows it (the
 * chat box's error card) says what it said before.
 */
export class UploadStepError extends Error {
  constructor(
    readonly step: UploadStep,
    readonly failure: unknown,
    readonly script?: { readonly exitCode: number; readonly stderr: string },
  ) {
    super(failure instanceof Error ? failure.message : String(failure));
    this.name = 'UploadStepError';
  }
}

async function inStep<T>(step: UploadStep, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new UploadStepError(step, error);
  }
}

/** Runs the path script on the computer and answers the path it printed; any failure is the path step's. */
async function makeRemoteUploadPath(machineId: string, script: RemoteScript): Promise<string> {
  const exec = await inStep('path', () => execRemoteScript(machineId, script, REMOTE_PATH_EXEC_TIMEOUT_MS));
  const remotePath = afterMarker(exec.stdout, REMOTE_PATH_MARKER, FULL_PATH) ?? '';
  if (exec.exitCode !== 0 || remotePath.length === 0) {
    const stderr = exec.stderr.trim();
    throw new UploadStepError('path', new Error(stderr.length > 0 ? stderr : 'Remote path creation failed.'), {
      exitCode: exec.exitCode,
      stderr,
    });
  }
  return remotePath;
}

/** Sends the phone file at `localUri` to `remotePath` on the computer; any failure is the send step's. */
function sendUploadBytes(machineId: string, localUri: string, remotePath: string): Promise<void> {
  return inStep('send', async () =>
    uploadOverLink(machineId, localPathFromUri(localUri), await remoteUploadPath(machineId, remotePath)),
  );
}

/** Where a picked file goes on the computer, for both ways there. */
export type UploadTarget = {
  /** A large file from the iPhone to a Mac or Linux computer: its folder, and its name as `<head><tail>`. */
  readonly folder: ReceiveFolder;
  readonly head: string;
  readonly tail: string;
  /** Everywhere else: makes the file's path, the same folder and name, before its bytes are sent there. */
  readonly pathScript: RemoteScript;
};

/** The step's failure when the computer was paired again since the user picked the file. */
export function assertPairedSince(machineId: string, epoch: number): void {
  if (!samePairing(machineId, epoch)) throw new UploadStepError('send', connectionGone(machineId));
}

/**
 * Sends the phone file at `localUri` to the computer and answers its path there; a failed step throws an
 * `UploadStepError`. `epoch` is the entry's pairing when the user picked the file: a file picked for one computer never
 * goes to another one paired since. The path joins `fileNames` once known. The iPhone's screen stays on while a large
 * file goes: once it locks, iOS stops the app and the upload with it.
 */
export async function sendFileToComputer(
  machineId: string,
  epoch: number,
  localUri: string,
  target: UploadTarget,
  fileNames: string[],
): Promise<string> {
  const large = Platform.OS === 'ios' && (localFileSize(localPathFromUri(localUri)) ?? 0) > IN_PIECES_ABOVE_BYTES;
  if (large) keepScreenOn(target, true);
  try {
    let remotePath = large ? await sendInPieces(machineId, epoch, localUri, target) : null;
    if (remotePath === null) {
      assertPairedSince(machineId, epoch);
      remotePath = await makeRemoteUploadPath(machineId, target.pathScript);
      fileNames.push(remotePath);
      assertPairedSince(machineId, epoch);
      await sendUploadBytes(machineId, localUri, remotePath);
    } else {
      fileNames.push(remotePath);
    }
    // Its reference is for the computer the file was picked for.
    assertPairedSince(machineId, epoch);
    return remotePath;
  } finally {
    if (large) keepScreenOn(target, false);
  }
}

/** A large file's way from the iPhone to a Mac or Linux computer (`posixUpload.ts`); null where it goes another way. */
async function sendInPieces(
  machineId: string,
  epoch: number,
  localUri: string,
  { folder, head, tail }: UploadTarget,
): Promise<string | null> {
  if (isDemoMachineId(machineId)) return null;
  const computer = await inStep('path', () => remoteEnvironment(machineId));
  if (computer.kind !== 'posix') return null;
  try {
    return await sendFileInPieces({ machineId, epoch, localPath: localPathFromUri(localUri), folder, head, tail });
  } catch (error) {
    if (error instanceof NoRoomError) {
      throw new UploadStepError('path', error, { exitCode: RECEIVE_EXIT.noRoom, stderr: error.stderr });
    }
    if (!(error instanceof NotReceivedError)) throw new UploadStepError('send', error);
    // The kind of computer is remembered over connections; this one may run Windows by now.
    const now = await reprobeEnvironment(machineId).catch(() => computer);
    if (now.kind !== 'posix') return null;
    throw new UploadStepError('send', uploadRefused(error.exitCode));
  }
}

/** Where a failed upload started, as its app log entry says. */
export type UploadOrigin = 'terminal view' | 'terminal view, chat mode' | 'chat box' | 'chat' | 'media gen';

/** A file's size as the app log says it: "840 KB", "12.4 MB". */
export function uploadSizeText(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The longest part of a step's error one entry keeps. */
const LOGGED_ERROR_CHARS = 200;

function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

/**
 * The app log entry for one failed upload attempt: where it started, the step, and that step's error (its code and
 * text, or the path script's exit and error output). `retry` is `retried` when the attempt is tried again (the chat
 * box's first), `retry` when the attempt was that second try. Never the file's content, and never its names: every
 * name in `fileNames` (the name as picked, its sanitized form, its local path and URI, its path on the computer)
 * becomes `<file>`, longest first so a path goes whole; Logs › Send to developer's scrub does not know file names.
 */
export function logUploadFailure(
  machineId: string,
  origin: UploadOrigin,
  error: UploadStepError,
  fileNames: readonly string[],
  retry?: 'retried' | 'retry',
): void {
  // The error's own text only, one pass, so a `<file>` already put in is never matched again; the code and the exit
  // stay as they are even when a file is named like one ("E_SFTP_FAILED", "exit"). A name of letters only ("read",
  // "exit") is also a word an error uses ("Cannot read local file"), so it is replaced only where it is part of a path
  // or of the staged name, right after "/", "\" or "-"; every other spelling wherever it stands. No names: a pattern
  // that never matches.
  const names = [...new Set(fileNames.flatMap((name) => [name, name.replace(/\\/gu, '/')]))]
    .filter((name) => name.length > 0)
    .sort((a, b) => b.length - a.length)
    .map((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
      return /^\p{L}+$/u.test(name) ? `(?<=[/\\\\-])${escaped}` : escaped;
    });
  const ownNames = new RegExp(names.length === 0 ? '(?!)' : names.join('|'), 'gu');
  const script = error.script;
  // The code or the exit always, then the error's own text; a long text keeps its end, where most errors say why
  // ("…: File name too long" after two long paths).
  const head =
    script !== undefined
      ? `exit ${script.exitCode}${script.exitCode === 0 ? ', no path printed' : ''}`
      : (errorCode(error.failure) ?? 'error');
  const text = (script !== undefined ? script.stderr : error.message)
    .replace(ownNames, '<file>')
    .replace(/\s+/gu, ' ')
    .trim();
  const room = LOGGED_ERROR_CHARS - head.length - 2;
  // A long text keeps whole words from its end. A path cut in its middle ("rs/marta/tmp/…") no longer looks like a
  // path to the scrubber that runs on the entry later (its home-folder patterns start at "/Users/", "/home/" or
  // "C:\Users\"), so the cut word goes too.
  const tail = text.slice(-(room - 1));
  const wordStart = tail.indexOf(' ');
  const kept = text.length <= room ? text : `…${wordStart === -1 ? '' : tail.slice(wordStart + 1)}`;
  const detail = text.length === 0 ? head : `${head}: ${kept}`;
  const mark = retry === 'retried' ? '; retried' : retry === 'retry' ? '; the retry' : '';
  logAppEvent(`Upload: ${machineId}: ${origin}: ${error.step} step failed (${detail})${mark}`);
}

/** Native codes for a connection that is not there or that the computer refused (GhostexErrors.swift). */
const NO_CONNECTION_CODES: ReadonlySet<string> = new Set(['E_NOT_CONNECTED', 'E_UNREACHABLE', 'E_REFUSED']);
/** The native layer's words when the computer ended an SCP or exec upload with an exit status (SSHUpload.swift). */
const SEND_EXIT_STATUS_TEXT = /\bupload failed with exit status -?\d+/iu;

export type UploadFailureNotice = { title: string; message: string };

/**
 * CDXC:RemoteMachines 2026-11-28 WHY: one notice, "Ghostex couldn't upload it to the computer. Try again.", stood for
 * every failure, also when the file had arrived and only its link failed (sending it again puts it there twice), and
 * nothing recorded which step failed. Each step's failure now reaches this notice and the app log apart. The notice
 * names the step and the reason with the computer's name; a computer's or the native layer's own text stays out of
 * it (card rule: raw output only behind Details) and goes to the log; only the app's own words (`OwnUploadError`
 * `other`) are added to the fallback.
 */
export function uploadFailureNotice(error: unknown, computer: string): UploadFailureNotice {
  const notSent = (message: string): UploadFailureNotice => ({ title: UploadFailedCopy.title, message });
  if (!(error instanceof UploadStepError)) return notSent(UploadFailedCopy.other(null));
  if (error.step === 'reference') {
    return { title: UploadFailedCopy.linkMissingTitle, message: UploadFailedCopy.linkMissing(computer) };
  }
  const step = error.step;
  if (error.script !== undefined) return notSent(UploadFailedCopy.refused(computer, 'path'));
  const failure = error.failure;
  if (failure instanceof OwnUploadError) {
    if (failure.kind === 'deadline') return notSent(UploadFailedCopy.timedOut(computer, step));
    if (failure.kind === 'noProgress') return notSent(UploadFailedCopy.noProgress(computer));
    return notSent(UploadFailedCopy.other(failure.message));
  }
  const code = errorCode(failure);
  if (code !== null && NO_CONNECTION_CODES.has(code)) {
    return notSent(UploadFailedCopy.connectionDropped(computer, step));
  }
  if (code === 'E_TIMEOUT') return notSent(UploadFailedCopy.timedOut(computer, step));
  if (step === 'send' && code === 'E_SFTP_FAILED' && SEND_EXIT_STATUS_TEXT.test(error.message)) {
    return notSent(UploadFailedCopy.refused(computer, 'send'));
  }
  return notSent(UploadFailedCopy.other(null));
}

/**
 * 'linkNotSent': the file is on the computer but the terminal had no link, so its reference was not typed; the
 * terminal's not-sent sign names it, and the upload is not a failure.
 */
export type AttachmentUploadResult = 'sent' | 'linkNotSent' | 'cancelled';

/**
 * Delivers the finished `[Title](remotePath)` reference. The terminal view
 * types it into the PTY; the Session Chat view has no PTY in front of the
 * user, so it sends the reference as a chat message instead.
 */
export type AttachmentReferenceSink = (reference: string) => Promise<void>;

/**
 * Everything after a picker hands back one local asset: send it to the
 * computer and deliver the markdown-style reference. Shared by the
 * document-picker and photo-library entry points so both produce identical
 * references and share the per-kind title counters. A failed step is logged
 * once and thrown as an `UploadStepError`.
 */
async function sendPickedAttachment(
  machineId: string,
  sessionKey: string,
  picked: { localUri: string; name: string; isImage: boolean },
  deliver?: AttachmentReferenceSink,
): Promise<AttachmentUploadResult> {
  const epoch = pairingEpoch(machineId);
  const sanitized = sanitizeAttachmentFilename(picked.name);
  // This upload's own names, kept out of its log entry (`logUploadFailure`); its path on the computer once known.
  const fileNames = [picked.name, sanitized, picked.localUri, localPathFromUri(picked.localUri)];
  try {
    const target: UploadTarget = {
      folder: 't',
      // Six random characters, as the path script's mktemp puts there.
      head: `upload-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}-`,
      tail: sanitized,
      pathScript: { posix: remoteAttachmentPathScript(sanitized), powershell: windowsAttachmentPath(sanitized) },
    };
    const remotePath = await sendFileToComputer(machineId, epoch, picked.localUri, target, fileNames);

    const title = picked.isImage ? `Image #${++imageCounter}` : `File #${++fileCounter}`;
    const reference = `[${title}](${remotePath})`;
    if (deliver !== undefined) {
      await inStep('reference', () => deliver(reference));
      return 'sent';
    }
    // No trailing newline, per spec.
    return (await inStep('reference', () => sendNamedText(sessionKey, reference, { kind: 'link', title })))
      ? 'sent'
      : 'linkNotSent';
  } catch (error) {
    if (error instanceof UploadStepError) {
      logUploadFailure(
        machineId,
        deliver === undefined ? 'terminal view' : 'terminal view, chat mode',
        error,
        fileNames,
      );
    }
    throw error;
  }
}

/**
 * Pick one document, stage a remote path, upload, and deliver the
 * markdown-style reference through `deliver` (default: type it into the
 * terminal). Throws an `UploadStepError`, already logged, on failure (the
 * caller shows `uploadFailureNotice`); resolves 'cancelled' when the picker
 * was dismissed.
 */
export async function pickAndSendAttachment(
  machineId: string,
  sessionKey: string,
  deliver?: AttachmentReferenceSink,
): Promise<AttachmentUploadResult> {
  const result = await DocumentPicker.getDocumentAsync({
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return 'cancelled';
  const asset = result.assets[0];
  if (asset === undefined) return 'cancelled';

  return sendPickedAttachment(
    machineId,
    sessionKey,
    {
      localUri: asset.uri,
      name: asset.name,
      isImage: asset.mimeType?.startsWith('image/') === true,
    },
    deliver,
  );
}

/** Extension for a photo-library asset whose name the picker did not supply. */
function imageAssetExtension(mimeType: string | undefined): string {
  const subtype = mimeType?.startsWith('image/') === true ? mimeType.slice('image/'.length) : '';
  const cleaned = subtype.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned.length === 0 || !/^[a-z0-9]+$/.test(cleaned)) return 'jpg';
  return cleaned === 'jpeg' ? 'jpg' : cleaned;
}

/**
 * Photo-library counterpart of `pickAndSendAttachment`. iOS presents PHPicker,
 * which runs out of process and needs no photo-library permission request;
 * Android presents the system photo picker. Single selection, no editing, so
 * the asset arrives as the original file.
 */
export async function pickAndSendImageAttachment(
  machineId: string,
  sessionKey: string,
  deliver?: AttachmentReferenceSink,
): Promise<AttachmentUploadResult> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: false,
    allowsEditing: false,
  });
  if (result.canceled) return 'cancelled';
  const asset = result.assets?.[0];
  if (asset === undefined) return 'cancelled';

  const uriName = asset.uri.split('?')[0]?.split('/').pop()?.trim() ?? '';
  const name =
    asset.fileName !== null && asset.fileName !== undefined && asset.fileName.trim().length > 0
      ? asset.fileName
      : uriName.length > 0
        ? uriName
        : `image.${imageAssetExtension(asset.mimeType)}`;

  return sendPickedAttachment(machineId, sessionKey, { localUri: asset.uri, name, isImage: true }, deliver);
}
