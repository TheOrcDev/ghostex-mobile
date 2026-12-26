/**
 * Settings › Notifications › Agent finished sound and Agent needs you sound (approved mockup, Q5431): the computer's
 * sounds as a list; tapping one selects it and plays it once. Agent needs you sound also offers Same as finished.
 * The choices are in src/notifications/sounds.ts.
 */

import { GhostexNative } from '../../../modules/ghostex-native/src';
import { NotificationSoundsCopy } from '../../copy';
import {
  BUNDLED_SOUNDS,
  SAME_AS_FINISHED,
  STANDARD_SOUND,
  effectiveSound,
  soundFileBase,
} from '../../notifications/sounds';
import { useSettingsStore } from '../../settings/store';
import { SettingsSection } from './SectionBoundary';
import { ChoiceRow, SectionHeader, SettingsGroup, SettingsScreenLayout } from './SettingsControls';

/** Plays `sound` once: a bundled sound, or the phone's standard chime. */
function preview(sound: string): void {
  const base = soundFileBase(sound);
  if (base === null) {
    void GhostexNative.playAlertSound('attention').catch(() => undefined);
    return;
  }
  void GhostexNative.playSound(base).catch(() => undefined);
}

export default function SoundPickerPage({ kind }: { kind: 'finished' | 'needsYou' }) {
  const settings = useSettingsStore((state) => state.settings);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const key = kind === 'finished' ? 'finishedSound' : 'needsYouSound';
  const selected = settings[key];
  const choose = (sound: string) => {
    setSetting(key, sound);
    preview(effectiveSound(kind, { ...settings, [key]: sound }));
  };

  return (
    <SettingsScreenLayout>
      <SettingsSection name={`settings:${key}:list`}>
        <SettingsGroup>
          {kind === 'needsYou' ? (
            <ChoiceRow
              label={NotificationSoundsCopy.sameAsFinished}
              selected={selected === SAME_AS_FINISHED}
              onPress={() => choose(SAME_AS_FINISHED)}
            />
          ) : null}
          <ChoiceRow
            label={NotificationSoundsCopy.standard}
            selected={selected === STANDARD_SOUND}
            onPress={() => choose(STANDARD_SOUND)}
          />
        </SettingsGroup>
        <SectionHeader title={NotificationSoundsCopy.sectionSounds} />
        <SettingsGroup>
          {BUNDLED_SOUNDS.map((sound) => (
            <ChoiceRow
              key={sound.value}
              label={sound.label}
              selected={selected === sound.value}
              onPress={() => choose(sound.value)}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
