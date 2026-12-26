/**
 * Whether Android has agent alerts: notifications a computer sends this phone when an agent finishes or needs you.
 *
 * CDXC:Notifications 2026-12-24 WHY: these alerts send the phone's push token to Expo and Google, and the Play Store's
 * data safety form must say so before any installed app does it. An over-the-air update from main reaches every
 * Android app, the Play one too, so the alerts stay off here until that form is right, and then this one line turns
 * them on. While it is off Android is as it was before the alerts: no push token is asked for, nothing is registered
 * with a computer, Settings has no rows for them, and the question after pairing asks only for Android's own
 * permission, for the ongoing notification.
 */
export const ANDROID_ALERTS_ON: boolean = false;
