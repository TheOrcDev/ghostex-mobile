/** Settings › Chat › Marked handovers: how the chat draws the sections an agent marks (see `MarkedSections.tsx`). */

import { useSettingsStore, type MarkedHandoversStyle } from '../../settings/store';
import { SettingsSection } from './SectionBoundary';
import { PickerRow, SettingsGroup, SettingsScreenLayout, SettingToggle } from './SettingsControls';

/** The desktop's Marked handovers style options, in its order, plus Plain text. */
export const MARKED_HANDOVERS_STYLES: { value: MarkedHandoversStyle; label: string }[] = [
  { value: 'labels', label: 'Coloured labels' },
  { value: 'rule', label: 'Thin left rule' },
  { value: 'badge', label: 'Coloured badge' },
  { value: 'plain', label: 'Plain text' },
];

export default function MarkedHandoversPage() {
  const style = useSettingsStore((state) => state.settings.markedHandoversStyle);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:marked-handovers">
        <SettingsGroup>
          <PickerRow
            label="Style"
            help={[
              'How the chat colours the sections an agent marks, such as ❓ Needs you, ✅ Done and ⚠️ Read this.',
              'Which agents mark them is set on the computer, in Settings › Chat › Marked handovers.',
            ]}
            sheetTitle="Marked handovers"
            options={MARKED_HANDOVERS_STYLES}
            value={style}
            onChange={(value) => setSetting('markedHandoversStyle', value)}
          />
          {style !== 'plain' ? (
            <SettingToggle settingKey="markedHandoversEmoji" label="Show marker emojis" dependent />
          ) : null}
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
