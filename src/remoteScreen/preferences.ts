/**
 * Phone-side Remote screen preferences, persisted to AsyncStorage so choices survive port changes
 * and reconnects (the viewer page's loopback port changes on every session, so localStorage inside
 * the page is reset each time).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { logAppEvent } from '../app/appLog';
import { sanitizeLastDisplayByMachine } from './awayModel';

export type PointerInputMode = 'trackpad' | 'touch';

export const POINTER_SPEED_MIN = 0.5;
export const POINTER_SPEED_MAX = 2.0;
export const POINTER_SPEED_STEP = 0.1;
export const HINT_SESSION_LIMIT = 5;

const STORAGE_KEY = 'ghostex.remoteScreen.prefs.v1';

export type PersistedRemoteScreenPrefs = {
  /** Default input mode: Trackpad (remembered on the phone, never reset by new loopback ports). */
  mode: PointerInputMode;
  /** How many live sessions this phone has opened (hints fade after 5). */
  sessionCount: number;
  /** Whether the first-use Gesture guide has been dismissed on this phone. */
  gestureGuideSeen: boolean;
  /** 720p stream cap for mobile internet (off at first). */
  saveData: boolean;
  /** Trackpad pointer speed multiplier, 0.5..2.0 (starts at 1.0). */
  pointerSpeed: number;
  /** Keep zoomed picture following the pointer (on at first). */
  followPointerWhenZoomed: boolean;
  /**
   * CDXC:RemoteScreen 2026-12-24 DECISION: User (Q2541): "just add setting to reverse scrolling on mouse cursor and
   * also one to reverse scrolling on trackpad". For a mouse or trackpad connected to this phone; two-finger touch
   * scrolling never changes. SEE-ALSO: apps/desktop/src/app/window/remote_screen/scroll_direction.rs in the main repo.
   */
  reverseMouseScroll: boolean;
  reverseTrackpadScroll: boolean;
  /** Per-computer "Lock <computer> when I end the session" switch (off at first). */
  lockOnEndByMachine: Record<string, boolean>;
  /** Remembered sound preference across sessions (off at first). */
  soundOn: boolean;
  /**
   * Per-computer display id this person last looked at; the next screen opens on it, and on the
   * main display when it is gone (the computer's helper falls back by itself).
   */
  lastDisplayByMachine: Record<string, number>;
};

export const DEFAULT_REMOTE_SCREEN_PREFS: PersistedRemoteScreenPrefs = {
  mode: 'trackpad',
  sessionCount: 0,
  gestureGuideSeen: false,
  saveData: false,
  pointerSpeed: 1.0,
  followPointerWhenZoomed: true,
  reverseMouseScroll: false,
  reverseTrackpadScroll: false,
  lockOnEndByMachine: {},
  soundOn: false,
  lastDisplayByMachine: {},
};

export function clampPointerSpeed(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_REMOTE_SCREEN_PREFS.pointerSpeed;
  const rounded = Math.round(value * 10) / 10;
  return Math.max(POINTER_SPEED_MIN, Math.min(POINTER_SPEED_MAX, rounded));
}

export function sanitizeRemoteScreenPrefs(raw: unknown): PersistedRemoteScreenPrefs {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_REMOTE_SCREEN_PREFS };
  const rec = raw as Record<string, unknown>;
  const mode: PointerInputMode = rec.mode === 'touch' ? 'touch' : 'trackpad';
  const sessionCount =
    typeof rec.sessionCount === 'number' && Number.isFinite(rec.sessionCount) && rec.sessionCount >= 0
      ? Math.floor(rec.sessionCount)
      : 0;
  const gestureGuideSeen = rec.gestureGuideSeen === true;
  const saveData = rec.saveData === true;
  const pointerSpeed =
    typeof rec.pointerSpeed === 'number'
      ? clampPointerSpeed(rec.pointerSpeed)
      : DEFAULT_REMOTE_SCREEN_PREFS.pointerSpeed;
  const followPointerWhenZoomed = rec.followPointerWhenZoomed !== false;
  const lockOnEndByMachine: Record<string, boolean> = {};
  if (typeof rec.lockOnEndByMachine === 'object' && rec.lockOnEndByMachine !== null) {
    for (const [id, enabled] of Object.entries(rec.lockOnEndByMachine as Record<string, unknown>)) {
      if (typeof id === 'string' && id.length > 0 && typeof enabled === 'boolean') {
        lockOnEndByMachine[id] = enabled;
      }
    }
  }
  const soundOn = rec.soundOn === true;
  return {
    mode,
    sessionCount,
    gestureGuideSeen,
    saveData,
    pointerSpeed,
    followPointerWhenZoomed,
    reverseMouseScroll: rec.reverseMouseScroll === true,
    reverseTrackpadScroll: rec.reverseTrackpadScroll === true,
    lockOnEndByMachine,
    soundOn,
    lastDisplayByMachine: sanitizeLastDisplayByMachine(rec.lastDisplayByMachine),
  };
}

type RemoteScreenPrefsStore = PersistedRemoteScreenPrefs & {
  hydrated: boolean;
  setMode: (mode: PointerInputMode) => void;
  recordSessionStarted: () => void;
  markGestureGuideSeen: () => void;
  setSaveData: (on: boolean) => void;
  setPointerSpeed: (speed: number) => void;
  setFollowPointerWhenZoomed: (on: boolean) => void;
  setReverseMouseScroll: (on: boolean) => void;
  setReverseTrackpadScroll: (on: boolean) => void;
  setLockOnEnd: (machineId: string, on: boolean) => void;
  setSoundOn: (on: boolean) => void;
  setLastDisplay: (machineId: string, displayId: number) => void;
};

let hydratePromise: Promise<void> | null = null;

function persist(state: PersistedRemoteScreenPrefs): void {
  const payload: PersistedRemoteScreenPrefs = {
    mode: state.mode,
    sessionCount: state.sessionCount,
    gestureGuideSeen: state.gestureGuideSeen,
    saveData: state.saveData,
    pointerSpeed: state.pointerSpeed,
    followPointerWhenZoomed: state.followPointerWhenZoomed,
    reverseMouseScroll: state.reverseMouseScroll,
    reverseTrackpadScroll: state.reverseTrackpadScroll,
    lockOnEndByMachine: state.lockOnEndByMachine,
    soundOn: state.soundOn,
    lastDisplayByMachine: state.lastDisplayByMachine,
  };
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload)).catch((error) => {
    logAppEvent(`Remote screen prefs save failed: ${error instanceof Error ? error.message : String(error)}`);
  });
}

export const useRemoteScreenPrefs = create<RemoteScreenPrefsStore>((set, get) => ({
  ...DEFAULT_REMOTE_SCREEN_PREFS,
  hydrated: false,

  setMode: (mode) => {
    if (get().mode === mode) return;
    set({ mode });
    persist(get());
  },

  recordSessionStarted: () => {
    const nextCount = get().sessionCount + 1;
    set({ sessionCount: nextCount });
    persist(get());
  },

  markGestureGuideSeen: () => {
    if (get().gestureGuideSeen) return;
    set({ gestureGuideSeen: true });
    persist(get());
  },

  setSaveData: (saveData) => {
    if (get().saveData === saveData) return;
    set({ saveData });
    persist(get());
  },

  setPointerSpeed: (speed) => {
    const clamped = clampPointerSpeed(speed);
    if (get().pointerSpeed === clamped) return;
    set({ pointerSpeed: clamped });
    persist(get());
  },

  setFollowPointerWhenZoomed: (followPointerWhenZoomed) => {
    if (get().followPointerWhenZoomed === followPointerWhenZoomed) return;
    set({ followPointerWhenZoomed });
    persist(get());
  },

  setReverseMouseScroll: (reverseMouseScroll) => {
    if (get().reverseMouseScroll === reverseMouseScroll) return;
    set({ reverseMouseScroll });
    persist(get());
  },

  setReverseTrackpadScroll: (reverseTrackpadScroll) => {
    if (get().reverseTrackpadScroll === reverseTrackpadScroll) return;
    set({ reverseTrackpadScroll });
    persist(get());
  },

  setLockOnEnd: (machineId, on) => {
    if (machineId.length === 0) return;
    const prev = get().lockOnEndByMachine;
    if ((prev[machineId] === true) === on) return;
    set({ lockOnEndByMachine: { ...prev, [machineId]: on } });
    persist(get());
  },

  setSoundOn: (soundOn) => {
    if (get().soundOn === soundOn) return;
    set({ soundOn });
    persist(get());
  },

  setLastDisplay: (machineId, displayId) => {
    if (machineId.length === 0 || !Number.isInteger(displayId) || displayId < 0) return;
    const prev = get().lastDisplayByMachine;
    if (prev[machineId] === displayId) return;
    set({ lastDisplayByMachine: { ...prev, [machineId]: displayId } });
    persist(get());
  },
}));

/** Loads saved Remote screen preferences once; safe to call on every screen mount. */
export function hydrateRemoteScreenPreferences(): Promise<void> {
  if (hydratePromise !== null) return hydratePromise;
  hydratePromise = AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      if (raw !== null) {
        const parsed = sanitizeRemoteScreenPrefs(JSON.parse(raw));
        useRemoteScreenPrefs.setState({ ...parsed, hydrated: true });
      } else {
        useRemoteScreenPrefs.setState({ hydrated: true });
      }
    })
    .catch((error) => {
      logAppEvent(`Remote screen prefs load failed: ${error instanceof Error ? error.message : String(error)}`);
      useRemoteScreenPrefs.setState({ hydrated: true });
    });
  return hydratePromise;
}

/** Whether onboarding hints on the Trackpad deck and Touch viewer should still show. */
export function shouldShowOnboardingHints(sessionCount: number): boolean {
  return sessionCount < HINT_SESSION_LIMIT;
}
