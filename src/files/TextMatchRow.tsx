/**
 * One line Files' text search found, under its file's row: the line's number and the words around the match, the
 * match itself marked as in the desktop's Search view. A tap opens the file at that line.
 */

import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Masked } from '../broadcast/Masked';
import { DocsCopy } from '../copy';
import { FILE_LIST_DETAIL_SIZE } from '../docs/textSizes';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import type { BrowserFile } from './list';
import type { TextMatch } from './textSearch';

export const TextMatchRow = memo(function TextMatchRow({
  file,
  match,
  onOpen,
}: {
  file: BrowserFile;
  match: TextMatch;
  onOpen: (file: BrowserFile, line: number) => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  // Broadcast mode masks the line as a whole: a secret cut in pieces around the match would not be recognised.
  const whole = useBroadcastMode();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={DocsCopy.openAtLineHint}
      onPress={() => onOpen(file, match.line)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={styles.number}>{match.line}</Text>
      <Text style={styles.line} numberOfLines={2}>
        {whole ? (
          <Masked text={`${match.before}${match.matched}${match.after}`} />
        ) : (
          <>
            {match.before}
            <Text style={styles.match}>{match.matched}</Text>
            {match.after}
          </>
        )}
      </Text>
    </Pressable>
  );
});

/** "Show 12 more" under a file with more matching lines than it first lists. */
export function MoreMatchesRow({ count, onPress }: { count: number; onPress: () => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={styles.number} />
      <Text style={styles.more}>{DocsCopy.moreMatches(count)}</Text>
    </Pressable>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    row: { flexDirection: 'row', gap: 10, minHeight: 36, paddingLeft: 30, paddingRight: 14, paddingVertical: 8 },
    pressed: { backgroundColor: appearance.cardActive },
    number: {
      minWidth: 30,
      color: appearance.muted,
      fontSize: FILE_LIST_DETAIL_SIZE,
      lineHeight: 18,
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    line: { flex: 1, color: appearance.muted, fontSize: 13, lineHeight: 18 },
    match: { color: appearance.foreground, fontWeight: '600', backgroundColor: appearance.cardActive },
    more: { flex: 1, color: appearance.accent, fontSize: 13, lineHeight: 18 },
  });
