/**
 * Snooze's choices on the phone, the same everywhere it offers them: 1 hour, 1 day, Indefinite, a line and Custom…
 * (the phone's copy of packages/gx-protocol/src/snooze.rs, where the user's decision lives). The Inbox's choices come
 * from the core with their commands; the session menus and a form's or page's ⋯ build theirs from this list.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The end a snooze with no end is stored with, 1 January 2200 (gx-protocol `INDEFINITE_MS`): computers and phones
 * from before Indefinite know only an end, so it is a real date to them. It is never shown or waited for.
 */
export const INDEFINITE_MS = 7_258_118_400_000;

export const isIndefinite = (untilMs: number): boolean => untilMs >= INDEFINITE_MS;

/** How long to snooze: whole hours, no end, or `null` for Custom…, which asks for the end first. */
export type SnoozeLength = { hours: number } | 'indefinite' | null;

export const CUSTOM_SNOOZE_LABEL = 'Custom…';

/** In the order the menus offer them; a line goes before Custom…. */
export const SNOOZE_CHOICES: ReadonlyArray<{ length: Exclude<SnoozeLength, null>; label: string }> = [
  { length: { hours: 1 }, label: '1 hour' },
  { length: { hours: 24 }, label: '1 day' },
  { length: 'indefinite', label: 'Indefinite' },
];

/** When something snoozed now for `length` comes back. */
export function snoozeEnd(length: Exclude<SnoozeLength, null>, nowMs: number): number {
  return length === 'indefinite' ? INDEFINITE_MS : nowMs + length.hours * HOUR_MS;
}

/** A core command that snoozes, for `length` (gx-protocol `SnoozeFor::from_params` reads these fields). */
export function withSnoozeLength<T extends object>(command: T, length: Exclude<SnoozeLength, null>): T {
  return length === 'indefinite' ? { ...command, snoozeIndefinite: true } : { ...command, hours: length.hours };
}

/**
 * A Custom… row's command with the picked end in it; a command that wraps the snooze it runs (`command: {…}`, as
 * Catch up's does) gets it in the wrapped one (gx-protocol `with_custom_end`).
 */
export function withCustomEnd<T extends object>(command: T, untilMs: number): T {
  const wrapped = (command as { command?: unknown }).command;
  if (typeof wrapped === 'object' && wrapped !== null) return { ...command, command: withCustomEnd(wrapped, untilMs) };
  return { ...command, snoozeUntil: untilMs };
}

/** The furthest Custom… goes on the phone, about half a year: its day wheel lists every day up to there. */
export const CUSTOM_MAX_MS = 180 * DAY_MS;
