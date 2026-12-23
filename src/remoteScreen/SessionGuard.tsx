/**
 * App-switcher privacy cover for Remote screen.
 * Mounts an opaque `#000` view over the entire viewer the instant React Native leaves the `active`
 * `AppState` (`inactive` or `background`), so iOS App Switcher and Android Recents never retain a
 * snapshot of the computer's screen. At the same instant `onCover` lets go of held keys and mouse
 * buttons; the session stays connected.
 *
 * CDXC:RemoteScreen 2026-12-23 WHY: iOS reports the same `inactive` for the app switcher as for Control Center,
 * a call banner or a permission question, and takes its app switcher picture right after, so the cover has to show for
 * all of them. The microphone and dictation stop only on `background` (`onBackground`): a glance at Control Center, or
 * the microphone question itself, must not cut the voice.
 */

import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Appearance } from '../theme/useAppearance';
import { RemoteScreenSecurityCopy } from './securityCopy';
import {
  REMOTE_SCREEN_COLORS,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
} from './ui';
import { useRemoteScreenPrivacyGuard } from './useRemoteScreenSession';

export type SessionGuardProps = {
  /** Whether a remote screen session is currently mounted and needs privacy protection. */
  enabled: boolean;
  /** Computer display name shown in the cover hint (`MacBook Pro shows again when you come back.`). */
  computerName: string;
  /** Called immediately when leaving `active` (release held keys and mouse buttons). */
  onCover?: () => void;
  /** Called when the app is really in the background (stop the microphone and dictation). */
  onBackground?: () => void;
  /** Called when returning to `active`. */
  onForeground?: () => void;
  testID?: string;
};

export default function SessionGuard({
  enabled,
  computerName,
  onCover,
  onBackground,
  onForeground,
  testID,
}: SessionGuardProps) {
  const appearance = useRemoteScreenAppearance();
  const layout = useRemoteScreenLayout();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { privacyCovered } = useRemoteScreenPrivacyGuard({
    enabled,
    onCover,
    onBackground,
    onForeground,
  });

  if (!privacyCovered) return null;

  const fg55 = viewerFg55(appearance);

  return (
    <View
      testID={testID ?? 'remote-screen-privacy-cover'}
      style={[
        styles.cover,
        {
          paddingTop: layout.topInset,
          paddingBottom: layout.bottomInset,
          paddingLeft: layout.leftInset + 28,
          paddingRight: layout.rightInset + 28,
        },
      ]}
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLabel={RemoteScreenSecurityCopy.screenHiddenTitle}
    >
      <RemoteScreenIcon name="eye-off" size={34} color={fg55} strokeWidth={1.5} />
      <Text style={styles.title} accessibilityRole="header">
        {RemoteScreenSecurityCopy.screenHiddenTitle}
      </Text>
      <Text style={styles.subtitle}>{RemoteScreenSecurityCopy.screenHiddenBody(computerName)}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    cover: {
      ...StyleSheet.absoluteFill,
      zIndex: 90,
      elevation: 90,
      backgroundColor: REMOTE_SCREEN_COLORS.page,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    title: {
      marginTop: 10,
      fontSize: 16,
      lineHeight: 22,
      fontWeight: '700',
      color: appearance.foreground,
      textAlign: 'center',
    },
    subtitle: {
      fontSize: 13,
      lineHeight: 18,
      color: viewerFg55(appearance),
      textAlign: 'center',
      maxWidth: 280,
    },
  });
