/**
 * Turns the stack's swipe back off while a finger holds something on the page that follows it sideways, such as a
 * slider: on iOS 26 and later the swipe begins anywhere on the page and would take that finger over. The native stack
 * reads its two options at different times: `gestureEnabled` as a finger comes down, so it only stops fingers that come
 * down meanwhile, and `gestureResponseDistance` as the full-width swipe is about to begin, so an empty band also stops
 * the finger that is already down. The swipe from the screen's very left edge reads neither once the finger is down.
 */

import { NavigationContext } from '@react-navigation/native';
import { useContext, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * Where the stack's full-width swipe back may begin: from `start` to `end` points across the screen. A start past the
 * end leaves no point, so the swipe does not begin anywhere (used while the swipe is off).
 */
const NO_SWIPE_BACK_START = { start: 1, end: 0 } as const;

/** These two also serve the terminal screen, which counts who holds its swipe off (`useTerminalPanes`). */
export const SWIPE_OFF = { gestureEnabled: false, gestureResponseDistance: NO_SWIPE_BACK_START };
/** The stack's own swipe: a page that sets one of the two options itself would lose its setting to this. */
export const STACK_SWIPE = { gestureEnabled: undefined, gestureResponseDistance: undefined };

/**
 * Answers what to call with whether a finger holds the caller, from its touch handlers: the options then reach the
 * stack without another draw of the caller in between. A caller that goes away while held gives the swipe back. Does
 * nothing outside a stack, and on Android, where the stack's screens read neither option.
 */
export function useSwipeBackLock(): (held: boolean) => void {
  const navigation = useContext(NavigationContext);
  const locked = useRef(false);

  useLayoutEffect(
    () => () => {
      if (!locked.current) return;
      locked.current = false;
      navigation?.setOptions(STACK_SWIPE);
    },
    [navigation],
  );

  return (held) => {
    if (Platform.OS !== 'ios' || held === locked.current) return;
    locked.current = held;
    navigation?.setOptions(held ? SWIPE_OFF : STACK_SWIPE);
  };
}
