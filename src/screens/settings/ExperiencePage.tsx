import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';

import {
  EXPERIENCE_PRESETS,
  experiencePatch,
  overallPreset,
  type ExperiencePreset,
} from '../../settings/experience';
import type { RootStackParamList } from '../../navigation/types';
import { useSettingsStore } from '../../settings/store';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  PickerRow,
  type RowCardSpec,
  SegmentedRow,
  SettingsGroup,
  SettingsScreenLayout,
} from './SettingsControls';
import { LANGUAGES, loadLanguageFile, t } from '../../i18n';
import { DOWNLOAD_FAILURE_SENTENCES, useLanguageFileStatus, type LanguageFileStatus } from '../../i18n/languageFile';

/** Each language in its own name, never translated. */
const LANGUAGE_OPTIONS = LANGUAGES.map(({ code, name }) => ({ value: code, label: name }));

const OPTIONS = EXPERIENCE_PRESETS.map(({ value, label }) => ({ value, label }));

/** No segment selected: the row's settings match no preset (Custom). */
const NONE = '' as ExperiencePreset;

/**
 * Settings › Experience: the app's language, and Chill, Regular or Advanced for this phone. Picking one writes that
 * preset's settings (src/settings/experience.ts, where the user's decisions are cited); Change one part opens
 * ExperiencePartsPage.tsx.
 *
 * CDXC:Experience 2026-12-24 DECISION: User (phone Settings page 2), of "One row, "Change one part". They follow Experience unless you change them, so most people never open it." The areas and switches were listed here before. Changing one still selects none of the three and says Custom (Q3284, 2026-11-15, "if i change settings below then it should not select any of the 3 main preset selections and should say "Custom" next to them"), now on that row.
 */
export default function ExperiencePage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const settings = useSettingsStore((state) => state.settings);
  const patchSettings = useSettingsStore((state) => state.patchSettings);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const languageFile = useLanguageFileStatus();
  const [languageDetails, setLanguageDetails] = useState(false);
  const overall = overallPreset(settings);

  return (
    <SettingsScreenLayout>
      {/*
        CDXC:Languages 2026-12-03 DECISION: the user picked "A Language row in Settings" (Q5830, "settings only"): the
        first row of Settings › Experience, as on the computer, with no prompt offering a language; English until one is
        picked (Q5831). Each language is listed in its own name.
      */}
      <SettingsSection name="settings:experience:language">
        <SettingsGroup>
          <PickerRow
            label="Language"
            help="The language of Ghostex's own menus and settings. Chats and what agents write stay as they are."
            value={settings.language}
            options={LANGUAGE_OPTIONS}
            onChange={(next) => setSetting('language', next)}
            card={languageFileCard(languageFile, settings.language, languageDetails, () =>
              setLanguageDetails((open) => !open),
            )}
          />
        </SettingsGroup>
        <LanguageFileStatusLine status={languageFile} language={settings.language} />
      </SettingsSection>
      <SettingsSection name="settings:experience:preset">
        <SettingsGroup>
          <SegmentedRow
            label="Experience"
            help={[
              'How much the chat box, chat and sidebar show. Each part follows it until you change that part.',
              ...EXPERIENCE_PRESETS.map((preset) => `${preset.label}: ${preset.description}`),
            ]}
            options={OPTIONS}
            value={overall ?? NONE}
            onChange={(next) => patchSettings(experiencePatch(next))}
          />
          <LinkRow
            title="Change one part"
            value={overall === null ? 'Custom' : undefined}
            onPress={() => navigation.navigate('SettingsPage', { page: 'experienceParts' })}
          />
        </SettingsGroup>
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
