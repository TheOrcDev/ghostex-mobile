import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, Text } from 'react-native';

import { t } from '../../i18n';
import type { RootStackParamList } from '../../navigation/types';
import {
  TERMINAL_FONT_SIZE_MAX,
  TERMINAL_FONT_SIZE_MIN,
  useSettingsStore,
} from '../../settings/store';
import { useTerminalStore } from '../../terminal/sessions';
import {
  LinkRow,
  SettingsGroup,
  SettingsScreenLayout,
  SettingToggle,
  StepperRow,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';
import { SettingsSection } from './SectionBoundary';
import { TERMINAL_BUTTONS } from './terminalButtons';

function ResetZoomRow() {
  const styles = useSettingsStyles();
  const row = useRowStyle();
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [row, pressed && styles.rowPressed]}
      onPress={() => useTerminalStore.getState().clearFontSizeOverrides()}
    >
      <Text style={styles.rowLabel}>Reset pinch-zoom sizes to default</Text>
    </Pressable>
  );
}

function FontSizeSection() {
  const fontSize = useSettingsStore((state) => state.settings.fontSize);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const hasFontOverrides = useTerminalStore((state) => Object.keys(state.fontSizeBySessionKey).length > 0);

  const stepFontSize = (delta: number): void => {
    setSetting('fontSize', Math.min(TERMINAL_FONT_SIZE_MAX, Math.max(TERMINAL_FONT_SIZE_MIN, fontSize + delta)));
  };

  return (
    <SettingsGroup>
      <StepperRow
        label="Font size"
        value={`${fontSize}`}
        canDecrease={fontSize > TERMINAL_FONT_SIZE_MIN}
        canIncrease={fontSize < TERMINAL_FONT_SIZE_MAX}
        onStep={stepFontSize}
      />
      {hasFontOverrides ? <ResetZoomRow /> : null}
    </SettingsGroup>
  );
}

function BehaviorSection() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const shown = useSettingsStore(({ settings }) => TERMINAL_BUTTONS.filter(({ key }) => settings[key]).length);
  return (
    <SettingsGroup>
      <SettingToggle settingKey="keepScreenOn" label="Keep screen on" />
      <SettingToggle settingKey="confirmTabClose" label="Confirm before closing tabs" />
      <SettingToggle settingKey="openUrlsOnTap" label="Open URLs on tap" />
      <LinkRow
        title="Buttons in the terminal"
        value={t('{count} of {total}').replace('{count}', String(shown)).replace('{total}', String(TERMINAL_BUTTONS.length))}
        onPress={() => navigation.navigate('SettingsPage', { page: 'terminalButtons' })}
      />
    </SettingsGroup>
  );
}

export default function TerminalPage() {
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:terminal:font-size">
        <FontSizeSection />
      </SettingsSection>
      <SettingsSection name="settings:terminal:behavior">
        <BehaviorSection />
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
