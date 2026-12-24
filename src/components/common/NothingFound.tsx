/**
 * What a search shows when it found nothing: an icon, what was looked for, and one line of advice, in the middle of
 * the empty list.
 *
 * CDXC:Mobile 2026-12-24 DECISION: User picked "Say “nothing found” once" from the pictures: no "0 matches" heading above it and no Clear button under it, since the search field's × already clears.
 */

import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Glyph } from '../../chat/native/cards/icons';
import { useAppearance, type Appearance } from '../../theme/useAppearance';

export default function NothingFound({ title, detail }: { title: string; detail: string }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Glyph name="file-search" size={28} color={appearance.muted} />
      <Text style={styles.title} numberOfLines={3}>
        {title}
      </Text>
      <Text style={styles.detail}>{detail}</Text>
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    box: { alignItems: 'center', gap: 6, paddingHorizontal: 32, paddingTop: 52, paddingBottom: 24 },
    title: {
      color: appearance.foreground,
      fontSize: 16,
      lineHeight: 21,
      fontWeight: '600',
      textAlign: 'center',
      marginTop: 6,
    },
    detail: { color: appearance.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  });
