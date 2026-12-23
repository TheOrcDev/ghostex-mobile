/**
 * Additive bridge contract between the phone keyboard UI (`KeyChordController`) and the
 * `voxl` viewer page (`window.voxlHost` in `apps/screen-helper/vendor/voxl-server-0.4.0/web/src/client/host.ts`).
 */

/** Commands sent from React Native to `window.voxlHost(...)`. */
export type VoxlKeyHostCommand =
  | { t: 'keyboardState'; open: boolean }
  | { t: 'keyboard'; open: boolean }
  | { t: 'keyDown'; keysym: number }
  | { t: 'keyUp'; keysym: number }
  | { t: 'keys'; keys: number[] }
  | { t: 'releaseAll' }
  | { t: 'typeText'; text: string }
  | { t: 'armedModifiers'; keysyms: number[]; oneShot?: number[] };

/** Keyboard-related messages posted back from the viewer page to React Native. */
export type VoxlKeyHostEvent =
  | {
      t: 'state';
      connected: boolean;
      os: string;
      readOnly: boolean;
      keyboardOpen?: boolean;
      capabilities?: string[];
    }
  | { t: 'keyboardState'; open: boolean }
  | { t: 'keyboard'; open: boolean }
  | { t: 'softKey'; keysym: number; text?: string }
  | { t: 'softText'; text: string }
  | { t: 'modifierUsed'; by: 'pointer'; keysyms: number[] }
  | { t: 'oneShotConsumed'; by: 'pointer'; keysyms: number[] }
  | { t: 'releasedAll' };

/** Transport interface used by `KeyChordController`. */
export interface KeyChordTransport {
  setSoftKeyboardOpen(open: boolean): void;
  sendKeyDown(keysym: number): void;
  sendKeyUp(keysym: number): void;
  sendReleaseAll(): void;
  sendTypeText(text: string): void;
  setArmedModifiers(keysyms: readonly number[], oneShot: readonly number[]): void;
}

/** Builds a safe `injectJavaScript` snippet that invokes `window.voxlHost(command)` if present. */
export function buildVoxlHostCommandScript(command: VoxlKeyHostCommand): string {
  return `window.voxlHost&&window.voxlHost(${JSON.stringify(command)});true;`;
}

/** Creates a `KeyChordTransport` backed by any WebView `injectJavaScript` function. */
export function createWebViewKeyTransport(injectJavaScript: (script: string) => void): KeyChordTransport {
  const send = (command: VoxlKeyHostCommand) => {
    injectJavaScript(buildVoxlHostCommandScript(command));
  };
  return {
    setSoftKeyboardOpen: (open) => send({ t: 'keyboard', open }),
    sendKeyDown: (keysym) => send({ t: 'keyDown', keysym }),
    sendKeyUp: (keysym) => send({ t: 'keyUp', keysym }),
    sendReleaseAll: () => send({ t: 'releaseAll' }),
    sendTypeText: (text) => send({ t: 'typeText', text }),
    setArmedModifiers: (keysyms, oneShot) =>
      send({ t: 'armedModifiers', keysyms: [...keysyms], oneShot: [...oneShot] }),
  };
}

function readNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry));
}

/**
 * Parses a raw `WebViewMessageEvent.nativeEvent.data` JSON string into a keyboard host event,
 * or returns `null` for non-keyboard / unrelated messages (e.g. `voxl-haptic`, `pick`, `edge`).
 */
export function parseVoxlKeyboardMessage(raw: string): VoxlKeyHostEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  switch (record.t) {
    case 'state':
      return {
        t: 'state',
        connected: record.connected === true,
        os: typeof record.os === 'string' ? record.os : '',
        readOnly: record.readOnly === true,
        keyboardOpen: typeof record.keyboardOpen === 'boolean' ? record.keyboardOpen : undefined,
        capabilities: Array.isArray(record.capabilities)
          ? record.capabilities.filter((item): item is string => typeof item === 'string')
          : undefined,
      };
    case 'keyboardState':
      return typeof record.open === 'boolean' ? { t: 'keyboardState', open: record.open } : null;
    case 'keyboard':
      return typeof record.open === 'boolean' ? { t: 'keyboard', open: record.open } : null;
    case 'softKey':
      if (typeof record.keysym !== 'number' || !Number.isFinite(record.keysym)) return null;
      return {
        t: 'softKey',
        keysym: record.keysym,
        text: typeof record.text === 'string' ? record.text : undefined,
      };
    case 'softText':
      return typeof record.text === 'string' ? { t: 'softText', text: record.text } : null;
    case 'modifierUsed':
      return record.by === 'pointer'
        ? { t: 'modifierUsed', by: 'pointer', keysyms: readNumberArray(record.keysyms) }
        : null;
    case 'oneShotConsumed':
      return record.by === 'pointer'
        ? { t: 'oneShotConsumed', by: 'pointer', keysyms: readNumberArray(record.keysyms) }
        : null;
    case 'releasedAll':
      return { t: 'releasedAll' };
    default:
      return null;
  }
}
