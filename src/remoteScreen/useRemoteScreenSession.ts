/**
 * Headless React Native hooks for Remote screen session security:
 * - `useRemoteScreenHeartbeat`: renews the active lease and notices when the computer ends it.
 * - `useRemoteScreenPrivacyGuard`: raises a privacy cover flag when leaving `active` AppState and
 *   triggers key-release callbacks on backgrounding.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { MachineConnectionTarget } from '../machines/credentials';
import { heartbeatRemoteScreen, type RemoteScreenHeartbeatResult } from './api';
import { heartbeatIntervalMs, shouldCoverForAppState } from './sessionState';

export type UseRemoteScreenHeartbeatOptions = {
  machine: MachineConnectionTarget | null;
  leaseId: string | null;
  sharingEpoch?: number | null;
  idleTimeoutSecs: number | null;
  enabled: boolean;
  onSessionEnded?: (code: string, message: string) => void;
  onHeartbeat?: (result: Extract<RemoteScreenHeartbeatResult, { kind: 'ok' }>) => void;
};

export type UseRemoteScreenHeartbeatResult = {
  expiresAtMs: number | null;
  locked: boolean;
  viewerCount: number | null;
  lastHeartbeatAtMs: number | null;
  sendHeartbeatNow: () => Promise<RemoteScreenHeartbeatResult | null>;
};

export function useRemoteScreenHeartbeat(options: UseRemoteScreenHeartbeatOptions): UseRemoteScreenHeartbeatResult {
  const { machine, leaseId, sharingEpoch = null, idleTimeoutSecs, enabled, onSessionEnded, onHeartbeat } = options;
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [lastHeartbeatAtMs, setLastHeartbeatAtMs] = useState<number | null>(null);

  const onEndedRef = useRef(onSessionEnded);
  onEndedRef.current = onSessionEnded;
  const onHeartbeatRef = useRef(onHeartbeat);
  onHeartbeatRef.current = onHeartbeat;
  const machineRef = useRef(machine);
  machineRef.current = machine;

  const sendHeartbeatNow = useCallback(async (): Promise<RemoteScreenHeartbeatResult | null> => {
    const currentMachine = machineRef.current;
    if (currentMachine === null || leaseId === null) return null;
    const answer = await heartbeatRemoteScreen(currentMachine, { leaseId, sharingEpoch });
    if (answer.kind === 'ok') {
      setExpiresAtMs(answer.expiresAtMs);
      setLocked(answer.locked);
      setViewerCount(answer.viewerCount);
      setLastHeartbeatAtMs(Date.now());
      onHeartbeatRef.current?.(answer);
    } else if (answer.kind === 'ended') {
      onEndedRef.current?.(answer.code, answer.message);
    }
    return answer;
  }, [leaseId, sharingEpoch]);

  useEffect(() => {
    if (!enabled || machine === null || leaseId === null) return;
    let live = true;
    const interval = heartbeatIntervalMs(idleTimeoutSecs);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      void sendHeartbeatNow().then((answer) => {
        if (!live || answer?.kind === 'ended') return;
        timer = setTimeout(tick, interval);
      });
    };
    timer = setTimeout(tick, interval);
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [enabled, machine?.id, leaseId, idleTimeoutSecs, sendHeartbeatNow]);

  return {
    expiresAtMs,
    locked,
    viewerCount,
    lastHeartbeatAtMs,
    sendHeartbeatNow,
  };
}

export type UseRemoteScreenPrivacyGuardOptions = {
  enabled: boolean;
  /** Called immediately when leaving `active` (release held keys). */
  onCover?: () => void;
  /** Called once the app is in the `background`, never for iOS's passing `inactive`. */
  onBackground?: () => void;
  /** Called when returning to `active`. */
  onForeground?: () => void;
};

export type UseRemoteScreenPrivacyGuardResult = {
  appState: AppStateStatus;
  /** True while the screen must be hidden behind a privacy cover (inactive/background). */
  privacyCovered: boolean;
  backgroundedAtMs: number | null;
};

function currentAppState(): AppStateStatus {
  return (AppState.currentState ?? 'active') as AppStateStatus;
}

export function useRemoteScreenPrivacyGuard(
  options: UseRemoteScreenPrivacyGuardOptions,
): UseRemoteScreenPrivacyGuardResult {
  const { enabled, onCover, onBackground, onForeground } = options;
  const [appState, setAppState] = useState<AppStateStatus>(currentAppState);
  const [backgroundedAtMs, setBackgroundedAtMs] = useState<number | null>(null);
  const onCoverRef = useRef(onCover);
  onCoverRef.current = onCover;
  const onBackgroundRef = useRef(onBackground);
  onBackgroundRef.current = onBackground;
  const onForegroundRef = useRef(onForeground);
  onForegroundRef.current = onForeground;

  useEffect(() => {
    if (!enabled) {
      setBackgroundedAtMs(null);
      return;
    }
    let covered = false;
    let background = false;
    const apply = (nextState: AppStateStatus) => {
      setAppState(nextState);
      const nextCovered = shouldCoverForAppState(nextState);
      if (nextCovered && !covered) {
        covered = true;
        setBackgroundedAtMs(Date.now());
        onCoverRef.current?.();
      }
      if (nextState === 'background' && !background) {
        background = true;
        onBackgroundRef.current?.();
      }
      if (!nextCovered && covered) {
        covered = false;
        background = false;
        setBackgroundedAtMs(null);
        onForegroundRef.current?.();
      }
    };
    // Changes while this was off were not seen (the app coming to the front while the screen still
    // opened): the state is read again, or the cover would stay over a working picture.
    apply(currentAppState());
    const sub = AppState.addEventListener('change', apply);
    return () => {
      sub.remove();
    };
  }, [enabled]);

  return {
    appState,
    privacyCovered: enabled && shouldCoverForAppState(appState),
    backgroundedAtMs,
  };
}
