/** What the search looks through, as a row of chips under its field; the words stay when another one is picked. */

import { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, type ScrollViewInstance } from 'react-native';

import { SearchCopy } from '../../../copy/search';
import { SEARCH_KINDS, kindLabel, type SearchKind } from '../../../search/kinds';
import { GhostexRadii, GhostexStrokeWidth } from '../../../theme/palette';
import { useAppearance, type Appearance } from '../../../theme/useAppearance';

export default function KindChips({ kind, onPick }: { kind: SearchKind; onPick: (kind: SearchKind) => void }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const row = useRef<ScrollViewInstance | null>(null);
  const places = useRef(new Map<SearchKind, number>());
  // A heading's "more" can pick a chip that is out of sight.
  useEffect(() => {
    const at = places.current.get(kind);
    if (at !== undefined) row.current?.scrollTo({ x: Math.max(0, at - 48), animated: true });
  }, [kind]);
  return (
    <ScrollView
      ref={row}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      accessibilityRole="tablist"
      accessibilityLabel={SearchCopy.kindsLabel}
      style={styles.row}
      contentContainerStyle={styles.chips}
    >
      {SEARCH_KINDS.map((entry) => {
        const active = entry === kind;
        return (
          <Pressable
            key={entry}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            hitSlop={{ top: 6, bottom: 6 }}
            style={({ pressed }) => [
              styles.chip,
              active ? styles.chipActive : null,
              pressed && !active ? styles.chipPressed : null,
            ]}
            onLayout={({ nativeEvent }) => places.current.set(entry, nativeEvent.layout.x)}
            onPress={() => onPick(entry)}
          >
            <Text style={[styles.label, active ? styles.labelActive : null]} numberOfLines={1}>
              {kindLabel(entry)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** The look of Find Prompts' filters (find/findStyles.ts). */
const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    row: {
      flexGrow: 0,
      flexShrink: 0,
      borderBottomWidth: GhostexStrokeWidth,
      borderBottomColor: appearance.border,
    },
    chips: { gap: 6, paddingHorizontal: 8, paddingVertical: 8 },
    chip: {
      height: 32,
      justifyContent: 'center',
      paddingHorizontal: 12,
      borderRadius: GhostexRadii.control,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    chipActive: { borderColor: appearance.mutedGlyph, backgroundColor: appearance.cardActive },
    chipPressed: { backgroundColor: appearance.card },
    label: { color: appearance.muted, fontSize: 13 },
    labelActive: { color: appearance.foreground },
  });
