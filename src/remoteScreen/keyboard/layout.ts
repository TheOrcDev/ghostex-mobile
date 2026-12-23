/**
 * Shared geometry helpers for the Remote screen keyboard strip (`KeyboardAccessory`), the
 * keyboard-sized keys page (`SpecialKeysDeck`), and the landscape zoomed typing strip above them.
 *
 * Keeping the dock height calculation in one module guarantees that switching between the phone's
 * system keyboard (`ABC`) and the keys page (`Keys`) keeps the key strip, the portrait slim
 * trackpad, and the landscape zoomed picture at the exact same pixel with zero jump.
 */

import type { KeyboardFrame } from '../../components/common/keyboard/keyboardTop';
import type { PictureFrame, RemoteScreenLayoutMetrics } from '../ui/theme';

export const KEYBOARD_KEY_HEIGHT = 40;
export const KEYBOARD_ROW_GAP = 7;
export const KEYBOARD_KEY_GAP = 6;
export const KEYBOARD_PAD_V = 8;

/** Two 40 pt rows + 7 pt row gap + 16 pt vertical padding. */
export const PORTRAIT_ACCESSORY_HEIGHT = KEYBOARD_KEY_HEIGHT * 2 + KEYBOARD_ROW_GAP + KEYBOARD_PAD_V * 2;
/** One 40 pt row + 16 pt vertical padding. */
export const LANDSCAPE_ACCESSORY_HEIGHT = KEYBOARD_KEY_HEIGHT + KEYBOARD_PAD_V * 2;

/** Horizontal fill-width zoom factor for landscape typing. */
export const LANDSCAPE_TYPING_FOCUS_ZOOM = 1.35;

/** Minimum visible height of the landscape picture strip above the keyboard strip. */
const MIN_LANDSCAPE_TYPING_STRIP_HEIGHT = 80;

export const MIN_SLIM_TRACKPAD_HEIGHT = 48;
const SLIM_TRACKPAD_TOP_GAP = 9;
const SLIM_TRACKPAD_BOTTOM_GAP = 8;

export type SlimTrackpadFrame = {
  top: number;
  height: number;
};

/**
 * Computes the portrait slim trackpad slot strictly between the computer picture and the keyboard
 * accessory strip, or `null` in landscape or when fewer than 48 pt remain (e.g. 375×667 phones),
 * so the trackpad can never sit behind the strip or inside the keyboard area.
 */
export function computeSlimTrackpadFrame(
  layout: Pick<RemoteScreenLayoutMetrics, 'height' | 'isLandscape' | 'pictureTop' | 'portraitPictureHeight'>,
  keyboardHeight: number,
  accessoryHeight: number,
): SlimTrackpadFrame | null {
  if (layout.isLandscape) return null;
  const top = layout.pictureTop + layout.portraitPictureHeight + SLIM_TRACKPAD_TOP_GAP;
  const bottom = keyboardHeight + accessoryHeight + SLIM_TRACKPAD_BOTTOM_GAP;
  const height = layout.height - top - bottom;
  if (height < MIN_SLIM_TRACKPAD_HEIGHT) return null;
  return { top, height };
}

export type KeyboardSurfaceMode = 'closed' | 'system' | 'keys';

/** Fallback dock height when the keys page opens before a system keyboard frame was measured. */
export function defaultKeyboardDockHeight(
  layout: Pick<RemoteScreenLayoutMetrics, 'height' | 'isLandscape'>,
): number {
  if (layout.isLandscape) {
    return Math.min(183, Math.max(168, Math.round(layout.height * 0.45)));
  }
  return Math.min(290, Math.max(216, Math.round(layout.height * 0.34)));
}

/**
 * Resolves the active OS keyboard height in window points, safely clamped when rotating on Android
 * before Gboard emits its resized frame.
 */
export function computeKeyboardHeight(
  layout: Pick<RemoteScreenLayoutMetrics, 'height' | 'isLandscape'>,
  keyboardTop: number | null,
  keyboardFrame: KeyboardFrame | null,
  keyboardHeightOverride?: number,
): number {
  const maxKbHeight = Math.max(
    0,
    layout.height - (layout.isLandscape ? LANDSCAPE_ACCESSORY_HEIGHT + MIN_LANDSCAPE_TYPING_STRIP_HEIGHT : PORTRAIT_ACCESSORY_HEIGHT + 160),
  );
  const rawKeyboardHeight =
    keyboardHeightOverride !== undefined
      ? Math.max(0, keyboardHeightOverride)
      : keyboardTop !== null
        ? Math.max(0, layout.height - keyboardTop)
        : keyboardFrame !== null && keyboardFrame.height > 0
          ? keyboardFrame.height
          : 0;
  return Math.min(rawKeyboardHeight, maxKbHeight);
}

/**
 * Shared height of the lower keyboard area for BOTH the system keyboard (`system`) and the keys
 * page (`keys`). While `keys` is open (and the OS keyboard is dismissed), it keeps the last
 * measured keyboard height for this orientation so the strip, slim trackpad, and picture stay put.
 */
export function computeKeyboardDockHeight(
  layout: Pick<RemoteScreenLayoutMetrics, 'height' | 'isLandscape'>,
  surface: KeyboardSurfaceMode,
  keyboardTop: number | null,
  keyboardFrame: KeyboardFrame | null,
  rememberedHeight = 0,
  keyboardHeightOverride?: number,
  holdRememberedOnSystem = false,
): number {
  if (surface === 'closed') return 0;
  const maxKbHeight = Math.max(
    0,
    layout.height - (layout.isLandscape ? LANDSCAPE_ACCESSORY_HEIGHT + MIN_LANDSCAPE_TYPING_STRIP_HEIGHT : PORTRAIT_ACCESSORY_HEIGHT + 160),
  );
  if (keyboardHeightOverride !== undefined) {
    return Math.min(Math.max(0, keyboardHeightOverride), maxKbHeight);
  }
  const liveHeight = computeKeyboardHeight(layout, keyboardTop, keyboardFrame);
  if (surface === 'system') {
    if (liveHeight > 0) return liveHeight;
    return holdRememberedOnSystem && rememberedHeight > 0
      ? Math.min(rememberedHeight, maxKbHeight)
      : 0;
  }
  const target = rememberedHeight > 0 ? rememberedHeight : defaultKeyboardDockHeight(layout);
  return Math.min(target, maxKbHeight);
}

export type KeysPageMetrics = {
  keyHeight: number;
  bottomPad: number;
  contentHeight: number;
  needsScroll: boolean;
  /** True on compact portrait dock heights (< 260 pt, e.g. iPhone SE) to fit all 4 rows without scrolling. */
  compactPortrait: boolean;
};

/**
 * Row height and scroll fallback for the keyboard-sized keys page (`SpecialKeysDeck`).
 * Portrait holds 4 rows (F1–F6, F7–F12, Move and edit, Asks first + space/return);
 * landscape holds 2 rows (F1–F12, and Move and edit beside Asks first).
 */
export function computeKeysPageMetrics(
  layout: Pick<RemoteScreenLayoutMetrics, 'isLandscape' | 'bottomInset'>,
  dockHeight: number,
): KeysPageMetrics {
  if (layout.isLandscape) {
    const bottomPad = Math.max(layout.bottomInset, 12);
    // padTop(8) + hint(22) + sec(16) + row1 + gap(8) + sec(16) + row2 + bottomPad
    const fixed = 8 + 22 + 16 + 8 + 16 + bottomPad;
    const raw = Math.floor((dockHeight - fixed) / 2);
    const keyHeight = Math.max(36, Math.min(40, raw));
    const contentHeight = fixed + keyHeight * 2;
    return {
      keyHeight,
      bottomPad,
      contentHeight,
      needsScroll: contentHeight > dockHeight + 1,
      compactPortrait: false,
    };
  }
  const compactPortrait = dockHeight < 260;
  const bottomPad = compactPortrait ? Math.max(layout.bottomInset, 6) : Math.max(layout.bottomInset, 12);
  // Standard: padTop(10) + hint(24) + gap(4) + sec(16) + r1 + gap(6) + r2 + gap(10) + sec(16) + r3 + gap(6) + r4 + bottomPad
  // Compact (<260 pt, e.g. iPhone SE 216–227 pt): padTop(6) + hint(18) + gap(2) + sec(14) + r1 + gap(4) + r2 + gap(6) + sec(14) + r3 + gap(4) + r4 + bottomPad
  const fixed = compactPortrait ? 68 + bottomPad : 92 + bottomPad;
  const minKey = compactPortrait ? 34 : 36;
  const raw = Math.floor((dockHeight - fixed) / 4);
  const keyHeight = Math.max(minKey, Math.min(44, raw));
  const contentHeight = fixed + keyHeight * 4;
  return {
    keyHeight,
    bottomPad,
    contentHeight,
    needsScroll: contentHeight > dockHeight + 1,
    compactPortrait,
  };
}

/**
 * Returns the full-width top picture strip above the landscape keyboard strip (same height whether
 * the phone keyboard or the keys page sits below it), or `null` when closed.
 */
export function computeLandscapeKeyboardPictureFrame(
  layout: Pick<RemoteScreenLayoutMetrics, 'width' | 'height' | 'isLandscape' | 'bottomInset'>,
  keyboardSurface: KeyboardSurfaceMode,
  keyboardTop: number | null,
  keyboardFrame: KeyboardFrame | null,
  rememberedHeight = 0,
  keyboardHeightOverride?: number,
  holdRememberedOnSystem = false,
): PictureFrame | null {
  if (!layout.isLandscape || keyboardSurface === 'closed') return null;

  const dockHeight = computeKeyboardDockHeight(
    layout,
    keyboardSurface,
    keyboardTop,
    keyboardFrame,
    rememberedHeight,
    keyboardHeightOverride,
    holdRememberedOnSystem,
  );
  const bottomSafePad = dockHeight > 0 ? KEYBOARD_PAD_V : Math.max(KEYBOARD_PAD_V, layout.bottomInset);
  const accessoryHeight = LANDSCAPE_ACCESSORY_HEIGHT + (bottomSafePad - KEYBOARD_PAD_V);
  const occupiedBottom = dockHeight + accessoryHeight;

  return {
    x: 0,
    y: 0,
    w: layout.width,
    h: Math.max(MIN_LANDSCAPE_TYPING_STRIP_HEIGHT, Math.round(layout.height - occupiedBottom)),
  };
}
