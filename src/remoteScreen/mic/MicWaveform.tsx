/**
 * Live audio level waveform bars and persistent "Microphone on" status indicators shared across
 * the microphone panel, the viewer header pill, and the Voice tab bar dot.
 */

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import { REMOTE_SCREEN_COLORS, RemoteScreenIcon } from '../ui';
import type { MicController } from './MicController';
import { useMicLevel } from './useRemoteScreenMic';

/** Live microphone red palette. */
export const MIC_RED_FILL = '#DC2626';
export const MIC_RED_TEXT = '#FF8B8B';
export const MIC_RED_KEEP_FILL = 'rgba(220,38,38,0.22)';
export const MIC_RED_KEEP_BORDER = '#EF4444';
export const MIC_RED_KEEP_TEXT = '#FF9B9B';

/** 17-bar portrait waveform envelope. */
const PORTRAIT_BAR_PROFILE = [
  10, 18, 30, 22, 38, 44, 28, 36, 20, 42, 30, 16, 34, 24, 12, 26, 14,
] as const;

/** 5-bar landscape rail waveform envelope. */
const RAIL_BAR_PROFILE = [12, 22, 34, 18, 28] as const;

export type MicWaveformProps = {
  /** Active streaming state (`true` animates bars from `level`; `false` rests at flat 4 pt dots). */
  active: boolean;
  /** Real-time smoothed input level in `[0, 1]` from `MicController` (used when `controller` is omitted). */
  level: number;
  /** Optional `MicController` for isolated 20 Hz level updates without re-rendering parent screens. */
  controller?: MicController | null;
  /** Color of each bar (`#FFFFFF` while talking, `appearance.foreground` while idle). */
  color: string;
  /** `'portrait'` draws 17 bars (44 pt tall); `'rail'` draws 5 bars scaled 0.8× (35 pt tall). */
  variant?: 'portrait' | 'rail';
};

export function MicWaveform({
  active,
  level,
  controller,
  color,
  variant = 'portrait',
}: MicWaveformProps) {
  const [phase, setPhase] = useState(0);
  const liveMeter = useMicLevel(controller, level);

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      setPhase((prev) => (prev + 1) % 32);
    }, 90);
    return () => clearInterval(id);
  }, [active]);

  const profile = variant === 'rail' ? RAIL_BAR_PROFILE : PORTRAIT_BAR_PROFILE;
  const scale = variant === 'rail' ? 0.8 : 1;
  const maxHeight = Math.round(44 * scale);
  const barWidth = variant === 'rail' ? 3.2 : 4;
  const gap = variant === 'rail' ? 3.2 : 4;
  const quietHeight = Math.max(3, Math.round(4 * scale));

  // The level the computer measured on what its virtual microphone received, when it reports one:
  // the bars then move only when the computer really hears you. Older computers report nothing,
  // so the phone's own level shows, with a little motion even in a pause so the mic reads as live.
  const computerLevel = liveMeter.computerLevel;
  const shown = computerLevel ?? liveMeter.level;
  const clampedLevel = Math.max(0, Math.min(1, shown));
  const floor = computerLevel === null ? 0.28 : 0.04;
  const energy = active ? Math.max(floor, Math.min(1, clampedLevel * 1.25 + (computerLevel === null ? 0.18 : 0))) : 0;

  return (
    <View
      accessible={false}
      style={[styles.wave, { height: maxHeight, gap }]}
    >
      {profile.map((peak, index) => {
        let barHeight = quietHeight;
        if (active) {
          const ripple = 0.78 + 0.22 * Math.sin((phase * 0.7) + index * 0.95);
          const target = peak * scale * energy * ripple;
          barHeight = Math.max(Math.round(6 * scale), Math.min(maxHeight, Math.round(target)));
        }
        return (
          <View
            key={index}
            style={{
              width: barWidth,
              height: barHeight,
              borderRadius: barWidth / 2,
              backgroundColor: color,
            }}
          />
        );
      })}
    </View>
  );
}

export type MicHeaderStatusProps = {
  /** Only renders while audio is actively leaving the phone (`isTalking === true`). */
  visible: boolean;
  label?: string;
  testID?: string;
};

/**
 * Red `Microphone on` indicator rendered as the header pill's second line in every
 * portrait mode and below Close in landscape whenever the phone microphone is transmitting.
 */
export function MicHeaderStatus({
  visible,
  label = RemoteScreenMicCopy.microphoneOn,
  testID = 'remote-screen-mic-header-status',
}: MicHeaderStatusProps) {
  if (!visible) return null;
  const displayLabel = label === 'Mic on' ? RemoteScreenMicCopy.micOnShort : label;
  return (
    <View testID={testID} style={styles.headerStatus}>
      <RemoteScreenIcon name="microphone" size={12} color={MIC_RED_TEXT} strokeWidth={2.4} />
      <Text style={styles.headerStatusText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {displayLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wave: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerStatusText: {
    color: MIC_RED_TEXT,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '600',
  },
});
