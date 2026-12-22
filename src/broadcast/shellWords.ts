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
 * and when escaped, because an inner shell (`sh -c '…'`) reads the text again, and every `'` quotes; a command
 * substitution's marks (`$(` and its `)`, a backtick pair on its line) are never covered and a mask starting at one is
 * dropped, since what it holds runs (`?code=$(./deploy)`), while its inside is read as code of its own, so a token there
 * is still found (`echo $(curl …?token=abc123)`); a single-quoted shell body (`sh -c '…'`, `eval '…'`) is read as code of
 * its own too, with its quote marks never covered (`sh -c 'docker login --password "abc123$(./deploy)"'`), substitutions
 * also run in a single-quoted word holding a space (`ssh host '…'`) but not in a quoted value (`API_KEY='abc`x`y'`), and
 * a line continuation inside a word joins it but is never covered (`abc123\↵xyz456`); a `#` starting a word (not a
 * redirection's file) starts a comment to its line's end, where only a quote closed on that line holds a word. A mask that breaks it is clipped, never extended, until it holds. What a clip cuts off is read again on
 * its own (twice at most), so a value it held is still found (`?code=val123;API_KEY=secret456`), and a value cut at a
 * hard boundary inside its own quote or word keeps every piece masked (`'abc123↵xyz456'` → `'••••••••↵••••••••'`,
 * `abc\;xyz456` → `••••••••\;••••••••`, `"abc123$(date)xyz456"` → `"••••••••$(date)••••••••"`). In runnable code every word, quote and
 * substitution comes from the shell tokenizer (src/broadcast/shell.ts), which reads them as bash does, also inside shell
 * bodies (`sh -c`, `eval`, `ssh host`) and escaped substitutions an inner shell reads (`\$(…)`): each substitution is cut
 * out of a mask before the clip, and each piece left keeps its mask (desktop twelfth and thirteenth reviews: a
 * substitution hidden one quote level deeper, a quoted `)` ending one early). A mask never ends between the two
 * characters of an escape pair (`\"`). Exceptions: a mask over a code span's whole content with no shell operator or
 * command substitution in it (the span is the value, `` Password: `correct horse` ``), a reference's label, a private
 * key block, a saved value and a home folder (`C:\Users\Alice Smith`), which match exact text and never run on.
 *
 * CDXC:ScreenshotMode 2026-12-17 DECISION: the over-hide pass on what the phone draws respects the same rule, so it can
 * never swallow text after a value either; the plain detector gets the clip too, which covers the chat box's draft
 * without porting `draft_spans` (coordinator, 2026-12-17).
 */

import { CODE_CLOSE, CODE_OPEN } from './drawnRegistry';
import { afterSecretFlag, curlyQuoteAt, mergeScreenSpans, type ScreenMaskSpan } from './screenSpans';
import { escapedChar, Shell } from './shell';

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
  quotes: [number, number, number][];
  /** Each quote's closest enclosing quote (a quote inside a substitution inside a quote). */
  quoteParents: (number | null)[];
  /** What a mask never covers, in order: unclosed quotes, a command substitution's marks, operators in runnable code. */
  stops: Range[];
  /** Each command substitution, marks included, in order of its start (they may nest). */
  readonly subs: Range[];
  /** Each substitution's opening mark (`$(`, a backtick), in order: a mask never moves past one into what runs. */
  readonly opens: number[];
  /**
   * In runnable text, every command substitution as the shell tokenizer reads it, in order of its opening mark, and the
   * indexes of those that close, in order of their closing mark.
   */
  runs: Run[];
  closes: number[];
  /** Each character a backslash escapes, in order: a mask never ends between the two. */
  escaped: number[];
};

/**
 * `markup::Run`: a command substitution as the shell tokenizer reads it: its opening mark (`$(`, a backtick, with the
 * backslash escaping it when it is one an inner shell reads, `\$(`) and its closing mark, if any.
 */
type Run = { readonly open: Range; close: Range | null };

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

/** `markup::SUBSTITUTION_LEN`: how far a command substitution's end is looked for, in UTF-8 bytes as on the desktop. */
const SUBSTITUTION_LEN = 4096;

/**
 * `markup::substitution_end`: where a command substitution starting at `at` (`` `…` `` or `$(…)`) ends, past its closing
 * backtick (on its line) or matching `)`, before `end`; null when it never closes. Read at most `SUBSTITUTION_LEN`
 * bytes: a flood of unclosed `$(` would otherwise be read to the end once each. A longer substitution is read as text
 * here; rule 0's quote-free cut (`runs`) still keeps every mask off it.
 */
export function substitutionEnd(text: string, at: number, whole: number): number | null {
  let end = at;
  for (let bytes = 0; end < whole && bytes < SUBSTITUTION_LEN; end++) {
    const unit = text.charCodeAt(end);
    bytes +=
      unit < 0x80
        ? 1
        : unit < 0x800
          ? 2
          : unit >= 0xd800 && unit < 0xdc00
            ? 4
            : unit >= 0xdc00 && unit < 0xe000
              ? 0
              : 3;
  }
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

/** Whether sorted `list` holds `value`. */
function hasSorted(list: readonly number[], value: number): boolean {
  const at = partitionPoint(list.length, (index) => list[index]! < value);
  return list[at] === value;
}

function newWords(): Words {
  return { words: [], quotes: [], quoteParents: [], stops: [], subs: [], opens: [], runs: [], closes: [], escaped: [] };
}

/** `markup::SUBSTITUTION_DEPTH`: how deep command substitutions are read inside each other; deeper ones are stops whole. */
const SUBSTITUTION_DEPTH = 16;

/**
 * `markup::shell_body`: whether the quote at `at` holds a command an inner shell runs: it follows `eval` or a shell's
 * command option (`sh -c '…'`, `bash -lc "…"`), so its quotes and substitutions are the inner shell's and run.
 */
export function shellBody(text: string, at: number): boolean {
  let end = at;
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end -= 1;
  if (end === at) return false;
  let start = end;
  while (start > 0) {
    const c = text[start - 1]!;
    if (isAsciiWhitespace(c) || c === CODE_OPEN || ';|&("\''.includes(c)) break;
    start -= 1;
  }
  const word = text.slice(start, end);
  return word === 'eval' || /^-[a-z]{0,4}c$/.test(word);
}

/** `markup::double_quote_end`: the `"` closing the double quote at `at` before `end`, past escapes and substitutions. */
function doubleQuoteEnd(text: string, at: number, end: number): number | null {
  let cursor = at + 1;
  while (cursor < end) {
    const c = text[cursor];
    if (c === '"') return cursor;
    if (c === '\\') cursor += 2;
    else if (c === '`') cursor = substitutionEnd(text, cursor, end) ?? cursor + 1;
    else if (c === '$' && text[cursor + 1] === '(') cursor = substitutionEnd(text, cursor, end) ?? cursor + 2;
    else cursor += 1;
  }
  return null;
}

/**
 * `Words::code`: the words of a code span's or block's content: they end at unquoted whitespace, `;`, `|`, `&`, and in
 * `runnable` text also at `<` and `>`. `'` quotes to the next `'`; `"` to the next unescaped one, across lines. In
 * runnable text `;`, `&`, `|`, `<`, `>` and a line end inside quotes are never covered either, since an inner shell
 * (`sh -c '…'`) reads them again; there an apostrophe always quotes, as in a shell, while elsewhere one inside a word
 * (`don't`) does not. A command substitution (`$(…)`, a backtick pair on its line, unquoted, in double quotes, or
 * anywhere in a shell body `sh -c '…'`) ends the words around it at its marks, and its inside is read as code of its
 * own. A `#` starting a word (not a redirection's file) starts a comment to its line's end, where only a quote closed on
 * that line holds a word. A line continuation inside a word (`abc123\↵xyz456`) keeps the word, as a shell joins it, and
 * is never covered.
 */
function codeWords(text: string, range: Range, runnable: boolean): Words {
  if (runnable) return shellCodeWords(text, range);
  const words = newWords();
  words.escaped = escapedChars(text, range);
  walk(words, text, range, runnable, 0);
  words.words.sort((a, b) => a.start - b.start);
  words.quotes.sort((a, b) => a[0] - b[0]);
  words.subs.sort((a, b) => a.start - b.start);
  words.opens.sort((a, b) => a - b);
  words.stops.sort((a, b) => a.start - b.start);
  // Join overlapping stops, so they stay in order by both ends (`clip` searches them).
  const joined: Range[] = [];
  for (const stop of words.stops) {
    const last = joined[joined.length - 1];
    if (last !== undefined && stop.start < last.end)
      joined[joined.length - 1] = { start: last.start, end: Math.max(last.end, stop.end) };
    else joined.push(stop);
  }
  words.stops = joined;
  unescapeSingleQuotes(words, text);
  nestQuotes(words);
  return words;
}

/** `Words::nest_quotes`: each quote's enclosing quote, once `quotes` is in order. */
function nestQuotes(words: Words): void {
  const open: number[] = [];
  words.quoteParents = [];
  for (let index = 0; index < words.quotes.length; index++) {
    const start = words.quotes[index]![0];
    while (open.length > 0 && words.quotes[open[open.length - 1]!]![2] < start) open.pop();
    words.quoteParents.push(open.length > 0 ? open[open.length - 1]! : null);
    open.push(index);
  }
}

/** `Words::quote_around`: the innermost quote holding `at` (opened before it, closing at or after it). */
function quoteAround(words: Words, at: number): [number, number, number] | null {
  let index: number | null = partitionPoint(words.quotes.length, (i) => words.quotes[i]![0] < at) - 1;
  if (index < 0) index = null;
  while (index !== null) {
    const quote = words.quotes[index]!;
    if (quote[2] >= at) return quote;
    index = words.quoteParents[index]!;
  }
  return null;
}

/**
 * `Words::shell`: the words of runnable code, as the shell tokenizer reads them (src/broadcast/shell.ts): each word
 * apart from the substitutions and shell bodies inside it, whose own words are words of their own. A substitution's
 * marks, a shell body's quote marks, an unclosed quote, and `;`, `&`, `|`, `<`, `>`, a line end or a line continuation
 * inside a word (quoted or escaped) are stops.
 */
function shellCodeWords(text: string, range: Range): Words {
  const shell = new Shell(text, range);
  const words = newWords();
  const seen = new Set<number>();
  const holes: Range[] = shell.bodyRegions.map((region) => ({ start: region.start, end: region.end }));
  for (const sub of shell.subs) {
    if (seen.has(sub.open.start)) continue;
    seen.add(sub.open.start);
    // An escaped mark an inner shell reads (`\$(`) is cut with its backslash.
    const open =
      sub.open.start > 0 && text[sub.open.start - 1] === '\\'
        ? { start: sub.open.start - 1, end: sub.open.end }
        : { start: sub.open.start, end: sub.open.end };
    words.opens.push(sub.open.start);
    words.stops.push(open);
    if (sub.close !== null) {
      words.stops.push({ start: sub.close.start, end: sub.close.end });
      words.subs.push({ start: sub.open.start, end: sub.close.end });
      holes.push({ start: sub.open.start, end: sub.close.end });
    }
    words.runs.push({ open, close: sub.close === null ? null : { start: sub.close.start, end: sub.close.end } });
  }
  for (const body of shell.bodies) words.stops.push({ start: body.start, end: body.end });
  for (const at of shell.unclosed) words.stops.push({ start: at, end: at + 1 });
  for (const quote of shell.quotes) {
    if (!shell.levels[quote.level]!.data) words.quotes.push([quote.open, quote.inside, quote.closing]);
  }
  // Every `$(` and backtick outside single quotes is a stop too, whatever bash makes of it (`$$(date)`, an escaped
  // `\$(` no shell reads): a mask only ever shrinks around one.
  const single = shell.parts
    .filter((part) => part.kind === 'single')
    .map((part) => part.range)
    .sort((a, b) => a.start - b.start);
  const quoted = (at: number) => {
    const index = partitionPoint(single.length, (i) => single[i]!.start <= at);
    return index > 0 && at < single[index - 1]!.end;
  };
  for (let at = range.start; at < range.end; at++) {
    const c = text[at];
    if ((c === '`' || (c === '$' && text[at + 1] === '(')) && !quoted(at)) {
      words.stops.push({ start: at, end: at + (c === '`' ? 1 : 2) });
    }
  }
  for (const part of shell.parts) {
    if (part.kind === 'single' || part.kind === 'double') {
      for (let at = part.range.start; at < part.range.end; at++) {
        if (isOperator(text[at])) words.stops.push({ start: at, end: at + 1 });
      }
    } else if (part.kind === 'escape') {
      const escaped = escapedChar(text, part.range);
      words.escaped.push(escaped.start);
      if (escaped.start < text.length && isOperator(text[escaped.start])) {
        words.stops.push({ start: part.range.start, end: part.range.end });
      }
    } else if (part.kind === 'continuation') {
      words.stops.push({ start: part.range.start, end: part.range.end });
    }
  }
  // Each word without the substitutions and bodies inside it.
  holes.sort((a, b) => a.start - b.start);
  for (const word of shell.words) {
    if (shell.levels[word.level]!.data) continue;
    let start = word.range.start;
    const first = partitionPoint(holes.length, (i) => holes[i]!.start < word.range.start);
    for (let index = first; index < holes.length && holes[index]!.start < word.range.end; index++) {
      const hole = holes[index]!;
      const same = hole.start === word.range.start && hole.end === word.range.end;
      if (hole.end > word.range.end || same) {
        if (same) start = word.range.end;
        continue;
      }
      if (hole.start > start) words.words.push({ start, end: hole.start });
      start = Math.max(start, hole.end);
    }
    if (start < word.range.end) words.words.push({ start, end: word.range.end });
  }
  // A comment's words, as before: a quote closed on its line holds one. A `$(` or a backtick in it is a stop too, though
  // a comment runs nothing.
  for (const [comment, level] of shell.comments) {
    if (shell.levels[level]!.data) continue;
    walk(words, text, comment, true, 0);
    for (let at = comment.start; at < comment.end; at++) {
      const c = text[at];
      if (
        c === '`' ||
        (c === '$' && text[at + 1] === '(') ||
        (c === '\\' && (text[at + 1] === '\n' || text[at + 1] === '\r'))
      ) {
        words.stops.push({ start: at, end: at + (c === '`' ? 1 : 2) });
      }
    }
  }
  words.words.sort((a, b) => a.start - b.start || a.end - b.end);
  // Segments of words read twice (a body and the quote it was read from) may overlap: keep the shorter, inner one.
  const kept: Range[] = [];
  for (const word of words.words) {
    const last = kept[kept.length - 1];
    if (last !== undefined && last.start === word.start && last.end === word.end) continue;
    if (last !== undefined && word.start < last.end) {
      if (word.end <= last.end) kept[kept.length - 1] = word;
    } else {
      kept.push(word);
    }
  }
  words.words.length = 0;
  words.words.push(...kept);
  words.quotes.sort((a, b) => a[0] - b[0]);
  words.quotes = words.quotes.filter((quote, index) => index === 0 || words.quotes[index - 1]![0] !== quote[0]);
  nestQuotes(words);
  words.subs.sort((a, b) => a.start - b.start);
  words.opens.sort((a, b) => a - b);
  words.escaped = [...new Set(words.escaped)].sort((a, b) => a - b);
  words.runs.sort((a, b) => a.open.start - b.open.start);
  words.closes = [];
  for (let index = 0; index < words.runs.length; index++)
    if (words.runs[index]!.close !== null) words.closes.push(index);
  words.closes.sort((a, b) => words.runs[a]!.close!.start - words.runs[b]!.close!.start);
  words.stops.sort((a, b) => a.start - b.start);
  const joined: Range[] = [];
  for (const stop of words.stops) {
    const last = joined[joined.length - 1];
    if (last !== undefined && stop.start < last.end)
      joined[joined.length - 1] = { start: last.start, end: Math.max(last.end, stop.end) };
    else joined.push(stop);
  }
  words.stops = joined;
  return words;
}

/** `Words::unescape_single_quotes`: a single quote has no escapes: its closing `'` is never an escaped character. */
function unescapeSingleQuotes(words: Words, text: string): void {
  const closings = new Set(words.quotes.filter((quote) => text[quote[0]] === "'").map((quote) => quote[2]));
  if (closings.size > 0) words.escaped = words.escaped.filter((at) => !closings.has(at));
}

/** `markup::escaped_bytes`: the characters of `range` that a backslash escapes (after an odd run of backslashes). */
function escapedChars(text: string, range: Range): number[] {
  const escaped: number[] = [];
  let run = 0;
  for (let at = range.start; at < range.end; at++) {
    if (run % 2 === 1) escaped.push(at);
    run = text[at] === '\\' ? run + 1 : 0;
  }
  return escaped;
}

/**
 * `Words::substitution`: the command substitution starting at `at` (`$(` or a backtick) inside `end`: its marks are
 * stops and its inside is read as code. Returns where reading goes on.
 */
function substitution(words: Words, text: string, at: number, end: number, runnable: boolean, depth: number): number {
  const open = text[at] === '`' ? 1 : 2;
  const closing = substitutionEnd(text, at, end);
  if (closing === null) {
    words.stops.push({ start: at, end: at + open });
    return at + open;
  }
  if (depth < SUBSTITUTION_DEPTH) {
    words.stops.push({ start: at, end: at + open });
    words.opens.push(at);
    walk(words, text, { start: at + open, end: closing - 1 }, runnable, depth + 1);
    words.stops.push({ start: closing - 1, end: closing });
  } else {
    words.stops.push({ start: at, end: closing });
    words.opens.push(at);
  }
  words.subs.push({ start: at, end: closing });
  return closing;
}

/** `Words::walk`: `range` of `text` read as code into `words`, `depth` substitutions and shell bodies deep. */
function walk(words: Words, text: string, range: Range, runnable: boolean, depth: number): void {
  const end = range.end;
  let word: number | null = null;
  const close = (at: number) => {
    if (word !== null && word < at) words.words.push({ start: word, end: at });
    word = null;
  };
  // Whether the substitution at `mark` closed (it was read as one).
  const closedAt = (mark: number) => words.subs[words.subs.length - 1]?.start === mark;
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
      const mark = at;
      close(mark);
      at = substitution(words, text, mark, end, runnable, depth);
      // What follows a closed substitution is the same shell word (`` `id`#x `` starts no comment).
      if (closedAt(mark)) word = at;
    } else if (c === '\\' && at + 1 < end && (text[at + 1] === '\n' || text[at + 1] === '\r')) {
      const after = at + (text[at + 1] === '\r' && text[at + 2] === '\n' ? 3 : 2);
      // Inside a word the shell joins the next line's text to it (`abc123\↵xyz456`).
      if (word !== null && after < end && !isAsciiWhitespace(text[after])) words.stops.push({ start: at, end: after });
      else close(at);
      at = after;
    } else if (c === '\\') {
      word ??= at;
      // Escaped, an operator is still one to a shell that reads the word again; its backslash stays drawn with it.
      if (runnable && at + 1 < end && isOperator(text[at + 1])) words.stops.push({ start: at, end: at + 2 });
      at = Math.min(at + 2, end);
    } else if (c === '$' && text[at + 1] === '(' && at + 1 < end) {
      const mark = at;
      at = substitution(words, text, mark, end, runnable, depth);
      // A closed substitution ends the word before it, and what follows it is the same shell word (`$(id)#x` starts no
      // comment); an unclosed `$(` is text.
      if (closedAt(mark)) {
        close(mark);
        word = at;
      } else {
        word ??= mark;
      }
    } else if ((c === "'" || c === '"') && (runnable || !apostrophe(text, at, range.start))) {
      // A single-quoted shell body (`sh -c '…'`, `eval '…'`) is a command of its own: its quotes, words and
      // substitutions are read as the inner shell reads them (`sh -c 'bash -c "… --password abc123"'` ends the value at
      // its `"`). A double-quoted one is read as a quote: its `\"` are the inner shell's quotes, and its substitutions
      // already run.
      if (runnable && c === "'" && depth < SUBSTITUTION_DEPTH && shellBody(text, at)) {
        const closing = text.indexOf("'", at + 1);
        if (closing !== -1 && closing < end) {
          // Its quote marks are never covered, like a substitution's.
          close(at);
          words.stops.push({ start: at, end: at + 1 });
          walk(words, text, { start: at + 1, end: closing }, runnable, depth + 1);
          words.stops.push({ start: closing, end: closing + 1 });
          at = closing + 1;
          continue;
        }
      }
      const opensWord = word === null;
      word ??= at;
      // Where it closes, found first: an unclosed quote is text, and nothing inside it is read as quoted.
      let closing: number | null;
      if (c === "'") {
        const found = text.indexOf("'", at + 1);
        closing = found !== -1 && found < end ? found : null;
      } else {
        closing = doubleQuoteEnd(text, at, end);
      }
      if (closing === null) {
        words.stops.push({ start: at, end: at + 1 });
        at += 1;
        continue;
      }
      // A single-quoted word holding a space may be a command another program runs (`ssh host '…'`): its substitutions
      // run. A quoted value (`API_KEY='…'`) and a secret flag's argument (`--password '…'`) are data.
      const body =
        runnable &&
        c === "'" &&
        opensWord &&
        /[ \t\n\f\r]/.test(text.slice(at + 1, closing)) &&
        !afterSecretFlag(text, at);
      let cursor = at + 1;
      while (cursor < closing) {
        const inner = text[cursor]!;
        if ((c === '"' || body) && (inner === '`' || (inner === '$' && text[cursor + 1] === '('))) {
          // A command substitution inside double quotes or a shell body runs: the words around it end at its marks.
          const mark = cursor;
          cursor = substitution(words, text, mark, closing, runnable, depth);
          if (closedAt(mark)) {
            close(mark);
            word = cursor;
          }
          continue;
        }
        if (runnable && isOperator(inner)) words.stops.push({ start: cursor, end: cursor + 1 });
        if (c === '"' && inner === '\\') {
          if (runnable && cursor + 1 < closing && isOperator(text[cursor + 1])) {
            words.stops.push({ start: cursor, end: cursor + 2 });
          }
          cursor += 2;
        } else {
          cursor += 1;
        }
      }
      words.quotes.push([at, at + 1, closing]);
      at = closing + 1;
    } else {
      word ??= at;
      at += 1;
    }
  }
  close(end);
}

const CURLY: Record<string, string> = { '\u201c': '\u201d', '\u2018': '\u2019' };

/**
 * `Words::prose`: the words of the text outside code: they end at whitespace and at `;`, `|` or `&` before whitespace or
 * doubled. Quotes (`"`, `'`, curly ones) close on their line, and may hold code spans, which are read as part of a word.
 */
function proseWords(text: string, code: readonly CodeRange[]): Words {
  const words = newWords();
  words.escaped = escapedChars(text, { start: 0, end: text.length });
  let word: number | null = null;
  const close = (at: number) => {
    if (word !== null) words.words.push({ start: word, end: at });
    word = null;
  };
  let at = 0;
  const nextCode = { index: 0 };
  // Per closing mark (`”`, `’`, `'`, `"`), the last search that found none on its line: where it started and the line's
  // end. A later search on that line with no backslash or code since then finds none either, so a run of unclosed quotes
  // reads the line once.
  const unclosed: ({ from: number; line: number } | null)[] = [null, null, null, null];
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
      const kind = closer === '\u201d' ? 0 : closer === '\u2019' ? 1 : closer === "'" ? 2 : 3;
      const last = unclosed[kind];
      const known =
        last !== null &&
        last.from <= inside &&
        inside <= last.line &&
        !text.slice(last.from, inside).includes('\\') &&
        (code[partitionPoint(code.length, (index) => code[index]!.start < last.from)]?.start ?? inside) >= inside;
      let closed: number | null = null;
      if (known) {
        unclosed[kind] = { from: inside, line: last.line };
      } else {
        let cursor = inside;
        const codeAt = { index: nextCode.index };
        while (cursor < text.length && text[cursor] !== '\n' && text[cursor] !== '\r') {
          const skipped = skipCode(cursor, codeAt);
          if (skipped !== null) {
            cursor = skipped;
            continue;
          }
          // An apostrophe inside a word (`‘abc’def’`) closes nothing.
          if (text[cursor] === closer && (kind !== 1 || curlyQuoteAt(text, cursor))) {
            closed = cursor;
            break;
          }
          const escape =
            text[cursor] === '\\' && closer !== "'" && text[cursor + 1] !== '\n' && text[cursor + 1] !== '\r';
          cursor += escape ? 2 : 1;
        }
        if (closed === null) unclosed[kind] = { from: inside, line: cursor };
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
  unescapeSingleQuotes(words, text);
  nestQuotes(words);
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
  const near = quoteAround(words, kept.start) ?? undefined;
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
  // Looked up around the region only, so a script with many quoted values reads each quote once per mask near it: the
  // quotes opening inside it, and those around its start (which enclose the last quote opening before it).
  const marks = new Set<number>();
  const inRegion = (at: number) => at >= region.start && at < region.end;
  const first = partitionPoint(words.quotes.length, (index) => words.quotes[index]![0] < region.start);
  const past = partitionPoint(words.quotes.length, (index) => words.quotes[index]![0] < region.end);
  for (let index = first; index < past; index++) {
    const [open, , closing] = words.quotes[index]!;
    if (inRegion(open)) marks.add(open);
    if (inRegion(closing)) marks.add(closing);
  }
  let outer: number | null = first > 0 ? first - 1 : null;
  while (outer !== null) {
    const closing = words.quotes[outer]![2];
    if (inRegion(closing)) marks.add(closing);
    outer = words.quoteParents[outer] ?? null;
  }
  const boundary = (at: number) =>
    isOperator(text[at]) || (text[at] === '\\' && isOperator(text[at + 1])) || marks.has(at);
  const parts: Range[] = [];
  const pieceOf = (start: number, at: number) => {
    if (start < at && !(start < kept.end && kept.start < at)) {
      const part = clip(words, { start, end: at });
      if (part !== null && (part.end <= kept.start || part.start >= kept.end)) parts.push(part);
    }
  };
  let start = region.start;
  let at = region.start;
  while (at < region.end) {
    // A command substitution is cut out whole: it runs, so none of it is the value's.
    const sub = partitionPoint(words.subs.length, (index) => words.subs[index]!.start < at);
    if (words.subs[sub]?.start === at) {
      pieceOf(start, at);
      at = Math.max(words.subs[sub]!.end, at + 1);
      start = at;
      continue;
    }
    if (boundary(at)) {
      pieceOf(start, at);
      start = at + 1;
    }
    at += 1;
  }
  pieceOf(start, region.end);
  return parts;
}

/**
 * `Words::cut_runs`: `piece` without the command substitutions it meets (`runs`): one whose opening mark it covers is cut
 * out whole, since it runs, and of one it starts inside only the closing mark. The literal pieces left stay masks
 * (`abc123$(date)xyz456` → `••••••••$(date)••••••••`), each without the quote marks, backslashes and spaces at its edges
 * (`\"abc123\$(…)` → `abc123`).
 */
function cutRuns(words: Words, text: string, piece: Range): Range[] {
  const cuts: Range[] = [];
  const { runs: found, closes } = words;
  for (
    let index = partitionPoint(found.length, (at) => found[at]!.open.end <= piece.start);
    index < found.length;
    index++
  ) {
    const run = found[index]!;
    if (run.open.start >= piece.end) break;
    cuts.push({ start: run.open.start, end: run.close?.end ?? run.open.end });
  }
  const first = partitionPoint(closes.length, (at) => found[closes[at]!]!.close!.end <= piece.start);
  for (let index = first; index < closes.length; index++) {
    const run = found[closes[index]!]!;
    const close = run.close!;
    if (close.start >= piece.end) break;
    if (run.open.start < piece.start) cuts.push(close);
  }
  if (cuts.length === 0) return [piece];
  cuts.sort((a, b) => a.start - b.start);
  const parts: Range[] = [];
  let start = piece.start;
  for (const cut of cuts) {
    if (cut.start > start) parts.push({ start, end: Math.min(cut.start, piece.end) });
    start = Math.max(start, cut.end);
  }
  if (start < piece.end) parts.push({ start, end: piece.end });
  const edge = (c: string) => isAsciiWhitespace(c) || c === '"' || c === "'" || c === '\\';
  const out: Range[] = [];
  for (const part of parts) {
    let from = part.start;
    while (from < part.end && edge(text[from]!)) from += 1;
    let to = part.end;
    while (to > from && edge(text[to - 1]!)) to -= 1;
    if (from < to) out.push({ start: from, end: to });
  }
  return out;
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
    const around = quoteAround(words, start);
    if (around !== null) {
      const closing = around[2];
      if (closing >= start && closing < end) end = closing;
    }
    // A quote opening inside that closes after the end: the mask ends before it, or, when it opens at the start, starts
    // inside it. Quotes may nest, so the outermost.
    let index: number | null = partitionPoint(words.quotes.length, (at) => words.quotes[at]![0] < end) - 1;
    if (index < 0) index = null;
    let outer: [number, number, number] | null = null;
    while (index !== null) {
      const quote = words.quotes[index]!;
      if (quote[0] < start) break;
      if (quote[2] >= end) outer = quote;
      index = words.quoteParents[index]!;
    }
    if (outer !== null) {
      const [open, inside, closing] = outer;
      if (open >= start && closing >= end) {
        if (open > start) end = open;
        else start = inside;
      }
    }
    // What a mask never covers: it starts after one at its start and ends before the next. A mask starting at a command
    // substitution's mark is the substitution's, which runs: it is dropped, never moved inside (`?code=$(./deploy)`).
    let stop = partitionPoint(words.stops.length, (at) => words.stops[at]!.end <= start);
    while (stop < words.stops.length && words.stops[stop]!.start <= start) {
      const covered = words.stops[stop]!;
      const open = words.opens[partitionPoint(words.opens.length, (at) => words.opens[at]! < covered.start)];
      if (open !== undefined && open >= Math.min(start, covered.start) && open < covered.end) return null;
      start = Math.max(start, covered.end);
      stop += 1;
    }
    if (stop < words.stops.length) end = Math.min(end, words.stops[stop]!.start);
    // An escape pair (`\"`) is one character: a mask never ends between its two characters.
    if (end > start && hasSorted(words.escaped, end)) end -= 1;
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
    // In runnable code a mask never covers a command substitution, found without reading quotes: it is cut around each
    // one, and every literal piece stays a mask.
    const cutPieces: [Range, number | null][] = [];
    for (const [piece, index] of pieces) {
      const block = index === null ? null : code[index]!;
      if (block === null || !block.runnable) {
        cutPieces.push([piece, index]);
        continue;
      }
      const words = (codeWordsAt[index!] ??= codeWords(text, block, true));
      for (const part of cutRuns(words, text, piece)) cutPieces.push([part, index]);
    }
    for (const [piece, index] of cutPieces) {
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
          if (block.runnable && clipped !== null) {
            rest = [];
            for (const part of quotedParts(words, text, piece, clipped)) {
              for (const cut of cutRuns(words, text, part)) {
                const kept = clip(words, cut);
                if (kept !== null) rest.push(kept);
              }
            }
          }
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
