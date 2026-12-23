/**
 * Run with `bun test src/remoteScreen/viewerShell.test.ts`.
 * Regression & contract verification suite for the RemoteScreen viewer shell,
 * message bridge, Android container props, connection health, and session lifecycle helpers.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('node:fs') as { readFileSync: (path: string, enc: string) => string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('node:path') as { resolve: (...parts: string[]) => string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const bunTest = require('bun:test') as {
  describe: (name: string, body: () => void) => void;
  test: (name: string, body: () => void) => void;
  expect: (value: unknown) => {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toContain(expected: string): void;
    not: { toBeNull(): void; toContain(expected: string): void };
  };
  mock: { module: (spec: string, factory: () => unknown) => void };
};

const { describe, test, expect, mock } = bunTest;

mock.module('react-native', () => ({ Platform: { OS: 'ios' } }));
mock.module('expo-file-system', () => ({
  File: class {},
  Directory: class {},
  Paths: { cache: '/tmp', document: '/tmp' },
  UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
}));
mock.module('../chat/rust/machine-link', () => ({ chatMachineLink: () => ({}) }));
mock.module('../machines/pairing', () => ({ pairingDeviceName: () => 'Test iPhone' }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  buildHostCommandScript,
  parseHostMessage,
  withHostBarParam,
} = require('./hostBridge') as typeof import('./hostBridge');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { remoteScreenAndroidWebViewProps } = require('./android/webViewConfig') as typeof import('./android/webViewConfig');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  parseWebViewHealthMessage,
  reduceConnectionHealth,
  INITIAL_CONNECTION_HEALTH,
} = require('./connectionHealth') as typeof import('./connectionHealth');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  SAVE_DATA_MAX_PIXELS,
  buildViewerStartOptions,
  formatInputRefusedNotice,
  resolveCloseBehavior,
  resolveEffectiveControlHolder,
  resolveFrontWindowTarget,
  resolveHeaderStatusOverride,
  resolveSourceSwitchStrategy,
  resolveTakeControlAction,
  shouldOpenWebViewSoftKeyboard,
  shouldSuppressReconnectOverlay,
  shouldUpdateHostReadOnlyFromPage,
} = require('./viewerSessionLogic') as typeof import('./viewerSessionLogic');

const SCREEN_SRC =
  fs.readFileSync(path.resolve(__dirname, '../screens/RemoteScreenScreen.tsx'), 'utf8') +
  '\n' +
  fs.readFileSync(path.resolve(__dirname, './viewer/ViewerStage.tsx'), 'utf8');

describe('Remote screen viewer shell regressions', () => {
  test('hello.readOnly does not lock hostReadOnly on lease servers, and start/restarts preserve scope + explicit accessLevel/takeControl', () => {
    expect(shouldUpdateHostReadOnlyFromPage(true)).toBe(false);
    expect(shouldUpdateHostReadOnlyFromPage(false)).toBe(true);

    expect(resolveTakeControlAction({ hasMachine: true, hostReadOnly: false, hasLease: true })).toBe('acquire');
    expect(resolveTakeControlAction({ hasMachine: true, hostReadOnly: true, hasLease: true })).toBe('startControl');

    const winTarget = { scope: 'window' as const, windowId: 77, displayId: null, lockWindowScope: true };
    const firstStart = buildViewerStartOptions(winTarget, { saveData: false });
    expect(firstStart).toEqual({
      maxPixels: 1920 * 1080,
      accessLevel: 'control',
      takeControl: false,
      windowId: 77,
      lockWindowScope: true,
    });

    const cellularRestart = buildViewerStartOptions(winTarget, {
      saveData: true,
      accessLevel: 'control',
      takeControl: false,
      leaseId: 'lease-1',
    });
    expect(cellularRestart).toEqual({
      maxPixels: SAVE_DATA_MAX_PIXELS,
      accessLevel: 'control',
      takeControl: false,
      leaseId: 'lease-1',
      windowId: 77,
      lockWindowScope: true,
    });
  });

  test('locked single-window switch uses startRemoteScreen restart instead of 403 display/window switch', () => {
    expect(resolveSourceSwitchStrategy({ currentScope: 'window', windowScopeLocked: true, targetKind: 'display' })).toBe(
      'restart',
    );
    expect(resolveSourceSwitchStrategy({ currentScope: 'window', windowScopeLocked: true, targetKind: 'window' })).toBe(
      'restart',
    );
    expect(resolveSourceSwitchStrategy({ currentScope: 'display', windowScopeLocked: false, targetKind: 'display' })).toBe(
      'inPlace',
    );
    expect(resolveSourceSwitchStrategy({ currentScope: 'display', windowScopeLocked: false, targetKind: 'window' })).toBe(
      'inPlace',
    );
  });

  test('hostBridge serializes commands and parses mobileHostV2 page messages without injecting page code', () => {
    expect(withHostBarParam('http://127.0.0.1:9/api/remoteScreen/t1/')).toBe(
      'http://127.0.0.1:9/api/remoteScreen/t1/?bar=1',
    );
    expect(withHostBarParam('http://127.0.0.1:9/api/remoteScreen/t1/?foo=1')).toBe(
      'http://127.0.0.1:9/api/remoteScreen/t1/?foo=1&bar=1',
    );
    expect(withHostBarParam('http://127.0.0.1:9/api/remoteScreen/t1/?bar=1')).toBe(
      'http://127.0.0.1:9/api/remoteScreen/t1/?bar=1',
    );

    const received: unknown[] = [];
    const win = { voxlHost: (c: unknown) => received.push(c) };
    const cmds = [
      { t: 'frame' as const, x: 0, y: 56, w: 390, h: 244, animate: true, focusZoom: 2 },
      { t: 'trackpad' as const, on: true },
      { t: 'button' as const, button: 1, down: true },
      { t: 'scrollStrip' as const, rect: { x: 346, y: 340, w: 40, h: 280 } },
      { t: 'fit' as const },
      { t: 'pointer' as const, speed: 0.5, follow: false },
      {
        t: 'expectFreshFrame' as const,
        waitForHello: true,
        targetScope: 'window' as const,
        targetWindowId: 42,
      },
    ];
    for (const c of cmds) {
      new Function('window', buildHostCommandScript(c))(win);
    }
    expect(received).toEqual(cmds);

    expect(
      parseHostMessage(
        JSON.stringify({
          t: 'bridgeReady',
          version: 2,
          deskW: 1920,
          deskH: 1080,
          os: 'macos',
          pointerSpeedSupported: true,
          capabilities: ['mobileHostV2', 'keyboardBridgeV1', 'clipboardBridgeV1', 'pointerSpeedV1'],
        }),
      ),
    ).toEqual({
      t: 'bridgeReady',
      version: 2,
      deskW: 1920,
      deskH: 1080,
      os: 'macos',
      pointerSpeedSupported: true,
      capabilities: ['mobileHostV2', 'keyboardBridgeV1', 'clipboardBridgeV1', 'pointerSpeedV1'],
    });
    expect(
      parseHostMessage(
        JSON.stringify({
          t: 'firstFrame',
          deskW: 1920,
          deskH: 1080,
          source: { kind: 'window', windowId: 42, state: 'live' },
        }),
      ),
    ).toEqual({
      t: 'firstFrame',
      deskW: 1920,
      deskH: 1080,
      source: { kind: 'window', windowId: 42, state: 'live' },
    });
    expect(parseHostMessage(JSON.stringify({ t: 'zoom', scale: 1.75 }))).toEqual({ t: 'zoom', scale: 1.75 });
    expect(parseHostMessage(JSON.stringify({ t: 'dragState', dragging: true }))).toEqual({
      t: 'dragState',
      dragging: true,
    });
    expect(parseHostMessage(JSON.stringify({ t: 'sourceState', scope: 'window', windowId: 42, state: 'closed' }))).toEqual({
      t: 'sourceState',
      scope: 'window',
      windowId: 42,
      state: 'closed',
    });
    expect(
      parseHostMessage(
        JSON.stringify({
          t: 'inputRefused',
          scope: 'window',
          windowId: 42,
          reason: 'covered',
          detail: 'Covered by Safari',
          coveredBy: 'Safari',
        }),
      ),
    ).toEqual({
      t: 'inputRefused',
      scope: 'window',
      windowId: 42,
      reason: 'covered',
      detail: 'Covered by Safari',
      message: undefined,
      coveredBy: 'Safari',
    });
    expect(parseHostMessage(JSON.stringify({ t: 'inputReady', scope: 'window', windowId: 42 }))).toEqual({
      t: 'inputReady',
      scope: 'window',
      windowId: 42,
    });
    expect(parseHostMessage(JSON.stringify({ type: 'voxl-haptic', style: 'medium' }))).toEqual({
      type: 'voxl-haptic',
      style: 'medium',
    });
    // Truncated stats are no longer part of the host message contract (fps arrives on health).
    expect(parseHostMessage(JSON.stringify({ t: 'stats', fps: 30 }))).toBeNull();
    expect(formatInputRefusedNotice('covered', 'Safari')).toBe('Safari covers this window');
    expect(formatInputRefusedNotice('covered')).toBe('Another window covers it');
  });

  test('Android WebView props lock native container chrome without injecting page scripts', () => {
    expect(remoteScreenAndroidWebViewProps({}, 'ios')).toEqual({});
    const androidProps = remoteScreenAndroidWebViewProps({}, 'android');
    expect(androidProps.setBuiltInZoomControls).toBe(false);
    expect(androidProps.setDisplayZoomControls).toBe(false);
    expect(androidProps.textZoom).toBe(100);
    expect(androidProps.overScrollMode).toBe('never');
    expect(androidProps.allowsFullscreenVideo).toBe(false);
    expect(androidProps.injectedJavaScript).toBeUndefined();
    expect(androidProps.injectedJavaScriptBeforeContentLoaded).toBeUndefined();
  });

  test('Close never locks an ended session, exits immediately without lock, and suppresses ReconnectOverlay while locking', () => {
    expect(
      resolveCloseBehavior({
        hasMachine: true,
        hasReadySession: true,
        stoppedReason: 'idleTimeout',
        lockRequested: true,
        hostReadOnly: false,
      }),
    ).toEqual({ kind: 'exitImmediately', fireBackgroundLeave: false });

    expect(
      resolveCloseBehavior({
        hasMachine: true,
        hasReadySession: true,
        stoppedReason: null,
        lockRequested: false,
        hostReadOnly: false,
      }),
    ).toEqual({ kind: 'exitImmediately', fireBackgroundLeave: true });

    expect(
      resolveCloseBehavior({
        hasMachine: true,
        hasReadySession: true,
        stoppedReason: null,
        lockRequested: true,
        hostReadOnly: false,
      }),
    ).toEqual({ kind: 'lockAndWait' });

    expect(shouldSuppressReconnectOverlay({ closingLockPending: true, lockReceipt: 'not_requested' })).toBe(true);
    expect(shouldSuppressReconnectOverlay({ closingLockPending: false, lockReceipt: 'confirmed_locked' })).toBe(true);
    expect(shouldSuppressReconnectOverlay({ closingLockPending: false, lockReceipt: 'not_requested' })).toBe(false);
  });

  test('stripped stats payload does not parse as healthy and does not clear stale lock', () => {
    const staleHealth = parseWebViewHealthMessage(
      JSON.stringify({ t: 'health', stale: true, staleReason: 'frame-age', inputPaused: true, frameAgeMs: 4200 }),
    );
    expect(staleHealth).not.toBeNull();
    const locked = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, staleHealth!, 1000);
    expect(locked.stale).toBe(true);
    expect(locked.inputPaused).toBe(true);

    const stripped = parseWebViewHealthMessage(JSON.stringify({ t: 'stats', fps: 30, kbps: 1200, decodeMs: 4 }));
    expect(stripped).toBeNull();
  });

  test('Android keyboard uses native IME proxy while iOS allows WebView soft keyboard', () => {
    expect(shouldOpenWebViewSoftKeyboard('android')).toBe(false);
    expect(shouldOpenWebViewSoftKeyboard('ios')).toBe(true);
  });

  test('iOS crash recovery wired, front window resolves app/title, header aligns with live states', () => {
    expect(SCREEN_SRC).toContain('onContentProcessDidTerminate');
    expect(SCREEN_SRC).not.toContain('injectedJavaScriptBeforeContentLoaded');

    const front = resolveFrontWindowTarget(
      [
        {
          id: 10,
          displayId: 1,
          appName: 'Finder',
          bundleId: null,
          title: 'Downloads',
          pid: 1,
          bounds: { x: 0, y: 0, width: 800, height: 600 },
          onScreen: true,
          active: false,
          protected: false,
        },
        {
          id: 11,
          displayId: 1,
          appName: 'Safari',
          bundleId: null,
          title: 'Ghostex Docs',
          pid: 2,
          bounds: { x: 0, y: 0, width: 800, height: 600 },
          onScreen: true,
          active: true,
          protected: false,
        },
      ],
      'display',
      null,
      '',
    );
    expect(front).toEqual({ appName: 'Safari', windowTitle: 'Ghostex Docs' });

    expect(
      resolveHeaderStatusOverride({
        openingPhase: 'opening',
        pageDisconnected: false,
        controlHolderName: null,
        hasControl: true,
      })?.text,
    ).toBe('Opening…');
    expect(
      resolveHeaderStatusOverride({
        openingPhase: 'live',
        pageDisconnected: true,
        controlHolderName: null,
        hasControl: true,
      })?.text,
    ).toBe('Reconnecting');
    expect(
      resolveHeaderStatusOverride({
        openingPhase: 'live',
        pageDisconnected: false,
        controlHolderName: 'iPad',
        hasControl: false,
      })?.text,
    ).toBe('iPad has control');

    expect(
      resolveEffectiveControlHolder({
        heartbeatHasControl: false,
        heartbeatHolderName: null,
        sessionHasControl: true,
        sessionHolderName: 'iPhone',
      }),
    ).toBeNull();
    expect(
      resolveEffectiveControlHolder({
        heartbeatHasControl: null,
        heartbeatHolderName: null,
        sessionHasControl: true,
        sessionHolderName: 'iPhone',
      }),
    ).toBeNull();
    expect(
      resolveEffectiveControlHolder({
        heartbeatHasControl: false,
        heartbeatHolderName: 'iPad',
        sessionHasControl: true,
        sessionHolderName: 'iPhone',
      }),
    ).toBe('iPad');
  });
});
