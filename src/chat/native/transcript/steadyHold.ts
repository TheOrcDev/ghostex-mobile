/**
 * The press props of an element in the transcript whose hold is JavaScript's (a link, a pill, a
 * picture, a card's header): `run` answers a hold only while the finger stays put.
 *
 * CDXC:SessionChat 2026-12-23 WHY: React Native drops a long press only after 10 points of movement,
 * so a slow reading drag that started on a link opened its menu 500 ms later (issue 1921). The
 * messages' native view already ends its own holds after half the scroll distance
 * (`GhostexSelectionMenuView.kt`), and this is the same distance for the holds it leaves to JS. Only
 * the hold is refused: a tap that drifts a little still opens the link. React Native's distance is
 * one number for the whole app, so it is not changed here.
 */
import type { GestureResponderEvent } from 'react-native';

/** How far a finger may drift on either axis and still hold: half Android's 8 point scroll distance. */
const HOLD_DRIFT = 4;

// One finger holds at a time, and a message redrawn under it (streaming) must not forget where it landed.
let landed: { id: number; x: number; y: number } | null = null;
let drifted = false;

function touchStarted(event: GestureResponderEvent): void {
  const { identifier, pageX, pageY, touches } = event.nativeEvent;
  landed = { id: identifier, x: pageX, y: pageY };
  drifted = touches.length > 1;
}

function touchMoved(event: GestureResponderEvent): void {
  const { identifier, pageX, pageY } = event.nativeEvent;
  if (landed === null || identifier !== landed.id) return;
  if (Math.abs(pageX - landed.x) > HOLD_DRIFT || Math.abs(pageY - landed.y) > HOLD_DRIFT) drifted = true;
}

export function steadyHold(run: () => void) {
  return {
    onTouchStart: touchStarted,
    onTouchMove: touchMoved,
    onLongPress: () => {
      if (!drifted) run();
    },
  };
}
