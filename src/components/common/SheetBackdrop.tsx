/**
 * The tap-outside area of a sheet or card: fills the sheet's dimmed container behind the card. The card is a plain
 * `View` after it, so a tap on the card never reaches it.
 *
 * CDXC:Accessibility 2026-12-23 WHY: never wrap a card in a `Pressable` to close on a tap outside. iOS hides everything
 * inside an accessibility element, so VoiceOver read a whole form as one item. `accessible={false}` on the wrapper is
 * not enough: on Android a Pressable still gets a click listener (`focusable`) and, through the accessibility state it
 * always sends, a description joined from everything inside it, so TalkBack stops on the whole card.
 */

import { Pressable, StyleSheet } from 'react-native';

export type SheetBackdropProps = {
  onPress: () => void;
  /** The card has its own Close or Cancel, so screen readers skip this one; without, it is their "Close" button. */
  hasCloseButton: boolean;
};

export default function SheetBackdrop({ onPress, hasCloseButton }: SheetBackdropProps) {
  return (
    <Pressable
      style={StyleSheet.absoluteFill}
      onPress={onPress}
      {...(hasCloseButton
        ? { accessible: false, focusable: false }
        : { accessibilityRole: 'button' as const, accessibilityLabel: 'Close' })}
    />
  );
}
