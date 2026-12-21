/**
 * How this phone writes dates and times, for the chat's timestamps (GitHub #1417).
 *
 * The Rust chat core reads no locale, so the host passes the device's date order and 24-hour
 * clock in each turn's context (`ClockFormat` in packages/gx-chat-core/src/state/context.rs). It
 * is read from the phone's own rendering of 22 November 2000, 13:00, so it follows the device
 * region. A core built before this field ignores it, and this phone code sending nothing to an
 * older core keeps the old look.
 */

export type ChatCoreClockFormat = {
  hour24: boolean;
  dateOrder: 'dayMonth' | 'monthDay' | 'yearMonthDay';
  dateSeparator: string;
};

let cached: { readAt: number; format: ChatCoreClockFormat | undefined } | null = null;

/** The device's format, read at most once a minute; undefined when the device renders nothing usable. */
export function deviceClockFormat(nowMs: number): ChatCoreClockFormat | undefined {
  if (cached && nowMs - cached.readAt < 60_000) return cached.format;
  cached = { readAt: nowMs, format: readClockFormat() };
  return cached.format;
}

function readClockFormat(): ChatCoreClockFormat | undefined {
  try {
    const sample = new Date(2000, 10, 22, 13, 0, 0);
    const date = sample.toLocaleDateString(undefined, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const time = sample.toLocaleTimeString();
    const year = date.indexOf('2000');
    const month = date.indexOf('11');
    const day = date.indexOf('22');
    if (month < 0 || day < 0) return undefined;
    const dateOrder = year >= 0 && year < month && year < day ? 'yearMonthDay' : month < day ? 'monthDay' : 'dayMonth';
    const separator = /[/.-]/.exec(date.replace('2000', ''))?.[0] ?? '/';
    return { hour24: time.includes('13'), dateOrder, dateSeparator: separator };
  } catch {
    return undefined;
  }
}
