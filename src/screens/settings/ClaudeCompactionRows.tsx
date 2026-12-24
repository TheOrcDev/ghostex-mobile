/**
 * Settings › Chat › Claude Code: Claude Code's idle compaction, compact-before-sending, worker
 * compaction, and prompt cache length on one computer, matching desktop's
 * Settings › Agents › Claude Code › Context (`claudeIdleCompaction`, `claudeIdleCompactAbove`,
 * `compactBeforeSendingAbove`, `compactWorkersBeforeReturn`, `claudeOneHourPromptCache`). They live
 * in that computer's settings, which its gxserver hands to each Claude launch: read through
 * `/api/readClaudeCompaction` and saved with `updateSettingsPatch`, like any settings write.
 *
 * CDXC:AgentProviders 2026-11-14 DECISION:
 * User (Q3111): add the three Claude idle compaction rows to the phone's Settings. The phone has no
 * per-agent page, so they are a Claude Code section of Settings › Chat for the picked computer
 * (the selected one first). Only above showed only while the switch was on (the rule in AGENTS.md)
 * until 2026-11-14 (Q3239): renamed Compact chats above, it shows always, since it also sets the size
 * Ghostex compacts at before carrying a session on (server/src/carry_on_compaction.rs). A computer whose Ghostex is older answers `notFound`: the section says to update it.
 * SEE-ALSO: server/src/agents/claude_idle_compaction.rs (where the user's decision is),
 * apps/desktop/src/app/window/settings_modal/tabs/agents/claude_context.rs.
 *
 * CDXC:AgentProviders 2026-11-30 DECISION:
 * User (W58 Q283, "Add on phone"): the Compact idle chats switches of the agents Ghostex compacts
 * itself (Antigravity, OpenCode, Grok Build: `antigravityIdleCompaction`, `opencodeIdleCompaction`,
 * `grokIdleCompaction`) sit under the Claude Code rows, for the same computer, read from the same
 * endpoint and saved the same way. A computer whose Ghostex predates them does not return them, and
 * the group is not shown for it.
 * SEE-ALSO: server/src/agents/idle_compaction.rs (where the user's decision is),
 * apps/desktop/src/app/window/settings_modal/tabs/agents/idle_compaction.rs.
 *
 * CDXC:AgentProviders 2026-11-30 DECISION:
 * User (W58 Q303, "Phone too", after Q290 on the desktop: "it's not clear that this setting is global
 * ... we need to do "inherit (200k)" for example by default and then you can change it for each
 * agent"): the shared Compact chats above has its own Every agent group above the Claude Code rows,
 * and each agent that compacts idle chats (Claude Code, Antigravity, OpenCode, Grok Build) has its
 * own size under its switch, Inherit first with the shared size beside it. An agent's size is hidden
 * while its Compact idle chats is off, and not shown for a computer whose Ghostex does not return
 * it. Supersedes the shared size sitting under the Claude Code header (Q3239).
 *
 * CDXC:SessionChat 2026-12-22 DECISION:
 * User (Q2249 "one row", "Automatic should be default for everyone"): when the card before sending
 * asks is one row under Every agent: Automatic, 200K to 500K, or Never, which is
 * `offerCompactBeforeSending` off. It replaces the switch under Claude Code; a computer whose
 * Ghostex has no Automatic yet keeps that switch.
 * SEE-ALSO: packages/gx-chat-core/src/composer/compact_prompt.rs (the rule),
 * packages/settings-catalog/src/pages/agents.rs (the desktop's row).
 */

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import ActionSheet from '../../components/common/ActionSheet';
import { chatMachineLink } from '../../chat/rust/machine-link';
import { Glyph } from '../../chat/native/cards/icons';
import { isDemoMachine } from '../../demo/identity';
import { t } from '../../i18n';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { useAppearance } from '../../theme/useAppearance';
import {
  Caption,
  NoticeCard,
  RowWithCard,
  SectionHeader,
  SegmentedRow,
  ToggleRow,
  useRowFrame,
  useRowStyle,
  useSettingsStyles,
  type RowCards,
  type RowCardSpec,
} from './SettingsControls';
import { takeCompactionComputer } from '../../settings/compactionComputer';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { CompactSizesSheet } from './CompactSizesSheet';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';

const CALL_TIMEOUT_MS = 15_000;

/** The desktop's "Compact chats above" choices (`CLAUDE_IDLE_COMPACT_MIN_TOKENS_OPTIONS`). */
const ONLY_ABOVE_OPTIONS = [
  { value: '100000', label: '100K' },
  { value: '200000', label: '200K' },
  { value: '300000', label: '300K' },
  { value: '400000', label: '400K' },
  { value: '500000', label: '500K' },
] as const;

/** The desktop's "Offer to compact before sending" choices, with Never (`offerCompactBeforeSending` off). */
const SEND_ABOVE_OPTIONS = [
  { value: 'auto', label: 'Automatic' },
  { value: '200000', label: '200K' },
  { value: '300000', label: '300K' },
  { value: '400000', label: '400K' },
  { value: '500000', label: '500K' },
  { value: 'never', label: 'Never' },
] as const;

type SendAbove = Exclude<(typeof SEND_ABOVE_OPTIONS)[number]['value'], 'never'>;

type OnlyAbove = (typeof ONLY_ABOVE_OPTIONS)[number]['value'];

/** An agent's own size: the shared one, or one of the sizes. */
type OwnAbove = 'inherit' | OnlyAbove;

type Values = {
  claudeIdleCompaction: boolean;
  claudeIdleCompactAbove: OnlyAbove;
  /** Null: the computer's Ghostex predates the switch, so the row is not shown. */
  offerCompactBeforeSending: boolean | null;
  /** When the card before sending asks. Null: the computer's Ghostex has no Automatic, so its switch shows instead. */
  compactBeforeSendingAbove: SendAbove | null;
  claudeOneHourPromptCache: boolean;
  /** False: Claude is on a subscription there, which has the 1-hour cache, so its row is not shown. */
  paysByToken: boolean;
  /** Null: the computer's Ghostex predates the switch, so the row is not shown. */
  compactWorkersBeforeReturn: boolean | null;
  /** Null: the computer's Ghostex predates the switch, so the row is not shown. */
  antigravityIdleCompaction: boolean | null;
  opencodeIdleCompaction: boolean | null;
  grokIdleCompaction: boolean | null;
  /** Null: the computer's Ghostex predates the agent's own size, so the row is not shown. */
  claudeCodeIdleCompactAbove: OwnAbove | null;
  /** Suggested prompts (`claudePromptSuggestions`). Null: the computer's Ghostex predates it, so the row is not shown. */
  claudePromptSuggestions: boolean | null;
  antigravityIdleCompactAbove: OwnAbove | null;
  opencodeIdleCompactAbove: OwnAbove | null;
  grokIdleCompactAbove: OwnAbove | null;
};

/** The agents Ghostex compacts itself, in the desktop's order, with their desktop row titles. */
const OTHER_AGENT_SWITCHES = [
  {
    key: 'antigravityIdleCompaction',
    label: 'Compact idle Antigravity chats automatically',
    sizeKey: 'antigravityIdleCompactAbove',
    sizeLabel: 'Compact Antigravity chats above',
  },
  {
    key: 'opencodeIdleCompaction',
    label: 'Compact idle OpenCode chats automatically',
    sizeKey: 'opencodeIdleCompactAbove',
    sizeLabel: 'Compact OpenCode chats above',
  },
  {
    key: 'grokIdleCompaction',
    label: 'Compact idle Grok Build chats automatically',
    sizeKey: 'grokIdleCompactAbove',
    sizeLabel: 'Compact Grok Build chats above',
  },
] as const;

type Loaded =
  | { kind: 'loading' }
  | { kind: 'values'; values: Values }
  | { kind: 'outdated' }
  | { kind: 'failed'; message: string };

function onlyAbove(value: unknown): OnlyAbove {
  return ONLY_ABOVE_OPTIONS.find((option) => option.value === String(value))?.value ?? '200000';
}

/** An agent's own size as the computer returns it; null when it returns none. */
function ownAbove(value: unknown): OwnAbove | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  return ONLY_ABOVE_OPTIONS.find((option) => option.value === String(value))?.value ?? 'inherit';
}

/** When the card before sending asks, as the computer returns it; null when it returns none. */
function sendAbove(value: unknown): SendAbove | null {
  if (typeof value !== 'string') return null;
  const option = SEND_ABOVE_OPTIONS.find((entry) => entry.value === value)?.value ?? 'auto';
  return option === 'never' ? 'auto' : option;
}

async function readValues(machine: MachineRecord): Promise<Loaded> {
  const answer = await chatMachineLink(machine).rpc('readClaudeCompaction', {}, CALL_TIMEOUT_MS);
  if (answer.error !== null) {
    // A computer whose Ghostex predates these settings: an update card, not a read error (Try again can't help).
    if (answer.error.code === 'notFound') return { kind: 'outdated' };
    return { kind: 'failed', message: answer.error.message };
  }
  const result = (answer.result ?? {}) as Record<string, unknown>;
  return {
    kind: 'values',
    values: {
      claudeIdleCompaction: result.idleCompaction !== false,
      claudeIdleCompactAbove: onlyAbove(result.idleCompactAbove),
      offerCompactBeforeSending:
        typeof result.offerCompactBeforeSending === 'boolean' ? result.offerCompactBeforeSending : null,
      compactBeforeSendingAbove: sendAbove(result.compactBeforeSendingAbove),
      claudeOneHourPromptCache: result.oneHourPromptCache === true,
      // CDXC:Settings 2026-12-24 DECISION in server/src/agents/claude_rows_shown.rs; an older computer doesn't say.
      paysByToken: result.paysByToken !== false,
      compactWorkersBeforeReturn:
        typeof result.compactWorkersBeforeReturn === 'boolean' ? result.compactWorkersBeforeReturn : null,
      antigravityIdleCompaction:
        typeof result.antigravityIdleCompaction === 'boolean' ? result.antigravityIdleCompaction : null,
      opencodeIdleCompaction:
        typeof result.opencodeIdleCompaction === 'boolean' ? result.opencodeIdleCompaction : null,
      grokIdleCompaction: typeof result.grokIdleCompaction === 'boolean' ? result.grokIdleCompaction : null,
      claudeCodeIdleCompactAbove: ownAbove(result.claudeCodeIdleCompactAbove),
      claudePromptSuggestions: typeof result.promptSuggestions === 'boolean' ? result.promptSuggestions : null,
      antigravityIdleCompactAbove: ownAbove(result.antigravityIdleCompactAbove),
      opencodeIdleCompactAbove: ownAbove(result.opencodeIdleCompactAbove),
      grokIdleCompactAbove: ownAbove(result.grokIdleCompactAbove),
    },
  };
}

/** Use a 1-hour prompt cache shows only where Claude is billed by the token, or while it is on. */
function showsOneHourCache(values: Values): boolean {
  return values.paysByToken || values.claudeOneHourPromptCache;
}

/** The rows on screen for `values`: a failed save's card goes to its row, or to the first row when that one is gone. */
function shownRows(values: Values): Set<keyof Values> {
  const shown = new Set<keyof Values>(['claudeIdleCompactAbove', 'claudeIdleCompaction']);
  if (showsOneHourCache(values)) shown.add('claudeOneHourPromptCache');
  if (values.claudeCodeIdleCompactAbove !== null && values.claudeIdleCompaction)
    shown.add('claudeCodeIdleCompactAbove');
  for (const key of ['offerCompactBeforeSending', 'compactWorkersBeforeReturn', 'claudePromptSuggestions'] as const) {
    if (values[key] !== null) shown.add(key);
  }
  if (values.compactBeforeSendingAbove !== null) shown.add('compactBeforeSendingAbove');
  for (const row of OTHER_AGENT_SWITCHES) {
    const value = values[row.key];
    if (value === null) continue;
    shown.add(row.key);
    if (value && values[row.sizeKey] !== null) shown.add(row.sizeKey);
  }
  return shown;
}

async function saveValue(machine: MachineRecord, patch: Partial<Values>): Promise<string | null> {
  const answer = await chatMachineLink(machine).rpc(
    'dispatchRendererCommand',
    { action: 'updateSettingsPatch', payload: { patch } },
    CALL_TIMEOUT_MS,
  );
  return answer.error === null ? null : answer.error.message;
}

/** The computers that can be picked, and the one shown: the picked one, else the selected one. */
function useClaudeComputer(pickedId: string | null): { machine: MachineRecord | null; machines: MachineRecord[] } {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  return useMemo(() => {
    const machines = all.filter((entry) => isMachineEnabled(entry) && !isDemoMachine(entry));
    const machine =
      machines.find((entry) => entry.id === pickedId) ??
      machines.find((entry) => entry.id === selectedId) ??
      machines[0] ??
      null;
    return { machine, machines };
  }, [all, pickedId, selectedId]);
}

export function ClaudeCompactionRows() {
  const [pickedId, setPickedId] = useState<string | null>(takeCompactionComputer);
  const { machine, machines } = useClaudeComputer(pickedId);
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  // The setting whose save failed, and why: its error card sits in that setting's row.
  const [saveError, setSaveError] = useState<{ key: keyof Values; message: string } | null>(null);
  // What the i beside Offer to compact before sending opens.
  const [sizesOpen, setSizesOpen] = useState(false);
  const machineId = machine?.id ?? null;

  const load = useCallback(() => {
    if (machine === null) return () => undefined;
    let live = true;
    setLoaded({ kind: 'loading' });
    setSaveError(null);
    void readValues(machine).then((next) => {
      if (live) setLoaded(next);
    });
    return () => {
      live = false;
    };
    // Reload when the computer changes, not on every store update of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  useEffect(() => load(), [load]);

  if (machine === null) return null;

  const change = (patch: Partial<Values>) => {
    if (loaded.kind !== 'values') return;
    const before = loaded.values;
    setLoaded({ kind: 'values', values: { ...before, ...patch } });
    setSaveError(null);
    void saveValue(machine, patch).then((error) => {
      if (error === null) return;
      setLoaded({ kind: 'values', values: before });
      const key = (Object.keys(patch)[0] ?? 'claudeIdleCompactAbove') as keyof Values;
      setSaveError({ key, message: `Couldn't save it on ${machineDisplayLabel(machine)}: ${error}` });
    });
  };

  const errorRow =
    saveError === null || loaded.kind !== 'values'
      ? null
      : shownRows(loaded.values).has(saveError.key)
        ? saveError.key
        : 'claudeIdleCompactAbove';
  const cardFor = (key: keyof Values): RowCardSpec | null =>
    saveError !== null && errorRow === key
      ? { tone: 'error', title: "Couldn't save the setting", detail: saveError.message }
      : null;

  const sharedLabel =
    loaded.kind === 'values'
      ? (ONLY_ABOVE_OPTIONS.find((option) => option.value === loaded.values.claudeIdleCompactAbove)?.label ?? '200K')
      : '200K';

  return (
    <>
      <SectionHeader title="Every agent" />
      {machines.length > 1 ? <ComputerRow machine={machine} machines={machines} onPick={setPickedId} /> : null}
      {loaded.kind === 'loading' ? <Caption>Reading {machineDisplayLabel(machine)}'s settings…</Caption> : null}
      {loaded.kind === 'outdated' ? (
        <UpdateComputerCard
          machineId={machine.id}
          detail={`Ghostex on ${machineName(machine)} is too old to change these from the phone.`}
        />
      ) : null}
      {loaded.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title="Couldn't read these settings"
          detail={loaded.message}
          action={{ label: 'Try again', onPress: () => load() }}
        />
      ) : null}
      {loaded.kind === 'values' ? (
        <>
          {/* The caption comes first: the sizes have no label of their own on screen. */}
          <Caption>
            Compact chats above: the size at which a chat counts as long, for every agent. An idle chat is compacted,
            and Ghostex compacts a session before carrying it on after a restart or a usage-limit reset.
            {loaded.values.claudeCodeIdleCompactAbove !== null
              ? ' An agent below can have its own size for its idle compaction; Inherit follows this one.'
              : ''}
          </Caption>
          <SegmentedRow
            label="Compact chats above"
            options={ONLY_ABOVE_OPTIONS}
            value={loaded.values.claudeIdleCompactAbove}
            onChange={(next) => change({ claudeIdleCompactAbove: next })}
            card={cardFor('claudeIdleCompactAbove')}
          />
          {loaded.values.compactBeforeSendingAbove !== null ? (
            <>
              <SizeRow
                label="Offer to compact before sending"
                options={SEND_ABOVE_OPTIONS}
                value={
                  loaded.values.offerCompactBeforeSending === false ? 'never' : loaded.values.compactBeforeSendingAbove
                }
                onChange={(next) =>
                  change(
                    next === 'never'
                      ? { offerCompactBeforeSending: false }
                      : { compactBeforeSendingAbove: next, offerCompactBeforeSending: true },
                  )
                }
                card={cardFor('compactBeforeSendingAbove') ?? cardFor('offerCompactBeforeSending')}
                onHelp={() => setSizesOpen(true)}
              />
              <CompactSizesSheet visible={sizesOpen} onClose={() => setSizesOpen(false)} />
              <Caption>
                After a long break the agent reads the whole chat again, so sending to a big chat offers to compact it
                first. Automatic goes by the size each agent compacts at by itself. For Claude that is 367K in a 1M
                chat. For the other agents it is 80% of theirs. Or pick a size, or Never.
              </Caption>
            </>
          ) : null}
          <SectionHeader title="Claude Code" />
          <ToggleRow
            label="Compact idle Claude chats automatically"
            value={loaded.values.claudeIdleCompaction}
            onValueChange={(next) => change({ claudeIdleCompaction: next })}
            card={cardFor('claudeIdleCompaction')}
          />
          {loaded.values.claudeCodeIdleCompactAbove !== null && loaded.values.claudeIdleCompaction ? (
            <OwnSizeRow
              label="Compact Claude Code chats above"
              value={loaded.values.claudeCodeIdleCompactAbove}
              sharedLabel={sharedLabel}
              onChange={(next) => change({ claudeCodeIdleCompactAbove: next })}
              card={cardFor('claudeCodeIdleCompactAbove')}
            />
          ) : null}
          {/* CDXC:SessionChat 2026-11-22 DECISION in packages/gx-chat-core/src/composer/compact_prompt.rs: on by default (Q4396). */}
          {loaded.values.offerCompactBeforeSending !== null && loaded.values.compactBeforeSendingAbove === null ? (
            <ToggleRow
              label="Offer to compact long chats before sending"
              value={loaded.values.offerCompactBeforeSending}
              onValueChange={(next) => change({ offerCompactBeforeSending: next })}
              card={cardFor('offerCompactBeforeSending')}
            />
          ) : null}
          {/* CDXC:Coordinators 2026-11-15 DECISION in server/src/carry_on_compaction.rs: on by default. */}
          {loaded.values.compactWorkersBeforeReturn !== null ? (
            <ToggleRow
              label="Compact workers before giving them more work"
              value={loaded.values.compactWorkersBeforeReturn}
              onValueChange={(next) => change({ compactWorkersBeforeReturn: next })}
              card={cardFor('compactWorkersBeforeReturn')}
            />
          ) : null}
          {showsOneHourCache(loaded.values) ? (
            <ToggleRow
              label="Use a 1-hour prompt cache"
              value={loaded.values.claudeOneHourPromptCache}
              onValueChange={(next) => change({ claudeOneHourPromptCache: next })}
              card={cardFor('claudeOneHourPromptCache')}
            />
          ) : null}
          <Caption>
            A long Claude chat that has sat idle for almost an hour is compacted automatically, just before it drops
            out of Claude's cache, so your next message costs less. The chat says when this happened, and the three dots
            there turn it off. It needs a 1-hour cache, which a Claude subscription gets; an API key, Bedrock, Vertex or
            Foundry gets 5 minutes unless Use a 1-hour prompt cache is on, and 1-hour cache writes cost more. Auto Sleep
            waits for it. Saved on {machineDisplayLabel(machine)}; Native chats follow a change at once, Terminal-based
            ones when you start or reopen them.
          </Caption>
          {/* CDXC:SessionChat 2026-12-03 DECISION in server/src/agents/claude_prompt_suggestions.rs (Q5936): on by default,
              and Ghostex's value wins over Claude Code's own setting. The pill's Disable suggested prompts saves the same key
              (chat/native/cards/SuggestedPromptPill.tsx). */}
          {loaded.values.claudePromptSuggestions !== null ? (
            <>
              <ToggleRow
                label="Suggested prompts"
                value={loaded.values.claudePromptSuggestions}
                onValueChange={(next) => change({ claudePromptSuggestions: next })}
                card={cardFor('claudePromptSuggestions')}
              />
              <Caption>
                After each reply in a Native Claude chat, Claude guesses your next message and the chat shows it as a pill
                above the chat box: tap it to put it in the box, swipe it away, or hold it for options. Ghostex turns them
                on or off whatever Claude Code's own setting says. Saved on {machineDisplayLabel(machine)}; turning it off
                hides them within about half a minute, turning it on applies to Claude sessions started or resumed after
                you change it.
              </Caption>
            </>
          ) : null}
          {OTHER_AGENT_SWITCHES.some((row) => loaded.values[row.key] !== null) ? (
            <>
              <SectionHeader title="Other agents" />
              {OTHER_AGENT_SWITCHES.map((row) => {
                const value = loaded.values[row.key];
                const size = loaded.values[row.sizeKey];
                return value === null ? null : (
                  <Fragment key={row.key}>
                    <ToggleRow
                      label={row.label}
                      value={value}
                      onValueChange={(next) => change({ [row.key]: next } as Partial<Values>)}
                      card={cardFor(row.key)}
                    />
                    {size !== null && value ? (
                      <OwnSizeRow
                        label={row.sizeLabel}
                        value={size}
                        sharedLabel={sharedLabel}
                        onChange={(next) => change({ [row.sizeKey]: next } as Partial<Values>)}
                        card={cardFor(row.sizeKey)}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
              <Caption>
                A long Antigravity, OpenCode or Grok Build chat that has sat idle for 25 minutes is compacted
                automatically, before it drops out of the cache, so your next message costs less. The chat says when
                this happened, and the three dots there turn it off. Only chats at or above its Compact chats above.
                Auto Sleep waits for it. Saved on{' '}
                {machineDisplayLabel(machine)}.
              </Caption>
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}

type OwnSizeRowProps = {
  label: string;
  value: OwnAbove;
  /** The shared size as its segment reads ("200K"), shown beside Inherit. */
  sharedLabel: string;
  onChange: (value: OwnAbove) => void;
  /** A failed save's card, inside the row. */
  card: RowCards;
};

/** An agent's own size, under its switch: Inherit, then the sizes. */
function OwnSizeRow({ sharedLabel, ...props }: OwnSizeRowProps) {
  return (
    <SizeRow {...props} options={[{ value: 'inherit', label: `Inherit (${sharedLabel})` }, ...ONLY_ABOVE_OPTIONS]} />
  );
}

type SizeRowProps<T extends string> = {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  /** A failed save's card, inside the row. */
  card: RowCards;
  /** An i beside the pick that explains the choices. */
  onHelp?: () => void;
};

/** A size picked from a sheet, for more choices than segments can show. */
function SizeRow<T extends string>({ card, ...props }: SizeRowProps<T>) {
  return (
    <RowWithCard card={card}>
      <SizeRowBody {...props} />
    </RowWithCard>
  );
}

function SizeRowBody<T extends string>({ label, value, options, onChange, onHelp }: Omit<SizeRowProps<T>, 'card'>) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  const { info } = useRowFrame();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value)?.label ?? options[0].label;
  const pick = (look: StyleProp<ViewStyle>, pressedLook: StyleProp<ViewStyle>) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${current}`}
      accessibilityHint="Picks another size"
      onPress={() => setOpen(true)}
      style={({ pressed }) => [look, pressed && pressedLook]}
    >
      {/* The weight of a switch row with a second line, so it reads as part of the switch above it. */}
      <View style={styles.rowText}>
        <Text style={styles.cardLabel}>{label}</Text>
        <Text style={styles.linkDescription}>{current}</Text>
      </View>
      {info}
      <Text style={[styles.chevron, { color: appearance.muted }]}>⌄</Text>
    </Pressable>
  );
  return (
    <SettingsSearchAnchor label={label}>
      {onHelp === undefined ? (
        pick([row, local.computer], styles.rowPressed)
      ) : (
        // The i is beside the pick, not inside it, so a screen reader reaches it too.
        <View style={[row, local.computer]}>
          {pick(local.pick, local.pickPressed)}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('What the choices mean')}
            hitSlop={10}
            onPress={onHelp}
            style={({ pressed }) => [local.help, pressed && local.pickPressed]}
          >
            <Glyph name="info-circle" size={18} color={appearance.muted} />
          </Pressable>
        </View>
      )}
      <ActionSheet
        visible={open}
        title={label}
        items={options.map((option) => ({
          key: option.value,
          label: option.label,
          selected: option.value === value,
          onPress: () => {
            setOpen(false);
            if (option.value !== value) onChange(option.value);
          },
        }))}
        onClose={() => setOpen(false)}
      />
    </SettingsSearchAnchor>
  );
}

/** Which computer the rows change; a tap picks another. */
function ComputerRow({
  machine,
  machines,
  onPick,
}: {
  machine: MachineRecord;
  machines: MachineRecord[];
  onPick: (id: string) => void;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const [open, setOpen] = useState(false);
  return (
    <SettingsSearchAnchor label="Claude Code computer">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Settings for ${machineDisplayLabel(machine)}`}
        accessibilityHint="Picks another computer"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.row, local.computer, pressed && styles.rowPressed]}
      >
        <View style={styles.linkText}>
          <Text style={styles.linkTitle}>{machineDisplayLabel(machine)}</Text>
          <Text
            style={styles.linkDescription}
          >{`The settings below are saved on ${machineName(machine)}`}</Text>
        </View>
        <Text style={[styles.chevron, { color: appearance.muted }]}>⌄</Text>
      </Pressable>
      <ActionSheet
        visible={open}
        title="Change settings on"
        items={machines.map((entry) => ({
          key: entry.id,
          label: machineDisplayLabel(entry),
          selected: entry.id === machine.id,
          onPress: () => {
            setOpen(false);
            onPick(entry.id);
          },
        }))}
        onClose={() => setOpen(false)}
      />
    </SettingsSearchAnchor>
  );
}

const local = StyleSheet.create({
  computer: { minHeight: 56 },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pickPressed: { opacity: 0.6 },
  help: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
});
