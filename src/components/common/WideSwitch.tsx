/**
 * The phone's wide "pick one of two or three" switch: one filled track across the screen, the picked half lighter.
 * Files uses it under its search bar. For more choices, or labels too long to share the width, use `SegmentedStrip`.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppearance, type Appearance } from '../../theme/useAppearance';

export default function WideSwitch<K extends string>({
  items,
  selected,
  onSelect,
  accessibilityLabel,
}: {
  items: readonly { key: K; label: string }[];
  selected: K;
  onSelect: (key: K) => void;
  accessibilityLabel: string;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={styles.track} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {items.map((item) => {
        const on = item.key === selected;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(item.key)}
            style={styles.slot}
          >
            {({ pressed }) => (
              <View style={[styles.choice, on ? styles.on : pressed ? styles.pressed : null]}>
                <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
                  {item.label}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    track: { flexDirection: 'row', height: 44, borderRadius: 12, backgroundColor: appearance.neutralFill },
    slot: { flex: 1, minWidth: 0, padding: 3 },
    choice: { flex: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
    on: { backgroundColor: appearance.primaryFill },
    pressed: { backgroundColor: appearance.neutralFill },
    label: { color: appearance.muted, fontSize: 14, fontWeight: '500' },
    labelOn: { color: appearance.foreground, fontWeight: '600' },
  });
