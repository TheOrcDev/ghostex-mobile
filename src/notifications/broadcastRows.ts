/**
 * Masks the names a Live Activity row or a widget agent carries (the session's name it may lead with, and its
 * project) while Broadcast mode is on.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: the Live Activity and the widgets show on the lock screen and the Home Screen,
 * where no screen mask reaches, and they carried raw session titles and project names (phone review 3). They are
 * masked with Rust's detector before they leave the app. When the mask does not answer in time the caller writes
 * `genericRowNames`: rows named only "Agent" with no project, never the raw names. The agent's own name is not used
 * there either, since a custom launcher may be named like `alice@example.com` (Astra re-review). Computer names stay
 * (OrcDev).
 * SEE-ALSO: src/notifications/liveActivity.ts, src/notifications/widgetWriter.ts.
 */

import { maskScreenTextsAsync } from '../broadcast/wasmMask';

/** How long a row update waits for the mask before it goes out without the names. */
const ROW_MASK_TIMEOUT_MS = 1_500;

/** `rows` with their names masked, or null when they could not be masked in time. */
export async function maskRowNames<T extends { agentName: string; project: string }>(
  rows: readonly T[],
): Promise<T[] | null> {
  if (rows.length === 0) return [];
  const masked = await maskScreenTextsAsync(
    rows.flatMap((row) => [row.agentName, row.project]),
    { timeoutMs: ROW_MASK_TIMEOUT_MS, always: true },
  );
  if (masked === null) return null;
  return rows.map((row, index) => ({
    ...row,
    agentName: masked[index * 2] ?? '',
    project: masked[index * 2 + 1] ?? '',
  }));
}
