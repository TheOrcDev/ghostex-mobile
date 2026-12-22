/**
 * Per-session allowlist of non-localhost Web Preview tabs/origins explicitly revealed by the user
 * while Broadcast mode is on. Cleared automatically whenever Broadcast mode turns off so the next
 * Broadcast session starts fully covered.
 *
 * CDXC:ScreenshotMode 2026-12-16 DECISION:
 * User (Q30): Web views are "Covered until you allow that tab; localhost shown".
 */

import { create } from 'zustand';

import { SCREENSHOT_MODE_SYNC_KEY } from '../settingsSync/broadcastMode';
import { useSyncedEntriesStore } from '../settingsSync/syncedEntries';

type BroadcastAllowState = {
  /** Keys of Web Preview sites/tabs allowed during the current Broadcast session. */
  allowedWebKeys: Record<string, true>;
  allowWebKey: (key: string) => void;
  clearAll: () => void;
};

export const useBroadcastAllowStore = create<BroadcastAllowState>((set) => ({
  allowedWebKeys: {},
  allowWebKey: (key) =>
    set((state) => (state.allowedWebKeys[key] ? state : { allowedWebKeys: { ...state.allowedWebKeys, [key]: true } })),
  clearAll: () => set({ allowedWebKeys: {} }),
}));

// Automatically reset allowed covers whenever Broadcast mode turns off.
useSyncedEntriesStore.subscribe((state, previous) => {
  const wasOn = previous.values[SCREENSHOT_MODE_SYNC_KEY] === true;
  const isOn = state.values[SCREENSHOT_MODE_SYNC_KEY] === true;
  if (wasOn && !isOn) {
    useBroadcastAllowStore.getState().clearAll();
  }
});
