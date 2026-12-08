import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

/** The thumb's width and height, centred on the value and on the touch track's middle. */
const THUMB_SIZE = 20;
const TOUCH_TRACK_HEIGHT = 36;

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
}: SteppedSliderProps) {
  const currentAppearance = useAppearance();
  const appearance = suppliedAppearance ?? currentAppearance;
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const [trackWidth, setTrackWidth] = useState(0);
  const range = maximumValue - minimumValue;
  const progress = range === 0 ? 0 : (value - minimumValue) / range;

  /** `x`: points from the touch track's left edge. */
  const valueForLocation = (x: number): number => {
    if (trackWidth <= 0) return value;
    const ratio = Math.min(1, Math.max(0, x / trackWidth));
    const touched = minimumValue + ratio * range;
    const next = continuous ? touched : Math.round(touched / step) * step;
    return Math.min(maximumValue, Math.max(minimumValue, next));
  };

  // Where the touch track starts on the screen, taken when a touch starts. A touch's `locationX` is relative to the view
  // under the finger (on Android the one under it now, on iOS the one it started on), not to the touch track, so a
  // thumb or label under the finger would make the value jump; moves are read as `pageX` against this instead.
  const trackPageX = useRef(0);
  // The finger that took the slider. Other fingers' moves and ends reach the slider too (on Android every finger of a
  // gesture belongs to the first one's view), and an event's own fields can be another finger's, so the finger is
  // found by its `identifier` in `changedTouches`.
  const finger = useRef<number | null>(null);
  // Where that finger was lifted, with the touch event that ended it, until that event is done. React Native ends a
  // cancelled touch too (`onResponderEnd`) and then terminates it within the same event; a cancelled touch was not let
  // go, so its place doesn't count and the value keeps the place it had.
  const lift = useRef<{ pageX: number; event: GestureResponderEvent['nativeEvent'] } | null>(null);
  // A touch turned down where it started (beside the thumb): a later move of it must not take the slider either.
  const declined = useRef<{ identifier: number; startedAt: number | undefined } | null>(null);

  const handleTouch = (pageX: number): void => {
    const next = valueForLocation(pageX - trackPageX.current);
    if (next !== value) onValueChange(next);
  };

  const fingerIn = (touches: GestureResponderEvent['nativeEvent']['touches']) =>
    touches.find((touch) => touch.identifier === finger.current);

  const takeLift = (): void => {
    const lifted = lift.current;
    lift.current = null;
    if (lifted !== null) handleTouch(lifted.pageX);
  };

  // On the touch track, or on the thumb where it reaches past an end: `hitSlop` brings a touch beside either end to the
  // touch track, and only the thumb's own square there takes it. `locationX` and `locationY` are within the touch track.
  const handleStartShouldSet = (event: GestureResponderEvent): boolean => {
    const { identifier, locationX, locationY } = event.nativeEvent;
    const onThumb =
      Math.abs(locationX - progress * trackWidth) <= THUMB_SIZE / 2 &&
      Math.abs(locationY - TOUCH_TRACK_HEIGHT / 2) <= THUMB_SIZE / 2;
    if (trackWidth <= 0 || (locationX >= 0 && locationX <= trackWidth) || onThumb) return true;
    declined.current = { identifier, startedAt: event.touchHistory.touchBank[identifier]?.startTimeStamp };
    return false;
  };

  const handleMoveShouldSet = (event: GestureResponderEvent): boolean => {
    const { identifier } = event.nativeEvent;
    const startedAt = event.touchHistory.touchBank[identifier]?.startTimeStamp;
    return !(declined.current?.identifier === identifier && declined.current.startedAt === startedAt);
  };

  const handleGrant = (event: GestureResponderEvent): void => {
    // The track, fill and thumb ignore touches, so a touch starts on the touch track and its `locationX` is within it.
    const { identifier, pageX, locationX } = event.nativeEvent;
    finger.current = identifier;
    trackPageX.current = pageX - locationX;
    handleTouch(pageX);
  };

  const handleMove = (event: GestureResponderEvent): void => {
    const touch = fingerIn(event.nativeEvent.changedTouches);
    if (touch !== undefined) handleTouch(touch.pageX);
  };

  const handleEnd = (event: GestureResponderEvent): void => {
    const touch = fingerIn(event.nativeEvent.changedTouches);
    if (touch === undefined) return;
    finger.current = null;
    lift.current = { pageX: touch.pageX, event: event.nativeEvent };
    // The release (no finger left on the slider) or the cancel's terminate comes within this same event. With another
    // finger still on the slider neither does, and the lift counts once the event is done.
    queueMicrotask(takeLift);
  };

  const handleTerminate = (event: GestureResponderEvent): void => {
    finger.current = null;
    // Terminated by the event that ended the finger: it was cancelled. A later one (another finger cancelled, or a
    // view taking the touch over) leaves the earlier lift counting.
    if (lift.current?.event === event.nativeEvent) lift.current = null;
    else takeLift();
  };

  const handleLayout = (event: LayoutChangeEvent): void => {
    setTrackWidth(event.nativeEvent.layout.width);
  };

  const adjust = (delta: -1 | 1): void => {
    onValueChange(Math.min(maximumValue, Math.max(minimumValue, value + delta * step)));
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.label}>{label}</Text>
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
        // Half the thumb's width: the thumb reaches that far past either end and stays a place to start a touch.
        hitSlop={{ left: THUMB_SIZE / 2, right: THUMB_SIZE / 2 }}
        onLayout={handleLayout}
        onMoveShouldSetResponder={handleMoveShouldSet}
        onResponderEnd={handleEnd}
        onResponderGrant={handleGrant}
        onResponderMove={handleMove}
        onResponderRelease={takeLift}
        onResponderTerminate={handleTerminate}
        onStartShouldSetResponder={handleStartShouldSet}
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

const createStyles = (appearance: Appearance) => StyleSheet.create({
  card: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderRadius: GhostexRadii.row,
    backgroundColor: appearance.card,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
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
    height: TOUCH_TRACK_HEIGHT,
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
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    marginLeft: -THUMB_SIZE / 2,
    borderRadius: THUMB_SIZE / 2,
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
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
});
