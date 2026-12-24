/**
 * Native <-> voxl viewer page message contract (`?bar=1`, `mobileHostV2`), plus direct screen-link
 * helpers (`healthz` delay probing, screenshot fetch + PNG dimensions, and quality/status parsing).
 *
 * The viewer page owns its own layout, touch, trackpad, scroll strip, drag-lock, pointer speed,
 * keyboard, clipboard, and fresh-frame logic natively. The phone injects no page scripts; it only
 * posts typed commands via `window.voxlHost(command)` and parses JSON events from `onMessage`.
 * Un-updated computers never emit `bridgeReady` (`mobileHostV2`) and show their own simple viewer.
 */

import { File, Directory, Paths } from 'expo-file-system';

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';

export type RemoteScreenQuality = 'sharp' | 'balanced' | 'smooth';
export type RemoteHostOs = 'macos' | 'windows' | 'linux' | '';

export type ScrollStripRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** Commands sent from React Native to `window.voxlHost(command)`. */
export type VoxlHostCommand =
  | { t: 'sound'; on: boolean; volume: number }
  | { t: 'viewOnly'; on: boolean }
  | { t: 'actualSize'; on: boolean }
  | { t: 'display'; id: number }
  | { t: 'window'; id: number }
  | { t: 'keys'; keys: readonly number[] }
  | { t: 'inset'; top: number }
  | {
      t: 'frame';
      x: number;
      y: number;
      w: number;
      h: number;
      animate?: boolean;
      focusZoom?: number;
    }
  | {
      t: 'expectFreshFrame';
      waitForHello?: boolean;
      targetScope?: 'display' | 'window';
      targetWindowId?: number;
      targetDisplayId?: number;
    }
  | { t: 'trackpad'; on: boolean }
  | { t: 'button'; button: number; down: boolean }
  | { t: 'scrollStrip'; rect: ScrollStripRect | null }
  | { t: 'fit' }
  | { t: 'pointer'; speed: number; follow: boolean }
  | { t: 'scrolling'; reverseMouse: boolean; reverseTrackpad: boolean }
  | { t: 'keyboard'; open: boolean }
  | { t: 'keyDown'; keysym: number }
  | { t: 'keyUp'; keysym: number }
  | { t: 'releaseAll' }
  | { t: 'typeText'; text: string }
  | { t: 'armedModifiers'; keysyms: number[]; oneShot?: number[] }
  | { t: 'clipboardSet'; id: string; text: string }
  | { t: 'clipboardGet'; id: string };

/** Active capture source reported by the viewer page. */
export type VoxlHostSource = {
  kind: 'window' | 'display';
  windowId?: number;
  displayId?: number;
  appName?: string;
  title?: string;
  state?: 'live' | 'minimized' | 'closed' | 'protected';
  inputAllowed?: boolean;
  scopeLocked?: boolean;
};

/** Messages posted from the viewer page to React Native via `onMessage`. */
export type VoxlHostMessage =
  | {
      t: 'state';
      connected: boolean;
      os: string;
      readOnly: boolean;
      clipboard?: boolean;
      displays?: { selected: number; available: { id: number; name: string }[] };
      files?: { upload: boolean; download: boolean; dir: string };
      source?: VoxlHostSource;
      sound: { offered: boolean; on: boolean; volume: number };
      capabilities?: string[];
      /** The computer ended this viewer's session (socket closed with 4001); no reconnect follows. */
      ended?: boolean;
    }
  | {
      t: 'bridgeReady';
      version: number;
      deskW: number;
      deskH: number;
      os: string;
      pointerSpeedSupported?: boolean;
      capabilities?: string[];
    }
  | { t: 'bridgeUnsupported' }
  | { t: 'firstFrame'; deskW: number; deskH: number; source?: VoxlHostSource }
  | { t: 'zoom'; scale: number }
  | { t: 'dragState'; dragging: boolean }
  | { t: 'keyboardState'; open: boolean }
  | { t: 'clipboard'; text: string | null; hasImage?: boolean; id?: string }
  | { t: 'clipboardResult'; id: string; ok: boolean; reason?: string }
  | { t: 'clipRefused' }
  | { t: 'sourceState'; scope: string; windowId: number | null; state: string }
  | {
      t: 'inputRefused';
      scope: string;
      windowId: number | null;
      reason: string;
      detail: string;
      message?: string;
      coveredBy?: string;
    }
  | { t: 'inputReady'; scope: string; windowId: number | null }
  | { type: 'voxl-haptic'; style: 'light' | 'medium' };

/** Appends `?bar=1` (preserving any existing query parameters) to enable native viewer chrome. */
export function withHostBarParam(uri: string): string {
  if (/[?&]bar=1(?:&|$)/.test(uri)) return uri;
  const separator = uri.includes('?') ? '&' : '?';
  return `${uri}${separator}bar=1`;
}

/** Strips query/hash and ensures a trailing slash for loopback screen-link HTTP endpoints. */
export function screenBaseUrl(uri: string): string {
  const clean = uri.split(/[?#]/, 1)[0] ?? uri;
  return clean.endsWith('/') ? clean : `${clean}/`;
}

/** Serializes a `VoxlHostCommand` into a safe `injectJavaScript` call. */
export function buildHostCommandScript(command: VoxlHostCommand): string {
  const encoded = JSON.stringify(command);
  return `(function(){try{if(typeof window.voxlHost==='function'){window.voxlHost(${encoded});}}catch(_){}})(); true;`;
}

function readStringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;
}

/** Parses an incoming WebView `onMessage` string into a typed `VoxlHostMessage`, or null. */
export function parseHostMessage(raw: string): VoxlHostMessage | null {
  try {
    const data = JSON.parse(raw) as Record<string, unknown> | null;
    if (data === null || typeof data !== 'object') return null;
    if (data.type === 'voxl-haptic') {
      return { type: 'voxl-haptic', style: data.style === 'light' ? 'light' : 'medium' };
    }
    const t = data.t;
    if (t === 'state') {
      const soundObj = (typeof data.sound === 'object' && data.sound !== null ? data.sound : {}) as Record<
        string,
        unknown
      >;
      return {
        t: 'state',
        connected: data.connected === true,
        os: typeof data.os === 'string' ? data.os : '',
        readOnly: data.readOnly === true,
        clipboard: typeof data.clipboard === 'boolean' ? data.clipboard : undefined,
        displays:
          typeof data.displays === 'object' && data.displays !== null
            ? (data.displays as { selected: number; available: { id: number; name: string }[] })
            : undefined,
        files:
          typeof data.files === 'object' && data.files !== null
            ? (data.files as { upload: boolean; download: boolean; dir: string })
            : undefined,
        source:
          typeof data.source === 'object' && data.source !== null ? (data.source as VoxlHostSource) : undefined,
        sound: {
          offered: soundObj.offered === true,
          on: soundObj.on === true,
          volume: typeof soundObj.volume === 'number' ? soundObj.volume : 80,
        },
        capabilities: readStringArray(data.capabilities),
        ended: data.ended === true ? true : undefined,
      };
    }
    if (t === 'bridgeReady') {
      return {
        t: 'bridgeReady',
        version: typeof data.version === 'number' ? data.version : 2,
        deskW: typeof data.deskW === 'number' ? data.deskW : 0,
        deskH: typeof data.deskH === 'number' ? data.deskH : 0,
        os: typeof data.os === 'string' ? data.os : '',
        pointerSpeedSupported: typeof data.pointerSpeedSupported === 'boolean' ? data.pointerSpeedSupported : undefined,
        capabilities: readStringArray(data.capabilities),
      };
    }
    if (t === 'bridgeUnsupported') return { t: 'bridgeUnsupported' };
    if (t === 'firstFrame') {
      return {
        t: 'firstFrame',
        deskW: typeof data.deskW === 'number' ? data.deskW : 0,
        deskH: typeof data.deskH === 'number' ? data.deskH : 0,
        source:
          typeof data.source === 'object' && data.source !== null ? (data.source as VoxlHostSource) : undefined,
      };
    }
    if (t === 'zoom' && typeof data.scale === 'number' && Number.isFinite(data.scale)) {
      return { t: 'zoom', scale: data.scale };
    }
    if (t === 'dragState') {
      return { t: 'dragState', dragging: data.dragging === true };
    }
    if (t === 'keyboardState') {
      return { t: 'keyboardState', open: data.open === true };
    }
    if (t === 'clipboard') {
      return {
        t: 'clipboard',
        text: typeof data.text === 'string' ? data.text : null,
        hasImage: data.hasImage === true,
        id: typeof data.id === 'string' ? data.id : undefined,
      };
    }
    if (t === 'clipboardResult' && typeof data.id === 'string') {
      return {
        t: 'clipboardResult',
        id: data.id,
        ok: data.ok === true,
        reason: typeof data.reason === 'string' ? data.reason : undefined,
      };
    }
    if (t === 'clipRefused') return { t: 'clipRefused' };
    if (t === 'sourceState' && typeof data.state === 'string') {
      return {
        t: 'sourceState',
        scope: typeof data.scope === 'string' ? data.scope : 'window',
        windowId: typeof data.windowId === 'number' && Number.isFinite(data.windowId) ? data.windowId : null,
        state: data.state,
      };
    }
    if (t === 'inputRefused' && typeof data.reason === 'string') {
      const message = typeof data.message === 'string' ? data.message : undefined;
      return {
        t: 'inputRefused',
        scope: typeof data.scope === 'string' ? data.scope : 'window',
        windowId: typeof data.windowId === 'number' && Number.isFinite(data.windowId) ? data.windowId : null,
        reason: data.reason,
        detail: typeof data.detail === 'string' ? data.detail : (message ?? ''),
        message,
        coveredBy: typeof data.coveredBy === 'string' && data.coveredBy.length > 0 ? data.coveredBy : undefined,
      };
    }
    if (t === 'inputReady') {
      return {
        t: 'inputReady',
        scope: typeof data.scope === 'string' ? data.scope : 'window',
        windowId: typeof data.windowId === 'number' && Number.isFinite(data.windowId) ? data.windowId : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Normalizes OS identifiers reported by voxl `hello.os` or gxserver `platform`. */
export function normalizeHostOs(raw: string | null | undefined): RemoteHostOs {
  if (typeof raw !== 'string') return '';
  const value = raw.trim().toLowerCase();
  if (value === 'macos' || value === 'darwin' || value === 'mac') return 'macos';
  if (value === 'windows' || value === 'win32' || value === 'win') return 'windows';
  if (value === 'linux') return 'linux';
  return '';
}

/**
 * Measures one round-trip to `<viewerBase>/healthz` (like desktop `screen_link.rs`).
 * Returns elapsed milliseconds or `null` when unreachable / non-2xx.
 */
export async function probeScreenDelayMs(viewerUri: string, timeoutMs = 4_000): Promise<number | null> {
  const url = `${screenBaseUrl(viewerUri)}healthz`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal });
    if (!response.ok) return null;
    await response.text();
    return Math.max(1, Date.now() - started);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Mean of the last up to 3 delay samples. */
export function meanDelayMs(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const total = samples.reduce((sum, value) => sum + value, 0);
  return Math.max(1, Math.round(total / samples.length));
}

export type CapturedScreenshot = {
  file: File;
  uri: string;
  base64: string;
  width: number | null;
  height: number | null;
  drop: () => void;
};

let screenshotSeq = 0;

/** Reads PNG width and height from the IHDR chunk (bytes 16..23) of a base64 PNG string. */
export function readPngDimensionsFromBase64(base64: string): { width: number; height: number } | null {
  const head = base64.slice(0, 36);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i];
    if (ch === '=') break;
    const val = alphabet.indexOf(ch);
    if (val < 0) continue;
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
      if (bytes.length >= 24) break;
    }
  }
  if (bytes.length < 24) return null;
  if (bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) return null;
  const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
  const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
  if (width === 0 || height === 0) return null;
  return { width, height };
}

/**
 * Fetches `GET <screenAddress>/screenshot` into a temporary cache file without saving to Photos.
 * Call `drop()` when the Screenshot sheet closes.
 */
export async function fetchScreenScreenshot(viewerUri: string): Promise<CapturedScreenshot> {
  const url = `${screenBaseUrl(viewerUri)}screenshot`;
  screenshotSeq += 1;
  const folder = new Directory(Paths.cache, 'remote-screen-shots', `${Date.now().toString(36)}-${screenshotSeq}`);
  folder.create({ intermediates: true });
  const drop = () => {
    try {
      if (folder.exists) folder.delete();
    } catch {
      // Cache cleanup is best-effort.
    }
  };
  try {
    const target = new File(folder, `screenshot-${screenshotSeq}.png`);
    const file = await File.downloadFileAsync(url, target, { idempotent: true });
    const base64 = await file.base64();
    const dims = readPngDimensionsFromBase64(base64);
    return {
      file,
      uri: file.uri,
      base64,
      width: dims?.width ?? null,
      height: dims?.height ?? null,
      drop,
    };
  } catch (error) {
    drop();
    throw error;
  }
}

export type RemoteScreenHostDetails = {
  platform: RemoteHostOs;
  quality: RemoteScreenQuality | null;
  soundEnabled: boolean;
  fileTransferEnabled: boolean;
  clipboardEnabled: boolean | null;
  micEnabled: boolean | null;
  micActive: boolean;
  /** True when the computer's own "Lock on end" setting (`lockOnEndEnabled`) is on. */
  lockOnEndEnabled: boolean;
  /** True when the computer reports permission / feature flags (newer gxserver). */
  reportsAllowedFlags: boolean;
};

/**
 * Parses extended host details from a `/api/remoteScreenStatus` RPC payload so callers can reuse
 * a single poll response without issuing duplicate RPCs.
 */
export function parseHostDetailsFromStatusRecord(rec: Record<string, unknown>): RemoteScreenHostDetails {
  const rawQuality = typeof rec.quality === 'string' ? rec.quality.trim().toLowerCase() : '';
  const quality: RemoteScreenQuality | null =
    rawQuality === 'sharp' || rawQuality === 'balanced' || rawQuality === 'smooth' ? rawQuality : null;
  const reportsAllowedFlags =
    typeof rec.clipboardEnabled === 'boolean' || typeof rec.micEnabled === 'boolean' || typeof rec.accessLevel === 'string';
  return {
    platform: normalizeHostOs(typeof rec.platform === 'string' ? rec.platform : ''),
    quality,
    soundEnabled: rec.soundEnabled !== false,
    fileTransferEnabled: rec.fileTransferEnabled !== false,
    clipboardEnabled: typeof rec.clipboardEnabled === 'boolean' ? rec.clipboardEnabled : null,
    micEnabled: typeof rec.micEnabled === 'boolean' ? rec.micEnabled : null,
    micActive: rec.micActive === true,
    lockOnEndEnabled: rec.lockOnEndEnabled === true,
    reportsAllowedFlags,
  };
}

/** Updates `remoteScreenQuality` on the viewed computer via `/api/remoteScreenSwitch`. */
export async function setRemoteScreenQuality(
  machine: MachineConnectionTarget,
  quality: RemoteScreenQuality,
): Promise<{ ok: boolean; message?: string }> {
  const answer = await chatMachineLink(machine).rpc(
    'remoteScreenSwitch',
    { action: 'quality', quality },
    10_000,
  );
  if (answer.error !== null) {
    return { ok: false, message: answer.error.message };
  }
  return { ok: true };
}
