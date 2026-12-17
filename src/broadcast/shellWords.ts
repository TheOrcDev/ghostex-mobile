/**
 * Every mask clipped to one shell word (`markup::shell_words`, maddada/Ghostex#1771), after every detector and reading has
 * run: chat Markdown on its source (src/broadcast/markup.ts) and what the phone's own parser draws on screen
 * (src/broadcast/drawnMask.ts, src/broadcast/reactNative.tsx). Offsets are UTF-16 indexes.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a mask that ran past its value hid commands Run still executed (`sh -c "…"↵echo
 * "OK"` lost its last line, `"abc123"&&pwd`, `?code=val123;pwd`, `` `--password` `echo ok` ``) and swallowed the fields
 * after a value (`"cmd":"… abc123","API_KEY":…`); fixing each reader in turn kept opening new cases (desktop reviews). So
 * one invariant holds for every mask, whatever found it: it covers characters of a single shell word only, and every
 * quote inside it has its partner inside it; an unclosed quote, a command substitution (a backtick outside single
 * quotes, `$(`) and a code span's or block's boundary are never covered. In code (what Run, Copy and Paste act on) a word
 * ends at any unquoted whitespace, line end, `;`, `|`, `&` or line continuation, and quotes cross lines. In prose a word
 * ends at whitespace, at `;`, `|` and `&` before whitespace or doubled (`&&`, `||`), so a link's `?token=abc;d123&code=…`
 * stays one value, and quotes (also curly ones) close on their line. A mask that breaks it is clipped, never extended,
 * until it holds. Exceptions: a mask over a code span's whole content (the span is the value, `` Password: `correct
 * horse` ``), a reference's label, and a private key block or a saved value, which match exact text and never run on.
 *
 * CDXC:ScreenshotMode 2026-12-17 DECISION: the over-hide pass on what the phone draws respects the same rule, so it can
 * never swallow text after a value either (coordinator, 2026-12-17).
 */

import { mergeScreenSpans, type ScreenMaskSpan } from './screenSpans';

/** A code span's or block's content, and whether it is a code span. In order, never overlapping. */
export type CodeRange = { readonly start: number; readonly end: number; readonly inline: boolean };

type Range = { readonly start: number; readonly end: number };

/** `markup::Words`: the shell words of some text, as a shell reads them. */
type Words = {
  /** Each word's range, in order. */
  readonly words: Range[];
  /** Each quote: its opening character, where its inside starts and its closing character, in order. */
  readonly quotes: [number, number, number][];
  /** What a mask never covers, in order: unclosed quotes, command substitutions. */
  readonly stops: Range[];
};

const isAsciiAlnum = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9]$/.test(c);
const isAsciiWhitespace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';

/** An apostrophe inside a word (`don't`, in a comment or a sentence) opens no quote. */
function apostrophe(text: string, at: number, from: number): boolean {
  return text[at] === "'" && at > from && isAsciiAlnum(text[at - 1]) && isAsciiAlnum(text[at + 1]);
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
 * continuation and a backtick (a command substitution). `'` quotes to the next `'`; `"` to the next unescaped one, across
 * lines.
 */
function codeWords(text: string, range: Range): Words {
  const end = range.end;
  const words = newWords();
  let word: number | null = null;
  const close = (at: number) => {
    if (word !== null) words.words.push({ start: word, end: at });
    word = null;
  };
  let at = range.start;
  while (at < end) {
    const c = text[at]!;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === ';' || c === '|' || c === '&') {
      close(at);
      at += 1;
    } else if (c === '`') {
      close(at);
      words.stops.push({ start: at, end: at + 1 });
      at += 1;
    } else if (c === '\\' && at + 1 < end && (text[at + 1] === '\n' || text[at + 1] === '\r')) {
      close(at);
      at += 2;
    } else if (c === '\\') {
      word ??= at;
      at = Math.min(at + 2, end);
    } else if (c === '$' && text[at + 1] === '(') {
      word ??= at;
      words.stops.push({ start: at, end: at + 2 });
      at += 1;
    } else if ((c === "'" || c === '"') && !apostrophe(text, at, range.start)) {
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
          words.stops.push({ start: cursor, end: cursor + 1 + (inner === '$' ? 1 : 0) });
        }
        cursor += c === '"' && inner === '\\' ? 2 : 1;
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
  return words;
}

const CURLY: Record<string, string> = { '“': '”', '‘': '’' };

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

/** Kinds that match exact text and never run on: they are never clipped. */
function exact(span: ScreenMaskSpan): boolean {
  return span.kind === 'privateKey' || span.kind === 'known' || span.kind.startsWith('reference');
}

/**
 * `markup::shell_words`: each of `spans` clipped to one shell word of `text`, whose code spans' and blocks' contents are
 * `code`; then merged.
 */
export function shellWords(
  text: string,
  code: readonly CodeRange[],
  spans: readonly ScreenMaskSpan[],
): ScreenMaskSpan[] {
  return mergeScreenSpans(shellWordPieces(text, code, spans).flat());
}

/** `shellWords` before the merge: for each of `spans`, in order, what is left of it (none, one piece or several). */
export function shellWordPieces(
  text: string,
  code: readonly CodeRange[],
  spans: readonly ScreenMaskSpan[],
): ScreenMaskSpan[][] {
  const all: ScreenMaskSpan[][] = [];
  const codeWordsAt: (Words | undefined)[] = [];
  let prose: Words | undefined;
  const proseOf = () => (prose ??= proseWords(text, code));
  const sorted = spans.map((span, index) => ({ span, index })).sort((a, b) => a.span.start - b.span.start);
  let first = 0;
  for (const { span, index: at } of sorted) {
    const out: ScreenMaskSpan[] = [];
    all[at] = out;
    const push = (piece: Range | null) => {
      if (piece === null) return;
      out.push({
        start: piece.start,
        end: piece.end,
        keep: piece.start === span.start ? Math.min(span.keep, piece.end - piece.start) : 0,
        kind: span.kind,
      });
    };
    if (exact(span)) {
      out.push(span);
      continue;
    }
    while (first < code.length && code[first]!.end <= span.start) first += 1;
    let start = span.start;
    for (let index = first; index < code.length; index++) {
      const range = code[index]!;
      if (range.start >= span.end) break;
      if (start < range.start) push(clip(proseOf(), { start, end: range.start }));
      const piece = { start: Math.max(start, range.start), end: Math.min(span.end, range.end) };
      start = piece.end;
      const content = trimRange(text, range);
      if (range.inline && piece.start <= content.start && piece.end >= content.end) {
        push(piece);
        continue;
      }
      push(clip((codeWordsAt[index] ??= codeWords(text, range)), piece));
    }
    if (start < span.end) push(clip(proseOf(), { start, end: span.end }));
  }
  return all;
}
