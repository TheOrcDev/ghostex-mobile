/**
 * The primary computer as this phone's synced entries name it: the computer whose settings the other computers and
 * the phones use (gx-core settings_sync/primary.rs `primary_of`, the same rules). The phone only shows it; it is
 * picked in Settings › Sync on a computer, and the pick reaches the phone with the other synced entries.
 *
 * CDXC:SettingsSync 2026-12-05 DECISION:
 * User (Q486 to Q492 and the note "when we set a primary it's set for all machines and the phone also"): the phone
 * shows which computer is the primary in Settings › Sync and "From <primary>" on the settings that follow it, and it
 * takes the primary's settings through the sync it already does. Only a computer can be the primary. Since
 * 2026-12-10 the primary is called the main computer, and the phone picks it too (`pickMainComputer`).
 * SEE-ALSO: packages/gx-core/src/settings_sync/primary.rs, server/src/settings_sync/primary.rs.
 */

import { useSettingsStore } from '../settings/store';
import { editSyncedEntry, useSettingsSyncStore } from './settingsSync';
import { useSyncedEntriesStore } from './syncedEntries';

export const PRIMARY_KEY = 'group/primary';

export type PrimaryComputer = { serverId: string; name: string };

/** The categories the phone applies, with their Settings › Sync switch and its default. */
const PHONE_CATEGORIES = {
  spaces: { label: 'Sidebar organization', switchKey: 'syncSpaces', defaultOn: true },
  appearance: { label: 'Appearance', switchKey: 'syncAppearance', defaultOn: false },
} as const;

export type PhoneSyncCategory = keyof typeof PHONE_CATEGORIES;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** The primary computer the entries name, while it is still a computer of the group (not removed, not a phone). */
export function primaryOf(values: Record<string, unknown>): PrimaryComputer | null {
  const picked = record(values[PRIMARY_KEY]);
  const serverId = typeof picked?.serverId === 'string' ? picked.serverId.trim() : '';
  if (serverId === '' || serverId.startsWith('phone-')) return null;
  if (values[`group/removed/${serverId}`] !== undefined) return null;
  const member = record(values[`group/member/${serverId}`]);
  const name =
    (typeof member?.name === 'string' && member.name) ||
    (typeof picked?.name === 'string' && picked.name) ||
    serverId;
  return { serverId, name };
}

/**
 * The primary computer's Settings › Sync switch for a category, or null while it hasn't written one since it was
 * picked (it is offline, or no primary is set). A switch written before the pick (a previous primary's) never counts:
 * the primary writes every switch again when it takes over (gx-core primary.rs `shared_switch_is_current`).
 */
export function primarySwitch(
  values: Record<string, unknown>,
  hlcs: Record<string, string>,
  category: PhoneSyncCategory,
): boolean | null {
  if (primaryOf(values) === null) return null;
  const key = `primary/setting/${PHONE_CATEGORIES[category].switchKey}`;
  const shared = values[key];
  const pickedAt = hlcs[PRIMARY_KEY];
  const writtenAt = hlcs[key];
  if (typeof shared !== 'boolean' || pickedAt === undefined || writtenAt === undefined) return null;
  return writtenAt > pickedAt ? shared : null;
}

/** Whether a category follows the primary: its switch there, else (not written yet) that switch's default. */
export function categoryFollowsPrimary(
  values: Record<string, unknown>,
  hlcs: Record<string, string>,
  category: PhoneSyncCategory,
): boolean {
  return primarySwitch(values, hlcs, category) ?? PHONE_CATEGORIES[category].defaultOn;
}

/** The primary computer has Appearance off: this phone takes no Appearance from sync, whatever entries it holds. */
export function appearanceOffByPrimary(values: Record<string, unknown>, hlcs: Record<string, string>): boolean {
  return primarySwitch(values, hlcs, 'appearance') === false;
}

/** The computers of the group by the synced entries (not phones, not removed), for the main computer picker. */
export function groupComputersOf(values: Record<string, unknown>): PrimaryComputer[] {
  return Object.keys(values)
    .filter((key) => key.startsWith('group/member/'))
    .map((key) => key.slice('group/member/'.length))
    .filter((serverId) => !serverId.startsWith('phone-') && values[`group/removed/${serverId}`] === undefined)
    .map((serverId) => {
      const member = record(values[`group/member/${serverId}`]);
      return { serverId, name: typeof member?.name === 'string' && member.name ? member.name : serverId };
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * Picks the main computer from the phone: the same synced `group/primary` entry a computer's Settings › Sync writes
 * (gx-core primary.rs `primary_value`), so the next exchange hands it to every computer.
 *
 * CDXC:GBots 2026-12-10 DECISION: user picked "Phone picks too" for where the main computer is picked (it was
 * picked on a computer only, CDXC:SettingsSync 2026-12-05 above). SEE-ALSO: server/src/gbots/main_computer/mod.rs.
 */
export function pickMainComputer(computer: PrimaryComputer): Promise<void> {
  return editSyncedEntry(PRIMARY_KEY, { serverId: computer.serverId, name: computer.name });
}

/** The computers this phone can pick as the main computer, while it carries settings. */
export function useGroupComputers(): PrimaryComputer[] {
  const values = useSyncedEntriesStore((state) => state.values);
  const carrying = useSettingsStore((state) => state.settings.settingsSyncThroughPhone);
  return carrying ? groupComputersOf(values) : [];
}

/** The primary computer, while this phone carries settings and one is set. */
export function usePrimaryComputer(): PrimaryComputer | null {
  const values = useSyncedEntriesStore((state) => state.values);
  const carrying = useSettingsStore((state) => state.settings.settingsSyncThroughPhone);
  return carrying ? primaryOf(values) : null;
}

/** How long since the last exchange with the main computer still counts as in touch (rounds run every 30s). */
const IN_TOUCH_MS = 10 * 60_000;

function agoText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
}

/**
 * "From Atlas" for the settings of `category` while they follow the primary computer Atlas, and "From Atlas ·
 * offline (last seen 2 h ago)" while this phone, which is paired with Atlas, hasn't synced with it lately.
 *
 * CDXC:SettingsSync 2026-12-19 DECISION:
 * User (Live page Q1980): the phone keeps its one line per page and adds "· offline" when it can tell cheaply. It can
 * only for a main computer this phone is paired with (its own last exchange with it); a main computer it reaches only
 * through another computer shows no offline state.
 */
export function usePrimaryLine(category: PhoneSyncCategory): string | null {
  const values = useSyncedEntriesStore((state) => state.values);
  const hlcs = useSyncedEntriesStore((state) => state.hlcs);
  const serverIdByMachine = useSyncedEntriesStore((state) => state.serverIdByMachine);
  const lastSyncAt = useSettingsSyncStore((state) => state.lastSyncAt);
  const primary = usePrimaryComputer();
  if (primary === null || !categoryFollowsPrimary(values, hlcs, category)) return null;
  const machineId = Object.keys(serverIdByMachine).find((id) => serverIdByMachine[id] === primary.serverId);
  if (machineId === undefined) return `From ${primary.name}`;
  const last = lastSyncAt[machineId];
  const now = Date.now();
  if (last !== undefined && now - last < IN_TOUCH_MS) return `From ${primary.name}`;
  return last === undefined
    ? `From ${primary.name} · offline`
    : `From ${primary.name} · offline (last seen ${agoText(now - last)})`;
}

/** The phone's categories that follow the primary, by their Settings › Sync names. */
export function usePrimaryFollowedLabels(): string[] {
  const values = useSyncedEntriesStore((state) => state.values);
  const hlcs = useSyncedEntriesStore((state) => state.hlcs);
  return (Object.keys(PHONE_CATEGORIES) as PhoneSyncCategory[])
    .filter((category) => categoryFollowsPrimary(values, hlcs, category))
    .map((category) => PHONE_CATEGORIES[category].label);
}
