/**
 * Run with `bun test src/remoteScreen/mic/MicController.test.ts`.
 * Uses ambient `bun test` globals typed for `tsc --noEmit` (matching `src/remoteScreen/sessionState.test.ts`).
 */
type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toBeUndefined(): void;
  toBeGreaterThan(expected: number): void;
  toBeLessThan(expected: number): void;
  toBeCloseTo(expected: number, numDigits?: number): void;
  toContain(expected: string): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (actual: unknown) => Matchers;

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import { MicController } from './MicController';
import { computerHearing } from './micHearingModel';
import {
  VOXL_MIC_MESSAGE_TYPE,
  parseMicPageMessage,
  remoteScreenMicWebViewProps,
  serializeMicCommandScript,
} from './webViewTransport';
import type {
  RemoteScreenMicCommand,
  RemoteScreenMicHostContext,
  RemoteScreenMicInterruptionReason,
  RemoteScreenMicPageMessage,
  RemoteScreenMicPermissions,
  RemoteScreenMicRoute,
  RemoteScreenMicTransport,
} from './types';

function makeHarness(
  hostOverrides: Partial<RemoteScreenMicHostContext> = {},
  permOverrides: Partial<RemoteScreenMicPermissions> = {},
) {
  const sent: RemoteScreenMicCommand[] = [];
  const interruptions: RemoteScreenMicInterruptionReason[] = [];
  const errors: Array<{ message: string; code: string | null }> = [];
  let nowMs = 1000;
  let nextTimerId = 1;
  const timers = new Map<number, () => void>();
  let settingsOpened = 0;

  const transport: RemoteScreenMicTransport = {
    send(command) {
      sent.push(command);
      return true;
    },
  };

  const permissions: RemoteScreenMicPermissions = {
    check: permOverrides.check ?? (async () => true),
    request:
      permOverrides.request ??
      (async () => ({
        status: 'granted',
        canAskAgain: true,
        message: null,
      })),
    openSettings:
      permOverrides.openSettings ??
      (async () => {
        settingsOpened += 1;
        return true;
      }),
  };

  const controller = new MicController({
    transport,
    permissions,
    hostContext: {
      connected: true,
      cannotControl: false,
      micEnabled: true,
      micDriver: { ready: true, backend: 'ghostex-driver', deviceName: 'Ghostex Microphone' },
      ...hostOverrides,
    },
    now: () => nowMs,
    setTimer: (fn) => {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: (handle) => {
      timers.delete(handle as unknown as number);
    },
    onInterruption: (reason) => interruptions.push(reason),
    onError: (message, code) => errors.push({ message, code }),
  });

  const emitPage = (partial: Partial<RemoteScreenMicPageMessage>) => {
    const msg: RemoteScreenMicPageMessage = {
      type: VOXL_MIC_MESSAGE_TYPE,
      offered: true,
      active: false,
      armed: false,
      mode: controller.getState().mode,
      level: 0,
      error: null,
      errorCode: null,
      interruptedReason: null,
      codec: null,
      armSupported: false,
      held: false,
      computer: null,
      listeners: null,
      route: null,
      ...partial,
    };
    expect(controller.handleWebViewMessage(JSON.stringify(msg))).toBe(true);
  };

  return {
    controller,
    sent,
    interruptions,
    errors,
    emitPage,
    advanceClock: (ms: number) => {
      nowMs += ms;
    },
    flushTimers: () => {
      const callbacks = [...timers.values()];
      timers.clear();
      for (const fn of callbacks) fn();
    },
    getSettingsOpened: () => settingsOpened,
    pendingTimers: () => timers.size,
  };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A panel opened with the permission given and the page's capture warm. */
async function warmPanel(h: ReturnType<typeof makeHarness>) {
  h.controller.setPanelOpen(true);
  await settle();
  h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
}

const armCommands = (h: ReturnType<typeof makeHarness>) =>
  h.sent.filter((c): c is { action: 'arm'; on: boolean } => c.action === 'arm');

describe('MicController', () => {
  test('reports clear off / on / armed states across PTT press and release', async () => {
    const h = makeHarness();
    expect(h.controller.getState().status).toBe('off');
    expect(h.controller.getState().canTalk).toBe(true);
    expect(h.controller.getState().driverDeviceName).toBe('Ghostex Microphone');

    const started = await h.controller.pttDown();
    expect(started).toBe(true);
    expect(h.controller.getState().status).toBe('connecting');
    expect(h.sent).toEqual([{ action: 'pttDown' }]);

    h.emitPage({ active: true, armed: true, mode: 'ptt', level: 0.6, codec: 'opus', seq: 1 });
    expect(h.controller.getState().status).toBe('on');
    expect(h.controller.getState().isTalking).toBe(true);
    expect(h.controller.getState().codec).toBe('opus');
    expect(h.controller.getState().level).toBeGreaterThan(0.3);

    h.controller.pttUp();
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'pttUp' });
    h.emitPage({ active: false, armed: true, mode: 'ptt', level: 0, codec: 'opus', seq: 2 });
    expect(h.controller.getState().status).toBe('armed');
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().isArmed).toBe(true);
    expect(h.controller.getState().level).toBe(0);
  });

  test('early PTT release while permission dialog is pending never turns mic on', async () => {
    let resolvePerm!: (v: { status: 'granted'; canAskAgain: boolean; message: null }) => void;
    const h = makeHarness(
      {},
      {
        request: () =>
          new Promise((resolve) => {
            resolvePerm = resolve;
          }),
      },
    );

    const pending = h.controller.pttDown();
    expect(h.controller.getState().status).toBe('connecting');

    // User lifts finger before the permission dialog resolves.
    h.controller.pttUp();
    expect(h.controller.getState().status).toBe('off');

    resolvePerm({ status: 'granted', canAskAgain: true, message: null });
    expect(await pending).toBe(false);
    expect(h.sent).toEqual([]);
    expect(h.controller.getState().status).toBe('off');
  });

  test('quick PTT release after pttDown sent while getUserMedia is pending sends pttUp and rejects late active', async () => {
    const h = makeHarness();

    // Permission granted immediately, so `pttDown` is sent to the WebView while page `getUserMedia` is still opening.
    expect(await h.controller.pttDown()).toBe(true);
    expect(h.sent).toEqual([{ action: 'pttDown' }]);
    expect(h.controller.getState().status).toBe('connecting');

    // User lets go before the WebView ever sends `active: true` or `armed: true`.
    h.controller.pttUp();
    expect(h.sent).toEqual([{ action: 'pttDown' }, { action: 'pttUp' }]);
    expect(h.controller.getState().status).toBe('off');

    // Even if an out-of-order/late page frame claims `active: true` in PTT while finger is up,
    // controller immediately re-sends `pttUp` and keeps mic off.
    h.emitPage({ active: true, armed: true, mode: 'ptt', level: 0.7, codec: 'opus', seq: 1 });
    expect(h.sent).toEqual([{ action: 'pttDown' }, { action: 'pttUp' }, { action: 'pttUp' }]);
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().level).toBe(0);

    // Same guard for Keep-on / Live mode: if backgrounding happens while getUserMedia is pending
    // and a late `active: true` frame arrives, controller immediately sends `stop` and stays off.
    expect(await h.controller.toggleKeepOn()).toBe(true);
    h.controller.handleAppStateChange('background');
    const sentBeforeLate = h.sent.length;
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.6, codec: 'opus', seq: 2 });
    expect(h.sent[sentBeforeLate]).toEqual({ action: 'stop' });
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().keptOn).toBe(false);
  });

  test('supports Live mode and stops cleanly', async () => {
    const h = makeHarness();
    expect(await h.controller.startLive()).toBe(true);
    expect(h.sent).toEqual([{ action: 'start', mode: 'live' }]);
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.5, codec: 'pcm', seq: 1 });
    expect(h.controller.getState().status).toBe('on');
    expect(h.controller.getState().mode).toBe('live');

    expect(await h.controller.toggleKeepOn()).toBe(false);
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'stop' });
    expect(h.controller.getState().status).toBe('off');
  });

  test('reports blocked permission and opens Settings when requested', async () => {
    const h = makeHarness(
      {},
      {
        request: async () => ({
          status: 'blocked',
          canAskAgain: false,
          message: 'Allow microphone in Settings.',
        }),
      },
    );

    expect(await h.controller.pttDown()).toBe(false);
    const st = h.controller.getState();
    expect(st.status).toBe('blocked');
    expect(st.canAskAgain).toBe(false);
    expect(st.canTalk).toBe(false);
    expect(st.message).toBe('Allow microphone in Settings.');

    expect(await h.controller.openPermissionSettings()).toBe(true);
    expect(h.getSettingsOpened()).toBe(1);
  });

  test('reports driver-missing, host-disabled, and view-only clearly', async () => {
    const missing = makeHarness({
      micEnabled: true,
      micDriver: {
        ready: false,
        backend: 'none',
        installHint: 'Install Ghostex Microphone on your Mac.',
      },
    });
    expect(missing.controller.getState().status).toBe('driver-missing');
    expect(missing.controller.getState().canTalk).toBe(false);
    expect(missing.controller.getState().message).toBe('Install Ghostex Microphone on your Mac.');
    expect(await missing.controller.pttDown()).toBe(false);

    // Also infers driver-missing when micEnabled is true, connected, and viewer page reports offered=false.
    const inferred = makeHarness({ micEnabled: true, micDriver: null });
    inferred.emitPage({ offered: false, active: false, armed: false, seq: 1 });
    expect(inferred.controller.getState().status).toBe('driver-missing');

    const disabled = makeHarness({ micEnabled: false });
    expect(disabled.controller.getState().status).toBe('host-disabled');
    expect(await disabled.controller.startLive()).toBe(false);

    const cannotControl = makeHarness({ cannotControl: true });
    expect(cannotControl.controller.getState().status).toBe('cannot-control');
    expect(await cannotControl.controller.startLive()).toBe(false);
  });

  test('stops immediately on backgrounding, call interruption, and headset route change', async () => {
    const h = makeHarness();

    // 1. Backgrounding via AppState stops Live mic.
    await h.controller.startLive();
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.7, seq: 1 });
    expect(h.controller.getState().status).toBe('on');

    h.controller.handleAppStateChange('background');
    expect(h.controller.getState().status).toBe('interrupted');
    expect(h.controller.getState().interruptionReason).toBe('background');
    expect(h.controller.getState().level).toBe(0);
    expect(h.interruptions).toEqual(['background']);
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'stop', reason: 'background' });

    // 2. Native phone call / audio focus loss stops active mic.
    h.controller.handleAppStateChange('active');
    await h.controller.startLive();
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.5, seq: 2 });
    h.controller.handleNativeVoiceStatus('focusPaused');
    expect(h.controller.getState().status).toBe('interrupted');
    expect(h.controller.getState().interruptionReason).toBe('call');
    expect(h.interruptions).toEqual(['background', 'call']);

    // 3. Headset unplug / route change reported by viewer page stops active mic.
    await h.controller.startLive();
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.5, seq: 3 });
    h.emitPage({
      active: false,
      armed: false,
      mode: 'live',
      level: 0,
      interruptedReason: 'route-change',
      seq: 4,
    });
    expect(h.controller.getState().status).toBe('interrupted');
    expect(h.controller.getState().interruptionReason).toBe('route-change');
    expect(h.interruptions).toEqual(['background', 'call', 'route-change']);
  });

  test('smooths level meter values, holds peak, and decays stale levels to zero', async () => {
    const h = makeHarness();
    await h.controller.startLive();

    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.8, seq: 1 });
    const first = h.controller.getState();
    expect(first.level).toBeCloseTo(0.52, 2);
    expect(first.peakLevel).toBeCloseTo(0.52, 2);

    h.advanceClock(100);
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.1, seq: 2 });
    const second = h.controller.getState();
    expect(second.level).toBeLessThan(first.level);
    expect(second.peakLevel).toBeCloseTo(first.peakLevel, 2);

    // Stale meter decays to zero if audio packets pause.
    h.flushTimers();
    expect(h.controller.getState().level).toBe(0);
    expect(h.controller.getState().peakLevel).toBe(0);
  });

  test('ignores unrelated WebView messages and serializes commands safely', () => {
    expect(parseMicPageMessage(JSON.stringify({ type: 'voxl-haptic', style: 'light' }))).toBeNull();
    expect(parseMicPageMessage('not json')).toBeNull();
    expect(serializeMicCommandScript({ action: 'start', mode: 'live' })).toContain('voxlMic.start("live")');
    expect(serializeMicCommandScript({ action: 'pttDown' })).toContain('voxlMic.pttDown()');
    expect(serializeMicCommandScript({ action: 'stop', reason: 'call' })).toContain('voxlMic.stop("call")');

    expect(remoteScreenMicWebViewProps('ios').mediaCapturePermissionGrantType).toBe('grantIfSameHostElsePrompt');
    expect(remoteScreenMicWebViewProps('android').mediaCapturePermissionGrantType).toBeUndefined();
  });

  test('Keep on latches live mode, taps mute/unmute without leaving Keep on, and exits cleanly', async () => {
    const h = makeHarness();

    // Start Keep on.
    expect(await h.controller.toggleKeepOn()).toBe(true);
    expect(h.controller.getState().keptOn).toBe(true);
    expect(h.controller.getState().keptMuted).toBe(false);
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.6, codec: 'opus', seq: 1 });
    expect(h.controller.getState().isTalking).toBe(true);
    expect(h.controller.getState().liveStartedAtMs).toBe(1000);

    // Tap big button to mute while Kept on: stops audio, nothing red, stays keptOn.
    expect(await h.controller.toggleKeepOnMute()).toBe(false);
    expect(h.controller.getState().keptOn).toBe(true);
    expect(h.controller.getState().keptMuted).toBe(true);
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().liveStartedAtMs).toBeNull();
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'stop' });

    // Tap big button again to unmute while Kept on.
    h.advanceClock(5000);
    expect(await h.controller.toggleKeepOnMute()).toBe(true);
    expect(h.controller.getState().keptOn).toBe(true);
    expect(h.controller.getState().keptMuted).toBe(false);
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'start', mode: 'live' });
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.4, codec: 'opus', seq: 2 });
    expect(h.controller.getState().isTalking).toBe(true);
    expect(h.controller.getState().liveStartedAtMs).toBe(6000);

    // Press Kept on to exit Keep on completely.
    expect(await h.controller.toggleKeepOn()).toBe(false);
    expect(h.controller.getState().keptOn).toBe(false);
    expect(h.controller.getState().keptMuted).toBe(false);
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().mode).toBe('ptt');
  });

  test('session-only host mute and computer lock stop mic immediately and never auto-resume', async () => {
    const h = makeHarness();

    await h.controller.toggleKeepOn();
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.7, seq: 1 });
    expect(h.controller.getState().isTalking).toBe(true);

    // Host presses Mute on desktop share bar.
    h.controller.updateHostContext({ micMuted: true });
    expect(h.controller.getState().status).toBe('muted-by-host');
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().keptOn).toBe(false);
    expect(h.controller.getState().canTalk).toBe(false);
    expect(await h.controller.pttDown()).toBe(false);
    expect(await h.controller.startLive()).toBe(false);

    // Host unmutes: returns to idle off (never auto-resumes).
    h.controller.updateHostContext({ micMuted: false });
    expect(h.controller.getState().status).toBe('off');
    expect(h.controller.getState().canTalk).toBe(true);
    expect(h.controller.getState().isTalking).toBe(false);

    // Computer locks while talking: stops and clears Keep on.
    await h.controller.toggleKeepOn();
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.5, seq: 2 });
    h.controller.updateHostContext({ computerLocked: true });
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().keptOn).toBe(false);
    expect(h.controller.getState().canTalk).toBe(false);
    h.controller.updateHostContext({ computerLocked: false });
    expect(h.controller.getState().isTalking).toBe(false);
  });

  test('20 Hz level ticks notify level subscribers without firing discrete state subscribers', async () => {
    const h = makeHarness();
    let discreteCalls = 0;
    let levelCalls = 0;
    const unsubState = h.controller.subscribe(() => {
      discreteCalls += 1;
    });
    const unsubLevel = h.controller.subscribeLevel(() => {
      levelCalls += 1;
    });

    await h.controller.startLive();
    h.emitPage({ active: true, armed: true, mode: 'live', level: 0.4, codec: 'opus', seq: 1 });
    // Reset counters once streaming is established.
    discreteCalls = 0;
    levelCalls = 0;

    for (let i = 2; i <= 21; i += 1) {
      h.advanceClock(50);
      h.emitPage({
        active: true,
        armed: true,
        mode: 'live',
        level: ((i % 9) + 1) / 10,
        codec: 'opus',
        seq: i,
      });
    }

    expect(levelCalls).toBe(20);
    expect(discreteCalls).toBe(0);
    expect(h.controller.getLevel().level).toBeGreaterThan(0);

    unsubState();
    unsubLevel();
  });

  test('older servers without mic gate keep canTalk false, and dispose while connecting stops capture', async () => {
    // Older 13.10.0 server: micEnabled is null, micDriver is null, page never announces offered=true.
    const older = makeHarness({ micEnabled: null, micDriver: null });
    expect(older.controller.getState().canTalk).toBe(false);
    expect(await older.controller.pttDown()).toBe(false);
    expect(older.sent).toEqual([]);

    // Once a newer page announces offered=true, canTalk unlocks.
    older.emitPage({ offered: true, active: false, armed: false, seq: 1 });
    expect(older.controller.getState().canTalk).toBe(true);

    // Disposing while PTT capture is still opening (`connecting`) MUST send `stop`.
    const h = makeHarness();
    expect(await h.controller.pttDown()).toBe(true);
    expect(h.controller.getState().status).toBe('connecting');
    h.controller.dispose();
    expect(h.sent).toEqual([{ action: 'pttDown' }, { action: 'stop' }]);
  });

  test('installed-not-loaded driver switches to ready automatically after Core Audio reload', () => {
    const h = makeHarness({
      micEnabled: true,
      micDriver: {
        platform: 'macos',
        backend: 'ghostex-driver',
        ready: false,
        driverInstalled: true,
        driverLoaded: false,
        installHint:
          'Installed, but this Mac has not picked it up yet. Click Restart sound in Settings > Devices > Remote screen (takes a moment and cuts off calls and music). If it still is not there afterwards, restart this Mac to finish.',
      },
    });
    h.emitPage({ offered: false, active: false, armed: false, seq: 1 });
    expect(h.controller.getState().status).toBe('driver-missing');
    expect(h.controller.getState().message).toContain('Restart sound');

    // After Core Audio reloads on the Mac, status poll + helper micOffer arrive automatically.
    h.controller.updateHostContext({
      micDriver: {
        platform: 'macos',
        backend: 'ghostex-driver',
        ready: true,
        driverInstalled: true,
        driverLoaded: true,
        deviceName: 'Ghostex Microphone',
        installHint: null,
      },
    });
    h.emitPage({ offered: true, active: false, armed: false, seq: 2 });
    expect(h.controller.getState().status).toBe('off');
    expect(h.controller.getState().canTalk).toBe(true);
    expect(h.controller.getState().driverDeviceName).toBe('Ghostex Microphone');
  });
});

describe('MicController with the Voice panel open', () => {
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  test('opening the panel warms the computer and closing it lets go', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    expect(h.sent).toEqual([{ action: 'arm', on: true }]);
    h.controller.setPanelOpen(false);
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'arm', on: false });
  });

  test('without the permission the panel does not open the microphone (the first press asks)', async () => {
    const h = makeHarness({}, { check: async () => false });
    h.controller.setPanelOpen(true);
    await flush();
    expect(h.sent).toEqual([]);
  });

  test('a press on a warm panel is on at once and never says connecting', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    expect(h.controller.getState().warm).toBe(true);
    const pressed = h.controller.pttDown();
    // Synchronously: no permission round trip, no connecting.
    expect(h.controller.getState().status).toBe('on');
    expect(h.sent[h.sent.length - 1]).toEqual({ action: 'pttDown' });
    expect(await pressed).toBe(true);
  });

  test('an older computer without arm keeps the connecting step', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    h.emitPage({ armSupported: false, armed: true, seq: 1 });
    await h.controller.pttDown();
    expect(h.controller.getState().status).toBe('connecting');
  });

  test('speech on the phone with nothing at the computer is called out', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    void h.controller.pttDown();
    let seq = 2;
    for (let i = 0; i < 20; i += 1) {
      h.advanceClock(100);
      h.emitPage({
        armSupported: true,
        held: true,
        armed: true,
        active: true,
        mode: 'ptt',
        level: 0.6,
        computer: { level: 0, peak: 0, talking: true, holes: 0, bufferMs: 80 },
        seq: seq++,
      });
    }
    expect(h.controller.getState().hearing).toBe('silent');
  });

  test('the computer hearing the voice is reported as such', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    void h.controller.pttDown();
    h.advanceClock(100);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      mode: 'ptt',
      level: 0.6,
      computer: { level: 0.4, peak: 0.6, talking: true, holes: 0, bufferMs: 80 },
      seq: 2,
    });
    expect(h.controller.getState().hearing).toBe('hearing');
    expect(h.controller.getLevel().computerLevel).toBeGreaterThan(0.1);
  });

  test('a shortcut waits for the computer to switch its input, and no longer', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    let routed = false;
    const waiting = h.controller.whenRouted().then(() => {
      routed = true;
    });
    await flush();
    expect(routed).toBe(false);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      route: { routed: true, switched: true, previous: 'AirPods', current: 'Ghostex Microphone', reason: null },
      seq: 2,
    });
    await waiting;
    expect(routed).toBe(true);
    expect(h.controller.getState().route?.previous).toBe('AirPods');
  });

  test('a reloaded page that forgot the panel is warmed again', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await flush();
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    h.emitPage({ armSupported: true, held: false, armed: false, seq: 2 });
    expect(h.sent.filter((c) => c.action === 'arm').length).toBe(2);
  });
});

describe('MicController: the computer follows whether this phone may talk', () => {
  test('Keep on keeps Ghostex Microphone after Voice is left, and lets go when it ends', async () => {
    const h = makeHarness();
    await warmPanel(h);
    await h.controller.startLive();
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, mode: 'live', seq: 2 });
    h.controller.setPanelOpen(false); // Trackpad, or another tab
    expect(armCommands(h).filter((c) => !c.on).length).toBe(0);
    await h.controller.toggleKeepOn(); // Keep on off, Voice still closed
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
  });

  test('backgrounding ends a warm-up still in progress quietly and warms again on return', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await settle(); // arm(true) went out; the page is still opening its capture
    h.controller.handleAppStateChange('background');
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    expect(h.controller.getState().interruptionReason).toBeNull();
    // A reconnecting page that still holds the panel is told again to let go, never armed.
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    expect(armCommands(h).filter((c) => c.on).length).toBe(1);
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    h.controller.handleAppStateChange('active');
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: true });
  });

  test('a call while talking stops, lets the computer go, and warms again after the call', async () => {
    const h = makeHarness();
    await warmPanel(h);
    void h.controller.pttDown();
    await settle();
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, seq: 2 });
    h.controller.handleNativeVoiceStatus('focusPaused');
    expect(h.sent.some((c) => c.action === 'stop' && c.reason === 'call')).toBe(true);
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    expect(h.controller.getState().interruptionReason).toBe('call');
    h.controller.handleNativeVoiceStatus('focusResumed');
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: true });
  });

  test('Freefall dictation or a Ghostex call takes the microphone from a warm panel', async () => {
    const h = makeHarness();
    await warmPanel(h);
    h.controller.setOtherVoiceSource(true);
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    h.controller.setOtherVoiceSource(false);
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: true });
  });

  test('a warm press the page answers with an error does not stay on', async () => {
    const h = makeHarness();
    await warmPanel(h);
    void h.controller.pttDown();
    await settle();
    expect(h.controller.getState().status).toBe('on');
    h.emitPage({
      armSupported: true,
      held: true,
      armed: false,
      error: 'No microphone available',
      errorCode: 'failed',
      seq: 2,
    });
    expect(h.controller.getState().status).toBe('error');
  });

  test('a warm press the page never confirms does not stay on', async () => {
    const h = makeHarness();
    await warmPanel(h);
    void h.controller.pttDown();
    await settle();
    expect(h.controller.getState().status).toBe('on');
    h.advanceClock(1000);
    h.flushTimers();
    expect(h.controller.getState().status === 'on').toBe(false);
  });

  test('an input picked on the computer after the switch is reported, not hidden', async () => {
    const h = makeHarness();
    await warmPanel(h);
    const route = {
      routed: true,
      switched: true,
      previous: 'MacBook Pro Microphone',
      current: 'Ghostex Microphone',
      reason: null,
    };
    const listeners = (defaultIsVirtualMic: boolean, defaultInput: string) => ({
      apps: [],
      any: false,
      defaultInput,
      defaultIsVirtualMic,
      elsewhere: [],
    });
    // A report from before the switch arrives late: still "listens now".
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      listeners: listeners(false, 'MacBook Pro Microphone'),
      seq: 2,
    });
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      listeners: listeners(false, 'MacBook Pro Microphone'),
      route,
      seq: 3,
    });
    expect(computerHearing(h.controller.getState(), 'MacBook Pro')?.text).toBe(
      'MacBook Pro listens to Ghostex Microphone now, instead of MacBook Pro Microphone.',
    );
    // Then the computer reports it listens to Ghostex Microphone, and later AirPods are picked.
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      listeners: listeners(true, 'Ghostex Microphone'),
      route,
      seq: 4,
    });
    h.emitPage({ armSupported: true, held: true, armed: true, listeners: listeners(false, 'AirPods'), route, seq: 5 });
    expect(computerHearing(h.controller.getState(), 'MacBook Pro')?.text).toBe(
      'MacBook Pro uses AirPods. Pick Ghostex Microphone in your app.',
    );
  });

  test('level ticks with the same listeners and route never redraw the screen', async () => {
    const h = makeHarness();
    let discrete = 0;
    h.controller.subscribe(() => {
      discrete += 1;
    });
    await warmPanel(h);
    const listeners = {
      apps: ['Skydive'],
      any: true,
      defaultInput: 'Ghostex Microphone',
      defaultIsVirtualMic: true,
      elsewhere: [],
    };
    const route = { routed: true, switched: true, previous: 'AirPods', current: 'Ghostex Microphone', reason: null };
    h.emitPage({ armSupported: true, held: true, armed: true, listeners, route, seq: 2 });
    const before = discrete;
    for (let i = 0; i < 20; i += 1) {
      h.emitPage({
        armSupported: true,
        held: true,
        armed: true,
        listeners,
        route,
        computer: { level: 0.1 * (i % 3), peak: 0.2, talking: false, holes: 0, bufferMs: 60 },
        seq: 3 + i,
      });
    }
    expect(discrete).toBe(before);
  });

  test('an early answer clears the shortcut wait', async () => {
    const h = makeHarness();
    await warmPanel(h);
    const waiting = h.controller.whenRouted();
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      route: { routed: true, switched: false, previous: null, current: 'Ghostex Microphone', reason: null },
      seq: 2,
    });
    await waiting;
    expect(h.pendingTimers()).toBe(0);
  });
});

describe('MicController: a computer that switches on each press', () => {
  const onPress: RemoteScreenMicRoute = {
    routed: false,
    switched: false,
    previous: null,
    current: 'MacBook Pro Microphone',
    reason: 'onPress',
  };
  const elsewhere = {
    apps: [],
    any: false,
    defaultInput: 'MacBook Pro Microphone',
    defaultIsVirtualMic: false,
    elsewhere: [{ app: 'an app that captures the screen', device: 'MacBook Pro Microphone' }],
  };

  test('the first press counts while the panel still arms: red at once and sent at once', async () => {
    const h = makeHarness();
    h.controller.setPanelOpen(true);
    await settle();
    // The page knows the panel but its capture is not warm yet.
    h.emitPage({ armSupported: true, held: true, armed: false, seq: 1 });
    void h.controller.pttDown();
    expect(h.controller.getState().isTalking).toBe(true);
    expect(h.sent.filter((c) => c.action === 'pttDown').length).toBe(1);
    // A quick release still reaches the page, which keeps what it captured.
    h.controller.pttUp();
    expect(h.sent.filter((c) => c.action === 'pttUp').length).toBe(1);
  });

  test('before the press nothing is wrong: the line says it switches when you talk', async () => {
    const h = makeHarness();
    await warmPanel(h);
    h.emitPage({ armSupported: true, held: true, armed: true, route: onPress, listeners: elsewhere, seq: 2 });
    const state = h.controller.getState();
    expect(computerHearing(state, 'MacBook Pro')?.text).toBe(
      RemoteScreenMicCopy.switchesWhenYouTalk('MacBook Pro', 'Ghostex Microphone'),
    );
  });

  test('an app still on another microphone well after the switch is named, not before', async () => {
    const h = makeHarness();
    await warmPanel(h);
    h.emitPage({ armSupported: true, held: true, armed: true, route: onPress, listeners: elsewhere, seq: 2 });
    void h.controller.pttDown();
    const switched = {
      routed: true,
      switched: true,
      previous: 'MacBook Pro Microphone',
      current: 'Ghostex Microphone',
      reason: null,
    };
    // The computer's input is Ghostex Microphone now; the app still records from its own.
    const stillElsewhere = { ...elsewhere, defaultInput: 'Ghostex Microphone', defaultIsVirtualMic: true };
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      route: switched,
      listeners: stillElsewhere,
      seq: 3,
    });
    // Apps that follow the input open it within about 2 s of the switch: no warning yet, and no
    // "nobody listens" either while an app may still move over.
    expect(computerHearing(h.controller.getState(), 'MacBook Pro')?.text).toBe(
      RemoteScreenMicCopy.listensNowInstead('MacBook Pro', 'MacBook Pro Microphone', 'Ghostex Microphone'),
    );
    h.advanceClock(2700);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      route: switched,
      listeners: stillElsewhere,
      seq: 4,
    });
    expect(computerHearing(h.controller.getState(), 'MacBook Pro')?.text).toBe(
      RemoteScreenMicCopy.listensNowInstead('MacBook Pro', 'MacBook Pro Microphone', 'Ghostex Microphone'),
    );
    h.advanceClock(800);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      route: switched,
      listeners: stillElsewhere,
      seq: 5,
    });
    expect(computerHearing(h.controller.getState(), 'MacBook Pro')?.text).toBe(
      RemoteScreenMicCopy.appListensElsewhere(
        'an app that captures the screen',
        'MacBook Pro Microphone',
        'Ghostex Microphone',
      ),
    );
  });

  test('after the press the computer has its own input back: no warning, the next press switches', async () => {
    const h = makeHarness();
    await warmPanel(h);
    h.emitPage({ armSupported: true, held: true, armed: true, route: onPress, listeners: elsewhere, seq: 2 });
    void h.controller.pttDown();
    const switched = {
      routed: true,
      switched: true,
      previous: 'MacBook Pro Microphone',
      current: 'Ghostex Microphone',
      reason: null,
    };
    const heard = {
      apps: ['Skydive'],
      any: true,
      defaultInput: 'Ghostex Microphone',
      defaultIsVirtualMic: true,
      elsewhere: [],
    };
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      route: switched,
      listeners: heard,
      seq: 3,
    });
    h.controller.pttUp();
    // The last word played: the computer gave its own microphone back, and says so once a second.
    h.emitPage({ armSupported: true, held: true, armed: true, route: switched, listeners: elsewhere, seq: 4 });
    h.advanceClock(2000);
    h.emitPage({ armSupported: true, held: true, armed: true, route: switched, listeners: elsewhere, seq: 5 });
    const state = h.controller.getState();
    expect(state.routeContradicted).toBe(false);
    expect(computerHearing(state, 'MacBook Pro')?.text).toBe(
      RemoteScreenMicCopy.switchesWhenYouTalk('MacBook Pro', 'Ghostex Microphone'),
    );
  });

  test('nobody listening is said only after the first words had time to find a reader', async () => {
    const h = makeHarness();
    await warmPanel(h);
    const none = { apps: [], any: false, defaultInput: 'Ghostex Microphone', defaultIsVirtualMic: true, elsewhere: [] };
    h.emitPage({ armSupported: true, held: true, armed: true, route: onPress, listeners: none, seq: 2 });
    void h.controller.pttDown();
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, route: onPress, listeners: none, seq: 3 });
    h.advanceClock(1500);
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, route: onPress, listeners: none, seq: 4 });
    expect(h.controller.getState().nobodyListening).toBe(false);
    h.advanceClock(1300);
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, route: onPress, listeners: none, seq: 5 });
    expect(h.controller.getState().nobodyListening).toBe(true);
    expect(computerHearing(h.controller.getState(), 'MacBook Pro')?.text).toBe(
      'Nobody on MacBook Pro is listening yet. Start the app that should hear you.',
    );
  });
});

describe('MicController: each press has its own route', () => {
  test('a second press starts without the first press warning about the input', async () => {
    const h = makeHarness();
    await warmPanel(h);
    const onPress: RemoteScreenMicRoute = {
      routed: false,
      switched: false,
      previous: null,
      current: 'MacBook Pro Microphone',
      reason: 'onPress',
    };
    const switched: RemoteScreenMicRoute = {
      routed: true,
      switched: true,
      previous: 'MacBook Pro Microphone',
      current: 'Ghostex Microphone',
      reason: null,
    };
    const heard = {
      apps: ['Skydive'],
      any: true,
      defaultInput: 'Ghostex Microphone',
      defaultIsVirtualMic: true,
      elsewhere: [],
    };
    const givenBack = {
      apps: [],
      any: false,
      defaultInput: 'MacBook Pro Microphone',
      defaultIsVirtualMic: false,
      elsewhere: [{ app: 'an app that captures the screen', device: 'MacBook Pro Microphone' }],
    };
    h.emitPage({ armSupported: true, held: true, armed: true, route: onPress, seq: 2 });
    void h.controller.pttDown();
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      route: switched,
      listeners: heard,
      seq: 3,
    });
    h.controller.pttUp();
    h.emitPage({ armSupported: true, held: true, armed: true, route: switched, listeners: givenBack, seq: 4 });
    h.advanceClock(5000);
    h.emitPage({ armSupported: true, held: true, armed: true, route: switched, listeners: givenBack, seq: 5 });
    // The second press, before and after the computer says the same route as last time.
    void h.controller.pttDown();
    const atPress = h.controller.getState();
    expect(atPress.routeContradicted).toBe(false);
    expect(atPress.elsewhereAfterSwitch).toBe(false);
    expect(computerHearing(atPress, 'MacBook Pro')?.warning ?? false).toBe(false);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: true,
      active: true,
      route: switched,
      listeners: givenBack,
      seq: 6,
    });
    const afterRoute = h.controller.getState();
    expect(afterRoute.routeContradicted).toBe(false);
    expect(computerHearing(afterRoute, 'MacBook Pro')?.warning ?? false).toBe(false);
  });
});

describe('MicController: Keep on after a short drop', () => {
  async function keptOn(h: ReturnType<typeof makeHarness>) {
    await warmPanel(h);
    await h.controller.startLive();
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, mode: 'live', seq: 2 });
    expect(h.controller.getState().keptOn).toBe(true);
  }
  const startsLive = (h: ReturnType<typeof makeHarness>) =>
    h.sent.filter((c) => c.action === 'start' && c.mode === 'live').length;
  const comesBack = async (h: ReturnType<typeof makeHarness>) => {
    h.controller.updateHostContext({ connected: true });
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 1 });
    await settle();
  };

  test('the link back within 10 s: Keep on goes on by itself and shows red', async () => {
    const h = makeHarness();
    await keptOn(h);
    const before = startsLive(h);
    h.controller.updateHostContext({ connected: false });
    expect(h.controller.getState().keptOn).toBe(false);
    h.advanceClock(4000);
    await comesBack(h);
    expect(startsLive(h)).toBe(before + 1);
    expect(h.controller.getState().keptOn).toBe(true);
    expect(h.controller.getState().isTalking).toBe(true);
  });

  test('later than 10 s, after the app went away, after a call or after leaving the panel: it stays off', async () => {
    const late = makeHarness();
    await keptOn(late);
    late.controller.updateHostContext({ connected: false });
    late.advanceClock(10_500);
    const lateBefore = startsLive(late);
    await comesBack(late);
    expect(startsLive(late)).toBe(lateBefore);
    expect(late.controller.getState().keptOn).toBe(false);

    const away = makeHarness();
    await keptOn(away);
    away.controller.updateHostContext({ connected: false });
    away.controller.handleAppStateChange('background');
    away.controller.handleAppStateChange('active');
    const awayBefore = startsLive(away);
    await comesBack(away);
    expect(startsLive(away)).toBe(awayBefore);

    const call = makeHarness();
    await keptOn(call);
    call.controller.updateHostContext({ connected: false });
    call.controller.handleNativeVoiceStatus('focusPaused');
    call.controller.handleNativeVoiceStatus('focusResumed');
    const callBefore = startsLive(call);
    await comesBack(call);
    expect(startsLive(call)).toBe(callBefore);

    const left = makeHarness();
    await keptOn(left);
    left.controller.updateHostContext({ connected: false });
    left.controller.setPanelChosen(false);
    const leftBefore = startsLive(left);
    await comesBack(left);
    expect(startsLive(left)).toBe(leftBefore);
  });

  test('Keep on muted at the drop comes back muted, and nothing is sent', async () => {
    const h = makeHarness();
    await keptOn(h);
    await h.controller.toggleKeepOnMute();
    expect(h.controller.getState().keptMuted).toBe(true);
    h.controller.updateHostContext({ connected: false });
    const before = startsLive(h);
    await comesBack(h);
    expect(startsLive(h)).toBe(before);
    expect(h.controller.getState().keptOn).toBe(true);
    expect(h.controller.getState().keptMuted).toBe(true);
    expect(h.controller.getState().isTalking).toBe(false);
  });
});

describe('MicController: a call that ends without "resumed"', () => {
  test('the panel comes back by itself once the app is in front again', async () => {
    const h = makeHarness();
    await warmPanel(h);
    // A phone call; Ghostex's own voice session ends with it, so `focusResumed` never comes.
    h.controller.handleNativeVoiceStatus('focusPaused');
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    // While the app never left the front, the panel still waits for the call to end.
    h.controller.handleAppStateChange('active');
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    h.controller.handleAppStateChange('background'); // the call screen
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: false });
    h.controller.handleAppStateChange('active'); // back in Ghostex after the call
    expect(armCommands(h).at(-1)).toEqual({ action: 'arm', on: true });
  });
});

describe('MicController: Keep on after a drop resumes only when left active on the Voice panel', () => {
  async function keptOnPanel(h: ReturnType<typeof makeHarness>) {
    await warmPanel(h);
    await h.controller.startLive();
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, mode: 'live', seq: 2 });
    expect(h.controller.getState().keptOn).toBe(true);
  }
  const startsLive = (h: ReturnType<typeof makeHarness>) =>
    h.sent.filter((c) => c.action === 'start' && c.mode === 'live').length;
  const pageBack = async (h: ReturnType<typeof makeHarness>, seq: number) => {
    h.emitPage({ armSupported: true, held: true, armed: true, seq });
    await settle();
  };

  test('dropped while on another tab, it stays off when Voice is opened again', async () => {
    const h = makeHarness();
    await keptOnPanel(h);
    h.controller.setPanelOpen(false); // Trackpad
    h.controller.setPanelChosen(false);
    h.controller.updateHostContext({ connected: false });
    h.advanceClock(4000);
    h.controller.updateHostContext({ connected: true });
    await pageBack(h, 1);
    const before = startsLive(h);
    h.advanceClock(3000);
    h.controller.setPanelOpen(true); // the user only looks at Voice
    await settle();
    await pageBack(h, 2);
    expect(startsLive(h)).toBe(before);
    expect(h.controller.getState().keptOn).toBe(false);
  });

  test('muted, locked or taken over at the computer meanwhile, it stays off once that ends', async () => {
    for (const blocked of [{ micMuted: true }, { computerLocked: true }, { cannotControl: true }] as const) {
      const h = makeHarness();
      await keptOnPanel(h);
      h.controller.updateHostContext({ connected: false });
      h.controller.updateHostContext(blocked);
      h.advanceClock(2000);
      h.controller.updateHostContext({ connected: true });
      await pageBack(h, 1);
      const before = startsLive(h);
      h.controller.updateHostContext({ micMuted: false, computerLocked: false, cannotControl: false });
      await pageBack(h, 2);
      expect(startsLive(h)).toBe(before);
      expect(h.controller.getState().keptOn).toBe(false);
    }
  });

  test('a press and its release after the drop end it', async () => {
    const h = makeHarness();
    await keptOnPanel(h);
    h.controller.updateHostContext({ connected: false });
    h.advanceClock(2000);
    h.controller.updateHostContext({ connected: true });
    await h.controller.pttDown();
    h.controller.pttUp();
    const before = startsLive(h);
    await pageBack(h, 1);
    expect(startsLive(h)).toBe(before);
    expect(h.controller.getState().keptOn).toBe(false);
  });

  test("the page's own stop at the drop comes before the link's state, and Keep on still comes back", async () => {
    const h = makeHarness();
    await keptOnPanel(h);
    // A real socket closing: the page says 'disconnected' first, then that the link is down.
    h.emitPage({
      armSupported: true,
      held: true,
      armed: false,
      mode: 'live',
      interruptedReason: 'disconnected',
      seq: 3,
    });
    h.controller.updateHostContext({ connected: false });
    h.advanceClock(4000);
    const before = startsLive(h);
    h.controller.updateHostContext({ connected: true });
    await pageBack(h, 1);
    expect(startsLive(h)).toBe(before + 1);
    expect(h.controller.getState().keptOn).toBe(true);
  });

  test("the page's old 'disconnected' after the link is back does not stop it again", async () => {
    const h = makeHarness();
    await keptOnPanel(h);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: false,
      mode: 'live',
      interruptedReason: 'disconnected',
      seq: 3,
    });
    h.controller.updateHostContext({ connected: false });
    h.advanceClock(4000);
    h.controller.updateHostContext({ connected: true });
    // Until the panel's arm reaches it, the page keeps repeating the old reason (it ends it only
    // when it takes the arm or a press).
    for (const seq of [1, 2]) {
      h.emitPage({
        armSupported: true,
        held: true,
        armed: true,
        mode: 'live',
        interruptedReason: 'disconnected',
        seq,
      });
    }
    expect(h.interruptions).toEqual(['disconnected']);
    await pageBack(h, 3);
    expect(h.controller.getState().keptOn).toBe(true);
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, mode: 'live', seq: 4 });
    expect(h.controller.getState().keptOn).toBe(true);
    expect(h.controller.getState().isTalking).toBe(true);
  });

  test('a planned restart (window, display, control, Save data) reloads the page: Keep on goes on again', async () => {
    const h = makeHarness();
    await keptOnPanel(h);
    // The old page's socket closes for the switch, while the phone's link stays up.
    h.emitPage({
      armSupported: true,
      held: true,
      armed: false,
      mode: 'live',
      interruptedReason: 'disconnected',
      seq: 3,
    });
    const before = startsLive(h);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: false,
      mode: 'live',
      interruptedReason: 'disconnected',
      seq: 4,
    });
    await settle();
    expect(startsLive(h)).toBe(before);
    // The new page loads, counts its messages from 1 again and has forgotten the panel.
    h.controller.syncFromPage();
    h.emitPage({ armSupported: true, held: false, armed: false, seq: 1 });
    await settle();
    expect(startsLive(h)).toBe(before + 1);
    expect(h.controller.getState().keptOn).toBe(true);
  });

  test('a planned restart never leaves "Kept on" with nothing sent: until then it is off', async () => {
    const h = makeHarness();
    await keptOnPanel(h);
    h.emitPage({
      armSupported: true,
      held: true,
      armed: false,
      mode: 'live',
      interruptedReason: 'disconnected',
      seq: 3,
    });
    const state = h.controller.getState();
    expect(state.keptOn).toBe(false);
    expect(state.interruptionReason).toBe('disconnected');
  });
});

describe('MicController: the press after an interruption', () => {
  /** A warm panel whose press the computer's page interrupted with `reason` (a headset, a call). */
  async function interrupted(h: ReturnType<typeof makeHarness>, reason: RemoteScreenMicInterruptionReason) {
    await warmPanel(h);
    void h.controller.pttDown();
    await settle();
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, seq: 2 });
    h.controller.pttUp();
    // The page keeps its reason until the next press and repeats it with its state while warm.
    h.emitPage({ armSupported: true, held: true, armed: true, interruptedReason: reason, seq: 3 });
    h.emitPage({ armSupported: true, held: true, armed: true, interruptedReason: reason, seq: 4 });
  }

  test('the old reason the page still repeats neither counts again nor cuts the next press', async () => {
    const h = makeHarness();
    await interrupted(h, 'route-change');
    expect(h.interruptions).toEqual(['route-change']);
    void h.controller.pttDown();
    await settle();
    const pressedAt = h.sent.length;
    // Posted before the page took the press (can arrive ~40 ms later over the bridge).
    h.emitPage({ armSupported: true, held: true, armed: true, interruptedReason: 'route-change', seq: 5 });
    expect(h.controller.getState().isTalking).toBe(true);
    // The page takes the press: it says the interruption is over, then it is on.
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 6 });
    h.emitPage({ armSupported: true, held: true, armed: true, active: true, seq: 7 });
    expect(h.controller.getState().isTalking).toBe(true);
    expect(h.sent.slice(pressedAt).some((c) => c.action === 'stop')).toBe(false);
    expect(h.interruptions).toEqual(['route-change']);
  });

  test('a new interruption still stops a press, the same reason included', async () => {
    const h = makeHarness();
    await interrupted(h, 'call');
    void h.controller.pttDown();
    await settle();
    // The page says the last one is over as it takes the press, then a call comes again.
    h.emitPage({ armSupported: true, held: true, armed: true, seq: 5 });
    h.emitPage({ armSupported: true, held: true, armed: true, interruptedReason: 'call', seq: 6 });
    expect(h.interruptions).toEqual(['call', 'call']);
    expect(h.controller.getState().isTalking).toBe(false);
    expect(h.controller.getState().interruptionReason).toBe('call');
  });
});
