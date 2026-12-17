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
  /** `text` as Broadcast mode draws it. */
  mask(text: string): string;
};

const NO_SPANS: readonly DrawnSpan[] = [];

export const DRAWN_MASK_OFF: DrawnMaskState = { on: false, spans: () => NO_SPANS, mask: (text) => text };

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
