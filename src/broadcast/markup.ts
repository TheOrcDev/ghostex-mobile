/**
 * Finding what to mask in Markdown: its structure first, then the detector on the text as drawn. The desktop's
 * `screen_mask/markup.rs` (maddada/Ghostex#1771), ported rule for rule so the phone and the desktop read chat Markdown
 * the same way. Offsets are UTF-16 indexes; only ASCII characters are taken out or changed, so a span never splits a
 * surrogate pair.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a value reader on the Markdown source ran over Markdown's own structure: through a
 * code span's closing backtick (`` `abc123\` ``), into a link's `](ghostex-run:…)`, into brackets inside code
 * (`'abc][x]y'`), and from a flag in one code span into the next word (`` `--token` instead ``) (desktop and phone
 * reviews). So fenced blocks, code spans (matched as CommonMark matches them, within a paragraph) and link syntax are
 * resolved first; the detector reads the drawn text with each code span as one quoted value whose ends cannot be
 * escaped, then again with code spans joined to the text around them for tokens only (keys, emails, IPs), never
 * `name=value`; a link's address is read on its own. Each mask covers only the drawn characters it spans in the source.
 * Keep it in step with `markup.rs`.
 * SEE-ALSO: src/broadcast/screenSpans.ts (`detect.rs`), src/broadcast/drawnMask.ts and src/broadcast/reactNative.tsx
 * (the on-screen, label and Add to Chat paths use these rules).
 */

import { drawnMaskState, LITERAL_BACKTICK } from './drawnRegistry';
import { isWhitespace, mergeScreenSpans, type ScreenMaskSpan } from './screenSpans';

/** The two detector reads (`detect::screen_spans` and `detect::token_spans`). */
export type MarkdownDetector = {
  readonly full: (text: string) => ScreenMaskSpan[];
  readonly tokens: (text: string) => ScreenMaskSpan[];
};

type Range = { readonly start: number; readonly end: number };

/** A code span: its opening and closing backtick runs. */
type CodeSpan = { readonly open: Range; readonly close: Range };

/** The Markdown structure the detector must not read across, each list in order. */
type Structure = {
  /** Fenced code blocks, fence lines included. */
  readonly fences: Range[];
  readonly code: CodeSpan[];
  /** Each link's `](address)` or `][reference]`, from its `]` to its closing bracket. */
  readonly links: Range[];
};

/** `markup::markdown_spans`: what to mask in `text` read as Markdown. */
export function markdownSpans(text: string, detect: MarkdownDetector): ScreenMaskSpan[] {
  if (text.length === 0) return [];
  const structure = parseStructure(text);
  let spans: ScreenMaskSpan[] = [];
  const drawn = drawnText(text, structure, true);
  if (drawn.drawn === text) {
    spans = detect.full(text);
  } else {
    for (const span of detect.full(drawn.drawn)) layOver(drawn.drawn, drawn.sourceAt, span, spans);
  }
  if (structure.code.length > 0) {
    const joined = drawnText(text, structure, false);
    for (const span of detect.tokens(joined.drawn)) layOver(joined.drawn, joined.sourceAt, span, spans);
  }
  for (const tail of structure.links) {
    if (text[tail.start + 1] !== '(') continue;
    const addressStart = tail.start + 2;
    for (const inner of detect.full(text.slice(addressStart, tail.end - 1))) {
      spans.push({ ...inner, start: inner.start + addressStart, end: inner.end + addressStart });
    }
  }
  return mergeScreenSpans(spans);
}

/** `markup::lay_over`: a mask found on the drawn text, laid over the source runs its drawn characters come from. */
function layOver(drawn: string, sourceAt: readonly number[], span: ScreenMaskSpan, spans: ScreenMaskSpan[]): void {
  const pieces: [number, number, number][] = [];
  for (let index = span.start; index < span.end; index++) {
    const at = sourceAt[index]!;
    const last = pieces[pieces.length - 1];
    if (last !== undefined && last[1] === at) last[1] = at + 1;
    else pieces.push([at, at + 1, index]);
  }
  if (pieces.length === 1) {
    // One run: the kept prefix (`sk-ant-`) is the same characters in the source.
    spans.push({ ...span, start: pieces[0]![0], end: pieces[0]![1] });
    return;
  }
  // A value cut by markup is drawn as plain masks, so no piece reads as its kind. The sentence punctuation after a link
  // or a code span is not part of it.
  const last = pieces[pieces.length - 1];
  if (last !== undefined && /^[.,:;!?]+$/.test(drawn.slice(last[2], last[2] + (last[1] - last[0])))) pieces.pop();
  for (const [start, end] of pieces) spans.push({ start, end, keep: 0, kind: 'value' });
}

function parseStructure(text: string): Structure {
  const { fences, breaks } = fencesAndBreaks(text);
  const code = codeSpans(text, fences, breaks);
  const literal: Range[] = [...fences, ...code.map((span) => ({ start: span.open.start, end: span.close.end }))].sort(
    (a, b) => a.start - b.start,
  );
  return { fences, code, links: linkTails(text, literal) };
}

const isBlank = (text: string) => {
  for (const c of text) if (!isWhitespace(c)) return false;
  return true;
};

/**
 * `markup::fences_and_breaks`: fenced code blocks (a line of three or more backticks or tildes, to a line of at least
 * as many of the same, or the end), and where paragraphs break (blank lines and fences), in order.
 */
function fencesAndBreaks(text: string): { fences: Range[]; breaks: number[] } {
  const fences: Range[] = [];
  const breaks: number[] = [];
  let open: { from: number; c: string; len: number } | null = null;
  let lineStart = 0;
  while (lineStart < text.length) {
    const newline = text.indexOf('\n', lineStart);
    const lineEnd = newline < 0 ? text.length : newline + 1;
    const line = text.slice(lineStart, lineEnd);
    const start = lineStart;
    lineStart = lineEnd;
    let indent = 0;
    while (line[indent] === ' ') indent += 1;
    const body = line.slice(indent);
    const fenceChar = body[0];
    let run = 0;
    if ((fenceChar === '`' || fenceChar === '~') && indent <= 3) while (body[run] === fenceChar) run += 1;
    if (open !== null) {
      if (fenceChar === open.c && run >= open.len && isBlank(body.slice(run))) {
        fences.push({ start: open.from, end: lineStart });
        open = null;
      }
    } else {
      const info = body.slice(Math.min(run, body.length));
      if (run >= 3 && !(fenceChar === '`' && info.includes('`'))) {
        open = { from: start, c: fenceChar ?? '`', len: run };
        breaks.push(start);
      } else if (isBlank(body)) {
        breaks.push(start);
      }
    }
  }
  if (open !== null) fences.push({ start: open.from, end: text.length });
  return { fences, breaks };
}

/** Whether an odd number of backslashes sits right before `at`. */
function escapedAt(text: string, at: number): boolean {
  let count = 0;
  while (at - count - 1 >= 0 && text[at - count - 1] === '\\') count += 1;
  return count % 2 === 1;
}

/**
 * `markup::code_spans`: code spans outside the fences: a run of backticks to the next run of as many, within one
 * paragraph. A backtick run after a backslash does not open one, but closes one (a backslash is text inside a code
 * span: `` `abc\` ``).
 */
function codeSpans(text: string, fences: readonly Range[], breaks: readonly number[]): CodeSpan[] {
  const runs: Range[] = [];
  const escapedRuns: boolean[] = [];
  let fence = 0;
  let at = 0;
  while (at < text.length) {
    const next = fences[fence];
    if (next !== undefined && next.start <= at) {
      at = Math.max(at, next.end);
      fence += 1;
      continue;
    }
    if (text[at] !== '`') {
      at += 1;
      continue;
    }
    let end = at;
    while (text[end] === '`') end += 1;
    escapedRuns.push(escapedAt(text, at));
    runs.push({ start: at, end });
    at = end;
  }
  // The runs of each length, in order, for finding an opening run's closing run.
  const byLength = new Map<number, { list: number[]; head: number }>();
  runs.forEach((run, index) => {
    const length = run.end - run.start;
    let queue = byLength.get(length);
    if (queue === undefined) byLength.set(length, (queue = { list: [], head: 0 }));
    queue.list.push(index);
  });
  const spans: CodeSpan[] = [];
  let index = 0;
  while (index < runs.length) {
    if (escapedRuns[index]) {
      index += 1;
      continue;
    }
    const open = runs[index]!;
    const queue = byLength.get(open.end - open.start)!;
    while (queue.head < queue.list.length && queue.list[queue.head]! <= index) queue.head += 1;
    // The paragraph break (a blank line or a fence) after the opening run, if any.
    let low = 0;
    let high = breaks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (breaks[middle]! <= open.start) low = middle + 1;
      else high = middle;
    }
    const nextBreak = breaks[low] ?? Number.MAX_SAFE_INTEGER;
    const close = queue.head < queue.list.length ? queue.list[queue.head]! : null;
    if (close !== null && runs[close]!.start < nextBreak) {
      spans.push({ open, close: runs[close]! });
      queue.head += 1;
      index = close + 1;
    } else {
      index += 1;
    }
  }
  return spans;
}

/**
 * `markup::link_tails`: each link's `](…)` or `][…]` outside `literal` (fences and code spans), on one line with nesting
 * counted. Linear: an opening bracket left before a search gave up is not searched again.
 */
function linkTails(text: string, literal: readonly Range[]): Range[] {
  const tails: Range[] = [];
  const unclosed = [0, 0];
  let inside = 0;
  let at = 0;
  for (;;) {
    const closeAt = text.indexOf(']', at);
    if (closeAt < 0) break;
    at = closeAt + 1;
    while (inside < literal.length && literal[inside]!.end <= closeAt) inside += 1;
    if (escapedAt(text, closeAt) || (inside < literal.length && literal[inside]!.start <= closeAt)) continue;
    const open = closeAt + 1;
    const opener = text[open];
    if (opener !== '(' && opener !== '[') continue;
    const [close, slot] = opener === '(' ? [')', 0] : [']', 1];
    if (open < unclosed[slot]!) continue;
    let depth = 0;
    let end: number | null = null;
    for (let index = open; index < text.length; index++) {
      const c = text[index];
      if (c === '\n') break;
      if (c === opener) depth += 1;
      else if (c === close) {
        depth -= 1;
        if (depth === 0) {
          end = index + 1;
          break;
        }
      }
    }
    if (end !== null) {
      tails.push({ start: closeAt, end });
      at = end;
    } else {
      const line = text.indexOf('\n', open);
      unclosed[slot] = line < 0 ? text.length : line;
    }
  }
  return tails;
}

const isAsciiAlnum = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9]$/.test(c);
const isAsciiPunctuation = (c: string | undefined) => c !== undefined && /^[!-/:-@[-`{-~]$/.test(c);

/**
 * `markup::drawn_text`: `text` as drawn, and the source index of each drawn character. With `codeEnds`, each code span
 * keeps one backtick at each end (a quoted value to the reader); without, its text joins the text around it. A
 * backtick that is text is drawn as `LITERAL_BACKTICK`.
 */
function drawnText(text: string, structure: Structure, codeEnds: boolean): { drawn: string; sourceAt: number[] } {
  const drawn: string[] = [];
  const sourceAt: number[] = [];
  const literal = (from: number, to: number) => {
    for (let at = from; at < to; at++) {
      drawn.push(text[at] === '`' ? LITERAL_BACKTICK : text[at]!);
      sourceAt.push(at);
    }
  };
  let fence = 0;
  let code = 0;
  let link = 0;
  const { fences, code: spans, links } = structure;
  let at = 0;
  while (at < text.length) {
    // An escape can step over where a structure would start; such a structure is not one.
    while (fence < fences.length && fences[fence]!.start < at) fence += 1;
    while (code < spans.length && spans[code]!.open.start < at) code += 1;
    while (link < links.length && links[link]!.start < at) link += 1;
    if (fence < fences.length && fences[fence]!.start === at) {
      literal(at, fences[fence]!.end);
      at = fences[fence]!.end;
      fence += 1;
      continue;
    }
    if (code < spans.length && spans[code]!.open.start === at) {
      const span = spans[code]!;
      if (codeEnds) {
        drawn.push('`');
        sourceAt.push(span.open.start);
      }
      literal(span.open.end, span.close.start);
      if (codeEnds) {
        drawn.push('`');
        sourceAt.push(span.close.start);
      }
      at = span.close.end;
      code += 1;
      continue;
    }
    if (link < links.length && links[link]!.start === at) {
      at = links[link]!.end;
      link += 1;
      continue;
    }
    const c = text[at]!;
    if (c === '*' || c === '~' || c === '_') {
      let runEnd = at;
      while (text[runEnd] === c) runEnd += 1;
      // `snake_case` keeps its underscores: inside a word `_` is not emphasis.
      if (c === '_' && isAsciiAlnum(text[at - 1]) && isAsciiAlnum(text[runEnd])) literal(at, runEnd);
      at = runEnd;
    } else if (c === '\\' && (text[at + 1] === '"' || text[at + 1] === "'")) {
      // A backslash before a quote stays: in a value it is the shell's escape (`--password "abc\"123"`).
      literal(at, at + 2);
      at += 2;
    } else if (c === '\\' && isAsciiPunctuation(text[at + 1])) {
      literal(at + 1, at + 2);
      at += 2;
    } else if (c === '[' || c === ']') {
      at += 1;
    } else {
      // A backtick no code span claimed is text.
      literal(at, at + 1);
      at += 1;
    }
  }
  return { drawn: drawn.join(''), sourceAt };
}

/** Chat Markdown as a reader sees it, for a spoken label: the drawn text with code spans joined to the text around them. */
export function drawnMarkdown(text: string): string {
  if (text.length === 0) return text;
  return drawnText(text, parseStructure(text), false).drawn.split(LITERAL_BACKTICK).join('`');
}

/**
 * A chat message's text as its spoken label reads (cut to 2,000 characters): in Broadcast mode masked as Markdown
 * (`markdownSpans`) and then drawn without its markup. The masked `View` masks the label once more with the drawn-text
 * rules (home folders, short usernames).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: labels read from the raw Markdown kept values the markup split (Astra seventeenth
 * and eighteenth checks), and the first stripper's backtracking regexes took 285 ms on 32,000 `[`. Both passes are the
 * desktop's linear `markup.rs` rules.
 */
export function spokenMessageText(markdown: string, broadcastMode: boolean): string {
  return (broadcastMode ? drawnMarkdown(drawnMaskState().markdown(markdown)) : markdown).slice(0, 2000);
}
