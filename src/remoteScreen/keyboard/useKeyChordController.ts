/**
 * React hook wiring `KeyChordController` to platform haptics, the user's `keyBarHapticsEnabled`
 * setting, and automatic safety releases (rotation, backgrounding, disconnect, display switch,
 * a computer that stops taking input).
 */

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';

import { useSettingsStore } from '../../settings/store';
import type { KeyChordTransport } from './keyBridge';
import {
  KeyChordController,
  type AutoReleaseReason,
  type KeyChordHaptics,
  type KeyChordSnapshot,
} from './KeyChordController';
import type { RemoteHostOs } from './keysyms';

const platformHaptics: KeyChordHaptics = {
  click: () => {
    const tick =
      Platform.OS === 'android'
        ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Keyboard_Tap)
        : Haptics.selectionAsync();
    void tick.catch(() => undefined);
  },
  lock: () => {
    const tick =
      Platform.OS === 'android'
        ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Context_Click)
        : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
    void tick.catch(() => undefined);
  },
};

const readHapticsEnabled = (): boolean => useSettingsStore.getState().settings.keyBarHapticsEnabled;

export type UseKeyChordControllerOptions = {
  transport: KeyChordTransport;
  os: RemoteHostOs;
  fnKeySupported?: boolean;
  connected?: boolean;
  cannotControl?: boolean;
  displayId?: number | null;
  /** Called when an automatic interruption released held keys (show header notice for 2 s). */
  onAutoReleased?: (reason: AutoReleaseReason) => void;
};

export type UseKeyChordControllerResult = {
  controller: KeyChordController;
  snapshot: KeyChordSnapshot;
};

export function useKeyChordController({
  transport,
  os,
  fnKeySupported = true,
  connected = true,
  cannotControl = false,
  displayId = null,
  onAutoReleased,
}: UseKeyChordControllerOptions): UseKeyChordControllerResult {
  const onAutoReleasedRef = useRef(onAutoReleased);
  onAutoReleasedRef.current = onAutoReleased;

  const controller = useMemo(
    () =>
      new KeyChordController({
        transport,
        os,
        fnKeySupported,
        haptics: platformHaptics,
        hapticsEnabled: readHapticsEnabled,
        onAutoReleased: (reason) => onAutoReleasedRef.current?.(reason),
      }),
    [transport],
  );

  useEffect(() => {
    controller.setOs(os);
  }, [controller, os]);

  useEffect(() => {
    controller.setFnKeySupported(fnKeySupported);
  }, [controller, fnKeySupported]);

  useEffect(() => {
    return () => {
      controller.dispose();
    };
  }, [controller]);

  // Release everything when the phone rotates between portrait and landscape.
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const prevLandscapeRef = useRef(isLandscape);
  useEffect(() => {
    if (prevLandscapeRef.current !== isLandscape) {
      prevLandscapeRef.current = isLandscape;
      controller.releaseAll('rotate');
    }
  }, [controller, isLandscape]);

  // Release everything if the connection drops.
  const prevConnectedRef = useRef(connected);
  useEffect(() => {
    if (prevConnectedRef.current && !connected) {
      controller.releaseAll('disconnect');
    }
    prevConnectedRef.current = connected;
  }, [controller, connected]);

  // Release everything when the computer stops taking input.
  const prevCannotControlRef = useRef(cannotControl);
  useEffect(() => {
    if (!prevCannotControlRef.current && cannotControl) {
      controller.releaseAll('cannotControl');
    }
    prevCannotControlRef.current = cannotControl;
  }, [controller, cannotControl]);

  // Release everything when the active display changes.
  const prevDisplayRef = useRef(displayId);
  useEffect(() => {
    if (prevDisplayRef.current !== null && displayId !== null && prevDisplayRef.current !== displayId) {
      controller.releaseAll('displayChange');
    }
    prevDisplayRef.current = displayId;
  }, [controller, displayId]);

  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { controller, snapshot };
}
