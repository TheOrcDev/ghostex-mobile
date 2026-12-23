/**
 * X11 keysyms, remote-OS key labels, and dangerous shortcut matching shared across
 * the phone remote-screen keyboard.
 * Keysym values mirror `voxl-server-0.4.0/src/{mac,win,}/input.rs` and
 * `apps/desktop/src/app/window/remote_screen/screen_keys.rs`.
 */

import { RemoteScreenKeyboardCopy } from '../../copy/remoteScreen';

export type RemoteHostOs = 'macos' | 'windows' | 'linux';

export type ModifierId = 'fn' | 'ctrl' | 'alt' | 'meta' | 'shift';

export const MODIFIER_ORDER: readonly ModifierId[] = ['fn', 'ctrl', 'alt', 'meta', 'shift'];

/** Modifier keys displayed on screen for the connected computer's OS (`fn` is macOS-only and gated on `fnKeySupported`). */
export function modifiersForOs(os: RemoteHostOs, fnKeySupported = true): readonly ModifierId[] {
  return os === 'macos' && fnKeySupported ? ['fn', 'ctrl', 'alt', 'meta', 'shift'] : ['ctrl', 'alt', 'meta', 'shift'];
}

/** X11 keysyms sent over the voxl wire protocol (`k,<keysym>,<down>`). */
export const XK = {
  // Modifiers
  /** X.Org XF86XK_Fn (`_EVDEVK(0x1d0)`): macOS kVK_Function (63) + kCGEventFlagMaskSecondaryFn. */
  Fn: 0x100811d0,
  ShiftL: 0xffe1,
  ShiftR: 0xffe2,
  ControlL: 0xffe3,
  ControlR: 0xffe4,
  AltL: 0xffe9,
  AltR: 0xffea,
  AltGr: 0xfe03,
  SuperL: 0xffeb,
  SuperR: 0xffec,

  // Control & editing
  BackSpace: 0xff08,
  Tab: 0xff09,
  Return: 0xff0d,
  Escape: 0xff1b,
  Delete: 0xffff,
  Space: 0x0020,

  // Navigation
  Home: 0xff50,
  Left: 0xff51,
  Up: 0xff52,
  Right: 0xff53,
  Down: 0xff54,
  PageUp: 0xff55,
  PageDown: 0xff56,
  End: 0xff57,
  Insert: 0xff63,

  // Function keys F1..F12
  F1: 0xffbe,
  F2: 0xffbf,
  F3: 0xffc0,
  F4: 0xffc1,
  F5: 0xffc2,
  F6: 0xffc3,
  F7: 0xffc4,
  F8: 0xffc5,
  F9: 0xffc6,
  F10: 0xffc7,
  F11: 0xffc8,
  F12: 0xffc9,
} as const;

export const MODIFIER_KEYSYMS: Readonly<Record<ModifierId, number>> = {
  fn: XK.Fn,
  ctrl: XK.ControlL,
  alt: XK.AltL,
  meta: XK.SuperL,
  shift: XK.ShiftL,
};

export function modifierIdFromKeysym(keysym: number): ModifierId | null {
  switch (keysym) {
    case XK.Fn:
      return 'fn';
    case XK.ControlL:
    case XK.ControlR:
      return 'ctrl';
    case XK.AltL:
    case XK.AltR:
    case XK.AltGr:
      return 'alt';
    case XK.SuperL:
    case XK.SuperR:
      return 'meta';
    case XK.ShiftL:
    case XK.ShiftR:
      return 'shift';
    default:
      return null;
  }
}

export function normalizeRemoteOs(raw: string | null | undefined, fallback: RemoteHostOs = 'macos'): RemoteHostOs {
  const value = (raw ?? '').trim().toLowerCase();
  if (value === 'macos' || value === 'darwin' || value === 'mac') return 'macos';
  if (value === 'windows' || value === 'win32' || value === 'win') return 'windows';
  if (value === 'linux' || value === 'x11' || value === 'wayland') return 'linux';
  return fallback;
}

export function modifierLabel(modifier: ModifierId, os: RemoteHostOs): string {
  if (modifier === 'fn') return 'fn';
  if (os === 'macos') {
    switch (modifier) {
      case 'ctrl':
        return '⌃';
      case 'alt':
        return '⌥';
      case 'meta':
        return '⌘';
      case 'shift':
        return '⇧';
    }
  }
  switch (modifier) {
    case 'ctrl':
      return 'Ctrl';
    case 'alt':
      return 'Alt';
    case 'meta':
      return os === 'windows' ? 'Win' : 'Super';
    case 'shift':
      return 'Shift';
  }
}

export function modifierAccessibilityName(modifier: ModifierId, os: RemoteHostOs): string {
  if (modifier === 'fn') return RemoteScreenKeyboardCopy.modFn;
  if (os === 'macos') {
    switch (modifier) {
      case 'ctrl':
        return RemoteScreenKeyboardCopy.modControl;
      case 'alt':
        return RemoteScreenKeyboardCopy.modOption;
      case 'meta':
        return RemoteScreenKeyboardCopy.modCommand;
      case 'shift':
        return RemoteScreenKeyboardCopy.modShift;
    }
  }
  switch (modifier) {
    case 'ctrl':
      return RemoteScreenKeyboardCopy.modControl;
    case 'alt':
      return RemoteScreenKeyboardCopy.modAlt;
    case 'meta':
      return os === 'windows' ? RemoteScreenKeyboardCopy.modWindows : RemoteScreenKeyboardCopy.modSuper;
    case 'shift':
      return RemoteScreenKeyboardCopy.modShift;
  }
}

/** Primary shortcut modifier for Copy/Paste/Undo/Select All/Save on `os`. */
export function primaryShortcutModifier(os: RemoteHostOs): ModifierId {
  return os === 'macos' ? 'meta' : 'ctrl';
}

/**
 * Converts a single character (NFC normalized) or Unicode code point to an X11 keysym:
 * Latin-1 directly, all other Unicode characters (including Turkish ş/ğ/ı/İ) as `0x01000000 + codePoint`.
 */
export function charKeysym(input: string | number): number {
  if (typeof input === 'number') {
    if ((input >= 0x20 && input <= 0x7e) || (input >= 0xa0 && input <= 0xff)) return input;
    if (input > 0xff) return 0x01000000 + input;
    return 0;
  }
  if (input === '\n' || input === '\r') return XK.Return;
  if (input === '\t') return XK.Tab;
  const normalized = input.normalize('NFC');
  const cp = normalized.codePointAt(0);
  if (cp === undefined) return 0;
  return charKeysym(cp);
}

/** Inverse of `charKeysym` for printable characters; returns `null` for non-character/named keysyms. */
export function keysymToChar(keysym: number): string | null {
  if ((keysym >= 0x20 && keysym <= 0x7e) || (keysym >= 0xa0 && keysym <= 0xff)) {
    return String.fromCodePoint(keysym);
  }
  if (keysym >= 0x01000000 && keysym <= 0x0110ffff) {
    const cp = keysym - 0x01000000;
    if (cp >= 0x20 && cp <= 0x10ffff) return String.fromCodePoint(cp);
  }
  return null;
}

/**
 * When Shift is held via the on-screen key strip and a lowercase character is typed,
 * the remote input injectors (`src/mac/input.rs`, `src/win/input.rs`, `src/input.rs`)
 * let the keysym's character case decide Shift. Uppercasing the keysym preserves both
 * `Shift + letter` typing and `Shift + Cmd/Ctrl + letter` shortcuts (such as `⇧⌘Z` Redo)
 * across macOS, Windows, and Linux — including under Turkish layouts.
 */
export function applyShiftToKeysym(keysym: number, hasShortcutModifier: boolean): number {
  const ch = keysymToChar(keysym);
  if (ch === null) return keysym;
  if (hasShortcutModifier) {
    // Keep shortcut letters ASCII uppercase (e.g. `⇧⌘I` stays `'I'`, not `'İ'`).
    if (keysym >= 0x61 && keysym <= 0x7a) return keysym - 0x20;
    return keysym;
  }
  const upper = ch.toUpperCase();
  if (upper === ch || [...upper].length !== 1) return keysym;
  return charKeysym(upper);
}

export type DangerousShortcutKind = 'quit' | 'closeWindow' | 'forceQuit' | 'logOut' | 'lock' | 'lockAndEnd';

export type DangerousShortcutSpec = {
  kind: DangerousShortcutKind;
  /** Key caps rendered in the confirm modal (empty for `lockAndEnd`). */
  keyCaps: readonly string[];
  /** Keysyms executed when the user confirms (empty for `lockAndEnd`, which calls the server API). */
  keysyms: readonly number[];
  /** True only for `⌘W`, which asks once per session. */
  askOncePerSession: boolean;
};

/**
 * Recognises dangerous shortcuts regardless of how they were pressed
 * on screen (key strip, special keys panel, or armed modifier + software keyboard letter).
 */
export function matchDangerousShortcut(
  os: RemoteHostOs,
  modifiers: ReadonlySet<ModifierId>,
  keysym: number,
): DangerousShortcutSpec | null {
  const hasCtrl = modifiers.has('ctrl');
  const hasAlt = modifiers.has('alt');
  const hasMeta = modifiers.has('meta');
  const hasShift = modifiers.has('shift');

  const ch = keysymToChar(keysym);
  const lower = ch !== null ? ch.toLowerCase() : null;

  if (os === 'macos') {
    // ⌘Q — Quit frontmost app
    if (hasMeta && !hasCtrl && !hasAlt && !hasShift && lower === 'q') {
      return {
        kind: 'quit',
        keyCaps: ['⌘', 'Q'],
        keysyms: [XK.SuperL, charKeysym('q')],
        askOncePerSession: false,
      };
    }
    // ⇧⌘Q — Log out; with ⌥ it logs out at once, without the Mac's own question
    if (hasMeta && hasShift && !hasCtrl && lower === 'q') {
      return {
        kind: 'logOut',
        keyCaps: hasAlt ? ['⌥', '⇧', '⌘', 'Q'] : ['⇧', '⌘', 'Q'],
        keysyms: hasAlt ? [XK.AltL, XK.ShiftL, XK.SuperL, charKeysym('Q')] : [XK.ShiftL, XK.SuperL, charKeysym('Q')],
        askOncePerSession: false,
      };
    }
    // ⌘W — Close window / tab (asks once per session)
    if (hasMeta && !hasCtrl && !hasAlt && !hasShift && lower === 'w') {
      return {
        kind: 'closeWindow',
        keyCaps: ['⌘', 'W'],
        keysyms: [XK.SuperL, charKeysym('w')],
        askOncePerSession: true,
      };
    }
    // ⌥⌘Esc — Open Force Quit
    if (hasMeta && hasAlt && !hasCtrl && keysym === XK.Escape) {
      return {
        kind: 'forceQuit',
        keyCaps: ['⌥', '⌘', 'Esc'],
        keysyms: [XK.AltL, XK.SuperL, XK.Escape],
        askOncePerSession: false,
      };
    }
    // ⌃⌘Q — Lock screen
    if (hasCtrl && hasMeta && !hasAlt && !hasShift && lower === 'q') {
      return {
        kind: 'lock',
        keyCaps: ['⌃', '⌘', 'Q'],
        keysyms: [XK.ControlL, XK.SuperL, charKeysym('q')],
        askOncePerSession: false,
      };
    }
    return null;
  }

  // Windows & Linux: Alt+F4 — Close window
  if (hasAlt && !hasCtrl && !hasMeta && keysym === XK.F4) {
    return {
      kind: 'closeWindow',
      keyCaps: ['Alt', 'F4'],
      keysyms: [XK.AltL, XK.F4],
      askOncePerSession: false,
    };
  }
  // Linux / Windows: Super+L / Win+L — Lock screen
  if (hasMeta && !hasCtrl && !hasAlt && !hasShift && lower === 'l') {
    return {
      kind: 'lock',
      keyCaps: [os === 'windows' ? 'Win' : 'Super', 'L'],
      keysyms: [XK.SuperL, charKeysym('l')],
      askOncePerSession: false,
    };
  }
  return null;
}

/** Explicit dangerous-shortcut specs for buttons/menus. */
export function dangerousShortcutForAction(kind: DangerousShortcutKind, os: RemoteHostOs): DangerousShortcutSpec {
  switch (kind) {
    case 'quit':
      return {
        kind: 'quit',
        keyCaps: ['⌘', 'Q'],
        keysyms: [XK.SuperL, charKeysym('q')],
        askOncePerSession: false,
      };
    case 'closeWindow':
      return os === 'macos'
        ? {
            kind: 'closeWindow',
            keyCaps: ['⌘', 'W'],
            keysyms: [XK.SuperL, charKeysym('w')],
            askOncePerSession: true,
          }
        : {
            kind: 'closeWindow',
            keyCaps: ['Alt', 'F4'],
            keysyms: [XK.AltL, XK.F4],
            askOncePerSession: false,
          };
    case 'forceQuit':
      return {
        kind: 'forceQuit',
        keyCaps: ['⌥', '⌘', 'Esc'],
        keysyms: [XK.AltL, XK.SuperL, XK.Escape],
        askOncePerSession: false,
      };
    case 'logOut':
      return {
        kind: 'logOut',
        keyCaps: ['⇧', '⌘', 'Q'],
        keysyms: [XK.ShiftL, XK.SuperL, charKeysym('Q')],
        askOncePerSession: false,
      };
    case 'lock':
      return os === 'macos'
        ? {
            kind: 'lock',
            keyCaps: ['⌃', '⌘', 'Q'],
            keysyms: [XK.ControlL, XK.SuperL, charKeysym('q')],
            askOncePerSession: false,
          }
        : {
            kind: 'lock',
            keyCaps: [os === 'windows' ? 'Win' : 'Super', 'L'],
            keysyms: [XK.SuperL, charKeysym('l')],
            askOncePerSession: false,
          };
    case 'lockAndEnd':
      return {
        kind: 'lockAndEnd',
        keyCaps: [],
        keysyms: [],
        askOncePerSession: false,
      };
  }
}

export type QuickShortcutAction = 'copy' | 'paste' | 'undo' | 'cut' | 'selectAll' | 'save';

export type QuickShortcutDef = {
  id: QuickShortcutAction;
  /** Short keycap label shown in KeyboardAccessory / SpecialKeysDeck. */
  label: string;
  accessibilityLabel: string;
  modifier: ModifierId;
  keyChar: string;
  keysym: number;
};

export function quickShortcutsForOs(os: RemoteHostOs): Record<QuickShortcutAction, QuickShortcutDef> {
  const mac = os === 'macos';
  const mod = primaryShortcutModifier(os);
  return {
    copy: {
      id: 'copy',
      label: mac ? '⌘C' : RemoteScreenKeyboardCopy.shortcutCopy,
      accessibilityLabel: RemoteScreenKeyboardCopy.shortcutCopy,
      modifier: mod,
      keyChar: 'c',
      keysym: charKeysym('c'),
    },
    paste: {
      id: 'paste',
      label: mac ? '⌘V' : RemoteScreenKeyboardCopy.shortcutPaste,
      accessibilityLabel: RemoteScreenKeyboardCopy.shortcutPaste,
      modifier: mod,
      keyChar: 'v',
      keysym: charKeysym('v'),
    },
    undo: {
      id: 'undo',
      label: mac ? '⌘Z' : RemoteScreenKeyboardCopy.shortcutUndo,
      accessibilityLabel: RemoteScreenKeyboardCopy.shortcutUndo,
      modifier: mod,
      keyChar: 'z',
      keysym: charKeysym('z'),
    },
    cut: {
      id: 'cut',
      label: mac ? '⌘X' : RemoteScreenKeyboardCopy.shortcutCut,
      accessibilityLabel: RemoteScreenKeyboardCopy.shortcutCut,
      modifier: mod,
      keyChar: 'x',
      keysym: charKeysym('x'),
    },
    selectAll: {
      id: 'selectAll',
      label: mac ? '⌘A' : RemoteScreenKeyboardCopy.shortcutAll,
      accessibilityLabel: RemoteScreenKeyboardCopy.shortcutSelectAll,
      modifier: mod,
      keyChar: 'a',
      keysym: charKeysym('a'),
    },
    save: {
      id: 'save',
      label: mac ? '⌘S' : RemoteScreenKeyboardCopy.shortcutSave,
      accessibilityLabel: RemoteScreenKeyboardCopy.shortcutSave,
      modifier: mod,
      keyChar: 's',
      keysym: charKeysym('s'),
    },
  };
}
