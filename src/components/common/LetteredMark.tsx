/**
 * One or two letters over a logo: an account's letters on its agent's logo in the chat's model pill, a computer's on
 * its icon. Every place that shows either draws it here.
 *
 * CDXC:RemoteMachines 2026-12-24 SEE-ALSO: the user's decision ("exactly same look as that but for machine icons this
 * time") in packages/gx-core/src/computer_letters.rs, and the desktop's one drawing,
 * apps/desktop/src/app/window/native_modal_kit/lettered_mark.rs: the logo at 19 points and 30% under 11 point letters.
 * A computer's logo is as large as the other icons of its place (ComputerIconGlyph.tsx).
 */

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { GhostexUiScale } from '../../theme/palette';

/** The logo's size under letters. */
export const LETTERED_LOGO_SIZE = 19;

export function LetteredMark({
  logo,
  letters,
  color,
  size = LETTERED_LOGO_SIZE,
}: {
  /** The logo, `size` points wide. */
  logo: ReactNode;
  letters: string;
  color: string;
  size?: number;
}) {
  return (
    <View style={[styles.mark, { width: size, height: size }]}>
      <View style={styles.logo}>{logo}</View>
      {/* The icon doesn't grow with the system's text size, so its letters don't either. */}
      <Text allowFontScaling={false} numberOfLines={1} style={[styles.letters, { color }]}>
        {letters}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  logo: { ...StyleSheet.absoluteFill, opacity: 0.3, alignItems: 'center', justifyContent: 'center' },
  // Wider than the logo may be: an emoji or a "W" is never cut to dots.
  letters: {
    minWidth: 28,
    textAlign: 'center',
    fontFamily: 'Menlo',
    fontSize: GhostexUiScale.textMark,
    fontWeight: '600',
  },
});
