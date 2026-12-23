/**
 * Waiting-for-approval view.
 * Always dark (inside the viewer). Shows:
 * - Close glass circle top-left,
 * - 64x64 circular SVG countdown ring to `expiresAtMs`,
 * - "Waiting for <Computer>" + plain instruction,
 * - A drawn miniature replica of the computer's ask-once prompt carrying this phone's own name
 *   (never a baked image),
 * - Full-width Cancel button at the bottom that cancels the pending approval and closes.
 */
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { RemoteScreenCopy } from '../copy';
import { pairingDeviceName } from '../machines/pairing';
import type { Appearance } from '../theme/useAppearance';
import {
  DeckButton,
  GlassCircleButton,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  viewerFg55,
  viewerFg74,
} from './ui';

const RING_SIZE = 64;
const RING_RADIUS = 27;
const RING_STROKE = 4;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const DEFAULT_APPROVAL_SECS = 60;

export type WaitingApprovalViewProps = {
  computerName: string;
  /** Live seconds remaining until the computer's prompt times out (defaults to 60). */
  remainingSecs: number | null;
  totalSecs?: number;
  /** Optional phone name override (defaults to `pairingDeviceName()`). */
  phoneName?: string;
  onCancel: () => void;
  testID?: string;
};

export function WaitingApprovalView({
  computerName,
  remainingSecs,
  totalSecs = DEFAULT_APPROVAL_SECS,
  phoneName,
  onCancel,
  testID = 'remote-screen-waiting-approval',
}: WaitingApprovalViewProps) {
  const appearance = useRemoteScreenAppearance();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const displaySecs = Math.max(0, Math.min(totalSecs, remainingSecs ?? totalSecs));
  const progress = totalSecs > 0 ? displaySecs / totalSecs : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);
  const deviceLabel = phoneName && phoneName.trim().length > 0 ? phoneName : pairingDeviceName();

  return (
    <View testID={testID} style={styles.page}>
      <View style={[styles.header, { top: insets.top + 3 }]}>
        <GlassCircleButton
          testID="waiting-approval-close"
          accessibilityLabel={RemoteScreenCopy.close}
          onPress={onCancel}
        >
          <RemoteScreenIcon name="x" size={20} color={appearance.foreground} />
        </GlassCircleButton>
      </View>

      <View style={styles.center}>
        <View style={styles.ringWrap} accessibilityLabel={RemoteScreenCopy.waitingSecondsRemaining(displaySecs)}>
          <Svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            style={styles.ringSvg}
          >
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth={RING_STROKE}
            />
            <Circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              stroke={appearance.accent}
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
            />
          </Svg>
          <Text style={styles.ringText}>{displaySecs}</Text>
        </View>

        <Text style={styles.title}>{RemoteScreenCopy.waitingForComputer(computerName)}</Text>
        <Text style={styles.subtitle}>{RemoteScreenCopy.waitingPromptHint(computerName)}</Text>

        {/* Non-interactive miniature replica of the desktop ask-once prompt. */}
        <View style={styles.askCard} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <View style={styles.askHeader}>
            <View style={styles.askIconTile}>
              <RemoteScreenIcon name="shield-lock" size={18} color={appearance.foreground} />
            </View>
            <View style={styles.askHeaderText}>
              <Text style={styles.askTitle} numberOfLines={2}>
                {RemoteScreenCopy.askCardTitle(deviceLabel)}
              </Text>
              <Text style={styles.askSub} numberOfLines={1}>
                {RemoteScreenCopy.askCardSubtitle}
              </Text>
            </View>
          </View>

          <View style={styles.askSeg}>
            <View style={[styles.askSegItem, styles.askSegItemActive]}>
              <Text style={styles.askSegActiveText} numberOfLines={1}>
                {RemoteScreenCopy.askCardViewAndControl}
              </Text>
            </View>
            <View style={styles.askSegItem}>
              <Text style={styles.askSegText} numberOfLines={1}>
                {RemoteScreenCopy.askCardViewOnly}
              </Text>
            </View>
          </View>

          <Text style={styles.askHint}>{RemoteScreenCopy.askCardControlHint}</Text>

          <View style={styles.askButtons}>
            <View style={styles.askBtn}>
              <Text style={styles.askBtnText} numberOfLines={1}>
                {RemoteScreenCopy.askCardDecline}
              </Text>
            </View>
            <View style={styles.askBtn}>
              <Text style={styles.askBtnText} numberOfLines={1}>
                {RemoteScreenCopy.askCardAllowOnce}
              </Text>
            </View>
            <View style={styles.askBtn}>
              <Text style={styles.askBtnText} numberOfLines={1}>
                {RemoteScreenCopy.askCardAlwaysAllow}
              </Text>
            </View>
          </View>
        </View>
      </View>

      <View style={[styles.footer, { bottom: Math.max(insets.bottom + 8, 24) }]}>
        <DeckButton
          testID="waiting-approval-cancel"
          label={RemoteScreenCopy.cancel}
          onPress={onCancel}
          radius={14}
          style={styles.cancelButton}
        />
      </View>
    </View>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: REMOTE_SCREEN_COLORS.page,
    },
    header: {
      position: 'absolute',
      left: REMOTE_SCREEN_LAYOUT.headerSideGap,
      zIndex: 4,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      paddingBottom: 56,
    },
    ringWrap: {
      width: RING_SIZE,
      height: RING_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ringSvg: {
      position: 'absolute',
      transform: [{ rotate: '-90deg' }],
    },
    ringText: {
      color: appearance.foreground,
      fontSize: 18,
      fontWeight: '600',
    },
    title: {
      marginTop: 16,
      color: appearance.foreground,
      fontSize: 20,
      lineHeight: 26,
      fontWeight: '700',
      textAlign: 'center',
    },
    subtitle: {
      marginTop: 6,
      maxWidth: 300,
      color: fg74,
      fontSize: 15,
      lineHeight: 21,
      textAlign: 'center',
    },
    askCard: {
      width: '100%',
      maxWidth: 358,
      marginTop: 24,
      borderRadius: 12,
      backgroundColor: '#121417',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.14)',
      padding: 14,
    },
    askHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
    },
    askIconTile: {
      width: 34,
      height: 34,
      marginTop: 1,
      borderRadius: 9,
      backgroundColor: 'rgba(255,255,255,0.08)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    askHeaderText: {
      flex: 1,
      minWidth: 0,
    },
    askTitle: {
      color: appearance.foreground,
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '700',
    },
    askSub: {
      marginTop: 2,
      color: fg55,
      fontSize: 12,
      lineHeight: 16,
    },
    askSeg: {
      marginTop: 12,
      flexDirection: 'row',
      backgroundColor: REMOTE_SCREEN_COLORS.segmentTrack,
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: 'rgba(255,255,255,0.12)',
      padding: 2,
    },
    askSegItem: {
      flex: 1,
      height: 28,
      borderRadius: 6,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6,
    },
    askSegItemActive: {
      backgroundColor: REMOTE_SCREEN_COLORS.segmentActive,
    },
    askSegActiveText: {
      color: appearance.foreground,
      fontSize: 12,
      fontWeight: '600',
    },
    askSegText: {
      color: fg74,
      fontSize: 12,
      fontWeight: '500',
    },
    askHint: {
      marginTop: 8,
      color: fg55,
      fontSize: 11.5,
      lineHeight: 16,
    },
    askButtons: {
      marginTop: 12,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 6,
    },
    askBtn: {
      height: 30,
      paddingHorizontal: 11,
      borderRadius: 7,
      backgroundColor: 'rgba(255,255,255,0.10)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    askBtnText: {
      color: appearance.foreground,
      fontSize: 12,
      fontWeight: '500',
    },
    footer: {
      position: 'absolute',
      left: 16,
      right: 16,
    },
    cancelButton: {
      minHeight: 50,
    },
  });
};

export default WaitingApprovalView;
