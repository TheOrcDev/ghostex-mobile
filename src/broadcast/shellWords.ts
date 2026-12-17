/**
 * Every mask clipped to one shell word (`markup::shell_words`, maddada/Ghostex#1771), after every detector and reading has
 * run: chat Markdown on its source (src/broadcast/markup.ts), plain text (`screenSpans`: labels, previews, the chat box's
 * draft) and what the phone's own parser draws on screen (src/broadcast/drawnMask.ts, src/broadcast/reactNative.tsx).
 * Offsets are UTF-16 indexes.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a mask that ran past its value hid commands Run still executed (`sh -c "…"↵echo
 * "OK"` lost its last line, `"abc123"&&pwd`, `?code=val123;pwd`, `` `--password` `echo ok` ``) and swallowed the fields
 * after a value (`"cmd":"… abc123","API_KEY":…`); fixing each reader in turn kept opening new cases (desktop reviews). So
 * one invariant holds for every mask, whatever found it: it covers characters of a single shell word only, and every
 * quote inside it has its partner inside it; an unclosed quote, a command substitution (a backtick outside single
 * quotes, `$(`) and a code span's or block's boundary are never covered. In code (what Run, Copy and Paste act on) a word
 * ends at any unquoted whitespace, line end, `;`, `|`, `&` or line continuation, and quotes cross lines. In prose a word
 * ends at whitespace, at `;`, `|` and `&` before whitespace or doubled (`&&`, `||`), so a link's `?token=abc;d123&code=…`
 * stays one value, and quotes (also curly ones) close on their line. In runnable code (a shell, untagged or plain-text
 * fence, a code span, a run link's plain label, and every command a card draws through `commandText`: shell cards,
 * approvals, permission cards, tool rows) `;`, `&`, `|`, `<`, `>` and a line end are never covered, also inside quotes
 * and when escaped, because an inner shell (`sh -c '…'`) reads the text again, and every `'` quotes; a whole command
 * substitution (`$(…)`, a backtick pair on its line) is never covered either, since it runs (`?code=$(./deploy)`); a `#`
 * starting a word (not a redirection's file) starts a comment to its line's end, where only a quote closed on that line
 * holds a word. A mask that breaks it is clipped, never extended, until it holds. What a clip cuts off is read again on
 * its own (twice at most), so a value it held is still found (`?code=val123;API_KEY=secret456`), and a value cut at a
 * hard boundary inside its own quote or word keeps every piece masked (`'abc123↵xyz456'` → `'••••••••↵••••••••'`,
 * `abc\;xyz456` → `••••••••\;••••••••`). Exceptions: a mask over a code span's whole content with no shell operator or
 * command substitution in it (the span is the value, `` Password: `correct horse` ``), a reference's label, a private
 * key block, a saved value and a home folder (`C:\Users\Alice Smith`), which match exact text and never run on.
 *
 * CDXC:ScreenshotMode 2026-12-17 DECISION: the over-hide pass on what the phone draws respects the same rule, so it can
 * never swallow text after a value either; the plain detector gets the clip too, which covers the chat box's draft
 * without porting `draft_spans` (coordinator, 2026-12-17).
 */

import { CODE_CLOSE, CODE_OPEN } from './drawnRegistry';
import { mergeScreenSpans, type ScreenMaskSpan } from './screenSpans';

/**
 * A code span's or block's content: whether it is a code span (not a block), and whether it is text a shell may run or
 * read again (a shell, untagged or plain-text fence, every code span, a shell card's or tool's command). In order, never
 * overlapping.
 */
export type CodeRange = {
  readonly start: number;
  readonly end: number;
  readonly inline: boolean;
  readonly runnable: boolean;
};

type Range = { readonly start: number; readonly end: number };

/**
 * The detector on a fragment a clip cut off (`detect::reading_spans` with values): unmerged and unclipped, with
 * `runnable` the ranges of `text` a shell runs.
 */
export type ReRead = (text: string, runnable: readonly Range[]) => ScreenMaskSpan[];

/** `markup::Words`: the shell words of some text, as a shell reads them. */
type Words = {
  /** Each word's range, in order. */
  readonly words: Range[];
  /** Each quote: its opening character, where its inside starts and its closing character, in order. */
  readonly quotes: [number, number, number][];
  /** What a mask never covers, in order: unclosed quotes, command substitutions, operators in runnable code. */
  readonly stops: Range[];
};

const isAsciiAlnum = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9]$/.test(c);
const isAsciiWhitespace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';

/** `markup::is_operator`: a hard mask boundary in runnable code, quoted or escaped: `;`, `&`, `|`, `<`, `>`, a line end. */
const isOperator = (c: string | undefined) =>
  c === ';' || c === '&' || c === '|' || c === '<' || c === '>' || c === '\n' || c === '\r';

/**
 * `markup::apostrophe`: an apostrophe inside a word (`don't`, `Here's`, in a comment or a sentence) opens no quote: a `'`
 * between letters or digits with no other `'` after it in its word. One that another `'` closes in the same word is a
 * quote (`echo abc'def'`).
 */
export function apostrophe(text: string, at: number, from: number): boolean {
  if (!(text[at] === "'" && at > from && isAsciiAlnum(text[at - 1]) && isAsciiAlnum(text[at + 1]))) return false;
  for (let cursor = at + 1; cursor < text.length; cursor++) {
    const c = text[cursor]!;
    if (isAsciiWhitespace(c) || c === CODE_OPEN || c === CODE_CLOSE) break;
    if (c === "'") return false;
  }
  return true;
}

/**
 * `markup::substitution_end`: where a command substitution starting at `at` (`` `…` `` or `$(…)`) ends, past its closing
 * backtick (on its line) or matching `)`, before `end`; null when it never closes.
 */
function substitutionEnd(text: string, at: number, end: number): number | null {
  if (text[at] === '`') {
    let cursor = at + 1;
    while (cursor < end) {
      const c = text[cursor];
      if (c === '\\') cursor += 2;
      else if (c === '`') return cursor + 1;
      // Kept to its line: a fence line of backticks is no substitution.
      else if (c === '\n' || c === '\r') return null;
      else cursor += 1;
    }
    return null;
  }
  let depth = 0;
  let cursor = at + 1;
  while (cursor < end) {
    const c = text[cursor];
    if (c === '\\') cursor += 1;
    else if (c === '(') depth += 1;
    else if (c === ')') {
      depth -= 1;
      if (depth === 0) return cursor + 1;
    } else if (c === "'" || c === '"') {
      cursor += 1;
      while (cursor < end && text[cursor] !== c) cursor += c === '"' && text[cursor] === '\\' ? 2 : 1;
    }
    cursor += 1;
  }
  return null;
}

/** The first index in `0..length` where `before` turns false. */
function partitionPoint(length: number, before: (at: number) => boolean): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (before(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

function newWords(): Words {
  return { words: [], quotes: [], stops: [] };
}

/**
 * `Words::code`: the words of a code span's or block's content: they end at unquoted whitespace, `;`, `|`, `&`, a line
 * continuation and a backtick (a command substitution), and in `runnable` text also at `<` and `>`. `'` quotes to the
 * next `'`; `"` to the next unescaped one, across lines. In runnable text `;`, `&`, `|`, `<`, `>` and a line end inside
 * quotes are never covered either, since an inner shell (`sh -c '…'`) reads them again; there an apostrophe always
 * quotes, as in a shell, while elsewhere one inside a word (`don't`) does not. A command substitution (`$(…)`, a
 * backtick pair on its line) is never covered, whole, also inside double quotes. A `#` starting a word (not a
 * redirection's file) starts a comment to its line's end, where only a quote closed on that line holds a word.
 */
function codeWords(text: string, range: Range, runnable: boolean): Words {
  const end = range.end;
  const words = newWords();
  let word: number | null = null;
  const close = (at: number) => {
    if (word !== null) words.words.push({ start: word, end: at });
    word = null;
  };
  let at = range.start;
  let comment = false;
  while (at < end) {
    const c = text[at]!;
    if (comment) {
      // A comment runs nothing: a quote closed on its line holds one word of it (`# API_KEY="alpha beta"`).
      if ((c === '"' || c === "'") && !apostrophe(text, at, range.start)) {
        let lineEnd = at + 1;
        while (lineEnd < end && text[lineEnd] !== '\n' && text[lineEnd] !== '\r') lineEnd += 1;
        let closing = at + 1;
        while (closing < lineEnd && text[closing] !== c) closing += 1;
        if (closing < lineEnd) {
          if (runnable) {
            for (let inside = at + 1; inside < closing; inside++) {
              if (isOperator(text[inside])) words.stops.push({ start: inside, end: inside + 1 });
            }
          }
          word ??= at;
          words.quotes.push([at, at + 1, closing]);
          at = closing + 1;
          continue;
        }
      }
      if (c === '\n' || c === '\r') comment = false;
      else if (!isAsciiWhitespace(c) && !';|&'.includes(c) && !(runnable && (c === '<' || c === '>'))) {
        word ??= at;
        at += 1;
        continue;
      }
    }
    // Not right after `<` or `>`: that word names a file.
    if (c === '#' && word === null && (at === range.start || (text[at - 1] !== '<' && text[at - 1] !== '>'))) {
      comment = true;
      word = at;
      at += 1;
    } else if ((c === '<' || c === '>') && runnable) {
      close(at);
      at += 1;
    } else if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === ';' || c === '|' || c === '&') {
      close(at);
      at += 1;
    } else if (c === '`') {
      // A command substitution runs: never masked, to its closing backtick.
      close(at);
      const closing = substitutionEnd(text, at, end) ?? at + 1;
      words.stops.push({ start: at, end: closing });
      at = closing;
    } else if (c === '\\' && at + 1 < end && (text[at + 1] === '\n' || text[at + 1] === '\r')) {
      close(at);
      at += 2;
    } else if (c === '\\') {
      word ??= at;
      // Escaped, an operator is still one to a shell that reads the word again; its backslash stays drawn with it.
      if (runnable && at + 1 < end && isOperator(text[at + 1])) words.stops.push({ start: at, end: at + 2 });
      at = Math.min(at + 2, end);
    } else if (c === '$' && text[at + 1] === '(') {
      word ??= at;
      const closing = substitutionEnd(text, at, end);
      if (closing !== null) {
        words.stops.push({ start: at, end: closing });
        at = closing;
      } else {
        words.stops.push({ start: at, end: at + 2 });
        at += 1;
      }
    } else if ((c === "'" || c === '"') && (runnable || !apostrophe(text, at, range.start))) {
      word ??= at;
      let cursor = at + 1;
      let closed: number | null = null;
      while (cursor < end) {
        const inner = text[cursor]!;
        if (inner === c) {
          closed = cursor;
          break;
        }
        if (c === '"' && (inner === '`' || (inner === '$' && text[cursor + 1] === '('))) {
          // A command substitution inside double quotes runs too, whole.
          const closing = substitutionEnd(text, cursor, end);
          if (closing !== null) {
            words.stops.push({ start: cursor, end: closing });
            cursor = closing;
            continue;
          }
          words.stops.push({ start: cursor, end: cursor + 1 + (inner === '$' ? 1 : 0) });
        }
        if (runnable && isOperator(inner)) words.stops.push({ start: cursor, end: cursor + 1 });
        if (c === '"' && inner === '\\') {
          if (runnable && cursor + 1 < end && isOperator(text[cursor + 1])) {
            words.stops.push({ start: cursor, end: cursor + 2 });
          }
          cursor += 2;
        } else {
          cursor += 1;
        }
      }
      if (closed !== null) {
        words.quotes.push([at, at + 1, closed]);
        at = closed + 1;
      } else {
        words.stops.push({ start: at, end: at + 1 });
        at += 1;
      }
    } else {
      word ??= at;
      at += 1;
    }
  }
  close(end);
  words.stops.sort((a, b) => a.start - b.start);
  // A substitution holds the operators inside it: join overlapping stops, so they stay in order by both ends (`clip`
  // searches them).
  const joined: Range[] = [];
  for (const stop of words.stops) {
    const last = joined[joined.length - 1];
    if (last !== undefined && stop.start < last.end)
      joined[joined.length - 1] = { start: last.start, end: Math.max(last.end, stop.end) };
    else joined.push(stop);
  }
  return { ...words, stops: joined };
}

const CURLY: Record<string, string> = { '\u201c': '\u201d', '\u2018': '\u2019' };

/**
 * `Words::prose`: the words of the text outside code: they end at whitespace and at `;`, `|` or `&` before whitespace or
 * doubled. Quotes (`"`, `'`, curly ones) close on their line, and may hold code spans, which are read as part of a word.
 */
function proseWords(text: string, code: readonly CodeRange[]): Words {
  const words = newWords();
  let word: number | null = null;
  const close = (at: number) => {
    if (word !== null) words.words.push({ start: word, end: at });
    word = null;
  };
  let at = 0;
  const nextCode = { index: 0 };
  // Past the code range starting at `at`, if one does.
  const skipCode = (from: number, cursor: { index: number }): number | null => {
    while (cursor.index < code.length && code[cursor.index]!.end <= from && code[cursor.index]!.start < from) {
      cursor.index += 1;
    }
    const range = code[cursor.index];
    return range !== undefined && range.start === from && range.end > from ? range.end : null;
  };
  while (at < text.length) {
    const end = skipCode(at, nextCode);
    if (end !== null) {
      word ??= at;
      at = end;
      continue;
    }
    const c = text[at]!;
    const next = text[at + 1];
    const curly = CURLY[c];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      close(at);
      at += 1;
    } else if (
      (c === ';' || c === '|' || c === '&') &&
      (next === undefined || isAsciiWhitespace(next) || (next === c && c !== ';'))
    ) {
      close(at);
      at += next === c ? 2 : 1;
    } else if (c === '\\') {
      // A backslash never escapes a line end in prose.
      word ??= at;
      at = Math.min(at + (next === '\n' || next === '\r' ? 1 : 2), text.length);
    } else if (curly !== undefined || ((c === "'" || c === '"') && !apostrophe(text, at, 0))) {
      word ??= at;
      const closer = curly ?? c;
      const inside = at + 1;
      let cursor = inside;
      let closed: number | null = null;
      const codeAt = { index: nextCode.index };
      while (cursor < text.length && text[cursor] !== '\n' && text[cursor] !== '\r') {
        const skipped = skipCode(cursor, codeAt);
        if (skipped !== null) {
          cursor = skipped;
          continue;
        }
        if (text[cursor] === closer) {
          closed = cursor;
          break;
        }
        const escape =
          text[cursor] === '\\' && closer !== "'" && text[cursor + 1] !== '\n' && text[cursor + 1] !== '\r';
        cursor += escape ? 2 : 1;
      }
      if (closed !== null) {
        words.quotes.push([at, inside, closed]);
        at = closed + 1;
      } else {
        words.stops.push({ start: at, end: inside });
        at = inside;
      }
    } else {
      word ??= at;
      at += 1;
    }
  }
  close(text.length);
  return words;
}

/**
 * `Words::quoted_parts`: the other pieces of a value whose mask `piece` was clipped to `kept` at a hard boundary inside its
 * own shell word, when `piece` covers that whole value: a quote's inside (also a quote the detector read inside another,
 * `sh -c 'API_KEY="abc123;secret456" ./deploy'`) or a whole word. The value is split at every `;`, `&`, `|`, `<`, `>` and
 * line end (with the backslash escaping one) and at its own quote marks, and each piece is clipped. So `'abc123↵xyz456'`
 * draws `'••••••••↵••••••••'`, `"a;b c"` draws `"••••••••;••••••••"`, `abc\;xyz456` draws `••••••••\;••••••••` and
 * `abc123'xyz;secret456'` draws `••••••••'••••••••;••••••••'`. A value that starts partway into a word (a link's query in
 * `sh -c 'curl …?code=val123;./deploy'`) ends at the boundary.
 */
function quotedParts(words: Words, text: string, piece: Range, kept: Range): Range[] {
  const quoted =
    piece.start > 0 &&
    (text[piece.start - 1] === '"' || text[piece.start - 1] === "'") &&
    text[piece.end] === text[piece.start - 1];
  const around = partitionPoint(words.quotes.length, (at) => words.quotes[at]![0] < kept.start);
  const near = around > 0 ? words.quotes[around - 1]! : undefined;
  const quote =
    near !== undefined && near[1] <= kept.start && kept.end <= near[2] ? { start: near[1], end: near[2] } : null;
  const holding = words.words[partitionPoint(words.words.length, (at) => words.words[at]!.end <= kept.start)];
  const word = holding !== undefined && holding.start <= kept.start ? holding : null;
  let region: Range;
  if (quoted) {
    region = piece;
  } else if (quote !== null) {
    // Only a value that is the whole quote.
    if (piece.start > quote.start || piece.end < quote.end) return [];
    region = quote;
  } else if (word !== null) {
    // An unquoted value, in its word (`API_KEY=abc123'xyz;secret456'`, `abc\;xyz456`).
    region = { start: Math.max(piece.start, word.start), end: Math.min(piece.end, word.end) };
  } else {
    return [];
  }
  if (region.start > kept.start || kept.end > region.end) return [];
  const marks = new Set<number>();
  for (const [open, , closing] of words.quotes) {
    if (open >= region.start && open < region.end) marks.add(open);
    if (closing >= region.start && closing < region.end) marks.add(closing);
  }
  const boundary = (at: number) =>
    isOperator(text[at]) || (text[at] === '\\' && isOperator(text[at + 1])) || marks.has(at);
  const parts: Range[] = [];
  let start = region.start;
  for (let at = region.start; at <= region.end; at++) {
    if (at === region.end || boundary(at)) {
      if (start < at && !(start < kept.end && kept.start < at)) {
        const part = clip(words, { start, end: at });
        if (part !== null && (part.end <= kept.start || part.start >= kept.end)) parts.push(part);
      }
      start = at + 1;
    }
  }
  return parts;
}

/**
 * `Words::clip`: `piece` clipped to the invariant, or `null` when nothing of it is left. Each step only shrinks it, and a
 * cut may expose another quote, so the steps repeat until nothing changes.
 */
function clip(words: Words, piece: Range): Range | null {
  let { start, end } = piece;
  for (;;) {
    const before = [start, end];
    // The quote around the start closes before the end: the mask ends inside it.
    const around = partitionPoint(words.quotes.length, (at) => words.quotes[at]![0] < start);
    if (around > 0) {
      const closing = words.quotes[around - 1]![2];
      if (closing >= start && closing < end) end = closing;
    }
    // A quote opening inside that closes after the end: the mask ends before it, or, when it opens at the start, starts
    // inside it.
    const last = partitionPoint(words.quotes.length, (at) => words.quotes[at]![0] < end);
    if (last > 0) {
      const [open, inside, closing] = words.quotes[last - 1]!;
      if (open >= start && closing >= end) {
        if (open > start) end = open;
        else start = inside;
      }
    }
    // What a mask never covers: it starts after one at its start and ends before the next.
    let stop = partitionPoint(words.stops.length, (at) => words.stops[at]!.end <= start);
    while (stop < words.stops.length && words.stops[stop]!.start <= start) {
      start = Math.max(start, words.stops[stop]!.end);
      stop += 1;
    }
    if (stop < words.stops.length) end = Math.min(end, words.stops[stop]!.start);
    // The word holding the start; a mask starting between words is no word's.
    const word = words.words[partitionPoint(words.words.length, (at) => words.words[at]!.end <= start)];
    if (word === undefined || word.start > start) return null;
    end = Math.min(end, word.end);
    if (start >= end) return null;
    if (start === before[0] && end === before[1]) return { start, end };
  }
}

/** `range` of `text` without its leading and trailing ASCII whitespace. */
function trimRange(text: string, range: Range): Range {
  let start = range.start;
  while (start < range.end && isAsciiWhitespace(text[start])) start += 1;
  let end = range.end;
  while (end > start && isAsciiWhitespace(text[end - 1])) end -= 1;
  return { start, end };
}

/** Kinds that match exact text and never run on (a home folder too: `C:\\Users\\Alice Smith`): they are never clipped. */
function exact(span: ScreenMaskSpan): boolean {
  return (
    span.kind === 'privateKey' ||
    span.kind === 'known' ||
    span.kind === 'homeFolder' ||
    span.kind.startsWith('reference')
  );
}

/**
 * `markup::fragment_spans`: what the detector finds in `fragment` of `text` on its own, read as the code `block` it sits
 * in (marked as code, and as runnable when the block is) or as prose.
 */
function fragmentSpans(text: string, fragment: Range, block: CodeRange | null, reRead: ReRead): ScreenMaskSpan[] {
  const piece = text.slice(fragment.start, fragment.end);
  if (block === null) {
    return reRead(piece, []).map((span) => ({
      ...span,
      start: span.start + fragment.start,
      end: span.end + fragment.start,
    }));
  }
  const wrapped = CODE_OPEN + piece + CODE_CLOSE;
  const clamp = (at: number) => Math.min(Math.max(at, 1), piece.length + 1) - 1 + fragment.start;
  const out: ScreenMaskSpan[] = [];
  for (const span of reRead(wrapped, block.runnable ? [{ start: 1, end: piece.length + 1 }] : [])) {
    const start = clamp(span.start);
    const end = clamp(span.end);
    if (start < end) out.push({ ...span, start, end });
  }
  return out;
}

/**
 * `markup::shell_words`: each of `spans` clipped to one shell word of `text`, whose code spans' and blocks' contents are
 * `code`, with what a clip cut off read again (`reRead`); then merged.
 */
export function shellWords(
  text: string,
  code: readonly CodeRange[],
  spans: readonly ScreenMaskSpan[],
  reRead: ReRead,
): ScreenMaskSpan[] {
  return mergeScreenSpans(shellWordPieces(text, code, spans, reRead).flat());
}

/**
 * `shellWords` before the merge, in groups: what is left of one mask (none, one piece or several: the pieces of a quoted
 * value cut at a hard boundary, or of a mask cut by code), and each mask found again in what a clip cut off as its own.
 */
export function shellWordPieces(
  text: string,
  code: readonly CodeRange[],
  spans: readonly ScreenMaskSpan[],
  reRead: ReRead,
): ScreenMaskSpan[][] {
  const groups: ScreenMaskSpan[][] = [];
  if (spans.length === 0) return groups;
  const codeWordsAt: (Words | undefined)[] = [];
  let prose: Words | undefined;
  const proseOf = () => (prose ??= proseWords(text, code));
  // Each mask with how many times it was found again in what a clip cut off.
  const work: [ScreenMaskSpan, number][] = spans.map((span) => [span, 0]);
  for (let next = work.pop(); next !== undefined; next = work.pop()) {
    const [span, depth] = next;
    if (span.end <= span.start || span.end > text.length) continue;
    const out: ScreenMaskSpan[] = [];
    groups.push(out);
    if (exact(span)) {
      out.push(span);
      continue;
    }
    const first = partitionPoint(code.length, (at) => code[at]!.end <= span.start);
    let start = span.start;
    const pieces: [Range, number | null][] = [];
    for (let index = first; index < code.length; index++) {
      const range = code[index]!;
      if (range.start >= span.end) break;
      if (start < range.start) pieces.push([{ start, end: range.start }, null]);
      const piece = { start: Math.max(start, range.start), end: Math.min(span.end, range.end) };
      start = piece.end;
      pieces.push([piece, index]);
    }
    if (start < span.end) pieces.push([{ start, end: span.end }, null]);
    for (const [piece, index] of pieces) {
      // Further pieces of a quoted value the clip cut at a hard boundary inside its quote.
      let rest: Range[] = [];
      let clipped: Range | null;
      if (index === null) {
        clipped = clip(proseOf(), piece);
      } else {
        const block = code[index]!;
        const content = trimRange(text, block);
        // A code span that is the whole value (`` Password: `correct horse` ``), with no shell operator or command
        // substitution a mask over it would hide.
        const inside = text.slice(piece.start, piece.end);
        if (
          block.inline &&
          piece.start <= content.start &&
          piece.end >= content.end &&
          !/[;&|<>`]/.test(inside) &&
          !inside.includes('$(')
        ) {
          clipped = piece;
        } else {
          const words = (codeWordsAt[index] ??= codeWords(text, block, block.runnable));
          clipped = clip(words, piece);
          if (block.runnable && clipped !== null) rest = quotedParts(words, text, piece, clipped);
        }
      }
      for (const part of rest) out.push({ start: part.start, end: part.end, keep: 0, kind: 'value' });
      if (clipped !== null) {
        out.push({
          start: clipped.start,
          end: clipped.end,
          keep: clipped.start === span.start ? Math.min(span.keep, clipped.end - clipped.start) : 0,
          kind: span.kind,
        });
      }
      // What the clip cut off is read again on its own, so a value it held (the `API_KEY=secret456` after
      // `?code=val123;`) is still found.
      if (depth < 2) {
        const cut =
          clipped !== null
            ? [
                { start: piece.start, end: clipped.start },
                { start: clipped.end, end: piece.end },
              ]
            : [piece];
        for (const fragment of cut) {
          if (!/[A-Za-z0-9]/.test(text.slice(fragment.start, fragment.end))) continue;
          const block = index === null ? null : code[index]!;
          for (const found of fragmentSpans(text, fragment, block, reRead)) work.push([found, depth + 1]);
        }
      }
    }
  }
  return groups;
}
