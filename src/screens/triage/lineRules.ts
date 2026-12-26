/**
 * What the Inbox line above the Sessions screen's bottom bar (`InboxLine.tsx`) counts, and whether a swipe hid it. Free
 * of React Native, so it loads in a plain `bun test`.
 */

import type { InboxEntry } from '../../inbox/list';

/** How much of each kind the main Catch up goes through: `blocked` is what an agent has stopped for. */
export type LineCounts = { blocked: number; pings: number; review: number; suggestions: number };

export function lineCounts(entries: readonly InboxEntry[]): LineCounts {
  const counts = { blocked: 0, pings: 0, review: 0, suggestions: 0 };
  for (const { item } of entries) {
    if (item.kind === 'suggestion') counts.suggestions += 1;
    else if (item.review !== null) counts.review += 1;
    else if (item.urgent) counts.blocked += 1;
    else counts.pings += 1;
  }
  return counts;
}

/** What waited as the line was swiped down, each with a print of what it asked. */
export type HiddenLine = Readonly<Record<string, string>>;

/** The line stays away until something else waits, or one of these asks something else. */
export const isHidden = (hidden: HiddenLine, waits: HiddenLine): boolean =>
  Object.entries(waits).every(([key, asks]) => hidden[key] === asks);
