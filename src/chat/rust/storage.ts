/**
 * The Rust chat core's client storage on the phone: the catalog rows it names, kept in
 * AsyncStorage, and the retained transcripts, kept in files.
 *
 * The core names a store and a per-session suffix (`{store, suffix}`) and never builds a key. The
 * catalog below is the desktop host's (`apps/desktop/src/app/gx_chat/storage.rs`, which copies
 * `packages/client-storage/catalog.ts`): same store ids, same key
 * prefixes, same entry bounds. The phone's WebView chat kept its drafts in the page's own browser
 * storage, which the native side cannot read, so there is nothing to migrate; matching the keys is
 * what keeps one spelling of every record across hosts.
 *
 * CDXC:Mobile 2026-09-24 WHY:
 * The retained transcripts do NOT go into AsyncStorage. Each record may be 2 MiB and 24 are kept,
 * while Android's AsyncStorage database defaults to a 6 MB total, so a few long chats would start
 * refusing every other write (drafts included). They live as one file per chat under the app's
 * document directory instead, with the same 24-record and 7-day bounds.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

import type { ChatStorageKey } from './events';

const KIB = 1024;
const MIB = 1024 * 1024;
const DAY_MS = 86_400_000;

type RecordBounds = {
  maxEntryBytes: number;
  /** Past this many rows the oldest-written is dropped on write; `null` never evicts. */
  maxEntries: number | null;
  /** Rows older than this read as absent; `null` never expire. */
  maxAgeMs: number | null;
};

type CatalogStore = {
  id: string;
  /** A prefix for a collection, the whole key for a singleton. */
  prefix: string;
  collection: boolean;
  /** `local` rows hold the raw string (64 KiB); `records` rows are wrapped with their write time. */
  backend: { kind: 'local' } | ({ kind: 'records' } & RecordBounds);
};

/** `disk` in the catalog: 2 MiB an entry, 2000 entries. */
function disk(maxAgeMs: number | null = null): CatalogStore['backend'] {
  return { kind: 'records', maxEntryBytes: 2 * MIB, maxEntries: 2_000, maxAgeMs };
}

/** `protectedDisk` in the catalog: never evicted. */
function protectedDisk(): CatalogStore['backend'] {
  return { kind: 'records', maxEntryBytes: 2 * MIB, maxEntries: null, maxAgeMs: null };
}

const LOCAL: CatalogStore['backend'] = { kind: 'local' };

/** Every store the core or this host reads or writes, in the desktop catalog's order. */
const STORES: readonly CatalogStore[] = [
  { id: 'verbose', prefix: 'ghostex.sessionChat.verbose.', collection: true, backend: disk() },
  { id: 'summary', prefix: 'ghostex.sessionChat.summary.', collection: true, backend: disk() },
  { id: 'simple', prefix: 'ghostex.sessionChat.simple.', collection: true, backend: disk() },
  { id: 'quietView', prefix: 'ghostex.sessionChat.quietView.', collection: true, backend: disk() },
  // When each of the four view records above was picked, and whether the session's computer has the
  // pick (gx-chat-core `transcript/view_sync.rs`), so every device opens a chat in the same view.
  { id: 'viewSync', prefix: 'ghostex.sessionChat.viewSync.', collection: true, backend: disk() },
  { id: 'tasksCollapsed', prefix: 'ghostex.chat.agentTasks.collapsed', collection: false, backend: LOCAL },
  { id: 'threadsCollapsed', prefix: 'ghostex.chat.coordinatorThreads.collapsed', collection: false, backend: LOCAL },
  // Session details' folded cards and areas (Overview, Limits), one app-wide preference (GitHub #1047).
  {
    id: 'sessionDetailsCollapsed',
    prefix: 'ghostex.chat.sessionDetails.collapsed',
    collection: false,
    backend: LOCAL,
  },
  { id: 'claudeContext', prefix: 'ghostex.chat.context-details.v1', collection: false, backend: LOCAL },
  { id: 'codexContext', prefix: 'ghostex.chat.context-details.codex.v1', collection: false, backend: LOCAL },
  { id: 'cursorContext', prefix: 'ghostex.chat.context-details.cursor.v1', collection: false, backend: LOCAL },
  { id: 'hermesContext', prefix: 'ghostex.chat.context-details.hermes.v1', collection: false, backend: LOCAL },
  { id: 'piContext', prefix: 'ghostex.chat.context-details.pi.v1', collection: false, backend: LOCAL },
  { id: 'basicContext', prefix: 'ghostex.chat.context-details.basic.v1', collection: false, backend: LOCAL },
  { id: 'notices', prefix: 'ghostex.sessionChat.noticeDismissed.', collection: true, backend: disk() },
  { id: 'sessionOptions', prefix: 'ghostex.sessionChat.options.', collection: true, backend: disk(30 * DAY_MS) },
  { id: 'modelFavorites', prefix: 'ghostex.model-favorites', collection: false, backend: LOCAL },
  {
    id: 'modelCatalog',
    prefix: 'ghostex.agentModelCatalog.v1',
    collection: false,
    backend: { kind: 'records', maxEntryBytes: 2 * MIB, maxEntries: 1, maxAgeMs: 30 * DAY_MS },
  },
  { id: 'modelOutbox', prefix: 'ghostex.model-selection-outbox.', collection: true, backend: protectedDisk() },
  {
    id: 'retiredQuestions',
    prefix: 'ghostex:async-questions:',
    collection: true,
    backend: { kind: 'records', maxEntryBytes: 2 * MIB, maxEntries: 200, maxAgeMs: 180 * DAY_MS },
  },
  { id: 'questionDrafts', prefix: 'ghostex.sessionChat.questionDraft.', collection: true, backend: protectedDisk() },
  { id: 'chatClient', prefix: 'ghostex.sessionChat.clientId', collection: false, backend: LOCAL },
  { id: 'statusLineDefault', prefix: 'ghostex.chat.statusLineDefault.v1', collection: false, backend: LOCAL },
  { id: 'returnedPrompts', prefix: 'ghostex.sessionChat.returnedPrompts.applied', collection: false, backend: LOCAL },
  { id: 'drafts', prefix: 'ghostex.sessionChat.draft.', collection: true, backend: protectedDisk() },
  // The messages waiting out their Unsend (gx-chat-core `composer/unsend.rs`).
  { id: 'unsend', prefix: 'ghostex.sessionChat.unsend.', collection: true, backend: protectedDisk() },
  { id: 'draftOutbox', prefix: 'ghostex.sessionChat.outbox.', collection: true, backend: protectedDisk() },
  {
    id: 'sentHistory',
    prefix: 'ghostex.sessionChat.sent.',
    collection: true,
    backend: { kind: 'records', maxEntryBytes: 2 * MIB, maxEntries: 200, maxAgeMs: null },
  },
  {
    id: 'deliveryReceipts',
    prefix: 'ghostex.sessionChat.delivered.',
    collection: true,
    backend: { kind: 'records', maxEntryBytes: 2 * MIB, maxEntries: 200, maxAgeMs: 90 * DAY_MS },
  },
];

/** Why a read or write was refused. Short codes, never user data. */
export type StorageRefusal = 'unregistered' | 'entry' | 'write' | 'read';

export class StorageRefused extends Error {
  readonly code: StorageRefusal;
  constructor(code: StorageRefusal) {
    super(`Chat storage refused the record (${code}).`);
    this.code = code;
  }
}

function catalogStore(id: string): CatalogStore | undefined {
  return STORES.find((store) => store.id === id);
}

/** The full key a `{store, suffix}` names; refuses an unknown store or a suffix on a singleton. */
export function fullKey(key: ChatStorageKey): string {
  const store = catalogStore(key.store);
  if (store === undefined || (!store.collection && key.suffix.length > 0)) {
    throw new StorageRefused('unregistered');
  }
  return `${store.prefix}${key.suffix}`;
}

/** `packages/client-storage/budgets.ts`: UTF-16 accounting of key and value together. */
function storageBytes(key: string, raw: string): number {
  return 2 * (key.length + raw.length);
}

type Wrapped = { w: number; v: string };

function unwrap(stored: string | null, bounds: RecordBounds, nowMs: number): string | null {
  if (stored === null) return null;
  try {
    const parsed = JSON.parse(stored) as Partial<Wrapped>;
    if (typeof parsed.v !== 'string' || typeof parsed.w !== 'number') return null;
    if (bounds.maxAgeMs !== null && nowMs - parsed.w > bounds.maxAgeMs) return null;
    return parsed.v;
  } catch {
    return null;
  }
}

/** Reads one record; `null` when nothing (live) is stored. */
export async function readRecord(key: ChatStorageKey, nowMs: number): Promise<string | null> {
  const store = catalogStore(key.store);
  const name = fullKey(key);
  let stored: string | null;
  try {
    stored = await AsyncStorage.getItem(name);
  } catch {
    throw new StorageRefused('read');
  }
  if (store === undefined || store.backend.kind === 'local') return stored;
  return unwrap(stored, store.backend, nowMs);
}

/**
 * Reads several records in one AsyncStorage round trip (`multiGet`), in `keys` order; `null` where
 * nothing (live) is stored. Refuses all of them when the batch read fails.
 */
export async function readRecords(keys: readonly ChatStorageKey[], nowMs: number): Promise<(string | null)[]> {
  const names = keys.map(fullKey);
  let rows: readonly (readonly [string, string | null])[];
  try {
    rows = await AsyncStorage.multiGet(names);
  } catch {
    throw new StorageRefused('read');
  }
  return keys.map((key, index) => {
    const stored = rows[index]?.[1] ?? null;
    const store = catalogStore(key.store);
    if (store === undefined || store.backend.kind === 'local') return stored;
    return unwrap(stored, store.backend, nowMs);
  });
}

const storeWriteListeners = new Set<(storeId: string) => void>();

/** Subscribes to writes/deletes on any catalog store (used by `boot.ts` to invalidate memoized global records). */
export function onStorageStoreWritten(listener: (storeId: string) => void): () => void {
  storeWriteListeners.add(listener);
  return () => storeWriteListeners.delete(listener);
}

/**
 * In-memory index of AsyncStorage keys populated once on first scan and kept in sync write-through
 * by `writeRecord` / `evictOldest`. Eliminates repeated full-database `AsyncStorage.getAllKeys()`
 * scans on every chat open (`sessionOptions`, `modelOutbox`, `draftOutbox`).
 */
let cachedAllKeys: Set<string> | null = null;
let loadingAllKeys: Promise<Set<string>> | null = null;
let allKeysGeneration = 0;

/** Drops the cached key index (e.g. after `healDuplicateComputers` migrates keys directly in AsyncStorage). */
export function invalidateStorageKeyCache(): void {
  allKeysGeneration += 1;
  cachedAllKeys = null;
  loadingAllKeys = null;
}

function noteAllKeysMutated(mutate: (keys: Set<string>) => void): void {
  if (cachedAllKeys !== null) {
    mutate(cachedAllKeys);
  } else {
    // A write/delete landed while `allStorageKeys()` may be in flight: prevent its pre-write
    // snapshot from populating `cachedAllKeys` when it resolves.
    allKeysGeneration += 1;
    loadingAllKeys = null;
  }
}

async function allStorageKeys(): Promise<Set<string>> {
  if (cachedAllKeys !== null) return cachedAllKeys;
  if (loadingAllKeys !== null) return loadingAllKeys;
  const startGeneration = allKeysGeneration;
  const load = AsyncStorage.getAllKeys()
    .then((keys) => {
      const set = new Set<string>(keys);
      if (allKeysGeneration === startGeneration) {
        cachedAllKeys = set;
      }
      return set;
    })
    .finally(() => {
      if (loadingAllKeys === load) loadingAllKeys = null;
    });
  loadingAllKeys = load;
  return load;
}

/**
 * Writes one record, or deletes it when `value` is null. A value over the entry bound is REFUSED,
 * never truncated, the rule the desktop door keeps.
 */
export async function writeRecord(key: ChatStorageKey, value: string | null, nowMs: number): Promise<void> {
  const store = catalogStore(key.store);
  const name = fullKey(key);
  if (store === undefined) throw new StorageRefused('unregistered');
  try {
    if (value === null) {
      await AsyncStorage.removeItem(name);
      noteAllKeysMutated((keys) => keys.delete(name));
      for (const listener of storeWriteListeners) listener(key.store);
      return;
    }
    if (store.backend.kind === 'local') {
      if (storageBytes(name, value) > 64 * KIB) throw new StorageRefused('entry');
      await AsyncStorage.setItem(name, value);
      noteAllKeysMutated((keys) => keys.add(name));
      for (const listener of storeWriteListeners) listener(key.store);
      return;
    }
    if (storageBytes(name, value) > store.backend.maxEntryBytes) throw new StorageRefused('entry');
    const wrapped: Wrapped = { w: nowMs, v: value };
    await AsyncStorage.setItem(name, JSON.stringify(wrapped));
    noteAllKeysMutated((keys) => keys.add(name));
    for (const listener of storeWriteListeners) listener(key.store);
    if (store.backend.maxEntries !== null && store.collection) {
      await evictOldest(store, store.backend.maxEntries);
    }
  } catch (error) {
    if (error instanceof StorageRefused) throw error;
    throw new StorageRefused('write');
  }
}

async function evictOldest(store: CatalogStore, maxEntries: number): Promise<void> {
  const all = await allStorageKeys();
  const keys: string[] = [];
  for (const key of all) if (key.startsWith(store.prefix)) keys.push(key);
  if (keys.length <= maxEntries) return;
  const rows = await AsyncStorage.multiGet(keys);
  const stamped = rows.map(([key, raw]) => {
    let written = 0;
    try {
      written = (JSON.parse(raw ?? '{}') as Partial<Wrapped>).w ?? 0;
    } catch {
      written = 0;
    }
    return { key, written };
  });
  stamped.sort((left, right) => left.written - right.written);
  const toRemove = stamped.slice(0, stamped.length - maxEntries).map((row) => row.key);
  await AsyncStorage.multiRemove(toRemove);
  noteAllKeysMutated((allKeys) => {
    for (const removed of toRemove) allKeys.delete(removed);
  });
}

/**
 * Every live record of a collection store whose SUFFIX starts with `suffixPrefix`, as
 * `[suffix, raw]` pairs (what the TypeScript calls the key with the store prefix taken off).
 */
export async function scanRecords(storeId: string, suffixPrefix: string, nowMs: number): Promise<[string, string][]> {
  const store = catalogStore(storeId);
  if (store === undefined) throw new StorageRefused('unregistered');
  if (!store.collection) return [];
  const prefix = `${store.prefix}${suffixPrefix}`;
  let rows: readonly (readonly [string, string | null])[];
  try {
    const all = await allStorageKeys();
    const keys: string[] = [];
    for (const key of all) if (key.startsWith(prefix)) keys.push(key);
    if (keys.length === 0) return [];
    rows = await AsyncStorage.multiGet(keys);
  } catch {
    throw new StorageRefused('read');
  }
  const out: [string, string][] = [];
  for (const [key, stored] of rows) {
    const raw = store.backend.kind === 'local' ? stored : unwrap(stored, store.backend, nowMs);
    if (raw !== null) out.push([key.slice(store.prefix.length), raw]);
  }
  return out;
}

/**
 * Scans multiple collection stores for `suffixPrefix` in one pass over the cached key index
 * and at most one `AsyncStorage.multiGet` round trip (zero `multiGet` when no keys match).
 */
export async function scanMultipleStores(
  storeIds: readonly string[],
  suffixPrefix: string,
  nowMs: number,
): Promise<Record<string, [string, string][]>> {
  const descriptors: { id: string; store: CatalogStore; prefix: string }[] = [];
  const out: Record<string, [string, string][]> = {};
  for (const id of storeIds) {
    const store = catalogStore(id);
    if (store === undefined) throw new StorageRefused('unregistered');
    out[id] = [];
    if (store.collection) descriptors.push({ id, store, prefix: `${store.prefix}${suffixPrefix}` });
  }
  if (descriptors.length === 0) return out;
  let all: Set<string>;
  try {
    all = await allStorageKeys();
  } catch {
    throw new StorageRefused('read');
  }
  const matched: { key: string; descriptor: (typeof descriptors)[number] }[] = [];
  for (const key of all) {
    for (const descriptor of descriptors) {
      if (key.startsWith(descriptor.prefix)) {
        matched.push({ key, descriptor });
        break;
      }
    }
  }
  if (matched.length === 0) return out;
  let rows: readonly (readonly [string, string | null])[];
  try {
    rows = await AsyncStorage.multiGet(matched.map((entry) => entry.key));
  } catch {
    throw new StorageRefused('read');
  }
  for (let i = 0; i < matched.length; i += 1) {
    const stored = rows[i]?.[1] ?? null;
    const { key, descriptor } = matched[i]!;
    const raw =
      descriptor.store.backend.kind === 'local' ? stored : unwrap(stored, descriptor.store.backend, nowMs);
    if (raw !== null) out[descriptor.id]!.push([key.slice(descriptor.store.prefix.length), raw]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Retained transcripts (`chatSnapshots`), one file per chat
// ---------------------------------------------------------------------------------------------

const SNAPSHOT_MAX_ENTRIES = 24;
const SNAPSHOT_MAX_AGE_MS = 7 * DAY_MS;

function snapshotDirectory(): Directory {
  const directory = new Directory(Paths.document, 'gx-chat-snapshots');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

/** FNV-1a over the retention key: a file name with no characters a file system could refuse. */
function snapshotFileName(retainedKey: string): string {
  let hash = 0x811c9dc5;
  let second = 0x01000193;
  for (let index = 0; index < retainedKey.length; index += 1) {
    const unit = retainedKey.charCodeAt(index);
    hash = Math.imul(hash ^ unit, 0x01000193) >>> 0;
    second = Math.imul(second ^ unit, 0x811c9dc5) >>> 0;
  }
  return `${hash.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}.json`;
}

/**
 * Matches `StoredSnapshot`'s leading `{"key":"...","savedAt":123...` layout emitted by
 * `packages/gx-chat-core/src/session/persistence.rs`, avoiding full 2 MiB `JSON.parse` calls.
 */
const SNAPSHOT_SAVED_AT_HEAD_RE = /^\{"key":"(?:[^"\\]|\\.)*","savedAt":(-?\d+(?:\.\d+)?)[,}]/u;

function endsWithClosingBrace(raw: string): boolean {
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    const code = raw.charCodeAt(i);
    if (code === 125) return true;
    if (code !== 32 && code !== 9 && code !== 10 && code !== 13) return false;
  }
  return false;
}

function snapshotKeyMatches(raw: string, retainedKey: string): boolean {
  const expectedPrefix = `{"key":${JSON.stringify(retainedKey)}`;
  if (raw.startsWith(expectedPrefix) && endsWithClosingBrace(raw)) {
    const next = raw.charCodeAt(expectedPrefix.length);
    if (next === 44 || next === 125) return true;
  }
  try {
    return (JSON.parse(raw) as { key?: unknown }).key === retainedKey;
  } catch {
    return false;
  }
}

function savedAtOf(raw: string | null): number | null {
  if (raw === null || raw.length === 0) return null;
  if (endsWithClosingBrace(raw)) {
    const match = SNAPSHOT_SAVED_AT_HEAD_RE.exec(raw.slice(0, 2048));
    if (match !== null) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  try {
    const savedAt = (JSON.parse(raw) as { savedAt?: unknown }).savedAt;
    return typeof savedAt === 'number' ? savedAt : null;
  } catch {
    return null;
  }
}

/** `readPersistedSessionChat`: this chat's retained transcript, or null. */
export async function readRetainedSnapshot(retainedKey: string, nowMs: number): Promise<string | null> {
  if (retainedKey.length === 0) return null;
  const file = new File(snapshotDirectory(), snapshotFileName(retainedKey));
  if (!file.exists) return null;
  const modified = file.modificationTime;
  if (typeof modified === 'number' && modified > 0 && nowMs - modified > SNAPSHOT_MAX_AGE_MS) {
    file.delete();
    return null;
  }
  const raw = await file.text();
  // A hash collision is another chat's record, which must not be adopted.
  if (!snapshotKeyMatches(raw, retainedKey)) return null;
  return raw;
}

/**
 * `persistSessionChat`: write the record back, keeping the stored one when ITS `savedAt` is newer,
 * so two writers cannot roll the tail backwards. `null` deletes. Nothing answers this effect. The
 * 2 MiB record bound is the core's own (it asks for a delete instead of an oversized write).
 */
export async function writeRetainedSnapshot(retainedKey: string, value: string | null, nowMs: number): Promise<void> {
  if (retainedKey.length === 0) return;
  const directory = snapshotDirectory();
  const file = new File(directory, snapshotFileName(retainedKey));
  if (value === null) {
    if (file.exists) file.delete();
    return;
  }
  if (file.exists) {
    const stored = savedAtOf(await file.text());
    const incoming = savedAtOf(value);
    if (stored !== null && incoming !== null && stored > incoming) return;
  } else {
    file.create({ intermediates: true, overwrite: true });
  }
  await file.write(value);
  pruneSnapshots(directory, nowMs);
}

function pruneSnapshots(directory: Directory, nowMs: number): void {
  const files = directory.list().filter((entry): entry is File => entry instanceof File);
  const dated = files.map((file) => ({ file, modified: file.modificationTime ?? 0 }));
  for (const entry of dated) {
    if (entry.modified > 0 && nowMs - entry.modified > SNAPSHOT_MAX_AGE_MS) entry.file.delete();
  }
  const live = dated.filter((entry) => entry.modified <= 0 || nowMs - entry.modified <= SNAPSHOT_MAX_AGE_MS);
  if (live.length <= SNAPSHOT_MAX_ENTRIES) return;
  live.sort((left, right) => {
    const lm = left.modified > 0 ? left.modified : nowMs;
    const rm = right.modified > 0 ? right.modified : nowMs;
    return lm - rm;
  });
  for (const entry of live.slice(0, live.length - SNAPSHOT_MAX_ENTRIES)) entry.file.delete();
}

/**
 * Startup hygiene for AsyncStorage chat records and retained transcript snapshots (Q1708, 2026-12-16):
 * actively deletes expired records from every store with `maxAgeMs` (`sessionOptions`, `modelCatalog`,
 * `deliveryReceipts`, `retiredQuestions`), trims bounded collections over `maxEntries` (oldest first),
 * and prunes expired `gx-chat-snapshots` files. Never touches unsent drafts or outbox queues.
 */
export async function sweepChatStorage(nowMs = Date.now()): Promise<number> {
  let removed = 0;
  try {
    const all = await allStorageKeys();
    const toRemove: string[] = [];
    for (const store of STORES) {
      if (store.backend.kind !== 'records') continue;
      const { maxAgeMs, maxEntries } = store.backend;
      if (maxAgeMs === null && maxEntries === null) continue;
      const keys: string[] = [];
      if (store.collection) {
        for (const key of all) {
          if (key.startsWith(store.prefix)) keys.push(key);
        }
      } else if (all.has(store.prefix)) {
        keys.push(store.prefix);
      }
      if (keys.length === 0) continue;
      const needsAgeScan = maxAgeMs !== null;
      const needsCountTrim = store.collection && maxEntries !== null && keys.length > maxEntries;
      if (!needsAgeScan && !needsCountTrim) continue;
      const rows = await AsyncStorage.multiGet(keys);
      const live: { key: string; written: number }[] = [];
      for (const [key, raw] of rows) {
        if (raw === null) continue;
        let written: number | null = null;
        try {
          const parsed = JSON.parse(raw) as Partial<Wrapped>;
          if (typeof parsed.v === 'string' && typeof parsed.w === 'number') written = parsed.w;
        } catch {
          written = null;
        }
        if (written === null || (maxAgeMs !== null && nowMs - written > maxAgeMs)) {
          toRemove.push(key);
        } else {
          live.push({ key, written });
        }
      }
      if (store.collection && maxEntries !== null && live.length > maxEntries) {
        live.sort((left, right) => left.written - right.written);
        for (const entry of live.slice(0, live.length - maxEntries)) toRemove.push(entry.key);
      }
    }
    if (toRemove.length > 0) {
      await AsyncStorage.multiRemove(toRemove);
      noteAllKeysMutated((allKeys) => {
        for (const key of toRemove) allKeys.delete(key);
      });
      removed = toRemove.length;
    }
  } catch {
    // Best-effort startup hygiene must never disturb chat startup.
  }
  try {
    const directory = new Directory(Paths.document, 'gx-chat-snapshots');
    if (directory.exists) pruneSnapshots(directory, nowMs);
  } catch {
    // Best-effort snapshot cleanup.
  }
  return removed;
}
