/**
 * A computer's icon (machines/computerIcons.ts), drawn from the desktop's own drawings (computerIconPaths.ts), with
 * the letters set on it (`LetteredMark`). With or without letters it is as large as the other icons of its place (the
 * user's decision of 2026-12-25 in the desktop's lettered_mark.rs, "the sizes of machine icons everywhere are massive"),
 * and it takes no more height than `size`, so no row grows.
 */

import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { ComputerLook } from '../../machines/computerLook';
import { LetteredMark } from '../common/LetteredMark';
import { COMPUTER_ICON_DRAWINGS } from './computerIconPaths';
import type { GlyphProps } from './icons';

/** The smallest it is drawn: the logo still shows around two letters. */
const MIN_SIZE = 14;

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
  const logoSize = Math.max(size, MIN_SIZE);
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
