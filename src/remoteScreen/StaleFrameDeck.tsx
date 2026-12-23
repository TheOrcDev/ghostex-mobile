/**
 * Stale-frame / weak-link deck surface.
 * Shown below the dimmed picture (`STALE_PICTURE_OPACITY = 0.4`) whenever the stream stops
 * delivering fresh pictures or acknowledgements:
 * - Never floats over the video picture itself,
 * - Reuses the shared `DeckCard`, `DeckButton`, `RemoteScreenIcon`, and always-dark `theme.ts`,
 * - Offers `"Use a smaller picture"` to switch to Cellular 720p (`maxPixels = 921_600`), hidden
 *   automatically when Save data / Cellular 720p is already enabled.
 */
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { RemoteScreenCopy } from '../copy';
import type { Appearance } from '../theme/useAppearance';
import type { RemoteScreenConnectionHealth } from './connectionHealth';
import {
  DeckButton,
  DeckCard,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  viewerFg74,
  viewerSheetSurface,
} from './ui';

/** Opacity applied to the picture surface while stale so the user sees it is frozen. */
export const STALE_PICTURE_OPACITY = 0.4;

export type StaleFrameDeckProps = {
  health: RemoteScreenConnectionHealth;
  /** True when Save data (720p cellular preset) is already active — hides "Use a smaller picture". */
  cellularActive: boolean;
  /** When true, styles the card as a floating landscape side panel (`16i-stale-land`). */
  landscape?: boolean;
  onUseSmallerPicture?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function StaleFrameDeck({
  health,
  cellularActive,
  landscape = false,
  onUseSmallerPicture,
  style,
  testID = 'remote-screen-stale-deck',
}: StaleFrameDeckProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const showSmallerButton = !cellularActive && typeof onUseSmallerPicture === 'function';

  const content = (
    <View
      style={styles.inner}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${RemoteScreenCopy.staleWaitingTitle}. ${RemoteScreenCopy.staleWaitingBody}`}
    >
      <RemoteScreenIcon name="wifi-off" size={36} color={REMOTE_SCREEN_COLORS.slow} strokeWidth={1.6} />
      <Text style={styles.title}>{RemoteScreenCopy.staleWaitingTitle}</Text>
      <Text style={styles.body}>{RemoteScreenCopy.staleWaitingBody}</Text>
      {showSmallerButton ? (
        <DeckButton
          testID="stale-use-smaller-picture"
          label={RemoteScreenCopy.useSmallerPicture}
          onPress={onUseSmallerPicture}
          variant="neutral"
          radius={14}
          style={styles.button}
        />
      ) : null}
    </View>
  );

  if (landscape) {
    return (
      <View testID={testID} style={[styles.landscapePanel, style]}>
        {content}
      </View>
    );
  }

  return (
    <DeckCard testID={testID} style={[styles.deck, style]}>
      {content}
    </DeckCard>
  );
}

/**
 * Compact non-blocking prompt placed in the lower deck once a weak link has simplified the picture,
 * for the rest of that weak spell (`health.suggestCellular`), inviting a one-tap switch to Cellular
 * 720p when not already active. The pill above names the loss while it happens; the row stays once
 * things stop moving, so it can be tapped.
 */
export function WeakLinkSuggestionRow({
  health,
  cellularActive,
  onUseSmallerPicture,
  testID = 'remote-screen-weak-link-row',
}: {
  health: RemoteScreenConnectionHealth;
  cellularActive: boolean;
  onUseSmallerPicture: () => void;
  testID?: string;
}) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  if (health.stale || !health.suggestCellular || cellularActive) return null;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={RemoteScreenCopy.useSmallerPicture}
      onPress={onUseSmallerPicture}
      style={({ pressed }) => [styles.banner, pressed ? styles.bannerPressed : null]}
    >
      <RemoteScreenIcon name="wifi-off" size={16} color={REMOTE_SCREEN_COLORS.slow} strokeWidth={1.9} />
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        style={styles.bannerText}
      >
        {RemoteScreenCopy.useSmallerPicture}
      </Text>
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  return StyleSheet.create({
    deck: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 30,
    },
    landscapePanel: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 28,
      borderRadius: REMOTE_SCREEN_LAYOUT.sheetRadius,
      backgroundColor: viewerSheetSurface(appearance),
      borderWidth: 1,
      borderColor: appearance.border,
      shadowColor: '#000000',
      shadowOpacity: 0.55,
      shadowRadius: 20,
      shadowOffset: { width: 0, height: 10 },
      elevation: 16,
    },
    inner: {
      alignItems: 'center',
      gap: 6,
    },
    title: {
      marginTop: 8,
      color: appearance.foreground,
      fontSize: 17,
      lineHeight: 22,
      fontWeight: '700',
      textAlign: 'center',
    },
    body: {
      color: fg74,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
    },
    button: {
      marginTop: 14,
      paddingHorizontal: 24,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 40,
      maxWidth: '100%',
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: 'rgba(255, 180, 84, 0.14)',
      borderWidth: 1,
      borderColor: 'rgba(255, 180, 84, 0.35)',
    },
    bannerPressed: {
      backgroundColor: 'rgba(255, 180, 84, 0.22)',
    },
    bannerText: {
      flexShrink: 1,
      color: REMOTE_SCREEN_COLORS.slow,
      fontSize: 13,
      lineHeight: 18,
      fontWeight: '600',
    },
  });
};

export default StaleFrameDeck;
