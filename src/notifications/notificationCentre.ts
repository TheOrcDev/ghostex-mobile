/**
 * The phone's notification centre through `expo-notifications` (SDK 58, MIT): local notifications, the
 * permission behind the one-time ask, banners while the app is in front, taps, and push (remote notifications
 * and their background mode are on in the config plugin): the Expo push token, its changes, the push project
 * the build carries, and, on the iPhone only, the background task iOS runs for a push with content-available and the
 * link from iOS Settings to the app's own notification settings.
 *
 * On Android a notice goes to one of the channels of `androidChannels.ts`, and Firebase shows a push itself while the
 * app is not in front. The ongoing notification (`src/app/persistentNotification.ts`) is the app's own service, not
 * part of this.
 */

import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { GhostexNotificationSettings } from '../../modules/ghostex-notification-settings/src/GhostexNotificationSettings';
import { logAppEvent } from '../app/appLog';
import { useSettingsStore } from '../settings/store';
import { ANDROID_ALERTS_ON } from './androidAlerts';
import { alertChannels, ensureAlertChannels } from './androidChannels';
import type { BackgroundPushResult } from './backgroundPush';
import { HOST_EVENT_KINDS } from './events';
import type { PermissionAdapter, PermissionState } from './firstAsk';
import { maskScreenTextsAsync } from '../broadcast/wasmMask';
import { broadcastModeForOutsideText } from '../settingsSync/broadcastMode';
import type { NotificationCentre, NotificationData } from './notify';
import { parsePushScreenTarget } from './screenTarget';
import { effectiveSound, notificationSoundName } from './sounds';

export const NOTIFICATIONS_SUPPORTED = Platform.OS === 'ios' || (Platform.OS === 'android' && ANDROID_ALERTS_ON);

/**
 * Whether the system runs the app's background task for a push (`BACKGROUND_PUSH_TASK`): iOS, for the Live Activity,
 * the widgets and the record of what it showed. Android has no use for it and would run it for every push.
 */
export const BACKGROUND_PUSH_SUPPORTED = Platform.OS === 'ios';

/** True only on iOS builds that include the native in-app notification settings bridge. */
const SUPPORTS_APP_SETTINGS = Platform.OS === 'ios' && GhostexNotificationSettings !== null;

/** The name the background task for pushes is defined and registered under. */
export const BACKGROUND_PUSH_TASK = 'ghostex-background-push';

function permissionRequestOptions(): Notifications.NotificationPermissionsRequest {
  return {
    ios: {
      allowAlert: true,
      allowSound: true,
      allowBadge: false,
      ...(SUPPORTS_APP_SETTINGS ? { provideAppNotificationSettings: true } : {}),
    },
  };
}

function permissionState(status: Notifications.NotificationPermissionsStatus): PermissionState {
  if (Platform.OS === 'android') {
    if (status.granted && status.status === 'granted') return 'granted';
    // Android 13 and later say `denied` before anyone was asked, and after one refusal; both can still be asked.
    return status.canAskAgain ? 'undetermined' : 'denied';
  }
  switch (status.ios?.status) {
    case Notifications.IosAuthorizationStatus.AUTHORIZED:
    case Notifications.IosAuthorizationStatus.PROVISIONAL:
    case Notifications.IosAuthorizationStatus.EPHEMERAL:
      return 'granted';
    case Notifications.IosAuthorizationStatus.DENIED:
      return 'denied';
    default:
      return 'undetermined';
  }
}

export const expoPermission: PermissionAdapter = {
  current: async () => permissionState(await Notifications.getPermissionsAsync()),
  request: async () => permissionState(await Notifications.requestPermissionsAsync(permissionRequestOptions())),
};

let appSettingsConfirmed = false;
let appSettingsRefresh: Promise<void> | null = null;
/** What the app log last said about a refresh that did not get the link, so a repeated outcome is logged once. */
let appSettingsReported: 'failed' | 'notEnabled' | null = null;

function reportAppSettings(outcome: 'failed' | 'notEnabled'): void {
  if (appSettingsReported === outcome) return;
  appSettingsReported = outcome;
  // iOS's own error text stays out of the app log, which can be exported.
  logAppEvent(
    outcome === 'failed'
      ? 'Notifications: asking iOS for the link from iOS Settings to these settings failed; asked again when the app comes back'
      : 'Notifications: iOS did not turn on the link from iOS Settings to these settings; asked again when the app comes back',
  );
}

/**
 * Users who already granted notifications in an earlier build do not hold `.providesAppNotificationSettings` yet.
 * Re-requesting while already authorized updates iOS's granted options silently without prompting. A refresh that
 * fails, or after which iOS still does not hold the option, says so in the app log; the next refresh tries again.
 */
export function ensureProvidesAppNotificationSettings(): Promise<void> {
  if (!SUPPORTS_APP_SETTINGS || appSettingsConfirmed) return Promise.resolve();
  if (appSettingsRefresh !== null) return appSettingsRefresh;
  appSettingsRefresh = (async () => {
    try {
      const status = await Notifications.getPermissionsAsync();
      if (status.ios?.status !== Notifications.IosAuthorizationStatus.AUTHORIZED) return;
      if (status.ios.providesAppNotificationSettings === true) {
        appSettingsConfirmed = true;
        return;
      }
      const updated = await Notifications.requestPermissionsAsync(permissionRequestOptions());
      if (updated.ios?.providesAppNotificationSettings === true) {
        appSettingsConfirmed = true;
      } else {
        reportAppSettings('notEnabled');
      }
    } catch {
      // Startup goes on; the next launch or permission refresh tries again.
      reportAppSettings('failed');
    } finally {
      appSettingsRefresh = null;
    }
  })();
  return appSettingsRefresh;
}

/** The notification sound for `kind` as Settings › Notifications chose it: a bundled `.caf` file, or `default`. */
function chosenSoundName(kind: 'finished' | 'needsYou'): string {
  return notificationSoundName(effectiveSound(kind, useSettingsStore.getState().settings));
}

/**
 * Where a notice goes: at once, on Android in the channel that has its sound (or none). The iPhone needs neither a
 * channel nor a trigger.
 */
async function channelFor(sound: 'finished' | 'needsYou' | null): Promise<{ channelId: string } | null> {
  const channels = alertChannels();
  if (channels === undefined) return null;
  await ensureAlertChannels();
  return { channelId: channels[sound ?? 'silent'] };
}

/** How long a notification waits for the Broadcast-mode mask before it posts the generic words. */
const NOTIFICATION_MASK_TIMEOUT_MS = 1_500;

export const expoNotificationCentre: NotificationCentre = {
  post: async (request) => {
    /*
     * CDXC:ScreenshotMode 2026-12-19 WHY: the mask comes from the chat-core page, which Android and iOS hold back in
     * the background, so waiting for it with no limit could hold a notification for the page's 20 s start wait or lose
     * it (phone review 3). Past the limit the notification still posts, with gxserver's own Broadcast-mode words
     * (`broadcast_words` in server/src/push/message.rs) and none of the request's text.
     */
    const masked = await maskScreenTextsAsync([request.title, request.line], {
      chat: true,
      timeoutMs: NOTIFICATION_MASK_TIMEOUT_MS,
      always: broadcastModeForOutsideText(),
    });
    const [title, body] =
      masked ?? ['Ghostex', request.data.kind === 'finished' ? 'An agent finished.' : 'An agent needs you.'];
    // The chosen Agent needs you sound for a wait, else the Agent finished sound (`default` for Standard).
    const sound = request.data.kind === 'needsInput' ? 'needsYou' : 'finished';
    const android = Platform.OS === 'android';
    await Notifications.scheduleNotificationAsync({
      /*
      CDXC:Notifications 2026-12-24 WHY: Android has no stack by thread; a computer's push carries `machine:session` as
      its tag, and a notice with the same tag replaces the one before. The app's own notice takes that tag as its
      identifier, so one session has one notice in the shade whichever side posted it. (`threadIdentifier` would add a
      group summary, a second notice, on Android.)
      */
      identifier: android ? (request.threadId ?? request.identifier) : request.identifier,
      content: {
        title: title ?? '',
        body: body ?? '',
        sound: request.sound && chosenSoundName(sound),
        data: request.data,
        ...(android || request.threadId === undefined ? {} : { threadIdentifier: request.threadId }),
      },
      trigger: await channelFor(request.sound ? sound : null),
    });
  },
};

/**
 * Settings › Notifications › Send a test notification: one local notification 5 seconds from now, with the chosen
 * sound of `sound` (none when null), so the person can leave the app or lock the phone and see how a notice looks and
 * sounds. It goes through the phone only, not through a computer.
 */
export async function postTestNotification(
  title: string,
  body: string,
  sound: 'finished' | 'needsYou' | null,
): Promise<void> {
  const channel = await channelFor(sound);
  await Notifications.scheduleNotificationAsync({
    identifier: 'ghostex-test-notification',
    content: {
      title,
      body,
      sound: sound !== null && chosenSoundName(sound),
      ...(channel === null ? { threadIdentifier: 'ghostex-test' } : {}),
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, ...channel },
  });
}

/** The tap target of a notification: its own data, or (a push message without a link) its session and event kind. */
function tapData(response: Notifications.NotificationResponse): Partial<NotificationData> | null {
  if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return null;
  // The native dictionary as the SDK types it, widened by `null`, which a push without data can carry; each
  // field is checked before use.
  const data: Record<string, unknown> | null | undefined = response.notification.request.content.data;
  if (typeof data?.machineId !== 'string' || typeof data.sessionId !== 'string') return null;
  const kind = HOST_EVENT_KINDS.find((known) => known === data.kind);
  // A thread's approval opens its coordinator, where the card is relayed (`openSessionId`,
  // CDXC:Notifications 2026-11-14 in server/src/worker_alerts.rs).
  const opens = typeof data.openSessionId === 'string' && data.openSessionId.length > 0 ? data.openSessionId : null;
  const screenTarget = parsePushScreenTarget(data.screenTarget);
  return {
    machineId: data.machineId,
    sessionId: opens ?? data.sessionId,
    ...(kind !== undefined ? { kind } : {}),
    ...(typeof data.url === 'string' ? { url: data.url } : {}),
    ...(typeof data.notificationId === 'string' ? { notificationId: data.notificationId } : {}),
    ...(typeof data.inboxItem === 'string' && data.inboxItem.length > 0 ? { inboxItem: data.inboxItem } : {}),
    ...(screenTarget !== undefined ? { screenTarget } : {}),
  };
}

/** What a notification in front shows: the app's own banner with its sound, or nothing (a push the app took). */
const SHOWN: Notifications.NotificationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
};
const TAKEN: Notifications.NotificationBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

/**
 * Shows the app's notifications while it is in front (a banner over any screen, with its own sound) and hands
 * every tap to `onTap`, including the tap that started the app (a cold start), once: iOS can report that tap both
 * as the last response and to the listener. A push that iOS asks about (the app is in front, or inactive) goes to
 * `onPush` with its data and whether it carries a sound: when the app takes it (true), iOS shows nothing of it and
 * the app announces the event itself, once; otherwise iOS shows the push as it came. When iOS asks to open the app's
 * notification settings (the link iOS shows on Ghostex's notification settings), `onOpenSettings` runs on both cold
 * and warm launches.
 */
export function installNotificationCentre(
  onTap: (data: Partial<NotificationData>) => void,
  onPush: (data: unknown, sound: boolean) => boolean,
  onOpenSettings?: () => void,
): void {
  if (!NOTIFICATIONS_SUPPORTED) return;
  Notifications.setNotificationHandler({
    handleNotification: async ({ request }) => {
      // A trigger as the native side reports it: `push` for a remote notification, else the app's own.
      const trigger: unknown = request.trigger;
      const pushed = typeof trigger === 'object' && trigger !== null && 'type' in trigger && trigger.type === 'push';
      return pushed && onPush(request.content.data, (request.content.sound ?? null) !== null) ? TAKEN : SHOWN;
    },
  });
  let lastTapped: string | null = null;
  const handle = (response: Notifications.NotificationResponse | null): void => {
    if (response === null) return;
    const data = tapData(response);
    if (data === null) return;
    Notifications.clearLastNotificationResponse();
    // With its time: on Android every notice of a session has the same identifier.
    const tapped = `${response.notification.request.identifier}\n${response.notification.date}`;
    if (tapped === lastTapped) return;
    lastTapped = tapped;
    onTap(data);
  };
  handle(Notifications.getLastNotificationResponse());
  Notifications.addNotificationResponseReceivedListener(handle);
  if (GhostexNotificationSettings !== null && onOpenSettings !== undefined) {
    GhostexNotificationSettings.addListener('onOpenNotificationSettings', () => onOpenSettings());
    if (GhostexNotificationSettings.consumePendingOpenSettings()) onOpenSettings();
  }
  void ensureProvidesAppNotificationSettings();
}

/**
 * The push project the build carries (the EAS project id in the app config), or null: a build without one
 * cannot get an Expo push token.
 */
export function pushProjectId(): string | null {
  const projectId: unknown = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  return typeof projectId === 'string' && projectId.length > 0 ? projectId : null;
}

/** Fetches the phone's Expo push token for the project (from APNs and Expo); rejects when they give none. */
export async function expoPushToken(projectId: string): Promise<string> {
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

/**
 * Calls `onChange` with the system's device token each time it announces one: after every registration, also when the
 * token is the same as before, so the caller tells a new token from a repeated one (it stays out of the log).
 */
export function watchPushToken(onChange: (deviceToken: string) => void): void {
  if (!NOTIFICATIONS_SUPPORTED) return;
  Notifications.addPushTokenListener((token) =>
    onChange(typeof token.data === 'string' ? token.data : JSON.stringify(token.data)),
  );
}

/** Lets iOS run the background task for pushes (`BACKGROUND_PUSH_TASK`, defined where the app starts). */
export async function registerBackgroundPushTask(): Promise<void> {
  if (!BACKGROUND_PUSH_SUPPORTED) return;
  await Notifications.registerTaskAsync(BACKGROUND_PUSH_TASK);
}

/** A background run's outcome as iOS takes it. */
export function backgroundTaskResult(result: BackgroundPushResult): Notifications.BackgroundNotificationTaskResult {
  if (result === 'newData') return Notifications.BackgroundNotificationTaskResult.NewData;
  if (result === 'failed') return Notifications.BackgroundNotificationTaskResult.Failed;
  return Notifications.BackgroundNotificationTaskResult.NoData;
}
