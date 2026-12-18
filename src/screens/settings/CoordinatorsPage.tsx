/**
 * Settings › Coordinators: the computer's Settings › Coordinators for one computer (the setup is each computer's own:
 * its gxserver keeps it and every coordinator there starts threads from it). Read and saved through that computer's
 * `/api/readCoordinatorSettings` and `/api/setCoordinatorSettings` (server/src/coordinators/settings.rs), and its Thread models picker through `/api/coordinatorWorkMenu`
 * (CoordinatorWorkPickRows.tsx); the overrides through `/api/readCoordinatorPlaybook` and
 * `/api/setCoordinatorPlaybook` (server/src/coordinators/playbook.rs). A computer whose Ghostex predates the page
 * answers none of them, so the page shows one card asking to update it; a coordinator's View playbook sheet keeps
 * working there.
 *
 * CDXC:Coordinators 2026-12-05 DECISION: User: "YES to a phone Coordinators screen": the same sections and behaviour
 * as the computer's Settings › Coordinators (Q401 to Q405), leaving out what a phone cannot do (opening a page on the
 * computer, the board's layout, which is a desktop button). Since 2026-12-08 (user: "remove this section please") there
 * is no Your coordinators list with Tell it to re-read, matching the computer.
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/coordinators.rs (the desktop page, its effort window and
 * its words).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { chatMachineLink, unreachableMessage } from '../../chat/rust/machine-link';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { useWasmMaskedText } from '../../broadcast/wasmMask';
import PromptDialog from '../../components/common/PromptDialog';
import CoordinatorPlaybookSheet from '../sessions-screen/CoordinatorPlaybookSheet';
import { CoordinatorCopyFromMain } from './CoordinatorCopyFromMain';
import { CoordinatorWorkPickRows, type WorkPickLabels } from './CoordinatorWorkPickRows';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
  ToggleRow,
  useSettingsStyles,
} from './SettingsControls';

const CALL_TIMEOUT_MS = 15_000;
/** The kinds of work: the setup's key, what the page sends, the row's title. */
const KINDS = [
  { key: 'large', kind: 'large', title: 'Large and complex work' },
  { key: 'hard', kind: 'focused', title: 'Hard, focused work' },
  { key: 'simple', kind: 'simple', title: 'Simple work' },
] as const;
const WEEKLY_CAPS = [70, 80, 85, 90, 95];
const REPLY_LINE_CHOICES = [8, 12, 16, 24, 40, 60];
const REPLY_CHAR_CHOICES = [600, 1000, 1500, 2000, 3000, 5000, 8000];

type Agent = {
  agentId: string;
  name: string;
  /** Its logo name, for the Thread models rows. */
  icon?: string;
  models: { value: string; label: string; efforts?: { value: string; label: string }[] }[];
};
type View_ = {
  setup: {
    work: Partial<Record<'large' | 'hard' | 'simple', WorkPickLabels>>;
    lowUsage?: { choice?: string; otherAgent?: string };
    weeklyCap?: number | null;
  };
  agents: Agent[];
  computers: { name: string; local?: boolean; allowed?: boolean }[];
  /** "Use Coordinator v2" on that computer; a computer from before 2026-12-07 answers none. */
  useCoordinatorV2?: boolean;
  /** "Continue worker threads after Ghostex closes"; a computer from before 2026-12-16 answers none. */
  continueWorkersAfterRestart?: boolean;
};
type Answer<T> = { result: T | null; error: string | null; outdated: boolean };

/** "Claude" for "Claude CLI". */
function agentName(name: string): string {
  return name.endsWith(' CLI') ? name.slice(0, -4) : name;
}

async function call<T>(machine: MachineRecord, method: string, params: Record<string, unknown>): Promise<Answer<T>> {
  try {
    const answer = await chatMachineLink(machine).rpc(method, params, CALL_TIMEOUT_MS);
    if (answer.error !== null) {
      const outdated = /unknown|not a gxserver|no gxserver endpoint/i.test(answer.error.message);
      return { result: null, error: answer.error.message, outdated };
    }
    return { result: answer.result as T, error: null, outdated: false };
  } catch (error) {
    return {
      result: null,
      error: error instanceof Error ? error.message : unreachableMessage(machineName(machine)),
      outdated: false,
    };
  }
}

/**
 * Turns "Use Coordinator v2" on or off on that computer: a key of its settings file, saved the way the phone's other
 * computer settings are (`updateSettingsPatch`). Answers null when it was saved, else why not.
 *
 * CDXC:Coordinators 2026-12-07 SEE-ALSO: the user's "Use Coordinator v2" decision is on `new_coordinator_generation`
 * in server/src/coordinators/versions.rs (main repo); gxserver answers the switch as `useCoordinatorV2`.
 */
async function saveUseCoordinatorV2(machine: MachineRecord, on: boolean): Promise<string | null> {
  return saveCoordinatorSwitch(machine, 'coordinatorUseV2', on);
}

/** Saves one of the Playbook switches that are keys of that computer's settings file. */
async function saveCoordinatorSwitch(machine: MachineRecord, key: string, on: boolean): Promise<string | null> {
  try {
    const answer = await chatMachineLink(machine).rpc(
      'dispatchRendererCommand',
      {
        action: 'updateSettingsPatch',
        payload: { patch: { [key]: on }, source: `mobile:${key}` },
      },
      CALL_TIMEOUT_MS,
    );
    return answer.error === null ? null : answer.error.message;
  } catch (error) {
    return error instanceof Error ? error.message : unreachableMessage(machineName(machine));
  }
}

type PlaybookSection = {
  id: string;
  heading: string;
  text: string;
  overridden?: boolean;
  defaultChanged?: boolean;
  orphaned?: boolean;
};
type PlaybookCustomize = {
  mode?: 'ghostex' | 'custom';
  customCoordinatorPrompt?: string;
  workerRules?: string;
  extraRules?: string;
  summaryBadge?: string;
  guards?: {
    replyLengthCheck?: boolean;
    replyMaxLines?: number | null;
    replyMaxChars?: number | null;
    reminders?: boolean;
    blockSubagents?: boolean;
  };
  features?: {
    workItems?: boolean;
    inboxAndPages?: boolean;
    autoHeal?: boolean;
  };
  starters?: {
    minimalCoordinator?: string;
    minimalWorker?: string;
  };
};
type PlaybookView = {
  overrides?: { text?: string };
  sections?: PlaybookSection[];
  oldCopies?: unknown[];
  customize?: PlaybookCustomize;
};

/** Status line for one named `## ` playbook section override. */
function sectionStatusLine(section: PlaybookSection): string {
  if (section.orphaned) return 'Removed upstream · Clear text to remove';
  if (section.overridden && section.defaultChanged) return 'Overridden · Default updated upstream';
  if (section.overridden) return 'Overridden (all projects)';
  return 'Shipped default';
}

/** The overrides summary, matching desktop `orchestrator_playbook.rs`. */
function overridesLine(playbook: PlaybookView | null): string {
  if (playbook === null) return 'Reading…';
  if ((playbook.oldCopies ?? []).length > 0) return 'Old edited playbook in use';
  const sections = playbook.sections ?? [];
  const overridden = sections.filter((section) => section.overridden);
  const updated = overridden.some((section) => section.defaultChanged) ? ' (update available)' : '';
  const first = (playbook.overrides?.text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (overridden.length === 0) return first ?? 'No overrides';
  const countText = overridden.length === 1 ? '1 section' : `${overridden.length} sections`;
  return first ? `${countText} · ${first}` : `${countText} overridden${updated}`;
}

export default function CoordinatorsPage() {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const machines = useMemo(() => all.filter(isMachineEnabled), [all]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const machine =
    machines.find((entry) => entry.id === pickedId) ??
    machines.find((entry) => entry.id === selectedId) ??
    machines[0] ??
    null;
  const [view, setView] = useState<View_ | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  /** Bumped when the picked computer changes: an answer from an earlier one is dropped. */
  const generation = useRef(0);
  /** Changes not yet answered; a read that lands meanwhile keeps the page as it is (as the desktop's `saving`). */
  const saving = useRef(0);
  /** Bumped when a change starts: a read that started before it is older than the change and is dropped. */
  const changes = useRef(0);
  /** The computer has no coordinator settings yet: the 15-second read stops asking it. */
  const outdatedRef = useRef(false);

  const send = useCallback(
    async (method: string, params: Record<string, unknown>) => {
      if (machine === null) return;
      const current = generation.current;
      const isRead = method === 'readCoordinatorSettings';
      const startedAfter = changes.current;
      if (!isRead) {
        saving.current += 1;
        changes.current += 1;
      }
      const answer = await call<View_>(machine, method, params).finally(() => {
        if (!isRead) saving.current -= 1;
      });
      if (current !== generation.current) return;
      if (isRead && (saving.current > 0 || startedAfter !== changes.current)) return;
      outdatedRef.current = answer.outdated;
      if (answer.result !== null) {
        setView(answer.result);
        setError(null);
        setOutdated(false);
        return;
      }
      setOutdated(answer.outdated);
      setError(answer.error);
      // A refused change: show what the computer has, keeping the error on screen.
      if (!isRead)
        void call<View_>(machine, 'readCoordinatorSettings', {}).then((read) => {
          if (current === generation.current && saving.current === 0 && read.result !== null) setView(read.result);
        });
    },
    [machine],
  );

  useEffect(() => {
    generation.current += 1;
    outdatedRef.current = false;
    setView(null);
    setError(null);
    setOutdated(false);
    void send('readCoordinatorSettings', {});
    const timer = setInterval(() => {
      if (!outdatedRef.current) void send('readCoordinatorSettings', {});
    }, 15_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine?.id]);

  if (machine === null)
    return (
      <SettingsScreenLayout>
        <Caption>Connect a computer first: coordinators run on your computer.</Caption>
      </SettingsScreenLayout>
    );

  return (
    <SettingsScreenLayout>
      {machines.length > 1 ? (
        <SettingsSection name="settings:coordinators:computer">
          <PickerRow
            label="Computer"
            options={machines.map((entry) => ({ value: entry.id, label: machineDisplayLabel(entry) }))}
            value={machine.id}
            onChange={setPickedId}
          />
        </SettingsSection>
      ) : null}
      {machines.length > 1 ? (
        <CoordinatorCopyFromMain
          key={machine.id}
          machine={machine}
          machines={machines}
          onChanged={() => void send('readCoordinatorSettings', {})}
        />
      ) : null}
      {outdated ? (
        <NoticeCard
          tone="info"
          title={`Update Ghostex on ${machineName(machine)}`}
          detail="Its coordinator settings need a newer Ghostex there. A coordinator's View playbook still works."
        />
      ) : error !== null ? (
        <NoticeCard
          title="Couldn't reach the coordinator setup"
          detail={error}
          actions={
            view === null ? [{ label: 'Try again', onPress: () => void send('readCoordinatorSettings', {}) }] : []
          }
        />
      ) : null}
      {view === null ? (
        error === null ? (
          <Caption>Reading the coordinator setup…</Caption>
        ) : null
      ) : (
        <CoordinatorsBody
          key={machine.id}
          machine={machine}
          view={view}
          set={(change) => void send('setCoordinatorSettings', change)}
          reread={() => void send('readCoordinatorSettings', {})}
          onView={(page) => {
            setView(page as View_);
            setError(null);
          }}
          onError={setError}
        />
      )}
    </SettingsScreenLayout>
  );
}

function CoordinatorsBody({
  machine,
  view,
  set,
  reread,
  onView,
  onError,
}: {
  machine: MachineRecord;
  view: View_;
  set: (change: Record<string, unknown>) => void;
  /** Reads the setup again after the overrides change. */
  reread: () => void;
  /** A Thread models pick's answer: the page's new state. */
  onView: (page: unknown) => void;
  onError: (message: string) => void;
}) {
  const styles = useSettingsStyles();
  const agents = view.agents ?? [];
  const low = view.setup.lowUsage ?? {};
  const choice = low.choice === 'switch' || low.choice === 'stay' ? low.choice : 'ask';
  const cap = typeof view.setup.weeklyCap === 'number' ? Math.round(view.setup.weeklyCap) : null;
  const caps = cap !== null && !WEEKLY_CAPS.includes(cap) ? [...WEEKLY_CAPS, cap].sort((a, b) => a - b) : WEEKLY_CAPS;

  const [playbook, setPlaybook] = useState<PlaybookView | null>(null);
  const [viewing, setViewing] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingPromptKind, setEditingPromptKind] = useState<
    'extra' | 'worker' | 'customCoordinator' | 'customWorker' | null
  >(null);
  const [editingSection, setEditingSection] = useState<PlaybookSection | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  // The computer's answer when saving failed: masked like any drawn text in Broadcast mode.
  const shownEditError = useWasmMaskedText(editError ?? '');
  /** "Use Coordinator v2" as last read or just switched; null when the computer does not answer it. */
  const [useV2, setUseV2] = useState<boolean | null>(
    typeof view.useCoordinatorV2 === 'boolean' ? view.useCoordinatorV2 : null,
  );
  useEffect(() => {
    if (typeof view.useCoordinatorV2 === 'boolean') setUseV2(view.useCoordinatorV2);
  }, [view.useCoordinatorV2]);
  /** "Continue worker threads after Ghostex closes", the same way. */
  const [continueWorkers, setContinueWorkers] = useState<boolean | null>(
    typeof view.continueWorkersAfterRestart === 'boolean' ? view.continueWorkersAfterRestart : null,
  );
  useEffect(() => {
    if (typeof view.continueWorkersAfterRestart === 'boolean') setContinueWorkers(view.continueWorkersAfterRestart);
  }, [view.continueWorkersAfterRestart]);
  useEffect(() => {
    let cancelled = false;
    void call<typeof playbook>(machine, 'readCoordinatorPlaybook', {}).then((answer) => {
      if (!cancelled && answer.result !== null) setPlaybook(answer.result);
    });
    return () => {
      cancelled = true;
    };
  }, [machine]);

  const saveOverrides = async (text: string) => {
    const answer = await call<PlaybookView>(machine, 'setCoordinatorPlaybook', { overrides: text });
    if (answer.result !== null) {
      setPlaybook(answer.result);
      setEditing(false);
      setEditError(null);
      reread();
    } else {
      setEditError(answer.error);
    }
  };

  const saveSectionOverride = async (sectionId: string, text: string) => {
    const trimmed = text.trim();
    const answer = await call<PlaybookView>(machine, 'setCoordinatorPlaybook', {
      sectionOverride:
        trimmed.length === 0
          ? { section: sectionId, reset: true, scope: 'allProjects' }
          : { section: sectionId, text: trimmed, scope: 'allProjects' },
    });
    if (answer.result !== null) {
      setPlaybook(answer.result);
      setEditingSection(null);
      setEditError(null);
      reread();
    } else {
      setEditError(answer.error);
    }
  };

  const saveCustomize = async (patch: Record<string, unknown>) => {
    const answer = await call<PlaybookView>(machine, 'setCoordinatorPlaybook', {
      customize: { scope: 'allProjects', ...patch },
    });
    if (answer.result !== null) {
      setPlaybook(answer.result);
      setEditingPromptKind(null);
      setEditError(null);
      reread();
    } else {
      setEditError(answer.error);
      if (answer.error) onError(answer.error);
    }
  };

  const customize = playbook?.customize ?? null;
  const mode: 'ghostex' | 'custom' = customize?.mode === 'custom' ? 'custom' : 'ghostex';
  const defaultGuard = mode === 'ghostex';
  const replyLengthCheck = customize?.guards?.replyLengthCheck ?? defaultGuard;
  const replyMaxLines =
    typeof customize?.guards?.replyMaxLines === 'number' ? Math.round(customize.guards.replyMaxLines) : null;
  const replyMaxChars =
    typeof customize?.guards?.replyMaxChars === 'number' ? Math.round(customize.guards.replyMaxChars) : null;
  const remindersOn = customize?.guards?.reminders ?? defaultGuard;
  const blockSubagents = customize?.guards?.blockSubagents ?? defaultGuard;
  const workItemsOn = customize?.features?.workItems ?? true;
  const inboxAndPagesOn = customize?.features?.inboxAndPages ?? true;
  const autoHealOn = customize?.features?.autoHeal ?? true;
  const lineChoices =
    replyMaxLines !== null && !REPLY_LINE_CHOICES.includes(replyMaxLines)
      ? [...REPLY_LINE_CHOICES, replyMaxLines].sort((a, b) => a - b)
      : REPLY_LINE_CHOICES;
  const charChoices =
    replyMaxChars !== null && !REPLY_CHAR_CHOICES.includes(replyMaxChars)
      ? [...REPLY_CHAR_CHOICES, replyMaxChars].sort((a, b) => a - b)
      : REPLY_CHAR_CHOICES;

  return (
    <>
      <SettingsSection name="settings:coordinators:models">
        <SectionHeader title="Thread models" />
        <Caption>
          What a coordinator starts a thread on for each kind of work. A coordinator uses another only when you ask it
          to.
        </Caption>
        <CoordinatorWorkPickRows
          machine={machine}
          kinds={KINDS}
          picks={KINDS.map(({ key }) => view.setup.work[key])}
          icons={Object.fromEntries(agents.map((agent) => [agent.agentId, agent.icon ?? '']))}
          onView={onView}
          onError={onError}
        />
      </SettingsSection>
      <SettingsSection name="settings:coordinators:low-usage">
        <SectionHeader title="When usage runs low" />
        {/* The segmented control anchors the Settings search result itself. */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>When an agent runs low</Text>
          <SegmentedRow
            label="When an agent runs low"
            options={[
              { value: 'switch', label: 'Switch agent' },
              { value: 'ask', label: 'Ask me' },
              { value: 'stay', label: 'Wait for reset' },
            ]}
            value={choice}
            onChange={(next) => set({ lowUsage: next })}
          />
          <Text style={styles.linkDescription}>
            {choice === 'switch'
              ? 'Once every account of an agent has little room left, new threads start on the agent you pick below.'
              : choice === 'stay'
                ? 'New threads stay on the same agent and wait for its usage to reset.'
                : 'The coordinator asks you once before it starts new threads on another agent.'}
          </Text>
        </View>
        {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): Switch to matters only while Switch agent is
            picked, so it is hidden otherwise. */}
        {choice === 'switch' ? (
          <PickerRow
            label="↳ Switch to"
            sheetTitle="Switch to"
            subtitle="Each kind of work moves to this agent's model and effort for that kind."
            options={agents.map((agent) => ({
              value: agent.agentId,
              label: `${agentName(agent.name)}, matched by kind`,
            }))}
            value={low.otherAgent ?? null}
            onChange={(next) => set({ otherAgent: next })}
          />
        ) : null}
        <PickerRow
          label="Keep every account under"
          subtitle="A new thread never starts on an account that has used this much of its weekly limit."
          options={[
            { value: 'none', label: 'No cap' },
            ...caps.map((entry) => ({ value: String(entry), label: `${entry}% of weekly` })),
          ]}
          value={cap === null ? 'none' : String(cap)}
          onChange={(next) => set({ weeklyCap: next === 'none' ? null : Number(next) })}
        />
      </SettingsSection>
      <SettingsSection name="settings:coordinators:computers">
        <SectionHeader title="Where threads run" />
        <Caption>
          Computers a coordinator may start threads on. Connected computers show here once their agents are shared.
        </Caption>
        {view.computers.map((computer) => (
          <ToggleRow
            key={computer.name}
            label={computer.name}
            detail={computer.local ? `The computer these settings are on` : undefined}
            value={computer.allowed !== false}
            onValueChange={(allowed) => set({ computer: { name: computer.name, allowed } })}
          />
        ))}
        <Caption>Accounts threads may use: set on each account in the computer&apos;s Settings &gt; Accounts.</Caption>
      </SettingsSection>
      <SettingsSection name="settings:coordinators:playbook">
        <SectionHeader title="Playbook" />
        {useV2 !== null ? (
          <ToggleRow
            label="Use Coordinator v2"
            detail="New coordinators start on Coordinator v2: work items, an Inbox for what needs you, and Live pages for status. Off, they start on v1. Coordinators you already have keep their version; while this is on, a v1 coordinator offers Upgrade to v2."
            value={useV2}
            onValueChange={(next) => {
              setUseV2(next);
              void saveUseCoordinatorV2(machine, next).then((failed) => {
                if (failed !== null) {
                  setUseV2(!next);
                  onError(failed);
                } else reread();
              });
            }}
          />
        ) : null}
        {continueWorkers !== null ? (
          <ToggleRow
            label="Continue worker threads after Ghostex closes"
            detail="Worker threads that were working when Ghostex or the computer closed continue by themselves when it starts again, compacting long ones first. Off, their coordinator asks you first with Continue and Not now."
            value={continueWorkers}
            onValueChange={(next) => {
              setContinueWorkers(next);
              void saveCoordinatorSwitch(machine, 'coordinatorContinueWorkersAfterRestart', next).then((failed) => {
                if (failed !== null) {
                  setContinueWorkers(!next);
                  onError(failed);
                } else reread();
              });
            }}
          />
        ) : null}
        {customize !== null ? (
          <>
            <LinkRow
              title="Customize coordinator"
              description={customize.summaryBadge ?? overridesLine(playbook)}
              onPress={() => setCustomizeOpen((open) => !open)}
            />
            {customizeOpen ? (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardLabel}>Coordinator mode (All projects)</Text>
                  <SegmentedRow
                    label="Coordinator mode"
                    options={[
                      { value: 'ghostex', label: 'Ghostex Coordinator' },
                      { value: 'custom', label: 'Custom Coordinator' },
                    ]}
                    value={mode}
                    onChange={(next) => {
                      const nextMode = next === 'custom' ? 'custom' : 'ghostex';
                      const nextGuard = nextMode === 'ghostex';
                      void saveCustomize({
                        mode: nextMode,
                        guards: {
                          replyLengthCheck: nextGuard,
                          reminders: nextGuard,
                          blockSubagents: nextGuard,
                        },
                      });
                    }}
                  />
                  <Text style={styles.linkDescription}>
                    {mode === 'custom'
                      ? 'Uses your own coordinator and worker prompts. Opinionated guards default to off; opt in below.'
                      : 'Keeps Ghostex Coordinator v2 updates on untouched sections while letting you override sections, rules and guards.'}
                  </Text>
                </View>
                {mode === 'ghostex' ? (
                  <>
                    {(playbook?.sections?.length ?? 0) > 0 ? (
                      <>
                        <LinkRow
                          title="Playbook sections"
                          description={(() => {
                            const list = playbook?.sections ?? [];
                            const count = list.filter((entry) => entry.overridden).length;
                            if (count === 0) return `${list.length} sections · Tap to override one in place`;
                            const word = count === 1 ? '1 overridden' : `${count} overridden`;
                            return `${word} of ${list.length} · Untouched sections keep updates`;
                          })()}
                          onPress={() => setSectionsOpen((open) => !open)}
                        />
                        {sectionsOpen
                          ? (playbook?.sections ?? []).map((section) => (
                              <LinkRow
                                key={section.id}
                                title={`## ${section.heading}`}
                                description={sectionStatusLine(section)}
                                onPress={() => {
                                  setEditError(null);
                                  setEditingSection(section);
                                }}
                              />
                            ))
                          : null}
                      </>
                    ) : null}
                    <LinkRow
                      title="Extra rules"
                      description={
                        (customize.extraRules ?? '').trim().length > 0
                          ? (customize.extraRules ?? '').trim().split('\n')[0]
                          : 'None · Appended after Ghostex playbook'
                      }
                      onPress={() => {
                        setEditError(null);
                        setEditingPromptKind('extra');
                      }}
                    />
                    <LinkRow
                      title="Worker rules"
                      description={
                        (customize.workerRules ?? '').trim().length > 0
                          ? (customize.workerRules ?? '').trim().split('\n')[0]
                          : 'None · Appended to worker thread briefs'
                      }
                      onPress={() => {
                        setEditError(null);
                        setEditingPromptKind('worker');
                      }}
                    />
                  </>
                ) : (
                  <>
                    <LinkRow
                      title="Coordinator prompt"
                      description={
                        (customize.customCoordinatorPrompt ?? '').trim().length > 0
                          ? (customize.customCoordinatorPrompt ?? '').trim().split('\n')[0]
                          : 'Using minimal starter · Tap to write your own'
                      }
                      onPress={() => {
                        setEditError(null);
                        setEditingPromptKind('customCoordinator');
                      }}
                    />
                    <LinkRow
                      title="Worker prompt"
                      description={
                        (customize.workerRules ?? '').trim().length > 0
                          ? (customize.workerRules ?? '').trim().split('\n')[0]
                          : 'None · Tap to set worker thread instructions'
                      }
                      onPress={() => {
                        setEditError(null);
                        setEditingPromptKind('customWorker');
                      }}
                    />
                    <ToggleRow
                      label="Work items"
                      detail="Track tasks on the Work items board and include item commands."
                      value={workItemsOn}
                      onValueChange={(next) => void saveCustomize({ features: { workItems: next } })}
                    />
                    <ToggleRow
                      label="Inbox & Live pages"
                      detail="Surface decisions in Needs you and let coordinators publish Live pages."
                      value={inboxAndPagesOn}
                      onValueChange={(next) => void saveCustomize({ features: { inboxAndPages: next } })}
                    />
                    <ToggleRow
                      label="Auto-heal stuck threads"
                      detail="Nudge or recover worker threads that stall before reporting."
                      value={autoHealOn}
                      onValueChange={(next) => void saveCustomize({ features: { autoHeal: next } })}
                    />
                  </>
                )}
                <ToggleRow
                  label="Reply-length check"
                  detail="Ask coordinators and threads to shorten long replies or put details on a Live page."
                  value={replyLengthCheck}
                  onValueChange={(next) => void saveCustomize({ guards: { replyLengthCheck: next } })}
                />
                {replyLengthCheck ? (
                  <>
                    <PickerRow
                      label="↳ Most lines"
                      sheetTitle="Most lines"
                      options={[
                        { value: 'default', label: "Ghostex's limit (8)" },
                        ...lineChoices.map((n) => ({ value: String(n), label: `${n} lines` })),
                      ]}
                      value={replyMaxLines === null ? 'default' : String(replyMaxLines)}
                      onChange={(next) =>
                        void saveCustomize({
                          guards: { replyMaxLines: next === 'default' ? null : Number(next) },
                        })
                      }
                    />
                    <PickerRow
                      label="↳ Most characters"
                      sheetTitle="Most characters"
                      options={[
                        { value: 'default', label: "Ghostex's limit (1,000)" },
                        ...charChoices.map((n) => ({ value: String(n), label: `${n.toLocaleString()} characters` })),
                      ]}
                      value={replyMaxChars === null ? 'default' : String(replyMaxChars)}
                      onChange={(next) =>
                        void saveCustomize({
                          guards: { replyMaxChars: next === 'default' ? null : Number(next) },
                        })
                      }
                    />
                  </>
                ) : null}
                <ToggleRow
                  label="Coordinator reminders"
                  detail="Reminders under user messages (open questions, unlinked pages, R# tracking)."
                  value={remindersOn}
                  onValueChange={(next) => void saveCustomize({ guards: { reminders: next } })}
                />
                <ToggleRow
                  label="Block built-in subagent tools"
                  detail="Stop coordinators from calling harness subagents instead of Ghostex worker threads."
                  value={blockSubagents}
                  onValueChange={(next) => void saveCustomize({ guards: { blockSubagents: next } })}
                />
                <LinkRow
                  title="View effective playbook"
                  description="Preview the exact guide active coordinators read."
                  onPress={() => setViewing(true)}
                />
              </>
            ) : null}
          </>
        ) : (
          <>
            <LinkRow
              title="View playbook"
              description="How your coordinators work: Ghostex's playbook (with your section overrides), then any extra rules."
              onPress={() => setViewing(true)}
            />
            {(playbook?.sections?.length ?? 0) > 0 ? (
              <>
                <LinkRow
                  title="Playbook sections"
                  description={(() => {
                    const list = playbook?.sections ?? [];
                    const count = list.filter((entry) => entry.overridden).length;
                    if (count === 0) return `${list.length} sections · Tap to override one in place`;
                    const word = count === 1 ? '1 overridden' : `${count} overridden`;
                    return `${word} of ${list.length} · Untouched sections keep updates`;
                  })()}
                  onPress={() => setSectionsOpen((open) => !open)}
                />
                {sectionsOpen
                  ? (playbook?.sections ?? []).map((section) => (
                      <LinkRow
                        key={section.id}
                        title={`## ${section.heading}`}
                        description={sectionStatusLine(section)}
                        onPress={() => {
                          setEditError(null);
                          setEditingSection(section);
                        }}
                      />
                    ))
                  : null}
              </>
            ) : null}
            <LinkRow
              title={(playbook?.sections?.length ?? 0) > 0 ? 'Extra rules' : 'Edit overrides'}
              description={overridesLine(playbook)}
              onPress={() => {
                setEditError(null);
                setEditing(true);
              }}
            />
          </>
        )}
      </SettingsSection>
      {viewing ? (
        <CoordinatorPlaybookSheet
          computer={machineName(machine)}
          load={async () => {
            const answer = await call<{ guide?: string }>(machine, 'readCoordinatorGuide', {});
            if (answer.result === null) throw new Error(answer.error ?? 'The playbook did not load.');
            return (answer.result.guide ?? '').trim();
          }}
          onClose={() => setViewing(false)}
        />
      ) : null}
      <PromptDialog
        visible={editing}
        title={(playbook?.sections?.length ?? 0) > 0 ? 'Extra playbook rules' : 'Playbook overrides'}
        body="Appended after Ghostex's playbook for every coordinator. Leave empty to remove."
        placeholder="Write extra rules"
        initialValue={playbook?.overrides?.text ?? ''}
        multiline
        error={editError === null ? null : shownEditError}
        confirmLabel="Save"
        onSubmit={(text) => void saveOverrides(text)}
        onCancel={() => {
          setEditing(false);
          setEditError(null);
        }}
      />
      {editingPromptKind !== null ? (
        <PromptDialog
          key={editingPromptKind}
          visible
          title={
            editingPromptKind === 'extra'
              ? 'Extra rules'
              : editingPromptKind === 'worker'
                ? 'Worker rules'
                : editingPromptKind === 'customCoordinator'
                  ? 'Coordinator prompt'
                  : 'Worker prompt'
          }
          body={
            editingPromptKind === 'extra'
              ? "Appended after Ghostex's playbook and ranked above it. Leave blank to clear."
              : editingPromptKind === 'worker'
                ? 'Appended to every worker thread brief started by coordinators.'
                : editingPromptKind === 'customCoordinator'
                  ? "Replaces Ghostex's shipped workflow in Custom mode. Leave blank for the minimal starter."
                  : "Replaces Ghostex's default worker-thread instructions in Custom mode."
          }
          placeholder="Write instructions"
          initialValue={
            editingPromptKind === 'extra'
              ? (customize?.extraRules ?? '')
              : editingPromptKind === 'worker' || editingPromptKind === 'customWorker'
                ? (customize?.workerRules ?? '')
                : (customize?.customCoordinatorPrompt ?? '') || (customize?.starters?.minimalCoordinator ?? '')
          }
          multiline
          error={editError === null ? null : shownEditError}
          confirmLabel="Save"
          onSubmit={(text) => {
            if (editingPromptKind === 'extra') void saveCustomize({ extraRules: text });
            else if (editingPromptKind === 'customCoordinator')
              void saveCustomize({ customCoordinatorPrompt: text });
            else void saveCustomize({ workerRules: text });
          }}
          onCancel={() => {
            setEditingPromptKind(null);
            setEditError(null);
          }}
        />
      ) : null}
      {editingSection !== null ? (
        <PromptDialog
          key={editingSection.id}
          visible
          title={editingSection.heading}
          body="Replaces only this section for all projects; other sections keep Ghostex's updates. Clear all text to restore Ghostex's default."
          placeholder="Replacement text for this section"
          initialValue={editingSection.text}
          multiline
          error={editError === null ? null : shownEditError}
          confirmLabel="Save"
          onSubmit={(text) => void saveSectionOverride(editingSection.id, text)}
          onCancel={() => {
            setEditingSection(null);
            setEditError(null);
          }}
        />
      ) : null}
    </>
  );
}
