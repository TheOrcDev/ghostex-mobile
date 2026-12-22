/**
 * Android persistent-notification feed (port of the Termux fork's
 * TermuxService notification): while at least one machine is configured, a
 * silent ongoing foreground-service notification shows the remote session
 * inventory, stated and ordered as the bell's list (Needs you, Done, Failed,
 * then working, then the rest: persistentNotificationRows.ts), and keeps SSH +
 * warm terminals alive in the background. A row's tap opens its session as the
 * bell's row does, marking its rows read (`source=notification`, deepLinks.ts).
 *
 * CDXC:ScreenshotMode 2026-12-22 WHY: the notification shows in the shade and on the lock screen, where no screen mask
 * reaches, and it listed raw session titles and project names during a broadcast. As the Live Activity's and the
 * widgets' rows are (src/notifications/broadcastRows.ts), they are masked before they leave the app; not masked in
 * time, a row says only "Session" with no project.
 */

import { Platform } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import type { NotificationSessionRow } from '../../modules/ghostex-native/src/GhostexNative.types';
import { subscribeMaskGeneration, wasmMaskGeneration } from '../broadcast/wasmMask';
import { useInventoryStore } from '../inventory/store';
import { useMachinesStore } from '../machines/store';
import { currentAttentionInbox } from '../notifications/attentionInbox';
import { maskRowNames } from '../notifications/broadcastRows';
import { useAttentionFeedStore } from '../notifications/feedStore';
import { useSettingsStore } from '../settings/store';
import { broadcastModeForOutsideText } from '../settingsSync/broadcastMode';
import { useSyncedEntriesStore } from '../settingsSync/syncedEntries';
import { notificationRows, type NotificationSource } from './persistentNotificationRows';

let installed = false;
let serviceEnabled = false;
let lastRowsJson = '';
/** Goes up with every update, so rows masked for an older one are never sent after a newer one's. */
let updates = 0;

/** The rows with their titles and project names masked; generic ones when the mask did not answer in time. */
async function maskedRows(rows: readonly NotificationSessionRow[]): Promise<NotificationSessionRow[]> {
  const masked = await maskRowNames(rows.map((row) => ({ agentName: row.title, project: row.project })));
  return rows.map((row, index) => ({
    ...row,
    title: masked?.[index]?.agentName || 'Session',
    project: masked?.[index]?.project ?? '',
  }));
}

function collectRows(): NotificationSessionRow[] {
  const inventories = useInventoryStore.getState().inventoriesByMachineId;
  const sources: NotificationSource[] = [];
  for (const [machineId, inventory] of Object.entries(inventories)) {
    if (inventory.summary !== null && !inventory.fromCache) sources.push({ machineId, summary: inventory.summary });
  }
  // The bell's inbox states and orders the rows, so the two clear together (persistentNotificationRows.ts).
  const rows = notificationRows(sources, currentAttentionInbox());
  return useSettingsStore.getState().settings.ongoingNeedsYouOnly
    ? rows.filter((row) => row.status === 'attention')
    : rows;
}

function sync(): void {
  const hasMachines = useMachinesStore.getState().machines.length > 0;
  if (hasMachines !== serviceEnabled) {
    serviceEnabled = hasMachines;
    void GhostexNative.setPersistentNotificationEnabled(hasMachines).catch(() => {});
    if (!hasMachines) {
      lastRowsJson = '';
      updates += 1;
      return;
    }
  }
  if (!serviceEnabled) return;
  const rows = collectRows();
  const broadcastMode = broadcastModeForOutsideText();
  const json = JSON.stringify([broadcastMode ? wasmMaskGeneration() : null, rows]);
  if (json === lastRowsJson) return;
  lastRowsJson = json;
  const update = ++updates;
  if (!broadcastMode) {
    void GhostexNative.updatePersistentNotification(rows).catch(() => {});
    return;
  }
  void maskedRows(rows)
    .then((shown) => (update === updates ? GhostexNative.updatePersistentNotification(shown) : undefined))
    .catch(() => {});
}

/** Install once at app startup (no-op on iOS). */
export function initPersistentNotification(): void {
  if (installed || Platform.OS !== 'android') return;
  installed = true;
  // Android 13's notifications permission is asked once the first computer is paired, with a reason
  // (src/notifications/askAfterPairing.ts), not at startup.
  useInventoryStore.subscribe(() => sync());
  useMachinesStore.subscribe(() => sync());
  // The bell's inbox also reads the feeds, the closed lists and the sessions removed from the list.
  useAttentionFeedStore.subscribe(() => sync());
  useSettingsStore.subscribe(() => sync());
  // Broadcast mode turning on or off, and new private values, write the rows again.
  useSyncedEntriesStore.subscribe(() => sync());
  subscribeMaskGeneration(() => sync());
  sync();
}
