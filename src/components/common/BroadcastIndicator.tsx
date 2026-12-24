/**
 * Always-visible "Broadcasting" pill shown at the app root while Broadcast mode is active.
 * Never masked itself; tapping confirms before turning Broadcast mode off so a stray header tap
 * while streaming cannot accidentally expose hidden values. It stands at the top centre, or where the
 * screen in front puts it (`broadcastPillPlace.ts`).
 *
 * CDXC:ScreenshotMode SEE-ALSO: src/settingsSync/broadcastMode.ts, src/broadcast/mask.ts.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBroadcastPillPlace } from './broadcastPillPlace';
import { showAlert } from './dialog/alert';
import { shownSshPairings, useSshPairings } from '../../machines/sshPairing';
import {
  setBroadcastModeByHand,
  turnOffBroadcastModeAndStopAutomatic,
  useBroadcastAutoOn,
  useBroadcastMode,
  useBroadcastModeAuto,
} from '../../settingsSync/broadcastMode';
import { GhostexRadii } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

export default function BroadcastIndicator() {
  const active = useBroadcastMode();
  const autoSource = useBroadcastModeAuto();
  const autoOn = useBroadcastAutoOn();
  const asked = useBroadcastPillPlace();
  // The pairing card lies over the top of every screen, its Hide button at the right; the usual place is clear of it.
  const pairingCardUp = useSshPairings((state) => shownSshPairings(state).length > 0);
  const place = pairingCardUp ? null : asked;
  const insets = useSafeAreaInsets();
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  if (!active) return null;

  const autoHint =
    autoSource.startsWith('phoneCapture:')
      ? 'Auto-on while recording or mirroring screen. Tap to turn off Broadcast mode.'
      : autoSource.startsWith('remoteScreen:')
        ? 'Auto-on while a computer shares its Remote screen. Tap to turn off Broadcast mode.'
        : 'Tap to turn off Broadcast mode.';

  const confirmTurnOff = () => {
    showAlert(
      'Turn off Broadcast mode?',
      'Hidden account emails, computer hosts, keys, and web previews will be visible on screen again.',
      [
        { text: 'Keep broadcasting', style: 'cancel' },
        {
          text: autoOn ? 'Turn off for now' : 'Turn off',
          style: 'destructive',
          onPress: () => {
            void setBroadcastModeByHand(false);
          },
        },
        // The desktop pill's second menu row (apps/desktop/src/app/titlebar/broadcast_menu.rs).
        ...(autoOn
          ? [
              {
                text: 'Turn off and stop turning on automatically',
                style: 'destructive' as const,
                onPress: () => {
                  void turnOffBroadcastModeAndStopAutomatic();
                },
              },
            ]
          : []),
      ],
    );
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.layer,
        place === null
          ? { top: Math.max(insets.top + 4, 10) }
          : { top: place.top, left: place.left ?? 0, right: place.right ?? 0 },
        place?.align === 'right' && styles.layerRight,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Broadcasting"
        accessibilityHint={autoHint}
        onPress={confirmTurnOff}
        style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
        testID="broadcast-indicator-pill"
      >
        <View style={styles.dot} />
        {/* A screen that says where the pill goes has kept its normal size free there, not that of larger text. */}
        <Text style={styles.label} maxFontSizeMultiplier={place === null ? undefined : 1}>
          Broadcasting
        </Text>
      </Pressable>
    </View>
  );
}

function createStyles(appearance: Appearance) {
  const light = appearance.light;
  return StyleSheet.create({
    layer: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
      zIndex: 1002,
      elevation: 16,
    },
    layerRight: {
      alignItems: 'flex-end',
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 4,
      borderRadius: GhostexRadii.pill,
      backgroundColor: light ? 'rgba(180, 83, 9, 0.94)' : 'rgba(146, 64, 14, 0.94)',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: light ? 'rgba(255, 255, 255, 0.35)' : 'rgba(251, 191, 36, 0.5)',
      shadowColor: '#000',
      shadowOpacity: 0.25,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
    },
    pillPressed: {
      opacity: 0.78,
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: '#fef3c7',
    },
    label: {
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.2,
      color: '#fffbeb',
    },
  });
}
