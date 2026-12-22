/**
 * `readComposerBoot`: the one read the core waits for before it publishes anything. Port of the
 * desktop host's `apps/desktop/src/app/gx_chat/boot.rs`, key for key.
 *
 * Global singleton boot keys (`statusLineDefault`, `chatClient`, `modelCatalog`, and per-agent
 * `contextPreferences`) are memoized in memory after the first read and automatically invalidated
 * whenever `writeRecord` mutates any of those stores, avoiding redundant `multiGet` round-trips
 * and repeated ~79 KiB `modelCatalog` parses on every chat open.
 */

import { composerRowSettings } from '../../settings/experience';
import type { PhoneQuietView } from '../../settings/store';
import type { ChatStorageKey } from './events';
import { decodeStoredDraft, nextDraftVersion, type StoredDraft } from './host-records';
import { onStorageStoreWritten, readRecords, scanMultipleStores, writeRecord } from './storage';
import { isBroadcastModeOn } from '../../settingsSync/broadcastMode';
import { useSettingsStore } from '../../settings/store';
import { queueWhileWorking, useSyncedEntriesStore } from '../../settingsSync/syncedEntries';

/** `ComposerBootRead` in `packages/gx-chat-core/src/event.rs`. */
export type ComposerBootRead = {
  sessionKey: string;
  clientId: string;
  entry: Record<string, unknown>;
  nextVersion: { draftId: string; revision: number };
  optionStates: Record<string, unknown>;
  modelOutboxes: Record<string, unknown>;
  modelCatalog: unknown;
  chatSettings: {
    hideAccountEmails: boolean;
    screenshotMode: boolean;
    title: string | null;
    queueWhileWorking: boolean;
    toolCards: boolean;
    detailedDefault: boolean;
    statusLineFromComputer: boolean;
    /** The computer's Chat Status Line extension; the host sets it (`chat/statusLineSwitch.ts`). */
    statusLine?: boolean;
    composerRow: ReturnType<typeof composerRowSettings>;
    quietView?: PhoneQuietView;
  };
  contextPreferences: {
    claude: unknown;
    codex: unknown;
    cursor: unknown;
    hermes: unknown;
    pi: unknown;
    basic: unknown;
  };
  dismissedNotice: unknown;
  summaryMode: boolean;
  verboseOverride: boolean | null;
  simpleOverride: boolean | null;
  /** The chat's own Quiet View choice (gx-chat-core `transcript/quiet_view.rs`). */
  quietView: boolean | null;
  /** When each view record was picked and whether the computer has it (`transcript/view_sync.rs`). */
  viewSync: unknown;
};

/** Reads that refused, and reads attempted: all refused means storage itself is unavailable. */
type BootReads = { attempts: number; errors: number };

/** Every key in one batched read; each key counts as one attempt, and all of them fail together. */
async function loadAll(keys: readonly ChatStorageKey[], nowMs: number, reads: BootReads): Promise<(string | null)[]> {
  reads.attempts += keys.length;
  try {
    const raws = await readRecords(keys, nowMs);
    return raws.map((raw) => (raw === null || raw.length === 0 ? null : raw));
  } catch {
    reads.errors += keys.length;
    return keys.map(() => null);
  }
}

function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * Each agent's status line as it was drawn before 2026-11-09, when an unsaved record meant these
 * pins (`recommended_preferences` in `packages/gx-chat-core/src/menus/context/preferences.rs`;
 * keep the two in step): the popover rows that differ from a row's own recommendation, and the pins.
 */
const RECOMMENDED_STATUS_LINES: Record<string, { shown: Record<string, boolean>; starred: string[] }> = {
  claudeContext: {
    shown: { fiveHourReset: false },
    starred: ['accountName', 'modelLimit', 'fiveHourLimit', 'sevenDayLimit', 'repo'],
  },
  codexContext: {
    shown: { fiveHourLimit: false, fiveHourReset: false, sevenDayReset: true, accountEmail: true },
    starred: ['accountEmail', 'sevenDayLimit', 'sevenDayReset', 'accountResets'],
  },
  cursorContext: {
    shown: { thinking: false, contextUsed: true, contextTokens: true, totalOutputTokens: true, pr: true },
    starred: ['contextUsed', 'branch', 'lines'],
  },
  hermesContext: { shown: {}, starred: ['contextUsed', 'costUsd', 'tokens', 'sessionTime'] },
  piContext: { shown: {}, starred: ['model', 'contextUsed', 'costUsd', 'tokens'] },
  basicContext: { shown: {}, starred: ['repo', 'branch'] },
};

const CONTEXT_STORE_IDS = [
  'claudeContext',
  'codexContext',
  'cursorContext',
  'hermesContext',
  'piContext',
  'basicContext',
] as const;

const GLOBAL_BOOT_STORES: ReadonlySet<string> = new Set([
  'statusLineDefault',
  'chatClient',
  'modelCatalog',
  ...CONTEXT_STORE_IDS,
]);

type GlobalBootCache = {
  clientId: string;
  modelCatalog: unknown;
  contextPreferences: ComposerBootRead['contextPreferences'];
};

let globalBootCache: GlobalBootCache | null = null;
let globalBootCacheGeneration = 0;

onStorageStoreWritten((storeId) => {
  if (!GLOBAL_BOOT_STORES.has(storeId)) return;
  globalBootCache = null;
  globalBootCacheGeneration += 1;
});

/** `Number.prototype.toString(36)` of a random 53-bit value. */
function base36Random(): string {
  return Math.floor(Math.random() * Number.MAX_SAFE_INTEGER).toString(36);
}

/** `sessionChatDraftClientId()`: this phone's persisted draft-origin id, minted on first sight. */
async function ensureClientId(stored: string | null, nowMs: number, reads: BootReads): Promise<string> {
  if (stored !== null) return stored;
  const created = `gx-${base36Random()}${Math.max(0, nowMs).toString(36)}`;
  reads.attempts += 1;
  const record: ChatStorageKey = { store: 'chatClient', suffix: '' };
  await writeRecord(record, created, nowMs).catch(() => {
    reads.errors += 1;
  });
  return created;
}

/**
 * `{...stored, version}`: a stored revision is reused only when the entry is neither submitted nor
 * parked (a parked draft went to the terminal, so the composer opens empty on a fresh draft).
 */
function entryWithVersion(stored: StoredDraft | null): Record<string, unknown> {
  const reuse = stored !== null && !stored.submitted && !stored.parked ? stored.version : undefined;
  const version = reuse ?? nextDraftVersion();
  if (stored === null) return { version };
  return {
    text: stored.text,
    ...(stored.updatedAt !== undefined ? { updatedAt: stored.updatedAt } : {}),
    submitted: stored.submitted,
    parked: stored.parked,
    version,
  };
}

function decodeScopedRows(rows: readonly [string, string][], sessionKey: string): Record<string, unknown> {
  const states: Record<string, unknown> = {};
  for (const [suffix, raw] of rows) {
    // A prefix scan also returns sibling sessions (`p:s` against `p:s2`).
    if (suffix !== sessionKey && !suffix.startsWith(`${sessionKey}#`)) continue;
    const value = parse(raw);
    if (value !== null) states[suffix] = value;
  }
  return states;
}

/** `decodeSummary`: `"1"` is on. */
function decodeSummary(raw: string | null): boolean {
  return raw === '1';
}

/** `decodeVerbose`: `"1"` on, `"0"` off, anything else follows the setting. */
function decodeVerbose(raw: string | null): boolean | null {
  if (raw === '1') return true;
  if (raw === '0') return false;
  return null;
}

/**
 * Everything the chat reads at boot, or `null` when storage answered none of it (the core then
 * draws its `{status: 'error'}` document, as desktop's `ComposerBootFailed` arm does).
 */
export async function readComposerBoot(sessionKey: string, nowMs: number): Promise<ComposerBootRead | null> {
  const reads: BootReads = { attempts: 0, errors: 0 };
  const cachedGlobal = globalBootCache;
  const startGeneration = globalBootCacheGeneration;

  const sessionKeys: ChatStorageKey[] = [
    { store: 'drafts', suffix: sessionKey },
    { store: 'notices', suffix: sessionKey },
    { store: 'summary', suffix: sessionKey },
    { store: 'verbose', suffix: sessionKey },
    { store: 'simple', suffix: sessionKey },
    { store: 'quietView', suffix: sessionKey },
    { store: 'viewSync', suffix: sessionKey },
  ];

  const keysToRead: ChatStorageKey[] =
    cachedGlobal !== null
      ? sessionKeys
      : [
          ...sessionKeys,
          { store: 'statusLineDefault', suffix: '' },
          { store: 'chatClient', suffix: '' },
          { store: 'modelCatalog', suffix: '' },
          ...CONTEXT_STORE_IDS.map((store) => ({ store, suffix: '' })),
        ];

  const loadScoped = async (): Promise<{
    optionStates: Record<string, unknown>;
    modelOutboxes: Record<string, unknown>;
  }> => {
    reads.attempts += 2;
    try {
      const scanned = await scanMultipleStores(['sessionOptions', 'modelOutbox'], sessionKey, nowMs);
      return {
        optionStates: decodeScopedRows(scanned.sessionOptions ?? [], sessionKey),
        modelOutboxes: decodeScopedRows(scanned.modelOutbox ?? [], sessionKey),
      };
    } catch {
      reads.errors += 2;
      return { optionStates: {}, modelOutboxes: {} };
    }
  };

  // Single batched multiGet + single key-index scan (zero extra getAllKeys after first boot).
  const [records, { optionStates, modelOutboxes }] = await Promise.all([
    loadAll(keysToRead, nowMs, reads),
    loadScoped(),
  ]);

  const [storedRaw, noticeRaw, summaryRaw, verboseRaw, simpleRaw, quietViewRaw, viewSyncRaw] = records;

  let resolvedGlobal: GlobalBootCache;
  if (cachedGlobal !== null) {
    resolvedGlobal = cachedGlobal;
  } else {
    const statusLineMarker = records[7] ?? null;
    const storedClientId = records[8] ?? null;
    const catalogRaw = records[9] ?? null;
    const contextRaws: (string | null)[] = [
      records[10] ?? null,
      records[11] ?? null,
      records[12] ?? null,
      records[13] ?? null,
      records[14] ?? null,
      records[15] ?? null,
    ];

    // One-time migration for existing users (same rule as desktop `keep_status_line_for_existing_users`),
    // folded into the single boot read instead of running a sequential `multiGet` on every chat open.
    let statusLineMigrated = statusLineMarker !== null;
    if (!statusLineMigrated && reads.errors < reads.attempts) {
      const existing = storedClientId !== null;
      try {
        if (existing) {
          for (const [index, store] of CONTEXT_STORE_IDS.entries()) {
            if (contextRaws[index] !== null) continue;
            const { shown, starred } = RECOMMENDED_STATUS_LINES[store]!;
            const record = {
              shown,
              starred: Object.fromEntries(starred.map((id) => [id, true])),
              order: {},
              starredOrder: starred,
            };
            const serialized = JSON.stringify(record);
            await writeRecord({ store, suffix: '' }, serialized, nowMs);
            contextRaws[index] = serialized;
          }
        }
        await writeRecord({ store: 'statusLineDefault', suffix: '' }, existing ? 'kept' : 'new', nowMs);
        statusLineMigrated = true;
      } catch {
        reads.errors += 1;
      }
    }

    const id = await ensureClientId(storedClientId, nowMs, reads);
    resolvedGlobal = {
      clientId: id,
      modelCatalog: parse(catalogRaw),
      contextPreferences: {
        claude: parse(contextRaws[0]!),
        codex: parse(contextRaws[1]!),
        cursor: parse(contextRaws[2]!),
        hermes: parse(contextRaws[3]!),
        pi: parse(contextRaws[4]!),
        basic: parse(contextRaws[5]!),
      },
    };
    // Memoize once storage answered cleanly and no external write invalidated our snapshot in flight.
    if (statusLineMigrated && reads.errors === 0 && globalBootCacheGeneration === startGeneration) {
      globalBootCache = resolvedGlobal;
    }
  }

  if (reads.attempts > 0 && reads.errors === reads.attempts) return null;

  const entry = entryWithVersion(storedRaw === null ? null : decodeStoredDraft(storedRaw));
  const dismissedNotice = parse(noticeRaw);
  const summaryMode = decodeSummary(summaryRaw);
  const verboseOverride = decodeVerbose(verboseRaw);
  // The chat's Normal or Detailed record (gx-chat-core `transcript/view_level.rs`), the same
  // encoding as `verbose`.
  const simpleOverride = decodeVerbose(simpleRaw);
  const quietView = decodeVerbose(quietViewRaw);
  const viewSync = parse(viewSyncRaw);
  const settings = useSettingsStore.getState().settings;

  return {
    sessionKey,
    clientId: resolvedGlobal.clientId,
    entry,
    nextVersion: nextDraftVersion(),
    optionStates,
    modelOutboxes,
    modelCatalog: resolvedGlobal.modelCatalog,
    // CDXC:ScreenshotMode SEE-ALSO: src/settingsSync/broadcastMode.ts (supersedes the 2026-09-24
    // note that the phone had no hide-emails setting; Broadcast mode implies `hideAccountEmails`).
    // Tool call lines (`chatToolCallLines`) is the phone's own switch, which draws the tool call
    // card as one quiet line. Tool call cards is retired (gx-chat-core chat_look.rs, 2026-11-13).
    chatSettings: {
      hideAccountEmails: isBroadcastModeOn(),
      screenshotMode: isBroadcastModeOn(),
      title: null,
      queueWhileWorking: queueWhileWorking(useSyncedEntriesStore.getState()),
      toolCards: settings.chatToolCallLines,
      detailedDefault: settings.sessionChatDetailedView,
      // The status line under the chat box is the one the chat's computer shows, which its reads
      // carry; this phone's own pins stay for a computer that sends none (gx-chat-core
      // `menus/context/computer_pins.rs`, CDXC:SessionChat 2026-11-12).
      statusLineFromComputer: true,
      // Settings › Experience on this phone: the chat box row, and its own Quiet View once it set one
      // (src/settings/experience.ts); without one each chat keeps its computer's.
      composerRow: composerRowSettings(settings),
      ...(settings.chatQuietView === null ? {} : { quietView: settings.chatQuietView as PhoneQuietView }),
    },
    contextPreferences: resolvedGlobal.contextPreferences,
    dismissedNotice,
    summaryMode,
    verboseOverride,
    simpleOverride,
    quietView,
    viewSync,
  };
}
