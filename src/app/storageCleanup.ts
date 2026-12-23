/**
 * Startup cache and AsyncStorage hygiene on the phone (Q1708, 2026-12-16):
 *
 * - Removes a downloaded Android update APK (`ghostex-android.apk`) once the installed version
 *   has caught up (or after 7 days if untracked).
 * - Sweeps leftover cache files older than 7 days from Ghostex's temporary cache folders
 *   (`computer-files`, `shared-in`, `picture-share`, `long-paste`, `handoff`, `files-share`,
 *   `logs-export`, `page-export`) and root `pasted-image-*.png` files, leaving intentional offline
 *   caches (`theme-art`) untouched.
 * - Actively sweeps expired AsyncStorage chat records (`sessionOptions` > 30d, `modelCatalog` > 30d,
 *   `deliveryReceipts` > 90d, `retiredQuestions` > 180d) and enforces entry caps to protect
 *   Android's 6 MiB AsyncStorage limit.
 *
 * Runs once per app launch after a short delay so startup rendering and connections stay fast.
 */

import { Directory, File, Paths } from 'expo-file-system';

import { sweepChatStorage } from '../chat/rust/storage';
import { cleanupStaleDownloadedApk } from '../updates/appUpdateStore';

const DAY_MS = 24 * 60 * 60 * 1_000;
const CACHE_MAX_AGE_MS = 7 * DAY_MS;

/** Temporary cache folders owned by Ghostex where files older than 7 days are safe to drop. */
const EPHEMERAL_CACHE_FOLDERS: readonly string[] = [
  'computer-files',
  'shared-in',
  'picture-share',
  'long-paste',
  'handoff',
  'files-share',
  'logs-export',
  'page-export',
  'remote-screen-files',
  'remote-screen-shots',
];

const PASTED_IMAGE_PATTERN = /^pasted-image-\d+\.png$/u;

let ran = false;

/**
 * Deletes files older than `maxAgeMs` inside `directory` (recursively) and removes any
 * subdirectories that become empty. Never throws.
 */
function pruneCacheTree(directory: Directory, nowMs: number, maxAgeMs: number, removeIfEmpty: boolean): number {
  let removed = 0;
  let entries: (File | Directory)[];
  try {
    if (!directory.exists) return 0;
    entries = directory.list();
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry instanceof Directory) {
      removed += pruneCacheTree(entry, nowMs, maxAgeMs, true);
    } else if (entry instanceof File) {
      try {
        const modified = entry.modificationTime;
        if (typeof modified === 'number' && modified > 0 && nowMs - modified > maxAgeMs) {
          entry.delete();
          removed += 1;
        }
      } catch {
        // Ignore a file currently held open or already gone.
      }
    }
  }
  if (removeIfEmpty) {
    try {
      if (directory.exists && directory.list().length === 0) directory.delete();
    } catch {
      // Leave non-empty or busy folders alone.
    }
  }
  return removed;
}

function prunePastedImages(nowMs: number): number {
  let removed = 0;
  let entries: (File | Directory)[];
  try {
    entries = Paths.cache.list();
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (!(entry instanceof File)) continue;
    if (!PASTED_IMAGE_PATTERN.test(entry.name)) continue;
    try {
      const modified = entry.modificationTime;
      if (typeof modified === 'number' && modified > 0 && nowMs - modified > CACHE_MAX_AGE_MS) {
        entry.delete();
        removed += 1;
      }
    } catch {
      // Ignore files that cannot be removed right now.
    }
  }
  return removed;
}

/** Runs all phone cache and AsyncStorage sweeps once per process. Best-effort, never throws. */
export async function runStartupStorageCleanup(nowMs = Date.now()): Promise<void> {
  if (ran) return;
  ran = true;
  try {
    await cleanupStaleDownloadedApk(nowMs).catch(() => false);
  } catch {
    // Best-effort APK cleanup.
  }
  for (const folderName of EPHEMERAL_CACHE_FOLDERS) {
    try {
      const folder = new Directory(Paths.cache, folderName);
      pruneCacheTree(folder, nowMs, CACHE_MAX_AGE_MS, false);
    } catch {
      // Ignore missing or unreadable cache folders.
    }
  }
  prunePastedImages(nowMs);
  await sweepChatStorage(nowMs).catch(() => 0);
}
