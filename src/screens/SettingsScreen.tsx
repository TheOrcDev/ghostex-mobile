/**
 * Settings home: this phone's pages or the computer's, one row per page with what it is set to.
 * The pages themselves live in `./settings/` and open through the
 * `SettingsPage` route. On the iPhone Duo's inner display in landscape the
 * list stands beside the first page instead (`SettingsColumnsFrame`).
 *
 * CDXC:Settings 2026-09-25 DECISION: User (2026-09-25): "i want settings to be affected by selected colors the and to make contrast a slider and i want to have pages for settings and to move all the ″might be useless″ settings to advanced page (bunch of legacy settings there)". Settings is a home list of pages (Updates, Theme, Chat, Terminal, Keyboard, Sounds, Connection, Advanced), named after the desktop Settings where one exists. Advanced holds the settings carried over from the older Android app and the ones almost nobody changes (legacy terminal toggles, cursor, scrollback, terminal bell, the Web chat view and its font, the transcript width, sessions list opacity, SSH keep-alive); every setting keeps its stored key and behavior. Background Contrast is a slider, and every Settings page follows the Background Tint and Contrast.
 */

import { useNavigation } from '@react-navigation/native';
import { useEffect, useLayoutEffect } from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { useTwoColumns } from '../components/common/verticalBar/VerticalBarArea';
import type { RootStackParamList } from '../navigation/types';
import { useSettingsComputer } from '../settings/settingsComputer';
import { SETTINGS_PAGES } from './settings/pages';
import { SettingsColumnsFrame, SettingsPageList } from './settings/SettingsColumns';
import { DEFAULT_SETTINGS_PAGE } from './settings/columnRules';
import { SharedComputerButton } from './settings/SettingsComputerButton';
import { SettingsScreenLayout } from './settings/SettingsControls';
import { useSettingsSide } from './settings/settingsHome';
import { SettingsPageContent } from './settings/SettingsPageScreen';
import { ThemeResetHeaderButton } from './settings/ThemePage';
import { clearSettingsSearch } from './settings/search/SettingsSearch';

export default function SettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // The search's words last while Settings is open (Back from a result keeps them), not into the next visit.
  useEffect(() => clearSettingsSearch, []);
  // The computer list's rows show what the picked computer is set to, so the computer is picked here too.
  const twoColumns = useTwoColumns();
  const several = useSettingsComputer().machines.length > 1;
  const picks = useSettingsSide() === 'computer' && several && !twoColumns;
  useLayoutEffect(() => {
    navigation.setOptions({ headerRight: picks ? () => <SharedComputerButton /> : undefined });
  }, [navigation, picks]);

  return (
    <SettingsColumnsFrame
      title={SETTINGS_PAGES[DEFAULT_SETTINGS_PAGE].title}
      trailing={DEFAULT_SETTINGS_PAGE === 'theme' ? <ThemeResetHeaderButton /> : undefined}
      single={
        <SettingsScreenLayout>
          <SettingsPageList
            onOpen={(page, focus) => navigation.navigate('SettingsPage', { page, focus })}
            onOpenScreen={(screen) => navigation.navigate(screen)}
          />
        </SettingsScreenLayout>
      }
    >
      <SettingsPageContent page={DEFAULT_SETTINGS_PAGE} />
    </SettingsColumnsFrame>
  );
}
