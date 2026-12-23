/**
 * Android runtime permissions and native file/screenshot handoff for the remote screen viewer.
 *
 * CDXC:RemoteScreen 2026-12-21 WHY: Android WebView microphone capture ships over the air with no
 * native patch needed: `modules/ghostex-native/android/src/main/AndroidManifest.xml` already
 * declares `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS`, and `react-native-webview@14.0.1`'s
 * `RNCWebChromeClient.onPermissionRequest` maps `PermissionRequest.RESOURCE_AUDIO_CAPTURE` to
 * `Manifest.permission.RECORD_AUDIO` and grants it synchronously once granted at runtime. Pre-requesting
 * `RECORD_AUDIO` here before asking the WebView to call `getUserMedia` also lets the UI distinguish
 * temporary denial from "Don't ask again" (`blocked`) and send the user to Android App Settings.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, PermissionsAndroid, Platform } from 'react-native';

import { GhostexNative } from '../../../modules/ghostex-native/src';
import { microphoneDeniedMessage } from '../../voice/microphone';

/** iOS allowed the microphone the last time a press asked. */
const IOS_MIC_ALLOWED_KEY = '@ghostex/remoteScreen/micAllowed/v1';

export type RemoteScreenPermissionStatus = 'granted' | 'denied' | 'blocked';

export type RemoteScreenPermissionResult = {
  status: RemoteScreenPermissionStatus;
  canAskAgain: boolean;
  /** Plain explanation when not granted; null when granted. */
  message: string | null;
};

/**
 * Checks whether the phone allows microphone capture without showing a system dialog.
 * On iOS checking would show the question, so it answers from the last time this phone allowed it
 * (`true`), or `null` when that is not known. A permission taken away since shows as the page's
 * `not-allowed`, after which the next press asks iOS itself.
 */
export async function checkRemoteScreenMicPermission(): Promise<boolean | null> {
  if (Platform.OS === 'ios') {
    return (await AsyncStorage.getItem(IOS_MIC_ALLOWED_KEY).catch(() => null)) === '1' ? true : null;
  }
  if (Platform.OS !== 'android') return null;
  try {
    return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  } catch {
    return false;
  }
}

/**
 * Requests microphone access for remote-screen voice/microphone streaming.
 * Distinguishes `'denied'` (can ask again) from `'blocked'` ("Don't ask again" on Android).
 */
export async function requestRemoteScreenMicPermission(
  purpose: string = 'send your microphone to the computer',
): Promise<RemoteScreenPermissionResult> {
  if (Platform.OS === 'ios') {
    const allowed = await GhostexNative.microphonePermission().catch(() => false);
    void (
      allowed ? AsyncStorage.setItem(IOS_MIC_ALLOWED_KEY, '1') : AsyncStorage.removeItem(IOS_MIC_ALLOWED_KEY)
    ).catch(() => undefined);
    if (allowed) return { status: 'granted', canAskAgain: true, message: null };
    return { status: 'blocked', canAskAgain: false, message: microphoneDeniedMessage(purpose, 'ios') };
  }
  if (Platform.OS !== 'android') {
    return { status: 'granted', canAskAgain: true, message: null };
  }

  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  try {
    if (await PermissionsAndroid.check(permission)) {
      return { status: 'granted', canAskAgain: true, message: null };
    }
    const result = await PermissionsAndroid.request(permission);
    if (result === PermissionsAndroid.RESULTS.GRANTED) {
      return { status: 'granted', canAskAgain: true, message: null };
    }
    if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
      return { status: 'blocked', canAskAgain: false, message: microphoneDeniedMessage(purpose, 'android') };
    }
    return { status: 'denied', canAskAgain: true, message: microphoneDeniedMessage(purpose, 'android') };
  } catch {
    return { status: 'denied', canAskAgain: true, message: microphoneDeniedMessage(purpose, 'android') };
  }
}

/** Opens the phone's system app settings so the user can re-enable a blocked permission. */
export async function openRemoteScreenPermissionSettings(): Promise<boolean> {
  try {
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}
