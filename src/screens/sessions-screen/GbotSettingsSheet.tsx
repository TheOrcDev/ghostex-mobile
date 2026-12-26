/**
 * GBot Settings on the phone, from a bot's long press: Profile (name, title, description, face, icon, colour, agent, model,
 * approval level, and its department, which opens the Department tab), Instructions (the GBot's standing instructions, with the computer's
 * notice when SOUL.md was changed by hand), Department (GbotDepartmentView.tsx), Memory (GbotMemoryView.tsx: read-only, with Undo) and Routines
 * (GbotRoutinesView.tsx), Computer (GbotComputerView.tsx: where its chats run) and Bot API (GbotApiView.tsx: apps messaging
 * it with a key). It edits a local copy read with
 * `ghostex gbots show` and saves the changed fields in one `ghostex gbots edit`, so Cancel leaves everything as it
 * was; a refusal (a taken name, say) shows the computer's own sentence.
 *
 * CDXC:GBots 2026-11-09 WHY: the phone's commands reach the computer over SSH, which gxserver treats as your own
 * terminal, and only your computer's app may let a GBot do more than ask first (server/src/gbots/endpoint.rs
 * `check_approval`). So the phone says that in plain words as soon as a level above Ask is picked, and never sends
 * it: from here a level can only go back to Ask. Following the computer counts as above Ask (server/src/gbots/level.rs). A gxserver answer that still refuses it is said the same way.
 *
 * CDXC:GBots 2026-11-09 WHY: the agent choices are the ones gxserver accepts for a GBot (server/src/gbots/session.rs
 * `bot_agent_rows`, every agent turned on since 2026-11-30), read from `gbotAgents` of `ghostex chief status --json`
 * (`agents` from an older computer, contract/chief.ts `parseGbotAgents`); the phone's generated chat agents would
 * offer agents gxserver refuses.
 * SEE-ALSO: the DECISION in contract/gbots.ts, server/src/gbots/endpoint.rs (who may change what).
 */

import { useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import GbotFace from '../../components/sessions/GbotFace';
import {
  changedGbotFields,
  GBOT_APPROVALS,
  GBOT_CODEX_APPROVAL_NOTE,
  GBOT_SECRET_FOLDERS_NOTE,
  gbotColorHex,
  type GbotApproval,
  type GbotDetails,
  type GbotFields,
} from '../../contract/gbots';
import type { GbotAgentChoice } from '../../contract/chief';
import type { GbotMemory } from '../../contract/gbotMemory';
import type { GbotVoiceState } from '../../contract/gbotVoice';
import { SegmentedRow } from '../settings/SettingsControls';
import GbotDepartmentView, { type GbotDepartmentAction, type GbotDepartmentState } from './GbotDepartmentView';
import GbotMemoryView from './GbotMemoryView';
import GbotRoutinesView, { type GbotRoutineVerb } from './GbotRoutinesView';
import GbotComputerView, { type GbotComputerChange } from './GbotComputerView';
import GbotApiView, { type GbotApiVerb } from './GbotApiView';
import GbotFaceField from './GbotFaceField';
import GbotVoiceField from './GbotVoiceField';
import type { GbotApi } from '../../contract/gbotApi';
import type { GbotComputer } from '../../contract/gbotComputer';
import type { GbotRoutine } from '../../contract/gbotRoutines';
import {
  GbotChoiceChips,
  GbotColorPicker,
  GbotIconPicker,
  GbotSheetButtons,
  GbotSheetCard,
  GbotTextField,
  useGbotFormStyles,
} from './GbotFormParts';
import { Masked } from '../../broadcast/Masked';

export type GbotSettingsTab = 'profile' | 'instructions' | 'department' | 'memory' | 'routines' | 'computer' | 'api';
type Tab = GbotSettingsTab;

/** Why the phone can't raise a GBot's approval level, and where to do it. */
function approvalFromComputer(name: string): string {
  return `Only your computer can let a GBot do more than ask first: change it in ${name}'s GBot Settings there. From here you can set it back to Ask.`;
}

/** gxserver's refusal of a raised approval level (server/src/gbots/endpoint.rs `check_approval`). */
function isApprovalRefusal(message: string): boolean {
  return message.includes('do more than ask first');
}
const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'profile', label: 'Profile' },
  { value: 'instructions', label: 'Instructions' },
  { value: 'department', label: 'Department' },
  { value: 'memory', label: 'Memory' },
  { value: 'routines', label: 'Routines' },
  { value: 'computer', label: 'Computer' },
  // "Bot API" on the desktop; seven tabs leave the phone's row room for three letters each.
  { value: 'api', label: 'API' },
];

export type GbotSettingsSheetProps = {
  /** The name to show while the GBot loads. */
  name: string;
  load: () => Promise<GbotDetails>;
  /** The agents a GBot can run on (`agentId`, label, family); empty or failed falls back to a text field. */
  loadAgents: () => Promise<GbotAgentChoice[]>;
  /** Saves the changed fields; resolves when the computer answered, a rejection keeps the sheet open with its sentence. */
  onSave: (fields: GbotFields) => Promise<void>;
  onCancel: () => void;
  /** The Memory tab: read the GBot's memory, and undo its newest change. */
  loadMemory: () => Promise<GbotMemory>;
  undoMemory: (change: string) => Promise<GbotMemory>;
  /** Turns its memory reflection and recall on or off, then answers the memory. */
  setAutoMemory: (on: boolean) => Promise<GbotMemory>;
  /** The Routines tab (GbotRoutinesView.tsx): list the GBot's routines, and pause, resume, run or remove one. */
  loadRoutines: () => Promise<GbotRoutine[]>;
  actRoutine: (verb: GbotRoutineVerb, id: string) => Promise<GbotRoutine[]>;
  /** The Computer tab (GbotComputerView.tsx): where its chats run, and giving it this computer back. */
  loadComputer: () => Promise<GbotComputer>;
  actComputer: (change: GbotComputerChange) => Promise<GbotComputer>;
  /** The Bot API tab (GbotApiView.tsx): read it, and turn it on, give it a new key or turn it off. */
  loadApi: () => Promise<GbotApi>;
  actApi: (verb: GbotApiVerb) => Promise<GbotApi>;
  /** The Department tab (GbotDepartmentView.tsx): read the departments, and run a change. */
  loadDepartments: () => Promise<GbotDepartmentState>;
  actDepartment: (action: GbotDepartmentAction) => Promise<GbotDepartmentState>;
  /** The tab it opens on (a "Routine set" card's Edit opens Routines). */
  initialTab?: GbotSettingsTab;
  /** Profile's Voice (GbotVoiceField.tsx): saves the voice it answers calls in at once. */
  saveVoice: (voice: string) => Promise<GbotVoiceState>;
  /** Profile's Face (GbotFaceField.tsx): saves its face in the GBots list at once. */
  saveFace: (face: string, picture?: string) => Promise<void>;
  /** Memory's "Shared by all GBots": the preferences every GBot reads, and saving them. */
  loadSharedPrefs: () => Promise<string>;
  saveSharedPrefs: (text: string) => Promise<string>;
};

/**
 * Whether Computer use off takes the screen tools away from the agent the GBot runs on: only Claude Code's and
 * Codex's launches can be held to it (server/src/agents/gbot_computer_use.rs). An older computer, whose list predates
 * GBots on every agent (`skipsAsking` missing), keeps the old sentence; an agent it can't name is only asked.
 */
function screenToolsHeld(agents: GbotAgentChoice[], agentId: string): boolean {
  const agent = agents.find((choice) => choice.agentId === agentId);
  if (agent === undefined || agent.skipsAsking === null) return true;
  return agent.family === 'claude' || agent.family === 'codex';
}

/**
 * The line under the approval level for a GBot on `agent`: Edits is an accept-edits mode only Claude Code and Codex
 * get, and Full only stops an agent asking when Ghostex has a switch for it. An older computer keeps the old line.
 */
function approvalHint(agent: GbotAgentChoice | undefined, draft: GbotApproval, saved: GbotDetails): string {
  if (draft === 'follow') {
    return saved.runsElsewhere
      ? "Its chats run on another computer, so they start at that computer's own permission level."
      : `New chats start at this computer's permission level: ${saved.followedLevel} now. Change it in Settings > Agent Permissions on the computer.`;
  }
  const ask = 'Ask: it asks before acting.';
  const full = "Full permissions: the agent won't ask for permission before edits or commands. At your own risk.";
  if (agent === undefined || agent.skipsAsking === null) return `${ask} Edits: it may change files. ${full}`;
  // Pi and OMP ask before nothing, whatever the level.
  if (agent.family === 'pi' || agent.family === 'omp') {
    return `${agent.name} never asks before it acts, whichever level you pick.`;
  }
  const held = agent.family === 'claude' || agent.family === 'codex';
  const edits = held ? 'Edits: it may change files.' : `Edits: ${agent.name} may still ask before edits.`;
  const fullLine = agent.skipsAsking
    ? full
    : `Full permissions: Ghostex has no switch that stops ${agent.name} asking, so it asks as its own settings say.`;
  return `${ask} ${edits} ${fullLine}`;
}

/** The GBot's own agent when the installed list lacks it, named "(not installed)" when its CLI is missing. */
function ownAgentOption(agents: GbotAgentChoice[], agentId: string): { value: string; label: string }[] {
  if (agentId.length === 0 || agents.some((agent) => agent.installed && agent.agentId === agentId)) return [];
  const agent = agents.find((choice) => choice.agentId === agentId);
  return [{ value: agentId, label: agent === undefined ? agentId : `${agent.name} (not installed)` }];
}

export default function GbotSettingsSheet(props: GbotSettingsSheetProps): ReactElement {
  const { appearance, styles } = useGbotFormStyles();
  const [tab, setTab] = useState<Tab>(props.initialTab ?? 'profile');
  const [saved, setSaved] = useState<GbotDetails | null>(null);
  const [draft, setDraft] = useState<Required<GbotFields> | null>(null);
  const [agents, setAgents] = useState<GbotAgentChoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    props.load().then(
      (details) => {
        if (cancelled) return;
        setSaved(details);
        setDraft({
          name: details.name,
          title: details.title,
          description: details.description,
          soul: details.soul,
          icon: details.icon,
          color: details.color,
          agentId: details.agentId,
          model: details.model,
          approval: details.approval,
        });
      },
      (loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : String(loadError));
      },
    );
    props.loadAgents().then(
      (list) => {
        if (!cancelled) setAgents(list);
      },
      () => {
        // The agent stays a text field.
      },
    );
    return () => {
      cancelled = true;
    };
    // Read once per opening of the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = <K extends keyof GbotFields>(key: K, value: Required<GbotFields>[K]): void =>
    setDraft((current) => (current === null ? current : { ...current, [key]: value }));

  const save = (): void => {
    if (saved === null || draft === null || busy) return;
    const changed = changedGbotFields(saved, draft);
    if (Object.keys(changed).length === 0) {
      props.onCancel();
      return;
    }
    if (changed.name !== undefined && changed.name.trim().length === 0) {
      setError('A GBot needs a name.');
      return;
    }
    if (changed.approval !== undefined && changed.approval !== 'ask') {
      setError(approvalFromComputer(name));
      return;
    }
    setBusy(true);
    setError(null);
    props.onSave(changed).catch((saveError: unknown) => {
      setBusy(false);
      const message = saveError instanceof Error ? saveError.message : String(saveError);
      setError(isApprovalRefusal(message) ? approvalFromComputer(name) : message);
    });
  };

  const name = draft !== null && draft.name.trim().length > 0 ? draft.name.trim() : props.name;
  const raisingApproval =
    draft !== null && saved !== null && draft.approval !== saved.approval && draft.approval !== 'ask';
  const draftAgent = draft === null ? undefined : agents.find((agent) => agent.agentId === draft.agentId);
  const agentOptions =
    draft === null
      ? []
      : [
          ...agents.filter((agent) => agent.installed).map((agent) => ({ value: agent.agentId, label: agent.name })),
          ...ownAgentOption(agents, draft.agentId),
        ];

  return (
    <GbotSheetCard
      onCancel={props.onCancel}
      footer={
        <GbotSheetButtons
          primaryLabel="Save"
          canPress={draft !== null && !busy}
          busy={busy}
          onCancel={props.onCancel}
          onPress={save}
        />
      }
    >
      <View style={styles.head}>
        {draft !== null && saved !== null ? (
          <GbotFace face={saved.face} picture={saved.picture} color={gbotColorHex(draft.color)} size={26} />
        ) : null}
        <Text style={styles.title} numberOfLines={1}>
          <Masked text={name} />
        </Text>
      </View>
      <View style={styles.tabs}>
        <SegmentedRow label="GBot Settings" options={TABS} value={tab} onChange={setTab} />
      </View>
      {draft === null && error === null ? <ActivityIndicator style={styles.loading} color={appearance.muted} /> : null}
      {draft !== null && saved !== null && tab === 'profile' ? (
        <>
          <GbotTextField label="Name" value={draft.name} onChange={(value) => set('name', value)} />
          <GbotTextField
            label="Title"
            value={draft.title}
            onChange={(value) => set('title', value)}
            placeholder="What it does, in a few words"
          />
          <GbotTextField
            label="Description"
            value={draft.description}
            onChange={(value) => set('description', value)}
            multiline
          />
          {/* A computer from before faces sends none: the field would save nowhere. */}
          {saved.face.length > 0 ? (
            <GbotFaceField
              face={saved.face}
              picture={saved.picture}
              colorHex={gbotColorHex(draft.color)}
              save={props.saveFace}
            />
          ) : null}
          <GbotIconPicker value={draft.icon} color={draft.color} onChange={(value) => set('icon', value)} />
          <GbotColorPicker value={draft.color} onChange={(value) => set('color', value)} />
          {saved.voice !== null ? <GbotVoiceField initial={saved.voice} save={props.saveVoice} /> : null}
          {agentOptions.length > 0 ? (
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Agent</Text>
              <GbotChoiceChips
                label="Agent"
                options={agentOptions}
                value={draft.agentId}
                onChange={(value) => set('agentId', value)}
              />
            </View>
          ) : (
            <GbotTextField label="Agent" value={draft.agentId} onChange={(value) => set('agentId', value)} />
          )}
          <GbotTextField
            label="Model"
            value={draft.model}
            onChange={(value) => set('model', value)}
            placeholder="The agent's own default"
          />
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Approval level</Text>
            <GbotChoiceChips
              label="Approval level"
              options={GBOT_APPROVALS.filter((entry) => entry.value !== 'follow' || saved.followedLevel.length > 0)}
              value={draft.approval}
              onChange={(value) => set('approval', value as GbotApproval)}
            />
            <Text style={raisingApproval ? styles.warning : styles.hint}>
              <Masked text={raisingApproval ? approvalFromComputer(name) : approvalHint(draftAgent, draft.approval, saved)} />
            </Text>
            <Text style={styles.hint}>{GBOT_SECRET_FOLDERS_NOTE}</Text>
            {(draftAgent === undefined || draftAgent.family === 'codex') &&
            draft.approval !== 'full' &&
            (draft.approval !== 'follow' || (!saved.runsElsewhere && saved.followedLevel !== 'Skip permissions')) ? (
              <Text style={styles.hint}>{GBOT_CODEX_APPROVAL_NOTE}</Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" style={styles.field} onPress={() => setTab('department')}>
            <Text style={styles.fieldLabel}>Department</Text>
            <Text style={styles.value}>
              <Masked
                text={
                  saved.departmentName.length === 0
                    ? 'None'
                    : saved.isLead
                      ? `${saved.departmentName} (its lead)`
                      : saved.departmentName
                }
              />
            </Text>
          </Pressable>
        </>
      ) : null}
      {draft !== null && saved !== null && tab === 'instructions' ? (
        <>
          {saved.soulDriftMessage.length > 0 ? (
            <View style={styles.notice}>
              <Text style={styles.noticeTitle}>Instructions changed outside Ghostex</Text>
              <Text style={styles.noticeBody}>
                <Masked text={saved.soulDriftMessage} />
              </Text>
            </View>
          ) : null}
          <GbotTextField
            label="Instructions"
            value={draft.soul}
            onChange={(value) => set('soul', value)}
            multiline
            tall
            placeholder="Who it is, what it does and how it works"
            hint="Chats opened from now on start with these. Open chats pick them up when they next read their brief."
          />
        </>
      ) : null}
      {tab === 'department' ? (
        <GbotDepartmentView name={name} load={props.loadDepartments} act={props.actDepartment} />
      ) : null}
      {tab === 'memory' ? (
        <GbotMemoryView
          load={props.loadMemory}
          undo={props.undoMemory}
          setAutoMemory={props.setAutoMemory}
          loadShared={props.loadSharedPrefs}
          saveShared={props.saveSharedPrefs}
        />
      ) : null}
      {tab === 'routines' ? (
        <GbotRoutinesView name={saved?.name ?? props.name} load={props.loadRoutines} act={props.actRoutine} />
      ) : null}
      {tab === 'computer' ? (
        <GbotComputerView
          name={saved?.name ?? props.name}
          screenToolsHeld={screenToolsHeld(agents, saved?.agentId ?? '')}
          load={props.loadComputer}
          act={props.actComputer}
        />
      ) : null}
      {tab === 'api' ? <GbotApiView name={saved?.name ?? props.name} load={props.loadApi} act={props.actApi} /> : null}
      {error !== null ? (
        <Text style={styles.error}>
          <Masked text={error} />
        </Text>
      ) : null}
    </GbotSheetCard>
  );
}
