/**
 * Cuts text that needs more lines than it has at the end of a word: the platforms' own "…" lands in the middle of one.
 * Free of React Native, so it loads in a plain `bun test`.
 */

/** One line as laid out without a limit (`onTextLayout`). */
export type LaidOutLine = { readonly text: string; readonly width: number };

/**
 * The text of the first `most` lines ending in "…", or `null` when all of it fits, or when the last line is one long word
 * (an address) that has no earlier end to cut at. `room` is the lines' width and `ellipsis` that of "…".
 */
export function cutAtWord(lines: readonly LaidOutLine[], most: number, room: number, ellipsis: number): string | null {
  const last = lines[most - 1];
  if (lines.length <= most || last === undefined) return null;
  const before = lines.slice(0, most - 1).map((line) => line.text);
  let kept = last.text.trimEnd();
  // The width a letter takes on this line, for what is left once a word is gone.
  const letter = last.width / Math.max(1, kept.length);
  while (kept.length > 0 && kept.length * letter + ellipsis > room) {
    const end = kept.lastIndexOf(' ');
    if (end <= 0) return null;
    kept = kept.slice(0, end).trimEnd();
  }
  kept = kept.replace(/[\s.,;:·–-]+$/u, '');
  return kept.length === 0 ? null : `${before.join('')}${kept}…`;
}
