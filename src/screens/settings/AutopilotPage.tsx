/**
 * Settings › Autopilot: the same choices, summary and log as the desktop's Settings › Autopilot,
 * for one computer (Autopilot is each computer's own: its gxserver keeps the choices and acts on its
 * sessions). Read and saved through that computer's `/api/autopilot`
 * (server/src/server/autopilot_http.rs); a change shows at once, and a refusal puts it back.
 *
 * CDXC:Autopilot 2026-11-07 DECISION: User (Q1600): the phone gets Autopilot too, "Yes: the pill, the settings and the log".
 */

import { pluralWord } from '../../plural';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { navigationRef, openDeepLink } from '../../app/deepLinks';
import { PERMISSION_LEVELS_CAPABILITY } from '../../settings/permissionLevel';
import { openAddComputer } from './openAddComputer';
import { sessionDeepLink } from '../../app/deepLinkHandler';
import { chatMachineLink, unreachableMessage } from '../../chat/rust/machine-link';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { Masked } from '../../broadcast/Masked';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import ActionSheet from '../../components/common/ActionSheet';
import { useAppearance } from '../../theme/useAppearance';
import { AutopilotSupervisorRows, type SupervisorLabels } from './AutopilotSupervisorRows';
import { SettingsSection } from './SectionBoundary';
import { SettingsSearchAnchor, useSettingsSearchFocus } from './search/SettingsSearchAnchor';
import {
  Caption,
  NoticeCard,
  LinkRow,
  PickerRow,
  SectionHeader,
  SegmentedRow,
  SettingsScreenLayout,
  StepperRow,
  ToggleRow,
  useSettingsStyles,
} from './SettingsControls';

const CALL_TIMEOUT_MS = 15_000;
const LOG_PAGE = 50;

type Config = {
  enabled: boolean;
  enabledAt: string | null;
  scope: 'all' | 'projects' | 'sessions';
  tier: 'heal' | 'decide' | 'everything';
  limits: Record<string, boolean>;
  answerQuestions: boolean;
  answerAfterMinutes: number;
  answerApprovals: boolean;
  /** Absent on a computer whose Ghostex predates the switch: then the row is hidden and the old wording kept. */
  readOnlyLeavePlan?: boolean;
  /**
   * "Use a limit reset when an account hits its limit" (server/src/autopilot/config.rs `use_limit_resets`, off by
   * default); absent on a computer whose Ghostex predates it, which hides the row. The phone is the user's own device,
   * so the computer lets it turn the switch on.
   */
  useLimitResets?: boolean;
  /**
   * Removals Claude's own safety check flags as dangerous (server/src/autopilot/config.rs `flagged_removals`):
   * left for the user, or approved only after Autopilot's supervisor checks them. Absent on a computer whose Ghostex
   * predates it, which hides the row. Only the user turns the supervisor option on; the phone is the user's device.
   */
  flaggedRemovals?: 'leaveForMe' | 'askSupervisor';
  /**
   * "GitHub commands" (server/src/autopilot/config.rs `GhCommands`): what Autopilot does with the gh commands that
   * change something on GitHub. Absent on a computer whose Ghostex predates it, which hides the row.
   */
  ghCommands?: 'allowAll' | 'checkSupervisor' | 'holdRisky';
  /** The old two choices, still saved alongside `supervisorPick` (`custom` for any other pick). */
  supervisor: 'opusMedium' | 'solHigh' | 'custom';
  sweepSeconds: number;
  /** Supervisor check-up period in minutes, 0 is Off; absent from a computer whose Ghostex predates it. */
  checkupMinutes?: number;
};

type LogEntry = {
  at: string;
  projectId: string;
  sessionId: string;
  title: string;
  project: string;
  saw: string;
  did: string;
  rule: string;
  outcome: 'done' | 'failed' | 'parked';
};

type View_ = {
  config: Config;
  projects: { projectId: string; name: string; path?: string; in: boolean }[];
  sessions: { projectId: string; sessionId: string; title: string; project: string; on: boolean }[];
  summary: { actions: number; keptMoving: number; parkedCount: number; failed: number };
  log: LogEntry[];
  watching: { covered: number };
  /** The supervisor (`supervisor_view`, server/src/server/autopilot_judge.rs); its session once one exists. */
  supervisor?: { projectId?: string; sessionId?: string } | null;
  /** The two supervisor rows' picks; absent on a computer whose Ghostex predates any-model picks (#765). */
  supervisorLabels?: SupervisorLabels;
  /**
   * The question waits the computer takes, 0 (Right away) among them; absent on a computer whose Ghostex predates
   * Autopilot without the timer, which still waits a minute before an approval and has no Right away.
   */
  answerWaits?: number[];
};

/** The two supervisor choices a computer has whose Ghostex predates the model picker. */
const SUPERVISOR_CHOICES: readonly { value: 'opusMedium' | 'solHigh'; label: string }[] = [
  { value: 'opusMedium', label: 'Claude Opus 5.5 · Medium' },
  { value: 'solHigh', label: 'Codex GPT 6.1 Sol · High' },
];

/** The check-up's choices, as the desktop lists them (server/src/autopilot/config.rs, `CHECKUP_MINUTES`). */
const CHECKUP_CHOICES: readonly { minutes: number; label: string }[] = [
  { minutes: 0, label: 'Off' },
  { minutes: 10, label: 'Every 10 minutes' },
  { minutes: 20, label: 'Every 20 minutes' },
  { minutes: 30, label: 'Every 30 minutes' },
  { minutes: 60, label: 'Every hour' },
];

/*
 * CDXC:Autopilot 2026-12-01 DECISION: user (Q332, the phone), "Yes, add it": the desktop's "GitHub commands" choice
 * on the phone, with the same three choices and the same words (the user's Q316, Q327 and Q328 answers are in
 * server/src/autopilot/config.rs `GhCommands`). It reads and sets the computer's own setting. User (Q340), shown
 * the choices as a fold: "show it as a bottom sheet for the dropdown choices pls (like we do in other places)", so
 * the row opens the shared pick-one sheet (`ActionSheet`), each choice with its line under it.
 */
const GH_COMMANDS: readonly {
  value: NonNullable<Config['ghCommands']>;
  label: string;
  short: string;
  detail: string;
}[] = [
  {
    value: 'allowAll',
    label: 'Allow all',
    short: 'Allow all',
    detail:
      'Autopilot approves the other gh commands: closing or editing pull requests and issues, gists, runs, workflows, secrets, repository settings, deleting.',
  },
  {
    value: 'checkSupervisor',
    label: 'Check them with the supervisor',
    short: 'Supervisor checks',
    detail:
      "The supervisor checks each gh command that changes something on GitHub: it approves it, or declines it and tells the agent what to do instead. If the supervisor can't answer, the card waits for you.",
  },
  {
    value: 'holdRisky',
    label: 'Hold the risky ones',
    short: 'Hold the risky ones',
    detail:
      'Autopilot declines gh commands that are hard to undo or touch access: deleting anything, creating, renaming, archiving, transferring or editing a repository, secrets and variables, SSH and GPG keys, signing out. It approves the rest.',
  },
];

/** What no choice changes, said once at the top of the sheet. */
const GH_COMMANDS_NOTE =
  'Merging, creating pull requests and comments, releases and running workflows follow the switches under Hard limits it may cross.';

/** The hard limits, as the desktop page lists them. */
const HARD_LIMITS: readonly { key: string; label: string; detail: string }[] = [
  {
    key: 'pushBranch',
    label: 'Push a branch',
    detail: 'Push work to a branch other than main. Nothing reaches your users.',
  },
  {
    key: 'finishRelease',
    label: 'Finish a release you asked for',
    detail: 'Retry its failed jobs, push and publish it. It never starts one.',
  },
  { key: 'pushMain', label: 'Push main', detail: "Other sessions' local commits could go with it." },
  { key: 'merge', label: 'Merge pull requests', detail: 'Merge a pull request on GitHub.' },
  {
    key: 'deleteOutsideProject',
    label: 'Delete outside the project',
    detail: 'Delete files outside the project and its work folders.',
  },
  /*
   * CDXC:Autopilot 2026-11-30 DECISION: user (Q292, "Add a switch"): file changes outside the project get a
   * switch with the same shape as the other hard limits, on the computer and on the phone. A computer that
   * does not know the limit yet sends no `writeOutsideProject`, so the row is left out there (`knownLimits`).
   * User (Q310, "short"): its line is exactly "Edit files outside the project. Never keys or settings files."
   * The exception for what Claude itself flags in a Native Claude chat is not on the row; Ghostex Help explains it.
   */
  {
    key: 'writeOutsideProject',
    label: 'Change files outside the project',
    detail: 'Edit files outside the project. Never keys or settings files.',
  },
  { key: 'postPublicly', label: 'Post publicly', detail: 'Post on Discord or X, comment on GitHub, or send email.' },
];

/*
 * CDXC:Autopilot 2026-11-14 DECISION: User, on the Autopilot design page: layout C (Off / Careful / Full
 * presets over one row per situation, Q3030), the level merged into those rows (Q3031), Safe steps' words
 * fixed (Q3032), hard limits only with All but limits (Q3033), what Every session leaves out listed (Q3036),
 * the supervisor and the sweep under Advanced (Q3037), and the phone the same as the desktop (Q3038).
 * SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/autopilot.rs (the same preset table),
 * server/src/autopilot/config.rs (`Tier`).
 */
type Preset = 'off' | 'careful' | 'full' | 'custom';
type QuestionChoice = 'wait' | '0' | '5' | '10' | '15';
type PermissionChoice = 'wait' | 'safe' | 'all';

/** When it asks a question; an old saved Heal level answers nothing (the computer reads it that way too). */
function questionChoice(config: Config): QuestionChoice {
  if (!config.answerQuestions || config.tier === 'heal') return 'wait';
  const minutes = config.answerAfterMinutes;
  return minutes === 0 ? '0' : minutes === 5 ? '5' : minutes === 15 ? '15' : '10';
}

function permissionChoice(config: Config): PermissionChoice {
  if (!config.answerApprovals || config.tier === 'heal') return 'wait';
  return config.tier === 'decide' ? 'safe' : 'all';
}

/** The hard limits do not count: Careful never crosses one, and on Full they are extras. */
function presetOf(config: Config): Preset {
  if (!config.enabled) return 'off';
  const question = questionChoice(config);
  const permission = permissionChoice(config);
  if (question === '15' && permission === 'safe') return 'careful';
  if (question === '10' && permission === 'all') return 'full';
  return 'custom';
}

function presetPatch(preset: Preset): Partial<Config> {
  switch (preset) {
    case 'off':
      return { enabled: false };
    case 'careful':
      return { enabled: true, answerQuestions: true, answerAfterMinutes: 15, answerApprovals: true, tier: 'decide' };
    case 'full':
      return {
        enabled: true,
        answerQuestions: true,
        answerAfterMinutes: 10,
        answerApprovals: true,
        tier: 'everything',
      };
    default:
      return { enabled: true };
  }
}

const PRESET_LINE: Record<Exclude<Preset, 'off'>, string> = {
  careful: 'Careful: answers questions after 15 minutes and approves safe steps at once.',
  full: 'Full: answers questions after 10 minutes and approves anything that is not a hard limit at once.',
  custom: 'Custom: your own choices below.',
};

const PERMISSION_LINE: Record<PermissionChoice, string> = {
  wait: 'Permission prompts, Connectors cards and folder trust wait for you.',
  safe: 'As soon as it asks, it approves reads, builds, tests, edits and local commits inside the project; anything else waits for you, and hard limits are declined.',
  all: 'As soon as it asks, it approves anything that is not a hard limit below and declines the rest.',
};

/** Whether the computer answers at once (Autopilot without the timer); an older one waits a minute first. */
function answersAtOnce(view: View_ | null): boolean {
  return Array.isArray(view?.answerWaits);
}

/**
 * The approval lines a computer whose Ghostex predates Autopilot without the timer needs, as whole sentences so each
 * has its own translation: it still waits a minute for you before it answers.
 */
const MINUTE_FIRST: Record<string, string> = {
  [PRESET_LINE.careful]: 'Careful: answers questions after 15 minutes and approves safe steps after a minute.',
  [PRESET_LINE.full]:
    'Full: answers questions after 10 minutes and approves anything that is not a hard limit after a minute.',
  [PERMISSION_LINE.safe]:
    'After a minute without your answer, it approves reads, builds, tests, edits and local commits inside the project; anything else waits for you, and hard limits are declined.',
  [PERMISSION_LINE.all]:
    'After a minute without your answer, it approves anything that is not a hard limit below and declines the rest.',
  "The supervisor checks each gh command that changes something on GitHub: it approves it, or declines it and tells the agent what to do instead. If the supervisor can't answer, the card waits for you.":
    "After a minute without your answer, the supervisor checks each gh command that changes something on GitHub: it approves it, or declines it and tells the agent what to do instead. If the supervisor can't answer, the card waits for you.",
  "The supervisor checks the whole command first: it approves it, or declines it and tells the agent to do it another way. If the supervisor can't answer, the card waits for you.":
    "After a minute without your answer, the supervisor checks the whole command first: it approves it, or declines it and tells the agent to do it another way. If the supervisor can't answer, the card waits for you.",
};

/** A line about approvals in the words of the computer: an older one still waits a minute first. */
function minuteFirst(line: string, atOnce: boolean): string {
  return atOnce ? line : (MINUTE_FIRST[line] ?? line);
}

/**
 * The read-only sentence of that line. A computer that sends `readOnlyLeavePlan` has the new behaviour
 * (CDXC:Autopilot 2026-11-18 in server/src/autopilot/config.rs); one that does not still leaves a
 * read-only thread's cards for you, so its words stay true.
 */
function readOnlyLine(config: Config): string {
  return config.readOnlyLeavePlan === undefined
    ? "A read-only thread's cards always wait for you."
    : 'A read-only thread stays in plan mode: its reads are approved, the rest declined.';
}

async function call(
  machine: MachineRecord,
  params: Record<string, unknown>,
): Promise<{ view: View_ | null; error: string | null }> {
  try {
    const answer = await chatMachineLink(machine).rpc('autopilot', params, CALL_TIMEOUT_MS);
    if (answer.error !== null) {
      const unknown = /unknown|not a gxserver|no gxserver endpoint/i.test(answer.error.message);
      return {
        view: null,
        error: unknown
          ? `Update Ghostex on ${machineName(machine)} to use Autopilot from your phone.`
          : answer.error.message,
      };
    }
    return { view: answer.result as View_, error: null };
  } catch (error) {
    return { view: null, error: error instanceof Error ? error.message : unreachableMessage(machineName(machine)) };
  }
}

/** "14:02" today, "Mon 14:02" this week, else the date. */
function when(at: string | null | undefined): string {
  if (!at) return 'now';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return 'now';
  const now = new Date();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return time;
  if (now.getTime() - date.getTime() < 6 * 24 * 3600_000)
    return `${date.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

export default function AutopilotPage() {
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
  const [logLimit, setLogLimit] = useState(LOG_PAGE);

  const send = useCallback(
    async (params: Record<string, unknown>) => {
      if (machine === null) return;
      const answer = await call(machine, { ...params, limit: logLimit });
      if (answer.view !== null) {
        setView(answer.view);
        setError(null);
      } else {
        setError(answer.error);
        // A refused change: read what the computer has.
        if (params.op !== 'read')
          void call(machine, { op: 'read', limit: logLimit }).then((read) => read.view && setView(read.view));
      }
    },
    [machine, logLimit],
  );

  useEffect(() => {
    setView(null);
    void send({ op: 'read' });
    const timer = setInterval(() => void send({ op: 'read' }), 15_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine?.id, logLimit]);

  if (machine === null)
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title="No computer yet"
          detail="Autopilot runs on your computer. Add one to set it up."
          action={{ label: 'Add a computer', onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );

  /** Changes some choices: on screen at once, then saved. */
  const set = (patch: Partial<Config>) => {
    if (view !== null)
      setView({
        ...view,
        config: { ...view.config, ...patch, limits: { ...view.config.limits, ...(patch.limits ?? {}) } },
      });
    void send({ op: 'set', patch });
  };

  return (
    <SettingsScreenLayout intro="Keeps your sessions going while you are away, on the computer below, until you turn it off.">
      {machines.length > 1 ? (
        <SettingsSection name="settings:autopilot:computer">
          <PickerRow
            label="Computer"
            options={machines.map((entry) => ({ value: entry.id, label: machineDisplayLabel(entry) }))}
            value={machine.id}
            onChange={setPickedId}
          />
        </SettingsSection>
      ) : null}
      {error !== null ? (
        <NoticeCard
          tone="error"
          title="Autopilot didn't go through"
          detail={error}
          action={view === null ? { label: 'Try again', onPress: () => void send({ op: 'read' }) } : null}
        />
      ) : null}
      {view === null ? (
        error === null ? (
          <Caption>Reading Autopilot…</Caption>
        ) : null
      ) : (
        <AutopilotBody
          machine={machine}
          view={view}
          slim={chatMachineLink(machine).capabilities()?.includes(PERMISSION_LEVELS_CAPABILITY) === true}
          set={set}
          send={send}
          onView={(next) => {
            setView(next as View_);
            setError(null);
          }}
          onError={setError}
          onMore={() => setLogLimit((limit) => limit + LOG_PAGE)}
          logLimit={logLimit}
        />
      )}
    </SettingsScreenLayout>
  );
}

/** The sections of the page that fold, at most one open at a time. */
type Fold = 'sessions' | 'limits' | 'supervisor' | 'log';

/**
 * The rows that pick one of a few choices open the shared pick-one sheet (`ActionSheet`), one at a time.
 *
 * CDXC:Autopilot 2026-12-01 DECISION: user (Q343, "Use the bottom sheet for the screen's other choices too?"):
 * "yes". "When it asks a question", "When it asks permission" and "Removals Claude flags as dangerous" open the
 * sheet like "GitHub commands"; the two switches that sat in the permission fold are rows of their own under it.
 * "Which sessions", "Hard limits it may cross", "Supervisor and sweep" and "Log" hold lists and switches and stay
 * folds.
 */
type Sheet = 'questions' | 'permission' | 'flagged' | 'ghCommands';

/** The fold a Settings search result lands in, so it opens there. */
function foldOf(section: string, label: string | undefined): Fold | null {
  switch (section) {
    case 'settings:autopilot:switch':
      return label === 'Which sessions' ? 'sessions' : null;
    case 'settings:autopilot:limits':
      return 'limits';
    case 'settings:autopilot:advanced':
      return 'supervisor';
    case 'settings:autopilot:log':
      return 'log';
    default:
      return null;
  }
}

/** A folded section's row: its title and current choice; a tap opens or closes it. */
function FoldRow({
  title,
  value,
  open,
  onPress,
}: {
  title: string;
  value: string;
  open: boolean;
  onPress: () => void;
}) {
  const styles = useSettingsStyles();
  return (
    <SettingsSearchAnchor label={title}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${value}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        onPress={onPress}
      >
        <Text style={styles.rowLabel}>{title}</Text>
        <Text style={styles.value} numberOfLines={1}>
          {value}
        </Text>
        <Text style={[styles.chevron, { transform: [{ rotate: open ? '-90deg' : '90deg' }] }]}>›</Text>
      </Pressable>
    </SettingsSearchAnchor>
  );
}

const QUESTION_VALUE: Record<QuestionChoice, string> = {
  wait: 'Wait for me',
  '0': 'Right away',
  '5': '5 min',
  '10': '10 min',
  '15': '15 min',
};
const PERMISSION_VALUE: Record<PermissionChoice, string> = {
  wait: 'Wait for me',
  safe: 'Safe steps',
  all: 'All but limits',
};
const SCOPE_VALUE: Record<Config['scope'], string> = {
  all: 'Every session',
  projects: 'Projects I pick',
  sessions: 'Sessions I pick',
};

function AutopilotBody({
  machine,
  view,
  set,
  send,
  onView,
  onError,
  onMore,
  logLimit,
  slim,
}: {
  machine: MachineRecord;
  view: View_;
  /**
   * The computer has permission levels (`permissionLevels`): approvals, read-only threads, flagged removals, hard
   * limits and GitHub commands are on its Settings > Permissions, so this page keeps only the while-away choices.
   */
  slim: boolean;
  set: (patch: Partial<Config>) => void;
  send: (params: Record<string, unknown>) => Promise<void>;
  onView: (view: unknown) => void;
  onError: (message: string) => void;
  onMore: () => void;
  logLimit: number;
}) {
  const { config } = view;
  /*
   * CDXC:Autopilot 2026-11-30 DECISION: User, on the phone Autopilot layouts page (Q274), picked "D. Sections that
   * fold" for this screen being "very text heavy": the mode stays on top, then one row per setting showing its
   * current choice; a tap opens it in place with its controls and full wording, one section open at a time.
   * Supersedes the phone half of Q3038 ("the phone the same as the desktop") for this layout; the desktop keeps its
   * own page until the user decides.
   */
  const focus = useSettingsSearchFocus();
  const [open, setOpen] = useState<Fold | null>(() =>
    focus === null ? null : foldOf(focus.section, focus.target?.label)
  );
  useEffect(() => {
    if (focus === null) return;
    const landed = foldOf(focus.section, focus.target?.label);
    if (landed !== null) setOpen(landed);
  }, [focus]);
  const toggle = (fold: Fold) => setOpen((current) => (current === fold ? null : fold));
  const [sheet, setSheet] = useState<Sheet | null>(null);
  /** A sheet row's press: close the sheet, then save the pick when it differs. */
  const pick = (changed: boolean, patch: Partial<Config>) => {
    setSheet(null);
    if (changed) set(patch);
  };
  const minutes = Math.round(config.sweepSeconds / 60);
  const preset = presetOf(config);
  const question = questionChoice(config);
  const permission = permissionChoice(config);
  const atOnce = answersAtOnce(view);
  // Right away only on a computer that has it; an older one would save 10 minutes instead.
  const questionChoices: readonly QuestionChoice[] = atOnce
    ? ['wait', '0', '5', '10', '15']
    : ['wait', '5', '10', '15'];
  const supervisorSession =
    typeof view.supervisor?.sessionId === 'string' &&
    view.supervisor.sessionId.length > 0 &&
    typeof view.supervisor.projectId === 'string' &&
    view.supervisor.projectId.length > 0
      ? view.supervisor.sessionId
      : null;
  const nameCount = (name: string) =>
    view.projects.filter((project) => project.name.toLowerCase() === name.toLowerCase()).length;
  // Projects I pick lists every project; Every session only the ones taken out (Q3036).
  const projectRows =
    config.scope === 'projects'
      ? view.projects
      : config.scope === 'all'
        ? view.projects.filter((project) => !project.in)
        : [];
  // Only the limits this computer knows: an older one has no switch for a newer limit.
  const knownLimits = HARD_LIMITS.filter((limit) => limit.key in config.limits);
  const allowedLimits = knownLimits.filter((limit) => config.limits[limit.key] === true).length;
  // Project and session names, and their paths, are masked like the session list in Broadcast mode.
  const masked = useWasmMaskedTexts([
    ...projectRows.flatMap((project) => [project.name, project.path ?? '']),
    ...view.sessions.flatMap((session) => [session.title, session.project]),
  ]);
  const supervisorValue =
    view.supervisorLabels?.supervisor.label ??
    (config.supervisor === 'solHigh' ? 'GPT 6.1 Sol · High' : config.supervisor === 'opusMedium' ? 'Opus 5.5 · Medium' : 'Custom');
  return (
    <>
      <SettingsSection name="settings:autopilot:switch">
        {slim ? (
          <>
            <SectionHeader title="While you are away" />
            <ToggleRow
              label="Autopilot"
              value={config.enabled}
              onValueChange={(on) => set({ enabled: on })}
            />
            <Caption>
              {config.enabled
                ? `On since ${when(config.enabledAt)}, keeping ${view.watching.covered === 1 ? '1 session' : `${view.watching.covered} sessions`} going.`
                : 'Turn it on when you go to sleep or step away. It carries on stopped sessions, interrupts hung commands, reloads frozen ones and switches account at a limit.'}
            </Caption>
            <LinkRow
              title="Permissions"
              description="What agents may do without asking is set per computer in Settings › Agent Permissions."
              onPress={() => {
                if (navigationRef.isReady()) navigationRef.navigate('SettingsPage', { page: 'permissions' });
              }}
            />
          </>
        ) : (
          <>
            <SectionHeader title="Mode" />
            <SegmentedRow
              label="Autopilot"
              options={[
                { value: 'off', label: 'Off' },
                { value: 'careful', label: 'Careful' },
                { value: 'full', label: 'Full' },
                { value: 'custom', label: 'Custom' },
              ]}
              value={preset}
              onChange={(next) => set(presetPatch(next))}
            />
            <Caption>
              {preset === 'off'
                ? 'Carries on stopped sessions, interrupts hung commands, reloads frozen ones, switches account at a limit. Careful and Full also answer for you.'
                : `${preset === 'custom' ? PRESET_LINE[preset] : minuteFirst(PRESET_LINE[preset], atOnce)} On since ${when(config.enabledAt)}, keeping ${view.watching.covered === 1 ? '1 session' : `${view.watching.covered} sessions`} going.`}
            </Caption>
          </>
        )}
        {/* CDXC:Settings 2026-11-14 DECISION (AGENTS.md, Q3107): while Autopilot is off its page is
            this choice (and what it did); every choice under it shows once it is on. */}
        {config.enabled ? (
          <>
            <SectionHeader title="Choices" />
            <FoldRow
              title="Which sessions"
              value={SCOPE_VALUE[config.scope]}
              open={open === 'sessions'}
              onPress={() => toggle('sessions')}
            />
            {open === 'sessions' ? (
              <>
                <SegmentedRow
                  label="Which sessions"
                  options={[
                    { value: 'all', label: 'Every session' },
                    { value: 'projects', label: 'Projects I pick' },
                    { value: 'sessions', label: 'Sessions I pick' },
                  ]}
                  value={config.scope}
                  onChange={(scope) => set({ scope })}
                />
                {projectRows.map((project) => (
                  <ToggleRow
                    key={project.projectId}
                    label={masked(project.name)}
                    detail={
                      nameCount(project.name) > 1
                        ? project.path === undefined
                          ? undefined
                          : masked(project.path)
                        : config.scope === 'all'
                          ? 'Left out, with its worktrees. Switch on to put it back.'
                          : undefined
                    }
                    value={project.in}
                    onValueChange={(on) => void send({ op: 'setProject', projectId: project.projectId, on })}
                  />
                ))}
                {view.sessions.map((session) => (
                  <ToggleRow
                    key={`${session.projectId}:${session.sessionId}`}
                    label={masked(session.title)}
                    detail={
                      config.scope === 'all' && !session.on
                        ? `${masked(session.project)}. Left out from its chat's Autopilot pill.`
                        : masked(session.project)
                    }
                    value={session.on}
                    onValueChange={(on) =>
                      void send({ op: 'setSession', projectId: session.projectId, sessionId: session.sessionId, on })
                    }
                  />
                ))}
                {config.scope === 'sessions' && view.sessions.length === 0 ? (
                  <Caption>Put a session in with the Autopilot pill in its chat.</Caption>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </SettingsSection>
      {config.enabled ? (
        <>
          <SettingsSection name="settings:autopilot:questions">
            <FoldRow
              title="When it asks a question"
              value={QUESTION_VALUE[question]}
              open={false}
              onPress={() => setSheet('questions')}
            />
            <ActionSheet
              visible={sheet === 'questions'}
              title="When it asks a question"
              subtitle="After the time you pick without your answer, it picks each question's recommended choice. A question with none goes to the supervisor."
              items={questionChoices.map((value) => ({
                key: value,
                label: QUESTION_VALUE[value],
                ...(value === 'wait'
                  ? { detail: 'Questions wait for you.' }
                  : value === '0'
                    ? { detail: 'As soon as a question shows.' }
                    : {}),
                selected: question === value,
                onPress: () =>
                  pick(
                    question !== value,
                    value === 'wait'
                      ? { answerQuestions: false }
                      : { answerQuestions: true, answerAfterMinutes: Number(value) },
                  ),
              }))}
              onClose={() => setSheet(null)}
            />
          </SettingsSection>
          <SettingsSection name="settings:autopilot:permission">
            {!slim ? (
              <>
                <FoldRow
                  title="When it asks permission"
                  value={PERMISSION_VALUE[permission]}
                  open={false}
                  onPress={() => setSheet('permission')}
                />
                <ActionSheet
                  visible={sheet === 'permission'}
                  title="When it asks permission"
                  subtitle={readOnlyLine(config)}
                  items={(['wait', 'safe', 'all'] as const).map((value) => ({
                    key: value,
                    label: PERMISSION_VALUE[value],
                    detail: minuteFirst(PERMISSION_LINE[value], atOnce),
                    selected: permission === value,
                    onPress: () =>
                      pick(
                        permission !== value,
                        value === 'wait'
                          ? { answerApprovals: false }
                          : { answerApprovals: true, tier: value === 'safe' ? 'decide' : 'everything' },
                      ),
                  }))}
                  onClose={() => setSheet(null)}
                />
                {/* Hidden while permission prompts wait for you (AGENTS.md, Q3107), and on a computer that
                    does not send the field yet. */}
                {permission !== 'wait' && config.readOnlyLeavePlan !== undefined ? (
                  <ToggleRow
                    label="Let read-only threads leave plan mode"
                    detail="Autopilot approves a read-only helper's request to stop planning and start changing files, instead of keeping it in plan mode. Its edits and commands are then judged like any other session's."
                    value={config.readOnlyLeavePlan}
                    onValueChange={(on) => set({ readOnlyLeavePlan: on })}
                  />
                ) : null}
              </>
            ) : null}
            {config.useLimitResets !== undefined ? (
              <ToggleRow
                label="Use a limit reset when an account hits its limit"
                detail="When a session Autopilot covers waits on its Claude account's usage limit and no other account has room, Autopilot uses one of that account's limit resets: the soonest-expiring one that clears the limit, once Anthropic confirms the account is at that limit. It waits if the limit lifts on its own within 30 minutes. Each use is in the security log and the bell. Agents can't turn it on."
                value={config.useLimitResets}
                onValueChange={(on) => set({ useLimitResets: on })}
              />
            ) : null}
          </SettingsSection>
          {/* CDXC:Autopilot 2026-11-30 DECISION: user (Q258), "Yes, add it": the desktop's "Removals Claude flags as
              dangerous" row on the phone, with its wording. Only All but limits hands these to the supervisor, so
              the row shows only there, and only on a computer that sends the field. */}
          {!slim && permission === 'all' && config.flaggedRemovals !== undefined ? (
            <SettingsSection name="settings:autopilot:flagged">
              <FoldRow
                title="Removals Claude flags as dangerous"
                value={config.flaggedRemovals === 'askSupervisor' ? 'Supervisor checks' : 'Leave for me'}
                open={false}
                onPress={() => setSheet('flagged')}
              />
              <ActionSheet
                visible={sheet === 'flagged'}
                title="Removals Claude flags as dangerous"
                items={[
                  {
                    key: 'leaveForMe',
                    label: 'Leave for me',
                    detail: "Commands like rm -rf . that Claude's own safety check stops always wait for you.",
                    selected: config.flaggedRemovals !== 'askSupervisor',
                    onPress: () => pick(config.flaggedRemovals === 'askSupervisor', { flaggedRemovals: 'leaveForMe' }),
                  },
                  {
                    key: 'askSupervisor',
                    label: 'Approve dangerous commands after checking with supervisor model',
                    detail: minuteFirst(
                      "The supervisor checks the whole command first: it approves it, or declines it and tells the agent to do it another way. If the supervisor can't answer, the card waits for you.",
                      atOnce,
                    ),
                    selected: config.flaggedRemovals === 'askSupervisor',
                    onPress: () =>
                      pick(config.flaggedRemovals !== 'askSupervisor', { flaggedRemovals: 'askSupervisor' }),
                  },
                ]}
                onClose={() => setSheet(null)}
              />
            </SettingsSection>
          ) : null}
          {/* The hard limits show and count only with All but limits (Q3033). */}
          {!slim && permission === 'all' ? (
            <SettingsSection name="settings:autopilot:limits">
              <FoldRow
                title="Hard limits it may cross"
                value={allowedLimits === 0 ? 'None' : `${allowedLimits} allowed`}
                open={open === 'limits'}
                onPress={() => toggle('limits')}
              />
              {open === 'limits' ? (
                <>
                  {knownLimits.map((limit) => (
                    <ToggleRow
                      key={limit.key}
                      label={limit.label}
                      detail={limit.detail}
                      value={config.limits[limit.key] === true}
                      onValueChange={(on) => set({ limits: { [limit.key]: on } })}
                    />
                  ))}
                  <Caption>
                    Signing in, 2FA, identity checks and payments are never done: Autopilot leaves them for you with a
                    note.
                  </Caption>
                </>
              ) : null}
            </SettingsSection>
          ) : null}
          {/* Shown, like the hard limits above it, only with All but limits, and only on a computer that sends the
              choice (CDXC:Autopilot 2026-12-01 at `GH_COMMANDS`). */}
          {!slim && permission === 'all' && config.ghCommands !== undefined ? (
            <SettingsSection name="settings:autopilot:gh-commands">
              <FoldRow
                title="GitHub commands"
                value={GH_COMMANDS.find((choice) => choice.value === config.ghCommands)?.short ?? ''}
                open={false}
                onPress={() => setSheet('ghCommands')}
              />
              <ActionSheet
                visible={sheet === 'ghCommands'}
                title="GitHub commands"
                subtitle={GH_COMMANDS_NOTE}
                items={GH_COMMANDS.map((choice) => ({
                  key: choice.value,
                  label: choice.label,
                  detail: minuteFirst(choice.detail, atOnce),
                  selected: config.ghCommands === choice.value,
                  onPress: () => pick(choice.value !== config.ghCommands, { ghCommands: choice.value }),
                }))}
                onClose={() => setSheet(null)}
              />
            </SettingsSection>
          ) : null}
          <SettingsSection name="settings:autopilot:advanced">
            <FoldRow
              title="Supervisor and sweep"
              value={supervisorValue}
              open={open === 'supervisor'}
              onPress={() => toggle('supervisor')}
            />
            {open === 'supervisor' ? (
              <>
                {view.supervisorLabels !== undefined ? (
                  <AutopilotSupervisorRows
                    machine={machine}
                    labels={view.supervisorLabels}
                    limit={logLimit}
                    onView={onView}
                    onError={onError}
                  />
                ) : (
                  <PickerRow
                    label="Supervisor model"
                    options={SUPERVISOR_CHOICES}
                    value={config.supervisor === 'custom' ? null : config.supervisor}
                    onChange={(value) => set({ supervisor: value })}
                  />
                )}
                <Caption>The supervisor wakes only for judgment calls, on whichever of your accounts has room.</Caption>
                {/* Only a computer that sends checkupMinutes has the check-up. */}
                {config.checkupMinutes !== undefined ? (
                  <>
                    <PickerRow
                      label="Supervisor check-up"
                      options={CHECKUP_CHOICES.map((choice) => ({ value: choice.minutes, label: choice.label }))}
                      value={config.checkupMinutes}
                      onChange={(minutes) => set({ checkupMinutes: minutes })}
                    />
                    <Caption>
                      Ghostex looks for sessions that seem stuck in ways its rules don't settle, and wakes the
                      supervisor only when it finds one.
                    </Caption>
                  </>
                ) : null}
                <StepperRow
                  label={`Look at every session every ${minutes} min`}
                  value={`${minutes}`}
                  canDecrease={minutes > 1}
                  canIncrease={minutes < 10}
                  onStep={(delta) => set({ sweepSeconds: (minutes + delta) * 60 })}
                />
              </>
            ) : null}
          </SettingsSection>
        </>
      ) : null}
      {/* Open supervisor: only once the computer reports a supervisor session; before that the desktop says
          "Not started yet", and the phone shows nothing. */}
      {config.enabled && supervisorSession !== null ? (
        <SettingsSection name="settings:autopilot:supervisor">
          <LinkRow
            title="Open supervisor"
            description="Its chat, also under the Autopilot tile next to your Spaces."
            onPress={() => openDeepLink(sessionDeepLink({ machineId: machine.id, sessionId: supervisorSession }))}
          />
        </SettingsSection>
      ) : null}
      <SectionHeader title="Activity" />
      {config.enabled ? (
        <Caption>
          Stuck sessions: it carries on, interrupts a hung command, reloads, switches account and restarts an ended
          terminal. Always.
        </Caption>
      ) : null}
      {config.enabled || view.log.length > 0 ? <Summary view={view} /> : null}
      <Log view={view} onMore={onMore} logLimit={logLimit} open={open === 'log'} onToggle={() => toggle('log')} />
    </>
  );
}

function Summary({ view }: { view: View_ }) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const tiles: [number, string][] = [
    [view.summary.actions, 'Actions'],
    [view.summary.keptMoving, 'Kept moving'],
    [view.summary.parkedCount, 'Left for you'],
    [view.summary.failed, 'Failed'],
  ];
  return (
    <SettingsSection name="settings:autopilot:summary">
      <View style={[styles.row, { flexDirection: 'row', justifyContent: 'space-between' }]}>
        {tiles.map(([value, label]) => (
          <View key={label} style={{ alignItems: 'center', flex: 1 }}>
            <Text style={[styles.linkTitle, { fontSize: 20 }]}>{value}</Text>
            <Text style={[styles.linkDescription, { color: appearance.muted }]}>{label}</Text>
          </View>
        ))}
      </View>
    </SettingsSection>
  );
}

function Log({
  view,
  onMore,
  logLimit,
  open,
  onToggle,
}: {
  view: View_;
  onMore: () => void;
  logLimit: number;
  open: boolean;
  onToggle: () => void;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  return (
    <SettingsSection name="settings:autopilot:log">
      <FoldRow title="Log" value="Kept 30 days" open={open} onPress={onToggle} />
      {open && view.log.length === 0 ? (
        <Caption>Nothing yet. Each time Autopilot acts on a session, or leaves one for you, it shows here.</Caption>
      ) : null}
      {(open ? view.log : []).map((entry, index) => (
        <View key={`${entry.at}-${index}`} style={styles.row}>
          <View style={styles.linkText}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: entry.outcome === 'done' ? '#22c55e' : '#f59e0b',
                }}
              />
              <Text style={styles.linkTitle}>{entry.title.length > 0 ? <Masked text={entry.title} /> : 'A session'}</Text>
            </View>
            {/* What Autopilot saw and did quotes the chats: masked like chat text in Broadcast mode. */}
            <Text style={[styles.linkDescription, { color: appearance.muted }]}>
              <Masked text={entry.saw} chat />
            </Text>
            <Text style={styles.linkDescription}>
              <Masked text={entry.did} chat />
            </Text>
            <Text style={[styles.linkDescription, { color: appearance.muted }]}>
              <Masked text={entry.project} /> · {when(entry.at)}
            </Text>
          </View>
        </View>
      ))}
      {open && view.log.length >= logLimit ? <LinkRow title="Show more" onPress={onMore} /> : null}
    </SettingsSection>
  );
}
