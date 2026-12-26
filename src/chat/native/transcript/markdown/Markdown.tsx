/**
 * Draws one message body: the blocks `parse.ts` reads out of the core's marked Markdown, in the
 * React chat's prose styles (packages/core-ui/styles/chat.css, `.ghostex-chat-markdown`), the way
 * desktop's `rich_markdown.rs`, `markdown_style.rs`, `markdown_links.rs` and `code_block.rs` lay
 * them out. Links and file references dispatch `openMarkdownLink`, the action desktop sends.
 */

import * as Clipboard from 'expo-clipboard';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
// CDXC:ScreenshotMode 2026-12-17 WHY: the transcript draws through the masked `Text` too, although the chat core already
// masked its Markdown: the core masks the source, where `**` splits a value (`**Password:** abc123`, `10.20.**30**.40`),
// and the masked `Text` reads the drawn runs as one string (Astra sixteenth check).
import { Pressable, Text, View, type TextProps, type TextStyle } from 'react-native';

import { CODE_BLOCK, CODE_SPAN, commandText, RUNNABLE_CODE } from '../../../../broadcast/drawnRegistry';
import { runnableLanguage } from '../../../../broadcast/markup';

import { NestedHorizontalScroll, NestedVerticalScroll } from '../../../../components/common/HorizontalSwipe';

import { openChatTablePreview, tableChatText, tableCsv } from '../../cards';
import { MenuSheet, type MenuRow } from '../../composer/MenuSheet';
import { useChatViewSize } from '../../chatPlacement';
import { useIssueLinkBase, useTranscriptEnv } from '../context';
import { Glyph, type GlyphName } from '../icons';
import { arr, obj, str, type JsonRecord } from '../json';
import { CODE_SIZE, MONO_FONT, PROSE_LINE, PROSE_SIZE, type TranscriptTheme } from '../theme';
import { InlineImage, PictureStrip } from '../Images';
import { VisualBlock } from '../VisualBlock';
import { QuestionForm } from '../QuestionForm';
import { InlineAnswers } from './InlineAnswers';
import { QUESTION_TAGS, type QuestionTagState } from '../OpenQuestions';
import { openTranscriptMenu } from '../transcriptMenuStore';
import { highlightText, useOwnFind, useRowFind, type RowFind } from '../searchHighlight';
import {
  isWasmScreenMaskUnsupported,
  screenMaskViaWasm,
  useWasmMaskEpoch,
  useWasmMaskedText,
  wasmMaskGeneration,
  wasmSpanReplacement,
  type WasmScreenMaskSpan,
} from '../../../../broadcast/wasmMask';
import { inlineText, isMetadataLine, parseMarkdown, type Block, type FenceHeader, type Inline } from './parse';
import { BlockLongPress } from './blockLongPress';
import { isRunCommandHref } from './runCommands';
import { fitTableColumns } from './tableLayout';
import { TablePicture } from './TablePicture';
import { DiagramBlock } from './DiagramBlock';
import { InlineMath, MathBlock } from './MathFormula';
import { RIGHT_TO_LEFT_TEXT, startsRightToLeft } from './textDirection';
import { MarkedSection, useMarkedEmoji, useMarkedStyle } from './MarkedSections';
import { SessionPill } from '../SessionPill';
import type { MentionTarget } from '../mentionedSession';
import { openQuestionReply, useQuestionReplyOwner } from '../QuestionReply';
import { chatTextSheet, scaledSize } from '../chatText';
import { steadyHold } from '../steadyHold';
import { BlockWithArrow, WordsWithArrow, type WordsArrow } from '../wordsArrow';

/** One `markdownReferences` entry; `record` is the whole entry (a `session` pill reads its logo and state). */
type Reference = { label: string; kind: string; state: string; title: string; record: JsonRecord };

type InlineContext = {
  theme: TranscriptTheme;
  references: Map<string, Reference>;
  openLink(href: string): void;
  /** A long press on a link: the transcript menu's reference rows (and a session pill's card, `mention`). */
  longPressLink: ((href: string, mention?: MentionTarget) => void) | undefined;
  /** Whether prose and code take the platform's own text selection (see `TranscriptMenu.tsx`). */
  selectable: boolean;
  wrapCode: boolean;
  /** Transcript search's word highlight for the row this text is in (`searchHighlight.tsx`). */
  find: RowFind | null;
  /** False in a prompt somebody sent: its pictures stay small thumbnails (`pictureRuns`). */
  strips: boolean;
  /** The heading colour (levels 1 to 5): the theme's `foreground` unless the row's lane sets one. */
  heading: string;
  /** Bold words' colour: the theme's `foreground`, or null to keep the running text's (a lane that sets its own headings). */
  strong: string | null;
  /** The inline code colour: the theme's `primary` unless the row's Text strength raises it. */
  inlineCode: string;
  /** A table's body text: the row's running text colour. */
  body: string;
  /** Where a `ghostex-issue:<n>` link goes, its number appended; null keeps it the `#<n>` text. */
  issueLinkBase: string | null;
  /** Real-text twins for copyable blocks paired by index from `realText` while Broadcast mode masks `text`; never drawn. */
  realPieces: WeakMap<Block, string> | null;
  /** Real fence header `href`s paired by code-block index from `realText`; never drawn. */
  realCodeHrefs: WeakMap<Block, string> | null;
  /** Real link addresses mapped by position from `realText` for Open, Copy URL, and pill lookup; never drawn. */
  realLinks: WeakMap<Inline, string> | null;
};

type BlockBuckets = {
  code: Extract<Block, { t: 'code' }>[];
  table: Extract<Block, { t: 'table' }>[];
  mermaid: Extract<Block, { t: 'mermaid' }>[];
  visual: Extract<Block, { t: 'visual' }>[];
  math: Extract<Block, { t: 'math' }>[];
  /** Each link written in the Markdown, once. */
  links: Extract<Inline, { t: 'link' }>[];
  /** A second parse of links already in `links` (a marked section's `rest`, `first` and `label`): mapped, not counted. */
  copies: Extract<Inline, { t: 'link' }>[];
};

type RealPairs = {
  blocks: WeakMap<Block, string>;
  codeHrefs: WeakMap<Block, string>;
  links: WeakMap<Inline, string>;
};

/** Whether `inlines` hold a code span, at any depth. */
function holdsCode(inlines: readonly Inline[]): boolean {
  const stack = [...inlines];
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    if (next.t === 'code') return true;
    if ('c' in next) stack.push(...next.c);
  }
  return false;
}

function collectLinks(inlines: readonly Inline[], out: Extract<Inline, { t: 'link' }>[]): void {
  for (const inline of inlines) {
    if (inline.t === 'link') {
      out.push(inline);
      collectLinks(inline.c, out);
    } else if (inline.t === 'strong' || inline.t === 'em' || inline.t === 'del') {
      collectLinks(inline.c, out);
    }
  }
}

function collectBlocks(blocks: readonly Block[], out: BlockBuckets): void {
  for (const block of blocks) {
    switch (block.t) {
      case 'p':
      case 'h':
        collectLinks(block.c, out.links);
        break;
      case 'code':
        out.code.push(block);
        break;
      case 'table':
        out.table.push(block);
        for (const cell of block.head) collectLinks(cell, out.links);
        for (const row of block.rows) for (const cell of row) collectLinks(cell, out.links);
        break;
      case 'mermaid':
        out.mermaid.push(block);
        break;
      case 'visual':
        out.visual.push(block);
        break;
      case 'math':
        out.math.push(block);
        break;
      case 'list':
        for (const item of block.items) collectBlocks(item.c, out);
        break;
      case 'quote':
      case 'alert':
        collectBlocks(block.c, out);
        break;
      case 'section': {
        /*
         * CDXC:ScreenshotMode 2026-12-19 WHY: `rest` and `first` parse lines `all` already holds, so their links were
         * counted twice although each source is written once, and the position mapping refused them (Astra
         * re-review). They are collected as copies: mapped like the link they repeat, never counted.
         */
        collectBlocks(block.all, out);
        const again: BlockBuckets = { ...out, links: out.copies };
        collectBlocks(block.rest, again);
        collectLinks(block.label, out.copies);
        collectBlocks(block.first, again);
        break;
      }
      default:
        break;
    }
  }
}

type MaskRange = {
  shownStart: number;
  shownEnd: number;
  realStart: number;
  realEnd: number;
};

/**
 * Rebuilds the `(shown, real)` mask table from `gx_screen_mask(..., { chat: true })` spans; returns
 * `null` unless `shown` is `real` with each span either masked or drawn as it is, every other
 * character equal (Rust's `masks_of` in `packages/gx-chat-core/src/transcript/real_selection.rs`).
 * A value drawn as it is where the twin holds it is no mask (text added to both after masking).
 */
function buildMaskRanges(shown: string, real: string, spans: readonly WasmScreenMaskSpan[]): MaskRange[] | null {
  const masks: MaskRange[] = [];
  let at = 0;
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor || span.end < span.start || span.end > real.length) return null;
    const plain = real.slice(cursor, span.start);
    if (!shown.startsWith(plain, at)) return null;
    at += plain.length;
    const secret = real.slice(span.start, span.end);
    const masked = wasmSpanReplacement(real, span);
    if (shown.startsWith(masked, at)) {
      masks.push({ shownStart: at, shownEnd: at + masked.length, realStart: span.start, realEnd: span.end });
      at += masked.length;
    } else if (shown.startsWith(secret, at)) {
      at += secret.length;
    } else {
      return null;
    }
    cursor = span.end;
  }
  return shown.slice(at) === real.slice(cursor) ? masks : null;
}

/** Maps a UTF-16 offset in `shown` back to its offset in `real`, or `null` if it falls inside a mask. */
function realAt(masks: readonly MaskRange[], at: number): number | null {
  let shift = 0;
  for (const mask of masks) {
    if (at <= mask.shownStart) break;
    if (at < mask.shownEnd) return null;
    shift += mask.realEnd - mask.realStart - (mask.shownEnd - mask.shownStart);
  }
  const mapped = at + shift;
  return mapped >= 0 ? mapped : null;
}

/**
 * Every place `source` (a link's Markdown as the inline parser saw it) sits in the whole `markdown`.
 * The block parser strips each quoted or indented line's `>` markers and indentation before the
 * inline parser runs, so a line break in `source` also matches the break plus what was stripped:
 * a link wrapped over `> ` lines is found where it is written.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: a link in a marked heading is also written in the section mark's metadata
 * (`label`, `labelMarkdown`, `plain`), so it was counted twice and refused (Astra re-review). Only text the parser
 * draws counts: a place on a metadata line (`isMetadataLine`) is not one.
 */
function sourceRanges(markdown: string, source: string): { start: number; end: number }[] {
  const pattern = new RegExp(
    source
      .split('\n')
      .map((line) => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\n[ \\t>]*'),
    'g',
  );
  const out: { start: number; end: number }[] = [];
  for (let match = pattern.exec(markdown); match !== null; match = pattern.exec(markdown)) {
    const lineStart = markdown.lastIndexOf('\n', match.index - 1) + 1;
    const lineEnd = markdown.indexOf('\n', lineStart);
    const line = markdown.slice(lineStart, lineEnd < 0 ? markdown.length : lineEnd).replace(/^[ \t>]*/, '');
    if (!isMetadataLine(line)) out.push({ start: match.index, end: match.index + match[0].length });
    pattern.lastIndex = match.index + 1;
  }
  return out;
}

/**
 * Maps each drawn link in `shownLinks` to its real address by source position (Rust's `real_link`
 * in `packages/gx-chat-core/src/transcript/real_selection.rs`): every place a drawn link's source
 * sits in `shownText` is mapped into `realText`, and the link of `realLinks` (the twin parsed whole)
 * whose source sits exactly there gives the address. A source written more than once that maps to
 * different real addresses, or a place no real link sits at, stays unmapped.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: the ninth-review version re-parsed the mapped piece of the
 * twin on its own, which lost links wrapped over quoted lines (tenth review); the twin is parsed
 * whole, as the desktop does. The phone's parser has no reference links (`[label][ref]` draws as
 * text), so there is nothing of theirs to map.
 * CDXC:ScreenshotMode 2026-12-19 WHY: a source written more often than it was parsed as a link (the
 * same text inside a code span or fence) makes its positions ambiguous (Astra review), so such a
 * source maps nothing on either side and its links open as drawn.
 */
function mapLinksByPosition(
  shownText: string,
  realText: string,
  shownLinks: readonly Extract<Inline, { t: 'link' }>[],
  shownCopies: readonly Extract<Inline, { t: 'link' }>[],
  realLinks: readonly Extract<Inline, { t: 'link' }>[],
  spans: readonly WasmScreenMaskSpan[] | undefined,
): WeakMap<Inline, string> {
  const out = new WeakMap<Inline, string>();
  if (shownLinks.length === 0 || spans === undefined) return out;
  const masks = buildMaskRanges(shownText, realText, spans);
  if (masks === null) return out;
  const linkCount = (links: readonly Extract<Inline, { t: 'link' }>[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const link of links) {
      if (typeof link.source === 'string' && link.source.length > 0) {
        counts.set(link.source, (counts.get(link.source) ?? 0) + 1);
      }
    }
    return counts;
  };
  const shownCounts = linkCount(shownLinks);
  const twins = new Map<string, string>();
  for (const [source, count] of linkCount(realLinks)) {
    const ranges = sourceRanges(realText, source);
    if (ranges.length !== count) continue;
    const href = realLinks.find((link) => link.source === source)!.href;
    for (const range of ranges) twins.set(`${range.start}:${range.end}`, href);
  }
  // Each link resolves from its own source, so two links whose addresses differ only in a masked value
  // (`?token=abc` and `?token=xyz`, both drawn `?token=••••••••`) each open their own (CodeRabbit review).
  const bySource = new Map<string, Extract<Inline, { t: 'link' }>[]>();
  for (const link of [...shownLinks, ...shownCopies]) {
    if (typeof link.source !== 'string' || link.source.length === 0) continue;
    const list = bySource.get(link.source);
    if (list !== undefined) list.push(link);
    else bySource.set(link.source, [link]);
  }
  for (const [source, group] of bySource) {
    const ranges = sourceRanges(shownText, source);
    if (ranges.length === 0 || ranges.length !== shownCounts.get(source)) continue;
    let resolved: string | null = null;
    let unsure = false;
    for (const range of ranges) {
      const start = realAt(masks, range.start);
      const end = realAt(masks, range.end);
      const twin = start === null || end === null ? undefined : twins.get(`${start}:${end}`);
      if (twin === undefined || (resolved !== null && resolved !== twin)) {
        unsure = true;
        break;
      }
      resolved = twin;
    }
    if (unsure || resolved === null) continue;
    for (const link of group) if (resolved !== link.href) out.set(link, resolved);
  }
  return out;
}

/**
 * Pairs each copyable block (code, table, diagram, visual, math) in `shown` with the item at the same index
 * in `real` (parsed with the same `parseMarkdown`), and maps inline links by position against
 * `realText` using `chat`-mode `screenMask` spans.
 */
function pairRealPieces(
  shownText: string,
  realText: string,
  shown: readonly Block[],
  real: readonly Block[],
  spans: readonly WasmScreenMaskSpan[] | undefined,
): RealPairs {
  const shownBuckets: BlockBuckets = { code: [], table: [], mermaid: [], visual: [], math: [], links: [], copies: [] };
  const realBuckets: BlockBuckets = { code: [], table: [], mermaid: [], visual: [], math: [], links: [], copies: [] };
  collectBlocks(shown, shownBuckets);
  collectBlocks(real, realBuckets);
  const blocks = new WeakMap<Block, string>();
  const codeHrefs = new WeakMap<Block, string>();
  if (shownBuckets.code.length === realBuckets.code.length) {
    shownBuckets.code.forEach((block, index) => {
      const realBlock = realBuckets.code[index]!;
      blocks.set(block, realBlock.text);
      if (realBlock.header?.href !== undefined) codeHrefs.set(block, realBlock.header.href);
    });
  }
  if (shownBuckets.table.length === realBuckets.table.length) {
    shownBuckets.table.forEach((block, index) => blocks.set(block, realBuckets.table[index]!.source));
  }
  if (shownBuckets.mermaid.length === realBuckets.mermaid.length) {
    shownBuckets.mermaid.forEach((block, index) => blocks.set(block, realBuckets.mermaid[index]!.source));
  }
  if (shownBuckets.visual.length === realBuckets.visual.length) {
    shownBuckets.visual.forEach((block, index) => blocks.set(block, realBuckets.visual[index]!.source));
  }
  if (shownBuckets.math.length === realBuckets.math.length) {
    shownBuckets.math.forEach((block, index) => blocks.set(block, realBuckets.math[index]!.latex));
  }
  const links = mapLinksByPosition(
    shownText,
    realText,
    shownBuckets.links,
    shownBuckets.copies,
    realBuckets.links,
    spans,
  );
  return { blocks, codeHrefs, links };
}

/**
 * The core writes each `#123` in prose as a link to `ghostex-issue:123` (gx-chat-core
 * `transcript/issue_links.rs`, the rule desktop draws by too); the document's `issueLinkBase` says
 * where it goes, the project's GitHub issues, which GitHub forwards to a pull request.
 */
const ISSUE_LINK_SCHEME = 'ghostex-issue:';

/**
 * The core writes each hex colour in prose (`#ff8800`), and each code span that names one and
 * nothing else, as a link to `ghostex-color:<hex>` (gx-chat-core `transcript/hex_colors.rs`, the
 * rule desktop draws by too); the phone draws the colour's swatch before its words, which stay as
 * they were written. A colour in a fenced block or among other words in a code span is not marked.
 */
const COLOR_LINK_SCHEME = 'ghostex-color:';

/** A swatch's side: about 0.78 of the text's height, as the desktop sizes it (`swatch_side`). */
const SWATCH_SIDE = 12;

/**
 * A colour's swatch: a small rounded square in that colour with the desktop's grey hairline ring,
 * the same in both themes, so a very light colour on a light background (or a dark one on dark)
 * still shows its edge (desktop `markdown_style.rs`, `swatch_ring`).
 */
function ColorSwatch({ hex }: { hex: string }) {
  return (
    <View style={styles.swatchBox}>
      <View style={[styles.swatch, { backgroundColor: `#${hex}` }]} />
    </View>
  );
}

/** The hex digits of a `ghostex-color:` link, or null for anything a swatch cannot draw. */
function colorOfHref(href: string): string | null {
  if (!href.startsWith(COLOR_LINK_SCHEME)) return null;
  const hex = href.slice(COLOR_LINK_SCHEME.length);
  return /^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex) ? hex : null;
}

function referenceMap(references: unknown): Map<string, Reference> {
  const map = new Map<string, Reference>();
  for (const entry of arr(references)) {
    const reference = obj(entry);
    if (reference === null) continue;
    const href = str(reference, 'href');
    const sourceLabel = str(reference, 'sourceLabel');
    if (href.length === 0) continue;
    map.set(`${href}\u0000${sourceLabel}`, {
      label: str(reference, 'label'),
      kind: str(reference, 'kind'),
      state: str(reference, 'state'),
      title: str(reference, 'title'),
      record: reference,
    });
  }
  return map;
}

const REFERENCE_GLYPHS: { [kind: string]: GlyphName } = {
  file: 'file',
  folder: 'folder',
  image: 'photo',
  skill: 'skill',
  url: 'link',
  comment: 'comment',
  message: 'quote',
  quote: 'blockquote',
  boost: 'sparkles',
  // A question or Live page pointed at (core `transcript/item_references.rs`): drawn as a message is.
  questionRef: 'questionRef',
  pageRef: 'pageRef',
};

function linkColor(theme: TranscriptTheme, kind: string): string {
  return (theme.link as { [kind: string]: string })[kind] ?? theme.link.url;
}

function isExternal(href: string): boolean {
  return /^(https?|mailto):/i.test(href);
}

function renderInlines(
  inlines: readonly Inline[],
  context: InlineContext,
  keyPrefix: string,
  style?: TextStyle,
): ReactNode[] {
  return inlines.map((inline, index) => {
    const key = `${keyPrefix}.${index}`;
    switch (inline.t) {
      case 'text':
        return highlightText(inline.v, context.find, key, style);
      case 'br':
        return '\n';
      case 'code':
        return (
          <Text
            key={key}
            style={[
              style,
              styles.inlineCode,
              { backgroundColor: context.theme.inlineCodeSurface, color: context.inlineCode },
            ]}
          >
            {'\u00a0'}
            <Text {...CODE_SPAN}>{highlightText(inline.v, context.find, `${key}.code`)}</Text>
            {'\u00a0'}
          </Text>
        );
      case 'strong':
        return (
          <Text key={key} style={[style, styles.strong, context.strong !== null ? { color: context.strong } : null]}>
            {renderInlines(inline.c, context, key)}
          </Text>
        );
      case 'em':
        return (
          <Text key={key} style={[style, styles.em]}>
            {renderInlines(inline.c, context, key)}
          </Text>
        );
      case 'del':
        return (
          <Text key={key} style={[style, styles.del]}>
            {renderInlines(inline.c, context, key)}
          </Text>
        );
      case 'math':
        return <InlineMath key={key} latex={inline.v} color={context.body} />;
      case 'image':
        // Pictures are split out of their paragraph before this runs (`FlowParagraph`).
        return str(inline.image, 'label');
      case 'link': {
        // A hex colour: its swatch before its words. The desktop draws a code span's swatch inside
        // its chip; a React Native text's background does not run under a view inside it, so the
        // chip would split around the swatch, and the phone draws it just before the chip instead.
        const swatch = colorOfHref(inline.href);
        if (swatch !== null) {
          return (
            <Text key={key} style={style}>
              <ColorSwatch hex={swatch} />
              {renderInlines(inline.c, context, key)}
            </Text>
          );
        }
        // `#123`: a link to the project's GitHub issue, opened in the browser as any web link is;
        // without a GitHub remote it stays the text it was written as.
        if (inline.href.startsWith(ISSUE_LINK_SCHEME)) {
          if (context.issueLinkBase === null)
            return (
              <Text key={key} style={style}>
                {renderInlines(inline.c, context, key)}
              </Text>
            );
          const href = `${context.issueLinkBase}${inline.href.slice(ISSUE_LINK_SCHEME.length)}`;
          return (
            <Text
              key={key}
              style={[style, { color: linkColor(context.theme, 'url') }]}
              suppressHighlighting={false}
              onPress={() => context.openLink(href)}
              {...(context.longPressLink !== undefined
                ? steadyHold(() => context.longPressLink?.(href))
                : {})}
              accessibilityRole="link"
            >
              {renderInlines(inline.c, context, key)}
            </Text>
          );
        }
        // An inline command stays the code it was written as; the phone runs it from the message's
        // long-press menu (`runCommands.ts`), never from a button on the message.
        // Its plain label is the command Run executes, masked as one (a label holding a code span is read through it).
        if (isRunCommandHref(inline.href)) {
          return (
            <Text key={key} style={style} {...commandText(!holdsCode(inline.c))}>
              {renderInlines(inline.c, context, key)}
            </Text>
          );
        }
        const realHref = context.realLinks?.get(inline);
        // CDXC:ScreenshotMode 2026-12-19 WHY: a drawn address holding a mask is not where the link goes, and Open,
        // the long press and Copy acted on it before (or without) the real address (CodeRabbit review): until the
        // real address is known such a link does nothing.
        const withheld = realHref === undefined && inline.href.includes('\u2022');
        const actionHref = realHref ?? inline.href;
        const reference =
          context.references.get(`${actionHref}\u0000${inline.label}`) ??
          context.references.get(`${inline.href}\u0000${inline.label}`);
        if (reference?.kind === 'question')
          return <QuestionTagPill key={key} reference={reference} href={actionHref} context={context} />;
        // A mention of another session (`[<title>](<Global Ref>)`) is its underlined name; a tap goes
        // to the core as any link does, which switches to it (`session_mentions.rs`). A board item
        // (`[<title>](board:B4)`) is the same pill with the board's icon, and a tap opens the
        // board at it (`coordinator_board.rs`).
        if (reference?.kind === 'session' || reference?.kind === 'board')
          return (
            <Text key={key}>
              <SessionPill
                pill={reference.record}
                // A session's name in the line's own type (a View in a Text does not inherit it).
                {...(reference.kind === 'session'
                  ? { textStyle: [{ fontSize: scaledSize(PROSE_SIZE), lineHeight: scaledSize(PROSE_LINE) }, style, { color: context.theme.foreground }] }
                  : {})}
                onOpen={() => context.openLink(actionHref)}
                {...(context.longPressLink !== undefined
                  ? {
                      // A session's pill shows its card above the link's rows (CDXC:SessionChat 2026-11-13 in MentionCard.tsx).
                      onLongPress: () =>
                        context.longPressLink?.(
                          actionHref,
                          reference.kind === 'session' ? { globalRef: actionHref } : undefined,
                        ),
                    }
                  : {})}
              />
            </Text>
          );
        const kind = reference?.kind ?? (isExternal(actionHref) ? 'url' : 'file');
        const color = linkColor(context.theme, kind);
        const glyph = reference !== undefined ? REFERENCE_GLYPHS[kind] : undefined;
        return (
          <Text
            key={key}
            style={[style, { color }]}
            suppressHighlighting={false}
            {...(withheld ? {} : { onPress: () => context.openLink(actionHref) })}
            {...(context.longPressLink !== undefined && !withheld
              ? steadyHold(() => context.longPressLink?.(actionHref))
              : {})}
            accessibilityRole="link"
            // The pill's hover on the desktop (`title`: "Q4933: <label>" and its state, "Live page: <label>").
            {...(reference !== undefined && reference.title.length > 0 ? { accessibilityHint: reference.title } : {})}
          >
            {glyph !== undefined ? (
              <Text>
                <View style={styles.referenceIcon}>
                  <Glyph name={glyph} size={13} color={color} strokeWidth={2} />
                </View>{' '}
              </Text>
            ) : null}
            {reference !== undefined && reference.label.length > 0 ? (
              // Part of this `Text`'s own string, so the masked `Text` reads it with the words before it
              // (`**Password:** [abc123](…)`); a separately masked label was read alone and kept the value.
              reference.label
            ) : (
              renderInlines(inline.c, context, key)
            )}
          </Text>
        );
      }
    }
  });
}

/**
 * A Q-tag (`Q80`) as an outlined pill in its question's state: pink with a ? while open, green with
 * a check once answered, grey and struck through once withdrawn. Desktop draws the same pill from
 * `question_tag_link` in `open_questions.rs`; the state is gx-chat-core's `TagState`.
 */
function QuestionTagPill({ reference, href, context }: { reference: Reference; href: string; context: InlineContext }) {
  const state = (reference.state in QUESTION_TAGS.tone.dark ? reference.state : 'open') as QuestionTagState;
  const tone = (context.theme.light ? QUESTION_TAGS.tone.light : QUESTION_TAGS.tone.dark)[state];
  const glyph = state === 'open' ? 'question-mark' : state === 'answered' ? 'check' : undefined;
  // On its own one-click question the tag answers it there instead of jumping (desktop
  // `here_tag`, gx-chat-core `jump_to_tag`).
  const here = reference.record.here === true ? str(reference.record, 'tag') : '';
  // Its Reply opens in the chat this tag is drawn in.
  const owner = useQuestionReplyOwner();
  const shownTitle = useWasmMaskedText(reference.title);
  return (
    <Text>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={shownTitle}
        onPress={() => (here.length > 0 ? openQuestionReply({ form: null, tag: here }, owner) : context.openLink(href))}
        {...(context.longPressLink !== undefined ? steadyHold(() => context.longPressLink?.(href)) : {})}
        style={({ pressed }) => [
          styles.questionTag,
          { borderColor: tone.border, backgroundColor: pressed ? tone.border : 'transparent' },
        ]}
      >
        {glyph !== undefined ? (
          <Glyph name={glyph} size={QUESTION_TAGS.iconSize} color={tone.text} strokeWidth={2.8} />
        ) : null}
        <Text style={[styles.questionTagLabel, { color: tone.text }, state === 'withdrawn' ? styles.del : null]}>
          {reference.label}
        </Text>
      </Pressable>
    </Text>
  );
}

/**
 * A paragraph with pictures in it, cut at its line breaks: consecutive lines made only of pictures
 * become one filmstrip, every other line keeps its words and inline thumbnails (`parse` in
 * desktop's `rich_markdown.rs` groups the same lines).
 */
function pictureRuns(inlines: Inline[]): { pictures: boolean; inlines: Inline[] }[] {
  const lines: Inline[][] = [[]];
  for (const inline of inlines) {
    if (inline.t === 'br') lines.push([]);
    else lines[lines.length - 1]!.push(inline);
  }
  const runs: { pictures: boolean; inlines: Inline[] }[] = [];
  for (const line of lines) {
    if (line.length === 0) continue;
    const pictures =
      line.some((inline) => inline.t === 'image') &&
      line.every((inline) => inline.t === 'image' || (inline.t === 'text' && inline.v.trim().length === 0));
    const last = runs[runs.length - 1];
    if (last !== undefined && last.pictures === pictures)
      last.inlines.push(...(pictures ? line : [{ t: 'br' } as Inline, ...line]));
    else runs.push({ pictures, inlines: [...line] });
  }
  return runs;
}

/**
 * A paragraph with pictures in it: the run of words and thumbnails it was written as (`flow` in `rich_markdown.rs`).
 * `lead` is the marker of the list item the paragraph opens. It leads the first words in one row of the flow, so it
 * stays on their first line however the flow centres them against a picture: the desktop's flow keeps a line's `1.`
 * in the text the line starts with.
 */
function FlowParagraph({
  inlines,
  context,
  color,
  lead,
}: {
  inlines: Inline[];
  context: InlineContext;
  color: string;
  lead?: ReactNode;
}) {
  const parts: ({ kind: 'text'; inlines: Inline[] } | { kind: 'image'; image: JsonRecord })[] = [];
  for (const inline of inlines) {
    if (inline.t === 'image') parts.push({ kind: 'image', image: inline.image });
    else {
      const last = parts[parts.length - 1];
      if (last !== undefined && last.kind === 'text') last.inlines.push(inline);
      else parts.push({ kind: 'text', inlines: [inline] });
    }
  }
  const leadsWords = lead !== undefined && parts[0]?.kind === 'text';
  const rtl = startsRightToLeft(inlineText(inlines));
  return (
    <View style={[styles.flow, rtl && styles.flowRtl]}>
      {lead !== undefined && !leadsWords ? lead : null}
      {parts.map((part, index) => {
        if (part.kind === 'image') return <InlineImage key={index} image={part.image} />;
        const words = (
          <Text
            key={index}
            selectable={context.selectable}
            style={[
              styles.prose,
              { color },
              rtl && RIGHT_TO_LEFT_TEXT,
              leadsWords && index === 0 && styles.flowLeadWords,
            ]}
          >
            {renderInlines(part.inlines, context, `f${index}`)}
          </Text>
        );
        return leadsWords && index === 0 ? (
          <View key={index} style={styles.flowLead}>
            {lead}
            {words}
          </View>
        ) : (
          words
        );
      })}
    </View>
  );
}

/**
 * Whether a list item's first block is a paragraph that starts as a flow of words and pictures, which then carries
 * the item's marker (`FlowParagraph`). A paragraph that opens with a filmstrip keeps the marker beside it, as the
 * desktop's strip does.
 */
function leadsFlow(block: Block | undefined, strips: boolean): boolean {
  if (block?.t !== 'p' || !block.c.some((inline) => inline.t === 'image')) return false;
  return !strips || pictureRuns(block.c)[0]?.pictures === false;
}

const CELL_PAD_X = 12;
/** How many of a column's longest words are laid out to find its widest one. */
const TABLE_MEASURED_WORDS = 4;

/**
 * `markdown-visual.json` `codeBlock`: a fence longer than `collapseAfterLines` shows `collapsedLines`
 * lines and scrolls the rest under its header until the reader shows it whole.
 * CDXC:SessionChat 2026-10-08 SEE-ALSO: the desktop caps its blocks with the same numbers
 * (`apps/desktop/src/app/native_chat/markdown_style.rs`, `code_block_cap`).
 */
const CODE_COLLAPSED_LINES = 20;
const CODE_COLLAPSE_AFTER_LINES = 26;
/** `styles.codeText` line height and `styles.codeBody` vertical padding. */
const CODE_CAP = CODE_COLLAPSED_LINES * 17.5 + 12 * 2;

/**
 * The heading sizes, by level, and their leading (`markdown-visual.json` has the gaps).
 * CDXC:SessionChat 2026-11-15 DECISION (issue #618, Q3270 A): "Bold text and headings look almost like body text".
 * Headings are bigger than `markdown-visual.json`'s 20/18/16/14 (22/19/17/15.5 here), heavier (700) and in the
 * foreground colour instead of the prose's; bold words take the foreground colour too. Phone only so far: the desktop
 * still reads the shared sizes.
 */
const HEADING_SIZES = [0, 22, 19, 17, 15.5, 14, 14];
const HEADING_LINE = 1.3;

function CodeBlock({
  block,
  realText,
  realHref,
  blockKey,
  wrapCode,
  selectable,
}: {
  block: Extract<Block, { t: 'code' }>;
  /** Real code from the same-index block in the field's twin while Broadcast mode masks `text`; never drawn. */
  realText?: string;
  /** Real fence header `href` from the same-index block in the field's twin; never drawn. */
  realHref?: string;
  blockKey: string;
  selectable: boolean;
  wrapCode: boolean;
}) {
  const { theme, dispatch } = useTranscriptEnv();
  const [find, findDone] = useOwnFind(useRowFind());
  const [wrapped, setWrapped] = useState(wrapCode);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const long = useMemo(() => block.text.split('\n').length > CODE_COLLAPSE_AFTER_LINES, [block.text]);
  const header: FenceHeader | null = block.header;
  const copy = useCallback(() => {
    void Clipboard.setStringAsync(realText ?? block.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, [block.text, realText]);
  const openHeader = realHref ?? header?.href;
  const separator = header === null ? -1 : Math.max(header.label.lastIndexOf('/'), header.label.lastIndexOf('\\'));
  const body = (
    <Text
      {...(runnableLanguage(block.lang) ? RUNNABLE_CODE : CODE_BLOCK)}
      selectable={selectable}
      style={[styles.codeText, { color: theme.primary }]}
    >
      {highlightText(block.text, find, `${blockKey}.code`)}
    </Text>
  );
  findDone();
  const codeContent = wrapped ? (
    <View style={styles.codeBody}>{body}</View>
  ) : (
    <NestedHorizontalScroll showsHorizontalScrollIndicator={false} contentContainerStyle={styles.codeBody}>
      <BlockLongPress>{body}</BlockLongPress>
    </NestedHorizontalScroll>
  );
  return (
    <View
      style={[styles.codeBlock, { backgroundColor: theme.light ? '#fafafa' : '#171717', borderColor: theme.border }]}
      key={blockKey}
    >
      <View style={[styles.codeHeader, { borderBottomColor: theme.border }]}>
        {header !== null ? (
          <Pressable
            style={styles.codeTitle}
            disabled={openHeader === undefined}
            onPress={() =>
              openHeader !== undefined && dispatch({ type: 'openMarkdownLink', href: openHeader, external: false })
            }
            accessibilityRole="link"
            accessibilityLabel={`Open ${header.label}`}
          >
            <Glyph
              name={header.icon === 'markdown' ? 'markdown' : header.icon === 'file-code' ? 'file-code' : 'file'}
              size={13}
              color={theme.muted}
            />
            <Text
              numberOfLines={1}
              ellipsizeMode="head"
              style={[styles.codeHeaderText, { color: theme.muted, flexShrink: 1 }]}
            >
              {separator >= 0 ? header.label.slice(0, separator + 1) : ''}
              <Text style={{ color: theme.primary }}>
                {separator >= 0 ? header.label.slice(separator + 1) : header.label}
              </Text>
            </Text>
          </Pressable>
        ) : (
          <Text numberOfLines={1} style={[styles.codeHeaderText, { color: theme.muted, flexShrink: 1 }]}>
            {block.lang.toLowerCase() || 'text'}
          </Text>
        )}
        <View style={styles.codeActions}>
          {long ? (
            <Pressable
              hitSlop={6}
              style={styles.codeAction}
              onPress={() => setExpanded((value) => !value)}
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Collapse code' : 'Show all code'}
              accessibilityState={{ expanded }}
            >
              <Glyph name={expanded ? 'arrows-diagonal-minimize' : 'arrows-diagonal'} size={14} color={theme.muted} />
            </Pressable>
          ) : null}
          <Pressable
            hitSlop={6}
            style={[styles.codeAction, wrapped && { backgroundColor: theme.pressed }]}
            onPress={() => setWrapped((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={wrapped ? "Don't wrap lines" : 'Wrap lines'}
            accessibilityState={{ selected: wrapped }}
          >
            <Glyph name="text-wrap" size={14} color={wrapped ? theme.foreground : theme.muted} />
          </Pressable>
          {block.run !== null ? (
            <Pressable
              hitSlop={6}
              style={styles.codeAction}
              onPress={() => {
                if (block.run !== null) dispatch({ type: 'runInTerminal', command: block.run });
              }}
              accessibilityRole="button"
              accessibilityLabel="Run in terminal"
            >
              <Glyph name="terminal-2" size={14} color={theme.muted} />
            </Pressable>
          ) : null}
          <Pressable
            hitSlop={6}
            style={styles.codeAction}
            onPress={copy}
            accessibilityRole="button"
            accessibilityLabel="Copy"
          >
            <Glyph name={copied ? 'check' : 'copy'} size={14} color={theme.muted} />
          </Pressable>
        </View>
      </View>
      {long && !expanded ? (
        // The transcript is a list too, so Android needs `nestedScrollEnabled` for the code to scroll on its own.
        <NestedVerticalScroll nestedScrollEnabled style={{ maxHeight: CODE_CAP }}>
          {codeContent}
        </NestedVerticalScroll>
      ) : (
        codeContent
      )}
    </View>
  );
}

function Table({
  block,
  realSource,
  context: rowContext,
}: {
  block: Extract<Block, { t: 'table' }>;
  /** Real table source from the same-index table in the field's twin while Broadcast mode masks `text`; never drawn. */
  realSource?: string;
  context: InlineContext;
}) {
  const { theme, previews } = useTranscriptEnv();
  // The table renders again on its own once its columns are measured; its occurrences keep their
  // numbers then (`useOwnFind`), and the invisible measuring copy marks none.
  const [find, findDone] = useOwnFind(rowContext.find);
  const context = { ...rowContext, find };
  const measureContext = { ...rowContext, find: null };
  const { width } = useChatViewSize();
  const [collapsed, setCollapsed] = useState(false);
  // The ⋯ copy menu, and a Copy as picture being drawn (`TablePicture`).
  const [menuOpen, setMenuOpen] = useState(false);
  const [picture, setPicture] = useState(false);
  // The table fits the transcript's width (`fitTableColumns`). React Native has no table layout,
  // so both of a column's widths are measured from an invisible copy of the cells laid out without
  // a width limit (each column's cells, and its longest words alone); until that layout lands, an
  // estimate from the prose size stands in. A column reports only when its width changes, so the
  // last report per column stays valid.
  const [available, setAvailable] = useState<number | null>(null);
  const [measured, setMeasured] = useState<{ max: number[]; min: number[] } | null>(null);
  const pending = useRef<{ max: number[]; min: number[] }>({ max: [], min: [] });
  const longWords = useMemo(
    () =>
      block.head.map((cell, column) => {
        const words = [cell, ...block.rows.map((row) => row[column] ?? [])].flatMap((inlines) =>
          inlineText(inlines).split(/\s+/),
        );
        return [...new Set(words.filter((word) => word.length > 0))]
          .sort((a, b) => b.length - a.length)
          .slice(0, TABLE_MEASURED_WORDS);
      }),
    [block],
  );
  const columns = useMemo(() => {
    let natural: number[];
    let word: number[];
    if (measured !== null && measured.max.length === block.head.length) ({ max: natural, min: word } = measured);
    else {
      natural = block.head.map((cell) => inlineText(cell).length * 7.9);
      for (const row of block.rows) {
        row.forEach((cell, column) => {
          natural[column] = Math.max(natural[column] ?? 0, inlineText(cell).length * 7.3);
        });
      }
      word = longWords.map((words) => (words[0]?.length ?? 0) * 7.9);
    }
    const extents = natural.map((max, column) => ({ max, min: word[column] ?? 0 }));
    return fitTableColumns(extents, 1 + CELL_PAD_X * 2, available ?? width, PROSE_SIZE);
  }, [block, measured, longWords, available, width]);
  const report = (kind: 'max' | 'min', column: number, columnWidth: number) => {
    const widths = pending.current;
    widths[kind][column] = columnWidth;
    const complete = (values: number[]) => block.head.every((_, index) => typeof values[index] === 'number');
    if (!complete(widths.max) || !complete(widths.min)) return;
    const next = {
      max: block.head.map((_, index) => widths.max[index]!),
      min: block.head.map((_, index) => widths.min[index]!),
    };
    const same = (a: number[], b: number[]) => a.length === b.length && a.every((value, index) => value === b[index]);
    setMeasured((current) =>
      current !== null && same(current.max, next.max) && same(current.min, next.min) ? current : next,
    );
  };
  const cellStyle = (column: number, rtl: boolean) => {
    const align = block.align[column] ?? null;
    const alignRight = align === 'right' || (align === null && rtl);
    return [
      styles.tableCell,
      { width: columns[column] },
      alignRight ? styles.right : align === 'center' ? styles.center : null,
    ];
  };
  const cellTextDirection = (column: number, rtl: boolean): TextStyle | null => {
    if (!rtl) return null;
    const align = block.align[column] ?? null;
    if (align === null) return RIGHT_TO_LEFT_TEXT;
    return {
      writingDirection: 'rtl',
      textAlign: align === 'right' ? 'right' : align === 'center' ? 'center' : 'left',
    };
  };
  const lines = collapsed ? 1 : undefined;
  const table = (
    <View style={styles.table}>
      <NestedHorizontalScroll
        showsHorizontalScrollIndicator={false}
        onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
      >
        <View
          style={styles.tableMeasure}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {block.head.map((cell, column) => (
            <View
              key={column}
              style={styles.tableMeasureColumn}
              onLayout={(event) => report('max', column, event.nativeEvent.layout.width)}
            >
              <Text style={[styles.tableText, styles.strong]}>
                {renderInlines(cell, measureContext, `mh${column}`)}
              </Text>
              {block.rows.map((row, rowIndex) => (
                <Text key={rowIndex} style={styles.tableText}>
                  {renderInlines(row[column] ?? [], measureContext, `mr${rowIndex}.${column}`)}
                </Text>
              ))}
            </View>
          ))}
          {longWords.map((words, column) => (
            <View
              key={`w${column}`}
              style={styles.tableMeasureColumn}
              onLayout={(event) => report('min', column, event.nativeEvent.layout.width)}
            >
              {words.map((word, wordIndex) => (
                <Text key={wordIndex} style={[styles.tableText, styles.strong]}>
                  {word}
                </Text>
              ))}
            </View>
          ))}
        </View>
        <BlockLongPress>
          <View style={[styles.tableRow, { borderBottomColor: theme.border }]}>
            {block.head.map((cell, column) => {
              const rtl = startsRightToLeft(inlineText(cell));
              return (
                <View key={column} style={cellStyle(column, rtl)}>
                  <Text
                    numberOfLines={lines}
                    selectable={context.selectable}
                    style={[styles.tableText, styles.strong, { color: theme.foreground }, cellTextDirection(column, rtl)]}
                  >
                    {renderInlines(cell, context, `h${column}`)}
                  </Text>
                </View>
              );
            })}
          </View>
          {block.rows.map((row, rowIndex) => (
            <View
              key={rowIndex}
              style={[
                styles.tableRow,
                { borderBottomColor: theme.light ? 'rgba(229,229,229,0.6)' : 'rgba(29,29,29,0.6)' },
              ]}
            >
              {row.map((cell, column) => {
                const rtl = startsRightToLeft(inlineText(cell));
                return (
                  <View key={column} style={cellStyle(column, rtl)}>
                    <Text
                      numberOfLines={lines}
                      selectable={context.selectable}
                      style={[styles.tableText, { color: context.body }, cellTextDirection(column, rtl)]}
                    >
                      {renderInlines(cell, context, `r${rowIndex}.${column}`)}
                    </Text>
                  </View>
                );
              })}
            </View>
          ))}
        </BlockLongPress>
      </NestedHorizontalScroll>
      <View style={styles.tableActions}>
        <TableAction
          label="Open table"
          glyph="maximize"
          theme={theme}
          onPress={() => (previews?.openTable ?? openChatTablePreview)(block.source, realSource)}
        />
        <TableAction
          label={collapsed ? 'Expand cells' : 'Collapse cells'}
          glyph={collapsed ? 'chevron-down' : 'chevron-up'}
          theme={theme}
          onPress={() => setCollapsed((value) => !value)}
        />
        <TableAction
          label="Copy as Markdown"
          text="MD"
          theme={theme}
          onPress={() => void Clipboard.setStringAsync(realSource ?? block.source)}
        />
        <TableAction
          label="Copy as CSV"
          text="CSV"
          theme={theme}
          onPress={() => void Clipboard.setStringAsync(tableCsv(realSource ?? block.source))}
        />
        <TableAction label="More ways to copy" glyph="dots" theme={theme} onPress={() => setMenuOpen(true)} />
      </View>
      <MenuSheet
        rows={menuOpen ? TABLE_MENU_ROWS : null}
        onClose={() => setMenuOpen(false)}
        onCommand={(row) => {
          const command = obj(row.command)?.local;
          if (command === 'copyForChatApps') {
            void Clipboard.setStringAsync(tableChatText(realSource ?? block.source));
          } else if (command === 'copyAsPicture') setPicture(true);
          setMenuOpen(false);
        }}
      />
      {picture ? (
        <TablePicture
          source={block.source}
          // Each column's unwrapped width as measured, else the same estimate the layout starts from.
          widths={
            measured?.max ??
            block.head.map((cell, column) =>
              Math.max(
                inlineText(cell).length * 7.9,
                ...block.rows.map((row) => inlineText(row[column] ?? []).length * 7.3),
              ),
            )
          }
          theme={theme}
          onDone={() => setPicture(false)}
        />
      ) : null}
    </View>
  );
  findDone();
  return table;
}

/**
 * A table's ⋯ menu: the ways to copy it beyond MD and CSV, as on the desktop (`table_menu_rows` in
 * apps/desktop/src/app/native_chat/rich_markdown.rs).
 *
 * CDXC:SessionChat 2026-12-03 DECISION:
 * The user picked "MD and CSV stay, a ... button holds the new two" (Q5870, "more menu") and the same on the phone (Q5876, "both"): Copy for chat apps (lined-up columns in a code block, `tableChatText`) and Copy as picture (`TablePicture`).
 */
const TABLE_MENU_ROWS: MenuRow[] = [
  { label: 'Copy for chat apps', iconPath: 'titlebar/copy.svg', command: { local: 'copyForChatApps' } },
  { label: 'Copy as picture', iconPath: 'titlebar/photo.svg', command: { local: 'copyAsPicture' } },
];

function TableAction({
  label,
  glyph,
  text,
  theme,
  onPress,
}: {
  label: string;
  glyph?: GlyphName;
  text?: string;
  theme: TranscriptTheme;
  onPress(): void;
}) {
  return (
    <Pressable
      hitSlop={4}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tableAction, pressed && { backgroundColor: theme.pressed }]}
    >
      {glyph !== undefined ? (
        <Glyph name={glyph} size={14} color={theme.muted} />
      ) : (
        <Text style={[styles.tableActionText, { color: theme.muted }]}>{text}</Text>
      )}
    </Pressable>
  );
}

const ALERTS: { [kind: string]: { label: string; glyph: GlyphName } } = {
  note: { label: 'Note', glyph: 'info-circle' },
  tip: { label: 'Tip', glyph: 'bulb' },
  important: { label: 'Important', glyph: 'message-report' },
  warning: { label: 'Warning', glyph: 'alert-triangle' },
  caution: { label: 'Caution', glyph: 'alert-octagon' },
};

const BULLETS = ['•', '◦', '▪'];

/**
 * Whether a list item (or the blocks of a quote) starts right to left: its first paragraph, heading or nested
 * list's first item says, as the web's `dir="auto"` does. An item that opens with code, a table or a picture
 * strip stays left to right.
 */
function blocksStartRightToLeft(blocks: readonly Block[]): boolean {
  const first = blocks[0];
  if (first === undefined) return false;
  if (first.t === 'p' || first.t === 'h') return startsRightToLeft(inlineText(first.c));
  if (first.t === 'quote') return blocksStartRightToLeft(first.c);
  if (first.t === 'list') return blocksStartRightToLeft(first.items[0]?.c ?? []);
  return false;
}

function orderedLabel(value: number, depth: number): string {
  if (depth % 3 === 1) {
    let label = '';
    let remaining = value;
    while (remaining > 0) {
      remaining -= 1;
      label = String.fromCharCode(97 + (remaining % 26)) + label;
      remaining = Math.floor(remaining / 26);
    }
    return `${label}.`;
  }
  if (depth % 3 === 2) {
    const numerals: [number, string][] = [
      [10, 'x'],
      [9, 'ix'],
      [5, 'v'],
      [4, 'iv'],
      [1, 'i'],
    ];
    let label = '';
    let remaining = value;
    for (const [amount, numeral] of numerals) {
      while (remaining >= amount) {
        label += numeral;
        remaining -= amount;
      }
    }
    return `${label}.`;
  }
  return `${value}.`;
}

/** A paragraph's or a heading's text, with `arrow` behind its last word when it has one. */
function withArrow(key: string, arrow: WordsArrow | undefined, inlines: Inline[], text: ReactElement<TextProps>) {
  if (arrow === undefined) return text;
  return (
    <WordsWithArrow key={key} arrow={arrow} rtl={startsRightToLeft(inlineText(inlines))}>
      {text}
    </WordsWithArrow>
  );
}

type BlockProps = {
  blocks: Block[];
  context: InlineContext;
  color: string;
  depth: number;
  listDepth: { ordered: number; bullet: number };
  /** The marker of the list item these blocks open, drawn by the first block's flow (`leadsFlow`). */
  lead?: ReactNode;
  /** The arrow behind the last word of these blocks, which end in words (`endInWords`). */
  arrow?: WordsArrow;
};

/** Whether `blocks` end in words an arrow can stand behind, not in code, a table, a picture or a card. */
function endInWords(blocks: readonly Block[]): boolean {
  const last = blocks.at(-1);
  switch (last?.t) {
    case 'p':
      return !last.c.some((inline) => inline.t === 'image');
    case 'h':
      return true;
    case 'quote':
    case 'alert':
      return endInWords(last.c);
    case 'list':
      return endInWords(last.items.at(-1)?.c ?? []);
    case 'section':
      return endInWords(last.all) && endInWords(last.rest.length > 0 ? last.rest : last.first);
    default:
      return false;
  }
}

function Blocks({ blocks, context, color, depth, listDepth, lead, arrow: endArrow }: BlockProps) {
  const { theme } = context;
  const markedStyle = useMarkedStyle();
  const markedEmoji = useMarkedEmoji();
  return (
    <>
      {blocks.map((block, index) => {
        const key = `${depth}.${index}`;
        const spacing = index === 0 ? null : block.t === 'h' ? styles.headingGap : styles.blockGap;
        const arrow = index === blocks.length - 1 ? endArrow : undefined;
        switch (block.t) {
          case 'p':
            if (block.c.some((inline) => inline.t === 'image')) {
              return (
                <View key={key} style={[spacing, styles.pictureLines]}>
                  {(context.strips ? pictureRuns(block.c) : [{ pictures: false, inlines: block.c }]).map((run, part) =>
                    run.pictures ? (
                      <PictureStrip
                        key={part}
                        images={run.inlines.flatMap((inline) => (inline.t === 'image' ? [inline.image] : []))}
                      />
                    ) : (
                      <FlowParagraph
                        key={part}
                        inlines={run.inlines}
                        context={context}
                        color={color}
                        lead={index === 0 && part === 0 ? lead : undefined}
                      />
                    ),
                  )}
                </View>
              );
            }
            return withArrow(
              key,
              arrow,
              block.c,
              <Text
                key={key}
                selectable={context.selectable}
                style={[styles.prose, { color }, spacing, startsRightToLeft(inlineText(block.c)) && RIGHT_TO_LEFT_TEXT]}
              >
                {renderInlines(block.c, context, key)}
              </Text>,
            );
          case 'h':
            return withArrow(
              key,
              arrow,
              block.c,
              <Text
                key={key}
                selectable={context.selectable}
                accessibilityRole="header"
                style={[
                  styles.heading,
                  {
                    fontSize: scaledSize(HEADING_SIZES[block.level] ?? PROSE_SIZE),
                    lineHeight: scaledSize((HEADING_SIZES[block.level] ?? PROSE_SIZE) * HEADING_LINE),
                  },
                  { color: block.level === 6 ? theme.muted : context.heading },
                  spacing,
                  styles.headingBottom,
                  startsRightToLeft(inlineText(block.c)) && RIGHT_TO_LEFT_TEXT,
                ]}
              >
                {renderInlines(block.c, context, key)}
              </Text>,
            );
          case 'code':
            return (
              <View key={key} style={spacing}>
                <CodeBlock
                  block={block}
                  realText={context.realPieces?.get(block)}
                  realHref={context.realCodeHrefs?.get(block)}
                  blockKey={key}
                  wrapCode={context.wrapCode}
                  selectable={context.selectable}
                />
              </View>
            );
          case 'mermaid':
            return (
              <View key={key} style={spacing}>
                <DiagramBlock
                  source={block.source}
                  realSource={context.realPieces?.get(block)}
                  blockKey={key}
                  selectable={context.selectable}
                />
              </View>
            );
          case 'visual':
            return (
              <View key={key} style={spacing}>
                <VisualBlock source={block.source} realSource={context.realPieces?.get(block)} />
              </View>
            );
          case 'math':
            return (
              <View key={key} style={spacing}>
                <MathBlock
                  latex={block.latex}
                  realLatex={context.realPieces?.get(block)}
                  theme={theme}
                  color={context.body}
                />
              </View>
            );
          case 'questions':
            return (
              <View key={key} style={spacing}>
                <QuestionForm id={block.id} source={block.source} />
              </View>
            );
          case 'answers':
            return (
              <View key={key} style={spacing}>
                <InlineAnswers mark={block.mark} />
              </View>
            );
          case 'hr':
            return <View key={key} style={[styles.rule, { backgroundColor: theme.border }, spacing]} />;
          case 'section':
            return (
              <View key={key} style={spacing}>
                <MarkedSection
                  meta={block.meta}
                  style={markedStyle}
                  emoji={markedEmoji}
                  theme={theme}
                  color={color}
                  selectable={context.selectable}
                  all={
                    <Blocks
                      blocks={block.all}
                      context={context}
                      color={color}
                      depth={depth + 1}
                      listDepth={listDepth}
                      arrow={arrow}
                    />
                  }
                  rest={
                    block.rest.length > 0 ? (
                      <View style={styles.blockGap}>
                        <Blocks
                          blocks={block.rest}
                          context={context}
                          color={color}
                          depth={depth + 1}
                          listDepth={listDepth}
                          arrow={arrow}
                        />
                      </View>
                    ) : null
                  }
                  label={renderInlines(block.label, context, `${key}.label`)}
                  first={
                    <Blocks
                      blocks={block.first}
                      context={context}
                      color={color}
                      depth={depth + 1}
                      listDepth={listDepth}
                      arrow={block.rest.length === 0 ? arrow : undefined}
                    />
                  }
                />
              </View>
            );
          case 'quote': {
            const rtl = blocksStartRightToLeft(block.c);
            return (
              <View
                key={key}
                style={[
                  rtl ? styles.quoteRtl : styles.quote,
                  rtl ? { borderRightColor: theme.border } : { borderLeftColor: theme.border },
                  spacing,
                ]}
              >
                <Blocks
                  blocks={block.c}
                  context={context}
                  color={theme.muted}
                  depth={depth + 1}
                  listDepth={listDepth}
                  arrow={arrow}
                />
              </View>
            );
          }
          case 'alert': {
            const alert = ALERTS[block.kind] ?? ALERTS.note!;
            const accent = (theme.alert as { [kind: string]: string })[block.kind] ?? theme.alert.note;
            return (
              <View key={key} style={[styles.alert, { borderLeftColor: accent }, spacing]}>
                <View style={styles.alertTitle}>
                  <Glyph name={alert.glyph} size={15} color={accent} />
                  <Text style={[styles.alertTitleText, { color: accent }]}>{alert.label}</Text>
                </View>
                <Blocks
                  blocks={block.c}
                  context={context}
                  color={color}
                  depth={depth + 1}
                  listDepth={listDepth}
                  arrow={arrow}
                />
              </View>
            );
          }
          case 'table':
            return (
              <View key={key} style={spacing}>
                <Table block={block} realSource={context.realPieces?.get(block)} context={context} />
              </View>
            );
          case 'list': {
            const nested = block.ordered
              ? { ...listDepth, ordered: listDepth.ordered + 1 }
              : { ...listDepth, bullet: listDepth.bullet + 1 };
            const widest = block.ordered ? orderedLabel(block.start + block.items.length - 1, listDepth.ordered) : '';
            const gutter = block.ordered ? Math.max(20, widest.length * 8 + 4) : 20;
            return (
              <View key={key} style={spacing}>
                {block.items.map((item, itemIndex) => {
                  const itemArrow = itemIndex === block.items.length - 1 ? arrow : undefined;
                  // An item that starts right to left keeps its bullet or number on the right (its words read
                  // right to left, desktop `dir="auto"`), unless it opens with a picture flow, which stays left.
                  const rtl = !leadsFlow(item.c[0], context.strips) && blocksStartRightToLeft(item.c);
                  const marker = (
                    <View style={[styles.listMarker, { width: gutter }, rtl && styles.listMarkerRtl]}>
                      {item.checked !== null ? (
                        <View
                          style={[
                            styles.checkbox,
                            { borderColor: theme.muted },
                            item.checked && { backgroundColor: theme.muted },
                          ]}
                        >
                          {item.checked ? (
                            <Glyph name="check" size={10} color={theme.background} strokeWidth={3} />
                          ) : null}
                        </View>
                      ) : (
                        <Text style={[styles.prose, { color: theme.muted }]}>
                          {block.ordered
                            ? `${rtl ? '\u200F' : ''}${orderedLabel(block.start + itemIndex, listDepth.ordered)}`
                            : BULLETS[listDepth.bullet % BULLETS.length]}
                        </Text>
                      )}
                    </View>
                  );
                  // A done task steps back so the open ones stand out, as on the desktop.
                  const itemColor = item.checked ? theme.muted : color;
                  if (leadsFlow(item.c[0], context.strips)) {
                    // Words and pictures flow in one row that centres them against the picture; the marker
                    // goes into that row before the words, not into a column of its own above them. The
                    // item's later blocks keep the list's indent.
                    const rest = item.c.slice(1);
                    return (
                      <View key={itemIndex} style={itemIndex > 0 && styles.listItemGap}>
                        <Blocks
                          blocks={item.c.slice(0, 1)}
                          context={context}
                          color={itemColor}
                          depth={depth + 1}
                          listDepth={nested}
                          lead={marker}
                        />
                        {rest.length > 0 ? (
                          <View
                            style={[rest[0]?.t === 'h' ? styles.headingGap : styles.blockGap, { paddingLeft: gutter }]}
                          >
                            <Blocks
                              blocks={rest}
                              context={context}
                              color={itemColor}
                              depth={depth + 1}
                              listDepth={nested}
                              arrow={itemArrow}
                            />
                          </View>
                        ) : null}
                      </View>
                    );
                  }
                  return (
                    <View
                      key={itemIndex}
                      style={[styles.listItem, rtl && styles.listItemRtl, itemIndex > 0 && styles.listItemGap]}
                    >
                      {marker}
                      <View style={styles.listBody}>
                        <Blocks
                          blocks={item.c}
                          context={context}
                          color={itemColor}
                          depth={depth + 1}
                          listDepth={nested}
                          arrow={itemArrow}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            );
          }
        }
      })}
    </>
  );
}

export type MarkdownProps = {
  text: string;
  /** Real-text twin of `text` while Broadcast mode masks it (for Copy of code, tables, diagrams, visuals, math); never drawn. */
  realText?: string;
  /** The message's `markdownReferences`: the pill label and kind of each link, by href and source label. */
  references?: unknown;
  /** The running text colour; defaults to the answer's prose tone. */
  color?: string;
  /** The headings' colour; defaults to the theme's `foreground` (Grey thinking sets it, desktop `thinking_lane`), and a set one keeps bold words in the running colour. */
  headingColor?: string;
  /** The inline code colour; defaults to the theme's `primary` (Text strength sets it). */
  codeColor?: string;
  /** Text somebody typed: single newlines are line breaks. */
  breaks?: boolean;
  /** False on iOS for a message with a menu, whose native view selects its words (`messageSelection.tsx`). */
  selectable?: boolean;
  wrapCode?: boolean;
  /** False in a sent prompt, whose pictures keep their small thumbnails instead of a filmstrip. */
  strips?: boolean;
  /** The arrow of the line these words are, behind the last of them (`wordsArrow.tsx`). */
  arrow?: WordsArrow;
};

export const Markdown = memo(function Markdown({
  text,
  realText,
  references,
  color,
  headingColor,
  codeColor,
  breaks = false,
  selectable = true,
  wrapCode = false,
  strips = true,
  arrow,
}: MarkdownProps) {
  const { theme, dispatch } = useTranscriptEnv();
  const find = useRowFind();
  const issueLinkBase = useIssueLinkBase();
  const blocks = useMemo(() => parseMarkdown(text, { breaks }), [breaks, text]);
  const hasRealTwin = typeof realText === 'string' && realText.length > 0 && realText !== text;
  const hasLinks = useMemo(() => {
    if (!hasRealTwin) return false;
    const buckets: BlockBuckets = { code: [], table: [], mermaid: [], visual: [], math: [], links: [], copies: [] };
    collectBlocks(blocks, buckets);
    return buckets.links.length > 0;
  }, [blocks, hasRealTwin]);
  // CDXC:ScreenshotMode 2026-12-19 WHY: the link spans were read from the shared mask cache, so a message whose entry
  // was evicted lost its real links until something else asked again (Astra review). The message keeps its own answer,
  // valid only for the same real text and private values, and asks again when the page or values change.
  const maskEpoch = useWasmMaskEpoch();
  const [linkMask, setLinkMask] = useState<{
    source: string;
    generation: number;
    spans: readonly WasmScreenMaskSpan[];
  } | null>(null);
  const generation = wasmMaskGeneration();
  const linkSpans =
    hasRealTwin && hasLinks && linkMask !== null && linkMask.source === realText && linkMask.generation === generation
      ? linkMask.spans
      : undefined;
  const haveLinkSpans = linkSpans !== undefined;
  useEffect(() => {
    if (!hasRealTwin || !hasLinks || haveLinkSpans || isWasmScreenMaskUnsupported()) return;
    let cancelled = false;
    void screenMaskViaWasm([realText], 'fixed', { chat: true, remember: false }).then((result) => {
      const spans = result?.spans[0];
      if (cancelled || spans === undefined || generation !== wasmMaskGeneration()) return;
      setLinkMask({ source: realText, generation, spans });
    });
    return () => {
      cancelled = true;
    };
  }, [generation, hasLinks, hasRealTwin, haveLinkSpans, maskEpoch, realText]);
  const realPairs = useMemo(
    () =>
      hasRealTwin ? pairRealPieces(text, realText, blocks, parseMarkdown(realText, { breaks }), linkSpans) : null,
    [blocks, breaks, hasRealTwin, linkSpans, realText, text],
  );
  const referencesMap = useMemo(() => referenceMap(references), [references]);
  const openLink = useCallback(
    (href: string) => dispatch({ type: 'openMarkdownLink', href, external: false }),
    [dispatch],
  );
  const context = useMemo<InlineContext>(
    () => ({
      theme,
      references: referencesMap,
      openLink,
      longPressLink: (href: string, mention?: MentionTarget) =>
        openTranscriptMenu(mention !== undefined ? { href, mention } : { href }),
      selectable,
      wrapCode,
      find,
      strips,
      heading: headingColor ?? theme.foreground,
      strong: headingColor === undefined ? theme.foreground : null,
      inlineCode: codeColor ?? theme.primary,
      body: color ?? theme.prose,
      issueLinkBase,
      realPieces: realPairs?.blocks ?? null,
      realCodeHrefs: realPairs?.codeHrefs ?? null,
      realLinks: realPairs?.links ?? null,
    }),
    [codeColor, color, find, headingColor, issueLinkBase, openLink, realPairs, referencesMap, selectable, strips, theme, wrapCode],
  );
  const arrowInWords = arrow !== undefined && endInWords(blocks);
  const body = (
    <Blocks
      blocks={blocks}
      context={context}
      color={color ?? theme.prose}
      depth={0}
      listDepth={{ ordered: 0, bullet: 0 }}
      arrow={arrowInWords ? arrow : undefined}
    />
  );
  return (
    <View style={styles.root}>
      {arrow !== undefined && !arrowInWords ? <BlockWithArrow arrow={arrow}>{body}</BlockWithArrow> : body}
    </View>
  );
});

const styles = chatTextSheet({
  root: { minWidth: 0, flexShrink: 1 },
  prose: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
  strong: { fontWeight: '600' },
  em: { fontStyle: 'italic' },
  del: { textDecorationLine: 'line-through' },
  inlineCode: { fontFamily: MONO_FONT, fontSize: CODE_SIZE },
  referenceIcon: { width: 13, height: 13, transform: [{ translateY: 2 }] },
  /** The swatch and the room after it (desktop `chip_edges`: the side and 45% more). */
  swatchBox: { width: SWATCH_SIDE + 5, height: SWATCH_SIDE, transform: [{ translateY: 1.5 }] },
  swatch: {
    width: SWATCH_SIDE,
    height: SWATCH_SIDE,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: 'rgba(128, 128, 128, 0.45)',
  },
  questionTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: QUESTION_TAGS.gap,
    paddingHorizontal: QUESTION_TAGS.paddingX,
    borderWidth: 1,
    borderRadius: QUESTION_TAGS.radius,
    transform: [{ translateY: 4 }],
  },
  questionTagLabel: { fontSize: PROSE_SIZE - 1, lineHeight: PROSE_SIZE + 4, fontWeight: '600' },
  flow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  flowRtl: { flexDirection: 'row-reverse' },
  // A list item's marker and its first words, one item of the flow that may shrink and wrap inside the bubble.
  flowLead: { flexDirection: 'row', flexShrink: 1, minWidth: 0 },
  flowLeadWords: { flexShrink: 1 },
  pictureLines: { gap: 6 },
  blockGap: { marginTop: 10.4 },
  headingGap: { marginTop: 20 },
  headingBottom: { marginBottom: 0 },
  heading: { fontWeight: '700' },
  rule: { height: 1 },
  quote: { borderLeftWidth: 2, paddingLeft: 12 },
  quoteRtl: { borderRightWidth: 2, paddingRight: 12 },
  alert: { borderLeftWidth: 2, paddingLeft: 12 },
  alertTitle: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  alertTitleText: { fontSize: PROSE_SIZE, fontWeight: '600', lineHeight: 20 },
  listItem: { flexDirection: 'row' },
  listItemGap: { marginTop: 4 },
  listMarker: { alignItems: 'flex-start' },
  // A right-to-left item: the marker first from the right edge, and the item's own text reads from there.
  listItemRtl: { flexDirection: 'row-reverse' },
  listMarkerRtl: { alignItems: 'flex-end' },
  // A content-sized user bubble needs the body's intrinsic width, not `flex: 1`'s zero basis.
  // Grow still fills an answer's row; shrink keeps long prompts inside their bubble.
  listBody: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  checkbox: {
    width: 13,
    height: 13,
    borderWidth: 1,
    borderRadius: 3,
    marginTop: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBlock: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  codeHeader: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 6,
    borderBottomWidth: 1,
  },
  codeTitle: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1, minWidth: 0 },
  codeHeaderText: { fontFamily: MONO_FONT, fontSize: 11 },
  codeActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  codeAction: { width: 26, height: 26, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  codeBody: { paddingHorizontal: 14, paddingVertical: 12 },
  codeText: { fontFamily: MONO_FONT, fontSize: CODE_SIZE, lineHeight: 17.5, textAlign: 'left', writingDirection: 'ltr' },
  table: { gap: 2 },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1 },
  tableMeasure: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 10000,
    flexDirection: 'row',
    alignItems: 'flex-start',
    opacity: 0,
  },
  tableMeasureColumn: { alignItems: 'flex-start' },
  tableCell: { paddingHorizontal: CELL_PAD_X, paddingVertical: 7 },
  tableText: { fontSize: PROSE_SIZE, lineHeight: 20 },
  right: { alignItems: 'flex-end' },
  center: { alignItems: 'center' },
  tableActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 2 },
  tableAction: {
    minWidth: 26,
    height: 24,
    paddingHorizontal: 5,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tableActionText: { fontSize: 11, fontWeight: '600' },
});
