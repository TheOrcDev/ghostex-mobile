/**
 * Settings › Experience › Change one part: Chill, Regular or Advanced for one area of the app, and the switches the
 * presets set. A row is selected while its settings match a preset; one that matches none says so behind its i
 * (src/settings/experience.ts).
 */

import {
  areaPatch,
  EXPERIENCE_AREAS,
  EXPERIENCE_PRESETS,
  shownPreset,
  type ExperiencePreset,
} from '../../settings/experience';
import { useSettingsStore } from '../../settings/store';
import { SettingsSection } from './SectionBoundary';
import { SectionHeader, SegmentedRow, SettingsGroup, SettingsScreenLayout, ToggleRow } from './SettingsControls';

const OPTIONS = EXPERIENCE_PRESETS.map(({ value, label }) => ({ value, label }));

/** No segment selected: the row's settings match no preset (Custom). */
const NONE = '' as ExperiencePreset;

export default function ExperiencePartsPage() {
  const settings = useSettingsStore((state) => state.settings);
  const patchSettings = useSettingsStore((state) => state.patchSettings);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:experience-parts:areas">
        <SettingsGroup>
          {EXPERIENCE_AREAS.map((area) => {
            const shown = shownPreset(area.id, settings);
            return (
              <SegmentedRow
                key={area.id}
                label={area.label}
                help={
                  shown === null
                    ? ['Custom: its settings match none of the three.', area.description]
                    : area.description
                }
                options={OPTIONS}
                value={shown ?? NONE}
                onChange={(next) => patchSettings(areaPatch(area.id, next))}
              />
            );
          })}
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection name="settings:experience-parts:switches">
        <SectionHeader title="Switches" />
        <SettingsGroup>
          <ToggleRow
            label="Terminal button in the chat box"
            help="While it is off, Terminal View is in the ••• menu, and ••• turns red when the terminal has a problem."
            value={settings.chatComposerTerminalButton}
            onValueChange={(next) => setSetting('chatComposerTerminalButton', next)}
          />
          <ToggleRow
            label="Context ring in the chat box"
            help="While it is off, the context window is in ••• › More › Context window."
            value={settings.chatComposerContextRing}
            onValueChange={(next) => setSetting('chatComposerContextRing', next)}
          />
          <ToggleRow
            label="Calm Quiet View"
            help="The running turn stays one line with its time, and lines name only reports."
            value={settings.chatQuietView?.calm === true}
            onValueChange={(next) =>
              setSetting('chatQuietView', {
                ...(settings.chatQuietView ?? { coordinators: true, chats: true, expandLast: true, calm: false }),
                calm: next,
              })
            }
          />
          <ToggleRow
            label="Project icons"
            value={settings.sessionsShowProjectIcons}
            onValueChange={(next) => setSetting('sessionsShowProjectIcons', next)}
          />
          <ToggleRow
            label="Agent icons"
            value={settings.sessionsShowAgentIcons}
            onValueChange={(next) => setSetting('sessionsShowAgentIcons', next)}
          />
          <ToggleRow
            label="Last active times"
            value={settings.sessionsShowLastActive}
            onValueChange={(next) => setSetting('sessionsShowLastActive', next)}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
