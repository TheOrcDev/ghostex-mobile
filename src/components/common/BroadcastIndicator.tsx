/**
 * Always-visible "Broadcasting" pill shown at the app root while Broadcast mode is active.
 * Never masked itself; tapping confirms before turning Broadcast mode off so a stray header tap
 * while streaming cannot accidentally expose hidden values.
 *
 * CDXC:ScreenshotMode SEE-ALSO: src/settingsSync/broadcastMode.ts, src/broadcast/mask.ts.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { showAlert } from './dialog/alert';
import {
  setBroadcastModeByHand,
  useBroadcastMode,
  useBroadcastModeAuto,
} from '../../settingsSync/broadcastMode';
import { GhostexRadii } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

export default function BroadcastIndicator() {
  const active = useBroadcastMode();
  const autoSource = useBroadcastModeAuto();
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
          text: 'Turn off',
          style: 'destructive',
          onPress: () => {
            void setBroadcastModeByHand(false);
          },
        },
      ],
    );
  };

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: Math.max(insets.top + 4, 10) }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Broadcasting"
        accessibilityHint={autoHint}
        onPress={confirmTurnOff}
        style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
        testID="broadcast-indicator-pill"
      >
        <View style={styles.dot} />
        <Text style={styles.label}>Broadcasting</Text>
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
