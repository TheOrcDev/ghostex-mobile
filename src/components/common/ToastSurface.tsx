/**
 * The card every notice is drawn on, and how it moves: the Inbox card's see-through colour and round corners over the screen's
 * artwork, coming up as it fades in. It follows a finger sideways or down and leaves that way; let go early, it comes back.
 * With Reduce Motion on it comes and goes at once.
 */

import { createContext, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

import { FloatingGlass } from '../../screens/sessions-screen/BottomBar';
import { useAppearance } from '../../theme/useAppearance';
import { useScreenGlassFills } from '../../chat/native/transcript/glassFills';
import { GhostexUiScale } from '../../theme/palette';
import { useReduceMotion } from './reduceMotion';
import { toastShadow } from './toastLook';

/** Where the column of notices lies on the screen, so each card's artwork lines up with the screen's. */
export type ToastColumn = { x: number; y: number; screenWidth: number; screenHeight: number };
export const ToastColumnContext = createContext<ToastColumn | null>(null);

/** How far a finger moves before the card follows it, how far it takes the card away, and the flick (pt per ms) that does. */
const DRAG_SLOP = 10;
const AWAY_DISTANCE = 64;
const DOWN_DISTANCE = 28;
const FLICK = 0.45;
const COMES_MS = 180;
const LEAVES_MS = 160;
/** How far below its place it starts and ends. */
const RISE = 10;

export type ToastSurfaceProps = {
  children: ReactNode;
  /** False for one that already stood elsewhere: it is there at once. */
  comesIn?: boolean;
  /** Turns true when it should go; `onGone` follows. */
  leaving: boolean;
  /** It has faded out or was swiped away. */
  onGone: () => void;
  /** A finger took it, or let it go again without swiping it away: its time stands still between. */
  onHeld?: (held: boolean) => void;
  testID?: string;
};

export function ToastSurface({ children, comesIn = true, leaving, onGone, onHeld, testID }: ToastSurfaceProps) {
  const appearance = useAppearance();
  const solid = useScreenGlassFills(appearance.light).solid.userBubble;
  const reduceMotion = useReduceMotion();
  // Read as it comes or goes, so switching the setting moves nothing.
  const reducesMotion = useEffectEvent(() => reduceMotion);
  const presence = useRef(new Animated.Value(comesIn ? 0 : 1)).current;
  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const swiped = useRef(false);
  const gone = useEffectEvent(onGone);

  useEffect(() => {
    if (leaving && swiped.current) return;
    const toValue = leaving ? 0 : 1;
    if (reducesMotion()) {
      presence.setValue(toValue);
      if (leaving) gone();
      return;
    }
    Animated.timing(presence, { toValue, duration: leaving ? LEAVES_MS : COMES_MS, useNativeDriver: true }).start(
      ({ finished }) => {
        if (finished && leaving) gone();
      },
    );
  }, [leaving, presence]);

  const latest = useRef({ onGone, onHeld });
  latest.current = { onGone, onHeld };
  const drag = useMemo(() => {
    const back = (): void => {
      Animated.parallel([
        Animated.spring(dragX, { toValue: 0, overshootClamping: true, useNativeDriver: true }),
        Animated.spring(dragY, { toValue: 0, overshootClamping: true, useNativeDriver: true }),
      ]).start();
      latest.current.onHeld?.(false);
    };
    return PanResponder.create({
      // Taken from a button in it only once the finger moves.
      onMoveShouldSetPanResponder: (_, { dx, dy }) => !swiped.current && (Math.abs(dx) > DRAG_SLOP || dy > DRAG_SLOP),
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
        !swiped.current && (Math.abs(dx) > DRAG_SLOP || dy > DRAG_SLOP),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current.onHeld?.(true),
      onPanResponderMove: (_, { dx, dy }) => {
        // One way at a time: whichever the finger moved further.
        const sideways = Math.abs(dx) >= dy;
        dragX.setValue(sideways ? dx : 0);
        dragY.setValue(sideways ? 0 : Math.max(0, dy));
      },
      onPanResponderRelease: (_, { dx, dy, vx, vy }) => {
        const sideways = Math.abs(dx) >= dy;
        const away = sideways
          ? Math.abs(dx) > AWAY_DISTANCE || (Math.abs(vx) > FLICK && vx * dx > 0)
          : dy > DOWN_DISTANCE || vy > FLICK;
        if (!away) {
          back();
          return;
        }
        swiped.current = true;
        Animated.parallel([
          Animated.timing(sideways ? dragX : dragY, {
            toValue: sideways ? Math.sign(dx) * (Math.abs(dx) + 220) : dy + 60,
            duration: LEAVES_MS,
            useNativeDriver: true,
          }),
          Animated.timing(presence, { toValue: 0, duration: LEAVES_MS, useNativeDriver: true }),
        ]).start(() => latest.current.onGone());
      },
      onPanResponderTerminate: back,
    }).panHandlers;
  }, [dragX, dragY, presence]);

  const column = useContext(ToastColumnContext);
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null);
  const rise = presence.interpolate({ inputRange: [0, 1], outputRange: [RISE, 0] });
  return (
    <Animated.View
      {...drag}
      testID={testID}
      onLayout={(event) => {
        const { x, y } = event.nativeEvent.layout;
        setPlace((was) => (was?.x === x && was.y === y ? was : { x, y }));
      }}
      style={[
        styles.card,
        toastShadow(appearance.light),
        { backgroundColor: solid },
        { opacity: presence, transform: [{ translateX: dragX }, { translateY: Animated.add(dragY, rise) }] },
      ]}
    >
      <View style={styles.clip}>
        <FloatingGlass
          frame={
            column === null || place === null
              ? null
              : {
                  x: column.x + place.x,
                  y: column.y + place.y,
                  screenWidth: column.screenWidth,
                  screenHeight: column.screenHeight,
                }
          }
        />
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: GhostexUiScale.chat },
  clip: { borderRadius: GhostexUiScale.chat, overflow: 'hidden' },
});
