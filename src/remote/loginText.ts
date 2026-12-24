/**
 * Reading a command's answer when the computer prints text of its own at every login (a welcome line, a window title,
 * a prompt theme), which comes on the same stdout, before the answer.
 *
 * CDXC:RemoteMachines 2026-12-24 WHY:
 * That text may end without a line break, so an answer is not always at the start of a line. A PowerShell profile that
 * only set the window title made the phone fail to recognise the computer, and an upload to one it already knew kept
 * the title as part of the file's path: the send failed, and the clean-up removed another path, so the empty file the
 * path script had made stayed (issue #1694, measured on Windows with PowerShell 5.1 and 7). Every script whose answer
 * is plain text prints a marker right before it, and the phone reads from the marker, wherever in the line it stands.
 */

/** What follows the last `marker` in `stdout`, up to the end of its line, or null when it is not there. */
export function afterMarker(stdout: string, marker: string): string | null {
  const at = stdout.lastIndexOf(marker);
  if (at < 0) return null;
  return stdout.slice(at + marker.length).split(/\r?\n/u, 1)[0] ?? '';
}

/** Printed right before a path a script made on the computer. */
export const REMOTE_PATH_MARKER = '__GHOSTEX_PATH__';

/** How many `{` of one line are tried as the start of its JSON answer: login text rarely holds even one. */
const MAX_JSON_STARTS = 8;

/** The last line of `stdout` that ends in a whole JSON object, whatever login text stands before it on that line. */
export function lastJsonObjectLine(stdout: string): Record<string, unknown> | null {
  for (const raw of stdout.split(/\r?\n/u).reverse()) {
    const line = raw.trim();
    if (!line.endsWith('}')) continue;
    let start = line.indexOf('{');
    for (let tries = 0; start >= 0 && tries < MAX_JSON_STARTS; tries += 1) {
      try {
        const parsed: unknown = JSON.parse(line.slice(start));
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Login text before the answer, or not the answer's line.
      }
      start = line.indexOf('{', start + 1);
    }
  }
  return null;
}
