/**
 * Bridge to the shared Rust Broadcast-mode screen detector exported by the chat WASM core
 * (`screenMask` -> `gx_screen_mask`, `setKnownValues` -> `gx_set_known_values`, and
 * `realSelection` -> `gx_real_selection`, built by `cargo xtask build-mobile-chat-wasm`).
 *
 * CDXC:ScreenshotMode 2026-12-16 WHY:
 * Until the desktop PR merges and `assets/chat-core/chat-core.html` is rebuilt, the bundled WASM
 * page does not handle `screenMask`, `setKnownValues`, or `realSelection`. Such a page answers
 * `unknownOp`, and only that answer marks the page unsupported, so callers use
 * `src/broadcast/mask.ts` instead for that page.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY:
 * Any failed call (the 20 s start wait Android hits on every return from the background, a page
 * reload) used to mark the page unsupported for good, which moved every screen to the weaker
 * TypeScript detector and stopped the private values from reaching the chat core, so saved hosts
 * and SSH users showed in chat (phone review 3). Now any other failure fails closed (the text draws
 * as nothing, or the caller's generic words) and the next ready page is asked again. Each page gets
 * the private values when it becomes ready, and every mask call waits until the current page has
 * them, so no mask is ever made without them.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { getKnownMaskValues, maskScreenText, maskTerminalLinePreserveCells, useKnownMaskValues } from './mask';
import { wasmCoreBridge } from '../chat/rust/wasm-core/bridge';
import { useMachinesStore } from '../machines/store';
import { isBroadcastModeOn, useBroadcastMode } from '../settingsSync/broadcastMode';
import { isLoopbackHost } from '../webPreview/urls';

export type WasmScreenMaskStyle = 'fixed' | 'cells';

export type WasmScreenMaskSpan = {
  readonly start: number;
  readonly end: number;
  readonly keep: number;
  readonly kind: string;
};

export type WasmScreenMaskResult = {
  readonly texts: readonly string[];
  readonly spans: readonly (readonly WasmScreenMaskSpan[])[];
};

export type WasmKnownValue = {
  readonly text: string;
  readonly kind?: 'value' | 'homeFolder';
};

export type WasmRealSelectionResult = {
  readonly text: string;
  readonly mapped: boolean;
};

export type CachedWasmScreenMask = {
  readonly text: string;
  readonly spans: readonly WasmScreenMaskSpan[];
};

export type WasmScreenMaskOptions = {
  /** Chat Markdown (`"chat": true`): keeps `ghostex-run:` addresses and fence `run` values real. */
  readonly chat?: boolean;
  /**
   * `false` keeps the answer out of the shared cache: a caller that keeps its own answer (a whole
   * message's real text, `Markdown.tsx`) would push out the titles and rows every screen draws from it.
   */
  readonly remember?: boolean;
};

const MAX_FIXED_MASK_CACHE = 2048;
const fixedMaskCache = new Map<string, CachedWasmScreenMask>();
const knownValuesListeners = new Set<() => void>();
const epochListeners = new Set<() => void>();
const generationListeners = new Set<() => void>();

let unsupportedAtReload = -1;
let initialized = false;
/** The private values the phone wants masked now, as the `setKnownValues` argument. */
let wantedKnownJson = JSON.stringify({ values: [] });
/** The private values the page of generation `page` (the bridge's `callOnPage`) acknowledged. */
let appliedKnown: { json: string; page: number } | null = null;
let applyingKnown: { json: string; promise: Promise<boolean> } | null = null;
/** Goes up each time a page acknowledges the private values the phone wants (`currentMaskAck`). */
let ackSequence = 0;
/** Goes up each time the private values change: every mask made before is stale. */
let cacheGeneration = 0;
/** Goes up when a page becomes ready, takes new private values, or turns out unsupported. */
let maskEpoch = 0;

function fixedCacheKey(source: string, chat = false): string {
  return `${chat ? 'c:' : 'p:'}${source}`;
}

function rememberFixedMask(source: string, entry: CachedWasmScreenMask, chat = false): void {
  const key = fixedCacheKey(source, chat);
  if (fixedMaskCache.has(key)) fixedMaskCache.delete(key);
  fixedMaskCache.set(key, entry);
  if (fixedMaskCache.size > MAX_FIXED_MASK_CACHE) {
    const oldest = fixedMaskCache.keys().next().value;
    if (oldest !== undefined) fixedMaskCache.delete(oldest);
  }
}

function bumpEpoch(): void {
  maskEpoch += 1;
  for (const listener of [...epochListeners]) listener();
}

/**
 * The private values changed: every mask made with the old ones is dropped at once.
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: the cache used to empty only once a page acknowledged the new values, so a
 * title masked before `buildbox` was saved as a host kept drawing `buildbox` while the page reloaded, and for good if
 * `setKnownValues` failed (Astra fifth check). The masks go the moment the values change, everything drawn from them
 * draws nothing until masks made with the new values come, and a failed `setKnownValues` leaves it that way.
 */
function invalidateMasks(): void {
  fixedMaskCache.clear();
  cacheGeneration += 1;
  bumpEpoch();
  for (const listener of [...generationListeners]) listener();
}

/** Subscribes to every change of `wasmMaskGeneration`: text masked and written out before it must be masked again. */
export function subscribeMaskGeneration(listener: () => void): () => void {
  generationListeners.add(listener);
  return () => {
    generationListeners.delete(listener);
  };
}

function isUnknownOp(error: unknown): boolean {
  return (
    error !== null && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'unknownOp'
  );
}

/** Returns the cached `fixed`-style `screenMask` answer for `text`, if already resolved. */
function cachedWasmScreenMask(text: string, options?: WasmScreenMaskOptions): CachedWasmScreenMask | undefined {
  return fixedMaskCache.get(fixedCacheKey(text, options?.chat === true));
}

/** Subscribes to notifications fired whenever a page takes the phone's private values (`setKnownValues`). */
export function subscribeKnownValuesApplied(listener: () => void): () => void {
  knownValuesListeners.add(listener);
  return () => {
    knownValuesListeners.delete(listener);
  };
}

/**
 * A number that goes up whenever a mask asked for earlier might answer differently now (a page
 * became ready, took new private values, or turned out unsupported). Hooks that found no mask ask
 * again when it moves.
 */
export function useWasmMaskEpoch(): number {
  return useSyncExternalStore(
    (listener) => {
      epochListeners.add(listener);
      return () => {
        epochListeners.delete(listener);
      };
    },
    () => maskEpoch,
  );
}

/** Goes up each time new private values make earlier masks stale; a mask kept from an older one must not be drawn. */
export function wasmMaskGeneration(): number {
  return cacheGeneration;
}

/** Whether the current chat-core page lacks the `screenMask` WASM op (it answered `unknownOp`). */
export function isWasmScreenMaskUnsupported(): boolean {
  return isUnsupported();
}

/**
 * Masks a list of strings through Rust's `screenMask` for non-React callers while Broadcast mode is
 * on. `null` when they could not be masked (the page did not answer, or not within `timeoutMs`):
 * the caller shows generic words, never the raw text. A page without `screenMask` (`unknownOp`)
 * uses the TypeScript detector.
 */
export async function maskScreenTextsAsync(
  texts: readonly string[],
  options?: WasmScreenMaskOptions & {
    readonly timeoutMs?: number;
    /** Mask even when Broadcast mode reads off (the caller decided, `broadcastModeForOutsideText`). */
    readonly always?: boolean;
  },
): Promise<string[] | null> {
  if ((options?.always !== true && !isBroadcastModeOn()) || texts.length === 0) return [...texts];
  const asked = screenMaskViaWasm(texts, 'fixed', options);
  const result =
    options?.timeoutMs === undefined
      ? await asked
      : await Promise.race([
          asked,
          new Promise<null>((resolve) => {
            setTimeout(() => resolve(null), options.timeoutMs);
          }),
        ]);
  if (result !== null && result.texts.length === texts.length) return [...result.texts];
  if (isUnsupported()) {
    const known = getKnownMaskValues();
    return texts.map((text) => (text.length > 0 ? maskScreenText(text, known) : text));
  }
  return null;
}

/** Masks one string through `screenMask` for non-React callers; `null` when it could not be masked. */
export async function maskScreenTextAsync(
  text: string,
  options?: WasmScreenMaskOptions & { readonly timeoutMs?: number },
): Promise<string | null> {
  if (!isBroadcastModeOn() || text.length === 0) return text;
  const masked = await maskScreenTextsAsync([text], options);
  return masked?.[0] ?? null;
}

/**
 * Fixed-width display mask for one span reported by `screenMask` (`packages/gx-chat-core/src/screen_mask/render.rs`
 * `push_fixed`), used to tell a masked value from one drawn as it is when mapping links (`Markdown.tsx`).
 */
export function wasmSpanReplacement(source: string, span: WasmScreenMaskSpan): string {
  const body = source.slice(span.start, span.end);
  switch (span.kind) {
    case 'Email': {
      const at = body.indexOf('@');
      if (at > 0) {
        const local = [...body.slice(0, at)];
        return `${local[0]}•••${local.length > 1 ? local[local.length - 1] : ''}@•••••.•••`;
      }
      return '••••••••';
    }
    case 'Target':
      return '•••@•••';
    case 'Ipv4':
      return '•••.•••.•••.•••';
    case 'Ipv6':
      return '••••:••••::••••';
    case 'HomeFolder':
      return '~';
    case 'PrivateKey':
      return '••••••••';
    default: {
      // `Reference(group)`: the group's number after the mask (`push_fixed`, CDXC:ScreenshotMode 2026-12-19).
      const reference = /^Reference\((\d+)\)$/.exec(span.kind);
      if (reference !== null) return reference[1] === '0' ? '••••••••' : `••••••••${reference[1]}`;
      const keep = Math.max(0, Math.min(span.keep, body.length));
      return `${body.slice(0, keep)}••••••••`;
    }
  }
}

function isUnsupported(): boolean {
  return unsupportedAtReload === wasmCoreBridge.reloadKey();
}

function markUnsupported(): void {
  if (isUnsupported()) return;
  unsupportedAtReload = wasmCoreBridge.reloadKey();
  invalidateMasks();
}

/**
 * The acknowledgement under which the ready page holds the private values the phone wants masked now, or null while
 * it does not (not acknowledged yet, failed, or a page since). A chat masked after it is masked with them (host.ts).
 */
export function currentMaskAck(): number | null {
  return appliedKnown !== null &&
    appliedKnown.json === wantedKnownJson &&
    appliedKnown.page === wasmCoreBridge.currentPage()
    ? ackSequence
    : null;
}

/**
 * Makes sure the current page holds the phone's private values before anything is masked there.
 * `false` when it could not be told (not answering, or unsupported): the mask then fails closed.
 */
function ensureKnownValues(): Promise<boolean> {
  const json = wantedKnownJson;
  /*
   * CDXC:ScreenshotMode 2026-12-19 WHY: one update at a time. Values A acknowledged, then B sent and A wanted again
   * before B answered, used to count A as held although the page was about to take B, which it then kept (CodeRabbit
   * review). A different update under way is waited for first, and after each answer the latest wanted values are
   * sent if they changed meanwhile.
   */
  if (applyingKnown !== null) {
    if (applyingKnown.json === json) return applyingKnown.promise;
    return applyingKnown.promise.then(() => ensureKnownValues());
  }
  const page = wasmCoreBridge.currentPage();
  if (page !== null && appliedKnown !== null && appliedKnown.json === json && appliedKnown.page === page) {
    return Promise.resolve(true);
  }
  const promise = (async (): Promise<boolean> => {
    try {
      const answer = await wasmCoreBridge.callOnPage({ op: 'setKnownValues', args: [json] });
      appliedKnown = { json, page: answer.page };
      ackSequence += 1;
      for (const listener of [...knownValuesListeners]) listener();
      bumpEpoch();
      return true;
    } catch (error) {
      if (isUnknownOp(error)) markUnsupported();
      return false;
    }
  })();
  applyingKnown = { json, promise };
  void promise.then((ok) => {
    if (applyingKnown?.promise === promise) applyingKnown = null;
    if (ok && wantedKnownJson !== json) void ensureKnownValues();
  });
  return promise;
}

/**
 * Calls the WASM core's `screenMask` (`gx_screen_mask`) op. `null` when the page has no such op
 * (see `isWasmScreenMaskUnsupported`) or did not answer; callers then draw nothing for the text.
 */
export async function screenMaskViaWasm(
  texts: readonly string[],
  style: WasmScreenMaskStyle = 'fixed',
  options?: WasmScreenMaskOptions,
): Promise<WasmScreenMaskResult | null> {
  if (texts.length === 0) return { texts: [], spans: [] };
  if (isUnsupported()) return null;
  const chat = options?.chat === true;
  if (style === 'fixed') {
    const cached = texts.map((text) => fixedMaskCache.get(fixedCacheKey(text, chat)));
    if (cached.every((entry): entry is CachedWasmScreenMask => entry !== undefined)) {
      return {
        texts: cached.map((entry) => entry.text),
        spans: cached.map((entry) => entry.spans),
      };
    }
  }
  /*
   * CDXC:ScreenshotMode 2026-12-19 WHY: a request made during a reload's wait was posted to the new page before that
   * page had the private values, and its unmasked answer was cached (Astra review). An answer counts only when the
   * page that gave it had acknowledged the private values first (answers come back in the order the page took the
   * requests); otherwise it is dropped and asked once more after the values reach that page. An answer made while
   * the private values changed (`invalidateMasks`) is dropped the same way.
   */
  let raw: unknown = undefined;
  let generation = cacheGeneration;
  for (let attempt = 0; raw === undefined; attempt += 1) {
    if (attempt === 2) return null;
    generation = cacheGeneration;
    if (!(await ensureKnownValues())) return null;
    let answer: { value: unknown; page: number };
    try {
      answer = await wasmCoreBridge.callOnPage({
        op: 'screenMask',
        args: [JSON.stringify({ texts, style, ...(chat ? { chat: true } : {}) })],
      });
    } catch (error) {
      if (isUnknownOp(error)) markUnsupported();
      return null;
    }
    if (
      appliedKnown !== null &&
      appliedKnown.page === answer.page &&
      appliedKnown.json === wantedKnownJson &&
      generation === cacheGeneration
    ) {
      raw = answer.value ?? null;
    }
  }
  const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
  if (parsed === null || typeof parsed !== 'object' || !('ok' in parsed)) return null;
  const ok = (parsed as { ok?: unknown }).ok;
  if (ok === null || typeof ok !== 'object' || !('texts' in ok) || !('spans' in ok)) return null;
  const result = ok as WasmScreenMaskResult;
  if (result.texts.length !== texts.length || result.spans.length !== texts.length) return null;
  if (style === 'fixed' && options?.remember !== false && generation === cacheGeneration) {
    texts.forEach((source, index) => {
      rememberFixedMask(source, { text: result.texts[index]!, spans: result.spans[index]! }, chat);
    });
  }
  return result;
}

/**
 * Sets the phone's private values (saved computer hosts and SSH usernames; never computer names)
 * and gives them to the page (`setKnownValues`, `gx_set_known_values`), so chat transcripts and
 * `screenMask` mask them everywhere inside the hidden WebView.
 */
export async function pushKnownValuesToWasm(values: readonly WasmKnownValue[]): Promise<void> {
  const json = JSON.stringify({ values });
  if (json !== wantedKnownJson) {
    wantedKnownJson = json;
    invalidateMasks();
  }
  if (isUnsupported()) return;
  await ensureKnownValues();
}

/** The last mask a hook drew for a text, kept while its cache entry is pushed out and asked for again. */
type LastGood = { readonly source: string; readonly chat: boolean; readonly generation: number; readonly text: string };

/**
 * Masks one drawn string through Rust's `screenMask` while Broadcast mode is on. Draws nothing
 * until the answer is in, so Rust-only secrets never flash; asks again whenever the answer is
 * missing (pushed out of the cache, a reloaded page, a failed call once the next page is ready).
 * A page without `screenMask` uses the TypeScript detector.
 */
export function useWasmMaskedText(text: string, options?: WasmScreenMaskOptions): string {
  const broadcastMode = useBroadcastMode();
  const known = useKnownMaskValues();
  const epoch = useWasmMaskEpoch();
  const chat = options?.chat === true;
  const [, setRev] = useState(0);
  const lastGood = useRef<LastGood | null>(null);
  const cached = broadcastMode && text.length > 0 ? cachedWasmScreenMask(text, { chat }) : undefined;
  if (cached !== undefined) lastGood.current = { source: text, chat, generation: cacheGeneration, text: cached.text };
  const keptNow = lastGood.current;
  const keptFits =
    keptNow !== null && keptNow.source === text && keptNow.chat === chat && keptNow.generation === cacheGeneration;
  // The hook keeps its own answer, so a cache entry pushed out by others does not make it ask again and again.
  const missing = broadcastMode && text.length > 0 && cached === undefined && !keptFits && !isUnsupported();
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    const generation = cacheGeneration;
    void screenMaskViaWasm([text], 'fixed', { chat }).then((result) => {
      const masked = result?.texts[0];
      if (cancelled || masked === undefined || generation !== cacheGeneration) return;
      lastGood.current = { source: text, chat, generation, text: masked };
      setRev((rev) => rev + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [missing, chat, text, epoch]);
  if (!broadcastMode || text.length === 0) return text;
  if (cached !== undefined) return cached.text;
  const kept = lastGood.current;
  if (kept !== null && kept.source === text && kept.chat === chat && kept.generation === cacheGeneration) {
    return kept.text;
  }
  return isUnsupported() ? maskScreenText(text, known) : '';
}

/**
 * Batch-masks a list of drawn strings through Rust's `screenMask` while Broadcast mode is on.
 * Returns a lookup function mapping each raw string to its masked drawn form ('' until known), and
 * asks again for any string whose answer is missing, as `useWasmMaskedText` does.
 */
export function useWasmMaskedTexts(
  texts: readonly string[],
  options?: WasmScreenMaskOptions,
): (text: string) => string {
  const broadcastMode = useBroadcastMode();
  const known = useKnownMaskValues();
  const epoch = useWasmMaskEpoch();
  const chat = options?.chat === true;
  const [rev, setRev] = useState(0);
  const lastGood = useRef<{ generation: number; texts: Map<string, string> }>({ generation: -1, texts: new Map() });
  const distinct = useMemo(() => [...new Set(texts.filter((value) => value.length > 0))], [texts]);
  if (lastGood.current.generation !== cacheGeneration) {
    lastGood.current = { generation: cacheGeneration, texts: new Map() };
  }
  const kept = lastGood.current.texts;
  const missing: string[] = [];
  if (broadcastMode && !isUnsupported()) {
    for (const value of distinct) {
      const entry = cachedWasmScreenMask(value, { chat });
      if (entry !== undefined) kept.set(value, entry.text);
      else if (!kept.has(value)) missing.push(value);
    }
    // Only the strings this list still draws are kept.
    if (kept.size > distinct.length * 2 + 64) {
      const drawn = new Set(distinct);
      for (const value of [...kept.keys()]) if (!drawn.has(value)) kept.delete(value);
    }
  }
  const missingKey = missing.join('\u0000');
  /*
   * CDXC:ScreenshotMode 2026-12-19 WHY: a list with more distinct strings than the shared cache holds pushed out its
   * own answers with each request, found them missing on the next render, and asked again forever (Astra review). The
   * hook keeps every answer it gets in `kept`, so each string is asked for once per private-values generation.
   */
  useEffect(() => {
    if (missing.length === 0) return;
    let cancelled = false;
    const generation = cacheGeneration;
    const map = kept;
    void screenMaskViaWasm(missing, 'fixed', { chat }).then((result) => {
      if (cancelled || result === null || generation !== cacheGeneration) return;
      missing.forEach((value, index) => {
        const masked = result.texts[index];
        if (masked !== undefined) map.set(value, masked);
      });
      setRev((value) => value + 1);
    });
    return () => {
      cancelled = true;
    };
    // `missingKey` stands for `missing`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey, chat, epoch]);
  return useMemo(() => {
    if (!broadcastMode) return (value: string) => value;
    const unsupported = isUnsupported();
    return (value: string) => {
      if (value.length === 0) return value;
      const entry = cachedWasmScreenMask(value, { chat });
      if (entry !== undefined) return entry.text;
      const last = kept.get(value);
      if (last !== undefined) return last;
      return unsupported ? maskScreenText(value, known) : '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcastMode, chat, known, rev, epoch, missingKey, kept]);
}

/**
 * Masks terminal lines with Rust's detector in `cells` style (one character per cell), as the desktop masks its
 * terminal rows (`broadcast_row_masks` in apps/desktop/src/terminal_element.rs, `MaskStyle::Cells`).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: the Session Wall's previews used the TypeScript detector, which misses Rust-only
 * kinds such as an unsaved `deploy@buildbox` (Astra review). Lines repeat from one refresh to the next, so each line is
 * asked for once and kept; a line still waiting draws the previous refresh's masked line in its place (or nothing),
 * never its own text. A page without `screenMask` (`unknownOp`) uses the TypeScript cell-preserving detector.
 */
export function useWasmMaskedLines(lines: readonly string[]): readonly string[] {
  const broadcastMode = useBroadcastMode();
  const known = useKnownMaskValues();
  const epoch = useWasmMaskEpoch();
  const [, setRev] = useState(0);
  const store = useRef<{ generation: number; lines: Map<string, string>; shown: readonly string[] }>({
    generation: -1,
    lines: new Map(),
    shown: [],
  });
  if (store.current.generation !== cacheGeneration) {
    store.current = { generation: cacheGeneration, lines: new Map(), shown: [] };
  }
  const kept = store.current.lines;
  const unsupported = isUnsupported();
  const missing =
    broadcastMode && !unsupported ? [...new Set(lines.filter((line) => line.length > 0 && !kept.has(line)))] : [];
  const missingKey = missing.join('\u0000');
  useEffect(() => {
    if (missing.length === 0) return;
    let cancelled = false;
    const generation = cacheGeneration;
    const map = kept;
    void screenMaskViaWasm(missing, 'cells').then((result) => {
      if (cancelled || result === null || generation !== cacheGeneration) return;
      missing.forEach((line, index) => {
        const masked = result.texts[index];
        if (masked !== undefined) map.set(line, masked);
      });
      if (map.size > Math.max(256, lines.length * 4)) {
        const drawn = new Set(lines);
        for (const line of [...map.keys()]) if (!drawn.has(line)) map.delete(line);
      }
      setRev((rev) => rev + 1);
    });
    return () => {
      cancelled = true;
    };
    // `missingKey` stands for `missing`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey, epoch]);
  if (!broadcastMode) return lines;
  if (unsupported) return lines.map((line) => (line.length > 0 ? maskTerminalLinePreserveCells(line, known) : line));
  const previous = store.current.shown;
  const shown = lines.map((line, index) => (line.length === 0 ? line : (kept.get(line) ?? previous[index] ?? '')));
  store.current.shown = shown;
  return shown;
}

/**
 * Maps a selection made inside one message or card back to its real text via the WASM core's
 * `realSelection` (`gx_real_selection`) op (`{"scope", "selected"}` -> `{"ok": {"text", "mapped"}}`).
 * Resolves nothing while Broadcast mode is off or when no scope is provided.
 */
export async function realSelectionOf(scope: unknown, selected: string): Promise<string> {
  if (selected.length === 0 || scope === null || scope === undefined || !isBroadcastModeOn()) {
    return selected;
  }
  try {
    const raw = await wasmCoreBridge.call({
      op: 'realSelection',
      args: [JSON.stringify({ scope, selected })],
    });
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
    if (parsed !== null && typeof parsed === 'object' && 'ok' in parsed) {
      const ok = (parsed as { ok?: unknown }).ok;
      if (ok !== null && typeof ok === 'object' && 'text' in ok && typeof (ok as WasmRealSelectionResult).text === 'string') {
        return (ok as WasmRealSelectionResult).text;
      }
    }
    return selected;
  } catch {
    return selected;
  }
}

export function collectPhoneKnownValues(): WasmKnownValue[] {
  const machines = useMachinesStore.getState().machines;
  const seen = new Set<string>();
  const out: WasmKnownValue[] = [];
  const add = (text: string, kind: 'value' | 'homeFolder' = 'value') => {
    const trimmed = text.trim();
    if (trimmed.length < 2) return;
    const key = `${kind}:${trimmed}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ text: trimmed, kind });
  };
  for (const machine of machines) {
    if (machine.transport !== 'tailcat') {
      const host = machine.host.trim();
      if (host.length >= 4 && !host.startsWith('tailcat-') && !isLoopbackHost(host.toLowerCase())) {
        add(host, 'value');
      }
    }
    if (machine.username.trim().length >= 2) {
      add(machine.username.trim(), 'value');
    }
  }
  return out;
}

/**
 * Keeps the page's private values in step with saved computers: on every change, and each time a
 * page becomes ready (a reloaded page starts with none).
 */
export function initBroadcastWasmKnownValues(): void {
  if (initialized) return;
  initialized = true;
  const push = () => {
    void pushKnownValuesToWasm(collectPhoneKnownValues());
  };
  useMachinesStore.subscribe(push);
  wasmCoreBridge.subscribeReady(() => {
    if (!isUnsupported()) void ensureKnownValues();
    // Masks that failed while no page was ready are asked for again.
    bumpEpoch();
  });
  push();
}
