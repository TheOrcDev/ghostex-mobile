/**
 * Finding what to mask in Markdown: its structure first, by a CommonMark/GFM parser, then the detector on the text as
 * drawn, each mask mapped back to the source characters it was drawn from. The desktop's `screen_mask/markup.rs`
 * (maddada/Ghostex#1771), ported rule for rule so the phone and the desktop read chat Markdown the same way. Offsets are
 * UTF-16 indexes.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a hand-written Markdown reader took drawn text for markup (`[bash]`,
 * `[INFO][alice@example.com]`, `[2001:db8::1]:54321` and `_alice` lost their brackets or underscore and were not found),
 * so the structure comes from micromark (`mdast-util-from-markdown` with GFM), whose Rust port markdown-rs the desktop
 * reads chat with: a reference link only where its definition exists, emphasis only where CommonMark sees it, escapes
 * and entities resolved. The text is read three ways: with each code span or block marked at its ends (`CODE_OPEN`,
 * `CODE_CLOSE`) and links and emphasis joined, for everything; with code joined too, for tokens only, so
 * `` 10.20.`30`.40 `` is found; and with every inline structure apart, for tokens only, so `prod-db[1](…)` is found
 * before its link's label. Every drawn character keeps the source it came from (an escape its two characters, an entity
 * its whole reference, also one that draws two characters, `&fjlig;`, a line ending its `\r\n` or `\r`; an indented
 * block has no fence). Every source character no drawn character comes from (a fence's info line, a link's address, a
 * reference's identifier, a definition, an image, a footnote's label) is read on its own; an explicit `<…>` link's
 * address is read whole; and every label of a reference identifier is masked alike, each identifier differently. Each
 * mask covers only the source characters it spans, never markup, and a value never crosses a code span's, block's or
 * link's end. Last, every mask is clipped to one shell word (src/broadcast/shellWords.ts).
 *
 * CDXC:ScreenshotMode 2026-12-17 DECISION: the phone's own chat parser (`chat/native/transcript/markdown/parse.ts`) is not
 * CommonMark, so where it draws differently the result must over-hide, never show (coordinator, 2026-12-17): on screen,
 * every string it draws also goes through the plain detector (src/broadcast/reactNative.tsx), so a mismatch can only add
 * dots.
 * SEE-ALSO: src/broadcast/screenSpans.ts (`detect.rs`), src/broadcast/drawnMask.ts and src/broadcast/reactNative.tsx
 * (the on-screen, label and Add to Chat paths use these rules).
 */

import type { Nodes, PhrasingContent } from 'mdast';
import { fromMarkdown, type Extension } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

import { cjkEmphasis } from './cjkEmphasis';
import { CODE_CLOSE, CODE_OPEN, drawnMaskState } from './drawnRegistry';
import { isWhitespace, linkSpans, mergeScreenSpans, type ScreenMaskSpan } from './screenSpans';
import { shellWords, type CodeRange, type ReRead } from './shellWords';

/**
 * The two detector reads: `detect::reading_spans` with values (unmerged and unclipped, `runnable` the ranges of `text` a
 * shell runs) and `detect::token_spans`.
 */
export type MarkdownDetector = {
  readonly reading: ReRead;
  readonly tokens: (text: string) => ScreenMaskSpan[];
};

/** Whether a fence's language (`lang`, its info line's first word) is text a shell may run: a shell, untagged or plain text. */
export function runnableLanguage(lang: string | null | undefined): boolean {
  const language = (lang ?? '').trim().toLowerCase();
  return RUNNABLE_LANGUAGES.has(language);
}

const RUNNABLE_LANGUAGES = new Set([
  'bash',
  'sh',
  'zsh',
  'shell',
  'console',
  'shellsession',
  'shell-session',
  'terminal',
  '',
  'text',
  'txt',
  'plain',
]);

const MICROMARK_EXTENSIONS = [gfm()];
/**
 * CDXC:ScreenshotMode 2026-12-17 WHY: `mdast-util-gfm`'s autolink transform re-finds bare links in text after the parse
 * and builds their nodes, and the text around them, without source positions, so `[https://a.org/?token=…` was drawn as
 * nothing and its value shown (TS-vs-Rust agreement check). A bare link draws exactly its own text, so reading it as text
 * draws the same; links micromark itself tokenizes keep their positions.
 */
const MDAST_EXTENSIONS: Extension[] = gfmFromMarkdown().map(({ transforms: _transforms, ...extension }) => extension);

/** The source of a drawn character that has none (a break or a code span's end the reading adds). */
const NO_SOURCE = -1;

/**
 * `markup::command_spans`: what to mask in a shell command drawn on its own (a shell card's or a tool's command): read as
 * text a shell runs, then held to one shell word per mask.
 */
export function commandSpans(text: string, reading: ReRead): ScreenMaskSpan[] {
  if (text.length === 0) return [];
  const clamp = (at: number) => Math.min(Math.max(at, 1), text.length + 1) - 1;
  const spans: ScreenMaskSpan[] = [];
  for (const span of reading(CODE_OPEN + text + CODE_CLOSE, [{ start: 1, end: text.length + 1 }])) {
    const start = clamp(span.start);
    const end = clamp(span.end);
    if (start < end) spans.push({ ...span, start, end });
  }
  return shellWords(text, [{ start: 0, end: text.length, inline: false, runnable: true }], spans, reading);
}

/** `markup::markdown_spans`: what to mask in `text` read as Markdown. */
export function markdownSpans(text: string, detect: MarkdownDetector): ScreenMaskSpan[] {
  if (text.length === 0) return [];
  const drawn = drawnOf(text);
  const boundaries = drawn.boundaries();
  const values = drawn.reading('values');
  let spans: ScreenMaskSpan[] = [];
  if (values.text === text) {
    spans = detect.reading(text, []);
  } else {
    for (const span of detect.reading(values.text, values.runnable)) layOver(values, span, spans, boundaries);
    if (drawn.inlineStructure) {
      for (const reading of ['joined', 'apart'] as const) {
        const tokens = drawn.reading(reading);
        for (const span of detect.tokens(tokens.text)) layOver(tokens, span, spans, boundaries);
      }
    }
  }
  // Every source character no drawn character comes from, read on its own: a fence's info line, a link's address, a
  // reference's identifier, a definition, an image, a footnote's label.
  const covered = new Uint8Array(text.length);
  for (let index = 0; index < drawn.atStart.length; index++) {
    const start = drawn.atStart[index]!;
    if (start !== NO_SOURCE) covered.fill(1, start, drawn.atEnd[index]!);
  }
  let at = 0;
  while (at < text.length) {
    if (covered[at] === 1) {
      at += 1;
      continue;
    }
    let end = at;
    while (end < text.length && covered[end] === 0) end += 1;
    const run = text.slice(at, end);
    if (!isBlank(run)) {
      for (const inner of detect.reading(run, []))
        spans.push({ ...inner, start: inner.start + at, end: inner.end + at });
    }
    at = end;
  }
  // An explicit link (`<https://…>`) runs to its `>`, wide punctuation included.
  for (const address of drawn.autolinks) {
    for (const inner of linkSpans(text.slice(address.start, address.end))) {
      spans.push({ ...inner, start: inner.start + address.start, end: inner.end + address.start });
    }
  }
  // A run link's plain label is runnable code too (never overlapping a code span: a label holding one is read through
  // it).
  const code = [...drawn.code, ...drawn.runLabels].sort((a, b) => a.start - b.start);
  return referenceGroups(text, drawn.labels, shellWords(text, code, spans, detect.reading));
}

/**
 * `markup::reference_groups`: the labels of references and definitions, masked by identifier: when a mask touches any
 * label of an identifier (a reference's `[abc123]`, `][abc123]` or a definition's `[abc123]:`), every label of that
 * identifier is masked whole with that identifier's own mask (`reference${group}`).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: masking a reference's label broke its link (its definition no longer matched);
 * copying the masks onto same-text definitions then missed `[ABC123]:` (identifiers match without case), left
 * `[docs][abc123]` unmasked and broken, and made two masked identifiers draw alike so both links opened the first target
 * (desktop reviews). Masking every label of an identifier the same way, and each identifier differently, keeps every
 * reference resolving to its own definition.
 */
function referenceGroups(text: string, labels: readonly Label[], spans: ScreenMaskSpan[]): ScreenMaskSpan[] {
  if (labels.length === 0 || spans.length === 0) return spans;
  const touched = (range: Range) => {
    const first = partitionPoint(spans.length, (at) => spans[at]!.end <= range.start);
    return first < spans.length && spans[first]!.start < Math.max(range.end, range.start + 1);
  };
  const members = new Map<string, Range[]>();
  for (const label of labels) {
    const list = members.get(label.identifier);
    if (list === undefined) members.set(label.identifier, [label.range]);
    else list.push(label.range);
  }
  const covers: { range: Range; group: number }[] = [];
  let group = 0;
  for (const ranges of members.values()) {
    if (!ranges.some(touched)) continue;
    for (const range of ranges) if (range.end > range.start && range.end <= text.length) covers.push({ range, group });
    group = Math.min(group + 1, 0xffffffff);
  }
  if (covers.length === 0) return spans;
  covers.sort((a, b) => a.range.start - b.range.start);
  const inside = (span: ScreenMaskSpan) => {
    const after = partitionPoint(covers.length, (at) => covers[at]!.range.start <= span.start);
    return after > 0 && span.end <= covers[after - 1]!.range.end;
  };
  return mergeScreenSpans([
    ...spans.filter((span) => !inside(span)),
    ...covers.map(({ range, group: g }): ScreenMaskSpan => ({
      start: range.start,
      end: range.end,
      keep: 0,
      kind: `reference${g}`,
    })),
  ]);
}

/** The first index in `0..length` where `before` turns false (it is true, then false). */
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

/** Whether `text` is empty or only whitespace (`str::trim().is_empty()`). */
function isBlank(text: string): boolean {
  for (const c of text) if (!isWhitespace(c)) return false;
  return true;
}

/** Chat Markdown as a reader sees it, for a spoken label: the drawn text with code joined to the text around it. */
export function drawnMarkdown(text: string): string {
  if (text.length === 0) return text;
  return drawnOf(text).reading('joined').text;
}

/** How much of a message its spoken label reads: twice what it keeps, so a value at the cut is read with what follows. */
const LABEL_KEEPS = 2000;
const LABEL_READS = 4000;
const LABELS_KEPT = 500;
const labels = new WeakMap<object, Map<string, string>>();

/**
 * A chat message's text as its spoken label reads (cut to 2,000 characters): in Broadcast mode masked as Markdown
 * (`markdownSpans`) and then drawn without its markup. The masked `View` masks the label once more with the drawn-text
 * rules (home folders, short usernames).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: labels read from the raw Markdown kept values the markup split (Astra seventeenth
 * and eighteenth checks). Every row draws its label on each render, and micromark takes time that grows faster than the
 * text on some input (5.6 s for 98,000 characters of `](`), so a label reads only the first 4,000 characters and is
 * kept per mask state.
 */
export function spokenMessageText(markdown: string, broadcastMode: boolean): string {
  if (!broadcastMode) return markdown.slice(0, LABEL_KEEPS);
  const mask = drawnMaskState();
  let kept = labels.get(mask);
  if (kept === undefined) labels.set(mask, (kept = new Map()));
  const read = markdown.slice(0, LABEL_READS);
  const hit = kept.get(read);
  if (hit !== undefined) return hit;
  const spoken = drawnMarkdown(mask.markdown(read)).slice(0, LABEL_KEEPS);
  kept.set(read, spoken);
  if (kept.size > LABELS_KEPT) kept.delete(kept.keys().next().value as string);
  return spoken;
}

type Range = { readonly start: number; readonly end: number };

/** A reference's or definition's label, with the identifier it matches by. */
type Label = { readonly identifier: string; readonly range: Range };

/** How the structure between two pieces of drawn text is read. */
type Reading = 'values' | 'joined' | 'apart';

/** Inline markup, a code span's or block's ends, or a block ending and another starting. */
type Gap = 'inline' | 'codeOpen' | 'codeClose' | 'block';

/** Drawn characters (a range of `Drawn.chars`) or the structure between them. */
type Item = Range | Gap;

/**
 * One reading: its text, the source range of each of its characters (`NO_SOURCE` for none) and, read with code marked,
 * where runnable code sits in it (between its markers).
 */
type Read = {
  readonly text: string;
  readonly atStart: Int32Array;
  readonly atEnd: Int32Array;
  readonly runnable: Range[];
};

type Drawn = {
  readonly inlineStructure: boolean;
  /** The source range of every drawn character, `NO_SOURCE` for none (`Drawn::at`). */
  readonly atStart: readonly number[];
  readonly atEnd: readonly number[];
  /** Each reference's label or identifier and each definition's label, inside its brackets, with its identifier. */
  readonly labels: readonly Label[];
  /** Each explicit link's address (`<https://…>`), inside its brackets. */
  readonly autolinks: readonly Range[];
  /** Each code span's or block's content in the source, whether it is a code span, and whether a shell may run it. */
  readonly code: readonly CodeRange[];
  /**
   * The label of each run-command link written as plain text (`[curl …](ghostex-run:…)`): what Run in terminal executes,
   * read as runnable code like a code span.
   */
  readonly runLabels: readonly CodeRange[];
  reading(reading: Reading): Read;
  /**
   * Where code spans and blocks start and end, and where links end (and a run link starts), in order.
   *
   * CDXC:ScreenshotMode 2026-12-19 WHY: a value cut at a link's start drew the link's label as written right after it
   * (`Password: abc123[def456](https://…)xyz` drew `def456`, which main hid; CodeRabbit review of maddada/Ghostex#1771).
   * A value runs on into a link's label as drawn, and still ends at the link's end and at code; a run link's label is a
   * command, so the value never runs into it.
   */
  boundaries(): number[];
};

/** `markup::Drawn`: the text the chat draws from a Markdown source, in pieces with the structure between them. */
function drawnOf(source: string): Drawn {
  const chars: string[] = [];
  const atStart: number[] = [];
  const atEnd: number[] = [];
  const items: Item[] = [];
  const labels: Label[] = [];
  const autolinks: Range[] = [];
  const code: CodeRange[] = [];
  const runLabels: CodeRange[] = [];
  /** Each link's source. */
  const links: Range[] = [];
  /** Where the last drawn piece's source ends. */
  let lastEnd = 0;
  /** A block ended since the last drawn piece. */
  let block = false;
  let inlineStructure = false;

  const pushText = (piece: Aligned) => {
    const from = chars.length;
    for (let index = 0; index < piece.chars.length; index++) {
      chars.push(piece.chars[index]!);
      atStart.push(piece.atStart[index]!);
      atEnd.push(piece.atEnd[index]!);
    }
    items.push({ start: from, end: chars.length });
  };

  /** The structure between the last drawn piece and source index `start`: kept whitespace, or markup. */
  const gapTo = (start: number) => {
    const gap = source.slice(lastEnd, start);
    if (gap.length > 0 && /^[ \t\n\f\r]*$/.test(gap)) {
      const piece: Aligned = { chars: [], atStart: [], atEnd: [] };
      for (let at = lastEnd; at < start; at++) {
        piece.chars.push(source[at]!);
        piece.atStart.push(at);
        piece.atEnd.push(at + 1);
      }
      pushText(piece);
    } else if (block && items.length > 0) {
      items.push('block');
    } else if (gap.length > 0) {
      items.push('inline');
      inlineStructure = true;
    }
    block = false;
  };

  const drawText = (value: string, range: Range, escapes: boolean) => {
    const piece = align(source, range, value, escapes);
    const first = piece.atStart.find((at) => at !== NO_SOURCE) ?? range.start;
    gapTo(first);
    pushText(piece);
    lastEnd = range.end;
  };

  /** A code span or block: its text between `CODE_OPEN` and `CODE_CLOSE`, without its `opening` and `closing`. */
  const drawCode = (
    value: string,
    range: Range,
    opening: number,
    closing: number,
    inline: boolean,
    runnable: boolean,
  ) => {
    gapTo(range.start);
    items.push('codeOpen');
    inlineStructure = true;
    const contentStart = Math.min(range.start + opening, range.end);
    const content = { start: contentStart, end: Math.max(Math.max(range.end - closing, 0), contentStart) };
    code.push({ ...content, inline, runnable });
    pushText(align(source, content, value, false));
    items.push('codeClose');
    lastEnd = range.end;
  };

  /** Work left: a node to enter, or what to do once a node's children are walked. */
  const stack: (Nodes | (() => void))[] = [];
  const children = (node: Nodes) => {
    if (!('children' in node)) return;
    for (let index = node.children.length - 1; index >= 0; index--) stack.push(node.children[index]!);
  };

  // CDXC:ScreenshotMode 2026-12-17 WHY: a recursive walk overflowed the stack on deeply nested Markdown (49,000 `> `),
  // which micromark parses; the walk keeps its own stack, in the order `markup.rs` walks.
  const enter = (node: Nodes) => {
    const position = node.position;
    if (position?.start.offset === undefined || position.end.offset === undefined) return;
    const range = { start: position.start.offset, end: position.end.offset };
    switch (node.type) {
      case 'text':
        drawText(node.value, range, true);
        return;
      case 'html':
        drawText(node.value, range, false);
        return;
      case 'inlineCode': {
        let run = 0;
        while (range.start + run < range.end && source[range.start + run] === '`') run += 1;
        drawCode(node.value, range, run, run, true, true);
        return;
      }
      case 'code': {
        block = true;
        // A fenced block's content starts after its opening line (which ends in `\n`, `\r\n` or `\r`). An indented
        // block (`    ```sh`) has no fence: its content starts with what looks like one.
        const code = source.slice(range.start, range.end);
        let indent = 0;
        while (code[indent] === ' ') indent += 1;
        const body = code.slice(indent);
        const lineEnd = body.search(/[\n\r]/);
        const line = lineEnd < 0 ? body : body.slice(0, lineEnd);
        const fenced =
          indent <= 3 && (body.startsWith('```') || body.startsWith('~~~')) && !node.value.startsWith(line);
        let opening = 0;
        if (fenced) {
          const at = indent + line.length;
          opening = at + (code.startsWith('\r\n', at) ? 2 : at < code.length ? 1 : 0);
        }
        // A shell, untagged or plain-text fence is text a shell may run.
        drawCode(node.value, range, opening, 0, false, runnableLanguage(node.lang));
        block = true;
        return;
      }
      case 'break':
        gapTo(range.start);
        pushText({ chars: ['\n'], atStart: [range.start], atEnd: [range.end] });
        lastEnd = range.end;
        return;
      case 'linkReference': {
        links.push(range);
        const end = Math.max(labelEnd(node.children, range.start), range.start + 1);
        let label: Range | null = { start: range.start + 1, end };
        if (node.referenceType === 'full') {
          // `][identifier]` after the label.
          const found = source.slice(Math.min(end, range.end), range.end).indexOf(']');
          const close = end + found;
          label =
            found >= 0 && source[close + 1] === '[' && close + 2 < range.end
              ? { start: close + 2, end: range.end - 1 }
              : null;
        }
        if (label !== null) labels.push({ identifier: node.identifier, range: label });
        children(node);
        return;
      }
      case 'definition': {
        block = true;
        // The label: from the first `[` to the `]:` that ends it.
        const definition = source.slice(range.start, range.end);
        const open = definition.indexOf('[');
        const close = definition.indexOf(']:');
        if (open >= 0 && close >= 0 && open < close) {
          labels.push({
            identifier: node.identifier,
            range: { start: range.start + open + 1, end: range.start + close },
          });
        }
        return;
      }
      // Not drawn as text: read on their own source (`markdownSpans`).
      case 'imageReference': {
        // `![alt][identifier]`, `![alt][]`, `![alt]`: the label its definition matches.
        let label: Range | null = null;
        if (node.referenceType === 'full') {
          const open = source.slice(range.start, range.end).lastIndexOf('[');
          if (open >= 0) label = { start: range.start + open + 1, end: range.end - 1 };
        } else if (node.referenceType === 'collapsed') {
          label = { start: range.start + 2, end: Math.max(range.end - 3, 0) };
        } else {
          label = { start: range.start + 2, end: range.end - 1 };
        }
        if (label !== null && label.start <= label.end) labels.push({ identifier: node.identifier, range: label });
        return;
      }
      case 'image':
      case 'footnoteReference':
        return;
      case 'link': {
        links.push(range);
        const first = node.children[0]?.position?.start.offset;
        const last = node.children[node.children.length - 1]?.position?.end.offset;
        if (
          first !== undefined &&
          last !== undefined &&
          first < last &&
          (node.url.startsWith(RUN_COMMAND_HREF_PREFIX) || node.url.startsWith(SHAPE_COMMAND_HREF_PREFIX)) &&
          !node.children.some(holdsInlineCode)
        ) {
          runLabels.push({ start: first, end: last, inline: false, runnable: true });
        }
        if (source[range.start] === '<' && range.end - range.start >= 2) {
          autolinks.push({ start: range.start + 1, end: range.end - 1 });
        }
        children(node);
        return;
      }
      case 'emphasis':
      case 'strong':
      case 'delete':
        children(node);
        return;
      default:
        block = true;
        stack.push(() => {
          block = true;
        });
        children(node);
    }
  };

  stack.push(
    fromMarkdown(source, {
      extensions: [...MICROMARK_EXTENSIONS, cjkEmphasis(source)],
      mdastExtensions: MDAST_EXTENSIONS,
    })
  );
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (typeof next === 'function') next();
    else enter(next);
  }

  return {
    inlineStructure,
    atStart,
    atEnd,
    labels,
    autolinks,
    code,
    runLabels,
    boundaries() {
      const runStarts = runLabels.map((label) => label.start).sort((a, b) => a - b);
      const at: number[] = [];
      for (const range of code) at.push(range.start, range.end);
      for (const link of links) {
        const label = partitionPoint(runStarts.length, (index) => runStarts[index]! <= link.start);
        if (label < runStarts.length && runStarts[label]! < link.end) at.push(link.start);
        at.push(link.end);
      }
      at.sort((a, b) => a - b);
      return at.filter((value, index) => index === 0 || value !== at[index - 1]);
    },
    reading(reading) {
      const out: string[] = [];
      const start: number[] = [];
      const end: number[] = [];
      const runnable: Range[] = [];
      let codeIndex = 0;
      let opened = 0;
      for (const item of items) {
        if (reading === 'values') {
          if (item === 'codeOpen') {
            opened = out.length + 1;
          } else if (item === 'codeClose') {
            if (code[codeIndex]?.runnable === true) runnable.push({ start: opened, end: out.length });
            codeIndex += 1;
          }
        }
        let gap: string;
        if (typeof item !== 'string') {
          for (let index = item.start; index < item.end; index++) {
            out.push(chars[index]!);
            start.push(atStart[index]!);
            end.push(atEnd[index]!);
          }
          continue;
        } else if (item === 'block') gap = '\n';
        else if (item === 'codeOpen' && reading === 'values') gap = CODE_OPEN;
        else if (item === 'codeClose' && reading === 'values') gap = CODE_CLOSE;
        else if (reading === 'apart') gap = ' ';
        else continue;
        out.push(gap);
        start.push(NO_SOURCE);
        end.push(NO_SOURCE);
      }
      return { text: out.join(''), atStart: Int32Array.from(start), atEnd: Int32Array.from(end), runnable };
    },
  };
}

/** The href prefixes of a run-command link (gx-chat-core `transcript::run_command`). */
const RUN_COMMAND_HREF_PREFIX = 'ghostex-run:';
const SHAPE_COMMAND_HREF_PREFIX = 'ghostex-run-shape:';

/** `markup::holds_inline_code`: whether `node` is or holds a code span. */
function holdsInlineCode(node: Nodes): boolean {
  // Walked with its own stack, as the reading's walk is: emphasis can nest deeply.
  const stack: Nodes[] = [node];
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (next.type === 'inlineCode') return true;
    if ('children' in next) stack.push(...(next.children as Nodes[]));
  }
  return false;
}

/** `markup::label_end`: where a link's label ends in the source: after its last child, or right after its `[`. */
function labelEnd(children: readonly PhrasingContent[], start: number): number {
  return children[children.length - 1]?.position?.end.offset ?? start + 1;
}

/** Drawn characters (UTF-16 units) with the source range of each. */
type Aligned = { chars: string[]; atStart: number[]; atEnd: number[] };

/**
 * `markup::align`: `value`, the text the parser drew from `range` of `source`, with the source range of each of its
 * characters. Characters the drawn text leaves out (a container's `>` or indentation, a code span's stripped space) are
 * stepped over; with `escapes`, a backslash escape is drawn from its two characters (keeping the backslash before a
 * quote, the shell's escape in a value) and an entity from its whole reference. A character not found in its range has
 * no source and is never masked.
 */
function align(source: string, range: Range, value: string, escapes: boolean): Aligned {
  const out: Aligned = { chars: [], atStart: [], atEnd: [] };
  const push = (unit: string, start: number, end: number) => {
    out.chars.push(unit);
    out.atStart.push(start);
    out.atEnd.push(end);
  };
  const end = Math.min(range.end, source.length);
  let cursor = range.start;
  let index = 0;
  // Units of `value` already drawn by an entity that decoded to more than one character.
  let skip = 0;
  while (index < value.length) {
    const point = value.codePointAt(index)!;
    const encoded = String.fromCodePoint(point);
    if (skip > 0) {
      skip -= encoded.length;
      index += encoded.length;
      continue;
    }
    for (;;) {
      if (cursor >= end) {
        for (let i = 0; i < encoded.length; i++) push(encoded[i]!, NO_SOURCE, NO_SOURCE);
        break;
      }
      // An entity draws what it decodes to, one character or two (`&fjlig;` draws `fj`); `&amp;` draws `&`, which also
      // starts the reference itself.
      if (escapes && source[cursor] === '&') {
        const len = entityLength(source, cursor, end);
        const reference = len === null ? '' : source.slice(cursor, cursor + len);
        const decoded = len === null || value.startsWith(reference, index) ? null : decodeEntity(reference);
        if (len !== null && decoded !== null && value.startsWith(decoded, index)) {
          push(decoded[0]!, cursor, cursor + len);
          for (let i = 1; i < decoded.length; i++) push(decoded[i]!, cursor + len, cursor + len);
          cursor += len;
          skip = decoded.length - encoded.length;
          break;
        }
      }
      // A line ending is drawn as `\n` whatever the source wrote (`\r\n`, `\r`).
      if (encoded === '\n' && source[cursor] === '\r') {
        const len = cursor + 1 < end && source[cursor + 1] === '\n' ? 2 : 1;
        push('\n', cursor, cursor + len);
        cursor += len;
        break;
      }
      if (cursor + encoded.length <= end && source.startsWith(encoded, cursor)) {
        for (let i = 0; i < encoded.length; i++) push(encoded[i]!, cursor + i, cursor + i + 1);
        cursor += encoded.length;
        break;
      }
      // A code span draws a line ending as a space.
      if (encoded === ' ' && (source[cursor] === '\n' || source[cursor] === '\r')) {
        const len = cursor + 1 < end && source[cursor] === '\r' && source[cursor + 1] === '\n' ? 2 : 1;
        push(' ', cursor, cursor + len);
        cursor += len;
        break;
      }
      // Only ASCII punctuation is escaped.
      if (escapes && point < 0x80 && source[cursor] === '\\' && cursor + 1 < end && source[cursor + 1] === encoded) {
        if (encoded === '"' || encoded === "'") {
          push('\\', cursor, cursor + 1);
          push(encoded, cursor + 1, cursor + 2);
        } else {
          push(encoded, cursor, cursor + 2);
        }
        cursor += 2;
        break;
      }
      cursor += 1;
    }
    index += encoded.length;
  }
  return out;
}

const isAsciiAlnum = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9]$/.test(c);

/** Decoded references, kept: a reply full of `&amp;` would parse each one again. */
const decodedEntities = new Map<string, string | null>();

/** `markup::decode_entity`: what the character reference `reference` draws, read by the same parser; `null` for none. */
function decodeEntity(reference: string): string | null {
  const kept = decodedEntities.get(reference);
  if (kept !== undefined) return kept;
  const paragraph = fromMarkdown(reference).children[0];
  const text = paragraph?.type === 'paragraph' && paragraph.children.length === 1 ? paragraph.children[0]! : null;
  const decoded = text?.type === 'text' && text.value !== reference ? text.value : null;
  if (decodedEntities.size >= 512) decodedEntities.clear();
  decodedEntities.set(reference, decoded);
  return decoded;
}

/** `markup::entity_len`: the length of the character reference at `at` (`&amp;`, `&#38;`, `&#x26;`). */
function entityLength(source: string, at: number, end: number): number | null {
  let skip = 0;
  if (at + 1 < end && source[at + 1] === '#')
    skip = at + 2 < end && (source[at + 2] === 'x' || source[at + 2] === 'X') ? 2 : 1;
  const digits = at + 1 + skip;
  let len = 0;
  while (len < 32 && digits + len < end && isAsciiAlnum(source[digits + len])) len += 1;
  return len > 0 && digits + len < end && source[digits + len] === ';' ? 1 + skip + len + 1 : null;
}

/** `markup::quoted`: whether `start..end` of `drawn` is the whole content of a quote (`"…"`, `'…'`, `“…”`). */
function quoted(drawn: string, start: number, end: number): boolean {
  if (start === 0 || end <= start) return false;
  const before = drawn[start - 1];
  const after = drawn[end];
  return (
    (before === '"' && after === '"') ||
    (before === "'" && after === "'") ||
    (before === '\u201c' && after === '\u201d')
  );
}

/** `markup::lay_over`: a mask found on a reading, laid over the source characters its drawn characters come from. */
function layOver(read: Read, span: ScreenMaskSpan, spans: ScreenMaskSpan[], boundaries: readonly number[]): void {
  // Each piece: its source range and where its drawn characters start.
  const pieces: [number, number, number][] = [];
  for (let index = span.start; index < span.end; index++) {
    const start = read.atStart[index]!;
    if (start === NO_SOURCE) continue;
    const last = pieces[pieces.length - 1];
    if (last !== undefined && last[1] === start) last[1] = Math.max(last[1], read.atEnd[index]!);
    else pieces.push([start, read.atEnd[index]!, index]);
  }
  // A value never crosses the boundary of a code span or block or of a link: read with code and links joined, a link's
  // query value ran on past a code span's or link's end (`` `https://a.org/?token=abc123`;next ``,
  // `<https://a.org/?token=abc123>;next`). Tokens split by markup (`` 10.20.`30`.40 ``) are masked whole. A value that is
  // a whole quote's content ends at that quote, so markup inside it (`` Password: "correct `horse` battery staple" ``, a
  // link in it) cuts nothing.
  if (span.kind === 'value' && !quoted(read.text, span.start, span.end)) {
    const crosses = (from: number, to: number) => {
      let low = 0;
      let high = boundaries.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (boundaries[middle]! < from) low = middle + 1;
        else high = middle;
      }
      return low < boundaries.length && boundaries[low]! <= to;
    };
    for (let index = 0; index + 1 < pieces.length; index++) {
      if (crosses(pieces[index]![1], pieces[index + 1]![0])) {
        pieces.length = index + 1;
        break;
      }
    }
  }
  if (pieces.length === 1) {
    const [start, end] = pieces[0]!;
    // One run: the kept prefix (`sk-ant-`) is the same characters in the source when nothing in it was an escape or an
    // entity.
    const keep = end - start === span.end - span.start ? span.keep : 0;
    spans.push({ ...span, start, end, keep });
    return;
  }
  // A value cut by markup is drawn as plain masks, so no piece reads as its kind. The sentence punctuation after a link
  // or a code span is not part of it.
  const last = pieces[pieces.length - 1];
  if (last !== undefined) {
    let punctuation = true;
    for (let index = last[2]; index < span.end; index++) {
      if (read.atStart[index] === NO_SOURCE) continue;
      if (!'.,:;!?'.includes(read.text[index]!)) {
        punctuation = false;
        break;
      }
    }
    if (punctuation) pieces.pop();
  }
  // A private key, a saved value or a home folder keeps its kind: it matches exact text, and the word rule (`shellWords`) does not cut
  // it.
  const kind = span.kind === 'privateKey' || span.kind === 'known' || span.kind === 'homeFolder' ? span.kind : 'value';
  for (const [start, end] of pieces) spans.push({ start, end, keep: 0, kind });
}
