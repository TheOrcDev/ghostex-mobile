/**
 * The touch handling of a horizontal slider (`SteppedSlider`, and the handoff sheet's History slider): while a finger
 * holds the slider, only that finger moves it, and its last place stays once it is lifted. Spread `touchTrack` on the
 * view the slider is touched on, `SLIDER_TOUCH_HEIGHT` high, and give everything drawn in it `pointerEvents="none"`,
 * so a touch on the slider always starts on that view.
 *
 * A finger can take the slider when it came down on the touch track, or on the thumb where that reaches past an end.
 * It takes it as it comes down or, when the slider was `disabled` or another view held the touch then, with its next
 * move. Of two such fingers, the one that came down first goes first.
 *
 * What React Native's touch events leave open, and is settled here:
 * - `locationX` and `locationY` are within the touch track only for a finger that is alone. On iOS they are within the
 *   view the finger came down on; on Android, for every finger, within the view under the gesture's first finger.
 *   Places are therefore read as `pageX` against where the touch track was when the first finger came down on it.
 * - An event's own fields can be another finger's, so a finger is found by its `identifier` in `changedTouches`.
 * - Android hands the slider every finger of a gesture that began on it, also one that came down beside it.
 * - Events can come before the slider is drawn with the values set by earlier ones, so a place whose value is the drawn
 *   one can still be a change.
 */

import { useEffect, useRef, useState } from 'react';
import { Platform, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';

/** The thumb's width and height, centred on the value and on the touch track's middle. */
export const SLIDER_THUMB_SIZE = 20;
export const SLIDER_TOUCH_HEIGHT = 36;

/** Half the thumb's width: the thumb reaches that far past either end and stays a place to start a touch. */
const HIT_SLOP = { left: SLIDER_THUMB_SIZE / 2, right: SLIDER_THUMB_SIZE / 2 };

type NativeTouch = GestureResponderEvent['nativeEvent'];

/** A finger that came down while nothing held the slider. */
type SliderTouch = {
  identifier: number;
  /** When it came down: a later finger can get the same `identifier`. */
  startedAt: number | undefined;
  /** Where the touch track's top left corner is on the screen for this finger. */
  trackPageX: number;
  trackPageY: number;
  /** Whether it came down on the slider, so that it can take it. */
  onSlider: boolean;
};

type SliderTouchOptions = {
  /** The value the slider is drawn with. */
  value: number;
  /** Where the thumb is, from 0 (left end) to 1 (right end). */
  progress: number;
  /** While true, no finger takes the slider, and one holding it no longer moves it. */
  disabled?: boolean;
  /** The value of a place along the touch track, from 0 to 1. */
  valueAt: (ratio: number) => number;
  /** The finger set another value. */
  onChange: (value: number) => void;
  /** Told true as a finger takes the slider, false as that finger is lifted or loses its touch; each can come twice. */
  onHold?: (held: boolean) => void;
};

/** Whether `at` lies in `size` points from `start` as React Native's hit testing counts it: the far edge is outside. */
const isWithin = (at: number, start: number, size: number): boolean => at >= start && at < start + size;

export function useSliderTouch({ value, progress, disabled = false, valueAt, onChange, onHold }: SliderTouchOptions) {
  const [trackWidth, setTrackWidth] = useState(0);
  const touches = useRef<SliderTouch[]>([]);
  /** The finger that took the slider. */
  const holder = useRef<SliderTouch | null>(null);
  /** The value the holder's lift sets, if it changes it, with the event that ended the holder, until that is done. */
  const lift = useRef<{ next: number | undefined; event: NativeTouch } | null>(null);
  /** Stands for this drawing of the slider. */
  const drawing = {};
  /**
   * The last value a finger set, with the drawing it was set on, until a later drawing shows it; `passed` are the values
   * set or drawn on the way to it.
   */
  const sent = useRef<{ last: number; drawing: object; passed: Set<number> } | null>(null);

  // Can run after the first events on this drawing: a value set on it is not shown by it, even if it is the same one.
  useEffect(() => {
    if (sent.current?.last === value && sent.current.drawing !== drawing) sent.current = null;
  });

  /** The value `x` points from the touch track's left edge, if the slider doesn't have it. */
  const changeAt = (x: number): number | undefined => {
    if (disabled || trackWidth <= 0) return undefined;
    const next = valueAt(Math.min(1, Math.max(0, x / trackWidth)));
    if (next !== value) return next;
    // The drawn value is only on the way to the last one set, unless something else set it.
    return sent.current !== null && sent.current.last !== next && sent.current.passed.has(next) ? next : undefined;
  };

  const change = (next: number | undefined): void => {
    if (next === undefined) return;
    const passed = sent.current?.passed ?? new Set<number>();
    sent.current = { last: next, drawing, passed: passed.add(value).add(next) };
    onChange(next);
  };

  const isOnSlider = (x: number, y: number): boolean => {
    if (trackWidth <= 0 || isWithin(x, 0, trackWidth)) return true;
    const thumbX = progress * trackWidth - SLIDER_THUMB_SIZE / 2;
    const thumbY = (SLIDER_TOUCH_HEIGHT - SLIDER_THUMB_SIZE) / 2;
    return isWithin(x, thumbX, SLIDER_THUMB_SIZE) && isWithin(y, thumbY, SLIDER_THUMB_SIZE);
  };

  const startOf = (event: GestureResponderEvent, identifier: number) => event.touchHistory.touchBank[identifier];

  /** The fingers in `touches` that are among `present`. */
  const knownAmong = (event: GestureResponderEvent, present: NativeTouch['touches']): SliderTouch[] =>
    touches.current.filter(
      ({ identifier, startedAt }) =>
        present.some((touch) => touch.identifier === identifier) &&
        startOf(event, identifier)?.startTimeStamp === startedAt,
    );

  /** The finger of this event that can take the slider. */
  const fingerToTake = (event: GestureResponderEvent): SliderTouch | undefined => {
    const { changedTouches, identifier, pageX, pageY, locationX, locationY } = event.nativeEvent;
    const known = knownAmong(event, changedTouches);
    // A finger that came down while another view held the touch is not known here. That happens on iOS only, where an
    // event with one changed finger reaches the slider only if that finger came down on it; with several, the event's
    // own fields can be those of a finger elsewhere, so such a finger waits for a move of its own.
    if (known.length > 0 || changedTouches.length !== 1) return known.find((touch) => touch.onSlider);
    const start = startOf(event, identifier);
    if (start === undefined) return undefined;
    const trackPageX = pageX - locationX;
    const trackPageY = pageY - locationY;
    if (!isOnSlider(start.startPageX - trackPageX, start.startPageY - trackPageY)) return undefined;
    return { identifier, startedAt: start.startTimeStamp, trackPageX, trackPageY, onSlider: true };
  };

  const handleStartShouldSet = (event: GestureResponderEvent): boolean => {
    const { identifier, pageX, pageY, locationX, locationY, touches: down } = event.nativeEvent;
    const others = knownAmong(event, down);
    const trackPageX = others[0]?.trackPageX ?? pageX - locationX;
    const trackPageY = others[0]?.trackPageY ?? pageY - locationY;
    const y = pageY - trackPageY;
    // Only Android asks about a finger beside the slider, and only while another one is down: a finger that is alone
    // hit the touch track.
    const beside = Platform.OS === 'android' && down.length > 1 && !isWithin(y, 0, SLIDER_TOUCH_HEIGHT);
    const onSlider = !beside && isOnSlider(pageX - trackPageX, y);
    const startedAt = startOf(event, identifier)?.startTimeStamp;
    touches.current = [...others, { identifier, startedAt, trackPageX, trackPageY, onSlider }];
    return onSlider && !disabled;
  };

  const placeOf = (event: GestureResponderEvent, { identifier, trackPageX }: SliderTouch): number | undefined => {
    const touch = event.nativeEvent.changedTouches.find((changed) => changed.identifier === identifier);
    return touch === undefined ? undefined : touch.pageX - trackPageX;
  };

  const handleMove = (event: GestureResponderEvent): void => {
    const x = holder.current === null ? undefined : placeOf(event, holder.current);
    if (x !== undefined) change(changeAt(x));
  };

  const handleGrant = (event: GestureResponderEvent): void => {
    holder.current = fingerToTake(event) ?? null;
    if (holder.current !== null) onHold?.(true);
    handleMove(event);
  };

  const takeLift = (): void => {
    const lifted = lift.current;
    lift.current = null;
    if (lifted !== null) change(lifted.next);
  };

  const handleEnd = (event: GestureResponderEvent): void => {
    const x = holder.current === null ? undefined : placeOf(event, holder.current);
    if (x === undefined) return;
    holder.current = null;
    // Whether it is a change is settled now: the slider can be drawn again before the lift counts.
    lift.current = { next: changeAt(x), event: event.nativeEvent };
    // React Native ends a cancelled touch too and then terminates it within the same event; a cancelled touch was not
    // let go, so its place doesn't count. The release (no finger left on the slider) also comes within this event. With
    // another finger still on the slider neither does, and the lift counts once the event is done.
    queueMicrotask(takeLift);
    onHold?.(false);
  };

  const handleRelease = (): void => {
    takeLift();
    // No finger is down any more, whichever the slider followed.
    onHold?.(false);
  };

  const handleTerminate = (event: GestureResponderEvent): void => {
    const held = holder.current !== null;
    holder.current = null;
    // Terminated by a later event (another finger cancelled, or a view taking the touch over), the lift still counts.
    if (lift.current?.event === event.nativeEvent) lift.current = null;
    else takeLift();
    if (held) onHold?.(false);
  };

  /**
   * React Native counts one start for fingers put down on the slider in one frame but an end for each, and once it has
   * counted one too many, the responder is not told of the last. The touch itself still arrives here.
   */
  const handleTouch = ({ nativeEvent: { changedTouches, touches: down } }: GestureResponderEvent): void => {
    const isHolder = ({ identifier }: { identifier: number }) => identifier === holder.current?.identifier;
    if (changedTouches.some(isHolder)) onHold?.(down.some(isHolder));
  };

  return {
    touchTrack: {
      hitSlop: HIT_SLOP,
      onLayout: (event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width),
      onStartShouldSetResponder: handleStartShouldSet,
      onMoveShouldSetResponder: (event: GestureResponderEvent) => !disabled && fingerToTake(event) !== undefined,
      onResponderGrant: handleGrant,
      onResponderMove: handleMove,
      onResponderEnd: handleEnd,
      onResponderRelease: handleRelease,
      onResponderTerminate: handleTerminate,
      onTouchStart: handleTouch,
      onTouchEnd: handleTouch,
      onTouchCancel: handleTouch,
    },
  };
}
