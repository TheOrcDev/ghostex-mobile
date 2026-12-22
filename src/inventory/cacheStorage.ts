/**
 * Per-machine slim session inventory cache on disk (`expo-file-system`).
 *
 * Stored under `Paths.document/gx-inventory-cache/` (one small file per machine), matching
 * `src/chat/rust/storage.ts` and staying completely off Android's 6 MB AsyncStorage limit.
 * Writes are throttled per machine so 5s polls and streaming deltas do not thrash flash storage.
 */

import { Directory, File, Paths } from 'expo-file-system';

import type { GhostexMobileSummary } from '../contract/mobileSummary';
import { isCloudBoxMachineId } from '../cloudBoxes/types';
import { isDemoMachineId } from '../demo/identity';
import { firstProjectIds } from '../spaces/firstProjectIcon';
import {
  decodeCachedSummary,
  encodeCachedSummary,
  INVENTORY_CACHE_MAX_AGE_MS,
  type CachedMachineSummary,
} from './slimSummary';

const CACHE_DIR_NAME = 'gx-inventory-cache';
const CACHE_MAX_ENTRIES = 16;
/** Debounce disk writes per machine so rapid WS deltas coalesce into one write. */
const WRITE_DEBOUNCE_MS = 1_500;
/** Minimum spacing between writes for the same machine after the first live save. */
const WRITE_MIN_INTERVAL_MS = 5_000;

type PendingWrite = {
  timer: ReturnType<typeof setTimeout> | null;
  summary: GhostexMobileSummary;
  fingerprint: string;
};

const pendingWrites = new Map<string, PendingWrite>();
const lastWritten = new Map<string, { fingerprint: string; at: number }>();
const writeGen = new Map<string, number>();
const inFlightWrites = new Map<string, Promise<void>>();

function bumpWriteGen(machineId: string): number {
  const next = (writeGen.get(machineId) ?? 0) + 1;
  writeGen.set(machineId, next);
  return next;
}

function cacheDirectory(): Directory | null {
  try {
    const directory = new Directory(Paths.document, CACHE_DIR_NAME);
    if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
    return directory;
  } catch {
    return null;
  }
}

/** FNV-1a over machineId: filesystem-safe deterministic filename matching `storage.ts`. */
function cacheFileName(machineId: string): string {
  let hash = 0x811c9dc5;
  let second = 0x01000193;
  for (let index = 0; index < machineId.length; index += 1) {
    const unit = machineId.charCodeAt(index);
    hash = Math.imul(hash ^ unit, 0x01000193) >>> 0;
    second = Math.imul(second ^ unit, 0x811c9dc5) >>> 0;
  }
  return `${hash.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}.json`;
}

function shouldCacheMachine(machineId: string): boolean {
  return machineId.length > 0 && !isDemoMachineId(machineId) && !isCloudBoxMachineId(machineId);
}

/** Reads every valid, non-expired cached machine summary in parallel. Never throws. */
export async function readAllCachedInventories(nowMs = Date.now()): Promise<CachedMachineSummary[]> {
  try {
    const directory = new Directory(Paths.document, CACHE_DIR_NAME);
    if (!directory.exists) return [];
    const files = directory
      .list()
      .filter((entry): entry is File => entry instanceof File && entry.name.endsWith('.json'));
    if (files.length === 0) return [];
    const results = await Promise.all(
      files.map(async (file): Promise<CachedMachineSummary | null> => {
        try {
          const modified = file.modificationTime;
          if (typeof modified === 'number' && modified > 0 && nowMs - modified > INVENTORY_CACHE_MAX_AGE_MS) {
            file.delete();
            return null;
          }
          const raw = await file.text();
          const decoded = decodeCachedSummary(raw, nowMs);
          if (decoded === null) {
            file.delete();
            return null;
          }
          return decoded;
        } catch {
          return null;
        }
      }),
    );
    return results.filter((entry): entry is CachedMachineSummary => entry !== null);
  } catch {
    return [];
  }
}

/** Schedules a debounced/throttled write of one machine's slim summary to disk. Never throws. */
export function schedulePersistCachedInventory(
  machineId: string,
  summary: GhostexMobileSummary,
  fingerprint: string,
): void {
  if (!shouldCacheMachine(machineId)) return;
  const previous = lastWritten.get(machineId);
  if (previous !== undefined && previous.fingerprint === fingerprint) return;

  const existing = pendingWrites.get(machineId);
  if (existing !== undefined) {
    existing.summary = summary;
    existing.fingerprint = fingerprint;
    return;
  }

  const now = Date.now();
  // First write of this app run lands quickly so an immediate relaunch already has a warm cache.
  const delay =
    previous === undefined
      ? 250
      : Math.max(WRITE_DEBOUNCE_MS, WRITE_MIN_INTERVAL_MS - (now - previous.at));

  const entry: PendingWrite = { timer: null, summary, fingerprint };
  entry.timer = setTimeout(() => {
    entry.timer = null;
    if (pendingWrites.get(machineId) !== entry) return;
    pendingWrites.delete(machineId);
    void writeCachedInventoryNow(machineId, entry.summary, entry.fingerprint);
  }, delay);
  pendingWrites.set(machineId, entry);
}

function writeCachedInventoryNow(
  machineId: string,
  summary: GhostexMobileSummary,
  fingerprint: string,
): Promise<void> {
  const gen = writeGen.get(machineId) ?? 0;
  const previous = inFlightWrites.get(machineId) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(async () => {
      if ((writeGen.get(machineId) ?? 0) !== gen) return;
      try {
        const now = Date.now();
        const encoded = encodeCachedSummary(machineId, summary, now, firstProjectIds(summary));
        const directory = cacheDirectory();
        if (directory === null) return;
        const file = new File(directory, cacheFileName(machineId));
        if (encoded === null) {
          if (file.exists) file.delete();
          return;
        }
        if ((writeGen.get(machineId) ?? 0) !== gen) return;
        if (!file.exists) file.create({ intermediates: true, overwrite: true });
        await file.write(encoded);
        if ((writeGen.get(machineId) ?? 0) !== gen) {
          // Machine cache was deleted/re-paired while `file.write` was in flight: remove recreated file.
          try {
            if (file.exists) file.delete();
          } catch {
            // Best-effort cleanup.
          }
          return;
        }
        lastWritten.set(machineId, { fingerprint, at: now });
        pruneCacheFiles(directory, now);
      } catch {
        // Disk cache is best-effort; never fail an inventory refresh.
      }
    });
  inFlightWrites.set(machineId, run);
  void run.finally(() => {
    if (inFlightWrites.get(machineId) === run) inFlightWrites.delete(machineId);
  });
  return run;
}

/** Removes one machine's cached inventory file and cancels any queued write. Never throws. */
export function deleteCachedInventory(machineId: string): void {
  bumpWriteGen(machineId);
  const pending = pendingWrites.get(machineId);
  if (pending !== undefined) {
    if (pending.timer !== null) clearTimeout(pending.timer);
    pendingWrites.delete(machineId);
  }
  lastWritten.delete(machineId);
  try {
    const directory = new Directory(Paths.document, CACHE_DIR_NAME);
    if (!directory.exists) return;
    const file = new File(directory, cacheFileName(machineId));
    if (file.exists) file.delete();
  } catch {
    // Best-effort cleanup.
  }
}

/** Deletes cache files belonging to machine ids no longer saved on this phone. Never throws. */
export function pruneCachedInventoriesForMachines(knownMachineIds: readonly string[]): void {
  try {
    const directory = new Directory(Paths.document, CACHE_DIR_NAME);
    if (!directory.exists) return;
    const allowedFiles = new Set(knownMachineIds.map(cacheFileName));
    for (const entry of directory.list()) {
      if (entry instanceof File && entry.name.endsWith('.json') && !allowedFiles.has(entry.name)) {
        try {
          entry.delete();
        } catch {
          // Ignore individual delete failure.
        }
      }
    }
  } catch {
    // Best-effort cleanup.
  }
}

function pruneCacheFiles(directory: Directory, nowMs: number): void {
  try {
    const files = directory
      .list()
      .filter((entry): entry is File => entry instanceof File && entry.name.endsWith('.json'));
    const dated = files.map((file) => ({ file, modified: file.modificationTime ?? 0 }));
    for (const entry of dated) {
      if (entry.modified > 0 && nowMs - entry.modified > INVENTORY_CACHE_MAX_AGE_MS) entry.file.delete();
    }
    const live = dated.filter((entry) => entry.modified <= 0 || nowMs - entry.modified <= INVENTORY_CACHE_MAX_AGE_MS);
    if (live.length <= CACHE_MAX_ENTRIES) return;
    live.sort((left, right) => {
      const lm = left.modified > 0 ? left.modified : nowMs;
      const rm = right.modified > 0 ? right.modified : nowMs;
      return lm - rm;
    });
    for (const entry of live.slice(0, live.length - CACHE_MAX_ENTRIES)) entry.file.delete();
  } catch {
    // Best-effort pruning.
  }
}
