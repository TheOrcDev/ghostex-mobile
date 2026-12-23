/**
 * Still-held keys ribbon & landscape Release rail button.
 * Shown while the keyboard and special keys panel are closed and one or more modifiers remain
 * locked or armed:
 * - Portrait Trackpad (`variant="deck"`): sits inside the top of the Trackpad deck (`height 44`,
 *   `radius 14`, `margin 9`), showing `Still held`, one coloured chip per key, and `Release all`.
 * - Portrait Touch (`variant="touch"`): sits cleanly between the picture and the bottom bar.
 * - Landscape (`variant="rail"`): single purple `Release` button (`60 × 52`, `radius 16`) in the
 *   left rail above Right.
 */

import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  RemoteScreenIcon,
  useRemoteScreenAppearance,
  viewerFg74,
} from '../ui';
import { RemoteScreenKeyboardCopy } from './copy';
import type { HeldModifierChip } from './KeyChordController';
import type { ModifierId } from './keysyms';

export type HeldKeysRibbonVariant = 'deck' | 'touch' | 'rail';

export type HeldKeysRibbonProps = {
  chips: readonly HeldModifierChip[];
  variant?: HeldKeysRibbonVariant;
  onReleaseModifier: (modifier: ModifierId) => void;
  onReleaseAll: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export default function HeldKeysRibbon({
  chips,
  variant = 'deck',
  onReleaseModifier,
  onReleaseAll,
  style,
  testID,
}: HeldKeysRibbonProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);

  if (chips.length === 0) return null;

  if (variant === 'rail') {
    return (
      <Pressable
        testID={testID ?? 'held-keys-rail-release'}
        accessibilityRole="button"
        accessibilityLabel={`${RemoteScreenKeyboardCopy.releaseHeldKeysLabel}: ${chips
          .map((c) => `${c.label} ${c.tag}`)
          .join(', ')}`}
        onPress={onReleaseAll}
        style={({ pressed }) => [styles.railRelease, pressed && styles.railReleasePressed, style]}
      >
        <RemoteScreenIcon name="x" size={18} color={REMOTE_SCREEN_COLORS.white} />
        <Text
          style={styles.railReleaseLabel}
          numberOfLines={1}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {RemoteScreenKeyboardCopy.release}
        </Text>
      </Pressable>
    );
  }

  return (
    <View
      testID={testID ?? 'held-keys-ribbon'}
      style={[styles.bar, variant === 'touch' ? styles.barTouch : styles.barDeck, style]}
    >
      <Text style={[styles.prefix, { color: fg74 }]} numberOfLines={1}>
        {RemoteScreenKeyboardCopy.stillHeld}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsContent}
      >
        {chips.map((chip) => {
          const isHeld = chip.state === 'held';
          const isLocked = chip.state === 'locked';
          const bg = isHeld
            ? REMOTE_SCREEN_COLORS.modifierHeld
            : isLocked
              ? REMOTE_SCREEN_COLORS.modifierLocked
              : REMOTE_SCREEN_COLORS.modifierOneShot;
          const ink = isHeld ? REMOTE_SCREEN_COLORS.modifierHeldText : REMOTE_SCREEN_COLORS.white;
          return (
            <Pressable
              key={chip.modifier}
              testID={`held-chip-${chip.modifier}`}
              accessibilityRole="button"
              accessibilityLabel={RemoteScreenKeyboardCopy.releaseKey(chip.label)}
              hitSlop={8}
              onPress={() => onReleaseModifier(chip.modifier)}
              style={({ pressed }) => [styles.chip, { backgroundColor: bg }, pressed && styles.pressed]}
            >
              <Text
                style={[styles.chipLabel, { color: ink }]}
                numberOfLines={1}
                maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
              >
                {`${chip.label} ${chip.tag}`}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Pressable
        testID="held-keys-release-all"
        accessibilityRole="button"
        accessibilityLabel={RemoteScreenKeyboardCopy.releaseAll}
        hitSlop={6}
        onPress={onReleaseAll}
        style={({ pressed }) => [styles.releaseBtn, pressed && styles.releaseBtnPressed]}
      >
        <Text
          style={[styles.releaseBtnLabel, { color: appearance.foreground }]}
          numberOfLines={1}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {RemoteScreenKeyboardCopy.releaseAll}
        </Text>
      </Pressable>
    </View>
  );
}

const createStyles = (appearance: { card: string; border: string; neutralFill: string; neutralFillPressed: string }) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      height: 44,
      paddingLeft: 12,
      paddingRight: 6,
      borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.07)',
      zIndex: 21,
    },
    barDeck: {
      marginHorizontal: 9,
      marginTop: 9,
    },
    barTouch: {
      marginHorizontal: 12,
      marginBottom: 8,
      backgroundColor: appearance.card,
      borderWidth: 1,
      borderColor: appearance.border,
    },
    prefix: {
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '500',
    },
    chipsScroll: {
      flex: 1,
      minWidth: 0,
    },
    chipsContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    chip: {
      height: 28,
      paddingHorizontal: 10,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    chipLabel: {
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '700',
    },
    releaseBtn: {
      height: 32,
      paddingHorizontal: 13,
      borderRadius: 10,
      backgroundColor: appearance.neutralFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    releaseBtnPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    releaseBtnLabel: {
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
    },
    pressed: {
      opacity: 0.78,
    },
    railRelease: {
      width: 60,
      height: 52,
      borderRadius: 16,
      backgroundColor: REMOTE_SCREEN_COLORS.modifierLocked,
      borderWidth: 1,
      borderColor: REMOTE_SCREEN_COLORS.modifierLockedBorder,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      marginBottom: 8,
    },
    railReleasePressed: {
      opacity: 0.82,
    },
    railReleaseLabel: {
      color: REMOTE_SCREEN_COLORS.white,
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '600',
    },
  });
