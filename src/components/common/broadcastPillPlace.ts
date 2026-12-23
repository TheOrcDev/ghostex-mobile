/**
 * Where the "Broadcasting" pill (`BroadcastIndicator.tsx`) stands. Its usual place is the top centre of every screen. A
 * screen with something of its own up there says where the pill goes instead, for as long as it is in front.
 *
 * CDXC:ScreenshotMode 2026-12-23 WHY: Broadcast mode turns on by itself while a computer shares its screen, and the
 * Remote screen has that computer's name at the top centre. The pill hid the name and took its taps: a tap for Displays
 * and windows asked to turn Broadcast mode off.
 */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

export type BroadcastPillPlace = {
  /** From the top of the window to the pill. */
  top: number;
  /** The pill stands in the middle between these two insets of the window (0 when left out), or ends at `right`. */
  left?: number;
  right?: number;
  align?: 'center' | 'right';
};

const usePlace = create<{ place: BroadcastPillPlace | null }>(() => ({ place: null }));

/** The place the screen in front asks for; null is the usual one. */
export function useBroadcastPillPlace(): BroadcastPillPlace | null {
  return usePlace((state) => state.place);
}

/**
 * Puts the pill at `place` while this screen is in front and the app is active. When the screen goes, the app leaves
 * the front, or `place` is null, the pill is back in its usual place.
 */
export function usePlaceBroadcastPill(place: BroadcastPillPlace | null): void {
  const asked = place !== null;
  const { top = 0, left, right, align } = place ?? {};
  useFocusEffect(
    useCallback(() => {
      if (!asked) return undefined;
      const mine: BroadcastPillPlace = { top, left, right, align };
      // Only its own place: the screen that replaces this one may have asked already.
      const takeBack = () => usePlace.setState((state) => (state.place === mine ? { place: null } : state));
      const follow = (state: string | null | undefined) => {
        if (state === 'inactive' || state === 'background') takeBack();
        else usePlace.setState({ place: mine });
      };
      follow(AppState.currentState);
      const subscription = AppState.addEventListener('change', follow);
      return () => {
        subscription.remove();
        takeBack();
      };
    }, [asked, top, left, right, align]),
  );
}
