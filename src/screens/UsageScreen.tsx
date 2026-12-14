/**
 * Usage full screen: the Sessions bottom bar's Usage button (for the chosen computer), or a usage pane's content when
 * the Duo folds while it is the active pane (`src/panes/openFullScreen.ts`). The same body as the pane (`UsageView`),
 * titled just Usage like the pane (the computer chip and the Limits heading name the computers); Back returns to
 * where it was opened from.
 */

import { useLayoutEffect } from 'react';
import { AppearanceOverride } from '../theme/useAppearance';
import { SettingsBackdropScreen, useSettingsBackdrop } from '../theme/settingsBackdrop';

import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { PanesCopy } from '../copy';
import type { RootStackParamList } from '../navigation/types';

import UsageView from '../usage/UsageView';

type Props = NativeStackScreenProps<RootStackParamList, 'Usage'>;

export default function UsageScreen({ navigation, route }: Props) {
  // The Settings window's look (theme/settingsBackdrop.tsx): `content` paints the page and cards.
  const { appearance, content, overArt } = useSettingsBackdrop();
  const { machineId, paneKey } = route.params;
  const title = PanesCopy.usageType;

  useLayoutEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  return (
    <SettingsBackdropScreen appearance={appearance} overArt={overArt}>
      <AppearanceOverride.Provider value={content}>
        <UsageView
          key={machineId}
          machineId={machineId}
          placement={{ kind: 'screen' }}
          paneKey={paneKey ?? `usage:screen:${machineId}`}
        />
      </AppearanceOverride.Provider>
    </SettingsBackdropScreen>
  );
}
