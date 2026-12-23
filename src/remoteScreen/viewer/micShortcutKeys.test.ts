/**
 * Run with `bun test src/remoteScreen/viewer/micShortcutKeys.test.ts`.
 */

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

import { XK, charKeysym } from '../keyboard/keysyms';
import { micShortcutKeyToKeysym, resolveMicShortcutKeysyms } from './types';

describe('micShortcutKeyToKeysym and resolveMicShortcutKeysyms', () => {
  test('maps left and right modifier badges to their distinct X11 keysyms', () => {
    expect(micShortcutKeyToKeysym('⌘')).toBe(XK.SuperL);
    expect(micShortcutKeyToKeysym('Right ⌘')).toBe(XK.SuperR);
    expect(micShortcutKeyToKeysym('⌃')).toBe(XK.ControlL);
    expect(micShortcutKeyToKeysym('Right ⌃')).toBe(XK.ControlR);
    expect(micShortcutKeyToKeysym('⌥')).toBe(XK.AltL);
    expect(micShortcutKeyToKeysym('Right ⌥')).toBe(XK.AltR);
    expect(micShortcutKeyToKeysym('⇧')).toBe(XK.ShiftL);
    expect(micShortcutKeyToKeysym('Right ⇧')).toBe(XK.ShiftR);
    expect(micShortcutKeyToKeysym('fn')).toBe(XK.Fn);
  });

  test('resolves complete shortcuts and aborts completely if any key is unknown', () => {
    expect(resolveMicShortcutKeysyms(['Right ⌘', 'Right ⌘'])).toEqual([XK.SuperR, XK.SuperR]);
    expect(resolveMicShortcutKeysyms(['fn', 'F'])).toEqual([XK.Fn, charKeysym('f')]);
    expect(resolveMicShortcutKeysyms(['⌘', 'F5'])).toEqual([XK.SuperL, XK.F5]);
    expect(resolveMicShortcutKeysyms([])).toBeNull();
    expect(resolveMicShortcutKeysyms(['UnknownMod', 'F'])).toBeNull();
    expect(resolveMicShortcutKeysyms(['⌃', 'UnknownKey'])).toBeNull();
  });
});
