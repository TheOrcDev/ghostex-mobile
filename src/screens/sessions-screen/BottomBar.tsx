import { useMemo, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { useSettingsStore } from '../../settings/store';
import { isKnownArtworkId, useArtworkSource } from '../../theme/artworks';
import { useScreenGlassFills, type ChatGlassFills } from '../../chat/native/transcript/glassFills';
import { combineArtTint } from '../../theme/ScreenArtBackdrop';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

/** The height of the bar's items (58 pt). */
export const BOTTOM_BAR_ITEMS_HEIGHT = 58;

/**
 * How far a bar label may grow with the phone's text size. Five labels share a 336 pt bar on a 360 pt phone, so the
 * longest ("Devices", about 41 pt at 11 pt) still fits its 67 pt slot with room at 1.4 times; past that a label would
 * touch the bar's edge, as tab bars on both platforms keep their labels near their own size.
 */
export const BOTTOM_BAR_LABEL_MAX_SCALE = 1.4;

/** The bar's gap to the screen's sides. */
export const SIDE_GAP = 12;
export const RADIUS = 22;

/** The bar's distance from the bottom screen edge: just above the gesture handle or home indicator, 12 pt without one. */
function barBottom(inset: number): number {
  return Math.max(inset + 6, SIDE_GAP);
}

/**
 * Where the list above the bar ends, from the bottom screen edge: behind the bar, above its rounded bottom corners, so
 * rows slide behind the bar and never show below it or in its corners beside the gesture handle, while the artwork runs
 * on to the edge.
 */
export function useSessionsListEnd(): number {
  return barBottom(useSafeAreaInsets().bottom) + RADIUS;
}

/** The part of the bar above where the list ends: the room the list's last row and a toast keep free. */
export const BOTTOM_BAR_OVER_LIST = BOTTOM_BAR_ITEMS_HEIGHT - RADIUS;

/**
 * The Sessions screen's bottom bar: a rounded bar floating over the screen, inset from its sides and just above the
 * gesture handle (Android) or home indicator (iPhone), while the screen's artwork runs on around and under it to every
 * edge and the list scrolls behind it.
 *
 * CDXC:Sessions 2026-12-06 DECISION: The user picked option C, "Floating bar", of the phone bottom bar page (Q701),
 * after "It's black when the rest of the screen is not black ... and I don't like how it's showing the theme background
 * below the bar at the bottom". It supersedes the edge-to-edge bar (solid, above Android's bottom inset). Over an
 * artwork the bar paints the screen's own background there again, then the chat box's see-through colour
 * (`FloatingGlass`); without an artwork it is the chat box's solid colour. Never a faint fill the list shows through.
 * With the note "computers is too long ... let's make it shorter so doesn't touch", the Computers button reads
 * "Devices".
 */
export function SessionsBottomBar({ children }: { children: ReactNode }) {
  const appearance = useAppearance();
  const solid = useScreenGlassFills(appearance.light).solid.composerBackground;
  const styles = useMemo(() => createStyles(appearance, solid), [appearance, solid]);
  const bottom = barBottom(useSafeAreaInsets().bottom);
  const { frame, onLayout } = useFloatingFrame(bottom);
  return (
    <View testID="sessions-bottom-bar" style={[styles.bar, { bottom }]} onLayout={onLayout}>
      <View style={styles.clip}>
        <FloatingGlass frame={frame} fill="composerBackground" border={1} />
        {children}
      </View>
    </View>
  );
}

/** Where a floating piece lies in the screen, and the screen's size, so the artwork lines up with the screen's. */
export type FloatingFrame = { x: number; y: number; screenWidth: number; screenHeight: number };

/** The frame of a piece laid out `SIDE_GAP` from the screen's sides and `bottom` above its lower edge, from its own layout. */
export function useFloatingFrame(bottom: number) {
  const [frame, setFrame] = useState<FloatingFrame | null>(null);
  const onLayout = (event: LayoutChangeEvent) => {
    const { x, y, width, height } = event.nativeEvent.layout;
    const next = { x, y, screenWidth: x + width + SIDE_GAP, screenHeight: y + height + bottom };
    setFrame((prev) =>
      prev !== null &&
      prev.x === next.x &&
      prev.y === next.y &&
      prev.screenWidth === next.screenWidth &&
      prev.screenHeight === next.screenHeight
        ? prev
        : next,
    );
  };
  return { frame, onLayout };
}

/**
 * What lies behind a floating piece's content over an artwork: the screen's own background there (its artwork under
 * its tint), then `fill`, the see-through colour of your sent messages (the Inbox) or of the chat box (the
 * bar). So the piece looks as a sent message does in a chat, and the list that runs behind it never shows. Nothing
 * without an artwork. Its parent clips it.
 * `slide` moves the artwork against the piece's own movement, so it stays where the screen's is. `border` is the
 * piece's border, which its clip sits inside; `strength` fades the fill, for a card farther back.
 */
export function FloatingGlass({
  frame,
  slide,
  fill = 'userBubble',
  border = 0,
  strength = 1,
}: {
  frame: FloatingFrame | null;
  slide?: AnimatedStyle<ViewStyle>;
  fill?: keyof ChatGlassFills;
  border?: number;
  strength?: number;
}) {
  const appearance = useAppearance();
  const glass = useBarGlass(appearance);
  const fills = useScreenGlassFills(appearance.light).glass;
  if (glass === null || frame === null) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, slide]}>
        <Image
          source={glass.source}
          resizeMode="cover"
          fadeDuration={0}
          style={{
            position: 'absolute',
            left: -frame.x - border,
            top: -frame.y - border,
            width: frame.screenWidth,
            height: frame.screenHeight,
          }}
        />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: glass.tint }]} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: fills[fill], opacity: strength }]} />
    </View>
  );
}

/** The bottom of a piece that floats right above the bar, from the screen's lower edge. */
export function useAboveBottomBar(): number {
  return barBottom(useSafeAreaInsets().bottom) + BOTTOM_BAR_ITEMS_HEIGHT + 8;
}

/** The screen's artwork and its own tint over it, or `null` without an artwork (the bar is then its solid colour). */
function useBarGlass(appearance: Appearance) {
  const light = appearance.light;
  const art = useSettingsStore(
    useShallow(({ settings }) => ({
      enabled: settings.showHeaderArtworkBackdrop,
      artId: light ? settings.windowArtLight : settings.windowArt,
      dim: light ? settings.windowArtDimLight : settings.windowArtDim,
    })),
  );
  const activeArtId = art.enabled && isKnownArtworkId(art.artId) ? art.artId : null;
  const source = useArtworkSource(activeArtId);
  const tint = useMemo(
    () => combineArtTint(appearance.background, art.dim, light, 'sidebar'),
    [appearance.background, art.dim, light],
  );
  return activeArtId !== null && source !== null ? { source, tint } : null;
}

const createStyles = (appearance: Appearance, solid: string) =>
  StyleSheet.create({
    bar: {
      position: 'absolute',
      left: SIDE_GAP,
      right: SIDE_GAP,
      height: BOTTOM_BAR_ITEMS_HEIGHT,
      borderRadius: RADIUS,
      borderWidth: 1,
      borderColor: appearance.border,
      // Solid under the glass too, so the bar never lets the list show through while the artwork loads.
      backgroundColor: solid,
      shadowColor: '#000000',
      shadowOpacity: appearance.light ? 0.12 : 0.35,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 8,
    },
    clip: {
      flex: 1,
      flexDirection: 'row',
      borderRadius: RADIUS - 1,
      overflow: 'hidden',
    },
  });
