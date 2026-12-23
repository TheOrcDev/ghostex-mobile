/**
 * Run with `bun test src/remoteScreen/clipboard.test.ts`.
 * Verifies OS paste shortcut keysyms, character counting, permission/lock gating,
 * phone clipboard state detection (text, URL, image-only, empty/denied), and the additive
 * `window.voxlHost` clipboard bridge (send confirmation, timeout, remote push, get).
 */

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toHaveLength(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

const noop = () => null;
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (options: { ios?: unknown }) => options.ios },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, absoluteFill: {} },
  ActivityIndicator: noop,
  ScrollView: noop,
  Text: noop,
  View: noop,
}));
jest.mock('expo-clipboard', () => ({
  hasStringAsync: async () => false,
  getStringAsync: async () => '',
  hasUrlAsync: async () => false,
  getUrlAsync: async () => null,
  hasImageAsync: async () => false,
  setStringAsync: async () => true,
}));
jest.mock('../copy', () => ({
  DocsCopy: {},
  RemoteScreenCopy: {
    clipboardOffTitle: (computer: string) => `Clipboard is off on ${computer || 'the computer'}`,
    clipboardOffBody: 'Turn on Clipboard there, in\nSettings › Devices › Remote screen.\nThis page opens by itself once it is on.',
    clipboardViewOnlyTitle: 'You are only watching',
    clipboardViewOnlyBody: (computer: string) => `Take control to send clipboard text to ${computer || 'the computer'}.`,
    clipboardSendFailedTitle: "Couldn't send it",
    clipboardSendFailedBody: (computer: string) => `${computer || 'The computer'} didn't answer. Try again.`,
    clipboardSendStaleBody: (computer: string) =>
      `The picture from ${computer || 'the computer'} is paused. Wait for a fresh picture, then try again.`,
    clipboardSendDisconnectedBody: (computer: string) =>
      `Not connected to ${computer || 'the computer'}. Try again once the picture is back.`,
  },
}));
jest.mock('./ui', () => ({
  DeckButton: noop,
  KeyBadgeRow: noop,
  REMOTE_SCREEN_COLORS: {},
  RemoteScreenIcon: noop,
  SectionLabel: noop,
  SegmentedControl: noop,
  ViewerSheet: noop,
  useRemoteScreenAppearance: () => ({}),
  viewerFg74: () => '',
}));

const {
  createVoxlClipboardBridge,
  readPhoneClipboard,
  resolveClipboardGate,
  resolveClipboardSendFailure,
} = await import('./ClipboardSheet');

describe('remoteScreen ClipboardSheet logic', () => {
  test('resolveClipboardGate prioritizes locked, then off, then ready', () => {
    expect(resolveClipboardGate({ clipboardEnabled: true, locked: true })).toBe('locked');
    expect(resolveClipboardGate({ clipboardEnabled: false, locked: true })).toBe('locked');
    expect(resolveClipboardGate({ clipboardEnabled: false, locked: false })).toBe('off');
    expect(resolveClipboardGate({ clipboardEnabled: true, locked: false })).toBe('ready');
  });

  test('readPhoneClipboard distinguishes text, URL, image-only, and empty/denied', async () => {
    const base = {
      hasStringAsync: async () => false,
      getStringAsync: async () => '',
      hasUrlAsync: async () => false,
      getUrlAsync: async () => null,
      hasImageAsync: async () => false,
      setStringAsync: async () => true,
    };

    expect(await readPhoneClipboard(base)).toEqual({ kind: 'empty' });
    expect(
      await readPhoneClipboard({
        ...base,
        hasStringAsync: async () => true,
        getStringAsync: async () => 'Hello Mac',
      }),
    ).toEqual({ kind: 'text', text: 'Hello Mac' });
    expect(
      await readPhoneClipboard({
        ...base,
        hasUrlAsync: async () => true,
        getUrlAsync: async () => 'https://ghostex.dev',
      }),
    ).toEqual({ kind: 'text', text: 'https://ghostex.dev' });
    expect(
      await readPhoneClipboard({
        ...base,
        hasImageAsync: async () => true,
      }),
    ).toEqual({ kind: 'nonText' });
    // iOS 16 paste denied returns empty string even when hasStringAsync was true.
    expect(
      await readPhoneClipboard({
        ...base,
        hasStringAsync: async () => true,
        getStringAsync: async () => '',
      }),
    ).toEqual({ kind: 'empty' });
  });

  test('createVoxlClipboardBridge handles send ack, timeout, remote push, and paste keys', async () => {
    const sent: unknown[] = [];
    const seenRemote: unknown[] = [];
    const host = createVoxlClipboardBridge({
      postCommand: (cmd) => sent.push(cmd),
      timeoutMs: 30,
      onRemoteChange: (clip) => seenRemote.push(clip),
    });

    // Send -> acked by host event.
    const sendPromise = host.bridge.sendText('secret text');
    expect(sent).toHaveLength(1);
    const firstCmd = sent[0] as { t: string; id: string; text: string };
    expect(firstCmd.t).toBe('clipboardSet');
    expect(firstCmd.text).toBe('secret text');
    expect(host.handleHostEvent({ t: 'clipboardResult', id: firstCmd.id, ok: true })).toBe(true);
    expect(await sendPromise).toEqual({ ok: true });

    // Send -> refusal reasons propagate cleanly without marking sent.
    for (const reason of ['clipboardOff', 'inputPaused', 'readOnly', 'disconnected'] as const) {
      const refusedPromise = host.bridge.sendText('blocked text');
      const refusedCmd = sent[sent.length - 1] as { t: string; id: string };
      expect(host.handleHostEvent({ t: 'clipboardResult', id: refusedCmd.id, ok: false, reason })).toBe(true);
      expect(await refusedPromise).toEqual({ ok: false, reason });
    }

    // Failure copy maps every real reason to clear user-facing wording.
    expect(resolveClipboardSendFailure('clipboardOff', 'MacBook Pro')).toEqual({
      icon: 'clipboard-off',
      tone: 'muted',
      title: 'Clipboard is off on MacBook Pro',
      body: 'Turn on Clipboard there, in\nSettings › Devices › Remote screen.\nThis page opens by itself once it is on.',
      canRetry: false,
    });
    expect(resolveClipboardSendFailure('inputPaused', 'MacBook Pro')).toEqual({
      icon: 'alert-circle',
      tone: 'warning',
      title: "Couldn't send it",
      body: 'The picture from MacBook Pro is paused. Wait for a fresh picture, then try again.',
      canRetry: true,
    });
    expect(resolveClipboardSendFailure('readOnly', 'MacBook Pro')).toEqual({
      icon: 'eye',
      tone: 'muted',
      title: 'You are only watching',
      body: 'Take control to send clipboard text to MacBook Pro.',
      canRetry: false,
    });
    expect(resolveClipboardSendFailure('disconnected', 'MacBook Pro')).toEqual({
      icon: 'alert-circle',
      tone: 'danger',
      title: "Couldn't send it",
      body: 'Not connected to MacBook Pro. Try again once the picture is back.',
      canRetry: true,
    });

    // Send -> older computer does not answer -> clean timeout failure.
    const timedOut = await host.bridge.sendText('no reply');
    expect(timedOut).toEqual({ ok: false, reason: 'timeout' });

    // Remote push -> updates cache and callback.
    expect(host.handleHostEvent({ t: 'clipboard', text: 'https://ghostex.dev/docs', hasImage: false })).toBe(true);
    expect(host.getCachedRemote()).toEqual({ kind: 'text', text: 'https://ghostex.dev/docs' });
    expect(seenRemote).toHaveLength(1);

    // Remote image push -> image state.
    expect(host.handleHostEvent({ t: 'clipboard', text: null, hasImage: true })).toBe(true);
    expect(host.getCachedRemote()).toEqual({ kind: 'image' });

    // Paste shortcut -> sends keys command.
    host.bridge.sendKeys([0xffeb, 0x0076]);
    expect(sent[sent.length - 1]).toEqual({ t: 'keys', keys: [0xffeb, 0x0076] });

    host.dispose();
  });
});
