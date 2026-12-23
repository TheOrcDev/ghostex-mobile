/**
 * Headless React Native hooks for Remote screen session security:
 * - `useRemoteScreenHeartbeat`: renews the active lease and observes host-side stop/control changes.
 * - `useRemoteScreenPrivacyGuard`: raises a privacy cover flag when leaving `active` AppState and
 *   triggers key-release / view-only callbacks on backgrounding.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { MachineConnectionTarget } from '../machines/credentials';
import {
  heartbeatRemoteScreen,
  type RemoteScreenAccessLevel,
  type RemoteScreenHeartbeatResult,
} from './api';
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
  hasControl: boolean | null;
  accessLevel: RemoteScreenAccessLevel | null;
  grantedAccessLevel: RemoteScreenAccessLevel | null;
  expiresAtMs: number | null;
  locked: boolean;
  viewerCount: number | null;
  controlHolderName: string | null;
  lastHeartbeatAtMs: number | null;
  sendHeartbeatNow: () => Promise<RemoteScreenHeartbeatResult | null>;
};

export function useRemoteScreenHeartbeat(options: UseRemoteScreenHeartbeatOptions): UseRemoteScreenHeartbeatResult {
  const { machine, leaseId, sharingEpoch = null, idleTimeoutSecs, enabled, onSessionEnded, onHeartbeat } = options;
  const [hasControl, setHasControl] = useState<boolean | null>(null);
  const [accessLevel, setAccessLevel] = useState<RemoteScreenAccessLevel | null>(null);
  const [grantedAccessLevel, setGrantedAccessLevel] = useState<RemoteScreenAccessLevel | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [controlHolderName, setControlHolderName] = useState<string | null>(null);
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
      setHasControl(answer.hasControl);
      setAccessLevel(answer.accessLevel);
      setGrantedAccessLevel(answer.grantedAccessLevel);
      setExpiresAtMs(answer.expiresAtMs);
      setLocked(answer.locked);
      setViewerCount(answer.viewerCount);
      setControlHolderName(answer.controlHolderName);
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
    hasControl,
    accessLevel,
    grantedAccessLevel,
    expiresAtMs,
    locked,
    viewerCount,
    controlHolderName,
    lastHeartbeatAtMs,
    sendHeartbeatNow,
  };
}

export type UseRemoteScreenPrivacyGuardOptions = {
  enabled: boolean;
  /** Called immediately when leaving `active` (release held keys, optionally release control). */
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

export function useRemoteScreenPrivacyGuard(
  options: UseRemoteScreenPrivacyGuardOptions,
): UseRemoteScreenPrivacyGuardResult {
  const { enabled, onBackground, onForeground } = options;
  const initialState: AppStateStatus = (AppState.currentState ?? 'active') as AppStateStatus;
  const [appState, setAppState] = useState<AppStateStatus>(initialState);
  const [backgroundedAtMs, setBackgroundedAtMs] = useState<number | null>(null);
  const onBackgroundRef = useRef(onBackground);
  onBackgroundRef.current = onBackground;
  const onForegroundRef = useRef(onForeground);
  onForegroundRef.current = onForeground;
  const wasCoveredRef = useRef(shouldCoverForAppState(initialState));

  useEffect(() => {
    if (!enabled) {
      wasCoveredRef.current = false;
      setBackgroundedAtMs(null);
      return;
    }
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
      const nextCovered = shouldCoverForAppState(nextState);
      if (nextCovered && !wasCoveredRef.current) {
        wasCoveredRef.current = true;
        setBackgroundedAtMs(Date.now());
        onBackgroundRef.current?.();
      } else if (!nextCovered && wasCoveredRef.current) {
        wasCoveredRef.current = false;
        setBackgroundedAtMs(null);
        onForegroundRef.current?.();
      }
    });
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
