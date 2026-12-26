/**
 * The app's short notices: `showToast("No microphone permission.")` (`toastStore.ts`) brings the one shared toast in and it
 * leaves by itself. `ToastHost` draws them at the app's root, and `ToastStack` in a sheet or Live page that covers the root
 * (`AlertOutlet`). They stand on the screen's `ToastPlace`, right above its Inbox card, bar or chat box, or just above the
 * keyboard; without one, clear of the bottom bars and the home indicator.
 *
 * CDXC:PhoneDialogs 2026-11-28 DECISION:
 * User, picking from the dialogs page: short notices use the app's own toast on both phones, in place of Android's
 * system toast and the title-only system alert iOS showed for the same message.
 */

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, StyleSheet, View, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SIDE_GAP } from '../../screens/sessions-screen/BottomBar';
import { ROOT, useOutletTarget, WAIT } from './dialog/outlets';
import { useKeyboardTop } from './keyboard/keyboardFrame';
import { isReduceMotionOn } from './reduceMotion';
import SwitchRequestToast from './SwitchRequestToast';
import { ToastCard } from './ToastCard';
import { ToastColumnContext } from './ToastSurface';
import { setToastStrip, subscribeToasts, toastStack, toastStrip } from './toastStore';

export { clearToast, replaceToastMessage, showToast } from './toastStore';

/** The gap under the notices and between them, the same as under the Inbox card. */
const GAP = 8;
/** Clear of a screen's bottom bar where no `ToastPlace` says how high that is. */
const OVER_BARS = 96;
/** As wide as the Inbox card gets on a wide screen (`TRIAGE_CARD_MAX_WIDTH`). */
const MAX_WIDTH = 520;
const FOLLOW_MS = 180;
const NONE: ReturnType<typeof toastStack> = [];

/**
 * Notices stand on this while `active`: `bottom` above the lower edge of the view it is in, and between that view's sides.
 */
export function ToastPlace({ active, bottom = 0 }: { active: boolean; bottom?: number }) {
  const key = useId();
  const line = useRef<ViewInstance>(null);
  const isActive = useRef(active);
  isActive.current = active;
  const measure = useCallback(() => {
    line.current?.measureInWindow((left, foot, width) => {
      if (isActive.current && width > 0) setToastStrip(key, { left, width, foot });
    });
  }, [key]);
  useEffect(() => {
    if (!active) return undefined;
    measure();
    return () => setToastStrip(key, null);
  }, [active, key, measure]);
  return (
    <View ref={line} collapsable={false} pointerEvents="none" onLayout={measure} style={[styles.line, { bottom }]} />
  );
}

/**
 * Draws the notices over the view it is in; `inSheet` over a Modal, whose own foot is not the screen's behind it. The
 * root's stays while a sheet draws them (`elsewhere`), for the switch request, which only it shows.
 */
export function ToastStack({ inSheet = false, elsewhere = false }: { inSheet?: boolean; elsewhere?: boolean }) {
  const stack = useSyncExternalStore(subscribeToasts, toastStack);
  const shown = elsewhere ? NONE : stack;
  const strip = useSyncExternalStore(subscribeToasts, toastStrip);
  const insets = useSafeAreaInsets();
  const keyboardTop = useKeyboardTop();
  const area = useRef<ViewInstance>(null);
  const [screen, setScreen] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [column, setColumn] = useState<{ x: number; y: number } | null>(null);
  const place = inSheet ? null : strip;

  let bottom = 0;
  let left = 0;
  let width = 0;
  if (screen !== null) {
    const end = screen.y + screen.height;
    const asked = shown.at(-1)?.notice.bottom;
    bottom = Math.max(
      place !== null ? end - place.foot : (asked ?? insets.bottom + OVER_BARS),
      keyboardTop !== null ? end - keyboardTop + GAP : 0,
    );
    const from = place !== null ? place.left - screen.x : insets.left;
    const room = (place !== null ? place.width : screen.width - insets.left - insets.right) - 2 * SIDE_GAP;
    width = Math.min(room, MAX_WIDTH);
    left = from + SIDE_GAP + (room - width) / 2;
  }

  // The place changed under them (the Inbox card grew or left): they glide there. The keyboard has its own motion.
  const glide = useRef(new Animated.Value(0)).current;
  const stood = useRef({ bottom, keyboardTop });
  useEffect(() => {
    const was = stood.current;
    stood.current = { bottom, keyboardTop };
    if (was.bottom === 0 || was.bottom === bottom || was.keyboardTop !== keyboardTop || isReduceMotionOn()) return;
    glide.setValue(bottom - was.bottom);
    Animated.timing(glide, { toValue: 0, duration: FOLLOW_MS, useNativeDriver: true }).start();
  }, [bottom, keyboardTop, glide]);

  return (
    <View
      ref={area}
      collapsable={false}
      pointerEvents="box-none"
      // In a sheet it stays under a question asked there (`AlertOutlet`), which comes after it.
      style={[StyleSheet.absoluteFill, inSheet ? null : styles.area]}
      onLayout={() =>
        area.current?.measureInWindow((x, y, w, h) =>
          setScreen((was) =>
            was?.x === x && was.y === y && was.width === w && was.height === h ? was : { x, y, width: w, height: h },
          ),
        )
      }
    >
      {screen === null ? null : (
        // The column moves with the keyboard and each card in it fades: when both were one view, the keyboard's layout
        // animation (keyboardMotion.ts) put the opacity back to 0 as it moved, and the notice stayed invisible.
        <Animated.View
          pointerEvents="box-none"
          style={[styles.column, { left, width, bottom, transform: [{ translateY: glide }] }]}
          onLayout={(event) => {
            const { x, y } = event.nativeEvent.layout;
            setColumn((was) => (was?.x === x && was.y === y ? was : { x, y }));
          }}
        >
          <ToastColumnContext.Provider
            value={column === null ? null : { ...column, screenWidth: screen.width, screenHeight: screen.height }}
          >
            {shown.map((one) => (
              <ToastCard key={one.notice.id} shown={one} width={width} />
            ))}
            {inSheet ? null : <SwitchRequestToast />}
          </ToastColumnContext.Provider>
        </Animated.View>
      )}
    </View>
  );
}

/** The notices over the app's screens. Mount once, at the app's root; an open sheet draws them itself. */
export function ToastHost() {
  const target = useOutletTarget();
  return <ToastStack elsewhere={target !== ROOT && target !== WAIT} />;
}

const styles = StyleSheet.create({
  line: { position: 'absolute', left: 0, right: 0, height: 0 },
  // Above the screens' own floating pieces.
  area: { zIndex: 1001, elevation: 14 },
  // Reversed: the oldest is the lowest, and a new one comes above it.
  column: { position: 'absolute', flexDirection: 'column-reverse', gap: GAP },
});
