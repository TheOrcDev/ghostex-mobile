/**
 * What Files' search for words in files found, a card per file: the file with how many of its lines matched, then
 * those lines, one row each, with the line's number and the match marked as in the desktop's Search view. A tap on a
 * line opens the file at that line. The rows are the list's own (a card can be longer than the screen), so each one
 * draws its part of the card and the last one closes it.
 */

import { memo, useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { DocsCopy } from '../copy';
import { FILE_LIST_DETAIL_SIZE, FILE_VIEWER_CODE_SIZE } from '../docs/textSizes';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { colorWithOpacity, GhostexStrokeWidth } from '../theme/palette';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { BrowserFile } from './list';
import type { TextMatch } from './textSearch';

/** The card's corners, shared with the file's row on top of it (`FileRows.tsx`). */
export const MATCH_CARD_RADIUS = 12;
/** What a line's row spends beside its words: the list's margins, the card's padding and the number's column. */
const LINE_CHROME_WIDTH = 24 + 24 + 50;
/** A monospace character's width as part of its size, on both phones' system fonts. */
const CHARACTER_WIDTH = 0.602;

/** The words before a match, cut from the left when the match would otherwise end past the row's edge. */
export function wordsBefore(before: string, matched: string, characters: number): string {
  const room = Math.max(6, characters - Math.min(matched.length, characters) - 4);
  return before.length <= room ? before : `…${before.slice(before.length - room + 1).trimStart()}`;
}

export const TextMatchRow = memo(function TextMatchRow({
  file,
  match,
  last,
  onOpen,
}: {
  file: BrowserFile;
  match: TextMatch;
  /** The card's last row: it draws the card's bottom. */
  last: boolean;
  onOpen: (file: BrowserFile, line: number) => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const { width, fontScale } = useWindowDimensions();
  const characters = Math.floor(
    (Math.min(width, 720) - LINE_CHROME_WIDTH) / (FILE_VIEWER_CODE_SIZE * fontScale * CHARACTER_WIDTH),
  );
  // Broadcast mode masks the line as a whole: a secret cut in pieces around the match would not be recognised.
  const whole = useBroadcastMode();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={DocsCopy.openAtLineHint}
      onPress={() => onOpen(file, match.line)}
      style={({ pressed }) => [styles.part, last && styles.end, pressed && styles.pressed]}
    >
      <View style={styles.row}>
        <Text style={styles.number}>{match.line}</Text>
        <Text style={styles.line} numberOfLines={1}>
          {whole ? (
            <Masked text={`${match.before}${match.matched}${match.after}`} />
          ) : (
            <>
              {wordsBefore(match.before, match.matched, characters)}
              <Text style={styles.match}>{match.matched}</Text>
              {match.after}
            </>
          )}
        </Text>
      </View>
    </Pressable>
  );
});

/** "Show 12 more" at the end of a card with more matching lines than it first lists. */
export function MoreMatchesRow({ count, onPress }: { count: number; onPress: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.part, styles.end, pressed && styles.pressed]}
    >
      <View style={styles.row}>
        <Text style={styles.number} />
        <Text style={styles.more}>{DocsCopy.moreMatches(count)}</Text>
      </View>
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    part: {
      marginHorizontal: 12,
      paddingLeft: 12,
      borderColor: appearance.border,
      borderLeftWidth: GhostexStrokeWidth,
      borderRightWidth: GhostexStrokeWidth,
      backgroundColor: colorWithOpacity(appearance.card, 60),
      overflow: 'hidden',
    },
    end: {
      marginBottom: 10,
      borderBottomWidth: GhostexStrokeWidth,
      borderBottomLeftRadius: MATCH_CARD_RADIUS,
      borderBottomRightRadius: MATCH_CARD_RADIUS,
    },
    pressed: { backgroundColor: appearance.cardActive },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 44,
      paddingRight: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: appearance.border,
    },
    number: {
      minWidth: 26,
      color: appearance.muted,
      fontSize: FILE_LIST_DETAIL_SIZE,
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    line: {
      flex: 1,
      color: colorWithOpacity(appearance.foreground, 82),
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
      fontSize: FILE_VIEWER_CODE_SIZE,
      lineHeight: 20,
    },
    match: { color: appearance.foreground, fontWeight: '700', backgroundColor: appearance.primaryFill },
    more: { flex: 1, color: appearance.foreground, fontSize: 13.5, fontWeight: '600' },
  });
