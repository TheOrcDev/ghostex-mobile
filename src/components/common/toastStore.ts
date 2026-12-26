/**
 * The notices on screen and where they stand, without drawing any (`appToast.tsx` does). `showToast` is how the app shows
 * one; a screen says where its bar, card or chat box begins with `ToastPlace` (`appToast.tsx`).
 *
 * CDXC:PhoneDialogs 2026-12-26 DECISION: User, of a notice wider than the phone: "Why the hell is the toast appearing cut
 * off from the sides, outside the mobile screen? ... Make this better, please." There is one toast for the whole phone app: every
 * screen, chat, sheet and full-screen Live page shows its notices through this store and the one card that draws them.
 */

import type { ToastKind } from './toastLook';

export type Notice = {
  id: number;
  title?: string;
  message: string;
  error: boolean;
  /** Its dot's colour; without one an error is red and anything else green. */
  kind?: ToastKind;
  /** Stays until the next notice replaces it or it is cleared. */
  lasting?: boolean;
  /** Reading time before it leaves; omitted it is the usual one, or a button's. */
  durationMs?: number;
  /** An accessible alert, with an explicit iOS announcement where live regions do not apply. */
  announce?: boolean;
  /** One button at the notice's end. */
  action?: { label: string; onPress: () => void };
  /** Its distance from the bottom of the screen, where no `ToastPlace` says one. */
  bottom?: number;
};

/** How long a notice stays before it leaves. */
const NOTICE_SHOWN_MS = 3200;
/** The same for a notice with a button, as on the desktop (`GPUI_APP_TOAST_DEFAULT_DURATION_MS`): time to read it and press. */
export const NOTICE_WITH_BUTTON_MS = 8000;
/** The most notices with a button on screen: more would cover what the reader wants to press next. */
const MOST_WITH_BUTTON = 2;

/** How long `notice` stays, or `null` until it is replaced or cleared. */
export function noticeShownMs(notice: Notice): number | null {
  if (notice.lasting === true) return null;
  return notice.durationMs ?? (notice.action === undefined ? NOTICE_SHOWN_MS : NOTICE_WITH_BUTTON_MS);
}

/**
 * A notice on screen. `leaving` until it has faded. `shownAt` is when it first showed: one that moves to a sheet opened
 * over it goes on there without coming in, being announced or starting its time again.
 */
export type ShownNotice = { readonly notice: Notice; readonly leaving: boolean; shownAt: number | null };

/**
 * The notices on screen, oldest first.
 *
 * CDXC:PhoneDialogs 2026-12-25 DECISION:
 * User, asked about notices that left before their button could be pressed, "Do it": a notice with a button stays long enough to read and press it (about 8 seconds, or until it is used or closed), and a new notice never takes it away unseen. A new notice stands above the ones whose button is still unused, which keep their place under the finger; one without a button is still replaced by the next.
 *
 * CDXC:PhoneDialogs 2026-12-25 WHY: two with a button at most (`staysUnderNext`). Six quick Inbox answers put six on screen, over half the list and the rows wanted next, so a third takes the oldest away.
 */
let stack: readonly ShownNotice[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function setStack(next: readonly ShownNotice[]): void {
  stack = next;
  notify();
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toastStack(): readonly ShownNotice[] {
  return stack;
}

/** The notices that stay when the next one comes: the newest ones whose button is still unused, oldest first. */
export function staysUnderNext<Shown>(
  shown: readonly Shown[],
  hasButton: (shown: Shown) => boolean,
  nextHasButton: boolean,
): readonly Shown[] {
  const unused = shown.filter(hasButton);
  return unused.slice(Math.max(0, unused.length - MOST_WITH_BUTTON + (nextHasButton ? 1 : 0)));
}

export type ToastOptions = Partial<
  Pick<Notice, 'error' | 'title' | 'action' | 'lasting' | 'kind' | 'durationMs' | 'bottom'>
>;

/** Shows a notice; the answer is its id for `clearToast` and `replaceToastMessage`, 0 when there was nothing to say. */
export function showToast(message: string, { error = false, ...options }: ToastOptions = {}): number {
  if (message.length === 0) return 0;
  const id = nextId++;
  const notice: Notice = { ...options, id, message, error, announce: true };
  const stays = staysUnderNext(stack, (shown) => shown.notice.action !== undefined, options.action !== undefined);
  setStack([...stays, { notice, leaving: false, shownAt: null }]);
  return id;
}

/** Puts `message` in the notice `showToast` returned `id` for, if it still shows, without announcing it again. */
export function replaceToastMessage(id: number, message: string): void {
  if (message.length === 0) return;
  setStack(
    stack.map((shown) =>
      shown.notice.id === id && !shown.leaving
        ? { ...shown, notice: { ...shown.notice, message, announce: false } }
        : shown,
    ),
  );
}

/** Takes the notice `showToast` returned `id` for away, if it still shows. */
export function clearToast(id: number): void {
  if (!stack.some((shown) => shown.notice.id === id && !shown.leaving)) return;
  setStack(stack.map((shown) => (shown.notice.id === id ? { ...shown, leaving: true } : shown)));
}

/** It has faded out or was swiped away. */
export function toastGone(id: number): void {
  setStack(stack.filter((shown) => shown.notice.id !== id));
}

/** The strip a notice stands on, in window points: the room between its sides, and its foot's `y`. */
export type ToastStrip = { readonly left: number; readonly width: number; readonly foot: number };

/** The strips of the screens in view, the one shown last at the end. */
let strips: readonly { readonly key: string; readonly strip: ToastStrip }[] = [];

export function toastStrip(): ToastStrip | null {
  return strips.at(-1)?.strip ?? null;
}

export function setToastStrip(key: string, strip: ToastStrip | null): void {
  const known = strips.find((entry) => entry.key === key);
  if (strip === null) {
    if (known === undefined) return;
    strips = strips.filter((entry) => entry.key !== key);
  } else if (known === undefined) {
    strips = [...strips, { key, strip }];
  } else {
    const was = known.strip;
    if (was.left === strip.left && was.width === strip.width && was.foot === strip.foot) return;
    strips = strips.map((entry) => (entry.key === key ? { key, strip } : entry));
  }
  notify();
}
