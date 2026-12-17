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
import { homePathSpans } from './mask';
import { fixedMask, screenKnownValues, screenSpans, type ScreenKnownValue } from './screenSpans';
import { collectPhoneKnownValues } from './wasmMask';

/** Answers kept per mask state; a string longer than `CACHED_CHARS` is worked out each time instead. */
const CACHED_TEXTS = 4_000;
const CACHED_CHARS = 2_000;

/** Every span `text` draws masked: home folders as `~`, then the desktop detector's spans; overlapping ones join. */
function drawnSpans(text: string, known: readonly ScreenKnownValue[]): DrawnSpan[] {
  const found: DrawnSpan[] = homePathSpans(text).map((home) => ({ ...home, replacement: '~' }));
  for (const span of screenSpans(text, known)) {
    found.push({ start: span.start, end: span.end, replacement: fixedMask(text.slice(span.start, span.end), span) });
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

function maskState(): DrawnMaskState {
  if (useSyncedEntriesStore.getState().values[SCREENSHOT_MODE_SYNC_KEY] !== true) return DRAWN_MASK_OFF;
  const known = screenKnownValues(collectPhoneKnownValues());
  const cache = new Map<string, DrawnSpan[]>();
  const spans = (text: string): readonly DrawnSpan[] => {
    if (text.length === 0) return [];
    if (text.length > CACHED_CHARS) return drawnSpans(text, known);
    const hit = cache.get(text);
    if (hit !== undefined) {
      cache.delete(text);
      cache.set(text, hit);
      return hit;
    }
    const fresh = drawnSpans(text, known);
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
