/**
 * landscape left-rail microphone controls.
 * Replaces `Right` and `Drag` in the left rail while Voice / Microphone is active, and stays
 * visible even when the Voice side panel is closed:
 * - Top button (`Keep on` / `Kept on`, `60 × 46`): toggles hands-free live streaming.
 * - Bottom button (`Talk` / `Let go` / `Mute` / `Muted`, `60 × 92`): holds to talk (slide-off
 *   does not cancel) or mutes/unmutes while kept on, with a live 5-bar waveform.
 */

import { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import {
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
} from '../ui';
import {
  MIC_RED_FILL,
  MIC_RED_KEEP_BORDER,
  MIC_RED_KEEP_FILL,
  MIC_RED_KEEP_TEXT,
  MicWaveform,
} from './MicWaveform';
import { PTT_RETENTION } from './types';
import type { UseRemoteScreenMicResult } from './useRemoteScreenMic';

export type MicLandscapeRailProps = {
  mic: Pick<
    UseRemoteScreenMicResult,
    | 'status'
    | 'isTalking'
    | 'keptOn'
    | 'keptMuted'
    | 'canTalk'
    | 'level'
    | 'pttDown'
    | 'pttUp'
    | 'toggleKeepOn'
    | 'toggleKeepOnMute'
  > & { controller?: UseRemoteScreenMicResult['controller'] };
  /** Explicitly `false` on older computers without microphone support (`13.10.0`). */
  micSupported?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function MicLandscapeRail({
  mic,
  micSupported = true,
  style,
  testID = 'mic-landscape-rail',
}: MicLandscapeRailProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const disabled = !micSupported || (!mic.canTalk && !mic.isTalking && !mic.keptOn);
  const pttHoldingRef = useRef(false);
  const pttUpRef = useRef(mic.pttUp);
  pttUpRef.current = mic.pttUp;

  useEffect(() => {
    if (disabled && pttHoldingRef.current) {
      pttHoldingRef.current = false;
      pttUpRef.current();
    }
  }, [disabled]);

  useEffect(() => {
    return () => {
      if (pttHoldingRef.current) {
        pttHoldingRef.current = false;
        pttUpRef.current();
      }
    };
  }, []);
  const keepActiveRed = mic.keptOn && mic.isTalking;
  const keepInk = keepActiveRed ? MIC_RED_KEEP_TEXT : appearance.foreground;
  const talkInk = mic.isTalking ? REMOTE_SCREEN_COLORS.white : appearance.foreground;

  const talkLabel = mic.keptOn
    ? mic.isTalking
      ? RemoteScreenMicCopy.mute
      : mic.keptMuted
        ? RemoteScreenMicCopy.muted
        : RemoteScreenMicCopy.starting
    : mic.isTalking
      ? RemoteScreenMicCopy.letGo
      : mic.status === 'connecting'
        ? RemoteScreenMicCopy.starting
        : RemoteScreenMicCopy.talk;

  const keepLabel = mic.keptOn ? RemoteScreenMicCopy.keptOn : RemoteScreenMicCopy.keepOn;

  return (
    <View testID={testID} style={[styles.wrap, style]}>
      <Pressable
        testID="mic-rail-keep-on"
        accessibilityRole="button"
        accessibilityLabel={keepLabel}
        accessibilityState={{ disabled, selected: mic.keptOn }}
        disabled={disabled}
        onPress={() => {
          void mic.toggleKeepOn();
        }}
        style={({ pressed }) => [
          styles.keepBtn,
          keepActiveRed && styles.keepBtnRed,
          mic.keptOn && mic.keptMuted && styles.keepBtnMuted,
          pressed && !keepActiveRed && styles.glassPressed,
          disabled && styles.disabled,
        ]}
      >
        {mic.keptOn ? (
          <RemoteScreenIcon name="lock" size={18} color={keepInk} strokeWidth={1.9} />
        ) : (
          <RemoteScreenIcon name="lock-open" size={18} color={keepInk} strokeWidth={1.9} />
        )}
        <Text
          style={[styles.railLabel, { color: keepInk }]}
          numberOfLines={1}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {keepLabel}
        </Text>
      </Pressable>

      <Pressable
        testID="mic-rail-talk"
        accessibilityRole="button"
        accessibilityLabel={talkLabel}
        accessibilityState={{ disabled, selected: mic.isTalking }}
        disabled={disabled}
        pressRetentionOffset={PTT_RETENTION}
        onPressIn={
          mic.keptOn
            ? undefined
            : () => {
                pttHoldingRef.current = true;
                void mic.pttDown();
              }
        }
        onPressOut={
          mic.keptOn
            ? undefined
            : () => {
                pttHoldingRef.current = false;
                mic.pttUp();
              }
        }
        onPress={
          mic.keptOn
            ? () => {
                void mic.toggleKeepOnMute();
              }
            : undefined
        }
        style={({ pressed }) => [
          styles.talkBtn,
          mic.isTalking && styles.talkBtnRed,
          pressed && !mic.isTalking && styles.glassPressed,
          disabled && styles.disabled,
        ]}
      >
        <MicWaveform
          active={mic.isTalking}
          level={mic.level}
          controller={mic.controller}
          color={talkInk}
          variant="rail"
        />
        <Text
          style={[styles.talkLabel, { color: talkInk }]}
          numberOfLines={1}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {talkLabel}
        </Text>
      </Pressable>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    wrap: {
      width: REMOTE_SCREEN_LAYOUT.railBarWidth,
      alignItems: 'center',
    },
    keepBtn: {
      width: REMOTE_SCREEN_LAYOUT.railBarWidth,
      height: 46,
      marginBottom: 8,
      borderRadius: 16,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    keepBtnRed: {
      backgroundColor: MIC_RED_KEEP_FILL,
      borderWidth: 1,
      borderColor: MIC_RED_KEEP_BORDER,
    },
    keepBtnMuted: {
      borderWidth: 1,
      borderColor: appearance.border,
    },
    talkBtn: {
      width: REMOTE_SCREEN_LAYOUT.railBarWidth,
      height: 92,
      borderRadius: 16,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
    },
    talkBtnRed: {
      backgroundColor: MIC_RED_FILL,
      borderWidth: 0,
    },
    glassPressed: {
      backgroundColor: REMOTE_SCREEN_COLORS.glassFillPressed,
    },
    railLabel: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '500',
    },
    talkLabel: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '600',
    },
    disabled: {
      opacity: 0.4,
    },
  });
