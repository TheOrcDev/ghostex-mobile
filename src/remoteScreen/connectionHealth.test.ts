/**
 * Run with `bun test src/remoteScreen/connectionHealth.test.ts`.
 * Covers connection health classification, stale/weak-link/cellular suggestion logic,
 * and Devices/Computer/Terminal entry-point models (including legacy gxserver fallback
 * and pending approval countdowns).
 */
import {
  INITIAL_CONNECTION_HEALTH,
  parseWebViewHealthMessage,
  reduceConnectionHealth,
  type RemoteScreenConnectionHealth,
} from './connectionHealth';
import {
  availabilityFromEntryStatus,
  buildRemoteScreenEntryModel,
  computeApprovalRemainingMs,
  entryLivePollIntervalMs,
  entryNeedsLivePoll,
  parseRemoteScreenEntryStatus,
  parseRemoteScreenStateEvent,
  REMOTE_SCREEN_MISSING_POLL_MS,
  REMOTE_SCREEN_UNSTREAMED_POLL_MS,
  resolveDevicesCardScreenActionKind,
  resolveTerminalEntryButtonMode,
  synthesizeEntryFromLegacyStatus,
} from './entryModel';
import { resolveLandscapeRailBottomMode, resolveViewerStatusLine } from './landscapeRailStatus';

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toBeGreaterThan(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

describe('remoteScreen connectionHealth', () => {
  test('parses voxl health JSON strings and ignores unrelated WebView messages', () => {
    expect(parseWebViewHealthMessage('not json')).toBeNull();
    expect(parseWebViewHealthMessage(JSON.stringify({ t: 'edge', top: true }))).toBeNull();

    const parsed = parseWebViewHealthMessage(
      JSON.stringify({
        t: 'health',
        stale: false,
        staleReason: null,
        weakLink: false,
        inputPaused: false,
        frameAgeMs: 14,
        rttMs: 8,
        e2eP50Ms: 18.4,
        e2eP95Ms: 26.2,
        encodeMs: 1.9,
        fps: 30,
        kbps: 1420,
        targetKbps: 12000,
        deliveredKbps: 9800,
        codec: 'hev1.1.6.L123.B0',
        encoder: 'videotoolbox-hevc',
        hw: true,
        zeroCopy: true,
        hevcSupported: true,
        staleTransitions: 0,
        staleRejectedInput: 0,
      }),
    );
    expect(parsed === null).toBe(false);
    const next = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, parsed!, 10_000, {
      isCellularActive: false,
    });
    expect(next.tier).toBe('good');
    expect(next.connected).toBe(true);
    expect(next.stale).toBe(false);
    expect(next.inputPaused).toBe(false);
    expect(next.weakLink).toBe(false);
    expect(next.codecFamily).toBe('hevc');
    expect(next.zeroCopy).toBe(true);
    expect(next.hw).toBe(true);
    expect(next.suggestCellular).toBe(false);
  });

  test('detects weak links, pauses input on stale frames, and suppresses cellular prompt when already on cellular', () => {
    const weakMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      weakLink: true,
      inputPaused: false,
      frameAgeMs: 45,
      rttMs: 74,
      e2eP50Ms: 108,
      e2eP95Ms: 142,
      encodeMs: 2.1,
      fps: 15,
      kbps: 620,
      targetKbps: 1400,
      deliveredKbps: 1100,
      codec: 'avc1.640020',
      encoder: 'videotoolbox-h264',
      hw: true,
      zeroCopy: true,
      hevcSupported: false,
      staleTransitions: 0,
      staleRejectedInput: 0,
    })!;

    const onWifi = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, weakMsg, 20_000, {
      isCellularActive: false,
    });
    expect(onWifi.tier).toBe('poor');
    expect(onWifi.weakLink).toBe(true);
    expect(onWifi.suggestCellular).toBe(true);
    expect(onWifi.codecFamily).toBe('h264');

    const alreadyCellular = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, weakMsg, 20_000, {
      isCellularActive: true,
    });
    expect(alreadyCellular.tier).toBe('poor');
    expect(alreadyCellular.suggestCellular).toBe(false);

    const staleMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: true,
      staleReason: 'frame-age',
      weakLink: true,
      inputPaused: true,
      frameAgeMs: 2450,
      rttMs: 85,
      e2eP50Ms: 110,
      e2eP95Ms: 210,
      staleTransitions: 1,
      staleRejectedInput: 3,
    })!;
    const staleState = reduceConnectionHealth(onWifi, staleMsg, 23_000);
    expect(staleState.tier).toBe('stale');
    expect(staleState.inputPaused).toBe(true);
    expect(staleState.staleReason).toBe('frame-age');
    expect(staleState.staleRejectedInput).toBe(3);
  });

  test('trusts explicit viewer weakLink verdict and keeps legacy threshold fallback', () => {
    // Fast link (9 ms) + slow local decoder (210 ms decode / 225 ms e2e) must NEVER show Slow link.
    const slowDecoderFastLink = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      weakLink: false,
      inputPaused: false,
      frameAgeMs: 14,
      rttMs: 9,
      netQueueMs: 2,
      decodeP50Ms: 145,
      decodeP95Ms: 210,
      e2eP50Ms: 155,
      e2eP95Ms: 225,
      encodeMs: 2.0,
      fps: 12,
      kbps: 1100,
      targetKbps: 1600,
      deliveredKbps: 1100,
      codec: 'hev1.1.6.L120.90',
      encoder: 'videotoolbox-hevc',
      hw: true,
    })!;
    const fastLinkState = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, slowDecoderFastLink, 30_000, {
      isCellularActive: false,
    });
    expect(fastLinkState.tier).toBe('good');
    expect(fastLinkState.weakLink).toBe(false);
    expect(fastLinkState.suggestCellular).toBe(false);

    // Really slow link raises Slow link, then clears completely when the link recovers.
    const slowLinkMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      weakLink: true,
      inputPaused: false,
      frameAgeMs: 30,
      rttMs: 168,
      netQueueMs: 74,
      decodeP50Ms: 6,
      decodeP95Ms: 12,
      e2eP50Ms: 110,
      e2eP95Ms: 220,
      encodeMs: 2.0,
      fps: 15,
      kbps: 800,
      targetKbps: 1100,
      deliveredKbps: 900,
      codec: 'avc1.64002a',
      encoder: 'videotoolbox-h264',
      hw: true,
    })!;
    const slowLinkState = reduceConnectionHealth(fastLinkState, slowLinkMsg, 35_000, {
      isCellularActive: false,
    });
    expect(slowLinkState.tier).toBe('poor');
    expect(slowLinkState.weakLink).toBe(true);
    expect(slowLinkState.suggestCellular).toBe(true);

    const recoveredMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      weakLink: false,
      inputPaused: false,
      frameAgeMs: 16,
      rttMs: 14,
      netQueueMs: 2,
      decodeP50Ms: 5,
      decodeP95Ms: 9,
      e2eP50Ms: 18,
      e2eP95Ms: 25,
      encodeMs: 2.0,
      fps: 30,
      kbps: 2400,
      targetKbps: 8000,
      deliveredKbps: 2400,
      codec: 'avc1.64002a',
      encoder: 'videotoolbox-h264',
      hw: true,
    })!;
    const recoveredState = reduceConnectionHealth(slowLinkState, recoveredMsg, 40_000, {
      isCellularActive: false,
    });
    expect(recoveredState.tier).toBe('good');
    expect(recoveredState.weakLink).toBe(false);
    expect(recoveredState.suggestCellular).toBe(false);

    // Single decision maker: when the viewer page sends explicit `weakLink: false`, the phone
    // must NOT second-guess it on a slow first frame (`e2eP95Ms >= 200` with `decodeP95Ms: 0`
    // during switch grace) or a brief transient queue spike.
    const slowFirstFrameMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      weakLink: false,
      inputPaused: false,
      frameAgeMs: 20,
      rttMs: 9,
      netQueueMs: 0,
      decodeP95Ms: 0,
      e2eP95Ms: 245,
      encodeMs: 2.0,
      fps: 1,
      kbps: 400,
      targetKbps: 8000,
      deliveredKbps: 400,
      codec: 'hev1.1.6.L120.90',
      encoder: 'videotoolbox-hevc',
      hw: true,
    })!;
    const slowFirstFrameState = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, slowFirstFrameMsg, 45_000, {
      isCellularActive: false,
    });
    expect(slowFirstFrameState.tier).toBe('good');
    expect(slowFirstFrameState.weakLink).toBe(false);
    expect(slowFirstFrameState.suggestCellular).toBe(false);

    const briefQueueBlipMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      weakLink: false,
      inputPaused: false,
      frameAgeMs: 18,
      rttMs: 32,
      netQueueMs: 65,
      decodeP95Ms: 6,
      e2eP95Ms: 110,
      encodeMs: 2.0,
      fps: 30,
      kbps: 2200,
      targetKbps: 8000,
      deliveredKbps: 2200,
      codec: 'avc1.64002a',
      encoder: 'videotoolbox-h264',
      hw: true,
    })!;
    const briefQueueBlipState = reduceConnectionHealth(slowFirstFrameState, briefQueueBlipMsg, 45_500, {
      isCellularActive: false,
    });
    expect(briefQueueBlipState.tier).toBe('good');
    expect(briefQueueBlipState.weakLink).toBe(false);
    expect(briefQueueBlipState.suggestCellular).toBe(false);

    // Legacy pages that omit `weakLink` still fall back to link thresholds cleanly (the picture
    // moves, so the slow link costs something and the smaller picture is offered).
    const legacySlowMsg = parseWebViewHealthMessage({
      t: 'health',
      stale: false,
      staleReason: null,
      inputPaused: false,
      frameAgeMs: 25,
      rttMs: 140,
      e2eP95Ms: 195,
      targetKbps: 1400,
      fps: 15,
    })!;
    const legacySlowState = reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, legacySlowMsg, 50_000, {
      isCellularActive: false,
    });
    expect(legacySlowState.tier).toBe('poor');
    expect(legacySlowState.weakLink).toBe(true);
    expect(legacySlowState.suggestCellular).toBe(true);
  });

  // On home Wi-Fi with a good still picture, "Slow link" should not stay visible permanently.
  // The notice shows only while the link costs the user frames or sharpness, and says what changed.
  test('names the loss only while a weak link simplifies the picture', () => {
    const base = {
      t: 'health',
      stale: false,
      staleReason: null,
      inputPaused: false,
      frameAgeMs: 20,
      rttMs: 21,
      netQueueMs: 2,
      e2eP50Ms: 30,
      e2eP95Ms: 40,
      targetKbps: 2000,
      deliveredKbps: 90,
    };
    const reduce = (msg: Record<string, unknown>) =>
      reduceConnectionHealth(INITIAL_CONNECTION_HEALTH, parseWebViewHealthMessage(msg)!, 60_000, {
        isCellularActive: false,
      });

    // Newer computers report directly whether the picture is simplified.
    const stillOnWeak = reduce({ ...base, weakLink: true, pictureSimplified: false, fps: 30 });
    expect(stillOnWeak.pictureSimplified).toBe(false);
    expect(stillOnWeak.suggestCellular).toBe(false);
    const movingOnWeak = reduce({ ...base, weakLink: true, pictureSimplified: true, fps: 15 });
    expect(movingOnWeak.pictureSimplified).toBe(true);
    expect(movingOnWeak.suggestCellular).toBe(true);

    // An older computer: a weak link costs something only while the picture moves.
    const oldStill = reduce({ ...base, weakLink: true, fps: 2 });
    expect(oldStill.weakLink).toBe(true);
    expect(oldStill.pictureSimplified).toBe(false);
    expect(oldStill.suggestCellular).toBe(false);
    const oldMoving = reduce({ ...base, weakLink: true, fps: 15 });
    expect(oldMoving.pictureSimplified).toBe(true);
    expect(oldMoving.suggestCellular).toBe(true);

    const labels = {
      notConnected: 'Not connected',
      reconnecting: 'Reconnecting',
      pictureOld: (s: number) => `Picture is ${s} s old`,
      staleAgeShort: (s: number) => `${s} s old`,
      otherHasControl: (h: string) => `${h} has control`,
      viewOnlyShort: 'View only',
      pictureSimplified: 'Slow link · picture simplified',
      pictureSimplifiedShort: 'Picture simplified',
      percent: (p: number) => `${p}%`,
    };
    const line = (layout: 'portrait' | 'landscape', pictureSimplified: boolean) =>
      resolveViewerStatusLine({
        layout,
        releaseNotice: null,
        micTalking: false,
        disconnected: false,
        isStale: false,
        staleAgeSecs: null,
        controlHolderName: null,
        viewOnly: false,
        pictureSimplified,
        sourceLabel: 'Display 1',
        delayText: '20 ms',
        labels,
      });
    expect(line('portrait', false)).toEqual({ kind: 'text', text: '20 ms · Display 1', showDot: true, tone: 'normal' });
    expect(line('portrait', true)).toEqual({
      kind: 'text',
      text: 'Slow link · picture simplified',
      showDot: true,
      tone: 'warn',
    });
    expect(line('landscape', false)).toEqual({ kind: 'text', text: '20 ms', showDot: true, tone: 'normal' });
    expect(line('landscape', true)).toEqual({ kind: 'text', text: 'Picture simplified', showDot: true, tone: 'warn' });
  });

  // "Use a smaller picture" must not vanish 2 s after scrolling stops while the user reaches for
  // it. The offer belongs to the weak spell; only the notice belongs to the moment.
  test('keeps offering a smaller picture for the rest of a weak spell that simplified the picture', () => {
    const base = {
      t: 'health',
      stale: false,
      staleReason: null,
      inputPaused: false,
      frameAgeMs: 30,
      rttMs: 48,
      netQueueMs: 4,
      e2eP50Ms: 70,
      e2eP95Ms: 90,
      targetKbps: 1200,
      deliveredKbps: 1100,
    };
    let at = 70_000;
    const step = (prev: RemoteScreenConnectionHealth, msg: Record<string, unknown>, isCellularActive = false) => {
      at += 1_000;
      return reduceConnectionHealth(prev, parseWebViewHealthMessage(msg)!, at, { isCellularActive });
    };

    // A weak link that has cost nothing yet offers nothing.
    const weakStill = step(INITIAL_CONNECTION_HEALTH, { ...base, weakLink: true, pictureSimplified: false, fps: 2 });
    expect(weakStill.suggestCellular).toBe(false);
    // Scrolling on it simplifies the picture: the pill names the loss, the row offers the way out.
    const scrolling = step(weakStill, { ...base, weakLink: true, pictureSimplified: true, fps: 24 });
    expect(scrolling.pictureSimplified).toBe(true);
    expect(scrolling.suggestCellular).toBe(true);
    // Scrolling stops: the notice goes, the offer stays while the link is still weak.
    const reading = step(scrolling, { ...base, weakLink: true, pictureSimplified: false, fps: 1 });
    expect(reading.pictureSimplified).toBe(false);
    expect(reading.suggestCellular).toBe(true);
    const stillReading = step(reading, { ...base, weakLink: true, pictureSimplified: false, fps: 0 });
    expect(stillReading.suggestCellular).toBe(true);
    // A frozen picture brings its own offer; the row comes back with the picture while the link stays weak.
    const frozen = step(stillReading, {
      ...base,
      stale: true,
      staleReason: 'frame-age',
      inputPaused: true,
      frameAgeMs: 2400,
      weakLink: true,
      fps: 0,
    });
    expect(frozen.suggestCellular).toBe(false);
    const back = step(frozen, { ...base, weakLink: true, pictureSimplified: false, fps: 3 });
    expect(back.suggestCellular).toBe(true);
    // Already on the smaller picture: nothing to offer.
    expect(step(back, { ...base, weakLink: true, pictureSimplified: false, fps: 3 }, true).suggestCellular).toBe(false);
    // The link is fine again: the offer goes, and the next weak spell offers it only once it costs something.
    const fine = step(back, { ...base, weakLink: false, pictureSimplified: false, fps: 2 });
    expect(fine.suggestCellular).toBe(false);
    const weakAgain = step(fine, { ...base, weakLink: true, pictureSimplified: false, fps: 2 });
    expect(weakAgain.suggestCellular).toBe(false);
    // A new stream starts a new spell.
    const reconnecting = step(back, {
      ...base,
      stale: true,
      staleReason: 'connecting',
      inputPaused: true,
      weakLink: false,
    });
    const afterReconnect = step(reconnecting, { ...base, weakLink: true, pictureSimplified: false, fps: 2 });
    expect(afterReconnect.suggestCellular).toBe(false);
  });

  test('picks Control/Ask/none/Trackpad rail bottom action cleanly', () => {
    expect(
      resolveLandscapeRailBottomMode({
        hasMicRail: false,
        isStale: true,
        viewOnly: true,
        controlHolderName: null,
        hostReadOnly: false,
        mode: 'trackpad',
      }),
    ).toBe('none');
    expect(
      resolveLandscapeRailBottomMode({
        hasMicRail: false,
        isStale: false,
        viewOnly: true,
        controlHolderName: null,
        hostReadOnly: false,
        mode: 'trackpad',
      }),
    ).toBe('control');
    expect(
      resolveLandscapeRailBottomMode({
        hasMicRail: false,
        isStale: false,
        viewOnly: true,
        controlHolderName: null,
        hostReadOnly: true,
        mode: 'trackpad',
      }),
    ).toBe('ask');
    expect(
      resolveLandscapeRailBottomMode({
        hasMicRail: false,
        isStale: false,
        viewOnly: false,
        controlHolderName: 'iPad',
        hostReadOnly: false,
        mode: 'trackpad',
      }),
    ).toBe('control');
    expect(
      resolveLandscapeRailBottomMode({
        hasMicRail: false,
        isStale: false,
        viewOnly: false,
        controlHolderName: null,
        hostReadOnly: false,
        mode: 'trackpad',
      }),
    ).toBe('trackpad');
  });
});

describe('remoteScreen entryModel', () => {
  test('parses full entry response including 4-step setup checklist and pending approval countdown', () => {
    const raw = {
      computer: 'MacBook Pro',
      platform: 'macos',
      enabled: true,
      helperInstalled: true,
      running: false,
      locked: false,
      ready: true,
      canSee: true,
      canControl: false,
      deviceApproval: {
        state: 'pending',
        approvalId: 'apr-1',
        expiresAtMs: 70_000,
        remainingMs: 60_000,
      },
      setupSteps: [
        { id: 'helper', title: 'Screen helper installed', detail: 'ok', status: 'ready', required: true },
        { id: 'enabled', title: 'Remote screen turned on', detail: 'ok', status: 'ready', required: true },
        { id: 'screenRecording', title: 'Screen Recording', detail: 'ok', status: 'ready', required: true },
        { id: 'accessibility', title: 'Accessibility', detail: 'missing', status: 'missing', required: false },
      ],
    };
    const parsed = parseRemoteScreenEntryStatus(raw)!;
    expect(parsed.computer).toBe('MacBook Pro');
    expect(parsed.setupSteps.length).toBe(4);

    // 15s elapsed since fetch: countdown drops from 60s to 45s regardless of host clock skew.
    const model = buildRemoteScreenEntryModel(parsed, 'entry', 25_000, 10_000);
    expect(model.kind).toBe('pending_approval');
    expect(computeApprovalRemainingMs(parsed.deviceApproval, 25_000, 10_000)).toBe(45_000);
    expect(resolveTerminalEntryButtonMode(model, false)).toBe('pending');

    // Once approved (still without Accessibility), entry transitions cleanly to watch_only.
    const approved = { ...parsed, deviceApproval: { state: 'approved' as const, approvalId: null, expiresAtMs: null, remainingMs: null } };
    const watchOnlyModel = buildRemoteScreenEntryModel(approved, 'entry', 30_000, 30_000);
    expect(watchOnlyModel.kind).toBe('watch_only');
    expect(watchOnlyModel.canOpenScreen).toBe(true);
    expect(resolveTerminalEntryButtonMode(watchOnlyModel, false)).toBe('watch_only');
    expect(resolveTerminalEntryButtonMode(watchOnlyModel, true)).toBe('return');
  });

  test('synthesizes entry status from legacy remoteScreenStatus for older gxservers', () => {
    const legacyMissingScreen = synthesizeEntryFromLegacyStatus('Work Mac', {
      enabled: true,
      helperInstalled: true,
      running: false,
      locked: false,
      platform: 'macos',
      permissions: { screenRecording: false, accessibility: false },
    });
    const setupModel = buildRemoteScreenEntryModel(legacyMissingScreen, 'status-fallback', 1_000, 1_000);
    expect(setupModel.kind).toBe('needs_setup');
    expect(setupModel.canOpenScreen).toBe(false);
    expect(resolveTerminalEntryButtonMode(setupModel, false)).toBe('setup');

    const legacyDisabled = synthesizeEntryFromLegacyStatus('Work Mac', {
      enabled: false,
      helperInstalled: true,
      platform: 'macos',
    });
    const disabledModel = buildRemoteScreenEntryModel(legacyDisabled, 'status-fallback', 1_000, 1_000);
    expect(disabledModel.kind).toBe('disabled');
    expect(resolveTerminalEntryButtonMode(disabledModel, false)).toBe('hidden');

    const legacyReady = synthesizeEntryFromLegacyStatus('Linux Box', {
      enabled: true,
      helperInstalled: true,
      running: true,
      locked: false,
      platform: 'linux-x11',
    });
    const readyModel = buildRemoteScreenEntryModel(legacyReady, 'status-fallback', 1_000, 1_000);
    expect(readyModel.kind).toBe('ready');
    expect(resolveTerminalEntryButtonMode(readyModel, false)).toBe('open');
    expect(resolveTerminalEntryButtonMode(readyModel, true)).toBe('return');
    expect(resolveDevicesCardScreenActionKind(readyModel)).toBe('open');
    expect(resolveDevicesCardScreenActionKind(setupModel)).toBe('setup');
    expect(resolveDevicesCardScreenActionKind(disabledModel)).toBe('hidden');
    expect(resolveDevicesCardScreenActionKind(undefined)).toBe('hidden');

    const legacyLocked = synthesizeEntryFromLegacyStatus('Work Mac', {
      enabled: true,
      helperInstalled: true,
      running: false,
      locked: true,
      platform: 'macos',
      permissions: { screenRecording: true, accessibility: true },
      quality: 'balanced',
    });
    const lockedModel = buildRemoteScreenEntryModel(legacyLocked, 'status-fallback', 1_000, 1_000);
    expect(lockedModel.kind).toBe('locked');
    expect(lockedModel.canOpenScreen).toBe(false);
    expect(resolveDevicesCardScreenActionKind(lockedModel)).toBe('open_locked');
  });

  test('live entry follow-up polls only while something is missing or unstreamed, and tracks availability', () => {
    const missingBoth = buildRemoteScreenEntryModel(
      synthesizeEntryFromLegacyStatus('Work Mac', {
        enabled: true,
        helperInstalled: true,
        running: false,
        locked: false,
        platform: 'macos',
        permissions: { screenRecording: false, accessibility: false },
      }),
      'entry',
      1_000,
      1_000,
    );
    expect(entryNeedsLivePoll(missingBoth)).toBe(true);
    expect(entryLivePollIntervalMs(missingBoth, true)).toBe(REMOTE_SCREEN_MISSING_POLL_MS);
    expect(entryLivePollIntervalMs(missingBoth, false)).toBe(REMOTE_SCREEN_MISSING_POLL_MS);
    expect(availabilityFromEntryStatus(missingBoth.status!)).toEqual({
      enabled: true,
      missing: 'Screen & System Audio Recording and Accessibility',
      canSee: false,
    });

    const missingAccessibility = buildRemoteScreenEntryModel(
      synthesizeEntryFromLegacyStatus('Work Mac', {
        enabled: true,
        helperInstalled: true,
        running: false,
        locked: false,
        platform: 'macos',
        permissions: { screenRecording: true, accessibility: false },
      }),
      'entry',
      1_000,
      1_000,
    );
    expect(entryNeedsLivePoll(missingAccessibility)).toBe(true);
    expect(entryLivePollIntervalMs(missingAccessibility, true)).toBe(REMOTE_SCREEN_MISSING_POLL_MS);
    expect(availabilityFromEntryStatus(missingAccessibility.status!)).toEqual({
      enabled: true,
      missing: 'Accessibility',
      canSee: true,
    });

    // Both permissions granted: no poll runs alongside an open state stream; unstreamed uses slow fallback.
    const ready = buildRemoteScreenEntryModel(
      synthesizeEntryFromLegacyStatus('Work Mac', {
        enabled: true,
        helperInstalled: true,
        running: false,
        locked: false,
        platform: 'macos',
        permissions: { screenRecording: true, accessibility: true },
      }),
      'entry',
      1_000,
      1_000,
    );
    expect(entryNeedsLivePoll(ready)).toBe(false);
    expect(entryLivePollIntervalMs(ready, true)).toBeNull();
    expect(entryLivePollIntervalMs(ready, false)).toBe(REMOTE_SCREEN_UNSTREAMED_POLL_MS);
    expect(availabilityFromEntryStatus(ready.status!)).toEqual({
      enabled: true,
      missing: null,
      canSee: true,
    });

    // Sharing turned off: never polls when streamed, availability flips enabled=false.
    const disabled = buildRemoteScreenEntryModel(
      synthesizeEntryFromLegacyStatus('Work Mac', {
        enabled: false,
        helperInstalled: true,
        running: false,
        locked: false,
        platform: 'macos',
        permissions: { screenRecording: true, accessibility: true },
      }),
      'entry',
      1_000,
      1_000,
    );
    expect(entryNeedsLivePoll(disabled)).toBe(false);
    expect(entryLivePollIntervalMs(disabled, true)).toBeNull();
    expect(availabilityFromEntryStatus(disabled.status!)).toEqual({
      enabled: false,
      missing: null,
      canSee: true,
    });

    expect(parseRemoteScreenStateEvent({ type: 'remoteScreenStateChanged', enabled: true })).toBe('stateChanged');
    expect(parseRemoteScreenStateEvent({ type: 'serverStarted' })).toBe('serverStarted');
    expect(parseRemoteScreenStateEvent({ type: 'serverStopping' })).toBe('serverStopping');
    expect(parseRemoteScreenStateEvent({ type: 'presentationDelta' })).toBeNull();
    expect(parseRemoteScreenStateEvent(null)).toBeNull();

    // Failed initial read retries lightly even when stream is already open; unsupported does not poll.
    const unavailable = buildRemoteScreenEntryModel(null, 'none', 1_000, 1_000, 'Work Mac');
    expect(entryLivePollIntervalMs(unavailable, true, false)).toBeNull();
    expect(entryLivePollIntervalMs(unavailable, true, true)).toBe(REMOTE_SCREEN_MISSING_POLL_MS);
    expect(entryLivePollIntervalMs(undefined, false, true)).toBe(REMOTE_SCREEN_MISSING_POLL_MS);
  });

  test('computeApprovalRemainingMs clamps at zero and ignores non-pending states', () => {
    expect(
      computeApprovalRemainingMs({ state: 'approved', approvalId: null, expiresAtMs: 50_000, remainingMs: 10_000 }, 20_000, 10_000),
    ).toBeNull();
    expect(
      computeApprovalRemainingMs({ state: 'pending', approvalId: 'a', expiresAtMs: null, remainingMs: 5_000 }, 20_000, 10_000),
    ).toBe(0);
    expect(
      computeApprovalRemainingMs({ state: 'pending', approvalId: 'a', expiresAtMs: 35_000, remainingMs: null }, 20_000),
    ).toBe(15_000);
  });
});
