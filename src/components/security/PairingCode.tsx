/**
 * The code two devices show while one asks the other to let it in: every character in a box of its own, all the same
 * width, six of them in two groups. Every place on the phone that shows a PIN uses this one.
 *
 * CDXC:RemotePairing 2026-12-26 DECISION:
 * User: "we should never use these words we should show a code instead people are confused by these words thingy … we use
 * code not words, and show the characters of the code nice way pls". Words show only while one of the two runs a Ghostex
 * older than 13.7.0, which has no PIN to compare with; the text beside them says to update it.
 * SEE-ALSO: Ghostex apps/desktop/src/app/window/native_modal_kit/pairing_code.rs (the desktop's and the browser's),
 * server/src/ghostex_cli/code_boxes.rs (the terminal's).
 */

import { useMemo } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { MASK_SHORT_DOTS } from '../../broadcast/mask';
import { PairingCodeCopy } from '../../copy';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

/** `big` fills a screen's middle, `card` sits in a card, `small` goes in a row of a list. */
export type PairingCodeSize = 'big' | 'card' | 'small';

const SIZES = {
  big: { width: 62, height: 68, gap: 10, groupGap: 14, font: 32, line: 38, radius: 14, word: 28 },
  card: { width: 44, height: 50, gap: 8, groupGap: 10, font: 24, line: 30, radius: 10, word: 18 },
  small: { width: 26, height: 30, gap: 4, groupGap: 6, font: 16, line: 20, radius: 6, word: 15 },
} as const;
/** Six big boxes side by side on a narrow phone. */
const SIX = { ...SIZES.big, width: 48, height: 58, gap: 7, groupGap: 10, font: 28, line: 34 };

/** The boxes keep their size with large system text; the character may grow this much inside. */
const MAX_FONT_SCALE = 1.2;

export default function PairingCode({
  pin,
  words = [],
  size,
  testID,
}: {
  pin?: string | null;
  /** Shown only without a PIN: one of the two has an older Ghostex. */
  words?: readonly string[];
  size: PairingCodeSize;
  testID?: string;
}) {
  const appearance = useAppearance();
  const hidden = useBroadcastMode();
  const characters = Array.from((pin ?? '').trim().toUpperCase());
  const group = characters.length > 4 ? 3 : 4;
  const styles = useMemo(() => createStyles(appearance, size, group === 3), [appearance, size, group]);
  if (characters.length > 0) {
    return (
      <View
        style={styles.code}
        accessible
        accessibilityRole="text"
        accessibilityLabel={hidden ? PairingCodeCopy.hidden : `PIN: ${characters.join(', ')}`}
        testID={testID}
      >
        {characters.map((character, index) => (
          <View key={index} style={[styles.box, index > 0 && index % group === 0 ? styles.nextGroup : null]}>
            <Text style={styles.character} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {hidden ? '•' : character}
            </Text>
          </View>
        ))}
      </View>
    );
  }
  if (words.length === 0) return null;
  return (
    <View
      style={styles.words}
      accessible
      accessibilityRole="text"
      accessibilityLabel={hidden ? PairingCodeCopy.hidden : words.join(', ')}
      testID={testID}
    >
      {words.map((word, index) => (
        <Text key={`${index}:${word}`} style={styles.word}>
          {hidden ? MASK_SHORT_DOTS : word}
        </Text>
      ))}
    </View>
  );
}

function createStyles(appearance: Appearance, size: PairingCodeSize, six: boolean) {
  const look = six && size === 'big' ? SIX : SIZES[size];
  const start = size === 'small' ? 'flex-start' : 'center';
  return StyleSheet.create({
    code: { flexDirection: 'row', justifyContent: start, gap: look.gap, marginVertical: size === 'big' ? 0 : 4 },
    box: {
      flexShrink: 1,
      width: look.width,
      height: look.height,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: look.radius,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      backgroundColor: appearance.neutralFill,
    },
    nextGroup: { marginLeft: look.groupGap },
    character: {
      color: appearance.foreground,
      fontSize: look.font,
      lineHeight: look.line,
      fontWeight: '700',
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
    },
    words: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: start,
      columnGap: size === 'small' ? 10 : 18,
      rowGap: 4,
      marginVertical: size === 'big' ? 0 : 4,
    },
    word: { color: appearance.foreground, fontSize: look.word, lineHeight: look.word + 8, fontWeight: '600' },
  });
}
