/**
 * Keeps the drawn-text mask (drawnRegistry.ts) in step with Broadcast mode and the saved computers. Imported once by
 * index.ts before the app renders.
 *
 * The detector is the synchronous port of the desktop's `screen_spans` (screenSpans.ts), plus the phone's home folder
 * rule (`homePathSpans`), so a string is masked in the same render that draws it and never flashes.
 */

import { useMachinesStore } from '../machines/store';
import { SCREENSHOT_MODE_SYNC_KEY } from '../settingsSync/broadcastMode';
import { useSyncedEntriesStore } from '../settingsSync/syncedEntries';
import {
  applyDrawnSpans,
  DRAWN_MASK_OFF,
  setDrawnMaskState,
  type DrawnMaskState,
  type DrawnSpan,
} from './drawnRegistry';
import { homePathSpans, MASK_DOTS } from './mask';
import { markdownSpans } from './markup';
import {
  applyScreenSpans,
  fixedMask,
  readingSpans,
  screenKnownValues,
  tokenSpans,
  type ScreenKnownValue,
  type ScreenMaskSpan,
} from './screenSpans';
import { shellWordPieces, type CodeRange, type ReRead } from './shellWords';
import { collectPhoneKnownValues } from './wasmMask';

const NO_CODE: readonly CodeRange[] = [];

/** Answers kept per mask state; a string longer than `CACHED_CHARS` is worked out each time instead. */
const CACHED_TEXTS = 4_000;
const CACHED_CHARS = 2_000;

/** What the saved computers add to the detector's rules. */
type Saved = {
  readonly known: readonly ScreenKnownValue[];
  /** Saved SSH usernames shorter than the detector's three characters (`pi`), lowercased. */
  readonly shortNames: readonly string[];
};

/** A letter, digit, mark or `_` in any script: what a short name may not touch to count as a whole word. */
const WORD_CHAR = /^[\p{L}\p{N}\p{M}_]$/u;

function codePointBefore(text: string, at: number): string | undefined {
  if (at <= 0) return undefined;
  const low = text.charCodeAt(at - 1);
  return low >= 0xdc00 && low <= 0xdfff && at >= 2 ? text.slice(at - 2, at) : text[at - 1];
}

function codePointFrom(text: string, at: number): string | undefined {
  const point = text.codePointAt(at);
  return point === undefined ? undefined : String.fromCodePoint(point);
}

const isWordChar = (c: string | undefined) => c !== undefined && WORD_CHAR.test(c);

/** Spaces the detector should read as a plain space (an inline code span is drawn between no-break spaces). */
const OTHER_SPACES = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]/g;

/** `text` lowercased wherever that keeps its length, so every index stays the text's own. */
function lowerInPlace(text: string): string {
  return text.replace(/[\s\S]/gu, (c) => {
    const lower = c.toLowerCase();
    return lower.length === c.length ? lower : c;
  });
}

/**
 * Every span `text` draws masked: home folders as `~`, the desktop detector's spans, and short saved usernames as
 * whole words; they may overlap. Computer names drawn as labels opt out in src/broadcast/ComputerName.tsx.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the detector's saved values start at three characters, so a computer saved
 * without a name whose user is `pi` showed and announced "Reconnecting to pi"; saved usernames are masked whatever
 * their length, as whole words in any script, so `pi` does not mask `piñata` (Astra sixteenth and seventeenth checks).
 */
function foundSpans(text: string, saved: Saved, values: boolean, runnable: readonly CodeRange[]): DrawnSpan[] {
  // Same length, so the spans index `text` itself.
  const read = text.replace(OTHER_SPACES, ' ');
  const found: DrawnSpan[] = homePathSpans(read).map((home) => ({ ...home, replacement: '~' }));
  for (const span of values ? readingSpans(read, saved.known, true, runnable) : tokenSpans(read, saved.known)) {
    found.push({ ...span, replacement: fixedMask(text.slice(span.start, span.end), span) });
  }
  if (saved.shortNames.length > 0) {
    const lower = lowerInPlace(read);
    for (const name of saved.shortNames) {
      for (let at = lower.indexOf(name); at >= 0; at = lower.indexOf(name, at + 1)) {
        const end = at + name.length;
        if (isWordChar(codePointBefore(read, at)) || isWordChar(codePointFrom(read, end))) continue;
        found.push({ start: at, end, replacement: MASK_DOTS });
      }
    }
  }
  return found;
}

/**
 * `found` (from readings of `text`) with every detector span clipped to one shell word of `text`, whose code is `code`,
 * what a clip cut off read again (`reRead`), and drawn again for what is left; then joined, overlapping ones drawn as
 * the first one's mask.
 */
function clipSpans(text: string, code: readonly CodeRange[], found: readonly DrawnSpan[], reRead: ReRead): DrawnSpan[] {
  const kept: DrawnSpan[] = [];
  const detected: ScreenMaskSpan[] = [];
  for (const span of found) {
    if (span.kind === undefined) kept.push(span);
    else detected.push({ start: span.start, end: span.end, keep: span.keep ?? 0, kind: span.kind });
  }
  for (const pieces of shellWordPieces(text, code, detected, reRead)) {
    for (const piece of pieces) {
      // A value cut in pieces (`10.20.`30`.40`, a code span's ends kept) is drawn as plain masks, as the desktop draws a
      // value cut by markup, so no piece reads as its kind.
      const span: ScreenMaskSpan = pieces.length > 1 ? { ...piece, keep: 0, kind: 'value' } : piece;
      kept.push({ ...span, replacement: fixedMask(text.slice(span.start, span.end), span) });
    }
  }
  if (kept.length < 2) return kept;
  kept.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: DrawnSpan[] = [];
  for (const span of kept) {
    const last = spans[spans.length - 1];
    if (last !== undefined && span.start < last.end) {
      // Two rules overlap: the first one's mask covers both, so no end of either shows.
      if (span.end > last.end) spans[spans.length - 1] = { ...last, end: span.end };
      continue;
    }
    spans.push(span);
  }
  return spans;
}

function savedValues(): Saved {
  const shortNames = new Set<string>();
  for (const machine of useMachinesStore.getState().machines) {
    const user = machine.username.trim();
    if (user.length > 0 && Array.from(user).length < 3) shortNames.add(user.toLowerCase());
  }
  return { known: screenKnownValues(collectPhoneKnownValues()), shortNames: [...shortNames] };
}

function maskState(): DrawnMaskState {
  if (useSyncedEntriesStore.getState().values[SCREENSHOT_MODE_SYNC_KEY] !== true) return DRAWN_MASK_OFF;
  const saved = savedValues();
  const reRead: ReRead = (text, runnable) => readingSpans(text.replace(OTHER_SPACES, ' '), saved.known, true, runnable);
  const plain = (text: string) => clipSpans(text, NO_CODE, foundSpans(text, saved, true, NO_CODE), reRead);
  const cache = new Map<string, DrawnSpan[]>();
  const spans = (text: string): readonly DrawnSpan[] => {
    if (text.length === 0) return [];
    if (text.length > CACHED_CHARS) return plain(text);
    const hit = cache.get(text);
    if (hit !== undefined) {
      cache.delete(text);
      cache.set(text, hit);
      return hit;
    }
    const fresh = plain(text);
    cache.set(text, fresh);
    if (cache.size > CACHED_TEXTS) cache.delete(cache.keys().next().value as string);
    return fresh;
  };
  const detect = {
    reading: reRead,
    tokens: (text: string) => tokenSpans(text.replace(OTHER_SPACES, ' '), saved.known),
  };
  return {
    on: true,
    spans,
    mask: (text) => applyDrawnSpans(text, spans(text)),
    found: (text, values, runnable) => foundSpans(text, saved, values, runnable),
    clip: (text, code, found) => clipSpans(text, code, found, reRead),
    markdown: (text) => applyScreenSpans(text, markdownSpans(text, detect)),
  };
}

let installed = false;

export function installDrawnMask(): void {
  if (installed) return;
  installed = true;
  setDrawnMaskState(maskState());
  useSyncedEntriesStore.subscribe((now, before) => {
    if (now.values[SCREENSHOT_MODE_SYNC_KEY] !== before.values[SCREENSHOT_MODE_SYNC_KEY])
      setDrawnMaskState(maskState());
  });
  useMachinesStore.subscribe((now, before) => {
    if (now.machines === before.machines) return;
    if (useSyncedEntriesStore.getState().values[SCREENSHOT_MODE_SYNC_KEY] === true) setDrawnMaskState(maskState());
  });
}
