/**
 * Key-value details panel (sessions-drawer.md §§2-4): modal bottom sheet with
 * a title, muted subtitle, and label/value rows ("-" for blanks is the
 * caller's responsibility). Half folded like a laptop it starts below the fold and its rows scroll inside.
 */

import { useMemo } from 'react';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { useFoldSheetMaxHeight } from './foldAvoidance';
import { useVerticalBarSpace } from './verticalBar/VerticalBarArea';

import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';

export type DetailsEntry = {
  label: string;
  value: string;
};

export type DetailsSheetProps = {
  visible: boolean;
  title: string;
  subtitle?: string;
  entries: DetailsEntry[];
  onClose: () => void;
};

export default function DetailsSheet({ visible, title, subtitle, entries, onClose }: DetailsSheetProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const bar = useVerticalBarSpace();
  const foldMaxHeight = useFoldSheetMaxHeight({ avoidsKeyboard: false });
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, bar.padding]} onPress={onClose}>
        <Pressable
          style={[styles.sheet, foldMaxHeight !== undefined && { maxHeight: foldMaxHeight }]}
          onPress={(event) => event.stopPropagation()}
        >
          <Text style={styles.title} numberOfLines={1}>
            <Masked text={title} />
          </Text>
          {subtitle !== undefined && subtitle.length > 0 ? (
            <Text style={styles.subtitle}>
              <Masked text={subtitle} />
            </Text>
          ) : null}
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {entries.map((entry) => (
              <View key={entry.label} style={styles.row}>
                <Text style={styles.rowLabel}>{entry.label}</Text>
                <Text selectable style={styles.rowValue}>
                  {entry.value.length > 0 ? <Masked text={entry.value} /> : '-'}
                </Text>
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const createStyles = (appearance: Appearance) => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: appearance.background,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    paddingTop: 14,
    paddingBottom: 24,
    paddingHorizontal: 12,
    maxHeight: '80%',
  },
  title: {
    color: appearance.foreground,
    fontSize: 15,
    fontWeight: 'bold',
    paddingHorizontal: 4,
  },
  subtitle: {
    color: appearance.muted,
    fontSize: 12,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  list: {
    marginTop: 10,
  },
  listContent: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    minHeight: 36,
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: GhostexRadii.row,
    backgroundColor: appearance.card,
    borderWidth: GhostexStrokeWidth,
    borderColor: appearance.border,
    gap: 12,
  },
  rowLabel: {
    color: appearance.muted,
    fontSize: 12,
    width: 110,
  },
  rowValue: {
    flex: 1,
    color: appearance.foreground,
    fontSize: 12,
  },
});
