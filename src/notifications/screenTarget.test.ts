import {
  isRemoteScreenLink,
  parsePushScreenTarget,
  parseRemoteScreenLink,
  parseScreenTarget,
  remoteScreenDeepLink,
  resolveNotificationScreenTargetUrl,
  resolveTappedNotificationScreenTarget,
  shouldRouteTapToRemoteScreen,
} from './screenTarget';

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toBeUndefined(): void;
  toContain(expected: string): void;
  not: Matchers;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => Matchers;

describe('screenTarget parsing and routing', () => {
  test('parses privacy-safe push screenTarget and ignores malformed fields', () => {
    const parsed = parsePushScreenTarget({
      reason: 'waitingWindow',
      windowId: 24399,
      displayId: 93,
      appName: '  TextEdit  ',
      mode: 'windowOnly',
      hasTypedApproval: true,
    });
    expect(parsed).toEqual({
      reason: 'waitingWindow',
      windowId: 24399,
      displayId: 93,
      appName: 'TextEdit',
      mode: 'windowOnly',
      hasTypedApproval: true,
    });

    expect(parsePushScreenTarget({ reason: 'unknown' })).toBeUndefined();
    expect(parsePushScreenTarget(null)).toBeUndefined();
  });

  test('parses authenticated feed screenTarget and requires windowId for verified', () => {
    const verified = parseScreenTarget({
      reason: 'waitingWindow',
      windowId: 42,
      displayId: 1,
      appName: 'Installer',
      bundleId: 'com.apple.installer',
      pid: 9001,
      verified: true,
      mode: 'fullDisplayZoom',
    });
    expect(verified).toEqual({
      reason: 'waitingWindow',
      windowId: 42,
      displayId: 1,
      appName: 'Installer',
      bundleId: 'com.apple.installer',
      pid: 9001,
      verified: true,
      mode: 'fullDisplayZoom',
    });

    const unverified = parseScreenTarget({
      reason: 'waitingWindow',
      verified: true,
    });
    expect(unverified?.verified).toBe(false);
    expect(unverified?.windowId).toBeUndefined();
  });

  test('routes waitingWindow notifications to windowOnly by default and fullDisplayZoom when set', () => {
    const defaultUrl = resolveNotificationScreenTargetUrl({
      machineId: 'm1',
      projectId: 'p1',
      sessionId: 's1',
      notificationId: 'n1',
      screenTarget: {
        reason: 'waitingWindow',
        windowId: 77,
        displayId: 1,
        appName: 'Finder',
      },
    });
    expect(defaultUrl).not.toBeNull();
    const parsedDefault = parseRemoteScreenLink(defaultUrl!);
    expect(parsedDefault).toEqual({
      machineId: 'm1',
      windowId: 77,
      displayId: 1,
      projectId: 'p1',
      sessionId: 's1',
      notificationId: 'n1',
      appName: 'Finder',
      mode: 'windowOnly',
      reason: 'waitingWindow',
    });

    const zoomUrl = resolveNotificationScreenTargetUrl({
      machineId: 'm1',
      sessionId: 's1',
      screenTarget: {
        reason: 'waitingWindow',
        windowId: 77,
        displayId: 1,
        mode: 'fullDisplayZoom',
      },
    });
    const parsedZoom = parseRemoteScreenLink(zoomUrl!);
    expect(parsedZoom?.mode).toBe('fullDisplayZoom');
  });

  test('leaves plain chat approvals without a desktop window on the normal session route', () => {
    const target = parseScreenTarget({
      reason: 'approval',
      hasTypedApproval: true,
      verified: false,
    });
    expect(shouldRouteTapToRemoteScreen(target)).toBe(false);
    expect(
      resolveNotificationScreenTargetUrl({
        machineId: 'm1',
        sessionId: 's1',
        screenTarget: target,
      }),
    ).toBeNull();
  });

  test('round-trips remoteScreenDeepLink with defaults and rejects missing machineId', () => {
    const url = remoteScreenDeepLink({
      machineId: 'mac-1',
      windowId: 500,
      hasTypedApproval: true,
    });
    const parsed = parseRemoteScreenLink(url);
    expect(parsed).toEqual({
      machineId: 'mac-1',
      windowId: 500,
      mode: 'windowOnly',
      hasTypedApproval: true,
    });
    expect(parseRemoteScreenLink('ghostex://remote-screen?windowId=500')).toBeNull();
    expect(parseRemoteScreenLink('ghostex://session?machineId=mac-1&sessionId=s1')).toBeNull();
  });

  test('CDXC:Security 2026-12-05: tapped push never trusts data.url machineId or bare displayId', () => {
    // Computer A pushes a link pointing at Computer B's display 0 -> rejected (never opens B or display 0).
    const spoofedDisplay = 'ghostex://remote-screen?machineId=computer-b&displayId=0';
    expect(isRemoteScreenLink(spoofedDisplay)).toBe(true);
    expect(
      resolveTappedNotificationScreenTarget({
        machineId: 'computer-a',
        sessionId: 's1',
        notificationId: 'n1',
        url: spoofedDisplay,
      }),
    ).toBeNull();

    // Computer A pushes a waitingWindow link naming Computer B -> pinned to computer-a.
    const spoofedWindow =
      'ghostex://remote-screen?machineId=computer-b&windowId=42&displayId=1&reason=waitingWindow';
    const pinned = resolveTappedNotificationScreenTarget({
      machineId: 'computer-a',
      sessionId: 's1',
      notificationId: 'n1',
      url: spoofedWindow,
    });
    expect(pinned).not.toBeNull();
    const parsedPinned = parseRemoteScreenLink(pinned!);
    expect(parsedPinned?.machineId).toBe('computer-a');
    expect(parsedPinned?.windowId).toBe(42);
    expect(parsedPinned?.notificationId).toBe('n1');

    // A remote-screen link omitting machineId is pinned to the pushing computer.
    const noMachineUrl = 'ghostex://remote-screen?windowId=55&reason=waitingWindow';
    expect(isRemoteScreenLink(noMachineUrl)).toBe(true);
    const pinnedMissing = resolveTappedNotificationScreenTarget({
      machineId: 'computer-a',
      sessionId: 's1',
      notificationId: 'n2',
      url: noMachineUrl,
    });
    expect(parseRemoteScreenLink(pinnedMissing!)?.machineId).toBe('computer-a');

    // Waiting-window target without windowId drops displayId so push cannot widen to a display.
    const withoutWindow = resolveTappedNotificationScreenTarget({
      machineId: 'computer-a',
      sessionId: 's1',
      notificationId: 'n3',
      screenTarget: { reason: 'waitingWindow', displayId: 0 },
    });
    expect(withoutWindow).not.toBeNull();
    const parsedWithoutWindow = parseRemoteScreenLink(withoutWindow!);
    expect(parsedWithoutWindow?.machineId).toBe('computer-a');
    expect(parsedWithoutWindow?.displayId).toBeUndefined();
  });

  test('tapped push enriches pid/bundleId from cached feed row and opens chat once cleared', () => {
    // Cold push carries no pid/bundleId; cached authenticated row supplies both + projectId.
    const enriched = resolveTappedNotificationScreenTarget({
      machineId: 'computer-a',
      sessionId: 's1',
      notificationId: 'n10',
      screenTarget: {
        reason: 'waitingWindow',
        windowId: 77,
        appName: 'TextEdit',
        mode: 'windowOnly',
      },
      cachedRow: {
        projectId: 'proj-1',
        screenTarget: {
          reason: 'waitingWindow',
          windowId: 77,
          displayId: 1,
          appName: 'TextEdit',
          bundleId: 'com.apple.TextEdit',
          pid: 512,
          verified: true,
          mode: 'windowOnly',
        },
      },
    });
    expect(enriched).not.toBeNull();
    expect(parseRemoteScreenLink(enriched!)).toEqual({
      machineId: 'computer-a',
      windowId: 77,
      displayId: 1,
      projectId: 'proj-1',
      sessionId: 's1',
      notificationId: 'n10',
      appName: 'TextEdit',
      bundleId: 'com.apple.TextEdit',
      pid: 512,
      mode: 'windowOnly',
      reason: 'waitingWindow',
    });

    // Once the server clears screenTarget on the cached feed row (window closed / to-do done),
    // tapping the old push or local notification returns null so openTapped opens the chat directly.
    expect(
      resolveTappedNotificationScreenTarget({
        machineId: 'computer-a',
        sessionId: 's1',
        notificationId: 'n10',
        url: 'ghostex://remote-screen?machineId=computer-a&windowId=77&reason=waitingWindow',
        screenTarget: { reason: 'waitingWindow', windowId: 77 },
        cachedRow: { projectId: 'proj-1', screenTarget: undefined },
      }),
    ).toBeNull();
  });
});
