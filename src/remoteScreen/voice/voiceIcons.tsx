/**
 * Brand app icons used in the Remote screen voice drawer (`VoiceAgentDock.tsx` and `FreefallOverlay.tsx`).
 */

import { Image, StyleSheet } from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const FREEFALL_ICON_SOURCE = require('./freefall-icon.png');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const GHOSTEX_ICON_SOURCE = require('../../../assets/icon.png');

/** Freefall app icon (`16 pt` in tabs, `20 pt` in trackpad strip, `56 pt` in off state). */
export function FreefallAppIcon({ size = 18 }: { size?: number }) {
  const radius = Math.round(size * 0.24);
  return (
    <Image
      source={FREEFALL_ICON_SOURCE}
      style={[styles.brandImage, { width: size, height: size, borderRadius: radius }]}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  );
}

/** Ghostex app icon (`18 pt` in Agents caption rows, `52 pt` in idle Agents tab). */
export function GhostexAppIcon({ size = 18 }: { size?: number }) {
  const radius = Math.round(size * 0.24);
  return (
    <Image
      source={GHOSTEX_ICON_SOURCE}
      style={[styles.brandImage, { width: size, height: size, borderRadius: radius }]}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  );
}

const styles = StyleSheet.create({
  brandImage: {
    flexShrink: 0,
  },
});
