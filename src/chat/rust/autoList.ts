/**
 * Auto List: the return key on a list item in the chat box starts the next item. A line-for-line copy of the chat
 * core's rule (`packages/gx-chat-core/src/composer/auto_list.rs`, where the CDXC:SessionChat 2026-12-09 DECISION is);
 * change both together. Offsets here are string indices (UTF-16), the core's are bytes.
 *
 * CDXC:SessionChat 2026-12-09 WHY:
 * The return key's line break reaches the field's own change event, and the field must get the next item's marker in
 * the same render; the phone reaches the core only through its hidden page, a moment later.
 */

/** What return does instead of a plain line break: `text` replaces `[start, end)` and the caret goes to `caret`. */
export type ListEdit = { start: number; end: number; text: string; caret: number };

/** A list item's marker at the start of a line: its length (indent, marker, spaces) and the next item's marker. */
function listMarker(line: string): [number, string] | null {
  const match = /^([ \t]*)(?:([-*•])|(\d{1,9})([.)]))( +)/.exec(line);
  if (match === null) return null;
  const [whole, indent = '', bullet, digits, delimiter, spaces = ''] = match;
  const symbol = bullet ?? `${Number(digits) + 1}${delimiter ?? ''}`;
  return [whole.length, `${indent}${symbol}${spaces}`];
}

/** What return does at `caret` of `text` while Auto List is on, or null for a plain new line. */
export function autoListNewline(text: string, caret: number): ListEdit | null {
  if (caret > text.length) return null;
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const nextBreak = text.indexOf('\n', caret);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const line = text.slice(lineStart, lineEnd);
  const marker = listMarker(line);
  if (marker === null) return null;
  const [markerLength, next] = marker;
  if (caret < lineStart + markerLength) return null;
  // An empty item ends the list: its marker goes, and the line stays as a plain empty line.
  if (line.slice(markerLength).trim() === '') return { start: lineStart, end: lineEnd, text: '', caret: lineStart };
  const inserted = `\n${next}`;
  // Words after the caret move to the new item; the spaces before them would double its marker's.
  const rest = text.slice(caret, lineEnd);
  const spaces = rest.length - rest.replace(/^ +/, '').length;
  return { start: caret, end: caret + spaces, text: inserted, caret: caret + inserted.length };
}
