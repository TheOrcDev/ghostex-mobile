/**
 * The notifications question, asked once the first computer is paired instead of at the first launch.
 *
 * CDXC:Notifications 2026-11-11 DECISION:
 * User, on the first-run page (step 20, the phone's notifications question at first launch), picked "Ask after
 * pairing, with a reason": nothing is paired at the first launch, so there is nothing to be notified about. Once the
 * phone has a saved computer, the app says in one line why it would notify ("Get a ping when an agent needs you")
 * and, on Turn on notifications, shows the system's own prompt: the one-time ask of `firstAsk.ts` (which keeps the quiet
 * defaults of Settings > Notifications). Not now is remembered too (`pairingAskAt`), so the question comes once;
 * Settings > Notifications turns them on later. A phone that already answered the system's ask (`askedAt`) is never
 * asked again.
 *
 * CDXC:Notifications 2026-12-24 DECISION:
 * User, on agent alerts for Android (Q2362), picked "Build it, and ask each person once": people turn alerts on
 * themselves, so nobody who allowed notifications for the ongoing notification before Android had alerts gets them
 * unasked. An Android phone that answered the pairing question back then (`pairingAskAt` only) is asked this one time
 * more (`androidAlertsAskAt`). Supersedes the 2026-11-11 part that asked Android only for its system permission.
 * SEE-ALSO: src/notifications/feedStore.ts (`installAttentionFeed` starts this), src/app/persistentNotification.ts
 * (Android's persistent notification, which no longer asks at startup).
 */

import { Platform } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { logAppEvent } from '../app/appLog';
import { enabledMachines, useMachinesStore } from '../machines/store';
import { useSettingsStore } from '../settings/store';
import { showAlert } from '../components/common/dialog/alert';
import { ANDROID_ALERTS_ON } from './androidAlerts';

/** Android without agent alerts: the question is only about its own permission, for the ongoing notification. */
const PERMISSION_ONLY = Platform.OS === 'android' && !ANDROID_ALERTS_ON;

export const PAIRING_ASK_TITLE = PERMISSION_ONLY ? 'See your agents in a notification' : 'Get a ping when an agent needs you';
export const PAIRING_ASK_BODY = PERMISSION_ONLY
  ? 'While Ghostex runs, a notification can list your agents and show which ones need you. You can change it later in Settings › This phone › Notifications.'
  : 'Ghostex can tell you when an agent finishes or has a question, even while the app is closed. You can change it later in Settings › This phone › Notifications.';

/** Android with agent alerts keeps its answer apart, so a person who answered before is asked once more. */
const ANSWERED_AT = Platform.OS === 'android' && ANDROID_ALERTS_ON ? 'androidAlertsAskAt' : 'pairingAskAt';

let showing = false;
let installed = false;

function due(): boolean {
  const settings = useSettingsStore.getState();
  const machines = useMachinesStore.getState();
  if (!settings.hydrated || !machines.hydrated) return false;
  const notifications = settings.settings.notifications;
  if (notifications[ANSWERED_AT] !== undefined) return false;
  // Answered in Settings > Notifications, or before 2026-11-11 at a first launch: the answer stands.
  if (!PERMISSION_ONLY && notifications.askedAt !== undefined) return false;
  return enabledMachines(machines).length > 0;
}

function remember(): void {
  const settings = useSettingsStore.getState();
  const now = new Date().toISOString();
  settings.setSetting('notifications', {
    ...settings.settings.notifications,
    pairingAskAt: now,
    [ANSWERED_AT]: now,
  });
}

function ask(askSystem: () => Promise<void>): void {
  if (showing || !due()) return;
  showing = true;
  showAlert(PAIRING_ASK_TITLE, PAIRING_ASK_BODY, [
    {
      text: 'Not now',
      style: 'cancel',
      onPress: () => {
        showing = false;
        remember();
      },
    },
    {
      text: 'Turn on notifications',
      onPress: () => {
        showing = false;
        remember();
        if (PERMISSION_ONLY) {
          void GhostexNative.requestNotificationPermission().catch((error: unknown) => {
            logAppEvent(`Notifications: the Android permission ask failed (${String(error).slice(0, 80)})`);
          });
        } else {
          void askSystem();
        }
      },
    },
  ]);
}

/** Watches the saved computers and settings, and asks once when the first computer is there. */
export function installAskAfterPairing(askSystem: () => Promise<void>): void {
  if (installed) return;
  installed = true;
  const check = () => ask(askSystem);
  useMachinesStore.subscribe(check);
  useSettingsStore.subscribe(check);
  check();
}
