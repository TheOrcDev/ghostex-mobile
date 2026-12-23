/**
 * Key caps shared by Actions / Confirm dialogs (`KeyBadge`) and the Keyboard strip / All Keys
 * panel. Modifier states (`oneShot`, `locked`, `held`) pair colour with an
 * explicit text tag (`1×`, `LOCK`, `HELD`) so colour is never the only signal.
 */

import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import type { Appearance } from '../../theme/useAppearance';
import { REMOTE_SCREEN_COLORS, REMOTE_SCREEN_LAYOUT, useRemoteScreenAppearance } from './theme';

export type KeyCapState = 'idle' | 'oneShot' | 'locked' | 'held' | 'pressed' | 'destructive';

export type KeyCapProps = {
  label?: string;
  children?: ReactNode;
  /** Optional state tag rendered below the key symbol (`1×`, `LOCK`, `HELD`). */
  tag?: string;
  state?: KeyCapState;
  /** Neutral fill for ordinary keys; primary fill for the `Keys` / `ABC` mode switch key. */
  variant?: 'neutral' | 'primary';
  /** 40 pt in the keyboard accessory strip, 36–44 pt in the keys page. */
  height?: number;
  /** Flex weight in a key row (1 for normal keys, 1.6 for wide keys such as ABC / Hide). */
  flex?: number;
  disabled?: boolean;
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  accessibilityLabel: string;
  accessibilityHint?: string;
  accessibilitySelected?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** The smallest scale a shrinking label may take, so it never draws under 11 (the app's smallest text). */
export function minimumScaleFor(fontSize: number): number {
  return Math.min(1, 11 / fontSize);
}

/**
 * Interactive keyboard / shortcut key cap (`radius 12`, `height 40` or `46`).
 *
 * CDXC:RemoteScreen 2026-12-23 WHY: keys with `onPressIn`/`onPressOut` follow the raw touches, not
 * the Pressable's own press. React Native gives touches to one responder at a time, so while a
 * finger holds ⌘ a second finger on Tab never becomes Tab's press; every key does get its own
 * touch start and end. `onPress` stays for screen readers, which send no touches.
 */
export function KeyCap({
  label,
  children,
  tag,
  state = 'idle',
  variant = 'neutral',
  height = 40,
  flex = 1,
  disabled = false,
  onPress,
  onPressIn,
  onPressOut,
  onLongPress,
  delayLongPress = 450,
  accessibilityLabel,
  accessibilityHint,
  accessibilitySelected,
  style,
  testID,
}: KeyCapProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);

  const followsTouches = onPressIn !== undefined || onPressOut !== undefined;
  const touchRef = useRef<string | null>(null);
  const [touchDown, setTouchDown] = useState(false);

  const handleTouchStart = (event: GestureResponderEvent) => {
    if (disabled || touchRef.current !== null) return;
    touchRef.current = String(event.nativeEvent.identifier);
    setTouchDown(true);
    onPressIn?.();
  };
  const handleTouchEnd = (event: GestureResponderEvent) => {
    if (touchRef.current !== String(event.nativeEvent.identifier)) return;
    touchRef.current = null;
    setTouchDown(false);
    onPressOut?.();
  };

  const ink =
    state === 'held'
      ? REMOTE_SCREEN_COLORS.modifierHeldText
      : state === 'oneShot' || state === 'locked' || state === 'pressed'
        ? REMOTE_SCREEN_COLORS.white
        : state === 'destructive'
          ? REMOTE_SCREEN_COLORS.danger
          : appearance.foreground;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{
        disabled,
        selected:
          accessibilitySelected ?? (state === 'oneShot' || state === 'locked' || state === 'held' ? true : undefined),
      }}
      disabled={disabled}
      onPress={onPress}
      onTouchStart={followsTouches ? handleTouchStart : undefined}
      onTouchEnd={followsTouches ? handleTouchEnd : undefined}
      onTouchCancel={followsTouches ? handleTouchEnd : undefined}
      onLongPress={onLongPress}
      delayLongPress={delayLongPress}
      style={({ pressed }) => [
        styles.keyCap,
        { height, flex },
        variant === 'primary' && state === 'idle' && styles.keyPrimary,
        tag !== undefined && styles.keyCapTagged,
        state === 'oneShot' && styles.keyOneShot,
        state === 'locked' && styles.keyLocked,
        state === 'held' && styles.keyHeld,
        state === 'pressed' && styles.keyPressed,
        (followsTouches ? touchDown : pressed) &&
          state === 'idle' &&
          (variant === 'primary' ? styles.keyPrimaryPressed : styles.keyPressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      {children ?? (
        <Text
          style={[styles.keyLabel, { color: ink }]}
          numberOfLines={1}
          maxFontSizeMultiplier={REMOTE_SCREEN_LAYOUT.labelMaxScale}
        >
          {label}
        </Text>
      )}
      {tag !== undefined ? (
        <Text style={[styles.keyTag, { color: ink }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {tag}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Compact inline shortcut badge (`24 pt` tall, `radius 6`) shown in Actions rows and Confirm dialogs. */
export function KeyBadge({ label, style }: { label: string; style?: StyleProp<ViewStyle> }) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={[styles.badge, style]}>
      <Text style={styles.badgeLabel} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </View>
  );
}

/** Horizontal cluster of inline `KeyBadge`s (4 pt apart). */
export function KeyBadgeRow({ keys }: { keys: readonly string[] }) {
  if (keys.length === 0) return null;
  return (
    <View style={badgeRowStyle.row}>
      {keys.map((key, index) => (
        <KeyBadge key={`${key}-${index}`} label={key} />
      ))}
    </View>
  );
}

const badgeRowStyle = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    keyCap: {
      minWidth: 0,
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: 4,
    },
    keyCapTagged: {
      flexDirection: 'column',
      gap: 1,
    },
    keyPrimary: {
      backgroundColor: appearance.primaryFill,
    },
    keyPrimaryPressed: {
      backgroundColor: appearance.primaryFillPressed,
    },
    keyOneShot: {
      backgroundColor: REMOTE_SCREEN_COLORS.modifierOneShot,
    },
    keyLocked: {
      backgroundColor: REMOTE_SCREEN_COLORS.modifierLocked,
      borderWidth: 1,
      borderColor: REMOTE_SCREEN_COLORS.modifierLockedBorder,
    },
    keyHeld: {
      backgroundColor: REMOTE_SCREEN_COLORS.modifierHeld,
    },
    keyPressed: {
      backgroundColor: REMOTE_SCREEN_COLORS.keyPressed,
    },
    keyLabel: {
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '600',
    },
    keyTag: {
      fontSize: 11,
      lineHeight: 12,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    disabled: {
      opacity: 0.4,
    },
    badge: {
      minWidth: 24,
      height: 24,
      paddingHorizontal: 6,
      borderRadius: 6,
      backgroundColor: REMOTE_SCREEN_COLORS.keyBadgeFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeLabel: {
      color: appearance.foreground,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
    },
  });
