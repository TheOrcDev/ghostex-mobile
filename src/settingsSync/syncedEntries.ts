/**
 * The synced values the phone applies, published by settingsSync.ts after every load, exchange and edit: each
 * entry's value by key (deleted entries left out), who wrote it, and which categories each computer synced at its
 * last exchange. Its own module, with no imports from the app, so the inventory store can read it without a cycle.
 */

import { create } from 'zustand';

export type SyncedEntriesState = {
  /** The saved copy was read (or its read failed): the app may start. */
  loaded: boolean;
  /** The entries are known: the saved copy was read whole, or a computer answered since (settingsSync.ts). */
  entriesKnown: boolean;
  values: Record<string, unknown>;
  origins: Record<string, string>;
  /** Each held entry's stamp, by key (deleted entries left out), to tell a shared Sync switch written before the
   * primary computer was picked from one written since (primary.ts). */
  hlcs: Record<string, string>;
  categoriesByMachine: Record<string, string[]>;
  /** Each computer's settings sync id (its `serverId`) by the phone's computer id, from its last exchange, to tell
   * which saved computer is the primary (sessionOrderComputer.ts). */
  serverIdByMachine: Record<string, string>;
};

/** Shared with Send with on every paired computer. Missing on older profiles means off. */
export const QUEUE_WHILE_WORKING_KEY = 'always/setting/chatQueueWhileWorking';

export function queueWhileWorking(state: SyncedEntriesState): boolean {
  return state.values[QUEUE_WHILE_WORKING_KEY] === true;
}

export const useSyncedEntriesStore = create<SyncedEntriesState>(() => ({
  loaded: false,
  entriesKnown: false,
  values: {},
  origins: {},
  hlcs: {},
  categoriesByMachine: {},
  serverIdByMachine: {},
}));
