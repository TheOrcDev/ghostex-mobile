import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import type { RootStackParamList } from '../../navigation/types';
import {
  CHAT_TEXT_SCALE_MAX,
  CHAT_TEXT_SCALE_MIN,
  CHAT_TEXT_SCALE_STEP,
  normalizeChatTextScale,
  READ_ALOUD_RATES,
  useSettingsStore,
  type MarkedHandoversStyle,
  type PreferredAgentInterface,
} from '../../settings/store';
import { setChatEnterSends, useChatEnterSends } from '../../settingsSync/chatEnterSends';
import { VOICE_SUPPORTED } from '../../voice/conversation';
import { readAloudVoices, useReadAloudOnAnywhere } from '../../voice/readAloud';
import { AgentSessionModeRows } from './AgentSessionModeRows';
import { ClaudeCompactionRows } from './ClaudeCompactionRows';
import { NoProjectFolderRows } from './NoProjectFolderRows';
// Text size's stepper, imported apart from the other controls.
import { StepperRow } from './SettingsControls';
import { UnsendRows } from './UnsendRows';
import { voiceLabel } from './ReadAloudVoicePage';
import { SettingsSection } from './SectionBoundary';
import {
  BoolChoiceRow,
  Caption,
  LinkRow,
  PickerRow,
  SectionHeader,
  SettingsScreenLayout,
  SettingToggle,
} from './SettingsControls';

/** Same option order as the desktop app's Default Agent View control. */
const PREFERRED_AGENT_INTERFACE_ROWS: { value: PreferredAgentInterface; label: string }[] = [
  { value: 'terminal', label: 'Terminal' },
  { value: 'chat', label: 'Chat' },
];

/** The desktop's Marked sections style options, in its order, plus Plain text (see `MarkedSections.tsx`). */
const MARKED_HANDOVERS_STYLE_ROWS: { value: MarkedHandoversStyle; label: string }[] = [
  { value: 'labels', label: 'Coloured labels' },
  { value: 'rule', label: 'Thin left rule' },
  { value: 'badge', label: 'Coloured badge' },
  { value: 'plain', label: 'Plain text' },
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
      <SectionHeader title="Text" />
      <StepperRow
        label="Text size"
        value={`${scale}%`}
        canDecrease={scale > CHAT_TEXT_SCALE_MIN}
        canIncrease={scale < CHAT_TEXT_SCALE_MAX}
        onStep={(delta) => setSetting('chatTextScale', normalizeChatTextScale(scale + delta * CHAT_TEXT_SCALE_STEP))}
      />
      <Caption>
        How big the chat's messages and code are on this phone. The phone's own text size applies on top.
      </Caption>
    </SettingsSection>
  );
}

export default function ChatPage() {
  const preferredAgentInterface = useSettingsStore((state) => state.settings.preferredAgentInterface);
  const markedHandoversStyle = useSettingsStore((state) => state.settings.markedHandoversStyle);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const chatEnterSends = useChatEnterSends();

  return (
    <SettingsScreenLayout>
      <TextSizeSection />
      {/* CDXC:SessionChat 2026-11-24 DECISION:
          Native Chat is the default for all new users and terminal-based chat is never offered to new installs or
          users already on Chat. Keep this section visible only while an existing user's saved preference is still
          `'terminal'` so their preference is preserved and they still have a clean way to switch back to Chat. */}
      {preferredAgentInterface === 'terminal' ? (
        <SettingsSection name="settings:chat:default-agent-view">
          <SectionHeader title="Default agent view" />
          <PickerRow
            label="View"
            sheetTitle="Default agent view"
            options={PREFERRED_AGENT_INTERFACE_ROWS}
            value={preferredAgentInterface}
            onChange={(value) => setSetting('preferredAgentInterface', value)}
          />
          <Caption>
            Native Chat is now the default for new chats. Switch to Chat above at any time; your saved Terminal choice
            stays active until you switch.
          </Caption>
        </SettingsSection>
      ) : null}
      <SettingsSection name="settings:chat:messages">
        <SectionHeader title="Messages" />
        <UnsendRows />
        <SettingToggle settingKey="sessionChatFileEditPreviews" label="Show file edit previews" />
        <Caption>Show the first seven code lines instead of only the path and change counts.</Caption>
        <SettingToggle settingKey="sessionChatMutedThinking" label="Grey thinking" />
        <Caption>Show the agent's thinking in grey, so it reads apart from the agent's replies.</Caption>
        <SettingToggle settingKey="chatToolCallLines" label="Tool call lines (experimental)" />
        <Caption>
          Draw each run of an agent's tool calls as one quiet line that says what it is doing or did, with the calls as
          rows under it. Detailed view opens the lines, Simple keeps them shut. Off keeps the tool rows. When the
          computer's Agent work is Reduced or Quiet, that look replaces these lines here too.
        </Caption>
      </SettingsSection>
      <SettingsSection name="settings:chat:keyboard">
        <SectionHeader title="Hardware keyboard" />
        <BoolChoiceRow
          label="Send with"
          choices={[
            ['Return', true],
            [Platform.OS === 'ios' ? 'Cmd+Return' : 'Ctrl+Return', false],
          ]}
          value={chatEnterSends}
          onChange={setChatEnterSends}
        />
        <Caption>
          {Platform.OS === 'ios'
            ? 'With a hardware keyboard in the chat box, Return sends and Shift+Return adds a line, or Cmd+Return sends and Return adds a line. Syncs with your computers. The on-screen keyboard is unchanged.'
            : 'With a hardware keyboard in the chat box, Return sends and Shift+Return adds a line, or Ctrl+Return sends and Return adds a line. Syncs with your computers. The on-screen keyboard is unchanged.'}
        </Caption>
      </SettingsSection>
      <SettingsSection name="settings:chat:marked-sections">
        <SectionHeader title="Marked sections" />
        <PickerRow
          label="Style"
          sheetTitle="Marked sections"
          options={MARKED_HANDOVERS_STYLE_ROWS}
          value={markedHandoversStyle}
          onChange={(value) => setSetting('markedHandoversStyle', value)}
        />
        {markedHandoversStyle !== 'plain' ? (
          <SettingToggle settingKey="markedHandoversEmoji" label="Show marker emojis" />
        ) : null}
        <Caption>
          How the chat colours the sections an agent marks with ❓ Needs you, ✅ Done, ⚠️ Read this and the other
          markers. Which agents mark them is Marked handovers in the desktop app's Settings &gt; Chat: Coordinators only
          (the default), Every session or Off. Show marker emojis puts the marker emoji in front of each coloured
          section; while it is off the colour and the label show the kind.
        </Caption>
      </SettingsSection>
      <SettingsSection name="settings:chat:read-aloud">
        <ReadAloudRows />
      </SettingsSection>
      <SettingsSection name="settings:chat:session-mode">
        <AgentSessionModeRows />
      </SettingsSection>
      <SettingsSection name="settings:chat:claude-code">
        <ClaudeCompactionRows />
      </SettingsSection>
      <SettingsSection name="settings:chat:no-project">
        <NoProjectFolderRows />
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
      <LinkRow
        title="Voice"
        description={voice === '' ? "Phone's default voice" : (voiceName ?? voice)}
        onPress={() => navigation.navigate('SettingsPage', { page: 'readAloudVoice' })}
      />
      <PickerRow
        label="Speed"
        sheetTitle="Read-aloud speed"
        options={READ_ALOUD_RATES.map((value) => ({ value, label: `${value}x` }))}
        value={rate}
        onChange={(value) => setSetting('readAloudRate', value)}
      />
      <Caption>
        The voice and speed this phone reads agents' replies with, from Read aloud on a reply or Auto-read in a chat's ⋯
        menu.
      </Caption>
    </>
  );
}
