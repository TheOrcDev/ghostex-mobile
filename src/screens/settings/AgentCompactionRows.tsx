/**
 * When long chats are compacted, in Settings › Agents: `EveryAgentRows` (the sizes every agent shares) on the list, and
 * `AgentCompactionRows` (its own switches and size) on each agent's page. The same settings as the desktop's
 * Settings › Agents › Context, read and saved by settings/agentSettings.ts.
 *
 * CDXC:AgentProviders 2026-12-24 DECISION:
 * User (phone Settings page 2: "Just do your most recommended here for all of this"), of "One row per agent.
 * Everything about Claude is under Claude, everything about Codex under Codex, as on the computer.": each agent has a
 * page of its own with its default model, session mode and compaction, and the shared sizes sit under For every agent on
 * the list. It supersedes these rows' sections in Settings › Chat (Q3111, 2026-11-14, "add the three Claude idle
 * compaction rows to the phone's Settings", when the phone had no page per agent) and the Other agents group
 * (W58 Q283, 2026-11-30).
 *
 * CDXC:AgentProviders 2026-11-30 DECISION:
 * User (W58 Q303, "Phone too", after Q290 on the desktop: "it's not clear that this setting is global
 * ... we need to do "inherit (200k)" for example by default and then you can change it for each
 * agent"): each agent that compacts idle chats (Claude Code, Antigravity, OpenCode, Grok Build) has its
 * own size under its switch, Inherit first with the shared size beside it. An agent's size is hidden
 * while its Compact idle chats is off, and not shown for a computer whose Ghostex does not return it.
 *
 * CDXC:SessionChat 2026-12-22 DECISION:
 * User (Q2249 "one row", "Automatic should be default for everyone"): when the card before sending
 * asks is one row for every agent: Automatic, 200K to 500K, or Never, which is
 * `offerCompactBeforeSending` off. A computer whose Ghostex has no Automatic yet keeps the older switch.
 * SEE-ALSO: packages/gx-chat-core/src/composer/compact_prompt.rs (the rule),
 * packages/settings-catalog/src/pages/agents.rs (the desktop's row), server/src/agents/idle_compaction.rs.
 */

import { useState } from 'react';

import type { MachineRecord } from '../../machines/store';
import {
  ONLY_ABOVE_OPTIONS,
  SEND_ABOVE_OPTIONS,
  type CompactionValues,
  type OwnAbove,
} from '../../settings/agentCompaction';
import { saveCompaction, type AgentSettingsSaveError } from '../../settings/agentSettings';
import type { NativeModeFamily } from '../../settings/nativeModeAgents';
import { CompactSizesSheet } from './CompactSizesSheet';
import { PickerRow, type RowCardSpec, SettingsGroup, ToggleRow } from './SettingsControls';

type RowsProps = {
  machine: MachineRecord;
  values: CompactionValues;
  saveError: AgentSettingsSaveError | null;
};

/** The error card of the row whose save failed. */
export function saveErrorCard(saveError: AgentSettingsSaveError | null, ...rows: string[]): RowCardSpec | null {
  return saveError !== null && rows.includes(saveError.row)
    ? { tone: 'error', title: "Couldn't save the setting", detail: saveError.message }
    : null;
}

export function EveryAgentRows({ machine, values, saveError }: RowsProps) {
  // What the i beside Offer to compact before sending opens.
  const [sizesOpen, setSizesOpen] = useState(false);
  return (
    <>
      <SettingsGroup>
        <PickerRow
          label="Compact chats above"
          help={[
            'The size at which a chat counts as long, for every agent.',
            "An idle chat this long is compacted, and so is a session before Ghostex carries it on after a restart or a usage-limit reset. An agent can have its own size on its page.",
          ]}
          options={ONLY_ABOVE_OPTIONS}
          value={values.claudeIdleCompactAbove}
          onChange={(next) => saveCompaction(machine, 'claudeIdleCompactAbove', { claudeIdleCompactAbove: next })}
          card={saveErrorCard(saveError, 'claudeIdleCompactAbove')}
        />
        {values.compactBeforeSendingAbove !== null ? (
          <PickerRow
            label="Offer to compact before sending"
            help={() => setSizesOpen(true)}
            options={SEND_ABOVE_OPTIONS}
            value={values.offerCompactBeforeSending === false ? 'never' : values.compactBeforeSendingAbove}
            onChange={(next) =>
              saveCompaction(
                machine,
                'compactBeforeSendingAbove',
                next === 'never'
                  ? { offerCompactBeforeSending: false }
                  : { compactBeforeSendingAbove: next, offerCompactBeforeSending: true },
              )
            }
            card={saveErrorCard(saveError, 'compactBeforeSendingAbove')}
          />
        ) : null}
        {/* CDXC:SessionChat 2026-11-22 DECISION in packages/gx-chat-core/src/composer/compact_prompt.rs: on by default (Q4396). */}
        {values.offerCompactBeforeSending !== null && values.compactBeforeSendingAbove === null ? (
          <ToggleRow
            label="Offer to compact long chats before sending"
            value={values.offerCompactBeforeSending}
            onValueChange={(next) =>
              saveCompaction(machine, 'offerCompactBeforeSending', { offerCompactBeforeSending: next })
            }
            card={saveErrorCard(saveError, 'offerCompactBeforeSending')}
          />
        ) : null}
      </SettingsGroup>
      <CompactSizesSheet visible={sizesOpen} onClose={() => setSizesOpen(false)} />
    </>
  );
}

const CLAUDE_HELP = [
  "A long chat that sat idle for almost an hour is compacted just before it drops out of Claude's cache, so your next message costs less. The chat says when this happened.",
  'It needs a 1-hour cache, which a Claude subscription has. With an API key, Bedrock, Vertex or Foundry, turn on Use a 1-hour prompt cache too.',
];

const OTHER_HELP =
  "A long chat that sat idle for 25 minutes is compacted before it drops out of the agent's cache, so your next message costs less. The chat says when this happened.";

/** The agents whose idle chats are compacted: each one's switch and own size. */
const COMPACTING = {
  claude: { on: 'claudeIdleCompaction', size: 'claudeCodeIdleCompactAbove', help: CLAUDE_HELP },
  antigravity: { on: 'antigravityIdleCompaction', size: 'antigravityIdleCompactAbove', help: OTHER_HELP },
  opencode: { on: 'opencodeIdleCompaction', size: 'opencodeIdleCompactAbove', help: OTHER_HELP },
  grok: { on: 'grokIdleCompaction', size: 'grokIdleCompactAbove', help: OTHER_HELP },
} as const;

/** Whether `family`'s page has a Long chats card for this computer. */
export function compactsIdleChats(family: NativeModeFamily, values: CompactionValues): boolean {
  return family in COMPACTING && values[COMPACTING[family as keyof typeof COMPACTING].on] !== null;
}

/** One agent's Long chats card; only for an agent `compactsIdleChats` names. */
export function AgentCompactionRows({ family, machine, values, saveError }: RowsProps & { family: NativeModeFamily }) {
  const { on, size, help } = COMPACTING[family as keyof typeof COMPACTING];
  const own = values[size];
  const shared = ONLY_ABOVE_OPTIONS.find((option) => option.value === values.claudeIdleCompactAbove)?.label ?? '200K';
  const change = (key: keyof CompactionValues, value: boolean | OwnAbove) =>
    saveCompaction(machine, key, { [key]: value } as Partial<CompactionValues>);
  return (
    <SettingsGroup>
      <ToggleRow
        label="Compact idle chats automatically"
        help={help}
        value={values[on] === true}
        onValueChange={(next) => change(on, next)}
        card={saveErrorCard(saveError, on)}
      />
      {own !== null && values[on] === true ? (
        <PickerRow
          label="Compact chats above"
          dependent
          options={[{ value: 'inherit', label: `Inherit (${shared})` }, ...ONLY_ABOVE_OPTIONS]}
          value={own}
          onChange={(next: OwnAbove) => change(size, next)}
          card={saveErrorCard(saveError, size)}
        />
      ) : null}
      {/* CDXC:Coordinators 2026-11-15 DECISION in server/src/carry_on_compaction.rs: on by default. */}
      {family === 'claude' && values.compactWorkersBeforeReturn !== null ? (
        <ToggleRow
          label="Compact workers before giving them more work"
          value={values.compactWorkersBeforeReturn}
          onValueChange={(next) => change('compactWorkersBeforeReturn', next)}
          card={saveErrorCard(saveError, 'compactWorkersBeforeReturn')}
        />
      ) : null}
      {family === 'claude' && (values.paysByToken || values.claudeOneHourPromptCache) ? (
        <ToggleRow
          label="Use a 1-hour prompt cache"
          help="For Claude through an API key, Bedrock, Vertex or Foundry, whose cache lasts 5 minutes otherwise. Writing to a 1-hour cache costs more. A Claude subscription has it already."
          value={values.claudeOneHourPromptCache}
          onValueChange={(next) => change('claudeOneHourPromptCache', next)}
          card={saveErrorCard(saveError, 'claudeOneHourPromptCache')}
        />
      ) : null}
    </SettingsGroup>
  );
}
