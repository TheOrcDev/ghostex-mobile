/**
 * Settings › Chat › Voice: which of the phone's own voices Read aloud speaks with
 * (`readAloudVoice`; `''` is the phone's default voice). Picking one says a sentence with it.
 *
 * CDXC:VoiceMode 2026-10-22 WHY: a phone's engine lists hundreds of voices in every language, so the list shows the phone's language and English (agents mostly answer in English), plus the chosen voice when it is in another language.
 */

import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';

import type { SpeechVoice, SpeechVoices } from '../../../modules/ghostex-native/src';
import { useSettingsStore } from '../../settings/store';
import { previewReadAloudVoice, readAloudVoices } from '../../voice/readAloud';
import { SettingsSection } from './SectionBoundary';
import { Caption, ChoiceRow, NoticeCard, SectionHeader, SettingsGroup, SettingsScreenLayout } from './SettingsControls';

/** The short name a voice goes by within its language: Google's `en-us-x-iob-local` is "iob". */
export function voiceVariant(voice: SpeechVoice): string {
  const variant = /-x-([a-z0-9]+)-(?:local|network)$/iu.exec(voice.name)?.[1];
  if (variant !== undefined) return variant;
  return /-language$/iu.test(voice.name) ? 'standard' : voice.name;
}

/**
 * One voice as a row label: its short name, and whether it needs the network or a download. An
 * online voice is never downloaded, though Google's engine marks it not installed too. An iPhone
 * voice has a name of its own ("Ava (Premium)").
 */
export function voiceLabel(voice: SpeechVoice): string {
  if (voice.label !== undefined && voice.label.length > 0) return voice.label;
  const note = voice.network ? 'online' : voice.notInstalled ? 'needs download' : null;
  return `Voice ${voiceVariant(voice)}${note !== null ? ` (${note})` : ''}`;
}

/** Where the phone's own voices are set up: the no-voice card and the page's captions. */
export function phoneVoiceSettings(os: string = Platform.OS): {
  noVoiceTitle: string;
  noVoice: string;
  openSettings: string;
  defaultVoice: string;
} {
  if (os === 'ios') {
    return {
      noVoiceTitle: 'No voice to read with',
      noVoice:
        'This phone has no voice for Read aloud. Add one in iPhone Settings › Accessibility › Spoken Content › Voices.',
      openSettings: 'Open iPhone Settings',
      defaultVoice:
        "The voice for this phone's language. More voices, and better ones, are in iPhone Settings › Accessibility › Spoken Content › Voices.",
    };
  }
  return {
    noVoiceTitle: 'No voice to read with',
    noVoice: 'This phone has no text-to-speech voice. Install one in Android Settings › Text-to-speech output.',
    openSettings: 'Open text-to-speech settings',
    defaultVoice: 'The voice set in Android Settings › Text-to-speech output.',
  };
}

/**
 * The no-voice card's button: Android opens its Text-to-speech output page; an iPhone app can only open the
 * Settings app (at Ghostex's own page), so the card names the path from there.
 */
function openPhoneVoiceSettings(): void {
  if (Platform.OS === 'android') {
    void Linking.sendIntent('com.android.settings.TTS_SETTINGS')
      .catch(() => Linking.openSettings())
      .catch(() => undefined);
  } else {
    void Linking.openSettings().catch(() => undefined);
  }
}

export default function ReadAloudVoicePage() {
  const selected = useSettingsStore((state) => state.settings.readAloudVoice);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const [answer, setAnswer] = useState<SpeechVoices | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void readAloudVoices()
      .catch(() => null)
      .then((voices) => {
        if (live) setAnswer(voices);
      });
    return () => {
      live = false;
    };
  }, []);

  const choose = (name: string) => {
    setSetting('readAloudVoice', name);
    previewReadAloudVoice();
  };

  if (answer === undefined) {
    return (
      <SettingsScreenLayout>
        <Caption>Reading this phone's voices…</Caption>
      </SettingsScreenLayout>
    );
  }
  if (answer === null) {
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="microphone-off"
          title={phoneVoiceSettings().noVoiceTitle}
          detail={phoneVoiceSettings().noVoice}
          action={{ label: phoneVoiceSettings().openSettings, onPress: openPhoneVoiceSettings }}
        />
      </SettingsScreenLayout>
    );
  }
  const shown = answer.voices.filter(
    (voice) => voice.language === answer.language || voice.language === 'en' || voice.name === selected,
  );
  const byLocale = new Map<string, SpeechVoice[]>();
  for (const voice of shown) {
    const group = byLocale.get(voice.localeLabel) ?? [];
    group.push(voice);
    byLocale.set(voice.localeLabel, group);
  }
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:readAloudVoice:default">
        <SettingsGroup>
          <ChoiceRow
            label="Phone's default voice"
            help={[
              phoneVoiceSettings().defaultVoice,
              'Picking a voice says a sentence with it. A voice marked online needs a connection; one that needs a download gets it the first time it speaks.',
            ]}
            selected={selected === ''}
            onPress={() => choose('')}
          />
        </SettingsGroup>
      </SettingsSection>
      {[...byLocale.entries()].map(([locale, voices]) => (
        <SettingsSection key={locale} name={`settings:readAloudVoice:${locale}`}>
          <VoiceGroup title={locale} voices={voices} selected={selected} onChoose={choose} />
        </SettingsSection>
      ))}
    </SettingsScreenLayout>
  );
}

function VoiceGroup({
  title,
  voices,
  selected,
  onChoose,
}: {
  title: string;
  voices: SpeechVoice[];
  selected: string;
  onChoose: (name: string) => void;
}) {
  return (
    <>
      <SectionHeader title={title} />
      <SettingsGroup>
        {voices.map((voice) => (
          <ChoiceRow
            key={voice.name}
            label={voiceLabel(voice)}
            selected={selected === voice.name}
            onPress={() => onChoose(voice.name)}
          />
        ))}
      </SettingsGroup>
    </>
  );
}
