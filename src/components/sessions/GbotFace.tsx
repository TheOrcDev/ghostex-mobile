/**
 * A GBot's face (contract/gbots.ts `gbotFaceLook`): a ghost in the bot's colour with an expression, its emoji on a
 * soft circle of its colour, or the user's own picture; a paused bot's ghost sleeps and every face dims. The ghost is
 * the desktop's apps/desktop/assets/gbots/ghost.svg and its features the face-*.svg drawn in #161616 on top, as
 * paths here (40x40 view box).
 *
 * CDXC:GBots 2026-12-10 SEE-ALSO: apps/desktop/src/app/native_sidebar/gbots_space.rs `gbot_face` (the same face).
 */

import type { ReactElement } from 'react';
import { Image, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

import { colorWithOpacity } from '../../theme/palette';
import { gbotFaceLook, type GbotGhostFace } from '../../contract/gbots';

const FACE_INK = '#161616';
const PAUSED_OPACITY = 0.55;

const GHOST_BODY =
  'M7 35V19C7 10.7 12.8 5 20 5s13 5.7 13 14v16c0 1.2-1.3 1.8-2.2 1l-2.4-2.1c-.6-.5-1.4-.5-2 0l-2.3 2c-.6.5-1.4.5-2 0l-2.1-1.9c-.6-.5-1.4-.5-2 0l-2.1 1.9c-.6.5-1.4.5-2 0l-2.3-2c-.6-.5-1.4-.5-2 0L9.2 36C8.3 36.8 7 36.2 7 35z';

function Features({ expression }: { expression: GbotGhostFace }): ReactElement {
  switch (expression) {
    case 'happy':
      return (
        <G fill="none" stroke={FACE_INK} strokeLinecap="round">
          <Path d="M13 19c1-2.2 4-2.2 5 0M22 19c1-2.2 4-2.2 5 0" strokeWidth={2.2} />
          <Path d="M17 24.5c1.8 1.6 4.2 1.6 6 0" strokeWidth={2} />
        </G>
      );
    case 'wink':
      return (
        <G>
          <Ellipse cx={15.5} cy={18} rx={2.2} ry={3.2} fill={FACE_INK} />
          <Path d="M22 18.5h5" stroke={FACE_INK} strokeWidth={2.2} strokeLinecap="round" />
          <Path
            d="M17.5 24.5c1.5 1.2 3.5 1.2 5 0"
            stroke={FACE_INK}
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
          />
        </G>
      );
    case 'specs':
      return (
        <G>
          <Circle cx={15} cy={18.5} r={3.6} stroke={FACE_INK} strokeWidth={1.8} fill="none" />
          <Circle cx={25} cy={18.5} r={3.6} stroke={FACE_INK} strokeWidth={1.8} fill="none" />
          <Path d="M18.6 18.5h2.8" stroke={FACE_INK} strokeWidth={1.8} />
          <Circle cx={15} cy={18.5} r={1.2} fill={FACE_INK} />
          <Circle cx={25} cy={18.5} r={1.2} fill={FACE_INK} />
        </G>
      );
    case 'cheek':
      return (
        <G fill={FACE_INK}>
          <Ellipse cx={15.5} cy={17.5} rx={2.2} ry={3} />
          <Ellipse cx={24.5} cy={17.5} rx={2.2} ry={3} />
          <Ellipse cx={20} cy={24.5} rx={1.6} ry={1.9} />
        </G>
      );
    case 'sleepy':
      return (
        <Path
          d="M13 19.5c1 1.2 4 1.2 5 0M22 19.5c1 1.2 4 1.2 5 0"
          fill="none"
          stroke={FACE_INK}
          strokeWidth={2}
          strokeLinecap="round"
        />
      );
    default:
      return (
        <G fill={FACE_INK}>
          <Ellipse cx={15.5} cy={18} rx={2.2} ry={3.2} />
          <Ellipse cx={24.5} cy={18} rx={2.2} ry={3.2} />
        </G>
      );
  }
}

/** The ghost alone, in `color` with `expression` (the face picker's choices, the empty list). */
export function GbotGhost({
  color,
  expression = 'eyes',
  size,
  features = true,
}: {
  color: string;
  expression?: GbotGhostFace;
  size: number;
  /** Without them: the bare silhouette (a menu glyph, the empty list). */
  features?: boolean;
}): ReactElement {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Path d={GHOST_BODY} fill={color} />
      {features ? <Features expression={expression} /> : null}
    </Svg>
  );
}

export default function GbotFace({
  face,
  picture,
  color,
  paused = false,
  size,
}: {
  face: string | undefined;
  picture?: string;
  /** The bot's colour (contract/gbots.ts `gbotColorHex`). */
  color: string;
  paused?: boolean;
  size: number;
}): ReactElement {
  const look = gbotFaceLook(face, picture, paused);
  const dim = paused ? { opacity: PAUSED_OPACITY } : null;
  if (look.kind === 'picture') {
    return (
      <Image
        accessibilityIgnoresInvertColors
        source={{ uri: look.uri }}
        style={[{ width: size, height: size, borderRadius: size / 2 }, dim]}
      />
    );
  }
  if (look.kind === 'emoji') {
    return (
      <View
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: colorWithOpacity(color, 22),
            alignItems: 'center',
            justifyContent: 'center',
          },
          dim,
        ]}
      >
        <Text allowFontScaling={false} style={{ fontSize: size * 0.55, lineHeight: size * 0.75 }}>
          {look.emoji}
        </Text>
      </View>
    );
  }
  return (
    <View style={dim}>
      <GbotGhost color={color} expression={look.expression} size={size} />
    </View>
  );
}
