/**
 * The notification switches in `settings.v1` (`notifications`): one master switch plus
 * Sound, Silent or Off choices for each kind (Approvals, Questions, Waiting, Finished, Errors,
 * Workers) and the Questions sub-switch (`workerQuestions`). All stay off until the one-time ask is
 * answered (`askedAt`). The legacy `finished`, `waiting` and `error` booleans stay in step with
 * `choices` for older computers and callers. Kept free of React Native so the rules are testable
 * under `bun test`.
 */

import { NotificationChoicesCopy } from '../copy';

/** How a kind of notice reaches the phone: with the notification sound, shown without a sound, or not at all. */
export type AlertChoice = 'sound' | 'silent' | 'off';

/**
 * The kinds the person chooses for, in urgency order: an approval or permission; a question; a
 * plain wait; a session they talk to finished its turn; a session stopped on an error (or is stuck
 * or blocked); a coordinator's worker's own news (reports to its coordinator first).
 */
export type AlertKindKey = 'approvals' | 'questions' | 'waiting' | 'finished' | 'errors' | 'threadReports';

export type AlertChoices = Record<AlertKindKey, AlertChoice>;

export const ALERT_KIND_KEYS: readonly AlertKindKey[] = [
  'approvals',
  'questions',
  'waiting',
  'finished',
  'errors',
  'threadReports',
];

/*
CDXC:Notifications 2026-11-27 DECISION: User: "fam we're showing so many notifications on iphone. hope we can reduce
this by default and only play sound when something finishes or when something needs the user instead as the user
configures it in settings (should have nice settings for this)". Each kind has Sound, Silent or Off, and what needs
the person is three kinds with a choice each: an approval, a question (with an Include worker questions sub-switch,
Off by default) and a plain wait. By default the phone hears, with sound, what needs the person, the turns they wait
for and errors, and nothing of a thread's turns under a coordinator. A setting stored with the one Needs you choice
copies it to all three; a setting stored before the choices keeps an Off switch Off and takes the defaults otherwise.
The finished, waiting and error switches stay, kept in step with the choices (not Off is on; waiting is on while any
of the three is not Off), for the code and the computers that read them. This replaces the 2026-11-11 entry, where
one Needs you choice covered approvals, questions and waits.
*/
export const DEFAULT_ALERT_CHOICES: AlertChoices = {
  approvals: 'sound',
  questions: 'sound',
  waiting: 'sound',
  finished: 'sound',
  errors: 'sound',
  threadReports: 'off',
};

export type NotificationSettings = {
  /** The master switch. */
  enabled: boolean;
  /** Kept in step with `choices.finished` (on unless Off). */
  finished: boolean;
  /** Kept in step with `choices.approvals`, `choices.questions` and `choices.waiting` (on if any is not Off). */
  waiting: boolean;
  /** Kept in step with `choices.errors`. */
  error: boolean;
  /** Sound, Silent or Off for each kind. */
  choices: AlertChoices;
  /** Also notify when a coordinator's worker asks a question, following `choices.questions` while Workers is Off. */
  workerQuestions: boolean;
  /** When the first-launch ask was answered (ISO time); absent until then. */
  askedAt?: string;
  /**
   * When the app's own "Get a ping when an agent needs you" question, shown once the first computer is paired,
   * was answered (ISO time), either way; absent until then (`askAfterPairing.ts`).
   */
  pairingAskAt?: string;
  /**
   * Android: when the question about agent alerts was answered (ISO time), either way (`askAfterPairing.ts`); absent
   * until then, also for a person who answered `pairingAskAt` before Android had alerts.
   */
  androidAlertsAskAt?: string;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: false,
  finished: false,
  waiting: false,
  error: false,
  choices: { ...DEFAULT_ALERT_CHOICES },
  workerQuestions: false,
};

function isAlertChoice(value: unknown): value is AlertChoice {
  return value === 'sound' || value === 'silent' || value === 'off';
}

/** The more alerting of two choices (`sound` > `silent` > `off`). */
export function moreAlerting(a: AlertChoice, b: AlertChoice): AlertChoice {
  if (a === 'sound' || b === 'sound') return 'sound';
  if (a === 'silent' || b === 'silent') return 'silent';
  return 'off';
}

/** Bundled `needsYou` fallback (`sound` > `silent` > `off`) for computers that predate separate kinds. */
export function legacyNeedsYouChoice(choices: Pick<AlertChoices, 'approvals' | 'questions' | 'waiting'>): AlertChoice {
  return moreAlerting(moreAlerting(choices.approvals, choices.questions), choices.waiting);
}

/** Whether Approvals, Questions and Waiting do not all share the same choice. */
function splitNeedsYouChoicesDiffer(choices: Pick<AlertChoices, 'approvals' | 'questions' | 'waiting'>): boolean {
  return choices.approvals !== choices.questions || choices.questions !== choices.waiting;
}

function choiceLabel(choice: AlertChoice): string {
  if (choice === 'sound') return NotificationChoicesCopy.choiceSound;
  if (choice === 'silent') return NotificationChoicesCopy.choiceSilent;
  return NotificationChoicesCopy.choiceOff;
}

/**
 * The Settings notice for the computers that push Approvals, Questions and Waiting by one bundled choice: its title
 * and text, naming those of `computers` (the shown ones, in their order) that `bundling` lists and that take this
 * phone's pushes (`pushComputers`; null while unknown, then each counts), and the choice they apply to all three now.
 * Null while the master switch is off, while the three agree (the bundled choice then is each of them), or when no
 * such computer is left.
 */
export function olderComputerNotice(
  settings: Pick<NotificationSettings, 'enabled' | 'choices'>,
  computers: readonly { id: string; label: string }[],
  bundling: readonly string[],
  pushComputers: readonly string[] | null,
): { title: string; detail: string } | null {
  if (!settings.enabled || !splitNeedsYouChoicesDiffer(settings.choices)) return null;
  const names = computers
    .filter(
      (computer) => bundling.includes(computer.id) && (pushComputers === null || pushComputers.includes(computer.id)),
    )
    .map((computer) => computer.label);
  if (names.length === 0) return null;
  return {
    title: NotificationChoicesCopy.olderComputerTitle(names),
    detail: NotificationChoicesCopy.olderComputerDetail(names, choiceLabel(legacyNeedsYouChoice(settings.choices))),
  };
}

/** Whether at least one notification kind is configured with Sound (used by Send a test notification). */
export function hasAnySoundChoice(choices: AlertChoices): boolean {
  return ALERT_KIND_KEYS.some((key) => choices[key] === 'sound');
}

/*
CDXC:Notifications 2026-12-06 DECISION: User picked, for Send a test notification when only Finished or Errors is
Sound: the sound of the kind that is set to Sound, not always the Agent needs you sound. So it plays the Agent needs
you sound when Approvals, Questions or Waiting is Sound, else the Agent finished sound when Finished, Errors or
Workers is Sound (the sound those kinds play), else none.
*/
export function testNotificationSound(choices: AlertChoices): 'needsYou' | 'finished' | null {
  if (legacyNeedsYouChoice(choices) === 'sound') return 'needsYou';
  if (choices.finished === 'sound' || choices.errors === 'sound' || choices.threadReports === 'sound') {
    return 'finished';
  }
  return null;
}

/** `settings` with `choices`, the finished, waiting and error switches following them. */
export function withAlertChoices(settings: NotificationSettings, choices: AlertChoices): NotificationSettings {
  return {
    ...settings,
    choices,
    finished: choices.finished !== 'off',
    waiting: choices.approvals !== 'off' || choices.questions !== 'off' || choices.waiting !== 'off',
    error: choices.errors !== 'off',
  };
}

/** The choice for a notice of `kind`, respecting `workerQuestions` for a coordinator's worker's question. */
export function alertChoiceFor(
  kind: 'finished' | 'approval' | 'question' | 'waiting' | 'failed' | 'threadReport',
  settings: NotificationSettings,
  options?: { worker?: boolean },
): AlertChoice {
  if (options?.worker === true) {
    if (kind === 'question' && settings.workerQuestions) {
      return moreAlerting(settings.choices.questions, settings.choices.threadReports);
    }
    return settings.choices.threadReports;
  }
  switch (kind) {
    case 'approval':
      return settings.choices.approvals;
    case 'question':
      return settings.choices.questions;
    case 'waiting':
      return settings.choices.waiting;
    case 'finished':
      return settings.choices.finished;
    case 'failed':
      return settings.choices.errors;
    case 'threadReport':
      return settings.choices.threadReports;
  }
}

/**
 * `settings` as saved in `settings.v1`: the choices also hold the one Needs you choice (`needsYou`, the most alerting
 * of Approvals, Questions and Waiting) that older apps read.
 *
 * CDXC:Notifications 2026-12-08 WHY: a phone that goes back to an older app reads `choices.needsYou` and, without it,
 * takes Sound whenever the waiting switch is on, so a Silent choice would start playing sounds.
 */
export function notificationSettingsForStorage(
  settings: NotificationSettings,
): NotificationSettings & { choices: AlertChoices & { needsYou: AlertChoice } } {
  return { ...settings, choices: { ...settings.choices, needsYou: legacyNeedsYouChoice(settings.choices) } };
}

/**
 * A stored value as the app may use it. Anything malformed falls back to "not asked, all off"; a switch
 * stored on without `askedAt` is off, because nothing may notify before the ask.
 */
export function sanitizeNotificationSettings(value: unknown): NotificationSettings {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_NOTIFICATION_SETTINGS };
  // The cast holds: `value` is a non-null object; each field taken from it is checked (`askedAt`, `=== true`).
  const record = value as Record<string, unknown>;
  const askedAt =
    typeof record.askedAt === 'string' && !Number.isNaN(Date.parse(record.askedAt)) ? record.askedAt : undefined;
  const asked: Pick<NotificationSettings, 'pairingAskAt' | 'androidAlertsAskAt'> = {};
  for (const key of ['pairingAskAt', 'androidAlertsAskAt'] as const) {
    const at = record[key];
    if (typeof at === 'string' && !Number.isNaN(Date.parse(at))) asked[key] = at;
  }
  if (askedAt === undefined) return { ...DEFAULT_NOTIFICATION_SETTINGS, ...asked };
  const bool = (key: 'enabled' | 'finished' | 'waiting' | 'error'): boolean => record[key] === true;
  const stored =
    typeof record.choices === 'object' && record.choices !== null ? (record.choices as Record<string, unknown>) : null;
  // Earlier bundled `needsYou` copies to all three split kinds; pre-choices switches map Off -> off, On -> sound.
  const legacyNeedsYou: AlertChoice = isAlertChoice(stored?.needsYou)
    ? stored.needsYou
    : bool('waiting')
      ? DEFAULT_ALERT_CHOICES.waiting
      : 'off';
  const before: AlertChoices = {
    approvals: legacyNeedsYou,
    questions: legacyNeedsYou,
    waiting: legacyNeedsYou,
    finished: bool('finished') ? DEFAULT_ALERT_CHOICES.finished : 'off',
    errors: bool('error') ? DEFAULT_ALERT_CHOICES.errors : 'off',
    threadReports: DEFAULT_ALERT_CHOICES.threadReports,
  };
  let choices = Object.fromEntries(
    ALERT_KIND_KEYS.map((key) => {
      const storedChoice = stored?.[key];
      return [key, isAlertChoice(storedChoice) ? storedChoice : before[key]];
    }),
  ) as AlertChoices;
  // A stored Needs you that no longer matches the three it was saved from was changed by an older app (after the
  // phone went back a version): it wins, as it did there.
  if (isAlertChoice(stored?.needsYou) && stored.needsYou !== legacyNeedsYouChoice(choices)) {
    choices = { ...choices, approvals: stored.needsYou, questions: stored.needsYou, waiting: stored.needsYou };
  }
  const workerQuestions = record.workerQuestions === true;
  return withAlertChoices(
    { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: bool('enabled'), workerQuestions, askedAt, ...asked },
    choices,
  );
}
