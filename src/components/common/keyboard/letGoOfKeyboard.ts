/**
 * Closes the keyboard of the field being typed in, and waits until it is down, before the view that holds the field goes.
 *
 * CDXC:Mobile 2026-12-26 WHY:
 * On Android a field that unmounts while it has the keyboard asks to close it once its view is already gone, so the
 * keyboard stayed over the next screen with no field behind it and everything typed was lost. Letting go in the same
 * moment as the view goes is too late as well: Android may take the view first.
 */

import { Keyboard, Platform, TextInput } from 'react-native';

/** A hardware keyboard, or none up, is never told closed. */
const WAIT_MS = 600;

let chatBox: { sessionKey: string; field: ReturnType<typeof TextInput.State.currentlyFocusedInput> } | null = null;

/** This chat's message box got the focus. */
export function chatBoxFocused(sessionKey: string): void {
  chatBox = { sessionKey, field: TextInput.State.currentlyFocusedInput() };
}

/** Whether this chat's message box is the field being typed in, not another chat's or the next screen's. */
export function chatBoxHasKeyboard(sessionKey: string): boolean {
  const field = TextInput.State.currentlyFocusedInput();
  return field != null && chatBox?.sessionKey === sessionKey && chatBox.field === field;
}

export async function letGoOfKeyboard(): Promise<void> {
  const field = TextInput.State.currentlyFocusedInput();
  if (Platform.OS !== 'android' || field == null) return;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      subscription.remove();
      resolve();
    };
    const timer = setTimeout(done, WAIT_MS);
    const subscription = Keyboard.addListener('keyboardDidHide', done);
    TextInput.State.blurTextInput(field);
  });
}
