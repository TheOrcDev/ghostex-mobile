/**
 * Run with `bun test src/remoteScreen/awayModel.test.ts`.
 * The rules for a person far from the computer (awayModel.ts): what the phone may
 * claim after a lost link, when it asks the computer at once, the display it opens, and what it
 * names when the picture does not come.
 */
import {
  LOCK_WATCH_START,
  asksAgainFromEntry,
  initialDisplayFor,
  mayAskScreenRecordingAgain,
  nextLockWatch,
  opensDisplaysById,
  releaseSecondsFrom,
  sanitizeLastDisplayByMachine,
  shouldCheckSessionNow,
  suggestsKeepScreenUnlocked,
  supportsRemoteScreenFnKey,
  waitedForAnswer,
} from './awayModel';
import { RemoteScreenCopy } from '../copy';
import { RemoteScreenSecurityCopy, resolveStoppedStateCopy } from './securityCopy';

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toContain(expected: string): void;
  not: { toContain(expected: string): void };
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

describe('a lost link', () => {
  test('the phone says held input is let go only when the computer says it lets go', () => {
    expect(releaseSecondsFrom(3000)).toBe(3);
    expect(releaseSecondsFrom(null)).toBeNull();
    expect(releaseSecondsFrom(undefined)).toBeNull();
    expect(releaseSecondsFrom(0)).toBeNull();
    expect(RemoteScreenSecurityCopy.reconnectingBody('Mac', 3)).toContain('within 3 seconds');
    expect(RemoteScreenSecurityCopy.reconnectingBody('Mac', null)).not.toContain('let go');
  });

  test('a page that lost its socket or was told the session ended makes the phone ask at once', () => {
    const page = { wasConnected: true, connected: false, ended: false, plannedRestart: false };
    expect(shouldCheckSessionNow(page)).toBe(true);
    expect(shouldCheckSessionNow({ ...page, wasConnected: false, ended: true })).toBe(true);
    expect(shouldCheckSessionNow({ ...page, connected: true })).toBe(false);
    expect(shouldCheckSessionNow({ ...page, wasConnected: false })).toBe(false);
    expect(shouldCheckSessionNow({ ...page, ended: true, plannedRestart: true })).toBe(false);
  });
});

describe('the end of a session', () => {
  test('the idle timeout says the phone was away, with the time', () => {
    const copy = resolveStoppedStateCopy('idleTimeout', 'Mac', { idleTimeoutSecs: 90 });
    expect(copy.body).toContain('90 seconds');
    expect(copy.body).not.toContain('Nothing happened');
  });

  test('a start that waited for an answer asks the computer once whether it will ask again', () => {
    expect(waitedForAnswer('ask')).toBe(true);
    expect(waitedForAnswer('pending')).toBe(true);
    expect(waitedForAnswer('approved')).toBe(false);
    expect(waitedForAnswer('notRequired')).toBe(false);
    const entry = (state: 'ask' | 'approved', source = 'entry') => ({
      outcome: 'ok',
      source,
      status: { deviceApproval: { state } },
    });
    // Allow once leaves the phone at `ask`; Always allow leaves it `approved`.
    expect(asksAgainFromEntry(entry('ask'))).toBe(true);
    expect(asksAgainFromEntry(entry('approved'))).toBe(false);
    // No answer, or an older computer's guess from its plain status: say nothing.
    expect(asksAgainFromEntry({ outcome: 'failed', source: 'none', status: null })).toBe(false);
    expect(asksAgainFromEntry(entry('ask', 'status-fallback'))).toBe(false);
    expect(asksAgainFromEntry(null)).toBe(false);
    const copy = resolveStoppedStateCopy('hostStopped', 'Mac', { asksAgainNextTime: true });
    expect(copy.body).toContain('Always allow');
    expect(resolveStoppedStateCopy('hostStopped', 'Mac').body).not.toContain('Always allow');
  });

  test('cards far from the computer keep to two plain sentences', () => {
    const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).filter((part) => part.length > 0);
    const bodies = [
      RemoteScreenCopy.waitingPromptHint('Mac'),
      RemoteScreenCopy.waitingPromptHint(''),
      resolveStoppedStateCopy('idleTimeout', 'Mac', { idleTimeoutSecs: 90, asksAgainNextTime: true }).body,
      resolveStoppedStateCopy('hostStopped', 'Mac', { asksAgainNextTime: true }).body,
      RemoteScreenSecurityCopy.reconnectingBody('Mac', 3),
      RemoteScreenSecurityCopy.openingTimeoutBody('Mac', true),
    ];
    for (const body of bodies) {
      expect(sentences(body).length <= 2 && !body.includes(';')).toBe(true);
    }
    expect(RemoteScreenCopy.waitingPromptHint('Mac')).toContain('Always allow');
  });

  test('an older computer without setup steps gets both names of the recording row', () => {
    expect(RemoteScreenCopy.setupStepScreenRecording).toContain('Screen & System Audio Recording');
    expect(RemoteScreenCopy.setupStepScreenRecording).toContain('Screen Recording');
    expect(RemoteScreenCopy.setupStepScreenRecording).toContain('macOS 15');
  });
});

describe('the display that opens', () => {
  test('the one asked for, else the one last looked at, never with a window', () => {
    expect(initialDisplayFor({ routeDisplayId: 6, routeWindowId: null, remembered: 5 })).toBe(6);
    expect(initialDisplayFor({ routeDisplayId: null, routeWindowId: null, remembered: 5 })).toBe(5);
    expect(initialDisplayFor({ routeDisplayId: null, routeWindowId: 42, remembered: 5 })).toBeNull();
    expect(
      initialDisplayFor({ routeDisplayId: undefined, routeWindowId: undefined, remembered: undefined }),
    ).toBeNull();
  });

  test('a remembered display is asked for only from a computer that opens displays by id', () => {
    expect(opensDisplaysById(['remoteScreen', 'remoteScreenDisplayIds'])).toBe(true);
    expect(opensDisplaysById(['remoteScreen'])).toBe(false);
    expect(opensDisplaysById(null)).toBe(false);
  });

  test('macOS fn key and fn presets appear only on a computer that announces remoteScreenFnKey', () => {
    expect(supportsRemoteScreenFnKey(['remoteScreen', 'remoteScreenFnKey'])).toBe(true);
    expect(supportsRemoteScreenFnKey(['remoteScreen'])).toBe(false);
    expect(supportsRemoteScreenFnKey(null)).toBe(false);
  });

  test('stored displays keep only sane entries', () => {
    expect(sanitizeLastDisplayByMachine({ a: 5, b: -1, c: 'x', d: 1.5, '': 3, e: 302 })).toEqual({ a: 5, e: 302 });
    expect(sanitizeLastDisplayByMachine(null)).toEqual({});
  });
});

describe('the picture does not come', () => {
  test('macOS 15 and later may be asking at the computer to allow screen recording again', () => {
    expect(mayAskScreenRecordingAgain('27.3')).toBe(true);
    expect(mayAskScreenRecordingAgain('15.0')).toBe(true);
    expect(mayAskScreenRecordingAgain('14.6')).toBe(false);
    expect(mayAskScreenRecordingAgain(null)).toBe(false);
    expect(RemoteScreenSecurityCopy.openingTimeoutBody('Mac', true)).toContain('Allow');
    expect(RemoteScreenSecurityCopy.openingTimeoutBody('Mac', false)).not.toContain('Allow');
  });

  test('the locked card names the switch that prevents it, and what it costs, only when it helps', () => {
    const advice = RemoteScreenSecurityCopy.computerLockedBody('Mac', true);
    expect(advice).toContain('Keep the screen from locking');
    expect(advice).toContain('anyone');
    const plain = RemoteScreenSecurityCopy.computerLockedBody('Mac', false);
    expect(plain).not.toContain('Keep the screen from locking');
    for (const body of [advice, plain]) {
      expect(body.split('. ').length <= 2 && !body.includes(';')).toBe(true);
    }
  });

  test('the advice is given only for a lock by itself while the switch is off', () => {
    const off = { keepsScreenUnlocked: false };
    // Found locked when the phone started watching: it may have locked by itself.
    let watch = nextLockWatch(LOCK_WATCH_START, { kind: 'status', locked: true, watching: true });
    expect(suggestsKeepScreenUnlocked({ ...off, watch })).toBe(true);
    expect(suggestsKeepScreenUnlocked({ keepsScreenUnlocked: true, watch })).toBe(false);
    expect(suggestsKeepScreenUnlocked({ keepsScreenUnlocked: null, watch })).toBe(false);
    // Seen unlocked while watching, then locked: someone there locked it (the display is held on).
    watch = nextLockWatch(LOCK_WATCH_START, { kind: 'status', locked: false, watching: true });
    watch = nextLockWatch(watch, { kind: 'status', locked: true, watching: true });
    expect(suggestsKeepScreenUnlocked({ ...off, watch })).toBe(false);
    // This phone's own Lock.
    watch = nextLockWatch(LOCK_WATCH_START, { kind: 'phoneLocked' });
    watch = nextLockWatch(watch, { kind: 'status', locked: true, watching: false });
    expect(suggestsKeepScreenUnlocked({ ...off, watch })).toBe(false);
    // Unlocked again, then the phone was away and found it locked: it may have locked by itself.
    watch = nextLockWatch(watch, { kind: 'status', locked: false, watching: true });
    watch = nextLockWatch(watch, { kind: 'status', locked: false, watching: false });
    watch = nextLockWatch(watch, { kind: 'status', locked: true, watching: true });
    expect(suggestsKeepScreenUnlocked({ ...off, watch })).toBe(true);
  });
});
