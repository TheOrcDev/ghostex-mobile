/**
 * Run with `bun test src/remoteScreen/keyboard/KeyChordController.test.ts`.
 */

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toHaveLength(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const beforeEach: (body: () => void) => void;
declare const afterEach: (body: () => void) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: {
  useFakeTimers(): void;
  useRealTimers(): void;
  advanceTimersByTime(ms: number): void;
};

import {
  FN_TAP_FLASH_MS,
  KEY_REPEAT_DELAY_MS,
  KEY_REPEAT_INTERVAL_MS,
  KeyChordController,
  MODIFIER_LOCK_HOLD_MS,
  type AutoReleaseReason,
} from './KeyChordController';
import { buildVoxlHostCommandScript, parseVoxlKeyboardMessage, type KeyChordTransport } from './keyBridge';
import { applyShiftToKeysym, charKeysym, modifierAccessibilityName, modifiersForOs, XK } from './keysyms';
import {
  clearTouchPressGuard,
  consumeTouchPress,
  markTouchPressIn,
  scheduleTouchPressOutReset,
  type TouchPressGuardMap,
} from './touchPressGuard';

type RecordedEvent =
  | { op: 'keyboard'; open: boolean }
  | { op: 'down'; ks: number }
  | { op: 'up'; ks: number }
  | { op: 'releaseAll' }
  | { op: 'typeText'; text: string }
  | { op: 'armed'; keysyms: number[]; oneShot: number[] };

function createFakeTransport() {
  const events: RecordedEvent[] = [];
  const transport: KeyChordTransport = {
    setSoftKeyboardOpen: (open) => events.push({ op: 'keyboard', open }),
    sendKeyDown: (ks) => events.push({ op: 'down', ks }),
    sendKeyUp: (ks) => events.push({ op: 'up', ks }),
    sendReleaseAll: () => events.push({ op: 'releaseAll' }),
    sendTypeText: (text) => events.push({ op: 'typeText', text }),
    setArmedModifiers: (keysyms, oneShot) => events.push({ op: 'armed', keysyms: [...keysyms], oneShot: [...oneShot] }),
  };
  return { events, transport };
}

function keyEvents(events: RecordedEvent[]) {
  return events.filter((e) => e.op === 'down' || e.op === 'up' || e.op === 'releaseAll' || e.op === 'typeText');
}

describe('KeyChordController', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('lazy dispatch: tapping ⌘ arms 1× blue without sending keyDown until the next key', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    ctrl.modifierPressIn('meta');
    expect(keyEvents(events)).toEqual([]);
    ctrl.modifierPressOut('meta');

    // Still nothing sent to the remote host (bare Win/Alt must never fire alone).
    expect(keyEvents(events)).toEqual([]);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('oneShot');
    expect(ctrl.getSnapshot().stillHeld).toEqual([{ modifier: 'meta', state: 'oneShot', label: '⌘', tag: '1×' }]);

    // Next key ('c' from software keyboard) sends ⌘ down, c down/up, ⌘ up and clears 1×.
    ctrl.handleSoftKey(charKeysym('c'), 'c');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.SuperL },
      { op: 'down', ks: charKeysym('c') },
      { op: 'up', ks: charKeysym('c') },
      { op: 'up', ks: XK.SuperL },
    ]);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('neutral');
    expect(ctrl.getSnapshot().stillHeld).toEqual([]);
  });

  test('second tap on 1× modifier cancels it without sending any key', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    ctrl.modifierPressIn('alt');
    ctrl.modifierPressOut('alt');
    expect(ctrl.getSnapshot().modifiers.alt).toBe('oneShot');

    ctrl.modifierPressIn('alt');
    ctrl.modifierPressOut('alt');
    expect(ctrl.getSnapshot().modifiers.alt).toBe('neutral');
    expect(keyEvents(events)).toEqual([]);
  });

  test('hold 450 ms without pressing another key locks (LOCK purple) until tapped again', () => {
    const { events, transport } = createFakeTransport();
    let lockHaptics = 0;
    const ctrl = new KeyChordController({
      transport,
      os: 'macos',
      haptics: {
        click: () => undefined,
        lock: () => {
          lockHaptics++;
        },
      },
    });

    ctrl.modifierPressIn('shift');
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS);
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');
    expect(lockHaptics).toBe(1);
    expect(keyEvents(events)).toEqual([]);

    ctrl.modifierPressOut('shift');
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');

    // Two keys pressed while Shift is LOCK: Shift goes down once and stays down across both.
    ctrl.keyPressIn(XK.Right);
    ctrl.keyPressOut(XK.Right);
    ctrl.keyPressIn(XK.Right);
    ctrl.keyPressOut(XK.Right);
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.ShiftL },
      { op: 'down', ks: XK.Right },
      { op: 'up', ks: XK.Right },
      { op: 'down', ks: XK.Right },
      { op: 'up', ks: XK.Right },
    ]);
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');

    // Tapping Shift again unlocks and sends keyUp.
    ctrl.modifierPressIn('shift');
    ctrl.modifierPressOut('shift');
    expect(ctrl.getSnapshot().modifiers.shift).toBe('neutral');
    expect(keyEvents(events).at(-1)).toEqual({ op: 'up', ks: XK.ShiftL });
  });

  test('app switcher walkthrough: hold ⌘, tap Tab 3 times, lift -> ⌘ stays HELD and releases cleanly', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    ctrl.modifierPressIn('meta');
    jest.advanceTimersByTime(150);

    // Tap Tab #1 -> ⌘ immediately becomes HELD (amber), lock timer cancelled, SuperL down once.
    ctrl.keyPressIn(XK.Tab);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('held');
    expect(ctrl.getSnapshot().pressedKeysyms).toEqual([XK.Tab]);
    expect(ctrl.getSnapshot().hint).toBe('Keep ⌘ under one finger, tap Tab with another.');
    ctrl.keyPressOut(XK.Tab);

    // Advance past 450 ms while still holding ⌘: must remain HELD, NOT flip to LOCK.
    jest.advanceTimersByTime(400);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('held');

    // Tap Tab #2 & #3
    ctrl.keyPressIn(XK.Tab);
    ctrl.keyPressOut(XK.Tab);
    ctrl.keyPressIn(XK.Tab);
    ctrl.keyPressOut(XK.Tab);

    // Lift ⌘ -> SuperL released, nothing stays held.
    ctrl.modifierPressOut('meta');
    expect(ctrl.getSnapshot().modifiers.meta).toBe('neutral');
    expect(ctrl.getSnapshot().hasActiveKeys).toBe(false);

    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.SuperL },
      { op: 'down', ks: XK.Tab },
      { op: 'up', ks: XK.Tab },
      { op: 'down', ks: XK.Tab },
      { op: 'up', ks: XK.Tab },
      { op: 'down', ks: XK.Tab },
      { op: 'up', ks: XK.Tab },
      { op: 'up', ks: XK.SuperL },
    ]);
  });

  test('holding modifier past 450 ms and THEN tapping Tab before lifting still decides HELD on lift', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    ctrl.modifierPressIn('meta');
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS + 50);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('locked');

    // Still holding the finger down while pressing Tab -> switches to HELD so lift releases cleanly.
    ctrl.keyPressIn(XK.Tab);
    ctrl.keyPressOut(XK.Tab);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('held');

    ctrl.modifierPressOut('meta');
    expect(ctrl.getSnapshot().modifiers.meta).toBe('neutral');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.SuperL },
      { op: 'down', ks: XK.Tab },
      { op: 'up', ks: XK.Tab },
      { op: 'up', ks: XK.SuperL },
    ]);
  });

  test('pointer click & drag integration: 1× Shift+click and HELD Option+drag', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    // 1× Shift + pointer click -> host presses Shift before click and releases after.
    ctrl.modifierPressIn('shift');
    ctrl.modifierPressOut('shift');
    expect(events.at(-1)).toEqual({ op: 'armed', keysyms: [XK.ShiftL], oneShot: [XK.ShiftL] });

    ctrl.handleHostEvent({ t: 'modifierUsed', by: 'pointer', keysyms: [XK.ShiftL] });
    ctrl.handleHostEvent({ t: 'oneShotConsumed', by: 'pointer', keysyms: [XK.ShiftL] });
    expect(ctrl.getSnapshot().modifiers.shift).toBe('neutral');

    // HELD Option + pointer drag -> Option flips to HELD while finger is down, releases on lift.
    ctrl.modifierPressIn('alt');
    ctrl.handleHostEvent({ t: 'modifierUsed', by: 'pointer', keysyms: [XK.AltL] });
    expect(ctrl.getSnapshot().modifiers.alt).toBe('held');
    ctrl.modifierPressOut('alt');
    expect(ctrl.getSnapshot().modifiers.alt).toBe('neutral');
    expect(keyEvents(events)).toEqual([{ op: 'up', ks: XK.AltL }]);
  });

  test('dangerous shortcuts ask via modal, Cancel sends nothing and clears modifiers, ⌘W asks once per session', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    // ⌘ (1×) + software keyboard 'q' -> Quit confirmation
    ctrl.modifierPressIn('meta');
    ctrl.modifierPressOut('meta');
    ctrl.handleSoftKey(charKeysym('q'), 'q');
    expect(ctrl.getSnapshot().pendingConfirm?.spec.kind).toBe('quit');
    expect(keyEvents(events)).toEqual([]);

    // Cancel sends nothing and releases ⌘.
    ctrl.cancelPendingShortcut();
    expect(ctrl.getSnapshot().pendingConfirm).toBeNull();
    expect(ctrl.getSnapshot().modifiers.meta).toBe('neutral');
    expect(keyEvents(events)).toEqual([]);

    // ⌘W asks the first time, then goes straight through on subsequent presses.
    ctrl.triggerDangerousAction('closeWindow');
    expect(ctrl.getSnapshot().pendingConfirm?.spec.kind).toBe('closeWindow');
    expect(keyEvents(events)).toEqual([]);

    ctrl.confirmPendingShortcut();
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.SuperL },
      { op: 'down', ks: charKeysym('w') },
      { op: 'up', ks: charKeysym('w') },
      { op: 'up', ks: XK.SuperL },
    ]);

    // Second ⌘W via armed ⌘ + 'w' skips modal and sends straight through!
    events.length = 0;
    ctrl.modifierPressIn('meta');
    ctrl.modifierPressOut('meta');
    ctrl.handleSoftKey(charKeysym('w'), 'w');
    expect(ctrl.getSnapshot().pendingConfirm).toBeNull();
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.SuperL },
      { op: 'down', ks: charKeysym('w') },
      { op: 'up', ks: charKeysym('w') },
      { op: 'up', ks: XK.SuperL },
    ]);

    // ⌥ + ⌘ + Esc -> Force Quit confirmation
    ctrl.modifierPressIn('alt');
    ctrl.modifierPressOut('alt');
    ctrl.modifierPressIn('meta');
    ctrl.modifierPressOut('meta');
    ctrl.keyPressIn(XK.Escape);
    expect(ctrl.getSnapshot().pendingConfirm?.spec.kind).toBe('forceQuit');
    ctrl.cancelPendingShortcut();

    // ⌃ + ⌘ + Q -> Lock confirmation
    ctrl.modifierPressIn('ctrl');
    ctrl.modifierPressOut('ctrl');
    ctrl.modifierPressIn('meta');
    ctrl.modifierPressOut('meta');
    ctrl.handleSoftKey(charKeysym('q'), 'q');
    expect(ctrl.getSnapshot().pendingConfirm?.spec.kind).toBe('lock');
  });

  test('Windows/Linux dangerous shortcuts: Alt+F4 and Super+L', () => {
    const { transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'linux' });

    ctrl.modifierPressIn('alt');
    ctrl.modifierPressOut('alt');
    ctrl.keyPressIn(XK.F4);
    expect(ctrl.getSnapshot().pendingConfirm?.spec.kind).toBe('closeWindow');
    expect(ctrl.getSnapshot().pendingConfirm?.spec.keyCaps).toEqual(['Alt', 'F4']);
    ctrl.cancelPendingShortcut();

    ctrl.modifierPressIn('meta');
    ctrl.modifierPressOut('meta');
    ctrl.handleSoftKey(charKeysym('l'), 'l');
    expect(ctrl.getSnapshot().pendingConfirm?.spec.kind).toBe('lock');
    expect(ctrl.getSnapshot().pendingConfirm?.spec.keyCaps).toEqual(['Super', 'L']);
  });

  test('arrow repeat: fires immediately, then after 350 ms every 50 ms until pressOut', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    ctrl.keyPressIn(XK.Left, { repeatable: true });
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Left },
      { op: 'up', ks: XK.Left },
    ]);

    jest.advanceTimersByTime(KEY_REPEAT_DELAY_MS - 1);
    expect(keyEvents(events)).toHaveLength(2);

    jest.advanceTimersByTime(1 + KEY_REPEAT_INTERVAL_MS * 3);
    // Initial 1 + 3 repeats = 4 taps (8 down/up events).
    expect(keyEvents(events)).toHaveLength(8);

    ctrl.keyPressOut(XK.Left);
    jest.advanceTimersByTime(500);
    expect(keyEvents(events)).toHaveLength(8);
  });

  test('Turkish & Unicode keysyms, NFC normalization, and Shift preservation (⇧⌘Z Redo)', () => {
    // Turkish characters map to Latin-1 or 0x01000000 + codepoint.
    expect(charKeysym('ç')).toBe(0x00e7);
    expect(charKeysym('ö')).toBe(0x00f6);
    expect(charKeysym('ü')).toBe(0x00fc);
    expect(charKeysym('ş')).toBe(0x0100015f);
    expect(charKeysym('ğ')).toBe(0x0100011f);
    expect(charKeysym('ı')).toBe(0x01000131);
    expect(charKeysym('İ')).toBe(0x01000130);
    // NFD decomposed 's' + combining cedilla normalizes to NFC 'ş'.
    expect(charKeysym('s\u0327')).toBe(0x0100015f);

    // Shift + lowercase letter -> uppercase so macOS/Win/Linux keep Shift intact.
    expect(applyShiftToKeysym(charKeysym('z'), true)).toBe(charKeysym('Z'));
    expect(applyShiftToKeysym(charKeysym('i'), true)).toBe(charKeysym('I'));
    expect(applyShiftToKeysym(charKeysym('ş'), false)).toBe(charKeysym('Ş'));

    // ⇧ (1×) + ⌘Z button sends ⇧⌘Z (uppercase Z) for Redo on macOS!
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });
    ctrl.modifierPressIn('shift');
    ctrl.modifierPressOut('shift');
    ctrl.triggerQuickShortcut('meta', charKeysym('z'));
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.ShiftL },
      { op: 'down', ks: XK.SuperL },
      { op: 'down', ks: charKeysym('Z') },
      { op: 'up', ks: charKeysym('Z') },
      { op: 'up', ks: XK.SuperL },
      { op: 'up', ks: XK.ShiftL },
    ]);
  });

  test('auto release on rotate/background/disconnect/display/cannotControl notifies only when keys were held', () => {
    const { events, transport } = createFakeTransport();
    const reasons: AutoReleaseReason[] = [];
    const ctrl = new KeyChordController({
      transport,
      os: 'macos',
      onAutoReleased: (reason) => reasons.push(reason),
    });

    // Nothing held -> no banner notification.
    expect(ctrl.releaseAll('rotate')).toBe(false);
    expect(reasons).toEqual([]);

    // Lock ⌘ and rotate -> releases everything and notifies.
    ctrl.modifierPressIn('meta');
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS);
    ctrl.modifierPressOut('meta');
    expect(ctrl.releaseAll('rotate')).toBe(true);
    expect(reasons).toEqual(['rotate']);
    expect(ctrl.getSnapshot().hasActiveKeys).toBe(false);
    expect(keyEvents(events).at(-1)).toEqual({ op: 'releaseAll' });
  });

  test('keyBridge helpers encode commands and parse additive messages safely', () => {
    expect(buildVoxlHostCommandScript({ t: 'keyboard', open: true })).toBe(
      'window.voxlHost&&window.voxlHost({"t":"keyboard","open":true});true;',
    );
    expect(
      parseVoxlKeyboardMessage(
        JSON.stringify({
          t: 'state',
          connected: true,
          os: 'macos',
          readOnly: false,
          capabilities: ['keyboardBridgeV1'],
        }),
      ),
    ).toEqual({
      t: 'state',
      connected: true,
      os: 'macos',
      readOnly: false,
      keyboardOpen: undefined,
      capabilities: ['keyboardBridgeV1'],
    });
    expect(parseVoxlKeyboardMessage(JSON.stringify({ type: 'voxl-haptic', style: 'light' }))).toBeNull();
    expect(parseVoxlKeyboardMessage('not json')).toBeNull();
  });

  test('macOS fn / Globe is an immediate real key: press down = down, lift = up, no 1× or LOCK, HELD on chord, visible flash', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    expect(modifiersForOs('macos')).toEqual(['fn', 'ctrl', 'alt', 'meta', 'shift']);
    expect(modifiersForOs('windows')).toEqual(['ctrl', 'alt', 'meta', 'shift']);
    expect(modifiersForOs('linux')).toEqual(['ctrl', 'alt', 'meta', 'shift']);
    expect(modifierAccessibilityName('fn', 'macos')).toBe('Globe (fn)');

    // 1. Single tap sends fn down on pressIn and fn up immediately on pressOut (starts/stops Raycast dictation).
    ctrl.modifierPressIn('fn');
    expect(keyEvents(events)).toEqual([{ op: 'down', ks: XK.Fn }]);
    expect(ctrl.getSnapshot().modifiers.fn).toBe('pressed');
    jest.advanceTimersByTime(30);
    ctrl.modifierPressOut('fn');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
    ]);
    // Short tap stays visibly lit briefly, is NOT armed/held, and next letter is a plain letter.
    expect(ctrl.getSnapshot().modifiers.fn).toBe('pressed');
    expect(ctrl.getSnapshot().stillHeld).toEqual([]);
    expect(ctrl.getSnapshot().hasActiveKeys).toBe(false);
    ctrl.handleSoftKey(charKeysym('a'), 'a');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
      { op: 'down', ks: charKeysym('a') },
      { op: 'up', ks: charKeysym('a') },
    ]);
    jest.advanceTimersByTime(FN_TAP_FLASH_MS);
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');

    // 2. Two taps send two real presses with zero waiting window and no synthetic double-tap.
    events.length = 0;
    ctrl.modifierPressIn('fn');
    jest.advanceTimersByTime(35);
    ctrl.modifierPressOut('fn');
    jest.advanceTimersByTime(60);
    ctrl.modifierPressIn('fn');
    jest.advanceTimersByTime(35);
    ctrl.modifierPressOut('fn');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
    ]);

    // 3. Long hold (push-to-talk) never LOCKs at 450 ms and ends the instant the finger lifts.
    events.length = 0;
    ctrl.modifierPressIn('fn');
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS + 1500);
    expect(ctrl.getSnapshot().modifiers.fn).toBe('pressed');
    expect(keyEvents(events)).toEqual([{ op: 'down', ks: XK.Fn }]);
    ctrl.modifierPressOut('fn');
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');
    expect(ctrl.getSnapshot().stillHeld).toEqual([]);
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
    ]);

    // 4. Hold fn + tap 'e' (fn+E) transitions to HELD amber without duplicate fn down and releases on lift.
    events.length = 0;
    ctrl.modifierPressIn('fn');
    jest.advanceTimersByTime(80);
    ctrl.handleSoftKey(charKeysym('e'), 'e');
    expect(ctrl.getSnapshot().modifiers.fn).toBe('held');
    ctrl.modifierPressOut('fn');
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'down', ks: charKeysym('e') },
      { op: 'up', ks: charKeysym('e') },
      { op: 'up', ks: XK.Fn },
    ]);

    // 5. releaseAll lifts a held fn cleanly.
    events.length = 0;
    ctrl.modifierPressIn('fn');
    expect(ctrl.releaseAll('rotate')).toBe(true);
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');
    expect(keyEvents(events)).toEqual([{ op: 'down', ks: XK.Fn }, { op: 'releaseAll' }]);
  });

  test('fn is ignored on Windows/Linux and released if OS switches away from macOS', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'windows' });

    ctrl.modifierPressIn('fn');
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS);
    ctrl.modifierPressOut('fn');
    expect(keyEvents(events)).toEqual([]);
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');

    // Hold fn on macOS, then switch OS to linux -> releases fn cleanly on host.
    ctrl.setOs('macos');
    ctrl.modifierPressIn('fn');
    expect(ctrl.getSnapshot().modifiers.fn).toBe('pressed');

    ctrl.setOs('linux');
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');
    expect(ctrl.getSnapshot().stillHeld).toEqual([]);
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
    ]);

    // Older Mac without remoteScreenFnKey hides fn and ignores fn presses cleanly.
    events.length = 0;
    expect(modifiersForOs('macos', false)).toEqual(['ctrl', 'alt', 'meta', 'shift']);
    ctrl.setOs('macos');
    ctrl.setFnKeySupported(false);
    expect(ctrl.getSnapshot().fnKeySupported).toBe(false);
    ctrl.modifierPressIn('fn');
    ctrl.modifierPressOut('fn');
    expect(keyEvents(events)).toEqual([]);
    ctrl.setFnKeySupported(true);
    expect(ctrl.getSnapshot().fnKeySupported).toBe(true);
  });

  test('releaseFingerDownInputs lifts held fn, regular keys, repeats, HELD mods, and lock timers while preserving LOCK and 1×', () => {
    const { events, transport } = createFakeTransport();
    const ctrl = new KeyChordController({ transport, os: 'macos' });

    // Set an intentional LOCK (⇧) and 1× (⌥) that must survive a Keys/ABC switch or hide.
    ctrl.modifierPressIn('shift');
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS);
    ctrl.modifierPressOut('shift');
    ctrl.modifierPressIn('alt');
    ctrl.modifierPressOut('alt');
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');
    expect(ctrl.getSnapshot().modifiers.alt).toBe('oneShot');

    // No finger currently down -> safe no-op, intentional LOCK and 1× stay intact.
    expect(ctrl.releaseFingerDownInputs()).toBe(false);
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');
    expect(ctrl.getSnapshot().modifiers.alt).toBe('oneShot');

    // Flow A: fn held under one finger when keyboard hides/disappears -> sends fn up, clears fingerDown so next tap works.
    events.length = 0;
    ctrl.modifierPressIn('fn');
    expect(keyEvents(events)).toEqual([{ op: 'down', ks: XK.Fn }]);
    expect(ctrl.releaseFingerDownInputs()).toBe(true);
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
    ]);
    expect(ctrl.getSnapshot().modifiers.fn).toBe('neutral');
    // Subsequent fn press is NOT ignored.
    ctrl.modifierPressIn('fn');
    ctrl.modifierPressOut('fn');
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
      { op: 'down', ks: XK.Fn },
      { op: 'up', ks: XK.Fn },
    ]);
    jest.advanceTimersByTime(FN_TAP_FLASH_MS);

    // Flow B: repeating BackSpace held on Keys page when switching Keys -> ABC -> repeat stops immediately.
    events.length = 0;
    ctrl.keyPressIn(XK.BackSpace, { repeatable: true });
    // Consumed 1× alt + initial BackSpace tap with locked shift down.
    const countBeforeSwitch = keyEvents(events).length;
    expect(ctrl.releaseFingerDownInputs()).toBe(true);
    jest.advanceTimersByTime(600);
    expect(keyEvents(events)).toHaveLength(countBeforeSwitch);
    // Intentional LOCK shift survives Keys -> ABC switch!
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');

    // Re-arm 1× alt and hold a non-repeating key (F5) + HELD ctrl chord when deck unmounts.
    events.length = 0;
    ctrl.modifierPressIn('ctrl');
    ctrl.keyPressIn(XK.F5);
    expect(ctrl.getSnapshot().modifiers.ctrl).toBe('held');
    expect(ctrl.releaseFingerDownInputs()).toBe(true);
    expect(ctrl.getSnapshot().modifiers.ctrl).toBe('neutral');
    expect(ctrl.getSnapshot().pressedKeysyms).toEqual([]);
    // Key up for F5 precedes modifier up for ctrl; intentional LOCK shift stays locked.
    expect(keyEvents(events)).toEqual([
      { op: 'down', ks: XK.ControlL },
      { op: 'down', ks: XK.F5 },
      { op: 'up', ks: XK.F5 },
      { op: 'up', ks: XK.ControlL },
    ]);
    expect(ctrl.getSnapshot().modifiers.shift).toBe('locked');

    // Briefly touched neutral meta (lock timer running, not lifted) -> releaseFingerDownInputs cancels timer without creating phantom 1×.
    ctrl.modifierPressIn('meta');
    expect(ctrl.releaseFingerDownInputs()).toBe(true);
    jest.advanceTimersByTime(MODIFIER_LOCK_HOLD_MS + 100);
    expect(ctrl.getSnapshot().modifiers.meta).toBe('neutral');
  });

  test('touchPressGuard resets after slide-off cancel without double-firing short or long taps', async () => {
    const map: TouchPressGuardMap = {};

    // 1. Short tap (< 130 ms): PressIn -> Press -> delayed PressOut -> no double fire.
    markTouchPressIn(map, 'fn');
    expect(consumeTouchPress(map, 'fn')).toBe(true);
    scheduleTouchPressOutReset(map, 'fn');
    await Promise.resolve();
    // Subsequent VoiceOver activation (onPress only) goes through.
    expect(consumeTouchPress(map, 'fn')).toBe(false);

    // 2. Long tap (>= 130 ms): PressIn -> PressOut -> synchronous Press -> no double fire.
    markTouchPressIn(map, 'fn');
    scheduleTouchPressOutReset(map, 'fn');
    expect(consumeTouchPress(map, 'fn')).toBe(true);
    await Promise.resolve();
    expect(consumeTouchPress(map, 'fn')).toBe(false);

    // 3. Slide-off cancel: PressIn -> PressOut (NO onPress) -> resets on microtask so next VoiceOver onPress is NOT swallowed.
    markTouchPressIn(map, 'fn');
    scheduleTouchPressOutReset(map, 'fn');
    await Promise.resolve();
    expect(consumeTouchPress(map, 'fn')).toBe(false);

    // 4. Rapid second touch before previous microtask does not get clobbered.
    markTouchPressIn(map, 'fn');
    scheduleTouchPressOutReset(map, 'fn');
    markTouchPressIn(map, 'fn');
    await Promise.resolve();
    expect(consumeTouchPress(map, 'fn')).toBe(true);

    // 5. Explicit clear removes all entries.
    markTouchPressIn(map, 'esc');
    clearTouchPressGuard(map);
    expect(consumeTouchPress(map, 'esc')).toBe(false);
  });
});
