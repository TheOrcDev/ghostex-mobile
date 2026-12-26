/**
 * Settings › Voice Agent on the This phone list: the waiting music in calls on this phone (`voice/waitingMusic.ts`),
 * its volume and its song. Saved on this phone, so it shows without a computer too. How calls work is the computer's
 * (VoiceAgentPage.tsx).
 *
 * CDXC:VoiceMode 2026-12-24 DECISION: User (phone Settings pages 2 and 3), of "One "Song" row and the volume, shown only while Waiting music is on.": the volume and the songs hide while Waiting music is off (the rule of 2026-11-14 in AGENTS.md); before, they showed so they could be set and previewed first.
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect } from 'react';

import type { RootStackParamList } from '../../navigation/types';
import { useAppUpdateStore } from '../../updates/appUpdateStore';
import {
  changeWaitingMusic,
  loadWaitingMusic,
  useWaitingMusicStore,
  waitingMusicSupported,
  WAITING_MUSIC_PIECES,
  WAITING_MUSIC_VOLUME_MAX,
  WAITING_MUSIC_VOLUME_MIN,
} from '../../voice/waitingMusic';
import { SETTINGS_PAGE_ORDER } from './pages';
import { SettingsSection } from './SectionBoundary';
import { LinkRow, NoticeCard, SettingsGroup, SettingsScreenLayout, SettingsSlider, ToggleRow } from './SettingsControls';

export default function PhoneVoiceAgentPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const settings = useWaitingMusicStore((state) => state.settings);
  const loaded = useWaitingMusicStore((state) => state.loaded);

  useEffect(() => {
    void loadWaitingMusic();
  }, []);

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:phone-voice-agent">
        {!waitingMusicSupported() ? (
          <NoticeCard
            icon="download"
            title="Update the app for waiting music"
            detail="This phone's Ghostex app is too old to play waiting music in calls."
            // Only builds that update themselves have Settings › Updates (an App Store build updates from the store).
            action={
              SETTINGS_PAGE_ORDER.includes('updates')
                ? {
                    label: 'Check for app updates',
                    onPress: () => {
                      void useAppUpdateStore.getState().checkForUpdates();
                      navigation.navigate('SettingsPage', { page: 'updates' });
                    },
                  }
                : null
            }
          />
        ) : loaded ? (
          <SettingsGroup>
            <ToggleRow
              label="Waiting music"
              help="Plays quietly in a call while the agent thinks or runs a tool for longer than 1.5 seconds. It fades out when the agent speaks or you talk."
              value={settings.enabled}
              onValueChange={(enabled) => void changeWaitingMusic({ enabled })}
            />
            {settings.enabled ? (
              <>
                <LinkRow
                  title="Song"
                  dependent
                  value={WAITING_MUSIC_PIECES.find((piece) => piece.id === settings.piece)?.title}
                  onPress={() => navigation.navigate('SettingsPage', { page: 'waitingMusicSong' })}
                />
                <SettingsSlider
                  label="Waiting music volume"
                  dependent
                  minimumValue={WAITING_MUSIC_VOLUME_MIN}
                  maximumValue={WAITING_MUSIC_VOLUME_MAX}
                  // Stepless; 5 % is only how far a VoiceOver or TalkBack swipe moves it.
                  step={5}
                  continuous
                  value={settings.volumePercent}
                  valueLabel={`${Math.round(settings.volumePercent)}%`}
                  onValueChange={(volumePercent) => void changeWaitingMusic({ volumePercent })}
                />
              </>
            ) : null}
          </SettingsGroup>
        ) : null}
      </SettingsSection>
    </SettingsScreenLayout>
  );
}
