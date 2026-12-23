/**
 * Pure state derivation for the compact one-line Freefall strip (`FreefallOverlay.tsx`,
 * , ). Kept free of React Native imports
 * so `bun test` can exercise every transition directly.
 */

import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import type { FreefallRemoteState } from './freefallApi';

export type FreefallOverlayModel =
  | { kind: 'hidden' }
  | { kind: 'confirm'; text: string; confirmId: string }
  /** `canStop`: the computer takes Stop only while Freefall is on, not while it starts or installs. */
  | { kind: 'working'; text: string; canStop: boolean };

/** Derives what the non-Voice trackpad/touch Freefall strip should render. */
export function deriveFreefallOverlay(state: FreefallRemoteState | null): FreefallOverlayModel {
  if (state === null || !state.active) return { kind: 'hidden' };
  if (state.phase === 'on' && state.confirm !== null) {
    return {
      kind: 'confirm',
      text: RemoteScreenVoiceCopy.freefallAsksFirst,
      confirmId: state.confirm.id,
    };
  }
  const statusLower = state.statusText.toLowerCase();
  const isBusy =
    state.phase === 'checking' ||
    state.phase === 'starting' ||
    state.phase === 'installing' ||
    (state.phase === 'on' &&
      (statusLower === 'working' ||
        statusLower === 'thinking' ||
        state.partial !== null ||
        (state.label !== null &&
          state.label !== 'Idle' &&
          state.label !== 'Ready' &&
          state.label !== 'Listening' &&
          state.label !== 'Muted')));

  if (!isBusy) return { kind: 'hidden' };

  const lastRow = state.rows.length > 0 ? state.rows[state.rows.length - 1] : null;
  const text =
    state.partial?.text ??
    (state.phase === 'installing' ? (state.installStep ?? RemoteScreenVoiceCopy.installingFreefall) : null) ??
    (state.phase === 'checking' ? RemoteScreenVoiceCopy.checkingFreefall : null) ??
    (state.phase === 'starting' ? RemoteScreenVoiceCopy.startingFreefall : null) ??
    lastRow?.text ??
    (state.statusText.length > 0 ? state.statusText : null) ??
    RemoteScreenVoiceCopy.freefallIsWorking;

  return { kind: 'working', text, canStop: state.phase === 'on' };
}
