import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';

import type { RootStackParamList } from '../../navigation/types';
import {
  CHAT_TEXT_SCALE_MAX,
  CHAT_TEXT_SCALE_MIN,
  CHAT_TEXT_SCALE_STEP,
  normalizeChatTextScale,
  READ_ALOUD_RATES,
  useSettingsStore,
  type PreferredAgentInterface,
} from '../../settings/store';
import { overallPreset } from '../../settings/experience';
import { editSyncedEntry } from '../../settingsSync/settingsSync';
import { QUEUE_WHILE_WORKING_KEY, queueWhileWorking, useSyncedEntriesStore } from '../../settingsSync/syncedEntries';
import { VOICE_SUPPORTED } from '../../voice/conversation';
import { readAloudVoices, useReadAloudOnAnywhere } from '../../voice/readAloud';
import { MARKED_HANDOVERS_STYLES } from './MarkedHandoversPage';
import { UnsendRows } from './UnsendRows';
import { voiceLabel } from './ReadAloudVoicePage';
import { SettingsSection } from './SectionBoundary';
import {
  LinkRow,
  PickerRow,
  SectionHeader,
  SettingBoolChoice,
  SettingsGroup,
  SettingsScreenLayout,
  SettingToggle,
  StepperRow,
  ToggleRow,
} from './SettingsControls';

/** Same option order as the desktop app's Default Agent View control. */
const PREFERRED_AGENT_INTERFACE_ROWS: { value: PreferredAgentInterface; label: string }[] = [
  { value: 'terminal', label: 'Terminal' },
  { value: 'chat', label: 'Chat' },
];

/**
 * Text size: how big the chat's messages and code are on this phone, in steps of 10% from 80% to 150%, like the
 * terminal's font size row (the user's decision is on `chat/native/transcript/chatText.ts`).
 */
function TextSizeSection() {
  const scale = useSettingsStore((state) => state.settings.chatTextScale);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return (
    <SettingsSection name="settings:chat:text">
      <SettingsGroup>
        <StepperRow
          label="Text size"
          value={`${scale}%`}
          canDecrease={scale > CHAT_TEXT_SCALE_MIN}
          canIncrease={scale < CHAT_TEXT_SCALE_MAX}
          onStep={(delta) => setSetting('chatTextScale', normalizeChatTextScale(scale + delta * CHAT_TEXT_SCALE_STEP))}
        />
      </SettingsGroup>
    </SettingsSection>
  );
}

export default function ChatPage() {
  const preferredAgentInterface = useSettingsStore((state) => state.settings.preferredAgentInterface);
  const markedHandoversStyle = useSettingsStore((state) => state.settings.markedHandoversStyle);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const advanced = useSettingsStore((state) => overallPreset(state.settings) === 'advanced');
  const queues = useSyncedEntriesStore(queueWhileWorking);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <SettingsScreenLayout>
      <TextSizeSection />
      {/* CDXC:SessionChat 2026-11-24 DECISION:
          Native Chat is the default for all new users and terminal-based chat is never offered to new installs or
          users already on Chat. Keep this section visible only while an existing user's saved preference is still
          `'terminal'` so their preference is preserved and they still have a clean way to switch back to Chat. */}
      {preferredAgentInterface === 'terminal' ? (
        <SettingsSection name="settings:chat:default-agent-view">
          <SettingsGroup>
            <PickerRow
              label="Default agent view"
              help="Chat is the default for new chats. Your saved Terminal choice stays until you switch."
              options={PREFERRED_AGENT_INTERFACE_ROWS}
              value={preferredAgentInterface}
              onChange={(value) => setSetting('preferredAgentInterface', value)}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}
      {/* CDXC:Settings 2026-12-24 DECISION: User (phone Settings page 2): New chats open in and Queue while working move
          "From Advanced to here", Send with goes "To Keyboard, since it is only for a keyboard you plug in", and the
          marked sections are "One row, "Marked handovers", the computer's name for it" (MarkedHandoversPage.tsx). */}
      <SettingsSection name="settings:chat:messages">
        <SectionHeader title="Messages" />
        <SettingsGroup>
          <SettingBoolChoice
            settingKey="sessionChatDetailedView"
            label="New chats open in"
            help="Detailed view shows the work under each reply. In a chat, More actions › View changes it for that chat."
            choices={[
              ['Normal view', false],
              ['Detailed view', true],
            ]}
          />
          {advanced ? (
            <ToggleRow
              label="Queue while working"
              help={[
                'While the agent works, Send saves your message for its next turn. Hold the clock and choose Send now to send it right away.',
                'Syncs with your computers.',
              ]}
              value={queues}
              onValueChange={(on) => void editSyncedEntry(QUEUE_WHILE_WORKING_KEY, on)}
            />
          ) : null}
          <UnsendRows />
          <SettingToggle
            settingKey="sessionChatFileEditPreviews"
            label="Show file edit previews"
            help="Shows the first seven lines of code of each edit. Off, an edit shows only the file and how many lines changed."
          />
          <SettingToggle settingKey="sessionChatMutedThinking" label="Grey thinking" />
          <SettingToggle
            settingKey="chatToolCallLines"
            label="Tool call lines (experimental)"
            help={[
              'Draws each run of tool calls as one quiet line that says what the agent did. Tap the line to see the calls.',
              "If the computer's Agent work is Reduced or Quiet, that look is used here instead.",
            ]}
          />
          <LinkRow
            title="Marked handovers"
            value={MARKED_HANDOVERS_STYLES.find(({ value }) => value === markedHandoversStyle)?.label}
            onPress={() => navigation.navigate('SettingsPage', { page: 'markedHandovers' })}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection name="settings:chat:read-aloud">
        <ReadAloudRows />
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

/**
 * Read aloud's Voice and Speed on this phone, shown while a configured computer has Read aloud on.
 *
 * CDXC:VoiceMode 2026-10-22 WHY: the phone's voices are not the computer's, so Voice and Speed are the phone's own settings and never synced (spec 6.4). They are two rows on Settings › Chat like the desktop's (the user's Q26 for the desktop), and Speed offers the desktop's choices, 0.75x to 2x.
 */
function ReadAloudRows() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const onAnywhere = useReadAloudOnAnywhere();
  const shown = VOICE_SUPPORTED && onAnywhere;
  const voice = useSettingsStore((state) => state.settings.readAloudVoice);
  const rate = useSettingsStore((state) => state.settings.readAloudRate);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const [voiceName, setVoiceName] = useState<string | null>(null);

  useEffect(() => {
    if (!shown || voice === '') {
      setVoiceName(null);
      return undefined;
    }
    let live = true;
    void readAloudVoices()
      .catch(() => null)
      .then((answer) => {
        const match = answer?.voices.find((entry) => entry.name === voice);
        if (live) setVoiceName(match === undefined ? voice : `${match.localeLabel}, ${voiceLabel(match)}`);
      });
    return () => {
      live = false;
    };
  }, [shown, voice]);

  if (!shown) return null;
  return (
    <>
      <SectionHeader title="Read aloud" />
      <SettingsGroup>
        <LinkRow
          title="Voice"
          help="The voice this phone reads replies with, from Read aloud on a reply or Auto-read in a chat's ⋯ menu."
          value={voice === '' ? "Phone's default" : (voiceName ?? voice)}
          onPress={() => navigation.navigate('SettingsPage', { page: 'readAloudVoice' })}
        />
        <PickerRow
          label="Speed"
          sheetTitle="Read-aloud speed"
          options={READ_ALOUD_RATES.map((value) => ({ value, label: `${value}x` }))}
          value={rate}
          onChange={(value) => setSetting('readAloudRate', value)}
        />
      </SettingsGroup>
    </>
  );
}
