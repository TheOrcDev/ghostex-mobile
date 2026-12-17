/**
 * The Broadcast mode mask every drawn string goes through (src/broadcast/reactNative.tsx), as a tiny store with no
 * imports: the shim is what every app module gets for `react-native`, so anything it imported that itself imports
 * `react-native` would be a cycle. src/broadcast/drawnMask.ts fills it in.
 */

import type { ScreenMaskKind } from './screenSpans';
import type { CodeRange } from './shellWords';

/**
 * A masked stretch and what is drawn there instead. `kind` and `keep` are the detector's (`ScreenMaskSpan`); a span
 * without them matches exact text (a home folder, a saved username) and is never clipped to a shell word.
 */
export type DrawnSpan = {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
  readonly kind?: ScreenMaskKind;
  readonly keep?: number;
};

export type DrawnMaskState = {
  readonly on: boolean;
  /**
   * Where `text`, drawn as plain text, is private and what is drawn there instead: in order, never overlapping, each
   * clipped to one shell word (src/broadcast/shellWords.ts).
   */
  spans(text: string): readonly DrawnSpan[];
  /**
   * What a reading of a line finds, before any clipping or joining (they may overlap): everything (`values`, with
   * `runnable` the ranges of `text` a shell runs), or only tokens (keys, emails, IPs, home folders, saved names), never
   * `name=value`, for a line read with its code joined to the text around it.
   */
  found(text: string, values: boolean, runnable: readonly CodeRange[]): readonly DrawnSpan[];
  /**
   * `spans`, found on readings of `text`, each clipped to one shell word of `text` (with `code` its code), what a clip
   * cut off read again, joined.
   */
  clip(text: string, code: readonly CodeRange[], spans: readonly DrawnSpan[]): readonly DrawnSpan[];
  /** `text` as Broadcast mode draws it. */
  mask(text: string): string;
  /** Chat Markdown `text` with its private values masked in the source, read as the desktop reads chat Markdown. */
  markdown(text: string): string;
};

const NO_SPANS: readonly DrawnSpan[] = [];

export const DRAWN_MASK_OFF: DrawnMaskState = {
  on: false,
  spans: () => NO_SPANS,
  found: () => NO_SPANS,
  clip: () => NO_SPANS,
  mask: (text) => text,
  markdown: (text) => text,
};

let state: DrawnMaskState = DRAWN_MASK_OFF;
const listeners = new Set<() => void>();

export function drawnMaskState(): DrawnMaskState {
  return state;
}

export function subscribeDrawnMask(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setDrawnMaskState(next: DrawnMaskState): void {
  if (next === state) return;
  state = next;
  for (const listener of [...listeners]) listener();
}

/** `text` with each span drawn as its replacement. */
export function applyDrawnSpans(text: string, spans: readonly DrawnSpan[]): string {
  if (spans.length === 0) return text;
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += text.slice(cursor, span.start) + span.replacement;
    cursor = span.end;
  }
  return out + text.slice(cursor);
}

/**
 * Spread on the nested `Text` that draws an inline code span's code (`<Text {...CODE_SPAN}>`): the masked `Text` reads
 * the line as the desktop's chat core reads drawn Markdown (src/broadcast/markup.ts), with the code span between
 * `CODE_OPEN` and `CODE_CLOSE`, one value whose ends cannot be escaped or crossed (`**Password:** \`abc(123)\``,
 * `` `API_KEY` = `abc123` ``). Nothing extra is drawn.
 */
export const CODE_SPAN_PROP = 'gxCodeSpan';
export const CODE_SPAN = { [CODE_SPAN_PROP]: true } as const;
/**
 * Spread on the `Text` that draws a fenced code block's code (`<Text {...CODE_BLOCK}>`): its whole text is read as code,
 * as the desktop reads a code block, so a mask in it ends where a shell word does (src/broadcast/shellWords.ts).
 */
export const CODE_BLOCK = { [CODE_SPAN_PROP]: 'block' } as const;
/**
 * Spread on the `Text` that draws text a shell runs (`<Text {...RUNNABLE_CODE}>`): a shell, untagged or plain-text fenced
 * block, a shell card's or a tool's command. Read as `CODE_BLOCK`, and as runnable: `;`, `&`, `|`, `<`, `>` and a line
 * end are never masked, even inside quotes (src/broadcast/shellWords.ts).
 */
export const RUNNABLE_CODE = { [CODE_SPAN_PROP]: 'runnable' } as const;

/** Where a code span or block opens and closes in the text the detector reads (`detect::CODE_OPEN`, `CODE_CLOSE`). */
export const CODE_OPEN = '\u0002';
export const CODE_CLOSE = '\u0003';
