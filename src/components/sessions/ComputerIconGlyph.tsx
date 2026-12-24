/**
 * A computer's icon (machines/computerIcons.ts), drawn from the desktop's own drawings (computerIconPaths.ts), with
 * the letters set on it (`LetteredMark`). With or without letters it is as large as an account's logo with letters, so
 * every computer's icon has one size (the user's decision of 2026-12-24 in computer_icons.rs), and it takes no more
 * height than `size`, so no row grows.
 */

import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { ComputerLook } from '../../machines/computerLook';
import { LETTERED_LOGO_SIZE, LetteredMark } from '../common/LetteredMark';
import { COMPUTER_ICON_DRAWINGS } from './computerIconPaths';
import type { GlyphProps } from './icons';

function Drawing({ drawing, size, color }: GlyphProps & { drawing: string }) {
  const art = COMPUTER_ICON_DRAWINGS[drawing] ?? COMPUTER_ICON_DRAWINGS.desktop;
  if (art === undefined) return null;
  return (
    <Svg width={size} height={size} viewBox={art.viewBox} fill="none">
      {art.paths.map((path) =>
        art.filled ? (
          <Path key={path.d} d={path.d} transform={path.transform} fill={color} />
        ) : (
          <Path
            key={path.d}
            d={path.d}
            transform={path.transform}
            stroke={color}
            strokeWidth={art.strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ),
      )}
    </Svg>
  );
}

export function ComputerIconGlyph({ look, size, color }: GlyphProps & { look: ComputerLook }) {
  const logoSize = Math.max(size, LETTERED_LOGO_SIZE);
  return (
    <View style={{ flexShrink: 0, marginVertical: (size - logoSize) / 2 }}>
      {look.letters.length === 0 ? (
        <Drawing drawing={look.drawing} size={logoSize} color={color} />
      ) : (
        <LetteredMark
          logo={<Drawing drawing={look.drawing} size={logoSize} color={color} />}
          letters={look.letters}
          color={color}
          size={logoSize}
        />
      )}
    </View>
  );
}
