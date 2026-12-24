/**
 * Unsend (`chatUnsend`, `chatUnsendSeconds`): how long a message waits before the agent gets it, shared with every
 * paired computer (packages/gx-core/src/settings_sync/settings_keys.rs). On at 5 seconds until someone says otherwise,
 * with an older computer too. The user's words are in packages/gx-chat-core/src/composer/unsend.rs, whose
 * `wait_from_settings` this mirrors.
 */

import { editSyncedEntry } from './settingsSync';
import { useSyncedEntriesStore, type SyncedEntriesState } from './syncedEntries';

export const UNSEND_KEY = 'always/setting/chatUnsend';
export const UNSEND_SECONDS_KEY = 'always/setting/chatUnsendSeconds';
export const UNSEND_SECONDS_MIN = 1;
export const UNSEND_SECONDS_MAX = 60;
const UNSEND_SECONDS_DEFAULT = 5;

export function clampUnsendSeconds(seconds: number): number {
  return Math.min(UNSEND_SECONDS_MAX, Math.max(UNSEND_SECONDS_MIN, Math.round(seconds)));
}

export function unsendOn(state: SyncedEntriesState): boolean {
  return state.values[UNSEND_KEY] !== false;
}

export function unsendSeconds(state: SyncedEntriesState): number {
  const seconds = state.values[UNSEND_SECONDS_KEY];
  return typeof seconds === 'number' && Number.isFinite(seconds)
    ? clampUnsendSeconds(seconds)
    : UNSEND_SECONDS_DEFAULT;
}

/** What a send from the chat box carries (`unsendMs`); 0 while Unsend is off. */
export function unsendMs(): number {
  const state = useSyncedEntriesStore.getState();
  return unsendOn(state) ? unsendSeconds(state) * 1000 : 0;
}

export function setUnsendOn(on: boolean): void {
  void editSyncedEntry(UNSEND_KEY, on);
}

export function setUnsendSeconds(seconds: number): void {
  void editSyncedEntry(UNSEND_SECONDS_KEY, clampUnsendSeconds(seconds));
}
