/**
 * The computers on this phone that came with another one (`groupComputers.ts`), and those the person removed from the
 * phone since, which don't come back by themselves.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

export type GroupEntry = {
  machineId: string;
  /** This phone's id on that computer. Another approval gives another one. */
  deviceId: string;
  /** Its Tailscale address as last told, or null when it was added through Easy Connect. */
  host: string | null;
  /** The computers (server ids) that said they are with it. */
  toldBy: string[];
  /** The person removed it from this phone. */
  removed?: true;
};

const STORAGE_KEY = 'groupComputers.v1';

let entries: Promise<Map<string, GroupEntry>> | null = null;

/** By the computer's server id. */
export function groupEntries(): Promise<Map<string, GroupEntry>> {
  entries ??= AsyncStorage.getItem(STORAGE_KEY).then((text) => {
    try {
      return new Map(Object.entries((JSON.parse(text ?? '{}') ?? {}) as Record<string, GroupEntry>));
    } catch {
      return new Map<string, GroupEntry>();
    }
  });
  // A failed read is tried again the next time.
  entries.catch(() => {
    entries = null;
  });
  return entries;
}

export async function saveGroupEntries(): Promise<void> {
  const saved = JSON.stringify(Object.fromEntries(await groupEntries()));
  await AsyncStorage.setItem(STORAGE_KEY, saved).catch(() => undefined);
}

/** The person removed the computer `machineId` from this phone. */
export async function noteRemovedByPerson(machineId: string): Promise<void> {
  for (const entry of (await groupEntries()).values()) {
    if (entry.machineId === machineId) entry.removed = true;
  }
  await saveGroupEntries();
}
