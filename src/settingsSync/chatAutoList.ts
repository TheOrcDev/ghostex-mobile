/**
 * The synced Auto List switch (`chatAutoList`, `always/setting/chatAutoList` in
 * `packages/gx-core/src/settings_sync/settings_keys.rs`), set in the computer's Settings > Chat (a Power User Flag,
 * off by default): the chat box's return key on a list item starts the next item (`chat/rust/autoList.ts`).
 */

import { useSyncedEntriesStore } from './syncedEntries';

export const CHAT_AUTO_LIST_SYNC_KEY = 'always/setting/chatAutoList';

/** Whether return on a list item in the chat box continues the list (off until set on). */
export function useChatAutoList(): boolean {
  return useSyncedEntriesStore((state) => state.values[CHAT_AUTO_LIST_SYNC_KEY] === true);
}
