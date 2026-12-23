/**
 * Rules for a person far from the computer: what the phone may claim after a lost link, when it
 * asks the computer at once whether the session still lives, which display opens, and what may be
 * waiting at the computer when the picture does not come. No React Native imports, so bun tests
 * run it as is.
 *
 * CDXC:RemoteScreen 2026-12-22 WHY: for someone away from the computer the phone said "Everything
 * you were holding was let go" while the computer still held the keys for 90 s, "Reconnecting" for
 * up to 30 s after the computer had stopped sharing, and "check that it is awake" while macOS there
 * was asking to allow screen recording again.
 * SEE-ALSO: server/src/remote_screen/proxy.rs (`INPUT_RELEASE_AFTER`, close code 4001),
 * apps/screen-helper/vendor/voxl-server-0.4.0/web/src/worker.ts (no reconnect on 4000-4999).
 */

import type { RemoteScreenApprovalState } from './entryModel';

/**
 * Whole seconds within which the computer lets go of what a silent viewer held, from the status's
 * `inputReleaseAfterMs`; `null` when the computer does not say (it is older and holds them until
 * the session times out), so the phone claims nothing.
 */
export function releaseSecondsFrom(inputReleaseAfterMs: number | null | undefined): number | null {
  if (typeof inputReleaseAfterMs !== 'number' || !Number.isFinite(inputReleaseAfterMs)) return null;
  if (inputReleaseAfterMs <= 0) return null;
  return Math.max(1, Math.round(inputReleaseAfterMs / 1000));
}

/**
 * Whether the viewer page's report means the phone should ask the computer now (one lease
 * heartbeat) whether the session still lives: the socket just dropped, or the computer closed it
 * because the session ended. A restart the phone asked for itself is not a reason.
 */
export function shouldCheckSessionNow(input: {
  wasConnected: boolean;
  connected: boolean;
  ended: boolean;
  plannedRestart: boolean;
}): boolean {
  if (input.plannedRestart) return false;
  if (input.ended) return true;
  return input.wasConnected && !input.connected;
}

/**
 * Whether this start waited for an answer at the computer. That answer was Allow once or Always
 * allow, so it does not say whether the next start will be asked again (`asksAgainFromEntry`).
 */
export function waitedForAnswer(state: RemoteScreenApprovalState): boolean {
  return state === 'ask' || state === 'pending';
}

/** One read of the computer's entry (`readRemoteScreenEntry`), as far as this needs it. */
export type EntryAnswer = {
  outcome: string;
  source: string;
  status: { deviceApproval: { state: RemoteScreenApprovalState } } | null;
} | null;

/**
 * Whether the computer will ask again next time, from one fresh read of its entry after the session
 * ended: Allow once leaves this phone at `ask`, Always allow leaves it `approved`. Only the computer's
 * own entry answer counts; no answer, or an older computer's guess from its plain status, says
 * nothing, so the end card claims nothing.
 */
export function asksAgainFromEntry(entry: EntryAnswer): boolean {
  return (
    entry !== null &&
    entry.outcome === 'ok' &&
    entry.source === 'entry' &&
    entry.status?.deviceApproval.state === 'ask'
  );
}

/**
 * The display to open: the one the route asks for, else the one this person last looked at on
 * that computer, else none (the computer's main display). A window never takes a display.
 */
export function initialDisplayFor(input: {
  routeDisplayId: number | null | undefined;
  routeWindowId: number | null | undefined;
  remembered: number | null | undefined;
}): number | null {
  if (typeof input.routeWindowId === 'number') return null;
  if (isDisplayId(input.routeDisplayId)) return input.routeDisplayId;
  if (isDisplayId(input.remembered)) return input.remembered;
  return null;
}

/** Remembered displays from storage: computer id to display id, only sane entries kept. */
export function sanitizeLastDisplayByMachine(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [machineId, displayId] of Object.entries(raw as Record<string, unknown>)) {
    if (machineId.length > 0 && isDisplayId(displayId)) out[machineId] = displayId;
  }
  return out;
}

function isDisplayId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * gxserver's capability that a display asked for at the start opens by its id on a Mac. An older
 * computer read a bare number as an index first, so a remembered id 1 opened the second display
 * there; the phone asks for a remembered display only from a computer that lists this.
 * SEE-ALSO: server/src/cli.rs (`remoteScreenDisplayIds`), server/src/remote_screen/helper/launch.rs
 * (`display_flag`).
 */
export const REMOTE_SCREEN_DISPLAY_IDS_CAPABILITY = 'remoteScreenDisplayIds';

/** Whether a computer with these capabilities opens a remembered display by its id. */
export function opensDisplaysById(capabilities: readonly string[] | null | undefined): boolean {
  return capabilities?.includes(REMOTE_SCREEN_DISPLAY_IDS_CAPABILITY) === true;
}

/**
 * gxserver's capability that the macOS screen helper forwards the `fn` / Globe key (`XF86XK_Fn`
 * `0x100811d0` -> `kVK_Function` + `kCGEventFlagMaskSecondaryFn`). Older computers ignore that
 * keysym silently, so the phone shows the `fn` key and `fn` Voice shortcuts only when the computer
 * lists this capability.
 * SEE-ALSO: server/src/cli.rs (`remoteScreenFnKey`),
 * apps/screen-helper/vendor/voxl-server-0.4.0/src/mac/input.rs (`XK_FN`).
 */
export const REMOTE_SCREEN_FN_KEY_CAPABILITY = 'remoteScreenFnKey';

/** Whether a computer with these capabilities forwards the macOS `fn` / Globe key. */
export function supportsRemoteScreenFnKey(capabilities: readonly string[] | null | undefined): boolean {
  return capabilities?.includes(REMOTE_SCREEN_FN_KEY_CAPABILITY) === true;
}

/**
 * What the phone knows about how the computer got locked. While a person watches, the computer
 * holds its display on and cannot lock by itself, so a lock that began while this phone watched
 * was someone at the computer (or this phone's own Lock); a lock found when the phone was not
 * watching may have happened by itself.
 */
export type LockWatch = {
  /** The computer was seen unlocked while this phone watched, and the phone has watched since. */
  sawUnlockedWhileWatching: boolean;
  /** This phone sent Lock this computer, and the computer has not been seen unlocked since. */
  lockedByThisPhone: boolean;
  /** The current lock began while this phone watched. */
  lockBeganWhileWatching: boolean;
};

export const LOCK_WATCH_START: LockWatch = {
  sawUnlockedWhileWatching: false,
  lockedByThisPhone: false,
  lockBeganWhileWatching: false,
};

/** The next `LockWatch` after a status read (`watching`: the page is connected) or this phone's Lock. */
export function nextLockWatch(
  prev: LockWatch,
  event: { kind: 'status'; locked: boolean; watching: boolean } | { kind: 'phoneLocked' },
): LockWatch {
  if (event.kind === 'phoneLocked') return { ...prev, lockedByThisPhone: true };
  if (!event.locked) {
    return { sawUnlockedWhileWatching: event.watching, lockedByThisPhone: false, lockBeganWhileWatching: false };
  }
  return {
    ...prev,
    sawUnlockedWhileWatching: prev.sawUnlockedWhileWatching && event.watching,
    lockBeganWhileWatching: prev.lockBeganWhileWatching || prev.sawUnlockedWhileWatching,
  };
}

/**
 * Whether the locked card names Keep the screen from locking. It stops only a lock by itself, so
 * not after this phone's own Lock, not for a lock that began while this phone watched, and not
 * while it is already on or the computer does not say (`keepsScreenUnlocked` is newer than it).
 */
export function suggestsKeepScreenUnlocked(input: { keepsScreenUnlocked: boolean | null; watch: LockWatch }): boolean {
  return input.keepsScreenUnlocked === false && !input.watch.lockedByThisPhone && !input.watch.lockBeganWhileWatching;
}

/**
 * Whether the computer's macOS may ask there, about once a month, to allow its screen helper to
 * record the screen again (macOS 15 and later), which stops a start with nobody at the computer.
 * Apple's Remote Desktop permission avoids it, but whether that is on cannot be read, so the phone
 * only says it "may be asking".
 */
export function mayAskScreenRecordingAgain(macosVersion: string | null | undefined): boolean {
  if (typeof macosVersion !== 'string') return false;
  const major = Number.parseInt(macosVersion.split('.')[0] ?? '', 10);
  return Number.isFinite(major) && major >= 15;
}
