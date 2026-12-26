/**
 * Buttons for the Remote screen deck, sheets, header, and landscape rails:
 * - `DeckButton`: 48 pt high neutral / primary / accent-active / destructive-label button.
 * - `RailButton`: 60 x 52 landscape left-rail button (Fit, Right, Drag / Release).
 * - `GlassCircleButton`: 44 x 44 translucent header/rail circle button (Close, Sound, Fit, Displays).
 */

import { useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { ANSWER_TOUCH } from '../../chat/native/cards/AnswerGuard';
import type { Appearance } from '../../theme/useAppearance';
import { RemoteScreenIcon, type RemoteScreenIconName } from './icons';
import {
  REMOTE_SCREEN_COLORS,
  REMOTE_SCREEN_LAYOUT,
  useRemoteScreenAppearance,
  viewerActiveFill,
} from './theme';

export type DeckButtonVariant = 'neutral' | 'primary' | 'active' | 'destructive';

export type DeckButtonProps = {
  label: string;
  onPress: () => void;
  variant?: DeckButtonVariant;
  icon?: RemoteScreenIconName;
  iconNode?: ReactNode;
  iconSize?: number;
  trailing?: ReactNode;
  /** Sheet CTAs use 12 pt radius; deck buttons use 14 pt. */
  radius?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

export function DeckButton({
  label,
  onPress,
  variant = 'neutral',
  icon,
  iconNode,
  iconSize = 18,
  trailing,
  radius = 14,
  disabled = false,
  accessibilityLabel,
  style,
  testID,
}: DeckButtonProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const ink =
    variant === 'destructive'
      ? REMOTE_SCREEN_COLORS.danger
      : variant === 'active'
        ? REMOTE_SCREEN_COLORS.white
        : appearance.foreground;

  return (
    <Pressable
      {...ANSWER_TOUCH}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, selected: variant === 'active' ? true : undefined }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.deckButton,
        { borderRadius: radius },
        variant === 'primary' && styles.deckButtonPrimary,
        variant === 'active' && styles.deckButtonActive,
        pressed && (variant === 'primary' ? styles.deckButtonPrimaryPressed : styles.deckButtonPressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      {iconNode ?? (icon !== undefined ? <RemoteScreenIcon name={icon} size={iconSize} color={ink} /> : null)}
      <Text
        style={[styles.deckButtonLabel, { color: ink }]}
        numberOfLines={1}
        maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
      >
        {label}
      </Text>
      {trailing}
    </Pressable>
  );
}

export type RailButtonProps = {
  label: string;
  icon: RemoteScreenIconName;
  iconSize?: number;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** 60 x 52 landscape left-rail action button (Fit, Right, Drag / Release). */
export function RailButton({
  label,
  icon,
  iconSize = 19,
  active = false,
  disabled = false,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: RailButtonProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const ink = active ? REMOTE_SCREEN_COLORS.white : appearance.foreground;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, selected: active ? true : undefined }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.railButton,
        active && styles.railButtonActive,
        pressed && styles.glassPressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <RemoteScreenIcon name={icon} size={iconSize} color={ink} />
      <Text
        style={[styles.railButtonLabel, { color: ink }]}
        numberOfLines={1}
        maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export type GlassCircleButtonProps = {
  accessibilityLabel: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: ReactNode;
};

/** 44 x 44 glass circle button (Close, Sound, Fit, Displays). */
export function GlassCircleButton({
  accessibilityLabel,
  onPress,
  active = false,
  disabled = false,
  style,
  testID,
  children,
}: GlassCircleButtonProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected: active ? true : undefined }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.circle,
        active && styles.circleActive,
        pressed && styles.glassPressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) => {
  const activeFill = viewerActiveFill(appearance);
  return StyleSheet.create({
    deckButton: {
      minHeight: 48,
      paddingHorizontal: 14,
      backgroundColor: appearance.neutralFill,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    deckButtonPrimary: {
      backgroundColor: appearance.primaryFill,
    },
    deckButtonPrimaryPressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    deckButtonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    deckButtonActive: {
      backgroundColor: activeFill,
      borderWidth: 1,
      borderColor: appearance.accent,
    },
    deckButtonLabel: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
    },
    railButton: {
      width: 60,
      height: 52,
      borderRadius: 16,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },
    railButtonActive: {
      backgroundColor: activeFill,
      borderWidth: 1,
      borderColor: appearance.accent,
    },
    railButtonLabel: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '500',
    },
    circle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: REMOTE_SCREEN_COLORS.glassFill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: REMOTE_SCREEN_COLORS.glassBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    circleActive: {
      backgroundColor: activeFill,
      borderWidth: 1,
      borderColor: appearance.accent,
    },
    glassPressed: {
      backgroundColor: REMOTE_SCREEN_COLORS.glassFillPressed,
    },
    disabled: {
      opacity: 0.4,
    },
  });
};
