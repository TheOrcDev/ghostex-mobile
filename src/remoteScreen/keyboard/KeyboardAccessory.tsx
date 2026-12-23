/**
 * Keyboard accessory strip shared by BOTH the phone's system keyboard (`mode === 'system'`) and
 * the keyboard-sized keys page (`mode === 'keys'`), so switching between `Keys` and `ABC` never
 * moves the strip, the portrait slim trackpad, or the picture above it.
 * - Portrait: two fixed rows (`40 pt` keys, `12 pt` radius, `6 pt` gap):
 *     Row 1: esc, tab, [fn on macOS], ⌃, ⌥, ⌘, ⇧, hide keyboard
 *     Row 2: Keys/ABC (brighter fill, flex 1.6), ←, ↓, ↑, →, ⌘C, ⌘V, ⌘Z
 *   Windows & Linux show Ctrl, Alt, Win/Super, Shift and Copy, Paste, Undo (13 pt), with no fn.
 *   When at least 48 pt remain between the picture box and the strip, a slim `pointerEvents="none"`
 *   trackpad card (`Slide here to move the pointer`) sits above the strip and stays usable while
 *   either the phone keyboard or the keys page is open.
 * - Landscape: one compact row with the Keys/ABC switch key first, directly above the keyboard or
 *   keys page.
 */

import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { useKeyboardFrame, useKeyboardTop } from '../../components/common/keyboard/keyboardFrame';
import {
  ArrowIcon,
  DeckCard,
  HashIcon,
  KeyCap,
  minimumScaleFor,
  KeyboardDismissIcon,
  KeyboardIcon,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  TabKeyIcon,
  useRemoteScreenAppearance,
  useRemoteScreenLayout,
  viewerFg55,
  type RemoteScreenLayoutMetrics,
} from '../ui';
import { RemoteScreenKeyboardCopy } from './copy';
import type { KeyChordController, KeyChordSnapshot } from './KeyChordController';
import { ModifierKeyButton } from './ModifierKeyButton';
import { XK, modifiersForOs, quickShortcutsForOs, type ModifierId } from './keysyms';
import {
  clearTouchPressGuard,
  consumeTouchPress,
  markTouchPressIn,
  scheduleTouchPressOutReset,
  type TouchPressGuardMap,
} from './touchPressGuard';

import {
  KEYBOARD_KEY_GAP,
  KEYBOARD_KEY_HEIGHT,
  KEYBOARD_PAD_V,
  KEYBOARD_ROW_GAP,
  LANDSCAPE_ACCESSORY_HEIGHT,
  PORTRAIT_ACCESSORY_HEIGHT,
  computeKeyboardDockHeight,
  computeSlimTrackpadFrame,
} from './layout';

const KEY_HEIGHT = KEYBOARD_KEY_HEIGHT;
const ROW_GAP = KEYBOARD_ROW_GAP;
const KEY_GAP = KEYBOARD_KEY_GAP;
const PAD_V = KEYBOARD_PAD_V;
export { LANDSCAPE_ACCESSORY_HEIGHT, PORTRAIT_ACCESSORY_HEIGHT };

/** Invisible sentinel kept in the hidden IME TextInput so Backspace fires on an empty field. */
const IME_SENTINEL = '\u200b';
/** How long after a reset the phone's own text field may still answer with the old text. */
const STALE_TEXT_MS = 1000;

export type KeyboardAccessoryProps = {
  visible: boolean;
  /** Whether the phone keyboard (`system`) or the keys page (`keys`) occupies the area below. */
  mode?: 'system' | 'keys';
  /** Optional explicit layout metrics (matching `ViewerChrome.layout`). */
  layout?: RemoteScreenLayoutMetrics;
  controller: KeyChordController;
  snapshot: KeyChordSnapshot;
  /** Desktop aspect ratio used to compute the portrait picture bottom edge. */
  desktopAspect?: number;
  /** Shared lower keyboard dock height (measured OS keyboard or remembered height for `keys`). */
  dockHeight?: number;
  /** Optional explicit keyboard height (used for deterministic QA/preview). */
  keyboardHeightOverride?: number;
  /** Toggles between the system keyboard (`Keys`) and the keys page (`ABC`) in place. */
  onToggleKeysPage: () => void;
  /** Closes the keyboard surface completely. */
  onHideKeyboard: () => void;
  disabled?: boolean;
  testID?: string;
};

export default function KeyboardAccessory({
  visible,
  mode = 'system',
  layout: suppliedLayout,
  controller,
  snapshot,
  desktopAspect,
  dockHeight,
  keyboardHeightOverride,
  onToggleKeysPage,
  onHideKeyboard,
  disabled = false,
  testID,
}: KeyboardAccessoryProps) {
  const appearance = useRemoteScreenAppearance();
  const measuredLayout = useRemoteScreenLayout(desktopAspect);
  const layout = suppliedLayout ?? measuredLayout;
  const keyboardTop = useKeyboardTop();
  const keyboardFrame = useKeyboardFrame();
  const touchedModifiersRef = useRef<TouchPressGuardMap>({});
  const touchedKeysRef = useRef<TouchPressGuardMap>({});
  const imeInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const wasImeActiveRef = useRef(false);
  const wasInteractiveRef = useRef(false);
  const [imeBuffer, setImeBuffer] = useState(IME_SENTINEL);
  const imeValueRef = useRef(IME_SENTINEL);
  /** Text a reset took out of the field, while the field may still answer with it in front. */
  const staleTextRef = useRef<{ text: string; until: number } | null>(null);

  const isInteractive = visible && !disabled;
  useEffect(() => {
    if (isInteractive) {
      wasInteractiveRef.current = true;
      return;
    }
    if (wasInteractiveRef.current) {
      wasInteractiveRef.current = false;
      clearTouchPressGuard(touchedModifiersRef.current);
      clearTouchPressGuard(touchedKeysRef.current);
      controller.releaseFingerDownInputs();
    }
  }, [isInteractive, controller]);

  useEffect(() => {
    return () => {
      if (wasInteractiveRef.current) {
        wasInteractiveRef.current = false;
        clearTouchPressGuard(touchedModifiersRef.current);
        clearTouchPressGuard(touchedKeysRef.current);
        controller.releaseFingerDownInputs();
      }
    };
  }, [controller]);

  const resetImeBuffer = () => {
    staleTextRef.current = null;
    imeValueRef.current = IME_SENTINEL;
    setImeBuffer(IME_SENTINEL);
  };

  // Focus the hidden native TextInput (`keyboardAppearance="dark"`) ONLY while the phone's system
  // keyboard is active (`mode === 'system'`). Switching to `mode === 'keys'` blurs it and dismisses
  // the OS keyboard while keeping the strip, slim trackpad, and picture pinned in place.
  const imeActive = visible && mode === 'system' && !disabled;
  useEffect(() => {
    if (!imeActive) {
      imeInputRef.current?.blur();
      if (wasImeActiveRef.current) {
        wasImeActiveRef.current = false;
        Keyboard.dismiss();
      }
      return;
    }
    wasImeActiveRef.current = true;
    resetImeBuffer();
    const tryFocus = () => {
      if (!imeInputRef.current?.isFocused()) {
        imeInputRef.current?.focus();
      }
    };
    const timer = setTimeout(tryFocus, 30);
    // Retry once after rotation or modal-dismiss animations finish if UIKit ignored the first focus.
    const retryTimer = setTimeout(tryFocus, 380);
    return () => {
      clearTimeout(timer);
      clearTimeout(retryTimer);
    };
  }, [imeActive, layout.isLandscape]);

  // After Backspace deletes the sentinel (`imeBuffer === ''`), immediately restore the sentinel
  // on the next render so subsequent Backspace taps still fire `onChangeText`.
  useEffect(() => {
    if (imeActive && imeBuffer === '') {
      imeValueRef.current = IME_SENTINEL;
      setImeBuffer(IME_SENTINEL);
    }
  }, [imeActive, imeBuffer]);

  const handleImeTextChange = (next: string) => {
    // A fast typist's next key can land in the field before our reset does, so the change still
    // carries the text that was already typed on the computer. Compare against that text, not the
    // empty field, or it is all typed a second time.
    const stale = staleTextRef.current;
    const incoming = next.split(IME_SENTINEL).join('').normalize('NFC');
    const stillHasStale =
      stale !== null &&
      Date.now() < stale.until &&
      (incoming.startsWith(stale.text) || (incoming.length >= 8 && stale.text.startsWith(incoming)));
    if (!stillHasStale) staleTextRef.current = null;
    const prev = stillHasStale ? `${IME_SENTINEL}${stale.text}` : imeValueRef.current;
    if (next.length === 0) {
      const prevChars = [...prev.split(IME_SENTINEL).join('')];
      const deleteCount = Math.max(1, prevChars.length);
      for (let i = 0; i < deleteCount; i += 1) {
        controller.handleSoftKey(XK.BackSpace);
      }
      imeValueRef.current = '';
      setImeBuffer('');
      return;
    }

    const prevClean = prev.split(IME_SENTINEL).join('').normalize('NFC');
    const nextClean = next.split(IME_SENTINEL).join('').normalize('NFC');
    const prevChars = [...prevClean];
    const nextChars = [...nextClean];
    let common = 0;
    const limit = Math.min(prevChars.length, nextChars.length);
    while (common < limit && prevChars[common] === nextChars[common]) common += 1;

    for (let i = common; i < prevChars.length; i += 1) {
      controller.handleSoftKey(XK.BackSpace);
    }
    if (common < nextChars.length) {
      controller.handleSoftText(nextChars.slice(common).join(''));
    }

    const shouldTrim =
      (nextClean.endsWith(' ') && nextChars.length >= 16) ||
      nextChars.length >= 48 ||
      controller.getSnapshot().pendingConfirm !== null;
    if (shouldTrim) {
      resetImeBuffer();
      // Short text (an ask-first key such as ⌘Q) is left out: the same letter typed next is new.
      if (nextChars.length >= 16) {
        staleTextRef.current = { text: nextClean, until: Date.now() + STALE_TEXT_MS };
      }
    } else {
      const stored = next.startsWith(IME_SENTINEL) ? next : `${IME_SENTINEL}${next}`;
      imeValueRef.current = stored;
      setImeBuffer(stored);
    }
  };

  const handleImeKeyPress = (key: string) => {
    if (key === 'Backspace' && imeValueRef.current === '') {
      controller.handleSoftKey(XK.BackSpace);
    }
  };

  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const shortcuts = useMemo(() => quickShortcutsForOs(snapshot.os), [snapshot.os]);
  const visibleModifiers = useMemo(
    () => modifiersForOs(snapshot.os, snapshot.fnKeySupported),
    [snapshot.os, snapshot.fnKeySupported],
  );
  const fg55 = viewerFg55(appearance);
  const isWordShortcut = snapshot.os !== 'macos';

  if (!visible) return null;

  const keyboardHeight =
    dockHeight !== undefined
      ? Math.max(0, dockHeight)
      : computeKeyboardDockHeight(layout, mode, keyboardTop, keyboardFrame, 0, keyboardHeightOverride);

  const isLandscape = layout.isLandscape;
  const bottomSafePad = keyboardHeight > 0 ? PAD_V : Math.max(PAD_V, layout.bottomInset);
  const accessoryHeight =
    (isLandscape ? LANDSCAPE_ACCESSORY_HEIGHT : PORTRAIT_ACCESSORY_HEIGHT) + (bottomSafePad - PAD_V);

  // Slim trackpad strictly between picture and key strip in portrait (hidden if < 48 pt remain).
  // Stays pinned in place while either the phone keyboard or the keys page is open.
  const slimFrame = computeSlimTrackpadFrame(layout, keyboardHeight, accessoryHeight);

  const renderModifierKey = (id: ModifierId, compact: boolean) => (
    <ModifierKeyButton
      key={id}
      id={id}
      testIDPrefix="kb-mod"
      height={KEY_HEIGHT}
      compact={compact}
      disabled={disabled}
      snapshot={snapshot}
      controller={controller}
      appearance={appearance}
      touchedRef={touchedModifiersRef}
    />
  );

  const renderArrowKey = (direction: 'left' | 'down' | 'up' | 'right', keysym: number, iconSize: number) => {
    const touchKey = `arrow-${direction}`;
    const arrowLabel =
      direction === 'left'
        ? RemoteScreenKeyboardCopy.arrowLeftLabel
        : direction === 'down'
          ? RemoteScreenKeyboardCopy.arrowDownLabel
          : direction === 'up'
            ? RemoteScreenKeyboardCopy.arrowUpLabel
            : RemoteScreenKeyboardCopy.arrowRightLabel;
    return (
      <KeyCap
        key={direction}
        testID={`kb-arrow-${direction}`}
        height={KEY_HEIGHT}
        disabled={disabled}
        accessibilityLabel={arrowLabel}
        onPressIn={() => {
          markTouchPressIn(touchedKeysRef.current, touchKey);
          controller.keyPressIn(keysym, { repeatable: true });
        }}
        onPressOut={() => {
          scheduleTouchPressOutReset(touchedKeysRef.current, touchKey);
          controller.keyPressOut(keysym);
        }}
        onPress={() => {
          if (consumeTouchPress(touchedKeysRef.current, touchKey)) return;
          controller.keyPressIn(keysym);
          controller.keyPressOut(keysym);
        }}
      >
        <ArrowIcon direction={direction} size={iconSize} color={appearance.foreground} />
      </KeyCap>
    );
  };

  const renderQuickShortcut = (key: 'copy' | 'paste' | 'undo', compact: boolean) => {
    const def = shortcuts[key];
    return (
      <KeyCap
        key={def.id}
        testID={`kb-shortcut-${def.id}`}
        height={KEY_HEIGHT}
        disabled={disabled}
        accessibilityLabel={def.accessibilityLabel}
        onPress={() => controller.triggerQuickShortcut(def.modifier, def.keysym)}
      >
        <Text
          style={[
            styles.keyText,
            (isWordShortcut || compact) && styles.wordShortcutText,
            { color: appearance.foreground },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={minimumScaleFor(isWordShortcut || compact ? 13 : 15)}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {def.label}
        </Text>
      </KeyCap>
    );
  };

  const escKey = (compact: boolean) => (
    <KeyCap
      key="esc"
      testID="kb-esc"
      height={KEY_HEIGHT}
      disabled={disabled}
      accessibilityLabel={RemoteScreenKeyboardCopy.escapeLabel}
      onPressIn={() => {
        markTouchPressIn(touchedKeysRef.current, 'esc');
        controller.keyPressIn(XK.Escape);
      }}
      onPressOut={() => {
        scheduleTouchPressOutReset(touchedKeysRef.current, 'esc');
        controller.keyPressOut(XK.Escape);
      }}
      onPress={() => {
        if (consumeTouchPress(touchedKeysRef.current, 'esc')) return;
        controller.keyPressIn(XK.Escape);
        controller.keyPressOut(XK.Escape);
      }}
    >
      <Text
        style={[styles.keyText, compact && styles.compactKeyText, { color: appearance.foreground }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={minimumScaleFor(compact ? 13 : 15)}
        maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
      >
        esc
      </Text>
    </KeyCap>
  );

  const tabKey = (iconSize: number) => (
    <KeyCap
      key="tab"
      testID="kb-tab"
      height={KEY_HEIGHT}
      state={snapshot.pressedKeysyms.includes(XK.Tab) ? 'pressed' : 'idle'}
      disabled={disabled}
      accessibilityLabel={RemoteScreenKeyboardCopy.tabLabel}
      onPressIn={() => {
        markTouchPressIn(touchedKeysRef.current, 'tab');
        controller.keyPressIn(XK.Tab);
      }}
      onPressOut={() => {
        scheduleTouchPressOutReset(touchedKeysRef.current, 'tab');
        controller.keyPressOut(XK.Tab);
      }}
      onPress={() => {
        if (consumeTouchPress(touchedKeysRef.current, 'tab')) return;
        controller.keyPressIn(XK.Tab);
        controller.keyPressOut(XK.Tab);
      }}
    >
      <TabKeyIcon size={iconSize} color={appearance.foreground} />
    </KeyCap>
  );

  // CDXC:RemoteScreen 2026-12-22 WHY: One switch key at the start of row 2 (first key in
  // landscape) toggles between the phone keyboard and the keys page in place, where iOS puts its
  // own 123/ABC key. Brighter primary fill with the terminal's Keys glyph (HashIcon) in the accent
  // colour and "Keys", flipping to KeyboardIcon and "ABC" while the keys page takes the phone
  // keyboard's exact frame so the strip, slim trackpad, and picture never move.
  const keysSwitchKey = (compact: boolean) => {
    const showingKeys = mode === 'keys';
    return (
      <KeyCap
        key="keys-switch"
        testID={showingKeys ? 'kb-switch-abc' : 'kb-open-special-keys'}
        variant="primary"
        height={KEY_HEIGHT}
        flex={1.6}
        disabled={disabled}
        accessibilityLabel={
          showingKeys ? RemoteScreenKeyboardCopy.lettersKeyboardLabel : RemoteScreenKeyboardCopy.allSpecialKeysLabel
        }
        accessibilityHint={
          showingKeys ? RemoteScreenKeyboardCopy.switchToAbcHint : RemoteScreenKeyboardCopy.switchToKeysHint
        }
        accessibilitySelected={showingKeys}
        onPress={onToggleKeysPage}
      >
        {showingKeys ? (
          <KeyboardIcon size={compact ? 17 : 18} color={appearance.accent} strokeWidth={2} />
        ) : (
          <HashIcon size={compact ? 15 : 16} color={appearance.accent} strokeWidth={2.2} />
        )}
        <Text
          style={[
            styles.doorText,
            compact && styles.doorTextCompact,
            showingKeys && styles.doorTextAbc,
            { color: appearance.foreground },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={minimumScaleFor(compact ? 13 : 14)}
          maxFontSizeMultiplier={1.18}
        >
          {showingKeys ? RemoteScreenKeyboardCopy.abcButton : RemoteScreenKeyboardCopy.keysButton}
        </Text>
      </KeyCap>
    );
  };

  const hideKey = (iconSize: number) => (
    <KeyCap
      key="hide"
      testID="kb-hide"
      height={KEY_HEIGHT}
      accessibilityLabel={RemoteScreenKeyboardCopy.hideKeyboard}
      onPress={onHideKeyboard}
    >
      <KeyboardDismissIcon size={iconSize} color={appearance.foreground} />
    </KeyCap>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID={testID ?? 'keyboard-accessory-root'}>
      <TextInput
        ref={imeInputRef}
        testID="remote-ime-proxy-input"
        value={imeBuffer}
        onChangeText={handleImeTextChange}
        onKeyPress={(e) => handleImeKeyPress(e.nativeEvent.key)}
        onSubmitEditing={() => {
          controller.handleSoftKey(XK.Return);
          resetImeBuffer();
        }}
        autoFocus={imeActive}
        editable={imeActive}
        keyboardAppearance="dark"
        autoCorrect={false}
        autoCapitalize="none"
        spellCheck={false}
        autoComplete="off"
        textContentType="none"
        importantForAutofill="no"
        blurOnSubmit={false}
        disableFullscreenUI={Platform.OS === 'android'}
        showSoftInputOnFocus
        caretHidden
        underlineColorAndroid="transparent"
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={styles.hiddenImeInput}
      />
      {slimFrame !== null ? (
        <DeckCard
          testID="keyboard-slim-trackpad"
          pointerEvents="none"
          style={[
            styles.slimPad,
            {
              top: slimFrame.top,
              height: slimFrame.height,
              left: layout.leftInset + 12,
              right: layout.rightInset + 12,
            },
          ]}
        >
          <Text style={[styles.slimPadHint, { color: fg55 }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {RemoteScreenKeyboardCopy.slimTrackpadHint}
          </Text>
        </DeckCard>
      ) : null}

      <View
        testID="keyboard-accessory-bar"
        style={[
          styles.strip,
          isLandscape
            ? [
                styles.stripLandscape,
                {
                  bottom: keyboardHeight,
                  paddingBottom: bottomSafePad,
                  paddingLeft: Math.max(layout.leftInset + 4, 16),
                  paddingRight: Math.max(layout.rightInset + 4, 16),
                },
              ]
            : [
                styles.stripPortrait,
                {
                  bottom: keyboardHeight,
                  paddingBottom: bottomSafePad,
                  paddingLeft: layout.leftInset + 8,
                  paddingRight: layout.rightInset + 8,
                },
              ],
        ]}
      >
        {isLandscape ? (
          <View style={styles.row}>
            {keysSwitchKey(true)}
            {escKey(true)}
            {tabKey(18)}
            {visibleModifiers.map((id) => renderModifierKey(id, true))}
            {renderArrowKey('left', XK.Left, 16)}
            {renderArrowKey('down', XK.Down, 16)}
            {renderArrowKey('up', XK.Up, 16)}
            {renderArrowKey('right', XK.Right, 16)}
            {renderQuickShortcut('copy', true)}
            {renderQuickShortcut('paste', true)}
            {renderQuickShortcut('undo', true)}
            {hideKey(19)}
          </View>
        ) : (
          <>
            <View style={styles.row}>
              {escKey(false)}
              {tabKey(19)}
              {visibleModifiers.map((id) => renderModifierKey(id, false))}
              {hideKey(20)}
            </View>
            <View style={styles.row}>
              {keysSwitchKey(false)}
              {renderArrowKey('left', XK.Left, 17)}
              {renderArrowKey('down', XK.Down, 17)}
              {renderArrowKey('up', XK.Up, 17)}
              {renderArrowKey('right', XK.Right, 17)}
              {renderQuickShortcut('copy', false)}
              {renderQuickShortcut('paste', false)}
              {renderQuickShortcut('undo', false)}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const createStyles = (appearance: { card: string; border: string }) =>
  StyleSheet.create({
    slimPad: {
      position: 'absolute',
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      zIndex: 18,
    },
    slimPadHint: {
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },
    strip: {
      position: 'absolute',
      left: 0,
      right: 0,
      paddingVertical: PAD_V,
      gap: ROW_GAP,
      zIndex: 23,
    },
    stripPortrait: {
      backgroundColor: REMOTE_SCREEN_COLORS.page,
    },
    stripLandscape: {
      backgroundColor: '#1f1f20',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: appearance.border,
    },
    row: {
      flexDirection: 'row',
      gap: KEY_GAP,
    },
    keyText: {
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '600',
    },
    compactKeyText: {
      fontSize: 13,
      lineHeight: 16,
    },
    wordShortcutText: {
      fontSize: 13,
      lineHeight: 16,
    },
    doorText: {
      flexShrink: 1,
      fontSize: 14,
      lineHeight: 18,
      fontWeight: '600',
      letterSpacing: -0.1,
    },
    doorTextCompact: {
      fontSize: 13,
      lineHeight: 16,
    },
    doorTextAbc: {
      fontWeight: '700',
    },
    hiddenImeInput: {
      position: 'absolute',
      left: 0,
      bottom: 0,
      width: 1,
      height: 1,
      opacity: 0.01,
    },
  });
