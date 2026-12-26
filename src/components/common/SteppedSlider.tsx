import { useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { SLIDER_THUMB_SIZE, SLIDER_TOUCH_HEIGHT, useSliderTouch } from './useSliderTouch';
import { useSwipeBackLock } from './useSwipeBackLock';

type SteppedSliderProps = {
  label: string;
  value: number;
  minimumValue: number;
  maximumValue: number;
  /** What a touch rounds to, and what VoiceOver's and TalkBack's adjust actions move by. */
  step: number;
  /** A touch takes any value between the ends, not rounded to `step`; `step` then only paces the adjust actions. */
  continuous?: boolean;
  valueLabel: string;
  onValueChange: (value: number) => void;
  /** Paints the card, text and track in these colors (Settings pages pass the current appearance). */
  appearance?: Appearance;
  /** Words under the two ends in place of the minimum and maximum numbers (Colourfulness: Subtle, Full). */
  rangeLabels?: readonly [string, string];
  /** Without its card, for a slider inside a card of rows. */
  bare?: boolean;
  /** Drawn in place of the label (Settings' label with its i). */
  heading?: ReactNode;
};

export default function SteppedSlider({
  label,
  value,
  minimumValue,
  maximumValue,
  step,
  continuous = false,
  valueLabel,
  onValueChange,
  appearance: suppliedAppearance,
  rangeLabels,
  bare = false,
  heading,
}: SteppedSliderProps) {
  const currentAppearance = useAppearance();
  const appearance = suppliedAppearance ?? currentAppearance;
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const range = maximumValue - minimumValue;
  const progress = range === 0 ? 0 : (value - minimumValue) / range;

  const valueForRatio = (ratio: number): number => {
    const touched = minimumValue + ratio * range;
    const next = continuous ? touched : Math.round(touched / step) * step;
    return Math.min(maximumValue, Math.max(minimumValue, next));
  };

  const lockSwipeBack = useSwipeBackLock();
  const { touchTrack } = useSliderTouch({
    value,
    progress,
    valueAt: valueForRatio,
    onChange: onValueChange,
    onHold: lockSwipeBack,
  });

  const adjust = (delta: -1 | 1): void => {
    onValueChange(Math.min(maximumValue, Math.max(minimumValue, value + delta * step)));
  };

  return (
    <View style={bare ? styles.bare : styles.card}>
      <View style={styles.header}>
        {heading ?? <Text style={styles.label}>{label}</Text>}
        <Text style={styles.value}>{valueLabel}</Text>
      </View>
      <View
        accessible
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        accessibilityLabel={label}
        accessibilityRole="adjustable"
        accessibilityValue={{
          min: minimumValue,
          max: maximumValue,
          now: value,
          text: valueLabel,
        }}
        style={styles.touchTrack}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') adjust(1);
          if (event.nativeEvent.actionName === 'decrement') adjust(-1);
        }}
        {...touchTrack}
      >
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%` }]} />
        </View>
        <View pointerEvents="none" style={[styles.thumb, { left: `${progress * 100}%` }]} />
      </View>
      <View style={styles.rangeLabels}>
        <Text style={styles.rangeLabel}>
          {rangeLabels?.[0] ?? minimumValue.toLocaleString('en-US')}
        </Text>
        <Text style={styles.rangeLabel}>
          {rangeLabels?.[1] ?? maximumValue.toLocaleString('en-US')}
        </Text>
      </View>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    card: {
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 8,
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    bare: {
      paddingHorizontal: 12,
      paddingTop: 10,
      paddingBottom: 8,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    label: {
      color: appearance.foreground,
      fontSize: 14,
    },
    value: {
      color: appearance.muted,
      fontSize: 13,
      fontVariant: ['tabular-nums'],
    },
    touchTrack: {
      height: SLIDER_TOUCH_HEIGHT,
      marginHorizontal: 8,
      justifyContent: 'center',
    },
    track: {
      height: 4,
      borderRadius: GhostexRadii.pill,
      backgroundColor: appearance.control,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: GhostexRadii.pill,
      backgroundColor: appearance.accent,
    },
    thumb: {
      position: 'absolute',
      width: SLIDER_THUMB_SIZE,
      height: SLIDER_THUMB_SIZE,
      marginLeft: -SLIDER_THUMB_SIZE / 2,
      borderRadius: SLIDER_THUMB_SIZE / 2,
      backgroundColor: appearance.foreground,
      borderWidth: 2,
      borderColor: appearance.accent,
    },
    rangeLabels: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
    },
    rangeLabel: {
      color: appearance.muted,
      fontSize: 11,
      fontVariant: ['tabular-nums'],
    },
  });
