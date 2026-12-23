/**
 * Distinguishes real touch sequences (`onPressIn` -> `onPressOut` [-> `onPress`]) from
 * accessibility-only activations (VoiceOver / TalkBack `onPress` without `onPressIn`).
 * Uses a monotonic token reset in a microtask after `onPressOut` so:
 * - Short taps (`onPress` before delayed `onPressOut`) do not double-fire.
 * - Long taps (`onPressOut` synchronously followed by `onPress`) do not double-fire.
 * - Slide-off cancels (`onPressIn` -> `onPressOut`, no `onPress`) clear immediately after the
 *   touch ends so the next VoiceOver / TalkBack activation is never swallowed.
 */

export type TouchPressGuardMap = Record<string, number>;

let nextTouchToken = 1;

export function markTouchPressIn(map: TouchPressGuardMap, id: string): void {
  map[id] = nextTouchToken++;
}

export function scheduleTouchPressOutReset(map: TouchPressGuardMap, id: string): void {
  const token = map[id];
  if (!token) return;
  void Promise.resolve().then(() => {
    if (map[id] === token) map[id] = 0;
  });
}

/** Returns `true` when `onPress` belongs to a touch already handled via `onPressIn`/`onPressOut`. */
export function consumeTouchPress(map: TouchPressGuardMap, id: string): boolean {
  if (map[id]) {
    map[id] = 0;
    return true;
  }
  return false;
}

export function clearTouchPressGuard(map: TouchPressGuardMap): void {
  for (const key of Object.keys(map)) {
    delete map[key];
  }
}
