/**
 * Android hardware/gesture Back handling for the remote screen viewer.
 *
 * Pressing Back on Android walks down open viewer layers one step at a time via a single ordered
 * `dismissTopLayer` callback instead of leaving the screen and cutting the stream. When no layer
 * is open on a live stream, Back asks for a second Back press within a short window so accidental
 * edge-swipe Back gestures never terminate a live session.
 */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, Keyboard, Platform } from 'react-native';

/** Window in which a second Back press exits when no End Session confirmation sheet is wired. */
export const DOUBLE_BACK_EXIT_WINDOW_MS = 2_000;

export type UseRemoteScreenAndroidBackOptions = {
  live: boolean;
  /**
   * Dismisses the topmost open overlay (confirm dialog -> picker -> sheet -> drawer -> keyboard)
   * and returns `true` when something was dismissed. Receives `nativeKeyboardVisible` so a visible
   * Android IME is dismissed before falling through to exit.
   */
  dismissTopLayer: (nativeKeyboardVisible: boolean) => boolean;
  /** Called on the first bare Back press on a live stream. */
  onBackAgainHint?: () => void;
  /** Leaves the remote screen. When omitted, React Navigation pops the route. */
  onClose?: () => void;
  /** Optional override for the double-back exit window (defaults to `DOUBLE_BACK_EXIT_WINDOW_MS`). */
  doubleBackWindowMs?: number;
};

/**
 * Attaches Android's hardware/gesture `BackHandler` while `RemoteScreenScreen` is focused.
 * No-op on iOS and other platforms.
 */
export function useRemoteScreenAndroidBack(options: UseRemoteScreenAndroidBackOptions): void {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const nativeKeyboardVisibleRef = useRef(false);
  const lastBackAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      nativeKeyboardVisibleRef.current = true;
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      nativeKeyboardVisibleRef.current = false;
    });
    return () => {
      shown.remove();
      hidden.remove();
      nativeKeyboardVisibleRef.current = false;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      lastBackAtRef.current = null;

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        const current = optionsRef.current;
        if (current.dismissTopLayer(nativeKeyboardVisibleRef.current)) {
          lastBackAtRef.current = null;
          return true;
        }
        const now = Date.now();
        const windowMs = current.doubleBackWindowMs ?? DOUBLE_BACK_EXIT_WINDOW_MS;
        if (current.live && (lastBackAtRef.current === null || now - lastBackAtRef.current > windowMs)) {
          lastBackAtRef.current = now;
          current.onBackAgainHint?.();
          return true;
        }
        lastBackAtRef.current = null;
        if (current.onClose !== undefined) {
          current.onClose();
          return true;
        }
        return false;
      });

      return () => {
        subscription.remove();
        lastBackAtRef.current = null;
      };
    }, []),
  );
}
