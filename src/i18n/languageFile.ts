/**
 * The phone's language files: downloaded from the phone update server when a language is picked, checked against the
 * fingerprint the app's bundle carries (`languageFiles.json`, made by scripts/build-language-files.mjs), and kept in
 * the app's documents as `languages/<code>-<sha256>.json`.
 *
 * CDXC:Languages 2026-12-03 DECISION: the user picked "Phone: download its language too (not bundled)", "Language
 * row while downloading: status line" and "English stays built in". From the app-size page: download from the same
 * server as phone updates (ota.ghostex.dev), check the file against the fingerprint the signed update names, English
 * until it arrives; offline or failed, English (or the previous version) until it arrives, tried again at the next
 * start and on Try again. A file whose words changed has a new fingerprint, so an update downloads it again while the
 * previous version stays in use, and the previous version is deleted once the new one is in place.
 */
import Constants from 'expo-constants';
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { sha256 } from '../machines/sha256';
import FINGERPRINTS from './languageFiles.json';

/**
 * Why a language file did not arrive, as the computer names it (packages/gx-protocol/src/download_failure.rs).
 *
 * CDXC:Languages 2026-12-10 DECISION: issue #1538; the user picked "build the notice": a failed download says it failed
 * and why (offline, blocked, server error, checksum), with Try again, and the raw error only behind Details. The phone
 * matches the computer's Language card.
 */
export type DownloadFailureReason = 'offline' | 'blocked' | 'server' | 'checksum' | 'other';

export type LanguageFileStatus =
  | { phase: 'idle' }
  | { phase: 'downloading'; code: string; sizeBytes: number }
  | { phase: 'failed'; code: string; error: string; reason: DownloadFailureReason };

/** One plain sentence per reason: why, and what to do. */
export const DOWNLOAD_FAILURE_SENTENCES: Record<DownloadFailureReason, string> = {
  offline: "This phone couldn't reach the download server, so check its internet connection and try again.",
  blocked: 'Something on your network blocked the download, such as a firewall or proxy, so try another network.',
  server: 'The download server answered with an error, which usually clears up in a few minutes.',
  checksum:
    "The file that arrived didn't match what Ghostex expects, so it wasn't used; a network filter may have changed it.",
  other: 'Open Details to see what went wrong, then try again.',
};

class LanguageDownloadError extends Error {
  constructor(
    message: string,
    readonly reason: DownloadFailureReason,
  ) {
    super(message);
  }
}

/** The reason a failed request names: an HTTP status when it carries one, else it never reached the server. */
function requestReason(message: string): DownloadFailureReason {
  const status = /\b([45]\d\d)\b/u.exec(message)?.[1];
  if (status === undefined) return 'offline';
  return ['401', '403', '407', '451'].includes(status) ? 'blocked' : 'server';
}

type Fingerprint = { sha256: string; size: number };
type Table = Readonly<Record<string, string>>;

const DEFAULT_SERVER = 'https://ota.ghostex.dev';

let status: LanguageFileStatus = { phase: 'idle' };
const statusListeners = new Set<() => void>();
const inFlight = new Map<string, Promise<Table | null>>();

function setStatus(next: LanguageFileStatus): void {
  status = next;
  for (const listener of statusListeners) listener();
}

/** The download of the picked language's file, for the Language row's status line. */
export function useLanguageFileStatus(): LanguageFileStatus {
  return useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => status,
  );
}

/** The update server the phone's updates come from (`.../v1/manifest/production` without its path). */
function server(): string {
  const override = process.env.EXPO_PUBLIC_GHOSTEX_LANGUAGE_SERVER;
  if (override) return override.replace(/\/+$/u, '');
  const manifestUrl = Constants.expoConfig?.updates?.url;
  const match = manifestUrl === undefined ? null : /^(.*)\/v1\/manifest\/[^/]+$/u.exec(manifestUrl);
  return match?.[1] ?? DEFAULT_SERVER;
}

function fingerprint(code: string): Fingerprint | null {
  return (FINGERPRINTS as Record<string, Fingerprint>)[code] ?? null;
}

function folder(): Directory {
  return new Directory(Paths.document, 'languages');
}

function parse(text: string): Table | null {
  const parsed: unknown = JSON.parse(text);
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Table) : null;
}

/** This language's files on the phone other than `keep`, newest first. */
function otherVersions(code: string, keep: string): File[] {
  const dir = folder();
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((entry): entry is File => entry instanceof File)
    .filter((file) => file.name.startsWith(`${code}-`) && file.name !== keep)
    .sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0));
}

/** The file of `code` already on the phone: the current version, else (`allowOlder`) the newest older one. */
export function readLanguageFile(code: string, allowOlder: boolean): Table | null {
  const expected = fingerprint(code);
  if (expected === null) return null;
  const name = `${code}-${expected.sha256}.json`;
  try {
    const current = new File(folder(), name);
    if (current.exists && current.size === expected.size) return parse(current.textSync());
    if (!allowOlder) return null;
    for (const file of otherVersions(code, name)) {
      try {
        const table = parse(file.textSync());
        if (table !== null) return table;
      } catch {
        // An unreadable old file is skipped.
      }
    }
  } catch {
    // A file that cannot be read is downloaded again.
  }
  return null;
}

async function download(code: string, expected: Fingerprint): Promise<Table> {
  const dir = folder();
  if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
  const name = `${code}-${expected.sha256}.json`;
  const partial = new File(dir, `.download-${name}`);
  if (partial.exists) partial.delete();
  let downloaded: File;
  try {
    downloaded = await File.downloadFileAsync(`${server()}/v1/assets/${expected.sha256}`, partial, {
      idempotent: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new LanguageDownloadError(`Could not reach the update server: ${message}`, requestReason(message));
  }
  try {
    if (!downloaded.exists || downloaded.size !== expected.size) {
      throw new LanguageDownloadError('The language file is not the size this app expects.', 'checksum');
    }
    const text = await downloaded.text();
    const digest = Array.from(sha256(new TextEncoder().encode(text)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    if (digest !== expected.sha256) {
      throw new LanguageDownloadError("The language file doesn't match this app's fingerprint.", 'checksum');
    }
    const table = parse(text);
    if (table === null) throw new LanguageDownloadError('The language file is unreadable.', 'checksum');
    const final = new File(dir, name);
    if (final.exists) final.delete();
    downloaded.move(final);
    for (const old of otherVersions(code, name)) {
      try {
        old.delete();
      } catch {
        // An old file that cannot be deleted now is deleted after the next download.
      }
    }
    return table;
  } catch (error) {
    try {
      if (downloaded.exists) downloaded.delete();
    } catch {
      // Best-effort cleanup of a download that did not check out.
    }
    throw error;
  }
}

/**
 * Downloads `code`'s current file when the phone does not have it; resolves with its lines, or `null` when it could
 * not (the status says why). One download per language at a time.
 */
export function ensureLanguageFile(code: string): Promise<Table | null> {
  const expected = fingerprint(code);
  if (expected === null) return Promise.resolve(null);
  const pending = inFlight.get(code);
  if (pending !== undefined) return pending;
  const task = (async (): Promise<Table | null> => {
    setStatus({ phase: 'downloading', code, sizeBytes: expected.size });
    try {
      const table = await download(code, expected);
      setStatus({ phase: 'idle' });
      return table;
    } catch (error) {
      setStatus({
        phase: 'failed',
        code,
        error: error instanceof Error ? error.message : String(error),
        reason: error instanceof LanguageDownloadError ? error.reason : 'other',
      });
      return null;
    } finally {
      inFlight.delete(code);
    }
  })();
  inFlight.set(code, task);
  return task;
}

/** Clears the status line (English needs no file). */
export function clearLanguageFileStatus(): void {
  if (status.phase !== 'idle') setStatus({ phase: 'idle' });
}
