/** Settings › Agents › one agent: the session mode of its new chats, and when its long chats are compacted. */

import { SUGGESTED_PROMPTS_ON_PHONE } from '../../chat/native/cards/suggestedPromptsOnPhone';
import { useSettingsComputer } from '../../settings/settingsComputer';
import {
  modeForFamily,
  SESSION_MODE_OPTIONS,
  TERMINAL_MODE_LEGACY_WARNING,
  type AgentSessionMode,
} from '../../settings/agentSessionMode';
import { saveAgentSettings, saveCompaction, useAgentSettings } from '../../settings/agentSettings';
import type { NativeModeFamily } from '../../settings/nativeModeAgents';
import { AgentCompactionRows, compactsIdleChats, saveErrorCard } from './AgentCompactionRows';
import { AgentSettingsState } from './AgentsPage';
import { SettingsSection } from './SectionBoundary';
import { PickerRow, SectionHeader, SettingsGroup, SettingsScreenLayout, ToggleRow } from './SettingsControls';

const MODE_CHOICES = [...SESSION_MODE_OPTIONS].reverse().map((option) => ({
  ...option,
  detail: option.value === 'non-cli' ? 'Ghostex talks to the agent directly' : 'Legacy: the agent runs in its terminal',
}));

const MODE_HELP = [
  'Native: Ghostex talks to the agent directly. It is faster and more stable, and best for most people.',
  TERMINAL_MODE_LEGACY_WARNING,
  'A change applies to chats started or resumed after it.',
];

export default function AgentPage({ family }: { family: NativeModeFamily }) {
  const { machine } = useSettingsComputer();
  const { loaded, saveError, reload } = useAgentSettings(machine);
  if (machine === null || loaded.kind !== 'values') {
    return (
      <SettingsScreenLayout>
        <AgentSettingsState machine={machine} loaded={loaded} reload={reload} />
      </SettingsScreenLayout>
    );
  }
  const { values } = loaded;
  const { compaction, modes } = values;
  const changeMode = (mode: AgentSessionMode) => {
    const next = { ...modes, [family]: mode };
    void saveAgentSettings(machine, 'agentSessionMode', { agentSessionMode: next }, (before) => ({
      ...before,
      modes: next,
    }));
  };
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:agent:new-chats">
        <SectionHeader title="New chats" />
        <SettingsGroup>
          {modes !== null ? (
            <PickerRow
              label="Session mode"
              help={
                family === 'antigravity'
                  ? [...MODE_HELP, 'Native Antigravity needs Antigravity CLI 1.5.1 or newer.']
                  : MODE_HELP
              }
              options={MODE_CHOICES}
              value={modeForFamily(modes, family)}
              onChange={changeMode}
              card={saveErrorCard(saveError, 'agentSessionMode')}
            />
          ) : null}
        </SettingsGroup>
      </SettingsSection>
      {compaction !== null && compactsIdleChats(family, compaction) ? (
        <SettingsSection name="settings:agent:long-chats">
          <SectionHeader title="Long chats" />
          <AgentCompactionRows family={family} machine={machine} values={compaction} saveError={saveError} />
        </SettingsSection>
      ) : null}
      {/* CDXC:SessionChat 2026-12-03 DECISION in server/src/agents/claude_prompt_suggestions.rs (Q5936): on by default,
          and Ghostex's value wins over Claude Code's own setting. The pill's Disable suggested prompts saves the same key
          (chat/native/cards/SuggestedPromptPill.tsx). While the phone shows no pill (suggestedPromptsOnPhone.ts) the row
          stays, because it still sets the chats on the computer and in the browser, and its words say so. */}
      {family === 'claude' && compaction !== null && compaction.claudePromptSuggestions !== null ? (
        <SettingsSection name="settings:agent:suggestions">
          <SectionHeader title="In the chat" />
          <SettingsGroup>
            <ToggleRow
              label="Suggested prompts"
              help={[
                SUGGESTED_PROMPTS_ON_PHONE
                  ? 'After each reply in a Native Claude chat, Claude guesses your next message and shows it above the chat box. Tap it to use it, or swipe it away.'
                  : "For chats on your computer and in the browser: after each reply, the empty chat box shows Claude's guess at your next message. This phone doesn't show it.",
                'Turning it on applies to Claude sessions started or resumed after that.',
              ]}
              value={compaction.claudePromptSuggestions}
              onValueChange={(next) =>
                saveCompaction(machine, 'claudePromptSuggestions', { claudePromptSuggestions: next })
              }
              card={saveErrorCard(saveError, 'claudePromptSuggestions')}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}
    </SettingsScreenLayout>
  );
}
