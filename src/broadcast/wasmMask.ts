/**
 * Bridge to the shared Rust Broadcast-mode screen detector exported by the chat WASM core
 * (`screenMask` -> `gx_screen_mask`, `setKnownValues` -> `gx_set_known_values`, and
 * `realSelection` -> `gx_real_selection`, built by `cargo xtask build-mobile-chat-wasm`).
 *
 * CDXC:ScreenshotMode 2026-12-16 WHY:
 * Until the desktop PR merges and `assets/chat-core/chat-core.html` is rebuilt, the bundled WASM
 * page does not handle `screenMask`, `setKnownValues`, or `realSelection`. Calls to the
 * detector feature-detect cleanly: an older WASM answers with an unknown-op error, which marks the
 * bridge unsupported for the current WebView generation and lets callers fall back to
 * `src/broadcast/mask.ts` without noise.
 */

import { wasmCoreBridge } from '../chat/rust/wasm-core/bridge';
import { useMachinesStore } from '../machines/store';
import { isBroadcastModeOn } from '../settingsSync/broadcastMode';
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

const MAX_FIXED_MASK_CACHE = 128;
const fixedMaskCache = new Map<string, CachedWasmScreenMask>();

let unsupportedAtReload = -1;
let lastKnownJson = '';
let initialized = false;

function rememberFixedMask(source: string, entry: CachedWasmScreenMask): void {
  if (fixedMaskCache.has(source)) fixedMaskCache.delete(source);
  fixedMaskCache.set(source, entry);
  if (fixedMaskCache.size > MAX_FIXED_MASK_CACHE) {
    const oldest = fixedMaskCache.keys().next().value;
    if (oldest !== undefined) fixedMaskCache.delete(oldest);
  }
}

/** Returns the cached `fixed`-style `screenMask` answer for `text`, if already resolved in this WebView generation. */
export function cachedWasmScreenMask(text: string): CachedWasmScreenMask | undefined {
  return fixedMaskCache.get(text);
}

/** Whether the current chat-core WebView generation lacks the `screenMask` WASM op. */
export function isWasmScreenMaskUnsupported(): boolean {
  return isUnsupported();
}

/**
 * Fixed-width display mask for one span reported by `screenMask` (`packages/gx-chat-core/src/screen_mask/render.rs`
 * `push_fixed`), used by the chat box to draw each locked `broadcastMask` chip with the exact Rust look.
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
      const keep = Math.max(0, Math.min(span.keep, body.length));
      return `${body.slice(0, keep)}••••••••`;
    }
  }
}

function isUnsupported(): boolean {
  return unsupportedAtReload === wasmCoreBridge.reloadKey();
}

function markUnsupported(): void {
  unsupportedAtReload = wasmCoreBridge.reloadKey();
  fixedMaskCache.clear();
}

/**
 * Calls the WASM core's `screenMask` (`gx_screen_mask`) op when available in the current WASM bundle.
 * Returns `null` when the bundle predates the detector export or the hidden WebView is not ready.
 */
export async function screenMaskViaWasm(
  texts: readonly string[],
  style: WasmScreenMaskStyle = 'fixed',
): Promise<WasmScreenMaskResult | null> {
  if (texts.length === 0) return { texts: [], spans: [] };
  if (isUnsupported()) return null;
  if (style === 'fixed') {
    const cached = texts.map((text) => fixedMaskCache.get(text));
    if (cached.every((entry): entry is CachedWasmScreenMask => entry !== undefined)) {
      return {
        texts: cached.map((entry) => entry.text),
        spans: cached.map((entry) => entry.spans),
      };
    }
  }
  try {
    const raw = await wasmCoreBridge.call({
      op: 'screenMask',
      args: [JSON.stringify({ texts, style })],
    });
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
    if (parsed !== null && typeof parsed === 'object' && 'ok' in parsed) {
      const ok = (parsed as { ok?: unknown }).ok;
      if (ok !== null && typeof ok === 'object' && 'texts' in ok && 'spans' in ok) {
        const result = ok as WasmScreenMaskResult;
        if (style === 'fixed' && result.texts.length === texts.length && result.spans.length === texts.length) {
          texts.forEach((source, index) => {
            rememberFixedMask(source, { text: result.texts[index]!, spans: result.spans[index]! });
          });
        }
        return result;
      }
    }
    return null;
  } catch {
    markUnsupported();
    return null;
  }
}

/**
 * Pushes the phone's known private values (saved computer hosts and SSH usernames; never computer
 * names) into the WASM core via `setKnownValues` (`gx_set_known_values`) so chat transcripts and
 * `screenMask` mask them everywhere inside the hidden WebView.
 */
export async function pushKnownValuesToWasm(values: readonly WasmKnownValue[]): Promise<void> {
  if (isUnsupported()) return;
  const payload = JSON.stringify({ values });
  if (payload === lastKnownJson) return;
  fixedMaskCache.clear();
  try {
    await wasmCoreBridge.call({ op: 'setKnownValues', args: [payload] });
    lastKnownJson = payload;
  } catch {
    markUnsupported();
  }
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

function collectPhoneKnownValues(): WasmKnownValue[] {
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

/** Keeps the WASM core's known-values table in sync with saved computers across WebView reloads. */
export function initBroadcastWasmKnownValues(): void {
  if (initialized) return;
  initialized = true;
  const push = () => {
    void pushKnownValuesToWasm(collectPhoneKnownValues());
  };
  useMachinesStore.subscribe(push);
  wasmCoreBridge.subscribeView(() => {
    lastKnownJson = '';
    fixedMaskCache.clear();
    push();
  });
  push();
}
