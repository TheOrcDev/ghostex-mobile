/**
 * Finding what to mask in Markdown, where markup can split a value: the desktop's `screen_mask/markup.rs`
 * (maddada/Ghostex#1771), ported rule for rule so the phone and the desktop read chat Markdown the same way. Offsets are
 * UTF-16 indexes; only ASCII characters are taken out of the drawn text, so a span never splits a surrogate pair.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the detector reads the Markdown source and the text as drawn twice, once with code
 * spans' backticks kept (a code span is one value) and once without (a code span joins the text around it), and a mask
 * never covers Markdown structure (link syntax, code-span backticks): `` `API_KEY` = `abc123` ``, ``10.20.`30`.40``,
 * `[alice](https://a.org)@example.com` and `[--password abc123](https://a.org)` were drawn wrong (desktop and phone
 * reviews). Keep it in step with `markup.rs`.
 * SEE-ALSO: src/broadcast/screenSpans.ts (`detect.rs`), src/broadcast/drawnMask.ts (labels and Add to Chat use it).
 */

import { drawnMaskState } from './drawnRegistry';
import { mergeScreenSpans, type ScreenMaskSpan } from './screenSpans';

/** A link's `](…)` or `][…]`, from its `]` to its closing bracket. */
type Tail = { readonly start: number; readonly end: number };

/** The detector run on each text read (`screen_spans`). */
export type MarkdownDetector = (text: string) => ScreenMaskSpan[];

/**
 * `markup::markdown_spans`: what to mask in `text` read as Markdown: `detect` on the source, kept off link syntax, joined
 * with the masks found on the text as drawn, each laid over the source characters it covers.
 */
export function markdownSpans(text: string, detect: MarkdownDetector): ScreenMaskSpan[] {
  const tails = linkTails(text);
  const spans = offLinkSyntax(text, detect(text), tails, detect);
  for (const keepCodeSpans of [true, false]) {
    const read = drawnText(text, tails, keepCodeSpans);
    if (read === null) continue;
    for (const span of detect(read.drawn)) drawnSpan(read.drawn, read.sourceAt, span, spans);
  }
  return mergeScreenSpans(spans);
}

/** `markup::drawn_span`: a mask found on the drawn text, laid over the source runs its drawn characters come from. */
function drawnSpan(drawn: string, sourceAt: readonly number[], span: ScreenMaskSpan, spans: ScreenMaskSpan[]): void {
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
  if (last !== undefined) {
    const tail = drawn.slice(last[2], last[2] + (last[1] - last[0]));
    if (/^[.,:;!?]+$/.test(tail)) pieces.pop();
  }
  for (const [start, end] of pieces) spans.push({ start, end, keep: 0, kind: 'value' });
}

/**
 * `markup::off_link_syntax`: `spans` with the link syntax (`](…)`, `][…]`) they run into cut out. A mask inside a link's
 * address stays; an address a mask ran into is read again on its own.
 */
function offLinkSyntax(
  text: string,
  spans: ScreenMaskSpan[],
  tails: readonly Tail[],
  detect: MarkdownDetector,
): ScreenMaskSpan[] {
  if (tails.length === 0) return spans;
  const out: ScreenMaskSpan[] = [];
  let first = 0;
  for (const span of spans) {
    while (first < tails.length && tails[first]!.end <= span.start) first += 1;
    const crossed: Tail[] = [];
    for (let index = first; index < tails.length && tails[index]!.start < span.end; index++) {
      const tail = tails[index]!;
      if (!(tail.start + 2 <= span.start && span.end < tail.end)) crossed.push(tail);
    }
    if (crossed.length === 0) {
      out.push(span);
      continue;
    }
    let from = span.start;
    for (const tail of crossed) {
      if (tail.start > from) out.push({ start: from, end: tail.start, keep: 0, kind: 'value' });
      const addressStart = tail.start + 2;
      for (const inner of detect(text.slice(addressStart, tail.end - 1))) {
        out.push({ ...inner, start: inner.start + addressStart, end: inner.end + addressStart });
      }
      from = Math.max(from, tail.end);
    }
    if (from < span.end) out.push({ start: from, end: span.end, keep: 0, kind: 'value' });
  }
  return mergeScreenSpans(out);
}

/**
 * `markup::link_tails`: each link's `](address)` or `][reference]`, from its `]` to its closing bracket, on one line
 * with nesting counted. Linear: an opening bracket left before a search gave up is not searched again.
 */
function linkTails(text: string): Tail[] {
  const tails: Tail[] = [];
  const unclosed = [0, 0];
  let at = 0;
  for (;;) {
    const closeAt = text.indexOf(']', at);
    if (closeAt < 0) break;
    at = closeAt + 1;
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

/** `markup::drawn_text`: `text` as drawn, and the source index of each drawn character; `null` when nothing was taken out. */
function drawnText(
  text: string,
  tails: readonly Tail[],
  keepCodeSpans: boolean,
): { drawn: string; sourceAt: number[] } | null {
  const drawn: string[] = [];
  const sourceAt: number[] = [];
  let changed = false;
  let tail = 0;
  let at = 0;
  while (at < text.length) {
    while (tail < tails.length && tails[tail]!.end <= at) tail += 1;
    if (tail < tails.length && tails[tail]!.start === at) {
      changed = true;
      at = tails[tail]!.end;
      continue;
    }
    const c = text[at]!;
    if (c === '*' || c === '~' || c === '_' || (c === '`' && !keepCodeSpans)) {
      let runEnd = at;
      while (text[runEnd] === c) runEnd += 1;
      // `snake_case` keeps its underscores: inside a word `_` is not emphasis.
      if (c === '_' && isAsciiAlnum(text[at - 1]) && isAsciiAlnum(text[runEnd])) {
        for (let index = at; index < runEnd; index++) {
          drawn.push(c);
          sourceAt.push(index);
        }
      } else {
        changed = true;
      }
      at = runEnd;
    } else if (c === '\\' && isAsciiPunctuation(text[at + 1])) {
      changed = true;
      drawn.push(text[at + 1]!);
      sourceAt.push(at + 1);
      at += 2;
    } else if (c === '[' || c === ']') {
      changed = true;
      at += 1;
    } else {
      drawn.push(c);
      sourceAt.push(at);
      at += 1;
    }
  }
  return changed ? { drawn: drawn.join(''), sourceAt } : null;
}

/**
 * Chat Markdown as a reader sees it, for a spoken label: `drawn_text` without code spans' backticks (emphasis, escapes,
 * link brackets and addresses taken out). Linear.
 */
export function drawnMarkdown(text: string): string {
  return drawnText(text, linkTails(text), false)?.drawn ?? text;
}

/**
 * A chat message's text as its spoken label reads (cut to 2,000 characters): in Broadcast mode masked as Markdown
 * (`markdownSpans`, so a value the markup splits is found whole) and then drawn without its markup. The masked `View`
 * masks the label once more with the drawn-text rules (home folders, short usernames).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: labels read from the raw Markdown kept values the markup split (Astra seventeenth
 * and eighteenth checks), and the first stripper's backtracking regexes took 285 ms on 32,000 `[`. Both passes are the
 * desktop's linear `markup.rs` rules.
 */
export function spokenMessageText(markdown: string, broadcastMode: boolean): string {
  return (broadcastMode ? drawnMarkdown(drawnMaskState().markdown(markdown)) : markdown).slice(0, 2000);
}
