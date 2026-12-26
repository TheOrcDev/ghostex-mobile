/**
 * Keeps an answer with the card it was pressed on. It goes out only when the card and its answers were there before the
 * finger came down and are still the same at the lift, and have stood for `ANSWER_ARM_MS` by then. Every card that
 * answers an approval or a question sends through it, and every button that can answer one spreads `ANSWER_TOUCH`.
 *
 * WHY: a card that is replaced in place keeps its buttons mounted, so a finger that landed on one card's Deny lifts on
 * the next card's answer, and React Native calls `onPress` for a button that changed or was disabled under the finger.
 * Mounting new buttons for a new card ends the press too, but React Native then misses the lift and swallows the next
 * tap, which only a patch of React Native mends, and a patch cannot go over the air. So the buttons stay in place and
 * the moment of the touch decides.
 *
 * A screen reader's press has no touch; there only the wait counts.
 */

import { useEffect, useRef } from 'react';
import type { GestureResponderEvent, HostInstance } from 'react-native';

import { useChatShown } from '../chatShown';

/** How long a card's answers stand before they take a tap (desktop `approval_armed`). */
const ANSWER_ARM_MS = 400;

/** The finger on a button now: React Native gives a press to one button at a time. */
let touch: { at: number; target: unknown; view: number | HostInstance } | null = null;

/** When the finger on a button now came down; null for a press without one. */
function touchedAt(): number | null {
  // A button that went away under its finger never says that the finger lifted.
  if (touch !== null && typeof touch.view === 'object' && !touch.view.isConnected) touch = null;
  return touch?.at ?? null;
}

/** For the `Pressable` of every button that can answer: when the finger came down on it. */
export const ANSWER_TOUCH = {
  onPressIn: (event: GestureResponderEvent) => {
    touch = { at: performance.now(), target: event.nativeEvent.target, view: event.currentTarget };
  },
  onPressOut: (event: GestureResponderEvent) => {
    const ended = touch;
    // React Native calls this right before `onPress`, or a moment later, when another button may be pressed.
    if (ended === null || ended.target !== event.nativeEvent.target) return;
    setTimeout(() => {
      if (touch === ended) touch = null;
    }, 0);
  },
};

export type AnswerGuard = {
  /** The card and its answers, for what the reader set on it, which goes with them. */
  asked: string;
  /** Whether a press that ends now is meant for these answers. */
  armed: () => boolean;
  /** `send` as a button's `onPress`: nothing goes out unless the answers are armed. */
  press: (send: () => void) => () => void;
  /** `press` without the wait, for a button people tap through (Next): only a finger that came down before does nothing. */
  tapThrough: (send: () => void) => () => void;
};

/** For a button beside the answers that answers nothing: it goes at once. */
export const AT_ONCE: AnswerGuard = {
  asked: '',
  armed: () => true,
  press: (send) => send,
  tapThrough: (send) => send,
};

/**
 * The guard of `card` (what tells it from the next one) and its `answers`, their words in order. Give both without
 * Broadcast mode's masks (`realStr`). The wait starts again each time `inSight` changes: the screen the card is on comes
 * back, or its sheet or fold opens.
 */
export function useAnswerGuard(card: string, answers: string[], inSight = true): AnswerGuard {
  const chatShown = useChatShown();
  const asked = JSON.stringify([card, answers]);
  const key = `${inSight && chatShown}:${asked}`;
  // An elapsed-time clock, so a change of the device's clock does not lock the answers.
  const shown = useRef({ key: '', at: 0 });
  useEffect(() => {
    shown.current = { key, at: performance.now() };
  }, [key]);
  const meant = () => shown.current.key === key && (touchedAt() ?? Infinity) >= shown.current.at;
  const armed = () => meant() && performance.now() - shown.current.at >= ANSWER_ARM_MS;
  return {
    asked,
    armed,
    press: (send) => () => {
      if (armed()) send();
    },
    tapThrough: (send) => () => {
      if (meant()) send();
    },
  };
}
