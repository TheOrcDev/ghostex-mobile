/**
 * Brings the keyboard to a field that takes the place of another screen's field which had it (a new chat's box after
 * its starting screen, `../firstMessage.ts`).
 *
 * CDXC:SessionChat 2026-12-26 WHY:
 * On Android the keyboard closes with the old field and must open again for this one. Its closing is often told after
 * this field has the focus, and Android now and then refuses the request that comes with the focus ("view is not
 * served"), which left the keyboard shut or up with no field behind it. So the request is repeated until the keyboard
 * has stayed up, and for the whole take-over the field gives up its focus only when the keyboard stays closed. Once it
 * has stayed up it is not asked for again: a person who closes it is not fought.
 */

import { codegenNativeCommands, Keyboard, Platform, type HostInstance, type TextInputInstance } from 'react-native';

/** How often the keyboard is looked at. */
const LOOK_MS = 200;
/** Up or closed for this long, it stays so. */
const STAYS_MS = 800;
/** It gets this long to come up before it is asked for again. */
const ASK_AGAIN_MS = 800;
/** How late the other field's closing can still be told. */
const TAKE_OVER_MS = 5_000;

type FieldCommands = { focus: (field: HostInstance) => void };
let commands: FieldCommands | undefined;

/** The field's own `focus()` does nothing while it has the focus; the command asks for the keyboard all the same. */
function askForKeyboard(field: HostInstance): void {
  commands ??= codegenNativeCommands<FieldCommands>({ supportedCommands: ['focus'] });
  commands.focus(field);
}

export type KeyboardTakeOver = {
  start: (field: () => TextInputInstance | null) => void;
  /** The keyboard was told closed: whether that belongs to the take-over, so the field keeps its focus. */
  closing: () => boolean;
  stop: () => void;
};

export function createKeyboardTakeOver(): KeyboardTakeOver {
  let timer: ReturnType<typeof setInterval> | undefined;
  let closedAt: number | null = null;
  const stop = (): void => {
    clearInterval(timer);
    timer = undefined;
  };
  return {
    stop,
    closing: () => {
      if (timer === undefined) return false;
      closedAt = Date.now();
      return true;
    },
    start: (field) => {
      stop();
      field()?.focus();
      if (Platform.OS !== 'android') return;
      const startedAt = Date.now();
      let askedAt = startedAt;
      let upSince: number | null = null;
      let stayedUp = false;
      closedAt = null;
      timer = setInterval(() => {
        const now = Date.now();
        const input = field();
        // The focus went elsewhere since: the keyboard is no longer this field's.
        if (input === null || (!input.isFocused() && now - startedAt > ASK_AGAIN_MS)) return stop();
        const over = now - startedAt >= TAKE_OVER_MS;
        if (Keyboard.isVisible()) {
          closedAt = null;
          upSince ??= now;
          stayedUp ||= now - upSince >= STAYS_MS;
          if (over) stop();
          return;
        }
        upSince = null;
        if (!stayedUp && !over) {
          if (now - askedAt < ASK_AGAIN_MS) return;
          askedAt = now;
          askForKeyboard(input);
        } else if (closedAt === null) {
          // Never up at all, as with a hardware keyboard: the field keeps its focus.
          stop();
        } else if (now - closedAt >= STAYS_MS) {
          stop();
          input.blur();
        }
      }, LOOK_MS);
    },
  };
}
