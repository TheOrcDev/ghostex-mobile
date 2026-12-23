/**
 * Remote screen Files API and transfer manager: talks directly to the viewed computer's screen
 * helper HTTP routes (`/api/remoteScreen/<ticket>/files/{list,download,upload}`), mirroring the
 * desktop viewer's `screen_link.rs` and `files_panel.rs`.
 *
 * Transfers live in a module-scoped store keyed by the viewer's ticket base URL so closing the
 * Files sheet never stops an active upload or download, and the viewer bar can show an active
 * indicator dot on Controls until every transfer settles.
 */

import { Directory, File, Paths, UploadType } from 'expo-file-system';
import { Platform } from 'react-native';
import { create } from 'zustand';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { RemoteScreenFilesErrorCopy } from '../copy/remoteScreen';
import { extensionOf } from '../docs/paths';
import { openInPhoneApp } from '../files/handToPhone';
import { IMAGE_EXTENSIONS } from '../files/preview';

const LIST_TIMEOUT_MS = 30_000;
const DOWNLOAD_CACHE_DIR = 'remote-screen-files';
const KEPT_FINISHED_TRANSFERS = 12;
const EMPTY_TRANSFERS: readonly RemoteTransfer[] = [];

/** One file or folder returned by `GET files/list`. */
export type RemoteSharedEntry = {
  name: string;
  dir: boolean;
  size: number;
  /** Modification time in milliseconds since epoch. */
  mtime: number;
};

export type RemoteFilesListing = {
  path: string;
  entries: RemoteSharedEntry[];
};

/** What the computer allows for this session (from `hello.files`, adjusted by lease permissions). */
export type RemoteFilesCapabilities = {
  upload: boolean;
  download: boolean;
  /** Initial folder relative to the shared root (typically `"Downloads"`). */
  dir: string;
};

export type RemoteTransferDirection = 'upload' | 'download';
export type RemoteTransferStatus = 'running' | 'done' | 'failed';
export type RemoteTransferOpenKind = 'picture' | 'pdf' | 'share';

/** One file chosen on the phone to upload into the currently open remote folder. */
export type RemotePickedUpload = {
  uri: string;
  name: string;
  size?: number | null;
  mimeType?: string | null;
};

export type RemoteTransfer = {
  id: string;
  viewerKey: string;
  direction: RemoteTransferDirection;
  name: string;
  remotePath: string;
  folder: string;
  isFolderZip: boolean;
  localUri: string | null;
  totalBytes: number;
  bytesMoved: number;
  /** Whole percentage 0..100 when totalBytes > 0, else null (e.g. streamed folder zip). */
  percent: number | null;
  status: RemoteTransferStatus;
  error: string | null;
  openKind: RemoteTransferOpenKind | null;
  mimeType: string | null;
  createdAtMs: number;
};

export type RemoteDownloadHandle = {
  promise: Promise<{ localUri: string }>;
  cancel: () => void;
};

export type RemoteUploadHandle = {
  promise: Promise<{ status: number; body: string }>;
  cancel: () => void;
};

/** Injectable transport so transfer logic can be tested without native network calls. */
export type RemoteFilesTransport = {
  fetchFn: typeof fetch;
  download: (params: {
    url: string;
    fileName: string;
    transferId: string;
    onProgress: (bytesWritten: number, totalBytes: number) => void;
  }) => RemoteDownloadHandle;
  upload: (params: {
    url: string;
    localUri: string;
    mimeType?: string | null;
    onProgress: (bytesSent: number, totalBytes: number) => void;
  }) => RemoteUploadHandle;
  cleanupLocalDir: (transferId: string) => void;
};

/** Images that React Native `<Image>` renders in our picture viewer (excludes vector SVG). */
const VIEWABLE_PICTURE_EXTENSIONS = new Set(IMAGE_EXTENSIONS.filter((ext) => ext !== 'svg'));

const MIME_BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  jpe: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  htm: 'text/html',
  xml: 'application/xml',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  key: 'application/vnd.apple.keynote',
  pages: 'application/vnd.apple.pages',
  numbers: 'application/vnd.apple.numbers',
};

/**
 * Splits a viewer URL (`http://127.0.0.1:51234/api/remoteScreen/<ticket>/?bar=1`) into its
 * trailing-slash base URL and any `?token=` query parameter (for standalone voxl links).
 */
export function normalizeViewerBase(viewerUri: string): { baseUrl: string; token: string | null } {
  const withoutHash = viewerUri.split('#')[0] ?? '';
  const queryIndex = withoutHash.indexOf('?');
  const rawBase = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  let token: string | null = null;
  if (queryIndex >= 0) {
    const params = new URLSearchParams(withoutHash.slice(queryIndex + 1));
    const value = params.get('token');
    if (value !== null && value.length > 0) token = value;
  }
  const trimmed = rawBase.replace(/\/+$/u, '');
  return { baseUrl: trimmed.length > 0 ? `${trimmed}/` : '', token };
}

/** Builds `files/list`, `files/download`, or `files/upload` URL under the viewer's ticket base. */
export function buildRemoteFilesUrl(
  viewerUri: string,
  op: 'list' | 'download' | 'upload',
  query: Record<string, string>,
): string {
  const { baseUrl, token } = normalizeViewerBase(viewerUri);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    params.set(key, value);
  }
  if (token !== null && !params.has('token')) {
    params.set('token', token);
  }
  const encoded = params.toString();
  return encoded.length > 0 ? `${baseUrl}files/${op}?${encoded}` : `${baseUrl}files/${op}`;
}

export function joinSharedPath(folder: string, name: string): string {
  const cleanFolder = folder.replace(/^\/+|\/+$/gu, '');
  const cleanName = name.replace(/^\/+|\/+$/gu, '');
  if (cleanFolder.length === 0) return cleanName;
  if (cleanName.length === 0) return cleanFolder;
  return `${cleanFolder}/${cleanName}`;
}

export function parentSharedPath(folder: string): string {
  const clean = folder.replace(/^\/+|\/+$/gu, '');
  const slash = clean.lastIndexOf('/');
  return slash < 0 ? '' : clean.slice(0, slash);
}

export function sharedFolderTitle(folder: string): string {
  const clean = folder.replace(/^\/+|\/+$/gu, '');
  if (clean.length === 0) return 'Home';
  const slash = clean.lastIndexOf('/');
  return slash < 0 ? clean : clean.slice(slash + 1);
}

/**
 * Matches desktop `screen_link.rs`: folders alphabetically (case-insensitive), then files newest
 * first, tie-breaking alphabetically.
 */
export function sortSharedEntries(entries: readonly RemoteSharedEntry[]): RemoteSharedEntry[] {
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    if (a.dir) {
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    }
    if (b.mtime !== a.mtime) return b.mtime - a.mtime;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
}

/**
 * Matches desktop `files_panel.rs` `size_text`: binary KB/MB/GB/TB with one decimal place
 * (`312.0 KB`, `1.8 MB`, `24.6 MB`, `186.0 MB`).
 */
export function formatSharedFileSize(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${Math.round(safe)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'] as const;
  let size = safe / 1024;
  let unit = 0;
  while (size >= 1024 && unit + 1 < units.length) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(1)} ${units[unit]}`;
}

/** Keeps a remote file name safe as a single local file name inside the cache directory. */
export function safeTransferFileName(name: string): string {
  const cleaned = [...name]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code < 0x20 || code === 0x7f || '/\\:*?"<>|'.includes(ch)) return '_';
      return ch;
    })
    .join('')
    .trim()
    .replace(/^\.+|\.+$/gu, '');
  return cleaned.length > 0 ? cleaned : 'download';
}

export function remoteOpenKindForName(name: string): RemoteTransferOpenKind {
  const ext = extensionOf(name);
  if (ext === 'pdf') return 'pdf';
  if (VIEWABLE_PICTURE_EXTENSIONS.has(ext)) return 'picture';
  return 'share';
}

export function mimeTypeForFileName(name: string): string {
  return MIME_BY_EXTENSION[extensionOf(name)] ?? 'application/octet-stream';
}

/** A sentence written for people, not a short internal reason such as `uploads are disabled`. */
function isSentence(text: string): boolean {
  return /^\p{Lu}.*[.!?]$/su.test(text);
}

/**
 * What to say about a refused file request: the computer's own words when they are a sentence,
 * else the phone's words for that status.
 */
export function parseFilesError(body: string, status: number): string {
  const trimmed = body.trim();
  if (trimmed.length > 0) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed.error === 'string' && isSentence(parsed.error.trim())) {
        return parsed.error.trim();
      }
    } catch {
      // Plain text error body (e.g. from gxserver proxy.rs)
    }
    if (isSentence(trimmed)) {
      return trimmed.length > 160 ? `${trimmed.slice(0, 159)}…` : trimmed;
    }
  }
  if (status === 403) return RemoteScreenFilesErrorCopy.notAllowed;
  if (status === 404) return RemoteScreenFilesErrorCopy.notFound;
  if (status === 413) return RemoteScreenFilesErrorCopy.tooLarge;
  if (status === 507) return RemoteScreenFilesErrorCopy.noSpace;
  return status > 0 ? RemoteScreenFilesErrorCopy.httpFailed : RemoteScreenFilesErrorCopy.noAnswer;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  return fallback;
}

/** The system's own download error only carries the status inside its text (`… HTTP 403`). */
function downloadErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message === RemoteScreenFilesErrorCopy.downloadIncomplete) return message;
  const status = /\b([45]\d{2})\b/u.exec(message);
  return status === null ? RemoteScreenFilesErrorCopy.downloadFailed : parseFilesError('', Number(status[1]));
}

/** Lists a shared folder (`""` is the shared root / Home). */
export async function listRemoteFiles(
  viewerUri: string,
  path: string,
  options?: { signal?: AbortSignal; fetchFn?: typeof fetch },
): Promise<RemoteFilesListing> {
  const url = buildRemoteFilesUrl(viewerUri, 'list', { path });
  const fetchFn = options?.fetchFn ?? activeTransport.fetchFn;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LIST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const response = await fetchFn(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(parseFilesError(text, response.status));
    }
    const data = JSON.parse(text) as { path?: unknown; entries?: unknown };
    const resolvedPath = typeof data.path === 'string' ? data.path.replace(/^\/+|\/+$/gu, '') : path;
    const rawEntries = Array.isArray(data.entries) ? data.entries : [];
    const entries: RemoteSharedEntry[] = [];
    for (const item of rawEntries) {
      if (typeof item !== 'object' || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.name !== 'string' || rec.name.length === 0) continue;
      entries.push({
        name: rec.name,
        dir: rec.dir === true,
        size: typeof rec.size === 'number' && Number.isFinite(rec.size) ? rec.size : 0,
        mtime: typeof rec.mtime === 'number' && Number.isFinite(rec.mtime) ? rec.mtime : 0,
      });
    }
    return { path: resolvedPath, entries: sortSharedEntries(entries) };
  } catch (error) {
    if (options?.signal?.aborted) {
      throw error;
    }
    if (controller.signal.aborted) {
      throw new Error(RemoteScreenFilesErrorCopy.noAnswerTryAgain);
    }
    throw new Error(errorMessage(error, RemoteScreenFilesErrorCopy.openFolderTryAgain));
  } finally {
    clearTimeout(timeout);
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export type HandedFileResult = { kind: 'picture'; uri: string; name: string; mediaType: string } | { kind: 'handled' };

/**
 * Hands a completed download to the phone: pictures return metadata for the in-app picture viewer;
 * PDFs open in Quick Look (iOS) or the system PDF app (Android); everything else opens the phone's
 * share sheet.
 */
export async function handDownloadedFileToPhone(
  transfer: Pick<RemoteTransfer, 'localUri' | 'name' | 'remotePath' | 'openKind' | 'mimeType'>,
): Promise<HandedFileResult> {
  if (transfer.localUri === null || transfer.localUri.length === 0) {
    throw new Error(RemoteScreenFilesErrorCopy.downloadUnavailable);
  }
  const openKind = transfer.openKind ?? remoteOpenKindForName(transfer.name);
  const mediaType = transfer.mimeType ?? mimeTypeForFileName(transfer.name);
  if (openKind === 'picture') {
    return { kind: 'picture', uri: transfer.localUri, name: transfer.name, mediaType };
  }
  const file = new File(transfer.localUri);
  if (openKind === 'pdf') {
    await openInPhoneApp(file, 'pdf', transfer.remotePath);
    return { kind: 'handled' };
  }
  if (Platform.OS === 'android') {
    await GhostexNative.shareContentUri(file.contentUri, mediaType);
  } else {
    await GhostexNative.shareFile(file.uri);
  }
  return { kind: 'handled' };
}

function transferCacheFolder(transferId: string): Directory {
  return new Directory(Paths.cache, DOWNLOAD_CACHE_DIR, transferId);
}

const defaultTransport: RemoteFilesTransport = {
  fetchFn: fetch,
  download({ url, fileName, transferId, onProgress }) {
    const folder = transferCacheFolder(transferId);
    if (!folder.exists) folder.create({ intermediates: true });
    const destination = new File(folder, safeTransferFileName(fileName));
    if (destination.exists) destination.delete();
    // Foreground session stays in-process over the loopback tunnel with immediate progress and cancel.
    const task = File.createDownloadTask(url, destination, {
      sessionType: 'foreground',
      onProgress: ({ bytesWritten, totalBytes }) => onProgress(bytesWritten, totalBytes),
    });
    const promise = task
      .downloadAsync()
      .then((downloaded) => {
        if (downloaded === null) {
          throw new Error(RemoteScreenFilesErrorCopy.downloadIncomplete);
        }
        return { localUri: downloaded.uri };
      })
      .finally(() => {
        try {
          task.release();
        } catch {
          // Already released or unsupported.
        }
      });
    return {
      promise,
      cancel: () => {
        try {
          task.cancel();
        } catch {
          // Ignore double-cancel.
        }
      },
    };
  },
  upload({ url, localUri, mimeType, onProgress }) {
    const file = new File(localUri);
    const task = file.createUploadTask(url, {
      httpMethod: 'PUT',
      uploadType: UploadType.BINARY_CONTENT,
      headers: {
        'X-Voxl-Upload': '1',
        'Content-Type': mimeType && mimeType.length > 0 ? mimeType : 'application/octet-stream',
      },
      sessionType: 'foreground',
      onProgress: ({ bytesSent, totalBytes }) => onProgress(bytesSent, totalBytes),
    });
    const promise = task
      .uploadAsync()
      .then((result) => ({ status: result.status, body: result.body }))
      .finally(() => {
        try {
          task.release();
        } catch {
          // Already released or unsupported.
        }
      });
    return {
      promise,
      cancel: () => {
        try {
          task.cancel();
        } catch {
          // Ignore double-cancel.
        }
      },
    };
  },
  cleanupLocalDir(transferId) {
    try {
      const folder = transferCacheFolder(transferId);
      if (folder.exists) folder.delete();
    } catch {
      // Cache cleanup is best-effort.
    }
  },
};

let activeTransport: RemoteFilesTransport = defaultTransport;

/** Test hook: overrides the network/file transport for unit tests (pass `null` to restore). */
export function setRemoteFilesTransportForTesting(transport: Partial<RemoteFilesTransport> | null): void {
  activeTransport = transport === null ? defaultTransport : { ...defaultTransport, ...transport };
}

type QueuedUpload = {
  transferId: string;
  viewerUri: string;
  viewerKey: string;
  folder: string;
  file: RemotePickedUpload;
};

type DownloadMeta = {
  viewerUri: string;
  viewerKey: string;
  entry: RemoteSharedEntry;
  folder: string;
};

const activeHandles = new Map<string, () => void>();
const cancelledIds = new Set<string>();
const uploadQueues = new Map<string, QueuedUpload[]>();
const uploadBusy = new Set<string>();
const retryUploadMeta = new Map<string, QueuedUpload>();
const retryDownloadMeta = new Map<string, DownloadMeta>();
let transferSeq = 0;

function nextTransferId(): string {
  transferSeq += 1;
  return `tr-${Date.now().toString(36)}-${transferSeq}`;
}

function viewerKeyFor(viewerUri: string): string {
  return normalizeViewerBase(viewerUri).baseUrl;
}

function computePercent(bytesMoved: number, totalBytes: number): number | null {
  if (totalBytes <= 0) return null;
  return Math.max(0, Math.min(100, Math.floor((bytesMoved * 100) / totalBytes)));
}

function trimFinishedTransfers(list: readonly RemoteTransfer[]): RemoteTransfer[] {
  const running = list.filter((item) => item.status === 'running');
  const finished = list.filter((item) => item.status !== 'running');
  if (finished.length <= KEPT_FINISHED_TRANSFERS) return [...list];
  const dropSet = new Set(finished.slice(KEPT_FINISHED_TRANSFERS).map((item) => item.id));
  for (const droppedId of dropSet) {
    retryUploadMeta.delete(droppedId);
    retryDownloadMeta.delete(droppedId);
    activeTransport.cleanupLocalDir(droppedId);
  }
  return list.filter((item) => !dropSet.has(item.id));
}

type RemoteScreenFilesState = {
  transfersByViewer: Record<string, RemoteTransfer[]>;
  folderByViewer: Record<string, string>;
  lastUploadCompletedByViewer: Record<string, { folder: string; at: number } | undefined>;
  setFolder: (viewerUri: string, folder: string) => void;
  startDownload: (
    viewerUri: string,
    entry: RemoteSharedEntry,
    folder: string,
    options?: { onCompleted?: (transfer: RemoteTransfer) => void },
  ) => string;
  startUploads: (viewerUri: string, files: readonly RemotePickedUpload[], folder: string) => string[];
  cancelTransfer: (viewerUri: string, transferId: string) => void;
  retryTransfer: (
    viewerUri: string,
    transferId: string,
    options?: { onCompleted?: (transfer: RemoteTransfer) => void },
  ) => void;
  clearViewer: (viewerUri: string) => void;
};

function updateTransferList(viewerKey: string, updater: (current: RemoteTransfer[]) => RemoteTransfer[]): void {
  useRemoteScreenFilesStore.setState((state) => {
    const current = state.transfersByViewer[viewerKey] ?? [];
    const next = trimFinishedTransfers(updater(current));
    return {
      transfersByViewer: {
        ...state.transfersByViewer,
        [viewerKey]: next,
      },
    };
  });
}

function patchTransfer(viewerKey: string, transferId: string, patch: Partial<RemoteTransfer>): RemoteTransfer | null {
  let updated: RemoteTransfer | null = null;
  updateTransferList(viewerKey, (current) =>
    current.map((item) => {
      if (item.id !== transferId) return item;
      updated = { ...item, ...patch };
      return updated;
    }),
  );
  return updated;
}

type TransferHandle<T> = { promise: Promise<T>; cancel: () => void };

function startTransfer<T>(start: () => TransferHandle<T>): TransferHandle<T> {
  try {
    return start();
  } catch (error) {
    return { promise: Promise.reject(error), cancel: () => undefined };
  }
}

function runDownloadTask(
  transferId: string,
  meta: DownloadMeta,
  onCompleted?: (transfer: RemoteTransfer) => void,
): void {
  const { viewerUri, viewerKey, entry, folder } = meta;
  const remotePath = joinSharedPath(folder, entry.name);
  const saveName = entry.dir ? `${entry.name}.zip` : entry.name;
  const url = buildRemoteFilesUrl(viewerUri, 'download', { path: remotePath });
  const knownSize = entry.dir ? 0 : Math.max(0, entry.size);

  // A full disk throws before there is a promise, which would leave the row running for good.
  const handle = startTransfer(() =>
    activeTransport.download({
      url,
      fileName: saveName,
      transferId,
      onProgress: (bytesWritten, reportedTotal) => {
        if (cancelledIds.has(transferId)) return;
        const totalBytes = reportedTotal > 0 ? reportedTotal : knownSize;
        patchTransfer(viewerKey, transferId, {
          bytesMoved: Math.max(0, bytesWritten),
          totalBytes,
          percent: computePercent(bytesWritten, totalBytes),
        });
      },
    }),
  );
  activeHandles.set(transferId, handle.cancel);

  void handle.promise
    .then(({ localUri }) => {
      activeHandles.delete(transferId);
      if (cancelledIds.delete(transferId)) {
        activeTransport.cleanupLocalDir(transferId);
        return;
      }
      const completed = patchTransfer(viewerKey, transferId, {
        status: 'done',
        localUri,
        percent: 100,
        error: null,
      });
      if (completed !== null && onCompleted !== undefined) {
        onCompleted(completed);
      }
    })
    .catch((error) => {
      activeHandles.delete(transferId);
      activeTransport.cleanupLocalDir(transferId);
      if (cancelledIds.delete(transferId)) {
        updateTransferList(viewerKey, (current) => current.filter((item) => item.id !== transferId));
        return;
      }
      patchTransfer(viewerKey, transferId, {
        status: 'failed',
        error: downloadErrorMessage(error),
      });
    });
}

function pumpUploads(viewerKey: string): void {
  if (uploadBusy.has(viewerKey)) return;
  const queue = uploadQueues.get(viewerKey);
  const next = queue?.shift();
  if (next === undefined) return;
  if (cancelledIds.delete(next.transferId)) {
    pumpUploads(viewerKey);
    return;
  }

  uploadBusy.add(viewerKey);
  const { transferId, viewerUri, folder, file } = next;
  const safeName = safeTransferFileName(file.name);
  const url = buildRemoteFilesUrl(viewerUri, 'upload', { path: folder, name: safeName });
  const knownSize = typeof file.size === 'number' && file.size > 0 ? file.size : 0;

  const handle = startTransfer(() =>
    activeTransport.upload({
      url,
      localUri: file.uri,
      mimeType: file.mimeType ?? mimeTypeForFileName(safeName),
      onProgress: (bytesSent, reportedTotal) => {
        if (cancelledIds.has(transferId)) return;
        const totalBytes = reportedTotal > 0 ? reportedTotal : knownSize;
        patchTransfer(viewerKey, transferId, {
          bytesMoved: Math.max(0, bytesSent),
          totalBytes,
          percent: computePercent(bytesSent, totalBytes),
        });
      },
    }),
  );
  activeHandles.set(transferId, handle.cancel);

  void handle.promise
    .then(({ status, body }) => {
      activeHandles.delete(transferId);
      if (cancelledIds.delete(transferId)) return;
      if (status >= 200 && status < 300) {
        let savedName = safeName;
        try {
          const parsed = JSON.parse(body) as { path?: unknown };
          if (typeof parsed.path === 'string' && parsed.path.length > 0) {
            const tail = parsed.path.split('/').pop();
            if (tail && tail.length > 0) savedName = tail;
          }
        } catch {
          // Keep original filename.
        }
        patchTransfer(viewerKey, transferId, {
          name: savedName,
          status: 'done',
          percent: 100,
          error: null,
        });
        useRemoteScreenFilesStore.setState((state) => ({
          lastUploadCompletedByViewer: {
            ...state.lastUploadCompletedByViewer,
            [viewerKey]: { folder, at: Date.now() },
          },
        }));
      } else {
        patchTransfer(viewerKey, transferId, {
          status: 'failed',
          error: parseFilesError(body, status),
        });
      }
    })
    .catch(() => {
      activeHandles.delete(transferId);
      if (cancelledIds.delete(transferId)) {
        updateTransferList(viewerKey, (current) => current.filter((item) => item.id !== transferId));
        return;
      }
      patchTransfer(viewerKey, transferId, {
        status: 'failed',
        error: RemoteScreenFilesErrorCopy.uploadFailed,
      });
    })
    .finally(() => {
      uploadBusy.delete(viewerKey);
      pumpUploads(viewerKey);
    });
}

export const useRemoteScreenFilesStore = create<RemoteScreenFilesState>(() => ({
  transfersByViewer: {},
  folderByViewer: {},
  lastUploadCompletedByViewer: {},

  setFolder(viewerUri, folder) {
    const key = viewerKeyFor(viewerUri);
    if (key.length === 0) return;
    useRemoteScreenFilesStore.setState((state) => ({
      folderByViewer: { ...state.folderByViewer, [key]: folder },
    }));
  },

  startDownload(viewerUri, entry, folder, options) {
    const viewerKey = viewerKeyFor(viewerUri);
    const id = nextTransferId();
    const saveName = entry.dir ? `${entry.name}.zip` : entry.name;
    const remotePath = joinSharedPath(folder, entry.name);
    const totalBytes = entry.dir ? 0 : Math.max(0, entry.size);
    const transfer: RemoteTransfer = {
      id,
      viewerKey,
      direction: 'download',
      name: saveName,
      remotePath,
      folder,
      isFolderZip: entry.dir,
      localUri: null,
      totalBytes,
      bytesMoved: 0,
      percent: totalBytes > 0 ? 0 : null,
      status: 'running',
      error: null,
      openKind: remoteOpenKindForName(saveName),
      mimeType: mimeTypeForFileName(saveName),
      createdAtMs: Date.now(),
    };
    const meta: DownloadMeta = { viewerUri, viewerKey, entry, folder };
    retryDownloadMeta.set(id, meta);
    updateTransferList(viewerKey, (current) => [transfer, ...current]);
    runDownloadTask(id, meta, options?.onCompleted);
    return id;
  },

  startUploads(viewerUri, files, folder) {
    const viewerKey = viewerKeyFor(viewerUri);
    if (viewerKey.length === 0 || files.length === 0) return [];
    const queue = uploadQueues.get(viewerKey) ?? [];
    uploadQueues.set(viewerKey, queue);
    const createdIds: string[] = [];
    const newTransfers: RemoteTransfer[] = [];

    for (const file of files) {
      const id = nextTransferId();
      const safeName = safeTransferFileName(file.name);
      const totalBytes = typeof file.size === 'number' && file.size > 0 ? file.size : 0;
      const transfer: RemoteTransfer = {
        id,
        viewerKey,
        direction: 'upload',
        name: safeName,
        remotePath: joinSharedPath(folder, safeName),
        folder,
        isFolderZip: false,
        localUri: file.uri,
        totalBytes,
        bytesMoved: 0,
        percent: totalBytes > 0 ? 0 : null,
        status: 'running',
        error: null,
        openKind: null,
        mimeType: file.mimeType ?? mimeTypeForFileName(safeName),
        createdAtMs: Date.now(),
      };
      const item: QueuedUpload = { transferId: id, viewerUri, viewerKey, folder, file };
      retryUploadMeta.set(id, item);
      queue.push(item);
      createdIds.push(id);
      newTransfers.push(transfer);
    }

    updateTransferList(viewerKey, (current) => [...newTransfers.reverse(), ...current]);
    pumpUploads(viewerKey);
    return createdIds;
  },

  cancelTransfer(viewerUri, transferId) {
    const viewerKey = viewerKeyFor(viewerUri);
    cancelledIds.add(transferId);
    const queue = uploadQueues.get(viewerKey);
    if (queue !== undefined) {
      const idx = queue.findIndex((item) => item.transferId === transferId);
      if (idx >= 0) queue.splice(idx, 1);
    }
    const cancel = activeHandles.get(transferId);
    if (cancel !== undefined) {
      activeHandles.delete(transferId);
      cancel();
    }
    retryUploadMeta.delete(transferId);
    retryDownloadMeta.delete(transferId);
    activeTransport.cleanupLocalDir(transferId);
    updateTransferList(viewerKey, (current) => current.filter((item) => item.id !== transferId));
  },

  retryTransfer(viewerUri, transferId, options) {
    const viewerKey = viewerKeyFor(viewerUri);
    cancelledIds.delete(transferId);
    const downloadMeta = retryDownloadMeta.get(transferId);
    if (downloadMeta !== undefined) {
      patchTransfer(viewerKey, transferId, {
        status: 'running',
        error: null,
        bytesMoved: 0,
        percent: downloadMeta.entry.dir || downloadMeta.entry.size <= 0 ? null : 0,
      });
      runDownloadTask(transferId, downloadMeta, options?.onCompleted);
      return;
    }
    const uploadMeta = retryUploadMeta.get(transferId);
    if (uploadMeta !== undefined) {
      patchTransfer(viewerKey, transferId, {
        status: 'running',
        error: null,
        bytesMoved: 0,
        percent: typeof uploadMeta.file.size === 'number' && uploadMeta.file.size > 0 ? 0 : null,
      });
      const queue = uploadQueues.get(viewerKey) ?? [];
      uploadQueues.set(viewerKey, queue);
      queue.push(uploadMeta);
      pumpUploads(viewerKey);
    }
  },

  clearViewer(viewerUri) {
    const viewerKey = viewerKeyFor(viewerUri);
    if (viewerKey.length === 0) return;
    const current = useRemoteScreenFilesStore.getState().transfersByViewer[viewerKey] ?? [];
    for (const transfer of current) {
      cancelledIds.add(transfer.id);
      const cancel = activeHandles.get(transfer.id);
      if (cancel !== undefined) {
        activeHandles.delete(transfer.id);
        cancel();
      }
      retryUploadMeta.delete(transfer.id);
      retryDownloadMeta.delete(transfer.id);
      activeTransport.cleanupLocalDir(transfer.id);
    }
    uploadQueues.delete(viewerKey);
    uploadBusy.delete(viewerKey);
    useRemoteScreenFilesStore.setState((state) => {
      const nextTransfers = { ...state.transfersByViewer };
      const nextFolders = { ...state.folderByViewer };
      const nextUploads = { ...state.lastUploadCompletedByViewer };
      delete nextTransfers[viewerKey];
      delete nextFolders[viewerKey];
      delete nextUploads[viewerKey];
      return {
        transfersByViewer: nextTransfers,
        folderByViewer: nextFolders,
        lastUploadCompletedByViewer: nextUploads,
      };
    });
  },
}));

/** Current session's transfer rows (newest first). */
export function useRemoteScreenTransfers(viewerUri: string | null): readonly RemoteTransfer[] {
  const key = viewerUri ? viewerKeyFor(viewerUri) : '';
  return useRemoteScreenFilesStore((state) =>
    key ? (state.transfersByViewer[key] ?? EMPTY_TRANSFERS) : EMPTY_TRANSFERS,
  );
}

/** True while any upload or download for this viewer is still running (drives the Controls accent dot). */
export function useHasActiveRemoteTransfers(viewerUri: string | null): boolean {
  const key = viewerUri ? viewerKeyFor(viewerUri) : '';
  return useRemoteScreenFilesStore((state) => {
    if (!key) return false;
    const list = state.transfersByViewer[key];
    return list !== undefined && list.some((item) => item.status === 'running');
  });
}

/** Remembers the last opened folder while the session stays open. */
export function useRemoteScreenFolder(viewerUri: string | null, defaultDir = 'Downloads'): string {
  const key = viewerUri ? viewerKeyFor(viewerUri) : '';
  return useRemoteScreenFilesStore((state) => {
    if (!key) return defaultDir;
    return state.folderByViewer[key] ?? defaultDir;
  });
}
