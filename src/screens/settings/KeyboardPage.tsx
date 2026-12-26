import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Platform } from 'react-native';

import { CommandPadCopy } from '../../copy';
import { useSettingsStore } from '../../settings/store';
import type { RootStackParamList } from '../../navigation/types';
import { setChatEnterSends, useChatEnterSends } from '../../settingsSync/chatEnterSends';
import { SettingsSection } from './SectionBoundary';
import { BoolChoiceRow, LinkRow, SectionHeader, SettingsGroup, SettingsScreenLayout, SettingToggle } from './SettingsControls';

/**
 * The Befehlspad's switch (the key bar's `extraKeysToolbarVisible`, same meaning), key vibration and its nine
 * keys, then the editors whose keys fill its Keys and Agent layers (the design).
 */
function CommandPadSection() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const padOn = useSettingsStore((state) => state.settings.extraKeysToolbarVisible);

  return (
    <>
      <SettingsGroup>
        <SettingToggle
          settingKey="extraKeysToolbarVisible"
          label={CommandPadCopy.toggle}
          help={CommandPadCopy.settingsCaption}
        />
        <SettingToggle settingKey="keyBarHapticsEnabled" label={CommandPadCopy.vibration} />
        {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): the pad's keys and layers show only
            while the pad is on (TerminalScreen draws no key bar or pad while it is off). */}
        {padOn ? (
          <>
            <LinkRow
              title={CommandPadCopy.padKeys}
              dependent
              help={CommandPadCopy.padKeysDescription}
              onPress={() => navigation.navigate('CommandPadKeysEditor')}
            />
            <LinkRow
              title={CommandPadCopy.extraKeysLayout}
              dependent
              help={CommandPadCopy.extraKeysLayoutDescription}
              onPress={() => navigation.navigate('ExtraKeysEditor')}
            />
            <LinkRow
              title={CommandPadCopy.agentHotkeys}
              dependent
              help={CommandPadCopy.agentHotkeysDescription}
              onPress={() => navigation.navigate('AgentHotkeysEditor')}
            />
          </>
        ) : null}
      </SettingsGroup>
    </>
  );
}

export default function KeyboardPage() {
  const enterSends = useChatEnterSends();
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:keyboard:command-pad">
        <CommandPadSection />
      </SettingsSection>
      <SettingsSection name="settings:keyboard:hardware">
        <SectionHeader title="Hardware keyboard" />
        <SettingsGroup>
          <BoolChoiceRow
            label="Send with"
            help={[
              Platform.OS === 'ios'
                ? 'Return sends and Shift+Return adds a line, or Cmd+Return sends and Return adds a line.'
                : 'Return sends and Shift+Return adds a line, or Ctrl+Return sends and Return adds a line.',
              'Syncs with your computers. The on-screen keyboard is unchanged.',
            ]}
            choices={[
              ['Return', true],
              [Platform.OS === 'ios' ? 'Cmd+Return' : 'Ctrl+Return', false],
            ]}
            value={enterSends}
            onChange={setChatEnterSends}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
