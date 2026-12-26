/**
 * Settings › Dictation › Language: the language Dictate listens for on the computer picked in
 * Settings › Dictation ("auto" lets the recognizer tell). With a local model, the languages it doesn't
 * know say so.
 */

import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../../navigation/types';

import { useSettingsComputer } from '../../settings/settingsComputer';
import { changeDictate, useDictateStore } from '../../voice/dictateSettings';
import { SettingsSection } from './SectionBoundary';
import { openAddComputer } from './openAddComputer';
import { ChoiceRow, NoticeCard, SettingsGroup, SettingsScreenLayout } from './SettingsControls';
import { computerName } from './voiceComputer';

export default function DictateLanguagePage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { machine } = useSettingsComputer(true);
  const overview = useDictateStore((state) =>
    machine !== null && state.loadedFor === machine.id ? state.overview : null,
  );
  // Only a failed language change belongs here; another setting's shows on Settings › Dictation.
  const problem = useDictateStore((state) => (state.failedChange === 'language' ? state.problem : null));
  // The language last tapped: a failed change shows in its row.
  const [tried, setTried] = useState<string | null>(null);

  if (machine === null || overview === null) {
    return (
      <SettingsScreenLayout>
        {machine === null ? (
          <NoticeCard
            icon="device-desktop"
            title="No computer yet"
            detail="Dictate listens on your computer, which lists its languages. Add one to pick a language."
            action={{ label: 'Add a computer', onPress: openAddComputer }}
          />
        ) : (
          <NoticeCard
            icon="microphone"
            title="Languages not read yet"
            detail={`Settings › Computer › Dictation reads the languages from ${computerName(machine)}. Open it first, then come back.`}
            action={{ label: 'Open Dictation', onPress: () => navigation.navigate('SettingsPage', { page: 'dictation' }) }}
          />
        )}
      </SettingsScreenLayout>
    );
  }
  const { settings } = overview;
  const choose = (language: string) => {
    if (language === settings.language) return;
    setTried(language);
    void changeDictate(machine, { language }).then(() => {
      if (useDictateStore.getState().problem === null && navigation.canGoBack()) navigation.goBack();
    });
  };

  // In the tapped language's row, else the picked one's (a change made on Settings › Dictation).
  const problemRow =
    problem === null
      ? null
      : tried !== null && overview.languages.some((language) => language.code === tried)
        ? tried
        : settings.language;

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:dictateLanguage:list">
        <SettingsGroup>
          {overview.languages.map((language) => (
            <ChoiceRow
              key={language.code}
              label={language.label}
              selected={settings.language === language.code}
              onPress={() => choose(language.code)}
              card={
                problem !== null && problemRow === language.code
                  ? { tone: 'error', title: "Couldn't change the language", detail: problem }
                  : null
              }
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
