import { useState } from 'react';

import {
  areaPatch,
  EXPERIENCE_AREAS,
  EXPERIENCE_PRESETS,
  experiencePatch,
  overallPreset,
  shownPreset,
  type ExperiencePreset,
} from '../../settings/experience';
import { useSettingsStore } from '../../settings/store';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  PickerRow,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
  ToggleRow,
  type RowCardSpec,
} from './SettingsControls';
import { LANGUAGES, loadLanguageFile, t } from '../../i18n';
import { DOWNLOAD_FAILURE_SENTENCES, useLanguageFileStatus, type LanguageFileStatus } from '../../i18n/languageFile';

/** Each language in its own name, never translated. */
const LANGUAGE_OPTIONS = LANGUAGES.map(({ code, name }) => ({ value: code, label: name }));

const OPTIONS = EXPERIENCE_PRESETS.map(({ value, label }) => ({ value, label }));

/** No segment selected: the row's settings match no preset (Custom). */
const NONE = '' as ExperiencePreset;

/**
 * Settings › Experience: Chill, Regular or Advanced for this phone, then one row per area. A row is selected while its
 * settings match a preset and says Custom when they match none; picking one writes that preset's settings
 * (src/settings/experience.ts, where the user's decisions are cited).
 *
 * CDXC:Experience 2026-11-15 DECISION: Q3284, "if i change settings below then it should not select any of the 3 main
 * preset selections and should say "Custom" next to them". The switches each preset sets are listed under it, so
 * every one can still be flipped alone.
 */
export default function ExperiencePage() {
  const settings = useSettingsStore((state) => state.settings);
  const patchSettings = useSettingsStore((state) => state.patchSettings);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const languageFile = useLanguageFileStatus();
  const [languageDetails, setLanguageDetails] = useState(false);
  const overall = overallPreset(settings);
  const described = EXPERIENCE_PRESETS.find((preset) => preset.value === overall)?.description;

  return (
    <SettingsScreenLayout>
      {/*
        CDXC:Languages 2026-12-03 DECISION: the user picked "A Language row in Settings" (Q5830, "settings only"): the
        first row of Settings › Experience, as on the computer, with no prompt offering a language; English until one is
        picked (Q5831). Each language is listed in its own name.
      */}
      <SettingsSection name="settings:experience:language">
        <PickerRow
          label="Language"
          subtitle="The language of Ghostex's own menus and settings. Chats and what agents write stay as they are."
          value={settings.language}
          options={LANGUAGE_OPTIONS}
          onChange={(next) => setSetting('language', next)}
          card={languageFileCard(languageFile, settings.language, languageDetails, () =>
            setLanguageDetails((open) => !open),
          )}
        />
        <LanguageFileStatusLine status={languageFile} language={settings.language} />
      </SettingsSection>
      <SettingsSection name="settings:experience:preset">
        <SectionHeader title="Experience" />
        <SegmentedRow
          label="Experience"
          options={OPTIONS}
          value={overall ?? NONE}
          onChange={(next) => patchSettings(experiencePatch(next))}
        />
        <Caption>
          {overall === null
            ? 'Custom: the areas below differ. Pick one to set them all.'
            : `${described ?? ''} Each area below follows it unless you pick one for it.`}
        </Caption>
      </SettingsSection>
      {EXPERIENCE_AREAS.map((area) => {
        const shown = shownPreset(area.id, settings);
        return (
          <SettingsSection key={area.id} name={`settings:experience:${area.id}`}>
            <SectionHeader title={area.label} />
            <SegmentedRow
              label={area.label}
              options={OPTIONS}
              value={shown ?? NONE}
              onChange={(next) => patchSettings(areaPatch(area.id, next))}
            />
            <Caption>{shown === null ? `Custom. ${area.description}` : area.description}</Caption>
          </SettingsSection>
        );
      })}
      <SettingsSection name="settings:experience:switches">
        <SectionHeader title="Switches" />
        <ToggleRow
          label="Mode in the chat box"
          detail="Off, the chat box shows no mode."
          value={settings.chatComposerModePicker}
          onValueChange={(next) => setSetting('chatComposerModePicker', next)}
        />
        <ToggleRow
          label="Terminal button in the chat box"
          detail="Off, Terminal View is in the ••• menu, and ••• turns red when the terminal has a problem."
          value={settings.chatComposerTerminalButton}
          onValueChange={(next) => setSetting('chatComposerTerminalButton', next)}
        />
        <ToggleRow
          label="Context ring in the chat box"
          detail="Off, it stays in ••• › More › Context window."
          value={settings.chatComposerContextRing}
          onValueChange={(next) => setSetting('chatComposerContextRing', next)}
        />
        <ToggleRow
          label="Calm Quiet View"
          detail="The running turn stays one line with its time, and lines name only reports."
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
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

function languageName(code: string): string {
  return LANGUAGES.find((language) => language.code === code)?.name ?? code;
}

function sizeLabel(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.ceil(bytes / 1000))} KB`;
}

/**
 * Under the Language row while the picked language's file downloads (src/i18n/languageFile.ts); a failed download is
 * the row's own error card (`languageFileCard`).
 *
 * CDXC:Languages 2026-12-03 DECISION: the user picked "Language row while downloading: status line", and the phone
 * follows the computer: "Downloading Deutsch (220 KB)…", then on failure "Couldn't download Deutsch, so Ghostex stays
 * in English." with Try again. The failure is a notice card inside the Language row since 2026-12-09
 * (CDXC:Settings 2026-12-09 on `RowCard` in SettingsControls.tsx).
 */
function LanguageFileStatusLine({ status, language }: { status: LanguageFileStatus; language: string }) {
  if (status.phase !== 'downloading' || status.code !== language) return null;
  return (
    <Caption>
      {t('Downloading {language} ({size})…')
        .replace('{language}', languageName(status.code))
        .replace('{size}', sizeLabel(status.sizeBytes))}
    </Caption>
  );
}

/**
 * The Language row's error card after the picked language's file failed to download: what happened and why, Try again,
 * and the raw error behind Details (CDXC:Languages 2026-12-10 in src/i18n/languageFile.ts), as on the computer.
 */
function languageFileCard(
  status: LanguageFileStatus,
  language: string,
  detailsOpen: boolean,
  toggleDetails: () => void,
): RowCardSpec | null {
  if (status.phase !== 'failed' || status.code !== language) return null;
  const plain = `${t("Couldn't download {language}, so Ghostex stays in English.").replace(
    '{language}',
    languageName(status.code),
  )} ${t(DOWNLOAD_FAILURE_SENTENCES[status.reason])}`;
  const raw = status.error.trim();
  return {
    tone: 'error',
    title: t('Language download failed'),
    detail: detailsOpen && raw !== '' ? `${plain}\n\n${raw}` : plain,
    action: { label: 'Try again', onPress: loadLanguageFile },
    secondaryAction: raw === '' ? null : { label: detailsOpen ? 'Hide details' : 'Details', onPress: toggleDetails },
  };
}
