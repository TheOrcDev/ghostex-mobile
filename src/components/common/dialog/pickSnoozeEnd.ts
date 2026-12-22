/**
 * Custom… in a Snooze menu: the app's date and time sheet (`DateTimeWheelSheet`), over whatever is open, so Cancel
 * leaves the menu it was opened from where it was. It opens on an hour from now and refuses the past.
 * SEE-ALSO: apps/desktop/src/app/window/snooze_picker.rs (the desktop's picker), src/contract/unified/snooze.ts.
 */

import { CUSTOM_MAX_MS, withCustomEnd } from '../../../contract/unified/snooze';
import { showDateTimePicker } from './alert';

const HOUR_MS = 60 * 60 * 1000;

export function pickSnoozeEnd(onPick: (untilMs: number) => void): void {
  const now = Date.now();
  showDateTimePicker({
    title: 'Snooze until',
    confirm: 'Snooze',
    returns: true,
    value: new Date(now + HOUR_MS),
    min: new Date(now),
    max: new Date(now + CUSTOM_MAX_MS),
    // The sheet can sit open past the time it shows: then it opens again instead of snoozing into the past.
    onSet: (picked) => (picked.getTime() > Date.now() ? onPick(picked.getTime()) : pickSnoozeEnd(onPick)),
  });
}

/** Runs one of the core's snooze rows (`{label, command}`, or Custom… with `custom`) through `run`. */
export function runSnoozeChoice<T extends object>(choice: { [key: string]: unknown }, run: (command: T) => void): void {
  const command = choice.command;
  if (typeof command !== 'object' || command === null) return;
  if (choice.custom === true) pickSnoozeEnd((untilMs) => run(withCustomEnd(command as T, untilMs)));
  else run(command as T);
}
