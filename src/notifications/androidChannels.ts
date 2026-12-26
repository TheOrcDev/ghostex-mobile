/**
 * The Android notification channels agent alerts go to. On Android the channel, not the notification, decides
 * whether a notice sounds and which sound it plays, and a channel's sound cannot change once it exists, so there is
 * one channel for each chosen sound (its id names the sound), one without a sound for Silent, and one for the pushes
 * of a computer whose Ghostex names no channel yet. When the person picks another sound, the channel of the new one
 * is made and the one no choice uses any more goes, so Android's own list for Ghostex stays short.
 *
 * CDXC:Notifications 2026-12-24 WHY: a computer only ever names ids this phone sent it (`channels` in the push
 * registration, `pushToken.ts`), so the channels exist before the registration goes out (`ensureAlertChannels` runs
 * at each registration pass). A computer that was out of reach when the sound changed still names the old channel;
 * its push then lands in
 * `UNNAMED_CHANNEL` until the phone registers with it again.
 * SEE-ALSO: server/src/push/channels.rs, src/notifications/sounds.ts (the sounds), the persistent notification's own
 * channel in modules/ghostex-native (not touched here).
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { AndroidChannelsCopy } from '../copy/androidNotifications';
import { useSettingsStore } from '../settings/store';
import { ANDROID_ALERTS_ON } from './androidAlerts';
import type { PushChannels } from './pushToken';
import { effectiveSound, soundFileBase } from './sounds';

/** Every channel made here starts with this, so clearing old ones touches no other channel of the app. */
const PREFIX = 'alerts-';
const SILENT_CHANNEL = `${PREFIX}silent`;
/**
 * The channel Firebase puts a push in that names none (from a computer older than `pushChannels`) or one the phone no
 * longer has. Firebase makes it itself, named "Miscellaneous" and without a banner, unless it is there already; so it
 * is made here first, with a name that says what it is and the banner of the others.
 */
const UNNAMED_CHANNEL = 'fcm_fallback_notification_channel';

function soundChannel(kind: 'finished' | 'needsYou'): { id: string; sound: string | null } {
  const sound = effectiveSound(kind, useSettingsStore.getState().settings);
  return { id: `${PREFIX}${kind === 'finished' ? 'finished' : 'needs-you'}-${sound}`, sound: soundFileBase(sound) };
}

/** The channels the sounds chosen now go to; `undefined` on the iPhone, which has none, and while Android's alerts are off. */
export function alertChannels(): PushChannels | undefined {
  if (Platform.OS !== 'android' || !ANDROID_ALERTS_ON) return undefined;
  return { finished: soundChannel('finished').id, needsYou: soundChannel('needsYou').id, silent: SILENT_CHANNEL };
}

async function makeSoundChannel(id: string, name: string, sound: string | null): Promise<void> {
  await Notifications.setNotificationChannelAsync(id, {
    name,
    importance: Notifications.AndroidImportance.HIGH,
    enableVibrate: true,
    // Standard leaves the sound out: Android's own notification sound.
    ...(sound === null ? {} : { sound: `${sound}.mp3` }),
  });
}

/** What the last run made (ids and names), so a run with nothing to change asks Android nothing. */
let made: string | null = null;

/** Makes the channels of the sounds chosen now and removes the ones of sounds chosen before; nothing on the iPhone. */
export async function ensureAlertChannels(): Promise<void> {
  const wanted = alertChannels();
  if (wanted === undefined) return;
  const making = [...Object.values(wanted), AndroidChannelsCopy.finished].join('\n');
  if (making === made) return;
  await makeSoundChannel(wanted.finished, AndroidChannelsCopy.finished, soundChannel('finished').sound);
  await makeSoundChannel(wanted.needsYou, AndroidChannelsCopy.needsYou, soundChannel('needsYou').sound);
  await makeSoundChannel(UNNAMED_CHANNEL, AndroidChannelsCopy.unnamed, null);
  await Notifications.setNotificationChannelAsync(SILENT_CHANNEL, {
    name: AndroidChannelsCopy.silent,
    importance: Notifications.AndroidImportance.LOW,
    enableVibrate: false,
    sound: null,
  });
  const current = new Set<string>(Object.values(wanted));
  for (const { id } of await Notifications.getNotificationChannelsAsync()) {
    if (id.startsWith(PREFIX) && !current.has(id)) await Notifications.deleteNotificationChannelAsync(id);
  }
  made = making;
}
