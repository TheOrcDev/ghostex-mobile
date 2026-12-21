/**
 * The synced Work item topics flag (`workItemTopics`, `always/setting/workItemTopics` in
 * `packages/gx-core/src/settings_sync/settings_keys.rs`), set on the computer only: the Work
 * items panel shows its Topic line only while it is on. Off (and unset, for older computers) hides it.
 */

import { useSyncedEntriesStore } from './syncedEntries';

export const WORK_ITEM_TOPICS_SYNC_KEY = 'always/setting/workItemTopics';

/** Whether the Work items panel shows its Topic line (default false until the computer turns it on). */
export function useWorkItemTopics(): boolean {
  return useSyncedEntriesStore((state) => state.values[WORK_ITEM_TOPICS_SYNC_KEY] === true);
}
