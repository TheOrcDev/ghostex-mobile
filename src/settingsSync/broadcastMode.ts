/**
 * Broadcast mode (`screenshotMode` + `screenshotModeAuto`) synced across computers and this phone.
 *
 * CDXC:ScreenshotMode 2026-12-16 DECISION:
 * User (Q24-Q33): grow Screenshot mode into Broadcast mode (no second switch), keep the stored key
 * `screenshotMode` (`always/setting/screenshotMode`) plus `screenshotModeAuto`
 * (`always/setting/screenshotModeAuto`) so it syncs everywhere (all computers and the phone),
 * superseding the 2026-11-20 "never synced to other computers" rule. Turn on automatically when
 * the phone records or mirrors its screen (`phoneCapture:<phoneId>`), and turn off automatically
 * only when the same source turned it on. No reveal on hover or tap: seeing a hidden value means
 * turning Broadcast mode off.
 *
 * SEE-ALSO: packages/gx-core/src/settings_sync/settings_keys.rs (`ALWAYS_SYNCED_KEYS`),
 * modules/ghostex-native/ios/GhostexScreenCaptureObserver.swift,
 * modules/ghostex-native/android/src/main/java/expo/modules/ghostexnative/GhostexScreenCaptureObserver.kt.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { create } from 'zustand';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { showToast } from '../components/common/appToast';
import { editSyncedEntries, ensureSettingsSyncLoaded, getSettingsSyncPhoneId, syncNow } from './settingsSync';
import { useSyncedEntriesStore } from './syncedEntries';

export const SCREENSHOT_MODE_SYNC_KEY = 'always/setting/screenshotMode';
export const SCREENSHOT_MODE_AUTO_SYNC_KEY = 'always/setting/screenshotModeAuto';
/**
 * Turn on Broadcast mode automatically, on unless it was turned off.
 *
 * CDXC:ScreenshotMode 2026-12-19 DECISION: User: "let's please add a toggle for automatically enabling broadcast mode.
 * enabled by default". The computers' own setting (apps/desktop/src/app/screenshot_mode.rs `BROADCAST_AUTO_ON_KEY`), so
 * turning it off on one device stops the automatic turning on everywhere. Turning it off never turns Broadcast mode off.
 */
const BROADCAST_AUTO_ON_SYNC_KEY = 'always/setting/broadcastAutoOn';

const PHONE_CAPTURE_PREFIX = 'phoneCapture:';
const FIRST_NOTICE_KEY = 'broadcastMode.firstNoticeShown.v1';

/** Whether Broadcast mode is currently active (read reactively from synced entries). */
export function useBroadcastMode(): boolean {
  return useSyncedEntriesStore((state) => state.values[SCREENSHOT_MODE_SYNC_KEY] === true);
}

/** Who automatically turned Broadcast mode on (`""` when manual or off). */
export function useBroadcastModeAuto(): string {
  return useSyncedEntriesStore((state) => {
    const value = state.values[SCREENSHOT_MODE_AUTO_SYNC_KEY];
    return typeof value === 'string' ? value : '';
  });
}

/** Whether Broadcast mode may turn itself on. */
export function useBroadcastAutoOn(): boolean {
  return useSyncedEntriesStore((state) => state.values[BROADCAST_AUTO_ON_SYNC_KEY] !== false);
}

/** Non-hook snapshot of whether Broadcast mode is currently active. */
export function isBroadcastModeOn(): boolean {
  return useSyncedEntriesStore.getState().values[SCREENSHOT_MODE_SYNC_KEY] === true;
}

/**
 * Whether text that leaves the app (the Live Activity, the widgets, notifications) must be masked: Broadcast mode is
 * on, or the synced settings are not known (not loaded yet, or their read failed and no computer has answered since).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: a cold background push loaded the local settings only, so Broadcast mode read
 * as off and raw session titles reached the lock screen (Astra review). Until the synced value is known, these
 * surfaces fail closed.
 */
export function broadcastModeForOutsideText(): boolean {
  const state = useSyncedEntriesStore.getState();
  return !state.entriesKnown || state.values[SCREENSHOT_MODE_SYNC_KEY] === true;
}

/** Non-hook snapshot of `screenshotModeAuto` (`""` when manual or off). */
export function broadcastModeAutoSource(): string {
  const value = useSyncedEntriesStore.getState().values[SCREENSHOT_MODE_AUTO_SYNC_KEY];
  return typeof value === 'string' ? value : '';
}

/**
 * Human-readable origin label for an automatic Broadcast mode source, or null when set by hand.
 * Uses "computer", never "Mac".
 */
export function broadcastAutoOriginLabel(autoSource: string): string | null {
  if (autoSource.startsWith(PHONE_CAPTURE_PREFIX)) {
    return 'Turned on automatically while this phone records or mirrors its screen.';
  }
  if (autoSource.startsWith('remoteScreen:')) {
    return "Turned on automatically while a computer's Remote screen is being shared.";
  }
  return null;
}

async function maybeShowFirstEnableToast(): Promise<void> {
  try {
    const seen = await AsyncStorage.getItem(FIRST_NOTICE_KEY);
    if (seen === '1') return;
    await AsyncStorage.setItem(FIRST_NOTICE_KEY, '1');
    showToast('Broadcast mode is on. Passwords that look like words, pictures and other apps can still show.');
  } catch {
    // Non-fatal: the Settings row carries the same disclosure.
  }
}

/**
 * Manual toggle of Broadcast mode (Settings switch, Broadcasting pill, or cover action).
 * Always writes `screenshotMode` and clears `screenshotModeAuto = ""` in one synced edit so a
 * switch the user touched by hand never turns itself off automatically (contract §2 rule 3).
 */
export async function setBroadcastModeByHand(enabled: boolean): Promise<void> {
  await editSyncedEntries([
    [SCREENSHOT_MODE_SYNC_KEY, enabled],
    [SCREENSHOT_MODE_AUTO_SYNC_KEY, ''],
  ]);
  if (enabled) {
    void maybeShowFirstEnableToast();
  }
}

/** Turn on Broadcast mode automatically (its Settings switch). */
export async function setBroadcastAutoOn(enabled: boolean): Promise<void> {
  await editSyncedEntries([[BROADCAST_AUTO_ON_SYNC_KEY, enabled]]);
}

/** Turns Broadcast mode off and stops it turning on by itself, in one edit. */
export async function turnOffBroadcastModeAndStopAutomatic(): Promise<void> {
  await editSyncedEntries([
    [SCREENSHOT_MODE_SYNC_KEY, false],
    [SCREENSHOT_MODE_AUTO_SYNC_KEY, ''],
    [BROADCAST_AUTO_ON_SYNC_KEY, false],
  ]);
}

let captureInitDone = false;
/** Writes of the capture state, one at a time; a stop's wait for the computers happens before it joins. */
let captureWrites: Promise<void> = Promise.resolve();
/** Bumped by every capture state the phone learns (an event or a poll's answer). */
let captureEventSeq = 0;

/** Whether the phone's capture state has been read once since start (the screens wait for it). */
const useCaptureChecked = create<{ checked: boolean }>(() => ({ checked: false }));

/** Whether the first screen-capture check has been applied, so a recording at start is masked before screens draw. */
export function useBroadcastCaptureChecked(): boolean {
  return useCaptureChecked((state) => state.checked);
}

function queueCaptureWrite(write: () => Promise<void>): Promise<void> {
  const run = captureWrites.then(write);
  captureWrites = run.catch(() => undefined);
  return run;
}

/**
 * Applies a phone screen-capture state change (screen recording or mirroring) following
 * contract §2 rules 1 and 2:
 * - Auto on: if `screenshotMode` is false, write `screenshotMode = true` and
 *   `screenshotModeAuto = "phoneCapture:<phoneId>"` in one edit. If already true, or if the synced
 *   `broadcastAutoOn` switch is off ("Off: only you turn it on"), write nothing.
 * - Auto off: only if `screenshotMode === true` and `screenshotModeAuto === "phoneCapture:<phoneId>"`,
 *   write `screenshotMode = false` and `screenshotModeAuto = ""` in one edit and show a toast.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: a start used to queue behind a stop that waited up to 20 seconds per computer
 * for the exchange, leaving a recording unmasked meanwhile, and that stop then wrote off and toasted "stopped" while
 * recording (CodeRabbit review). A start writes at once; a stop waits for the computers first, then writes only if no
 * newer capture state arrived meanwhile.
 */
export function handlePhoneScreenCaptureChange(captured: boolean): Promise<void> {
  captureEventSeq += 1;
  const seq = captureEventSeq;
  if (captured) {
    return queueCaptureWrite(async () => {
      await ensureSettingsSyncLoaded();
      const phoneId = await getSettingsSyncPhoneId();
      const values = useSyncedEntriesStore.getState().values;
      if (values[SCREENSHOT_MODE_SYNC_KEY] !== true && values[BROADCAST_AUTO_ON_SYNC_KEY] !== false) {
        await editSyncedEntries([
          [SCREENSHOT_MODE_SYNC_KEY, true],
          [SCREENSHOT_MODE_AUTO_SYNC_KEY, `${PHONE_CAPTURE_PREFIX}${phoneId}`],
        ]);
      }
    });
  }
  return stopAfterSync(seq);
}

/** How long a stop waits before it asks the computers again when one that syncs could not be reached. */
const STOP_RETRY_MS = 15_000;

/**
 * The stop side of `handlePhoneScreenCaptureChange`. CDXC:ScreenshotMode 2026-12-19 WHY: the auto-off write waited for
 * an exchange with the computers, but an exchange that skipped a reconnecting computer (or failed) counted as done, so
 * the phone's off overwrote Broadcast mode a computer had turned on by hand meanwhile, and turned it off there once it
 * reconnected (CodeRabbit review). Until every computer that syncs with this phone has been reached, Broadcast mode
 * stays on and the stop asks again; a phone with no such computer turns it off at once.
 */
async function stopAfterSync(seq: number): Promise<void> {
  await ensureSettingsSyncLoaded();
  // Wait for an exchange with connected computers before any auto-off write so a manual
  // takeover on another computer while this phone was backgrounded is never overwritten.
  const reachedAll = await syncNow().catch(() => false);
  if (seq !== captureEventSeq) return;
  if (!reachedAll) {
    setTimeout(() => {
      if (seq === captureEventSeq) void stopAfterSync(seq);
    }, STOP_RETRY_MS);
    return;
  }
  await queueCaptureWrite(async () => {
    if (seq !== captureEventSeq) return;
    const source = `${PHONE_CAPTURE_PREFIX}${await getSettingsSyncPhoneId()}`;
    const values = useSyncedEntriesStore.getState().values;
    const isOn = values[SCREENSHOT_MODE_SYNC_KEY] === true;
    const currentAuto =
      typeof values[SCREENSHOT_MODE_AUTO_SYNC_KEY] === 'string' ? values[SCREENSHOT_MODE_AUTO_SYNC_KEY] : '';
    if (isOn && currentAuto === source && seq === captureEventSeq) {
      await editSyncedEntries([
        [SCREENSHOT_MODE_SYNC_KEY, false],
        [SCREENSHOT_MODE_AUTO_SYNC_KEY, ''],
      ]);
      showToast('Broadcast mode is off: screen recording stopped');
    }
  });
}

/**
 * Asks native whether the screen is captured now and applies the answer, unless a capture event arrived while it was
 * asked: on iOS the answer and the event come by different paths, so a stale "not captured" could land after a
 * "captured" event and turn masking off while recording.
 */
function pollNativeScreenCapture(): Promise<void> {
  if (typeof GhostexNative.isScreenCaptured !== 'function') return Promise.resolve();
  const askedAt = captureEventSeq;
  return GhostexNative.isScreenCaptured()
    .then((captured) => (askedAt === captureEventSeq ? handlePhoneScreenCaptureChange(Boolean(captured)) : undefined))
    .catch(() => undefined);
}

/**
 * Starts native screen-recording and screen-mirroring detection once at app boot.
 * Safe on older native builds (OTA updates): native methods are feature-checked before calling.
 */
export function initBroadcastScreenCapture(): void {
  if (captureInitDone) return;
  captureInitDone = true;

  const hasObserver =
    typeof GhostexNative.emitsScreenCapture === 'function' && GhostexNative.emitsScreenCapture();
  if (hasObserver) {
    GhostexNative.addListener('onScreenCaptureChange', ({ captured }) => {
      void handlePhoneScreenCaptureChange(Boolean(captured));
    });
  }

  /*
   * CDXC:ScreenshotMode 2026-12-19 WHY: the screens drew as soon as the settings had loaded, before a recording already
   * under way had turned Broadcast mode on, so they could show unmasked text for a moment (CodeRabbit review). They
   * wait for this first check; a native call that never answers lets them draw after 3 seconds.
   */
  const checked = () => useCaptureChecked.setState({ checked: true });
  const firstCheck = setTimeout(checked, 3_000);
  void pollNativeScreenCapture().finally(() => {
    clearTimeout(firstCheck);
    checked();
  });

  AppState.addEventListener('change', (next) => {
    if (next === 'active') {
      void pollNativeScreenCapture();
    }
  });

  /*
   * CDXC:ScreenshotMode 2026-12-23 WHY: stopping a recording from Android's notification shade kept Broadcast mode on.
   * The stop arrives while the shade has the focus, so native cannot tell it from Ghostex leaving the screen, and the
   * app never left `active`. Asked again when the focus comes back (Android only event), and only while this capture
   * turned it on, so opening the shade never turns on again what the user turned off by hand.
   */
  if (Platform.OS === 'android') {
    AppState.addEventListener('focus', () => {
      if (broadcastModeAutoSource().startsWith(PHONE_CAPTURE_PREFIX)) void pollNativeScreenCapture();
    });
  }
}
