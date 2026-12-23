/**
 * WebView bridge transport and iOS/Android media capture props for the Remote screen microphone.
 *
 * Drives `window.voxlMic` inside the viewer page (`apps/screen-helper/.../web/src/client/mic.ts`)
 * and parses `{ type: 'voxl-mic', ... }` messages arriving on `<WebView onMessage>`.
 */

import type { RefObject } from 'react';
import type { WebView, WebViewProps } from 'react-native-webview';

import type {
  RemoteScreenMicCommand,
  RemoteScreenMicComputerLevel,
  RemoteScreenMicErrorCode,
  RemoteScreenMicInterruptionReason,
  RemoteScreenMicListeners,
  RemoteScreenMicMode,
  RemoteScreenMicPageMessage,
  RemoteScreenMicRoute,
  RemoteScreenMicTransport,
} from './types';

export const VOXL_MIC_MESSAGE_TYPE = 'voxl-mic' as const;

const VALID_MODES = new Set<RemoteScreenMicMode>(['ptt', 'live']);
const VALID_INTERRUPTIONS = new Set<RemoteScreenMicInterruptionReason>([
  'background',
  'call',
  'route-change',
  'track-ended',
  'host-revoked',
  'disconnected',
]);
const VALID_ERROR_CODES = new Set<RemoteScreenMicErrorCode>([
  'not-allowed',
  'no-device',
  'insecure-context',
  'failed',
]);

/**
 * Returns the platform-appropriate `<WebView>` media-capture props so iOS WKWebView grants
 * `getUserMedia` to the loopback viewer origin without repeated WebKit prompts once the app
 * holds iOS microphone permission.
 */
export function remoteScreenMicWebViewProps(os: string): Partial<WebViewProps> {
  if (os === 'ios') {
    return {
      mediaCapturePermissionGrantType: 'grantIfSameHostElsePrompt',
      allowsInlineMediaPlayback: true,
      mediaPlaybackRequiresUserAction: false,
    };
  }
  return {
    allowsInlineMediaPlayback: true,
    mediaPlaybackRequiresUserAction: false,
  };
}

/** Builds the safe JS snippet injected into the viewer WebView for one `RemoteScreenMicCommand`. */
export function serializeMicCommandScript(command: RemoteScreenMicCommand): string {
  switch (command.action) {
    case 'start':
      return `window.voxlMic&&window.voxlMic.start(${JSON.stringify(command.mode)});true;`;
    case 'stop':
      return command.reason !== undefined
        ? `window.voxlMic&&window.voxlMic.stop(${JSON.stringify(command.reason)});true;`
        : `window.voxlMic&&window.voxlMic.stop();true;`;
    case 'pttDown':
      return `window.voxlMic&&window.voxlMic.pttDown();true;`;
    case 'pttUp':
      return `window.voxlMic&&window.voxlMic.pttUp();true;`;
    case 'setMode':
      return `window.voxlMic&&window.voxlMic.setMode(${JSON.stringify(command.mode)});true;`;
    case 'arm':
      // Older computers have no `arm`: nothing happens there and presses work as before.
      return `window.voxlMic&&window.voxlMic.arm&&window.voxlMic.arm(${command.on ? 'true' : 'false'});true;`;
    case 'sync':
      return `window.voxlMic&&window.voxlMic.sync();true;`;
  }
}

/** Creates a `RemoteScreenMicTransport` backed directly by a React Native `<WebView>` ref. */
export function createWebViewMicTransport(
  webViewRef: RefObject<Pick<WebView<object>, 'injectJavaScript'> | null>,
): RemoteScreenMicTransport {
  return {
    send(command: RemoteScreenMicCommand): boolean {
      const target = webViewRef.current;
      if (target === null || typeof target.injectJavaScript !== 'function') {
        return false;
      }
      target.injectJavaScript(serializeMicCommandScript(command));
      return true;
    },
  };
}

/**
 * Parses a raw `<WebView onMessage>` string (or already-parsed object) if it carries a
 * `voxl-mic` state update; returns `null` for unrelated messages (haptics, capabilities, etc.).
 */
export function parseMicPageMessage(input: unknown): RemoteScreenMicPageMessage | null {
  let raw: unknown = input;
  if (typeof input === 'string') {
    if (!input.includes(VOXL_MIC_MESSAGE_TYPE)) return null;
    try {
      raw = JSON.parse(input);
    } catch {
      return null;
    }
  }
  if (raw === null || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type !== VOXL_MIC_MESSAGE_TYPE) return null;

  const mode: RemoteScreenMicMode =
    typeof obj.mode === 'string' && VALID_MODES.has(obj.mode as RemoteScreenMicMode)
      ? (obj.mode as RemoteScreenMicMode)
      : 'ptt';
  const rawLevel = typeof obj.level === 'number' && Number.isFinite(obj.level) ? obj.level : 0;
  const level = Math.max(0, Math.min(1, rawLevel));
  const error = typeof obj.error === 'string' && obj.error.trim() !== '' ? obj.error : null;
  const errorCode =
    typeof obj.errorCode === 'string' && VALID_ERROR_CODES.has(obj.errorCode as RemoteScreenMicErrorCode)
      ? (obj.errorCode as RemoteScreenMicErrorCode)
      : null;
  const interruptedReason =
    typeof obj.interruptedReason === 'string' &&
    VALID_INTERRUPTIONS.has(obj.interruptedReason as RemoteScreenMicInterruptionReason)
      ? (obj.interruptedReason as RemoteScreenMicInterruptionReason)
      : null;
  const codec = obj.codec === 'opus' || obj.codec === 'pcm' ? obj.codec : null;
  const seq = typeof obj.seq === 'number' && Number.isFinite(obj.seq) ? obj.seq : undefined;

  return {
    type: VOXL_MIC_MESSAGE_TYPE,
    offered: obj.offered === true,
    active: obj.active === true,
    armed: obj.armed === true,
    mode,
    level,
    error,
    errorCode,
    interruptedReason,
    codec,
    armSupported: obj.armSupported === true,
    held: obj.held === true,
    computer: parseComputerLevel(obj.computer),
    listeners: parseListeners(obj.listeners),
    route: parseRoute(obj.route),
    seq,
  };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseComputerLevel(value: unknown): RemoteScreenMicComputerLevel | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  return {
    level: Math.max(0, Math.min(1, finiteOr(v.level, 0))),
    peak: Math.max(0, Math.min(1, finiteOr(v.peak, 0))),
    talking: v.talking === true,
    holes: Math.max(0, finiteOr(v.holes, 0)),
    bufferMs: Math.max(0, finiteOr(v.bufferMs, 0)),
  };
}

function nameOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function boolOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function parseListeners(value: unknown): RemoteScreenMicListeners | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const elsewhere: Array<{ app: string; device: string }> = [];
  if (Array.isArray(v.elsewhere)) {
    for (const entry of v.elsewhere) {
      if (entry === null || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const app = nameOrNull(e.app);
      const device = nameOrNull(e.device);
      if (app !== null && device !== null) elsewhere.push({ app, device });
    }
  }
  return {
    apps: Array.isArray(v.apps) ? v.apps.filter((a): a is string => typeof a === 'string' && a !== '') : [],
    any: boolOrNull(v.any),
    defaultInput: nameOrNull(v.defaultInput),
    defaultIsVirtualMic: boolOrNull(v.defaultIsVirtualMic),
    elsewhere,
  };
}

const ROUTE_REASONS = new Set(['noDevice', 'failed', 'unsupported', 'onPress']);

function parseRoute(value: unknown): RemoteScreenMicRoute | null {
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  return {
    routed: v.routed === true,
    switched: v.switched === true,
    previous: nameOrNull(v.previous),
    current: nameOrNull(v.current),
    reason:
      typeof v.reason === 'string' && ROUTE_REASONS.has(v.reason)
        ? (v.reason as RemoteScreenMicRoute['reason'])
        : null,
  };
}
