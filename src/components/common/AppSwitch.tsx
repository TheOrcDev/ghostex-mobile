import { Switch, type SwitchProps } from 'react-native';

import { useAppearance } from '../../theme/useAppearance';

/**
 * The switch in the app's colors, as the Settings pages draw it: a white knob on the accent when on, a grey one on a
 * track that shows on both light and dark pages when off. An iPhone paints the off track only from `ios_backgroundColor`.
 */
export function AppSwitch(props: Omit<SwitchProps, 'trackColor' | 'thumbColor' | 'ios_backgroundColor'>) {
  const appearance = useAppearance();
  return (
    <Switch
      {...props}
      trackColor={{ false: appearance.control, true: appearance.accent }}
      thumbColor={props.value ? (appearance.light ? '#ffffff' : appearance.foreground) : appearance.controlThumb}
      ios_backgroundColor={appearance.control}
    />
  );
}
