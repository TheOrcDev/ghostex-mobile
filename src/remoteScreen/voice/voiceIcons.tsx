/**
 * Icons of Freefall and Ghostex used in the Remote screen voice drawer (`VoiceAgentDock.tsx` and `FreefallOverlay.tsx`).
 */

import { Image, StyleSheet } from 'react-native';

import { RemoteScreenIcon } from '../ui';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const GHOSTEX_ICON_SOURCE = require('../../../assets/icon.png');

/**
 * CDXC:Freefall 2026-12-24 DECISION: Freefall's icon on the phone is the parachute the desktop app shows
 * (`titlebar/parachute.svg`), not the Freefall project's own app icon: "The icon we agreed on is like a parachute.
 * It's already in the app." It takes the colour of the text beside it.
 */
export function FreefallIcon({ size = 16, color }: { size?: number; color: string }) {
  return <RemoteScreenIcon name="parachute" size={size} color={color} strokeWidth={size > 24 ? 1.6 : 1.9} />;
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
