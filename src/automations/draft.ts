/**
 * The create and edit form's draft of an automation, and the definition it saves. The choices and defaults are the
 * desktop's (apps/desktop/src/app/native_automate/drafts.rs). What the phone's form has no field for (an event
 * trigger, a custom cron expression, a chat to run in, a worktree's setup command, model and effort) is kept as it
 * was, because gxserver replaces the whole definition: a model left out would be cleared.
 */

import { randomUuid } from '../chat/rust/host-records';
import {
  automationProjectId,
  isWeekdays,
  type AutomationDefinition,
  type AutomationExecutionMode,
  type AutomationSchedule,
} from './model';

const MINUTE_MS = 60_000;

export type RepeatPreset =
  | 'every5m'
  | 'every15m'
  | 'every30m'
  | 'hourly'
  | 'every6h'
  | 'every12h'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  /** The saved schedule, for one the presets can't say (a cron expression, several weekdays, every 45 minutes). */
  | 'saved';

const PRESET_INTERVAL_MS: Partial<Record<RepeatPreset, number>> = {
  every5m: 5 * MINUTE_MS,
  every15m: 15 * MINUTE_MS,
  every30m: 30 * MINUTE_MS,
  hourly: 60 * MINUTE_MS,
  every6h: 6 * 60 * MINUTE_MS,
  every12h: 12 * 60 * MINUTE_MS,
};

export type AutomationDraft = {
  readonly name: string;
  readonly prompt: string;
  readonly agentId: string;
  readonly projectId: string;
  readonly enabled: boolean;
  /** `event` only for an automation that already waits for one: the phone shows it and keeps it. */
  readonly timing: 'repeat' | 'once' | 'event';
  readonly repeat: RepeatPreset;
  /** "09:00", for daily, weekdays and weekly. */
  readonly time: string;
  readonly weekday: number;
  /** When a one-time automation runs, as an ISO time; null until it is picked. */
  readonly runAt: string | null;
  readonly mode: AutomationExecutionMode['kind'];
};

export function newAutomationDraft(agentId: string, projectId: string, canUseWorktrees: boolean): AutomationDraft {
  return {
    name: '',
    prompt: '',
    agentId,
    projectId,
    enabled: true,
    timing: 'repeat',
    repeat: 'every15m',
    time: '09:00',
    weekday: 1,
    runAt: null,
    mode: canUseWorktrees ? 'worktree' : 'local',
  };
}

function presetFor(schedule: AutomationSchedule): RepeatPreset {
  switch (schedule.kind) {
    case 'interval': {
      const found = Object.entries(PRESET_INTERVAL_MS).find(([, ms]) => ms === schedule.everyMs);
      return (found?.[0] as RepeatPreset | undefined) ?? 'saved';
    }
    case 'daily':
      return 'daily';
    case 'weekly':
      return isWeekdays(schedule.days) ? 'weekdays' : schedule.days.length === 1 ? 'weekly' : 'saved';
    case 'cron':
      return 'saved';
    case 'once':
    case 'event':
      return 'every15m';
  }
}

export function draftFromAutomation(automation: AutomationDefinition): AutomationDraft {
  const { schedule } = automation;
  return {
    ...newAutomationDraft(automation.agentId, automationProjectId(automation), false),
    name: automation.name,
    prompt: automation.prompt,
    enabled: automation.enabled,
    timing: schedule.kind === 'once' ? 'once' : schedule.kind === 'event' ? 'event' : 'repeat',
    repeat: presetFor(schedule),
    ...(schedule.kind === 'daily' || schedule.kind === 'weekly' ? { time: schedule.time } : {}),
    ...(schedule.kind === 'weekly' && schedule.days.length === 1 ? { weekday: schedule.days[0] } : {}),
    runAt: schedule.kind === 'once' ? schedule.runAt : null,
    mode: automation.executionMode.kind,
  };
}

export function repeatUsesTime(repeat: RepeatPreset): boolean {
  return repeat === 'daily' || repeat === 'weekdays' || repeat === 'weekly';
}

/** The zone of a saved daily or weekly time, else this phone's: "09:00" is the time the person reads here. */
export function draftTimezone(automation: AutomationDefinition | null): string {
  const saved = automation?.schedule;
  if (saved !== undefined && (saved.kind === 'daily' || saved.kind === 'weekly') && saved.timezone.length > 0) {
    return saved.timezone;
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
}

function scheduleFromDraft(draft: AutomationDraft, automation: AutomationDefinition | null): AutomationSchedule | null {
  if (draft.timing === 'event') return automation?.schedule ?? null;
  if (draft.timing === 'once') return draft.runAt === null ? null : { kind: 'once', runAt: draft.runAt };
  if (draft.repeat === 'saved') return automation?.schedule ?? null;
  const everyMs = PRESET_INTERVAL_MS[draft.repeat];
  if (everyMs !== undefined) return { kind: 'interval', everyMs };
  const timezone = draftTimezone(automation);
  if (draft.repeat === 'daily') return { kind: 'daily', time: draft.time, timezone };
  return {
    kind: 'weekly',
    days: draft.repeat === 'weekdays' ? [1, 2, 3, 4, 5] : [draft.weekday],
    time: draft.time,
    timezone,
  };
}

function modeFromDraft(draft: AutomationDraft, automation: AutomationDefinition | null): AutomationExecutionMode {
  // The saved mode carries more than its kind: a worktree's setup command, the chat a thread runs in.
  if (automation !== null && automation.executionMode.kind === draft.mode) return automation.executionMode;
  return draft.mode === 'worktree' ? { kind: 'worktree' } : { kind: 'local' };
}

/** A new automation's id, made once per form so a second try after a lost answer replaces the first. */
export function newAutomationId(): string {
  return `automation-${randomUuid()}`;
}

/**
 * What `saveAutomation` takes, or null while something needed is missing. `reportTo` is left out: gxserver then keeps
 * the saved one, and gives a new automation the project's remembered choice.
 */
export function automationDefinitionFromDraft(
  draft: AutomationDraft,
  automation: AutomationDefinition | null,
  newId: string,
): Record<string, unknown> | null {
  const name = draft.name.trim();
  const prompt = draft.prompt.trim();
  const schedule = scheduleFromDraft(draft, automation);
  if (name.length === 0 || prompt.length === 0 || draft.agentId.length === 0 || schedule === null) return null;
  const sameSchedule = automation !== null && JSON.stringify(automation.schedule) === JSON.stringify(schedule);
  const executionMode = modeFromDraft(draft, automation);
  // A model belongs to its agent, and a chat that already exists keeps its own.
  const keepsModel = automation !== null && automation.agentId === draft.agentId && executionMode.kind !== 'thread';
  return {
    id: automation?.id ?? newId,
    name,
    prompt,
    agentId: draft.agentId,
    projectIds: [draft.projectId],
    enabled: draft.enabled,
    schedule,
    executionMode,
    ...(automation?.createdAt != null ? { createdAt: automation.createdAt } : {}),
    // Renaming "Every 6 hours" doesn't start its six hours again.
    ...(sameSchedule && draft.enabled && automation.nextRunAt !== null && Date.parse(automation.nextRunAt) > Date.now()
      ? { nextRunAt: automation.nextRunAt }
      : {}),
    ...(keepsModel && automation.model !== undefined ? { model: automation.model } : {}),
    ...(keepsModel && automation.effort !== undefined ? { effort: automation.effort } : {}),
  };
}
