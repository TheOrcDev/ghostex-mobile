/**
 * A project's icon on a small tile of clear glass: the first letter of its name, or the letter or icon chosen for it.
 *
 * CDXC:Icons 2026-12-25 SEE-ALSO: the DECISION in apps/desktop/src/app/native_sidebar/project_tile.rs (the desktop's
 * tile, whose glass and colours these are).
 */

import { useId, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { COMMAND_ICONS } from '../../assets/tablerIcons.generated';
import { mixHexColors } from '../../theme/palette';

export function ProjectTile({
  title,
  glyph = '',
  color = '',
  size,
  light,
}: {
  title: string;
  /** The chosen icon's id; "" is the letter. */
  glyph?: string;
  /** "#rrggbb", or "" for the letter's own colour. */
  color?: string;
  size: number;
  light: boolean;
}) {
  const plain = light ? 'rgba(20,20,26,0.72)' : 'rgba(255,255,255,0.86)';
  // Towards the text a little, so a dark blue still reads on a dark list.
  const ink = color.length === 0 ? plain : light ? mixHexColors('#000000', color, 12) : mixHexColors('#ffffff', color, 30);
  const Glyph = glyph.length > 0 ? COMMAND_ICONS[glyph] : undefined;
  return (
    <Glass size={size} light={light}>
      {Glyph === undefined ? (
        <Text allowFontScaling={false} style={{ color: ink, fontSize: size * 0.66, lineHeight: size, fontWeight: '600' }}>
          {title.trim().charAt(0).toUpperCase() || '?'}
        </Text>
      ) : (
        <Glyph size={size * 0.68} color={ink} strokeWidth={2} />
      )}
    </Glass>
  );
}

/** A project's picture (`children`, sized `side`) in the letters' own rounded square; a see-through one shows its glass. */
export function PictureTile({ size, light, children }: { size: number; light: boolean; children: (side: number) => ReactNode }) {
  const side = size - 2 * glassLine(size);
  return (
    <Glass size={size} light={light}>
      <View style={{ width: side, height: side, borderRadius: ((5 * size) / 18) * (side / size), overflow: 'hidden' }}>
        {children(side)}
      </View>
    </Glass>
  );
}

const glassLine = (size: number): number => (0.75 * size) / 18;

function Glass({ size, light, children }: { size: number; light: boolean; children: ReactNode }) {
  const id = useId();
  const line = glassLine(size);
  return (
    <View style={[styles.tile, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#ffffff" stopOpacity={light ? 0.9 : 0.17} />
            <Stop offset="1" stopColor="#ffffff" stopOpacity={light ? 0.5 : 0.06} />
          </LinearGradient>
        </Defs>
        <Rect
          x={line / 2}
          y={line / 2}
          width={size - line}
          height={size - line}
          rx={(5 * size) / 18}
          fill={`url(#${id})`}
          stroke={light ? '#000000' : '#ffffff'}
          strokeOpacity={light ? 0.14 : 0.19}
          strokeWidth={line}
        />
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
});
