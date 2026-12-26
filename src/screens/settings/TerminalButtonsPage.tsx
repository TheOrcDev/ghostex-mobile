/** Settings › Terminal › Buttons in the terminal: which buttons sit beside the terminal's text field. */

import { SettingsSection } from './SectionBoundary';
import { SettingsGroup, SettingsScreenLayout, SettingToggle } from './SettingsControls';
import { TERMINAL_BUTTONS } from './terminalButtons';

export default function TerminalButtonsPage() {
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:terminal-buttons">
        <SettingsGroup>
          {TERMINAL_BUTTONS.map(({ key, label }) => (
            <SettingToggle key={key} settingKey={key} label={label} />
          ))}
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
