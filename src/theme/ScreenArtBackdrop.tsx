/**
 * Still artwork backdrop rendered behind the phone's main screens (Sessions list, Chat, and the
 * Settings > Themes live preview).
 *
 * Paints the active appearance's still artwork (`windowArt` in dark mode, `windowArtLight` in light mode),
 * downloaded on demand from `ghostex-components` and cached locally, fading in smoothly once ready.
 * Over the image sits a dimming wash (the setup's `windowArtDim` or `windowArtDimLight`, ./setups.ts) plus a surface
 * tint veil in `baseColor` so text, badges and rows stay crisp and readable in both dark and light modes. Offline or
 * while downloading, renders nothing so the screen stays solid in the theme's colour.
 */

import { createContext, useContext, useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { useSettingsStore } from '../settings/store';
import { isKnownArtworkId, useArtworkSource } from './artworks';
import { screenArtShown, useAppearanceIsLight } from './useAppearance';

export type ScreenArtArea = 'sidebar' | 'chat' | 'preview';

export type ScreenArtBackdropProps = {
  /** Solid background colour of the screen or area behind the content. */
  baseColor: string;
  /** Which area is being painted, to choose the right tint veil for readability. */
  area: ScreenArtArea;
  /** Override whether the screen is in light mode (e.g. Chat's own `theme.light`). */
  lightOverride?: boolean;
  /** Override artwork id (for previews). */
  artIdOverride?: string;
  /** Override dimming percent (for previews). */
  dimPercentOverride?: number;
  /** Override whether artwork backdrops are shown (for previews). */
  enabledOverride?: boolean;
};

/** How strongly the theme's own colour veils the dimmed artwork so text stays effortless to read. */
const SURFACE_TINT_ALPHA: Readonly<Record<ScreenArtArea, { dark: number; light: number }>> = {
  sidebar: { dark: 0.6, light: 0.68 },
  chat: { dark: 0.54, light: 0.64 },
  preview: { dark: 0.46, light: 0.56 },
};

const FADE_IN_MS = 320;

/**
 * How far the chat's artwork reaches up past the chat, behind the clock and the tabs over it: `TerminalScreen.tsx` draws
 * that part, and every piece of the chat that paints the artwork again (`DockStick.tsx`) lines up with it through this.
 */
export const ChatArtTopContext = createContext(0);

function parseColorRgb(color: string): readonly [number, number, number] | null {
  const trimmed = color.trim();
  const hex6 = /^#([0-9a-f]{6})$/iu.exec(trimmed);
  if (hex6 !== null) {
    const value = Number.parseInt(hex6[1], 16);
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
  }
  const hex3 = /^#([0-9a-f]{3})$/iu.exec(trimmed);
  if (hex3 !== null) {
    const [r, g, b] = hex3[1].split('').map((ch) => Number.parseInt(ch + ch, 16));
    return [r, g, b];
  }
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/iu.exec(trimmed);
  if (rgb !== null) {
    return [
      Math.max(0, Math.min(255, Math.round(Number(rgb[1])))),
      Math.max(0, Math.min(255, Math.round(Number(rgb[2])))),
      Math.max(0, Math.min(255, Math.round(Number(rgb[3])))),
    ];
  }
  return null;
}

/**
 * Combines the artwork dimming wash (`dimPercent` of black in dark mode, white in light mode) with
 * the screen's surface tint veil (`baseColor` at `SURFACE_TINT_ALPHA[area]`) into one equivalent
 * Source-Over `rgba(r,g,b,a)` tint layer. Matches desktop's `art_tint`
 * (`apps/desktop/src/app/window/visual_page_modal/glass.rs`), keeping the dimming in the tint layer
 * so flipping a Live page's Dark / Light switch works cleanly.
 */
export function combineArtTint(
  baseColor: string,
  dimPercent: number,
  light: boolean,
  area: ScreenArtArea = 'chat',
): string {
  const workAlpha = light ? SURFACE_TINT_ALPHA[area].light : SURFACE_TINT_ALPHA[area].dark;
  const dim = Math.max(0, Math.min(90, dimPercent)) / 100;
  const alpha = 1 - (1 - workAlpha) * (1 - dim);
  if (alpha <= 1e-6) return 'rgba(0,0,0,0)';
  const parsed = parseColorRgb(baseColor) ?? (light ? [240, 240, 240] : [19, 19, 19]);
  const wash = light ? 255 : 0;
  const dimWeight = (1 - workAlpha) * dim;
  const r = Math.round((parsed[0] * workAlpha + wash * dimWeight) / alpha);
  const g = Math.round((parsed[1] * workAlpha + wash * dimWeight) / alpha);
  const b = Math.round((parsed[2] * workAlpha + wash * dimWeight) / alpha);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

/** An opaque colour of any spelling as `rgba(…)`. */
export function colorTint(color: string): string {
  const [r = 0, g = 0, b = 0] = parseColorRgb(color) ?? [];
  return `rgba(${r},${g},${b},1)`;
}

/** One `rgba(…)` that looks like the see-through `top` painted over `bottom`. */
export function layerOverTint(top: string, bottom: string): string {
  const parts = (color: string) => (color.match(/[\d.]+/gu) ?? []).map(Number);
  const [tr = 0, tg = 0, tb = 0, ta = 1] = parts(top);
  const [br = 0, bg = 0, bb = 0, ba = 1] = parts(bottom);
  const alpha = ta + ba * (1 - ta);
  if (alpha <= 1e-6) return 'rgba(0,0,0,0)';
  const mix = (over: number, under: number) => Math.round((over * ta + under * ba * (1 - ta)) / alpha);
  return `rgba(${mix(tr, br)},${mix(tg, bg)},${mix(tb, bb)},${alpha.toFixed(3)})`;
}

/** Whether a still artwork backdrop is active for the given appearance (`lightOverride` defaults to app appearance). */
export function useHasScreenArtBackdrop(lightOverride?: boolean): boolean {
  const appLight = useAppearanceIsLight();
  const light = lightOverride ?? appLight;
  return useSettingsStore((state) => screenArtShown(state.settings, light));
}

export function ScreenArtBackdrop({
  baseColor,
  area,
  lightOverride,
  artIdOverride,
  dimPercentOverride,
  enabledOverride,
}: ScreenArtBackdropProps) {
  const appLight = useAppearanceIsLight();
  const light = lightOverride ?? appLight;
  const stored = useSettingsStore(
    useShallow(({ settings }) => ({
      enabled: settings.showHeaderArtworkBackdrop,
      artId: light ? settings.windowArtLight : settings.windowArt,
      dim: light ? settings.windowArtDimLight : settings.windowArtDim,
    })),
  );

  const chatTop = useContext(ChatArtTopContext);
  const enabled = enabledOverride ?? stored.enabled;
  const artId = artIdOverride ?? stored.artId;
  const activeArtId = enabled && isKnownArtworkId(artId) ? artId : null;
  const source = useArtworkSource(activeArtId);

  const opacity = useRef(new Animated.Value(source !== null ? 1 : 0)).current;
  const lastShownKey = useRef<string | null>(null);

  useEffect(() => {
    if (activeArtId === null || source === null) {
      lastShownKey.current = null;
      opacity.setValue(0);
      return;
    }
    const key = `${activeArtId}:${light ? 'light' : 'dark'}`;
    if (lastShownKey.current === key) {
      opacity.setValue(1);
      return;
    }
    lastShownKey.current = key;
    opacity.setValue(0);
    const anim = Animated.timing(opacity, {
      toValue: 1,
      duration: FADE_IN_MS,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [activeArtId, source, light, opacity]);

  if (activeArtId === null || source === null) return null;

  const dim = Math.max(0, Math.min(90, dimPercentOverride ?? stored.dim));
  const dimAlpha = dim / 100;
  const tintAlpha = light ? SURFACE_TINT_ALPHA[area].light : SURFACE_TINT_ALPHA[area].dark;

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, area === 'chat' ? { top: -chatTop } : null, { opacity }]}>
      <Image source={source} resizeMode="cover" style={StyleSheet.absoluteFill} />
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: light ? '#ffffff' : '#000000',
            opacity: dimAlpha,
          },
        ]}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: baseColor,
            opacity: tintAlpha,
          },
        ]}
      />
    </Animated.View>
  );
}
