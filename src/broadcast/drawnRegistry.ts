/**
 * The Broadcast mode mask every drawn string goes through (src/broadcast/reactNative.tsx), as a tiny store with no
 * imports: the shim is what every app module gets for `react-native`, so anything it imported that itself imports
 * `react-native` would be a cycle. src/broadcast/drawnMask.ts fills it in.
 */

export type DrawnSpan = { readonly start: number; readonly end: number; readonly replacement: string };

export type DrawnMaskState = {
  readonly on: boolean;
  /** Where `text` is private and what is drawn there instead: in order, never overlapping. */
  spans(text: string): readonly DrawnSpan[];
  /**
   * Like `spans`, but only tokens (keys, emails, IPs, home folders, saved names), never `name=value`: for a line read with
   * its code spans joined to the text around them.
   */
  tokenSpans(text: string): readonly DrawnSpan[];
  /** `text` as Broadcast mode draws it. */
  mask(text: string): string;
  /** Chat Markdown `text` with its private values masked in the source, read as the desktop reads chat Markdown. */
  markdown(text: string): string;
};

const NO_SPANS: readonly DrawnSpan[] = [];

export const DRAWN_MASK_OFF: DrawnMaskState = {
  on: false,
  spans: () => NO_SPANS,
  tokenSpans: () => NO_SPANS,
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
 * the line twice, as the desktop's chat core reads drawn Markdown (src/broadcast/markup.ts): with the code span between
 * backticks, one quoted value whose ends cannot be escaped (`**Password:** \`abc(123)\``, `` `API_KEY` = `abc123` ``),
 * and with code spans joined to the text around them for tokens only (``10.20.`30`.40``). A backtick inside code is read
 * as text, never as a quote. Nothing extra is drawn.
 */
export const CODE_SPAN_PROP = 'gxCodeSpan';
export const CODE_SPAN = { [CODE_SPAN_PROP]: true } as const;

/** Stands in the text the detector reads for a backtick that is text, not a code span's end (`markup.rs`). */
export const LITERAL_BACKTICK = '\u0001';
