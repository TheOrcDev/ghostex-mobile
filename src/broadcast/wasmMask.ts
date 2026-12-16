/**
 * Bridge to the shared Rust Broadcast-mode screen detector exported by the chat WASM core
 * (`gx_screen_mask`, `gx_set_known_values`, and `gx_real_selection`, built by
 * `cargo xtask build-mobile-chat-wasm`).
 *
 * CDXC:ScreenshotMode 2026-12-16 WHY:
 * Until the desktop PR merges and `assets/chat-core/chat-core.html` is rebuilt, the bundled WASM
 * does not export `gx_screen_mask`, `gx_set_known_values`, or `gx_real_selection`. Calls to the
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

let unsupportedAtReload = -1;
let lastKnownJson = '';
let initialized = false;

function isUnsupported(): boolean {
  return unsupportedAtReload === wasmCoreBridge.reloadKey();
}

function markUnsupported(): void {
  unsupportedAtReload = wasmCoreBridge.reloadKey();
}

/**
 * Calls the WASM core's `gx_screen_mask` export when available in the current WASM bundle.
 * Returns `null` when the bundle predates the detector export or the hidden WebView is not ready.
 */
export async function screenMaskViaWasm(
  texts: readonly string[],
  style: WasmScreenMaskStyle = 'fixed',
): Promise<WasmScreenMaskResult | null> {
  if (texts.length === 0) return { texts: [], spans: [] };
  if (isUnsupported()) return null;
  try {
    const raw = await wasmCoreBridge.call({
      op: 'gx_screen_mask',
      args: [JSON.stringify({ texts, style })],
    });
    const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
    if (parsed !== null && typeof parsed === 'object' && 'ok' in parsed) {
      const ok = (parsed as { ok?: unknown }).ok;
      if (ok !== null && typeof ok === 'object' && 'texts' in ok && 'spans' in ok) {
        return ok as WasmScreenMaskResult;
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
 * names) into the WASM core via `gx_set_known_values` so chat transcripts and `gx_screen_mask`
 * mask them everywhere inside the hidden WebView.
 */
export async function pushKnownValuesToWasm(values: readonly WasmKnownValue[]): Promise<void> {
  if (isUnsupported()) return;
  const payload = JSON.stringify({ values });
  if (payload === lastKnownJson) return;
  try {
    await wasmCoreBridge.call({ op: 'gx_set_known_values', args: [payload] });
    lastKnownJson = payload;
  } catch {
    markUnsupported();
  }
}

/**
 * Maps a selection made inside one masked chat field back to its real text via the WASM core's
 * `gx_real_selection` export (`{"shown", "real", "selected"}` -> `{"ok": {"text", "mapped"}}`).
 * Resolves nothing while Broadcast mode is off or when the field has no distinct real twin.
 */
export async function realSelectionOf(
  shown: string,
  real: string | undefined,
  selected: string,
): Promise<string> {
  if (selected.length === 0 || real === undefined || real.length === 0 || real === shown || !isBroadcastModeOn()) {
    return selected;
  }
  try {
    const raw = await wasmCoreBridge.call({
      op: 'gx_real_selection',
      args: [JSON.stringify({ shown, real, selected })],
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
    push();
  });
  push();
}
