/**
 * Remote screen phone keyboard package.
 */

export {
  default as KeyboardAccessory,
  LANDSCAPE_ACCESSORY_HEIGHT,
  PORTRAIT_ACCESSORY_HEIGHT,
  type KeyboardAccessoryProps,
} from './KeyboardAccessory';
export {
  LANDSCAPE_TYPING_FOCUS_ZOOM,
  MIN_SLIM_TRACKPAD_HEIGHT,
  computeKeyboardDockHeight,
  computeKeyboardHeight,
  computeKeysPageMetrics,
  computeLandscapeKeyboardPictureFrame,
  computeSlimTrackpadFrame,
  defaultKeyboardDockHeight,
  type KeyboardSurfaceMode,
  type KeysPageMetrics,
  type SlimTrackpadFrame,
} from './layout';
export { default as SpecialKeysDeck, type SpecialKeysDeckProps } from './SpecialKeysDeck';
export { default as HeldKeysRibbon, type HeldKeysRibbonProps, type HeldKeysRibbonVariant } from './HeldKeysRibbon';
export {
  default as ShortcutConfirmModal,
  type ShortcutConfirmModalProps,
  type ShortcutConfirmTarget,
} from './ShortcutConfirmModal';

export {
  FN_TAP_FLASH_MS,
  KEY_REPEAT_DELAY_MS,
  KEY_REPEAT_INTERVAL_MS,
  KeyChordController,
  MODIFIER_LOCK_HOLD_MS,
  type AutoReleaseReason,
  type HeldModifierChip,
  type KeyChordControllerOptions,
  type KeyChordHaptics,
  type KeyChordSnapshot,
  type ModifierVisualState,
  type PendingShortcutConfirm,
  type ReleaseReason,
} from './KeyChordController';
export {
  useKeyChordController,
  type UseKeyChordControllerOptions,
  type UseKeyChordControllerResult,
} from './useKeyChordController';

export {
  buildVoxlHostCommandScript,
  createWebViewKeyTransport,
  parseVoxlKeyboardMessage,
  type KeyChordTransport,
  type VoxlKeyHostCommand,
  type VoxlKeyHostEvent,
} from './keyBridge';

export {
  MODIFIER_KEYSYMS,
  MODIFIER_ORDER,
  XK,
  applyShiftToKeysym,
  charKeysym,
  dangerousShortcutForAction,
  keysymToChar,
  matchDangerousShortcut,
  modifierAccessibilityName,
  modifierIdFromKeysym,
  modifierLabel,
  modifiersForOs,
  normalizeRemoteOs,
  primaryShortcutModifier,
  quickShortcutsForOs,
  type DangerousShortcutKind,
  type DangerousShortcutSpec,
  type ModifierId,
  type QuickShortcutAction,
  type QuickShortcutDef,
  type RemoteHostOs,
} from './keysyms';

export { RemoteScreenKeyboardCopy } from './copy';
