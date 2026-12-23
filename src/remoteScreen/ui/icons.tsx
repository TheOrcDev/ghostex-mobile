/**
 * Icons for the Remote screen viewer: generated Tabler outline glyphs (`REMOTE_SCREEN_ICONS`),
 * the viewer page's own trackpad glyph (`voxl web/index.html #tp-btn`), and re-exports of the
 * existing terminal key icons (`src/components/terminal/icons.tsx`).
 */

import Svg, { Path } from 'react-native-svg';

import { REMOTE_SCREEN_ICONS } from '../../assets/tablerIcons.generated';
export {
  ArrowIcon,
  HashIcon,
  KeyboardDismissIcon,
  KeyboardIcon,
  PadIcon,
  ReturnIcon,
  TabKeyIcon,
  type ArrowDirection,
  type IconProps,
} from '../../components/terminal/icons';

export type RemoteScreenIconName = keyof typeof REMOTE_SCREEN_ICONS;

export type RemoteScreenIconProps = {
  name: RemoteScreenIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
};

/** Draws one outline Tabler icon from the app's generated icon table. */
export function RemoteScreenIcon({ name, size = 20, color = '#E6E4DE', strokeWidth = 1.9 }: RemoteScreenIconProps) {
  const Icon = REMOTE_SCREEN_ICONS[name];
  if (Icon === undefined) return null;
  return <Icon size={size} color={color} strokeWidth={strokeWidth} />;
}

/** Outline globe glyph for the macOS `fn` / Globe modifier key cap. */
export function GlobeIcon({
  size = 15,
  color = '#E6E4DE',
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  const Icon = REMOTE_SCREEN_ICONS.world;
  return <Icon size={size} color={color} strokeWidth={strokeWidth} />;
}

/** The viewer page's own trackpad glyph (`voxl web/index.html #tp-btn`). */
export function TrackpadIcon({
  size = 20,
  color = '#E6E4DE',
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M19 4H5C3.89543 4 3 4.89543 3 6V18C3 19.1046 3.89543 20 5 20H19C20.1046 20 21 19.1046 21 18V6C21 4.89543 20.1046 4 19 4Z" />
      <Path d="M3 15H21M12 15V20" />
    </Svg>
  );
}

/** Compact audio waveform glyph for Voice / Microphone indicators. */
export function WaveformIcon({
  size = 20,
  color = '#E6E4DE',
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M 4 10 v 4 M 8 7 v 10 M 12 4 v 16 M 16 7 v 10 M 20 10 v 4" />
    </Svg>
  );
}
