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

/**
 * The answer a script printed after `marker`: the first text between a `marker` and the end of its line that looks
 * like one (`answer`), or null. The shape decides, not the marker's place alone: login text can repeat the command
 * itself (a window title, `env`), so a marker may come before the answer's, and an answer can hold the marker too (a
 * picked file's name ends its path), where a later one would cut the path down to a name in the home folder.
 */
export function afterMarker(stdout: string, marker: string, answer: RegExp): string | null {
  for (let at = stdout.indexOf(marker); at >= 0; at = stdout.indexOf(marker, at + marker.length)) {
    const text = (stdout.slice(at + marker.length).split(/\r?\n/u, 1)[0] ?? '').trim();
    if (answer.test(text)) return text;
  }
  return null;
}

/** Printed right before a path a script made on the computer. */
export const REMOTE_PATH_MARKER = '__GHOSTEX_PATH__';

/** The full path of a file on the computer: `/home/…`, `C:\\…` or `C:/…`. */
export const FULL_PATH = /^(?:\/|[a-z]:[\\/]|\\\\)./iu;

/** A JSON object on one line. */
export const JSON_ANSWER = /^\{.*\}$/u;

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
