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
import { fixedMask, screenKnownValues, screenSpans, type ScreenKnownValue } from './screenSpans';
import { collectPhoneKnownValues } from './wasmMask';

/** Answers kept per mask state; a string longer than `CACHED_CHARS` is worked out each time instead. */
const CACHED_TEXTS = 4_000;
const CACHED_CHARS = 2_000;

/** What the saved computers add to the detector's rules. */
type Saved = {
  readonly known: readonly ScreenKnownValue[];
  /** Saved SSH usernames shorter than the detector's three characters (`pi`), lowercased. */
  readonly shortNames: readonly string[];
  /** The computers' chosen and paired names, lowercased. */
  readonly computerNames: ReadonlySet<string>;
};

const isWordChar = (c: string | undefined) => c !== undefined && /[A-Za-z0-9_]/.test(c);

/**
 * Every span `text` draws masked: home folders as `~`, the desktop detector's spans, and short saved usernames as
 * whole words; overlapping ones join.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the detector's saved values start at three characters, so a computer saved
 * without a name whose user is `pi` showed and announced "Reconnecting to pi"; saved usernames are masked whatever
 * their length, as whole words (Astra sixteenth check).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: computer names stay readable (OrcDev). A computer named `buildbox` whose SSH host
 * is `buildbox` lost its name to the host mask on its tab (Astra sixteenth check), so a saved value is not masked where
 * it is exactly a computer's chosen or paired name; anything around it (`deploy@buildbox`, an IP) still is.
 */
function drawnSpans(text: string, saved: Saved): DrawnSpan[] {
  const found: DrawnSpan[] = homePathSpans(text).map((home) => ({ ...home, replacement: '~' }));
  const isComputerName = (start: number, end: number) => saved.computerNames.has(text.slice(start, end).toLowerCase());
  for (const span of screenSpans(text, saved.known)) {
    if (span.kind === 'known' && isComputerName(span.start, span.end)) continue;
    found.push({ start: span.start, end: span.end, replacement: fixedMask(text.slice(span.start, span.end), span) });
  }
  if (saved.shortNames.length > 0) {
    // ASCII only, so every index stays the text's own.
    const lower = text.replace(/[A-Z]/g, (c) => c.toLowerCase());
    for (const name of saved.shortNames) {
      for (let at = lower.indexOf(name); at >= 0; at = lower.indexOf(name, at + 1)) {
        const end = at + name.length;
        if (isWordChar(text[at - 1]) || isWordChar(text[end]) || isComputerName(at, end)) continue;
        found.push({ start: at, end, replacement: MASK_DOTS });
      }
    }
  }
  if (found.length < 2) return found;
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: DrawnSpan[] = [];
  for (const span of found) {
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
  const machines = useMachinesStore.getState().machines;
  const shortNames = new Set<string>();
  const computerNames = new Set<string>();
  for (const machine of machines) {
    const user = machine.username.trim();
    if (user.length > 0 && Array.from(user).length < 3) shortNames.add(user.toLowerCase());
    for (const name of [machine.name, machine.computerName ?? '']) {
      if (name.trim().length > 0) computerNames.add(name.trim().toLowerCase());
    }
  }
  return { known: screenKnownValues(collectPhoneKnownValues()), shortNames: [...shortNames], computerNames };
}

function maskState(): DrawnMaskState {
  if (useSyncedEntriesStore.getState().values[SCREENSHOT_MODE_SYNC_KEY] !== true) return DRAWN_MASK_OFF;
  const saved = savedValues();
  const cache = new Map<string, DrawnSpan[]>();
  const spans = (text: string): readonly DrawnSpan[] => {
    if (text.length === 0) return [];
    if (text.length > CACHED_CHARS) return drawnSpans(text, saved);
    const hit = cache.get(text);
    if (hit !== undefined) {
      cache.delete(text);
      cache.set(text, hit);
      return hit;
    }
    const fresh = drawnSpans(text, saved);
    cache.set(text, fresh);
    if (cache.size > CACHED_TEXTS) cache.delete(cache.keys().next().value as string);
    return fresh;
  };
  return { on: true, spans, mask: (text) => applyDrawnSpans(text, spans(text)) };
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
