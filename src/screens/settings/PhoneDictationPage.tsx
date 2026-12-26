/** Settings › Dictation on the This phone list: what this phone does when you dictate. The computer's side is DictationPage.tsx. */

import { useEffect, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform } from 'react-native';

import { downloadLiveWordsLanguage, liveWordsMissingLanguage } from '../../voice/dictation';
import {
  loadPhoneDictation,
  phoneRecognizerAvailable,
  phoneRecognizesOffline,
  setPhoneDictation,
  usePhoneDictationStore,
} from '../../voice/phoneDictation';
import { SettingsSection } from './SectionBoundary';
import { LinkRow, SettingsGroup, SettingsScreenLayout, ToggleRow } from './SettingsControls';

/**
 * The phone's own settings: Dictate on this phone (`voice/phoneDictation.ts`) and the microphone.
 *
 * CDXC:Dictate 2026-12-03 DECISION: User (Q5444): "Build same one they have but not enabled unless user enables it";
 * the page the user answered (Q5832) put it here: a "Dictate on this phone" switch, off by default, in Settings › Dictation
 * › This phone, saying it is faster but less accurate than the computer. Since 2026-12-24 that is Settings › Dictation on
 * the This phone list (VoiceAgentPage.tsx has the decision).
 */
export default function PhoneDictationPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const onPhone = usePhoneDictationStore((state) => state.enabled);
  useEffect(() => {
    void loadPhoneDictation();
  }, []);
  const recognizer = phoneRecognizerAvailable();

  // Android says whether it is allowed without asking; an iPhone would ask, so it is not read there.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).then(setAllowed, () => setAllowed(null));
  }, []);

  // Read again when the app is back in front: the download's page is Android's own.
  const [missingLanguage, setMissingLanguage] = useState<string | null>(null);
  useEffect(() => {
    const read = () => void liveWordsMissingLanguage().then(setMissingLanguage);
    read();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => subscription.remove();
  }, []);

  return (
    <SettingsScreenLayout>
    <SettingsSection name="settings:phone-dictation">
      <SettingsGroup>
        {recognizer || onPhone ? (
          <ToggleRow
            label="Dictate on this phone"
            help={[
              `This phone turns what you dictate into text. That is faster but less accurate than Hex or Superwhisper on your computer.${phoneRecognizesOffline() ? ' It works offline.' : ''}`,
              "While it is off, the phone records and the chat's computer writes the text.",
            ]}
            value={onPhone}
            onValueChange={(enabled) => void setPhoneDictation(enabled)}
          />
        ) : null}
        {missingLanguage !== null && !onPhone ? (
          <LinkRow
            title="Show words while you talk"
            description={`Needs a language download first (${missingLanguage})`}
            help="Shows your words as you say them. The phone downloads the language once; your computer still writes the final text."
            onPress={() => void downloadLiveWordsLanguage()}
          />
        ) : null}
        <LinkRow
          title="Microphone"
          value={allowed === null ? undefined : allowed ? 'Allowed' : 'Not allowed'}
          external
          onPress={() => void Linking.openSettings().catch(() => undefined)}
        />
      </SettingsGroup>
    </SettingsSection>
    </SettingsScreenLayout>
  );
}
