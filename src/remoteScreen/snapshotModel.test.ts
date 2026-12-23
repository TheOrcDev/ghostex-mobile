import { handleDeepLink, type DeepLinkDeps } from '../app/deepLinkHandler';
import { parseFeedRow } from '../notifications/feedContract';
import { hostEventFromFeedRow, mapEvent } from '../notifications/events';
import { pushEventFromData } from '../notifications/pushMessage';
import {
  ApprovalSubmitGuard,
  buildLiveScreenLaunchParams,
  buildTypedApprovalAnswerParams,
  classifyApprovalError,
  DIM_SNAPSHOT_AFTER_MS,
  formatSnapshotAgeLong,
  formatSnapshotAgeShort,
  isSnapshotLockedCode,
  isSnapshotStale,
  parseSnapshotResponse,
  parseWindowsListResponse,
  reconcileRetainedApproval,
  requiresScopeUpgradeConfirm,
  resolveApprovalUiForTarget,
  resolveFailedRetryDecision,
  snapshotFreshness,
  typedApprovalKey,
  type KeyedApprovalUiState,
  type TypedApprovalReceipt,
  type TypedApprovalTarget,
} from './snapshotModel';

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toBeUndefined(): void;
  toHaveLength(expected: number): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => Matchers;

const SAMPLE_APPROVAL: TypedApprovalTarget = {
  kind: 'sessionChatApproval',
  projectId: 'proj-1',
  sessionId: 'sess-1',
  tool: 'Bash',
  summary: 'npm test',
  toolUseId: 'tu-42',
  reason: 'Runs the test suite.',
  answerEndpoint: '/api/answerSessionChatPrompt',
};

describe('snapshotModel parsers, staleness, and double-tap protection', () => {
  test('parses single-window snapshot ok response with typed approval', () => {
    const parsed = parseSnapshotResponse({
      status: 'ok',
      scope: 'window',
      notificationTargetMode: 'windowOnly',
      effectiveMode: 'windowOnly',
      inputEnabled: false,
      capturedAtMs: 1_700_000_000_000,
      staleAfterMs: 15_000,
      width: 1290,
      height: 700,
      bytes: 1234,
      pngBase64: 'iVBORw0KGgo=',
      displayId: 0,
      window: {
        id: 501,
        displayId: 0,
        appName: 'Ghostex',
        bundleId: 'com.ghostex.desktop',
        title: 'Fix the store banner',
        pid: 4242,
        bounds: { x: 10, y: 20, width: 1290, height: 700 },
        onScreen: true,
        active: true,
        protected: false,
      },
      zoomRect: null,
      typedApproval: SAMPLE_APPROVAL,
    });
    expect(parsed.status).toBe('ok');
    if (parsed.status !== 'ok') return;
    expect(parsed.scope).toBe('window');
    expect(parsed.inputEnabled).toBe(false);
    expect(parsed.window?.id).toBe(501);
    expect(parsed.typedApproval?.toolUseId).toBe('tu-42');

    const launch = buildLiveScreenLaunchParams('m-1', parsed);
    expect(launch).toEqual({
      machineId: 'm-1',
      windowId: 501,
      displayId: 0,
      lockWindowScope: true,
    });
  });

  test('parses fullDisplayZoom snapshot with zoomRect and unlocks window scope for live launch', () => {
    const parsed = parseSnapshotResponse({
      status: 'ok',
      scope: 'display',
      notificationTargetMode: 'fullDisplayZoom',
      effectiveMode: 'fullDisplayZoom',
      inputEnabled: false,
      capturedAtMs: 1_700_000_000_000,
      staleAfterMs: 15_000,
      width: 1920,
      height: 1080,
      bytes: 2048,
      pngBase64: 'iVBORw0KGgo=',
      displayId: 2,
      zoomRect: {
        x: 0.1,
        y: 0.15,
        width: 0.5,
        height: 0.6,
        pixelX: 192,
        pixelY: 162,
        pixelWidth: 960,
        pixelHeight: 648,
      },
      typedApproval: null,
    });
    expect(parsed.status).toBe('ok');
    if (parsed.status !== 'ok') return;
    expect(parsed.scope).toBe('display');
    expect(parsed.zoomRect?.width).toBe(0.5);
    expect(buildLiveScreenLaunchParams('m-1', parsed)).toEqual({
      machineId: 'm-1',
      displayId: 2,
      lockWindowScope: false,
    });
  });

  test('parses windowClosed, windowProtected, and targetUnverified without pixels while keeping typedApproval', () => {
    for (const status of ['windowClosed', 'windowProtected', 'targetUnverified'] as const) {
      const parsed = parseSnapshotResponse({
        status,
        windowId: 99,
        notificationTargetMode: 'windowOnly',
        inputEnabled: false,
        typedApproval: SAMPLE_APPROVAL,
      });
      expect(parsed.status).toBe(status);
      if (parsed.status !== status) continue;
      expect(parsed.windowId).toBe(99);
      expect(parsed.typedApproval?.summary).toBe('npm test');
    }
  });

  test('parses windows list response including protected and minimised windows', () => {
    const res = parseWindowsListResponse({
      windows: [
        {
          id: 101,
          displayId: 0,
          appName: 'Ghostex',
          title: 'Fix banner',
          pid: 100,
          bounds: { x: 0, y: 0, width: 900, height: 600 },
          onScreen: true,
          active: true,
          protected: false,
        },
        {
          id: 105,
          displayId: 0,
          appName: 'Messages',
          title: 'Messages',
          pid: 105,
          bounds: { x: 0, y: 0, width: 600, height: 400 },
          onScreen: true,
          active: false,
          protected: true,
        },
      ],
      selectedWindowId: 101,
      selectedScope: 'window',
      windowCaptureSupported: true,
      notificationTargetMode: 'windowOnly',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.windows).toHaveLength(2);
    expect(res.windows[1].protected).toBe(true);
  });

  test('tracks staleness at staleAfterMs and dims after 60 seconds', () => {
    const base = 1_700_000_000_000;
    expect(isSnapshotStale(base, 15_000, base + 3_000)).toBe(false);
    expect(isSnapshotStale(base, 15_000, base + 15_000)).toBe(true);

    const fresh = snapshotFreshness(base, 15_000, base + 3_000);
    expect(fresh.stale).toBe(false);
    expect(fresh.dimmed).toBe(false);
    expect(formatSnapshotAgeShort(fresh.ageSeconds)).toBe('3 s ago');

    const old = snapshotFreshness(base, 15_000, base + DIM_SNAPSHOT_AFTER_MS + 65_000);
    expect(old.stale).toBe(true);
    expect(old.dimmed).toBe(true);
    expect(formatSnapshotAgeShort(old.ageSeconds)).toBe('2 min ago');
    expect(formatSnapshotAgeLong(old.ageSeconds)).toBe('2 minutes');
  });

  test('builds prompt-bound approval answer params and classifies errors', () => {
    expect(buildTypedApprovalAnswerParams(SAMPLE_APPROVAL, 'allow')).toEqual({
      projectId: 'proj-1',
      sessionId: 'sess-1',
      kind: 'approval',
      approvalSend: '1',
      promptTool: 'Bash',
      promptSummary: 'npm test',
      toolUseId: 'tu-42',
    });
    expect(buildTypedApprovalAnswerParams(SAMPLE_APPROVAL, 'deny').approvalSend).toBe('');
    expect(classifyApprovalError('promptChanged', 'Changed').status).toBe('alreadyAnswered');
    expect(classifyApprovalError('timeout', 'Timed out').status).toBe('expired');
    expect(classifyApprovalError('forbidden', 'Denied').status).toBe('permissionDenied');
    expect(classifyApprovalError('unreachable', 'Offline').status).toBe('failed');
  });

  test('ApprovalSubmitGuard blocks concurrent and repeat double-taps, but allows retry after transient failure', async () => {
    const guard = new ApprovalSubmitGuard();
    let calls = 0;

    // 1) Transient failure does not lock out retry
    const first = await guard.run(SAMPLE_APPROVAL, async (): Promise<TypedApprovalReceipt> => {
      calls += 1;
      return { status: 'failed', message: 'Offline' };
    });
    expect(first.duplicate).toBe(false);
    expect(first.receipt?.status).toBe('failed');
    expect(guard.settledReceipt(SAMPLE_APPROVAL)).toBeNull();

    // 2) Concurrent double-tap only executes once
    let resolveSubmit!: (receipt: TypedApprovalReceipt) => void;
    const inflightPromise = guard.run(
      SAMPLE_APPROVAL,
      () =>
        new Promise<TypedApprovalReceipt>((resolve) => {
          calls += 1;
          resolveSubmit = resolve;
        }),
    );
    expect(guard.isInFlight(SAMPLE_APPROVAL)).toBe(true);
    const secondTap = await guard.run(SAMPLE_APPROVAL, async () => {
      calls += 1;
      return { status: 'approved', answeredAtMs: Date.now() };
    });
    expect(secondTap.duplicate).toBe(true);
    expect(secondTap.receipt).toBeNull();

    resolveSubmit({ status: 'approved', answeredAtMs: 1234 });
    const done = await inflightPromise;
    expect(done.duplicate).toBe(false);
    expect(done.receipt?.status).toBe('approved');
    expect(calls).toBe(2);

    // 3) Third tap after settled receipt returns existing receipt without sending again
    const thirdTap = await guard.run(SAMPLE_APPROVAL, async () => {
      calls += 1;
      return { status: 'denied', answeredAtMs: 9999 };
    });
    expect(thirdTap.duplicate).toBe(true);
    expect(thirdTap.receipt?.status).toBe('approved');
    expect(calls).toBe(2);
  });

  test('requires explicit confirmation only when widening from window to display', () => {
    expect(requiresScopeUpgradeConfirm('window', 'display')).toBe(true);
    expect(requiresScopeUpgradeConfirm('window', 'window')).toBe(false);
    expect(requiresScopeUpgradeConfirm('display', 'display')).toBe(false);
    expect(requiresScopeUpgradeConfirm('display', 'window')).toBe(false);
  });

  test('deep link handler routes ghostex://remote-screen to RemoteScreenSnapshot for saved machines only', () => {
    const navigated: unknown[] = [];
    const deps: DeepLinkDeps = {
      storesReady: () => true,
      machine: (id) =>
        id === 'mac-1' ? { id: 'mac-1', host: '127.0.0.1', username: 'user', port: 22 } : undefined,
      session: () => undefined,
      loadSession: async () => undefined,
      revealWorkspace: () => undefined,
      openChatTab: () => '',
      showChatView: () => undefined,
      attachSession: async () => '',
      navigate: (route) => navigated.push(route),
      later: () => undefined,
      markOpened: () => undefined,
      openTimedOut: () => null,
      holdTerminal: () => undefined,
      beginOpening: () => () => true,
    };

    handleDeepLink('ghostex://remote-screen?machineId=mac-1&windowId=101&sessionId=s1', deps);
    expect(navigated).toEqual([
      {
        name: 'RemoteScreenSnapshot',
        params: {
          machineId: 'mac-1',
          mode: 'windowOnly',
          windowId: 101,
          sessionId: 's1',
        },
      },
    ]);

    // Unknown machine must not navigate
    handleDeepLink('ghostex://remote-screen?machineId=unknown&windowId=101', deps);
    expect(navigated).toHaveLength(1);
  });

  test('notification feed row and push payload preserve additive screenTarget end to end', () => {
    const push = pushEventFromData({
      kind: 'needsInput',
      machineId: 'mac-1',
      sessionId: 's1',
      notificationId: 'n1',
      screenTarget: {
        reason: 'waitingWindow',
        windowId: 101,
        appName: 'Ghostex',
        mode: 'windowOnly',
        hasTypedApproval: true,
      },
    });
    expect(push?.screenTarget?.windowId).toBe(101);
    expect(push?.screenTarget?.mode).toBe('windowOnly');

    const row = parseFeedRow({
      id: 'n1',
      projectId: 'p1',
      sessionId: 's1',
      kind: 'needsInput',
      title: 'Fix store banner',
      subtitle: 'Project 1',
      body: 'Claude wants to run npm test.',
      agentName: 'claude',
      createdAt: '2026-12-21T03:00:00Z',
      read: false,
      awaitingApproval: true,
      screenTarget: {
        reason: 'waitingWindow',
        windowId: 101,
        displayId: 0,
        appName: 'Ghostex',
        bundleId: 'com.ghostex.desktop',
        pid: 2101,
        verified: true,
        mode: 'windowOnly',
        hasTypedApproval: true,
      },
    });
    expect(row?.screenTarget?.verified).toBe(true);
    const hostEvent = row !== null ? hostEventFromFeedRow('mac-1', row) : null;
    expect(hostEvent?.screenTarget?.windowId).toBe(101);
    const mapped =
      hostEvent !== null
        ? mapEvent(hostEvent, {
            projectId: 'p1',
            agentLabel: 'Claude',
            agentIconId: 'claude',
            projectName: 'Project 1',
            title: 'Fix store banner',
            awaitingApproval: true,
            pendingQuestionCount: 0,
            awaitingAnswer: false,
            attentionId: 'a1',
            attentionEnteredAt: '2026-12-21T03:00:00Z',
          })
        : null;
    expect(mapped?.screenTarget?.windowId).toBe(101);
  });

  test('new approval request after earlier approval resets card to idle instead of showing Allowed once', () => {
    const firstApproval: TypedApprovalTarget = { ...SAMPLE_APPROVAL };
    const secondApproval: TypedApprovalTarget = {
      ...SAMPLE_APPROVAL,
      summary: 'git push --force origin main',
      toolUseId: 'tu-43',
    };
    const trackedAfterFirst: KeyedApprovalUiState = {
      key: typedApprovalKey(firstApproval),
      state: {
        kind: 'receipt',
        decision: 'allow',
        receipt: { status: 'approved', answeredAtMs: 1_700_000_000_000 },
      },
    };
    // First request still shows Allowed once
    const uiForFirst = resolveApprovalUiForTarget(firstApproval, trackedAfterFirst, null);
    expect(uiForFirst.kind).toBe('receipt');
    // Second request MUST NOT inherit Allowed once receipt
    const uiForSecond = resolveApprovalUiForTarget(secondApproval, trackedAfterFirst, null);
    expect(uiForSecond).toEqual({ kind: 'idle' });
  });

  test('failed Deny retries Deny and never routes to Allow once, and stale pending card clears on null', () => {
    const failedDenyState = {
      kind: 'receipt' as const,
      decision: 'deny' as const,
      receipt: { status: 'failed' as const, message: 'Offline' },
    };
    expect(resolveFailedRetryDecision(failedDenyState)).toBe('deny');

    const failedAllowState = {
      kind: 'receipt' as const,
      decision: 'allow' as const,
      receipt: { status: 'failed' as const, message: 'Offline' },
    };
    expect(resolveFailedRetryDecision(failedAllowState)).toBe('allow');
    expect(resolveFailedRetryDecision({ kind: 'idle' })).toBeNull();

    // Pending approval with no settled receipt clears immediately when server returns typedApproval: null
    expect(reconcileRetainedApproval(SAMPLE_APPROVAL, null, null)).toBeNull();
    // Pending approval whose submission only failed transiently also clears when server returns null
    expect(
      reconcileRetainedApproval(SAMPLE_APPROVAL, null, { status: 'failed', message: 'Offline' }),
    ).toBeNull();
    // Already-settled receipt stays visible on refresh after answering
    expect(
      reconcileRetainedApproval(SAMPLE_APPROVAL, null, { status: 'approved', answeredAtMs: 1234 }),
    ).toEqual(SAMPLE_APPROVAL);
  });

  test('isSnapshotLockedCode recognizes 423 remoteScreenLocked and legacy locked codes', () => {
    expect(isSnapshotLockedCode('remoteScreenLocked')).toBe(true);
    expect(isSnapshotLockedCode('locked')).toBe(true);
    expect(isSnapshotLockedCode('computerLocked')).toBe(true);
    expect(isSnapshotLockedCode('remoteScreenOff')).toBe(false);
    expect(isSnapshotLockedCode('failed')).toBe(false);
    expect(isSnapshotLockedCode(null)).toBe(false);
    expect(parseSnapshotResponse({ status: 'locked' })).toEqual({
      status: 'error',
      code: 'remoteScreenLocked',
      message: 'Unlock it there to see its screen.',
    });
  });
});
