/**
 * A short notice anywhere in the app: `showToast("No microphone permission.")` fades the app's own toast
 * (`NoticeToast`) in above the bottom of the screen and away by itself. `ToastHost` sits once at the app's root.
 *
 * CDXC:PhoneDialogs 2026-11-28 DECISION:
 * User, picking from the dialogs page: short notices use the app's own toast on both phones, in place of Android's
 * system toast and the title-only system alert iOS showed for the same message.
 */

import { useRef, useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import NoticeToast, { type Notice } from './NoticeToast';
import { useKeyboardTop } from './keyboard/keyboardFrame';

let notice: Notice | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

export function showToast(
  message: string,
  {
    error = false,
    title,
    action,
    lasting,
    kind,
    durationMs,
  }: Partial<Pick<Notice, 'error' | 'title' | 'action' | 'lasting' | 'kind' | 'durationMs'>> = {},
): number {
  if (message.length === 0) return 0;
  const id = nextId++;
  notice = { id, title, message, error, kind, announce: true, action, lasting, durationMs };
  for (const listener of listeners) listener();
  return id;
}

/** Puts `message` in the notice `showToast` returned `id` for, if it is still the one shown, without announcing it again. */
export function replaceToastMessage(id: number, message: string): void {
  if (notice === null || notice.id !== id || message.length === 0) return;
  notice = { ...notice, message, announce: false };
  for (const listener of listeners) listener();
}

/** Takes the notice `showToast` returned `id` for away, if it is still the one shown. */
export function clearToast(id: number): void {
  if (notice === null || notice.id !== id) return;
  notice = null;
  for (const listener of listeners) listener();
}

/** The room something floating above a screen's bottom bar takes (the Inbox card), which the notice stands above. */
let lift = 0;

export function setToastLift(points: number): void {
  if (lift === points) return;
  lift = points;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Clear of the bottom bars and the home indicator, or just above the keyboard while it is up. */
export function ToastHost() {
  const shown = useSyncExternalStore(subscribe, () => notice);
  const lifted = useSyncExternalStore(subscribe, () => lift);
  // It holds still while it shows, only giving way to something taller: a card that shrinks under it would move its
  // button from under the finger.
  const held = useRef({ id: 0, lift: 0 });
  if (shown === null || shown.id !== held.current.id || lifted === 0 || lifted > held.current.lift) {
    held.current = { id: shown?.id ?? 0, lift: lifted };
  }
  const insets = useSafeAreaInsets();
  const windowHeight = useWindowDimensions().height;
  const keyboardTop = useKeyboardTop();
  const bottom = keyboardTop !== null ? windowHeight - keyboardTop + 16 : insets.bottom + 96 + held.current.lift;
  return <NoticeToast notice={shown} bottom={bottom} onDismiss={() => shown !== null && clearToast(shown.id)} />;
}
