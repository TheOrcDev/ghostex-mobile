/** The colour dots and the icon grid of the Space and project editors. */

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { COMMAND_ICONS } from '../../assets/tablerIcons.generated';
import { SpaceEditorCopy } from '../../copy/spaceEditor';
import { SPACE_COLORS, SPACE_COLOR_TILE_ICON } from '../../spaces/spaceDocument';
import type { SPACE_ICONS } from '../../spaces/spaceIcons';
import { GhostexStrokeWidth } from '../../theme/palette';
import type { Appearance } from '../../theme/useAppearance';
import { useSidebarInk } from '../sessions/rows';
import { spaceIconColor } from '../sessions/SpaceTabs';

/** The icon grid's cells, sized so whole columns fill the group. */
const CELL_MIN = 44;
/** The page's and the group's side margins, both sides. */
const SIDES = 56;
const FEW_ROWS = 2;

const sameColor = (a: string, b: string): boolean => {
  const plain = (color: string): string => (color.toLowerCase() === '#808080' ? '#4f5663' : color.toLowerCase());
  return plain(a) === plain(b);
};

export function ColorDots({
  color,
  onPick,
  appearance,
}: {
  color: string;
  onPick: (color: string) => void;
  appearance: Appearance;
}) {
  const ink = useSidebarInk();
  return (
    <View style={styles.colors}>
      {SPACE_COLORS.map(([value, label]) => {
        const on = sameColor(value, color);
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(value)}
            style={[styles.colorCell, { width: `${100 / 6}%` }]}
          >
            <View style={[styles.colorRing, on && { borderColor: appearance.foreground }]}>
              <View style={[styles.colorDot, { backgroundColor: spaceIconColor(value, ink) }]} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Two rows of `all`, the picked one among them, and the rest behind Show all icons. */
export function IconGrid({
  all,
  picked,
  onPick,
  color,
  appearance,
}: {
  all: typeof SPACE_ICONS;
  picked: string | null;
  onPick: (id: string) => void;
  /** What the icons are drawn in. */
  color: string;
  appearance: Appearance;
}) {
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const columns = Math.max(5, Math.floor((Math.min(width, 640) - SIDES) / CELL_MIN));
  const icons = useMemo(() => {
    if (open) return all;
    const few = all.slice(0, columns * FEW_ROWS);
    const shown = all.find(([id]) => id === picked);
    return shown === undefined || few.includes(shown) ? few : [...few.slice(0, -1), shown];
  }, [all, open, columns, picked]);
  return (
    <>
      <View style={styles.icons}>
        {icons.map(([id, label]) => {
          const on = id === picked;
          const Icon = COMMAND_ICONS[id] ?? COMMAND_ICONS.stack;
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ selected: on }}
              onPress={() => onPick(id)}
              style={[styles.iconCell, { width: `${100 / columns}%` }]}
            >
              {({ pressed }) => (
                <View
                  style={[
                    styles.iconTile,
                    (on || pressed) && { backgroundColor: appearance.neutralFill },
                    on && { borderColor: appearance.border },
                  ]}
                >
                  {id === SPACE_COLOR_TILE_ICON ? (
                    <View style={[styles.colorTile, { backgroundColor: color }]} />
                  ) : (
                    <Icon size={22} color={color} />
                  )}
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.more, pressed && styles.dimmed]}
      >
        <Text style={[styles.moreLabel, { color: appearance.accent }]}>
          {open ? SpaceEditorCopy.fewerIcons : SpaceEditorCopy.allIcons}
        </Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  colors: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  colorCell: { height: 44, alignItems: 'center', justifyContent: 'center' },
  colorRing: { padding: 3, borderRadius: 17, borderWidth: 2, borderColor: 'transparent' },
  colorDot: { width: 24, height: 24, borderRadius: 12 },
  icons: { flexDirection: 'row', flexWrap: 'wrap' },
  iconCell: { height: CELL_MIN, alignItems: 'center', justifyContent: 'center' },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 9,
    borderWidth: GhostexStrokeWidth,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorTile: { width: 20, height: 20, borderRadius: 5 },
  more: { alignSelf: 'flex-start', paddingVertical: 6 },
  moreLabel: { fontSize: 13.5, fontWeight: '500' },
  dimmed: { opacity: 0.6 },
});
