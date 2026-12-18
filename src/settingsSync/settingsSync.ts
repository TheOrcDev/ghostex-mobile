/**
 * The phone as a member of settings sync: it keeps every synced entry it gets and trades them with
 * each computer it is connected to, so a change made on one computer reaches another the next time
 * the phone reaches it, even when the two never meet.
 *
 * CDXC:SettingsSync 2026-11-06 DECISION:
 * User (Q1375): the phone is "a full member: holds a copy, edits offline, carries changes". The
 * phone does no merging: it sends all its entries to a computer's `/api/settingsSyncExchange`,
 * which merges them (newest edit of each key wins) and answers with everything it has in the
 * categories it syncs, and the phone takes that answer for those categories and keeps the rest.
 * So the rules stay in gxserver (gx-core `settings_sync`). It only asks a computer whose link is
 * already open (`ChatMachineLink.current`), so syncing never wakes a connection.
 * SEE-ALSO: server/src/settings_sync/exchange.rs (the phone's `phoneId`), gx-core settings_sync
 * `phone_member_id`.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { readStartupKey } from '../app/startupStorage';

import { chatMachineLink } from '../chat/rust/machine-link';
import { isCloudBoxMachineId } from '../cloudBoxes/types';
import { pairingDeviceName } from '../machines/pairing';
import { isMachineEnabled, useMachinesStore } from '../machines/store';
import { useInventoryStore } from '../inventory/store';
import { useSettingsStore, type GhostexSettings } from '../settings/store';
import {
  extractSyncedAppearancePatch,
  isAppearanceSyncActive,
  pickAppearanceSyncUpdates,
} from './appearanceSync';
import {
  computerDiffersFromSynced,
  SIDEBAR_ORGANIZATION_PREFIX,
  syncedSidebarValues,
  type SidebarOrganization,
  type SidebarOrganizationKey,
} from './sidebarOrganization';
import { appearanceOffByPrimary } from './primary';
import { useSyncedEntriesStore } from './syncedEntries';

// Older servers synced this part of Skip permissions. Don't carry it from one computer to another.
const localPermissionSettings = new Set([
  'agentPermissionLevel', 'agentPermissionLevelProjects', 'agentPermissionLevelConfirmedAt',
  'agentAcceptAllEnabled', 'agentApprovePlanExit', 'agentCheckDeletesWithSupervisor',
  'nativeNeverStopApprovals', 'nativeNeverStopApprovalsConfirmedAt',
  'trustProjectFoldersAutomatically', 'trustProjectFoldersConfirmedAt',
]);
function isPermissionEntry(key: string): boolean {
  return key.includes('/setting/') && localPermissionSettings.has(key.slice(key.lastIndexOf('/') + 1));
}
const STORAGE_KEY = 'settingsSync.v1';
const ROUND_MS = 30_000;
const EXCHANGE_TIMEOUT_MS = 20_000;

/** One synced key as gxserver sends it; the phone stores it as it came. */
export type SyncEntry = {
  key: string;
  value?: unknown;
  hlc: string;
  parent?: string | null;
  origin: string;
  originName?: string;
};

type Stored = {
  phoneId: string;
  entries: Record<string, SyncEntry>;
  lastSyncAt: Record<string, number>;
  refused: Record<string, string>;
  /** Per computer id, the categories it synced at the last exchange (only what this phone needs to know). */
  categories: Record<string, string[]>;
  /** Per computer id, the `serverId` it answered the last exchange with. */
  serverIds: Record<string, string>;
  /** Last applied HLC per `appearance/setting/*` key so inbound sync applies once and never overwrites newer local edits. */
  appliedAppearanceHlcs: Record<string, string>;
};

/** What Settings › Sync shows: per computer id, when it last synced or why it refused. */
export const useSettingsSyncStore = create<{
  lastSyncAt: Record<string, number>;
  refused: Record<string, string>;
}>(() => ({ lastSyncAt: {}, refused: {} }));

function applySyncedAppearance(state: Stored): boolean {
  if (!useSettingsStore.getState().hydrated) return false;
  if (!useSettingsStore.getState().settings.settingsSyncThroughPhone) return false;
  const values: Record<string, unknown> = {};
  const hlcs: Record<string, string> = {};
  for (const entry of Object.values(state.entries)) {
    if (entry.value === undefined || entry.value === null) continue;
    values[entry.key] = entry.value;
    hlcs[entry.key] = entry.hlc;
  }
  // The primary computer has Appearance off: held Appearance entries from before stay unapplied.
  if (appearanceOffByPrimary(values, hlcs)) return false;
  const { patch, nextAppliedHlcs, changed } = extractSyncedAppearancePatch(
    state.entries,
    state.appliedAppearanceHlcs,
  );
  if (!changed) return false;
  state.appliedAppearanceHlcs = nextAppliedHlcs;
  if (Object.keys(patch).length > 0) {
    useSettingsStore.getState().patchSettings(patch);
  }
  return true;
}

function publishEntries(state: Stored): void {
  const values: Record<string, unknown> = {};
  const origins: Record<string, string> = {};
  const hlcs: Record<string, string> = {};
  for (const entry of Object.values(state.entries)) {
    if (entry.value === undefined || entry.value === null) continue;
    values[entry.key] = entry.value;
    origins[entry.key] = entry.origin;
    hlcs[entry.key] = entry.hlc;
  }
  useSyncedEntriesStore.setState({
    loaded: true,
    entriesKnown,
    values,
    origins,
    hlcs,
    categoriesByMachine: { ...state.categories },
    serverIdByMachine: { ...state.serverIds },
  });
}

let stored: Stored | null = null;
/**
 * The synced entries are known: the saved copy was read, or a computer has answered an exchange since.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: a failed or damaged read started empty and published that as loaded, so
 * Broadcast mode read as off and a background refresh wrote raw names to the lock screen (Astra re-review). The app
 * still starts on `loaded` (gating it kept the app on its splash screen with sync off or no computer reachable);
 * `entriesKnown` is published beside it for the writers of text outside the app (`broadcastModeForOutsideText`),
 * which mask until it is true. Entries that are not known are never saved: an empty copy saved by an offline round
 * read as known at the next start, with Broadcast mode off.
 */
let entriesKnown = false;

/** Saves the entries, unless they came from a failed read that no computer has answered since (`entriesKnown`). */
function saveStored(state: Stored): Promise<void> {
  return entriesKnown ? AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)) : Promise.resolve();
}
let running = false;
let inflightRound: Promise<boolean> | null = null;
let started = false;

function newPhoneId(): string {
  let id = '';
  for (let index = 0; index < 20; index += 1) id += Math.floor(Math.random() * 36).toString(36);
  return id;
}

let loading: Promise<Stored> | null = null;

/**
 * The saved entries, read once: calls made while the read is under way share it (the capture check at start loads
 * them alongside `initSettingsSync`; a second read replaced the first one's state, CodeRabbit review).
 */
function load(): Promise<Stored> {
  if (stored !== null) return Promise.resolve(stored);
  if (loading === null) {
    loading = readStored().finally(() => {
      loading = null;
    });
  }
  return loading;
}

async function readStored(): Promise<Stored> {
  let parsed: Partial<Stored> = {};
  try {
    const raw = await readStartupKey(STORAGE_KEY);
    if (raw !== null) {
      // A saved value that is not a record (`null`, a list, damaged entries) is a damaged read, not a fresh install.
      const value: unknown = JSON.parse(raw);
      const record = (item: unknown) => item !== null && typeof item === 'object' && !Array.isArray(item);
      if (!record(value)) throw new Error('settingsSync.v1 is not a record');
      parsed = value as Partial<Stored>;
      if (parsed.entries !== undefined && !record(parsed.entries)) throw new Error('settingsSync.v1 entries damaged');
    }
    entriesKnown = true;
  } catch {
    // A failed or damaged read starts empty and not known (`entriesKnown`); the computers hold everything it had.
    parsed = {};
  }
  stored = {
    phoneId: typeof parsed.phoneId === 'string' && parsed.phoneId.length >= 4 ? parsed.phoneId : newPhoneId(),
    entries: parsed.entries ?? {},
    lastSyncAt: parsed.lastSyncAt ?? {},
    refused: parsed.refused ?? {},
    categories: parsed.categories ?? {},
    serverIds: parsed.serverIds ?? {},
    appliedAppearanceHlcs: parsed.appliedAppearanceHlcs ?? {},
  };
  for (const [key, entry] of Object.entries(stored.entries)) {
    if (!entry || typeof entry.key !== 'string' || isPermissionEntry(key) || isPermissionEntry(entry.key)) {
      delete stored.entries[key];
    }
  }
  useSettingsSyncStore.setState({ lastSyncAt: stored.lastSyncAt, refused: stored.refused });
  publishEntries(stored);
  if (applySyncedAppearance(stored)) {
    try {
      await saveStored(stored);
    } catch {
      // Kept for this run; applied settings are already persisted in settings.v1.
    }
  }
  return stored;
}

function categoryOf(key: string): string {
  return key.split('/')[0] ?? '';
}

/**
 * Whether `machineId` is a computer that has exchanged settings with this phone before and still takes its edits, so
 * it may hold a synced value this phone has not seen yet.
 */
function isSyncedPeer(state: Stored, machineId: string): boolean {
  return state.lastSyncAt[machineId] !== undefined && state.refused[machineId] === undefined;
}

function hasSyncedPeers(state: Stored | null): boolean {
  if (state === null) return false;
  return useMachinesStore
    .getState()
    .machines.some(
      (machine) => !isCloudBoxMachineId(machine.id) && isMachineEnabled(machine) && isSyncedPeer(state, machine.id),
    );
}

/**
 * One exchange with each connected computer. Resolves to whether every computer that has synced with this phone
 * before was reached: an edit made there meanwhile is then known here.
 */
function round(): Promise<boolean> {
  if (inflightRound !== null) return inflightRound;
  if (!useSettingsStore.getState().settings.settingsSyncThroughPhone) return Promise.resolve(true);
  if (running || AppState.currentState !== 'active') return Promise.resolve(!hasSyncedPeers(stored));
  running = true;
  const run = (async () => {
    let reachedAll = true;
    try {
      const state = await load();
      for (const machine of useMachinesStore.getState().machines) {
        if (isCloudBoxMachineId(machine.id)) continue;
        const peer = isMachineEnabled(machine) && isSyncedPeer(state, machine.id);
        const link = chatMachineLink(machine);
        if (link.current() !== 'socket') {
          if (peer) reachedAll = false;
          continue;
        }
        const sent = new Map(Object.values(state.entries).map((entry) => [entry.key, entry.hlc]));
        const answer = await link.rpc(
          'settingsSyncExchange',
          { phoneId: state.phoneId, name: pairingDeviceName(), entries: Object.values(state.entries) },
          EXCHANGE_TIMEOUT_MS,
        );
        if (answer.error !== null) {
          // A computer that removed this phone says so; an older Ghostex has no settings sync.
          if (answer.error.code === 'syncRemoved') state.refused[machine.id] = answer.error.message;
          else if (peer) reachedAll = false;
          continue;
        }
        const result = (answer.result ?? {}) as { entries?: SyncEntry[]; categories?: string[]; serverId?: unknown };
        const categories = new Set(result.categories ?? []);
        for (const [key, entry] of Object.entries(state.entries)) {
          // What the computer was sent comes back merged; an edit made here since then stays.
          if (categories.has(categoryOf(key)) && sent.get(key) === entry.hlc) delete state.entries[key];
        }
        for (const entry of result.entries ?? []) {
          if (!entry || typeof entry.key !== 'string' || isPermissionEntry(entry.key)) continue;
          // An edit made on this phone while the exchange was under way is newer than what came back.
          const current = state.entries[entry.key];
          if (current !== undefined && current.hlc > entry.hlc) continue;
          state.entries[entry.key] = entry;
        }
        state.categories[machine.id] = [...categories];
        if (typeof result.serverId === 'string' && result.serverId !== '') state.serverIds[machine.id] = result.serverId;
        state.lastSyncAt[machine.id] = Date.now();
        delete state.refused[machine.id];
        entriesKnown = true;
      }
      // A computer removed from the phone leaves no server id behind (sessionOrderComputer.ts finds the primary by it).
      // Only once the saved computers are loaded: before that the list is empty and every id would go.
      const machines = useMachinesStore.getState();
      if (machines.hydrated) {
        const saved = new Set(machines.machines.map((machine) => machine.id));
        for (const machineId of Object.keys(state.serverIds)) {
          if (!saved.has(machineId)) delete state.serverIds[machineId];
        }
      }
      applySyncedAppearance(state);
      await saveStored(state);
      useSettingsSyncStore.setState({ lastSyncAt: { ...state.lastSyncAt }, refused: { ...state.refused } });
      publishEntries(state);
      return reachedAll;
    } finally {
      running = false;
      inflightRound = null;
      if (againAfterRound) {
        againAfterRound = false;
        syncSoon();
      }
    }
  })();
  inflightRound = run;
  return run;
}

/** Runs or joins a settings sync round now so callers can read fresh merged entries before writing. */
export async function syncNow(): Promise<boolean> {
  await load();
  return round();
}

let againAfterRound = false;
let soonTimer: ReturnType<typeof setTimeout> | null = null;

/** One exchange shortly (an edit made here, or a computer whose list shows a value the phone doesn't hold yet). */
export function syncSoon(): void {
  if (running) {
    againAfterRound = true;
    return;
  }
  if (soonTimer !== null) return;
  soonTimer = setTimeout(() => {
    soonTimer = null;
    void round();
  }, 400);
}

/**
 * The next stamp after every stamp this phone holds (gx-core settings_sync/hlc.rs `next_hlc`, the same text):
 * `<wall ms, 13 digits>-<counter, 6 digits>-<node>`, so a phone whose clock runs behind still writes after what it
 * has seen.
 */
function nextHlc(state: Stored, node: string): string {
  let lastWall = 0;
  let lastCounter = 0;
  for (const entry of Object.values(state.entries)) {
    const [wallText, counterText] = entry.hlc.split('-');
    const wall = Number(wallText);
    const counter = Number(counterText);
    if (!Number.isFinite(wall) || !Number.isFinite(counter)) continue;
    if (wall > lastWall || (wall === lastWall && counter > lastCounter)) {
      lastWall = wall;
      lastCounter = counter;
    }
  }
  const now = Date.now();
  const [wall, counter] = now > lastWall ? [now, 0] : [lastWall, lastCounter + 1];
  return `${String(wall).padStart(13, '0')}-${String(counter).padStart(6, '0')}-${node}`;
}

/**
 * Several synced keys updated together in one persist and one exchange round (for example a theme
 * or artwork change on this phone). When `recordAppliedAppearance` is true, each written HLC is
 * recorded in `appliedAppearanceHlcs` so our own edit never echoes back as an inbound patch.
 */
export async function editSyncedEntries(
  updates: ReadonlyArray<readonly [string, unknown]>,
  recordAppliedAppearance = false,
): Promise<void> {
  if (updates.length === 0) return;
  const state = await load();
  const origin = `phone-${state.phoneId}`;
  const originName = pairingDeviceName();
  let changed = false;
  for (const [key, value] of updates) {
    if (isPermissionEntry(key)) continue;
    const current = state.entries[key];
    if (current !== undefined && JSON.stringify(current.value ?? null) === JSON.stringify(value ?? null)) {
      if (recordAppliedAppearance) state.appliedAppearanceHlcs[key] = current.hlc;
      continue;
    }
    const hlc = nextHlc(state, origin);
    state.entries[key] = {
      key,
      value,
      hlc,
      parent: current?.hlc ?? null,
      origin,
      originName,
    };
    if (recordAppliedAppearance) state.appliedAppearanceHlcs[key] = hlc;
    changed = true;
  }
  if (!changed) return;
  publishEntries(state);
  try {
    await saveStored(state);
  } catch {
    // Kept for this run; the next exchange still carries it.
  }
  syncSoon();
}

/**
 * A change made on this phone to a synced key (gx-core settings_sync/entries.rs `local_edit`): stored with a new
 * stamp under the phone's own member id, so the next exchange hands it to every computer, where the newest stamp of
 * a key wins as between computers. Nothing is written when the key already says `value`.
 */
export async function editSyncedEntry(key: string, value: unknown): Promise<void> {
  await editSyncedEntries([[key, value]]);
}

/** This phone's stable settings-sync id (the same `phoneId` sent in `settingsSyncExchange`). */
export async function getSettingsSyncPhoneId(): Promise<string> {
  const state = await load();
  return state.phoneId;
}

/** Ensures synced entries are loaded from storage before reading `useSyncedEntriesStore`. */
export async function ensureSettingsSyncLoaded(): Promise<void> {
  await load();
}

/** Starts the rounds: every half minute and whenever the app comes to the front. */
export function initSettingsSync(): void {
  if (started) return;
  started = true;
  void load();
  setInterval(() => void round(), ROUND_MS);
  useSettingsStore.subscribe((state, previous) => {
    if (state.hydrated && !previous.hydrated && stored !== null) {
      if (applySyncedAppearance(stored)) {
        void saveStored(stored).catch(() => {});
      }
    }
  });
  useInventoryStore.subscribe((state, previous) => {
    if (state.inventoriesByMachineId !== previous.inventoriesByMachineId) exchangeWhenAComputerChanged();
  });
  AppState.addEventListener('change', (next) => {
    if (next === 'active') void round();
  });
}

/** What made the last early exchange, per computer, so one difference that stays (a value it refuses) asks once. */
const askedFor = new Map<string, string>();

/**
 * A computer that syncs Sidebar organization shows a value other than the synced one: it was changed there since the
 * last exchange (or has not taken this phone's edit yet), so the two meet now and the change shows on the phone in a
 * moment rather than on the next half-minute round.
 */
function exchangeWhenAComputerChanged(): void {
  const { categoriesByMachine, values } = useSyncedEntriesStore.getState();
  const synced = syncedSidebarValues(values);
  for (const [machineId, inventory] of Object.entries(useInventoryStore.getState().inventoriesByMachineId)) {
    if (
      !(categoriesByMachine[machineId] ?? []).includes('spaces') ||
      !inventory.hasLoaded ||
      inventory.fromCache ||
      inventory.serverSummary === null
    ) {
      continue;
    }
    const difference = computerDiffersFromSynced(inventory.serverSummary, synced);
    if (difference === null) {
      askedFor.delete(machineId);
      continue;
    }
    if (askedFor.get(machineId) === difference) continue;
    askedFor.set(machineId, difference);
    syncSoon();
  }
}

/**
 * A Sidebar organization setting changed on this phone (its Settings page or a list menu): applied here at once and
 * handed to every computer at the next exchange, which runs in a moment.
 */
export function setSidebarSetting<K extends SidebarOrganizationKey>(key: K, value: SidebarOrganization[K]): void {
  void editSyncedEntry(`${SIDEBAR_ORGANIZATION_PREFIX}${key}`, value);
}

/**
 * Applies a theme/artwork settings patch locally on this phone and, when Settings Sync is carrying
 * Appearance with at least one computer, forwards the synced Appearance keys (`windowArt`,
 * `windowArtLight`, `windowArtDim`, `themeRoles`, colours and palettes) to the next exchange.
 * Desktop-only window transparency keys are never written by the phone.
 */
export function patchThemeSettings(patch: Partial<GhostexSettings>): void {
  useSettingsStore.getState().patchSettings(patch);
  if (!useSettingsStore.getState().settings.settingsSyncThroughPhone) return;
  const { categoriesByMachine, values, hlcs } = useSyncedEntriesStore.getState();
  if (!isAppearanceSyncActive(categoriesByMachine, values) || appearanceOffByPrimary(values, hlcs)) return;
  const updates = pickAppearanceSyncUpdates(patch);
  if (updates.length > 0) {
    void editSyncedEntries(updates, true);
  }
}
