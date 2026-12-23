/**
 * Copy and state-to-copy mappers for reconnect, privacy cover, control handoff,
 * host-stopped states, verified lock-on-end receipts, and session-only mic mute.
 * Canonical localized strings live in `src/copy/remoteScreen.ts` (re-exported on `RemoteScreenCopy.security`).
 */

import { RemoteScreenSecurityCopy } from '../copy/remoteScreen';
import type { RemoteScreenStopReason } from './api';
import type { ControlAskStatus, LockReceiptKind } from './sessionState';

export { RemoteScreenSecurityCopy };

export type StoppedScreenCopy = {
  title: string;
  body: string;
  primaryLabel: string | null;
  secondaryLabel: string;
};

/** What else the end card knows about this session. */
export type StoppedStateContext = {
  /** The computer's idle timeout, for the idle-timeout card (`status.idleTimeoutSecs`). */
  idleTimeoutSecs?: number | null;
  /** The computer said, after this session, that it will ask again next time (awayModel.ts `asksAgainFromEntry`). */
  asksAgainNextTime?: boolean;
};

/** Maps a server `lastStopReason` to the exact title, line, and action labels §16. */
export function resolveStoppedStateCopy(
  reason: RemoteScreenStopReason,
  computerName: string,
  context: StoppedStateContext = {},
): StoppedScreenCopy {
  const copy = stoppedStateCopy(reason, computerName, context);
  if (context.asksAgainNextTime !== true || reason === 'revoked' || reason === 'sharingDisabled') return copy;
  return { ...copy, body: `${copy.body} ${RemoteScreenSecurityCopy.askAgainNextTime(computerName)}` };
}

function stoppedStateCopy(
  reason: RemoteScreenStopReason,
  computerName: string,
  context: StoppedStateContext,
): StoppedScreenCopy {
  switch (reason) {
    case 'hostStopped':
      return {
        title: RemoteScreenSecurityCopy.hostStoppedTitle(computerName),
        body: RemoteScreenSecurityCopy.hostStoppedBody,
        primaryLabel: RemoteScreenSecurityCopy.askAgain,
        secondaryLabel: RemoteScreenSecurityCopy.done,
      };
    case 'revoked':
      return {
        title: RemoteScreenSecurityCopy.revokedTitle,
        body: RemoteScreenSecurityCopy.revokedBody(computerName),
        primaryLabel: RemoteScreenSecurityCopy.askAgain,
        secondaryLabel: RemoteScreenSecurityCopy.done,
      };
    case 'sharingDisabled':
      return {
        title: RemoteScreenSecurityCopy.sharingDisabledTitle,
        body: RemoteScreenSecurityCopy.sharingDisabledBody(computerName),
        primaryLabel: null,
        secondaryLabel: RemoteScreenSecurityCopy.done,
      };
    case 'idleTimeout':
      return {
        title: RemoteScreenSecurityCopy.idleTimeoutTitle,
        body: RemoteScreenSecurityCopy.idleTimeoutBody(
          computerName,
          typeof context.idleTimeoutSecs === 'number' && context.idleTimeoutSecs > 0 ? context.idleTimeoutSecs : null,
        ),
        primaryLabel: RemoteScreenSecurityCopy.openAgain,
        secondaryLabel: RemoteScreenSecurityCopy.done,
      };
    case 'permissionRevoked':
    case 'helperExited':
    case 'other':
    case 'viewerStopped':
    case 'allViewersLeft':
      return {
        title: RemoteScreenSecurityCopy.screenStoppedTitle,
        body: RemoteScreenSecurityCopy.screenStoppedBody(computerName),
        primaryLabel: RemoteScreenSecurityCopy.tryAgain,
        secondaryLabel: RemoteScreenSecurityCopy.done,
      };
  }
}

export type LockReceiptCopy = {
  tone: 'confirmed' | 'warning';
  title: string;
  body: string;
  canRetryLock: boolean;
};

/** Maps a verified [`LockReceiptKind`] to honest post-session lock sheet copy. */
export function resolveLockReceiptCopy(
  receipt: Exclude<LockReceiptKind, 'not_requested'>,
  computerName: string,
): LockReceiptCopy {
  switch (receipt) {
    case 'confirmed_locked':
      return {
        tone: 'confirmed',
        title: RemoteScreenSecurityCopy.lockedTitle(computerName),
        body: RemoteScreenSecurityCopy.lockedBody(computerName),
        canRetryLock: false,
      };
    case 'lock_unknown':
    case 'lock_failed':
      return {
        tone: 'warning',
        title: RemoteScreenSecurityCopy.lockUnknownTitle(computerName),
        body: RemoteScreenSecurityCopy.lockUnknownBody(computerName),
        canRetryLock: true,
      };
    case 'lock_denied':
      return {
        tone: 'warning',
        title: RemoteScreenSecurityCopy.lockDeniedTitle(computerName),
        body: RemoteScreenSecurityCopy.lockDeniedBody,
        canRetryLock: false,
      };
    case 'lock_skipped':
      return {
        tone: 'warning',
        title: RemoteScreenSecurityCopy.lockDeniedTitle(computerName),
        body: RemoteScreenSecurityCopy.lockSkippedBody,
        canRetryLock: false,
      };
  }
}

export type AskControlCopy = {
  buttonLabel: string;
  disabled: boolean;
  body: string;
};

/** Maps a view-only phone's "Ask for control" request state to deck copy. */
export function resolveAskControlCopy(
  status: ControlAskStatus,
  computerName: string,
  defaultBody: string,
): AskControlCopy {
  switch (status) {
    case 'waiting':
      return {
        buttonLabel: RemoteScreenSecurityCopy.waitingForControl,
        disabled: true,
        body: RemoteScreenSecurityCopy.waitingForControlBody(computerName),
      };
    case 'declined':
      return {
        buttonLabel: RemoteScreenSecurityCopy.askForControl,
        disabled: false,
        body: RemoteScreenSecurityCopy.controlDeclinedBody(computerName),
      };
    case 'timeout':
      return {
        buttonLabel: RemoteScreenSecurityCopy.askForControl,
        disabled: false,
        body: RemoteScreenSecurityCopy.controlTimeoutBody(computerName),
      };
    case 'failed':
      return {
        buttonLabel: RemoteScreenSecurityCopy.askForControl,
        disabled: false,
        body: RemoteScreenSecurityCopy.controlFailedBody(computerName),
      };
    case 'idle':
      return {
        buttonLabel: RemoteScreenSecurityCopy.askForControl,
        disabled: false,
        body: defaultBody,
      };
  }
}
