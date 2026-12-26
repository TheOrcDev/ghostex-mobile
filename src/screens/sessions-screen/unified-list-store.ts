/**
 * The Unified list's own state on this phone: the filter, which shelves are open and which project
 * groups are folded, kept across restarts; what is typed in the search field, only while it runs.
 *
 * CDXC:Sidebar 2026-10-31 DECISION:
 * User (Q855, "remember both"; Q856, the phone in the same build): gx-core `unified_sidebar/saved.rs` on the phone's own storage, so each device keeps its own view.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { readStartupKey } from '../../app/startupStorage';

import { EMPTY_UNIFIED_FILTER, type UnifiedFilter, type UnifiedShelf } from '../../contract/unified/build';
import { widenFilterForNewSession } from '../../contract/unified/choices';
import {
  parseUnifiedSaved,
  rememberNewSession,
  serializeUnifiedSaved,
  UNIFIED_SAVED_STATE_KEY,
} from '../../contract/unified/saved';

type UnifiedListState = {
  filter: UnifiedFilter;
  /** Shelves toggled away from how they start; inside a project as `<repo key>|<shelf>`. */
  toggledShelves: string[];
  foldedGroups: string[];
  /** The machine a new session last used per repository (the agent menu and tray start there). */
  lastMachines: Record<string, string>;
  /** The repositories new sessions last started in, newest first: the project list's Recent. */
  recentRepos: string[];
  /** Coordinators whose threads are shown, and whose older threads are listed (contract/unified/tree.ts). */
  unfoldedCoordinators: string[];
  olderShownCoordinators: string[];
  hydrated: boolean;
  /** The saved state has been read (`hydrated` only says the read started). */
  ready: boolean;
  hydrate: () => void;
  hydrateAsync: () => Promise<void>;
  setFilter: (filter: UnifiedFilter) => void;
  setQuery: (query: string) => void;
  toggleShelf: (key: string) => void;
  /** Opens the Drafts shelf for a session that just arrived there (gx-core draft_arrivals.rs). */
  openDrafts: () => void;
  toggleGroup: (repoKey: string) => void;
  /** The crew count's tap: folds or unfolds a coordinator's threads. */
  toggleCoordinator: (key: string) => void;
  /** The "N older threads" row's tap. */
  toggleOlderThreads: (key: string) => void;
  /**
   * Opening a session brings it on screen (gx-core unified_sidebar/reveal.rs): the coordinators above it unfold, the
   * shelf (`shelfKey`, only when it is folded) and project group (`groupKey`) holding its card open, and a filter
   * that leaves it out gives way to `filter`.
   */
  revealThread: (reveal: {
    ancestors: readonly string[];
    shelfKey: string | null;
    groupKey: string | null;
    filter: UnifiedFilter | null;
  }) => void;
  noteLastMachine: (repoKey: string, machineId: string) => void;
  /**
   * A session started in `repoKey` on `machineId` (gx-core `remember_new_session` and
   * `widen_filter_for_new_session`): it becomes that repository's machine (the computer's real id,
   * as the project rows' chips name it) and the top of Recent, and a filter that would hide it
   * gains its project, machine or Space as chips, the machine as `filterMachineKey` (`local` while
   * the list shows one computer; `machineId` when absent).
   */
  noteNewSession: (repoKey: string, machineId: string, spaceKey: string | null, filterMachineKey?: string) => void;
  /** Updates Recent and last computer without changing the active Space or widening filters (Q4850 keep-space). */
  rememberNewSessionKeepSpace: (repoKey: string, machineId: string) => void;
};

export const useUnifiedListStore = create<UnifiedListState>((set, get) => {
  const save = (): void => {
    const { filter, toggledShelves, foldedGroups, lastMachines, recentRepos, unfoldedCoordinators, olderShownCoordinators } =
      get();
    void AsyncStorage.setItem(
      UNIFIED_SAVED_STATE_KEY,
      serializeUnifiedSaved({
        filter,
        toggledShelves,
        foldedGroups,
        lastMachines,
        recentRepos,
        unfoldedCoordinators,
        olderShownCoordinators,
      }),
    );
  };
  const flip = (list: string[], key: string): string[] =>
    list.includes(key) ? list.filter((entry) => entry !== key) : [...list, key];
  return {
    filter: EMPTY_UNIFIED_FILTER,
    toggledShelves: [],
    foldedGroups: [],
    lastMachines: {},
    recentRepos: [],
    unfoldedCoordinators: [],
    olderShownCoordinators: [],
    hydrated: false,
    ready: false,
    hydrate: () => {
      void get().hydrateAsync();
    },
    hydrateAsync: async () => {
      if (get().hydrated) return;
      set({ hydrated: true });
      const raw = await readStartupKey(UNIFIED_SAVED_STATE_KEY);
      const saved = parseUnifiedSaved(raw);
      set((state) => ({
        filter: { ...saved.filter, query: state.filter.query ?? '' },
        toggledShelves: saved.toggledShelves,
        foldedGroups: saved.foldedGroups,
        lastMachines: saved.lastMachines,
        recentRepos: saved.recentRepos,
        unfoldedCoordinators: saved.unfoldedCoordinators,
        olderShownCoordinators: saved.olderShownCoordinators,
        ready: true,
      }));
    },
    setFilter: (filter) => {
      set((state) => ({ filter: { ...filter, query: state.filter.query ?? '' } }));
      save();
    },
    setQuery: (query) => set((state) => ({ filter: { ...state.filter, query } })),
    toggleShelf: (key) => {
      set((state) => ({ toggledShelves: flip(state.toggledShelves, key) }));
      save();
    },
    openDrafts: () => {
      if (!get().toggledShelves.includes('drafts')) return;
      set((state) => ({ toggledShelves: state.toggledShelves.filter((key) => key !== 'drafts') }));
      save();
    },
    toggleGroup: (repoKey) => {
      set((state) => ({ foldedGroups: flip(state.foldedGroups, repoKey) }));
      save();
    },
    toggleCoordinator: (key) => {
      set((state) => ({ unfoldedCoordinators: flip(state.unfoldedCoordinators, key) }));
      save();
    },
    toggleOlderThreads: (key) => {
      set((state) => ({ olderShownCoordinators: flip(state.olderShownCoordinators, key) }));
      save();
    },
    revealThread: ({ ancestors, shelfKey, groupKey, filter }) => {
      const state = get();
      const unfold = ancestors.filter((key) => !state.unfoldedCoordinators.includes(key));
      const openGroup = groupKey !== null && state.foldedGroups.includes(groupKey);
      if (unfold.length === 0 && shelfKey === null && !openGroup && filter === null) return;
      set({
        unfoldedCoordinators: [...state.unfoldedCoordinators, ...unfold],
        toggledShelves: shelfKey === null ? state.toggledShelves : flip(state.toggledShelves, shelfKey),
        foldedGroups: openGroup ? state.foldedGroups.filter((key) => key !== groupKey) : state.foldedGroups,
        filter: filter ?? state.filter,
      });
      save();
    },
    noteLastMachine: (repoKey, machineId) => {
      set((state) => ({ lastMachines: { ...state.lastMachines, [repoKey]: machineId } }));
      save();
    },
    noteNewSession: (repoKey, machineId, spaceKey, filterMachineKey = machineId) => {
      set((state) => ({
        ...rememberNewSession(state, repoKey, machineId),
        filter: widenFilterForNewSession(state.filter, repoKey, filterMachineKey, spaceKey),
      }));
      save();
    },
    rememberNewSessionKeepSpace: (repoKey, machineId) => {
      set((state) => rememberNewSession(state, repoKey, machineId));
      save();
    },
  };
});

/**
 * Whether a shelf is open: Drafts and Pinned (which has a heading only while Group sessions by tags is on) start open,
 * the others folded.
 */
export function shelfOpen(shelf: UnifiedShelf, toggled: readonly string[], repoKey: string | null = null): boolean {
  const key = repoKey === null ? shelf : `${repoKey}|${shelf}`;
  return toggled.includes(key) !== (shelf === 'drafts' || shelf === 'pinned');
}

/** How long after its start a session is revealed as a new one (the desktop's `NEW_SESSION_WINDOW`). */
const STARTED_WINDOW_MS = 30_000;
let started: { key: string; at: number } | null = null;

/** A session was just started on this phone (`attachSessionKey`). */
export function noteStarted(sessionKey: string): void {
  started = { key: sessionKey, at: Date.now() };
}

/** Whether a session was just started on this phone, so its project joins the filter (`joiningFilter`). */
export function startedJustNow(sessionKey: string): boolean {
  return started !== null && started.key === sessionKey && Date.now() - started.at < STARTED_WINDOW_MS;
}
