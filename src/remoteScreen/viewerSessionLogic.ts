/**
 * Pure session-lifecycle, scope, control, close, and header-status rules for `RemoteScreenScreen`.
 *
 * Keeping these decisions in pure TypeScript helpers allows deterministic regression tests for
 * single-window scope confinement, exclusive control handoff, non-blocking Close, and viewer
 * header/overlay status consistency across iOS and Android.
 */

import type {
  RemoteScreenAccessLevel,
  RemoteScreenStartOptions,
  RemoteScreenStopReason,
} from './api';
import { PHONE_MAX_PIXELS, SAVE_DATA_MAX_PIXELS, type LockReceiptKind } from './sessionState';
import type { RemoteScreenWindowItem } from './snapshotModel';

export const DEFAULT_PHONE_MAX_PIXELS = PHONE_MAX_PIXELS;
export { SAVE_DATA_MAX_PIXELS };

const DOT_COLOR_SLOW = '#EAB308';
const DOT_COLOR_DANGER = '#FF7B72';

export type ViewerStreamTarget = {
  scope: 'display' | 'window';
  windowId: number | null;
  displayId: number | null;
  lockWindowScope: boolean;
};

export type BuildViewerStartOpts = {
  saveData: boolean;
  /** Explicit requested access level (always sent on modern phones for old-phone compat). */
  accessLevel?: RemoteScreenAccessLevel;
  /** Explicit takeControl flag (always sent on modern phones so initial start does not steal). */
  takeControl?: boolean;
  /** Existing lease id when restarting an active stream (e.g. quality/cellular or scope switch). */
  leaseId?: string | null;
};

/**
 * Builds the `startRemoteScreen` request options from the live stream target.
 *
 * Always includes explicit `accessLevel` and `takeControl` so servers distinguishing legacy
 * 13.10.0 clients (which omit both) from modern phones never silently steal control from another
 * active viewer, and always preserves the current window/display scope across restarts.
 */
export function buildViewerStartOptions(
  target: ViewerStreamTarget,
  opts: BuildViewerStartOpts,
): RemoteScreenStartOptions {
  const maxPixels = opts.saveData ? SAVE_DATA_MAX_PIXELS : DEFAULT_PHONE_MAX_PIXELS;
  const result: RemoteScreenStartOptions = {
    maxPixels,
    accessLevel: opts.accessLevel ?? 'control',
    takeControl: opts.takeControl ?? false,
  };
  if (typeof opts.leaseId === 'string' && opts.leaseId.length > 0) {
    result.leaseId = opts.leaseId;
  }
  if (target.scope === 'window' && target.windowId !== null) {
    result.windowId = target.windowId;
    result.lockWindowScope = target.lockWindowScope;
  } else {
    if (target.displayId !== null) result.display = target.displayId;
    result.lockWindowScope = false;
  }
  return result;
}

/**
 * On modern servers that issue a viewer `leaseId`, the page's `hello.readOnly` flag reflects
 * transient `!hasControl` (e.g. toggling View only or another viewer taking control), NOT the
 * device's permanent `grantedAccessLevel`. Only legacy pre-lease servers rely on `msg.readOnly`.
 */
export function shouldUpdateHostReadOnlyFromPage(hasServerLease: boolean): boolean {
  return !hasServerLease;
}

export type TakeControlAction = 'acquire' | 'startControl' | 'local' | 'noop';

/**
 * Decides how tapping Take control / Ask for control acts:
 * - Devices granted `'control'` (`!hostReadOnly`) always acquire on the existing lease so window
 *   scope is never widened and Allow-once devices do not re-prompt.
 * - Devices genuinely restricted to `'view'` (`hostReadOnly`) start a control upgrade carrying
 *   the current target scope.
 */
export function resolveTakeControlAction(input: {
  hasMachine: boolean;
  hostReadOnly: boolean;
  hasLease: boolean;
}): TakeControlAction {
  if (!input.hasMachine) {
    return input.hostReadOnly ? 'noop' : 'local';
  }
  if (input.hostReadOnly) {
    return 'startControl';
  }
  return input.hasLease ? 'acquire' : 'startControl';
}

export type SourceSwitchStrategy = 'inPlace' | 'restart';

/**
 * A stream locked to one window (`windowScopeLocked === true`) rejects `/api/remoteScreenDisplays`
 * and `/api/remoteScreenWindows` with `403 remoteScreenScopeLocked`; widening to a display or
 * switching to another window while locked must restart via `/api/remoteScreenStart` with the
 * confirmed target while preserving the current control state.
 */
export function resolveSourceSwitchStrategy(input: {
  currentScope: 'display' | 'window';
  windowScopeLocked: boolean;
  targetKind: 'display' | 'window';
}): SourceSwitchStrategy {
  if (input.windowScopeLocked) return 'restart';
  if (input.currentScope === 'window' && input.targetKind === 'display') return 'restart';
  return 'inPlace';
}

export type CloseBehavior =
  | { kind: 'exitImmediately'; fireBackgroundLeave: boolean }
  | { kind: 'lockAndWait' };

/**
 * Determines how Close / Done behaves:
 * - Already-ended or never-ready sessions exit immediately with zero server call (never locking
 *   the computer after the session already stopped).
 * - Live sessions without a lock request exit immediately and notify the server in the background
 *   so Close never hangs for 15 seconds while disconnected.
 * - Live sessions with a lock request show an immediate locking dialog with "Close without waiting".
 */
export function resolveCloseBehavior(input: {
  hasMachine: boolean;
  hasReadySession: boolean;
  stoppedReason: RemoteScreenStopReason | null;
  lockRequested: boolean;
  hostReadOnly: boolean;
}): CloseBehavior {
  if (!input.hasMachine || !input.hasReadySession || input.stoppedReason !== null) {
    return { kind: 'exitImmediately', fireBackgroundLeave: false };
  }
  if (!input.lockRequested || input.hostReadOnly) {
    return { kind: 'exitImmediately', fireBackgroundLeave: true };
  }
  return { kind: 'lockAndWait' };
}

/**
 * Prevents `ReconnectOverlay` (`zIndex: 40`) from burying `EndSessionSheet` / locking dialogs
 * (`zIndex: 32`) when the connection drops while ending and locking.
 */
export function shouldSuppressReconnectOverlay(input: {
  closingLockPending: boolean;
  lockReceipt: LockReceiptKind;
}): boolean {
  return input.closingLockPending || input.lockReceipt !== 'not_requested';
}

/**
 * On Android, `KeyboardAccessory` owns Gboard focus via a hidden native `TextInput`; opening or
 * blurring the WebView `#kbd` textarea would fight focus and close the keyboard ~45 ms after open.
 */
export function shouldOpenWebViewSoftKeyboard(platformOs: string): boolean {
  return platformOs !== 'android';
}

/** Formats a concise plain-language notice for `inputRefused` events from single-window streams. */
export function formatInputRefusedNotice(
  reason: string,
  coveredBy?: string | null,
  detail?: string | null,
): string {
  const by = (coveredBy ?? '').trim();
  switch (reason) {
    case 'covered':
      return by.length > 0 ? `${by} covers this window` : 'Another window covers it';
    case 'minimized':
      return 'That window is minimised';
    case 'closed':
      return 'That window is closed';
    case 'protected':
      return "This window can't be shown";
    case 'notFocused':
    case 'moved':
      return 'Bring that window to the front on the computer';
    case 'needsAccessibility':
      return 'Turn on Accessibility on the computer to control it';
    case 'outOfBounds':
      return 'Tap inside the window';
    default: {
      const cleaned = (detail ?? '').trim();
      return cleaned.length > 0 ? cleaned : "Can't click there right now";
    }
  }
}

export type HeaderStatusOverride = {
  text: string;
  dotColor: string;
};

/**
 * Aligns the viewer header pill / landscape rail line with opening, failed, reconnecting, and
 * control-held overlay cards.
 */
export function resolveHeaderStatusOverride(input: {
  openingPhase: 'live' | 'opening' | 'failed';
  pageDisconnected: boolean;
  controlHolderName: string | null;
  hasControl: boolean;
  reconnectingTimedOut?: boolean;
}): HeaderStatusOverride | null {
  if (input.openingPhase === 'opening') {
    return { text: 'Opening…', dotColor: DOT_COLOR_SLOW };
  }
  if (input.openingPhase === 'failed') {
    return { text: 'Not connected', dotColor: DOT_COLOR_DANGER };
  }
  if (input.pageDisconnected) {
    return {
      text: input.reconnectingTimedOut ? 'Not connected' : 'Reconnecting',
      dotColor: input.reconnectingTimedOut ? DOT_COLOR_DANGER : DOT_COLOR_SLOW,
    };
  }
  if (!input.hasControl && input.controlHolderName !== null && input.controlHolderName.trim().length > 0) {
    return {
      text: `${input.controlHolderName.trim()} has control`,
      dotColor: DOT_COLOR_SLOW,
    };
  }
  return null;
}

/** Picks the frontmost app and window names for confirmation dialogs (`ActionsSheet`, `ShortcutConfirmModal`). */
export function resolveFrontWindowTarget(
  windows: readonly RemoteScreenWindowItem[],
  currentScope: 'display' | 'window',
  activeWindowId: number | null,
  activeWindowTitle: string,
): { appName: string; windowTitle: string } {
  if (currentScope === 'window' && activeWindowId !== null) {
    const matched = windows.find((w) => w.id === activeWindowId);
    if (matched !== undefined) {
      return { appName: matched.appName.trim(), windowTitle: (matched.title || activeWindowTitle).trim() };
    }
    return { appName: '', windowTitle: activeWindowTitle.trim() };
  }
  const front = windows.find((w) => w.active && w.onScreen) ?? windows.find((w) => w.onScreen) ?? windows[0];
  if (front === undefined) return { appName: '', windowTitle: '' };
  return { appName: front.appName.trim(), windowTitle: front.title.trim() };
}

/**
 * Resolves the other device holding exclusive control without falling back to this phone's own
 * stale initial `controlHolderName` after releasing control via View only.
 */
export function resolveEffectiveControlHolder(input: {
  heartbeatHasControl: boolean | null;
  heartbeatHolderName: string | null;
  sessionHasControl: boolean;
  sessionHolderName: string | null;
}): string | null {
  if (input.heartbeatHasControl !== null) {
    return input.heartbeatHasControl ? null : input.heartbeatHolderName;
  }
  return input.sessionHasControl ? null : input.sessionHolderName;
}

/**
 * Returns true when an HTTP error URL from `<WebView onHttpError>` belongs to the viewer's main
 * document rather than a subresource (such as `favicon.ico` or a file download).
 */
export function isMainViewerDocumentUrl(errorUrl: string | undefined, viewerUri: string): boolean {
  if (viewerUri === '') return false;
  if (errorUrl === undefined || errorUrl.trim() === '') return true;
  const strip = (u: string) => u.split('#', 1)[0].split('?', 1)[0].replace(/\/+$/u, '');
  return strip(errorUrl) === strip(viewerUri);
}
