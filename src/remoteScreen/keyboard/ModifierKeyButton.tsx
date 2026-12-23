/**
 * Shared modifier key cap (`Ctrl`, `Alt`/`⌥`, `⌘`/`Win`/`Super`, `Shift`/`⇧`) rendered in both
 * `KeyboardAccessory` (system keyboard bar) and `SpecialKeysDeck` (All keys panel).
 */

import type { MutableRefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Appearance } from '../../theme/useAppearance';
import {
  GlobeIcon,
  KeyCap,
  minimumScaleFor,
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  type KeyCapState,
} from '../ui';
import { RemoteScreenKeyboardCopy } from './copy';
import type { KeyChordController, KeyChordSnapshot, ModifierVisualState } from './KeyChordController';
import { modifierAccessibilityName, modifierLabel, type ModifierId } from './keysyms';
import {
  consumeTouchPress,
  markTouchPressIn,
  scheduleTouchPressOutReset,
  type TouchPressGuardMap,
} from './touchPressGuard';

function toKeyCapState(modState: ModifierVisualState): KeyCapState {
  return modState === 'neutral' ? 'idle' : modState;
}

function modifierTag(modState: ModifierVisualState): string | undefined {
  switch (modState) {
    case 'oneShot':
      return '1×';
    case 'locked':
      return 'LOCK';
    case 'held':
      return 'HELD';
    default:
      return undefined;
  }
}

export type ModifierKeyButtonProps = {
  id: ModifierId;
  testIDPrefix: string;
  height: number;
  compact: boolean;
  disabled: boolean;
  snapshot: KeyChordSnapshot;
  controller: KeyChordController;
  appearance: Appearance;
  touchedRef: MutableRefObject<TouchPressGuardMap>;
};

export function ModifierKeyButton({
  id,
  testIDPrefix,
  height,
  compact,
  disabled,
  snapshot,
  controller,
  appearance,
  touchedRef,
}: ModifierKeyButtonProps) {
  const modState = snapshot.modifiers[id];
  const capState = toKeyCapState(modState);
  const tag = modifierTag(modState);
  const label = modifierLabel(id, snapshot.os);
  const ink =
    capState === 'held'
      ? REMOTE_SCREEN_COLORS.modifierHeldText
      : capState === 'oneShot' || capState === 'locked' || capState === 'pressed'
        ? REMOTE_SCREEN_COLORS.white
        : appearance.foreground;
  const isWordMod = snapshot.os !== 'macos';

  return (
    <KeyCap
      testID={`${testIDPrefix}-${id}`}
      state={capState}
      tag={tag}
      height={height}
      disabled={disabled}
      accessibilityLabel={`${modifierAccessibilityName(id, snapshot.os)}${tag ? `, ${tag}` : ''}`}
      accessibilityHint={id === 'fn' ? RemoteScreenKeyboardCopy.modFnHint : undefined}
      onPressIn={() => {
        markTouchPressIn(touchedRef.current, id);
        controller.modifierPressIn(id);
      }}
      onPressOut={() => {
        scheduleTouchPressOutReset(touchedRef.current, id);
        controller.modifierPressOut(id);
      }}
      onPress={() => {
        // Support non-touch accessibility activations (VoiceOver / TalkBack) that skip PressIn/Out.
        if (consumeTouchPress(touchedRef.current, id)) return;
        controller.modifierPressIn(id);
        controller.modifierPressOut(id);
      }}
    >
      {id === 'fn' ? (
        <View style={[styles.fnRow, tag !== undefined && styles.fnRowTagged]}>
          <GlobeIcon size={tag !== undefined ? 12 : compact ? 14 : 15} color={ink} strokeWidth={1.9} />
          <Text
            style={[
              styles.fnLabel,
              compact && styles.compactLabel,
              tag !== undefined && styles.taggedLabel,
              { color: ink },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={minimumScaleFor(tag !== undefined ? 14 : compact ? 13 : 15)}
            maxFontSizeMultiplier={1.18}
          >
            {label}
          </Text>
        </View>
      ) : (
        <Text
          style={[
            styles.label,
            (isWordMod || compact) && styles.compactLabel,
            tag !== undefined && styles.taggedLabel,
            { color: ink },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={minimumScaleFor(tag !== undefined ? 14 : isWordMod || compact ? 13 : 15)}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {label}
        </Text>
      )}
    </KeyCap>
  );
}

const styles = StyleSheet.create({
  fnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  fnRowTagged: {
    gap: 3,
  },
  fnLabel: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 18,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 18,
  },
  compactLabel: {
    fontSize: 13,
    lineHeight: 16,
  },
  taggedLabel: {
    fontSize: 14,
    lineHeight: 16,
  },
});
