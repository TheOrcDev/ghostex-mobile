/**
 * Opaque privacy cover rendered over non-local Web Previews (until explicitly allowed for the
 * current Broadcast session) and over native terminals on platforms without in-place cell masking
 * (iOS prebuilt GhosttyKit, or older Android builds).
 *
 * CDXC:ScreenshotMode 2026-12-16 DECISION:
 * User (Q29, Q30): Web views are covered until you allow that tab (localhost shown); seeing a
 * hidden value elsewhere means turning Broadcast mode off.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { setBroadcastModeByHand } from '../../settingsSync/broadcastMode';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

export type BroadcastCoverProps =
  | {
      kind: 'web';
      /** Site hostname shown on the cover (no path or secret query params). */
      siteLabel?: string | null;
      onAllow: () => void;
    }
  | {
      kind: 'terminal';
      /** Optional callback to switch this session into masked Chat view. */
      onSwitchToChat?: () => void;
    };

export default function BroadcastCover(props: BroadcastCoverProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const title = props.kind === 'web' ? 'Web preview hidden in Broadcast mode' : 'Terminal hidden in Broadcast mode';
  const detail =
    props.kind === 'web'
      ? props.siteLabel
        ? `${props.siteLabel} is covered while broadcasting. Localhost dev servers stay visible.`
        : 'Non-local web pages are covered while broadcasting. Localhost dev servers stay visible.'
      : props.onSwitchToChat !== undefined
        ? 'Switch to Chat view for masked transcripts, or turn Broadcast mode off to view this terminal.'
        : 'Turn Broadcast mode off to view this terminal.';

  return (
    <View style={styles.cover} pointerEvents="auto" accessibilityViewIsModal testID={`broadcast-cover-${props.kind}`}>
      <View style={styles.card}>
        <View style={styles.pill}>
          <View style={styles.dot} />
          <Text style={styles.pillText}>Broadcasting</Text>
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
        <View style={styles.actions}>
          {props.kind === 'web' ? (
            <Pressable
              accessibilityRole="button"
              onPress={props.onAllow}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryLabel}>Allow this tab</Text>
            </Pressable>
          ) : props.onSwitchToChat !== undefined ? (
            <Pressable
              accessibilityRole="button"
              onPress={props.onSwitchToChat}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryLabel}>Switch to Chat</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => void setBroadcastModeByHand(false)}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryLabel}>Turn off Broadcast mode</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function createStyles(appearance: Appearance) {
  return StyleSheet.create({
    cover: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: appearance.background,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      zIndex: 40,
    },
    card: {
      width: '100%',
      maxWidth: 360,
      borderRadius: GhostexRadii.section,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      backgroundColor: appearance.card,
      padding: 20,
      gap: 10,
      alignItems: 'center',
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: GhostexRadii.pill,
      backgroundColor: appearance.light ? 'rgba(180, 83, 9, 0.14)' : 'rgba(251, 191, 36, 0.14)',
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: appearance.light ? '#b45309' : '#fbbf24',
    },
    pillText: {
      fontSize: 12,
      fontWeight: '600',
      color: appearance.light ? '#92400e' : '#fcd34d',
    },
    title: {
      fontSize: 16,
      fontWeight: '600',
      color: appearance.foreground,
      textAlign: 'center',
    },
    detail: {
      fontSize: 13.5,
      lineHeight: 19,
      color: appearance.muted,
      textAlign: 'center',
    },
    actions: {
      marginTop: 6,
      width: '100%',
      gap: 8,
    },
    primaryButton: {
      minHeight: 40,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.primaryFill,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    primaryLabel: {
      fontSize: 14,
      fontWeight: '600',
      color: appearance.foreground,
    },
    secondaryButton: {
      minHeight: 40,
      borderRadius: GhostexRadii.control,
      backgroundColor: appearance.neutralFill,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    secondaryLabel: {
      fontSize: 14,
      fontWeight: '500',
      color: appearance.foreground,
    },
    pressed: {
      opacity: 0.76,
    },
  });
}
