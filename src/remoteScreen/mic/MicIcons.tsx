/** Custom brand badge for the default macOS Skydive shortcut. */

import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type MicIconProps = {
  size?: number;
  color?: string;
};

/** Skydive blossom badge for the default macOS Skydive shortcut. */
export function SkydiveShortcutIcon({ size = 20, color = '#E6E4DE' }: MicIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="2" width="20" height="20" rx="5.5" fill="rgba(255,255,255,0.12)" />
      <Path
        d="M12 6.4a3.1 3.1 0 0 1 2.7 1.6 3.1 3.1 0 0 1 2.2 4.6 3.1 3.1 0 0 1-1.9 4.5 3.1 3.1 0 0 1-3 .5 3.1 3.1 0 0 1-4.8-1.4 3.1 3.1 0 0 1 0-4.4 3.1 3.1 0 0 1 2.1-4.6A3.1 3.1 0 0 1 12 6.4Z"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <Circle cx="12" cy="12" r="2.1" stroke={color} strokeWidth="1.4" />
    </Svg>
  );
}
