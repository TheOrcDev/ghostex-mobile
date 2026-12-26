/**
 * A view that fades in once as it mounts, and always ends fully drawn.
 *
 * CDXC:SessionChat 2026-12-26 WHY:
 * Not Reanimated's `entering={FadeIn}`: on Android it mounts the view at opacity 0 and sends the fade's frames past the
 * mount queue, dropping every frame that comes before the view is mounted (`addOngoingAnimations`, Reanimated 4.7.1).
 * With the phone's animations off the whole fade is one frame. When that one was dropped, nothing set the opacity
 * again, and the line stayed blank until the chat was opened anew. With animations on, more frames follow and no blank
 * line was seen. Here there is no fade at all with animations off, and with them on React Native's own `Animated`
 * queues a frame for a view that is not mounted yet behind its mount, so the last one always lands.
 */

import { useEffect, useState, type Ref } from 'react';
import { Animated, Easing, View, type ViewInstance, type ViewProps } from 'react-native';

import { useReduceMotion } from './reduceMotion';

/** Reanimated's `withTiming` curve, which these fades had before. */
const CURVE = Easing.inOut(Easing.quad);
/** How far above its place a dropping view starts (Reanimated's `FadeInUp`). */
const DROP = 25;

export function FadeInView({
  fade = true,
  duration,
  drop = false,
  style,
  ...rest
}: ViewProps & {
  ref?: Ref<ViewInstance>;
  /** Read as the view mounts; a later change neither starts nor stops a fade. */
  fade?: boolean;
  duration: number;
  /** Also drops into its place from a little above. */
  drop?: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const [progress] = useState(() => (fade && !reduceMotion ? new Animated.Value(0) : null));
  useEffect(() => {
    // Never stopped: a fade cut short would leave the view half drawn.
    if (progress !== null) {
      Animated.timing(progress, { toValue: 1, duration, easing: CURVE, useNativeDriver: true }).start();
    }
  }, [progress]); // eslint-disable-line react-hooks/exhaustive-deps
  if (progress === null) return <View style={style} {...rest} />;
  const motion = drop
    ? {
        opacity: progress,
        transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-DROP, 0] }) }],
      }
    : { opacity: progress };
  return <Animated.View style={[style, motion]} {...rest} />;
}
