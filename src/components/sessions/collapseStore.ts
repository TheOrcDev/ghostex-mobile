/**
 * Drawer disclosure state.
 * Matching the desktop gpui sidebar request: on first start EVERYTHING
 * (collections, projects, named groups) is collapsed, so the store tracks
 * EXPANDED sets — absence means collapsed. Projects, collections, and named
 * groups are persisted per machine (AsyncStorage, v2 key); the in-project
 * Browser / Pinned / Sessions kind disclosures keep desktop semantics (default
 * expanded, presence = collapsed). A saved `collapsedSessionLists` entry from
 * the retired 6-row "Show more" collapse is ignored.
 * Machine-section collapse stays in-memory only.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { readStartupKey } from '../../app/startupStorage';

import type { SessionRevealPlan } from '../../contract/draftArrivals';

const DISCLOSURE_STORAGE_KEY = 'drawer.disclosure.v2';

type PersistedMachineDisclosure = {
  expandedProjects: string[];
  expandedCollections: string[];
  expandedGroups: string[];
  /** Collapsed in-project Browser/Pinned/Sessions labels (default expanded). */
  collapsedSessionKinds?: string[];
  /** Coordinators whose older threads are listed (default tucked away). */
  expandedCoordinatorOlder?: string[];
  /** Projects whose folder rows are unfolded under the header (default folded; components/sessions/ProjectFolders.tsx). */
  expandedProjectFolders?: string[];
};

type PersistedDisclosure = Record<string, PersistedMachineDisclosure>;

function toggled(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((entry) => entry !== key) : [...list, key];
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

type CollapseState = {
  hydrated: boolean;
  /** Persisted per machine: expanded PROJECT_HEADER projectKeys. */
  expandedProjectsByMachine: Record<string, string[]>;
  /** Persisted per machine: expanded COLLECTION_HEADER collectionIds. */
  expandedCollectionsByMachine: Record<string, string[]>;
  /** Persisted per machine: expanded named-group collapse keys. */
  expandedGroupsByMachine: Record<string, string[]>;
  /** Persisted per machine: collapsed in-project kind-disclosure keys. */
  collapsedSessionKindsByMachine: Record<string, string[]>;
  /**
   * In memory per machine: coordinators (coordinatorRowKey) the user unfolded during this run.
   * Every coordinator starts folded on each launch and when a computer connects (the user's
   * 2026-11-20 decision in gx-core `SidebarCollapseState::expanded_coordinators`).
   */
  expandedCoordinatorsByMachine: Record<string, string[]>;
  /**
   * Persisted per machine: coordinators whose older threads (idle two hours) the user listed with
   * their "N older threads" row (coordinatorTree.ts, the user's 2026-10-07 decision in gx-chat-core).
   */
  expandedCoordinatorOlderByMachine: Record<string, string[]>;
  /** Persisted per machine: projects (projectKey) whose folder rows the folder chip unfolded. */
  expandedProjectFoldersByMachine: Record<string, string[]>;
  /** In-memory per project: Parked always starts collapsed after an app restart. */
  expandedParkedSessionKeysByMachine: Record<string, string[]>;
  /** Drafts starts collapsed on every app launch, like Parked. */
  expandedDraftSessionKeysByMachine: Record<string, string[]>;
  /** In-memory: collapsed machine section ids (multi-machine drawer). */
  collapsedMachineIds: string[];

  hydrate: () => Promise<void>;
  toggleProject: (machineId: string, projectKey: string) => void;
  toggleCollection: (machineId: string, collectionId: string) => void;
  toggleGroup: (machineId: string, groupCollapseKey: string) => void;
  toggleSessionKind: (machineId: string, kindCollapseKey: string) => void;
  toggleCoordinator: (machineId: string, coordinatorKey: string) => void;
  toggleCoordinatorOlder: (machineId: string, coordinatorKey: string) => void;
  /** The project header's folder chip: folds or unfolds the project's folder rows. */
  toggleProjectFolders: (machineId: string, projectKey: string) => void;
  /** The folder chip on a closed project: opens the project with its folder rows unfolded. */
  openProjectFolders: (machineId: string, projectKey: string) => void;
  toggleMachine: (machineId: string) => void;
  /**
   * Opens a project and its Drafts heading for a session that just arrived in Drafts
   * (CDXC:Drafts 2026-11-02 in gx-core sidebar_view/draft_arrivals.rs).
   */
  openDrafts: (machineId: string, projectKey: string) => void;
  /**
   * Opens what hides a session the phone just opened: its collection, project, session group and
   * heading, leaving everything else as it is (CDXC:Sidebar 2026-11-14 in contract/draftArrivals.ts).
   */
  openSession: (machineId: string, plan: SessionRevealPlan) => void;
  /** Projects-section bulk disclosure (desktop Collapse All / Expand). */
  collapseAllProjects: (machineId: string) => void;
  expandAllProjects: (machineId: string, projectKeys: string[], collectionIds: string[]) => void;
};

export const useCollapseStore = create<CollapseState>()((set, get) => {
  const persist = (): void => {
    const {
      expandedProjectsByMachine,
      expandedCollectionsByMachine,
      expandedGroupsByMachine,
      collapsedSessionKindsByMachine,
      expandedCoordinatorOlderByMachine,
      expandedProjectFoldersByMachine,
    } = get();
    const persisted: PersistedDisclosure = {};
    const machineIds = new Set([
      ...Object.keys(expandedProjectsByMachine),
      ...Object.keys(expandedCollectionsByMachine),
      ...Object.keys(expandedGroupsByMachine),
      ...Object.keys(collapsedSessionKindsByMachine),
      ...Object.keys(expandedCoordinatorOlderByMachine),
      ...Object.keys(expandedProjectFoldersByMachine),
    ]);
    for (const machineId of machineIds) {
      persisted[machineId] = {
        expandedProjects: expandedProjectsByMachine[machineId] ?? [],
        expandedCollections: expandedCollectionsByMachine[machineId] ?? [],
        expandedGroups: expandedGroupsByMachine[machineId] ?? [],
        collapsedSessionKinds: collapsedSessionKindsByMachine[machineId] ?? [],
        expandedCoordinatorOlder: expandedCoordinatorOlderByMachine[machineId] ?? [],
        expandedProjectFolders: expandedProjectFoldersByMachine[machineId] ?? [],
      };
    }
    void AsyncStorage.setItem(DISCLOSURE_STORAGE_KEY, JSON.stringify(persisted));
  };

  const toggleIn = (
    field:
      | 'expandedProjectsByMachine'
      | 'expandedCollectionsByMachine'
      | 'expandedGroupsByMachine'
      | 'collapsedSessionKindsByMachine'
      | 'expandedCoordinatorOlderByMachine'
      | 'expandedProjectFoldersByMachine',
    machineId: string,
    key: string,
  ): void => {
    const byMachine = get()[field];
    set({
      [field]: {
        ...byMachine,
        [machineId]: toggled(byMachine[machineId] ?? [], key),
      },
    } as Partial<CollapseState>);
    persist();
  };

  return {
    hydrated: false,
    expandedProjectsByMachine: {},
    expandedCollectionsByMachine: {},
    expandedGroupsByMachine: {},
    collapsedSessionKindsByMachine: {},
    expandedCoordinatorsByMachine: {},
    expandedCoordinatorOlderByMachine: {},
    expandedProjectFoldersByMachine: {},
    expandedParkedSessionKeysByMachine: {},
    expandedDraftSessionKeysByMachine: {},
    collapsedMachineIds: [],

    hydrate: async () => {
      if (get().hydrated) return;
      let expandedProjects: Record<string, string[]> = {};
      let expandedCollections: Record<string, string[]> = {};
      let expandedGroups: Record<string, string[]> = {};
      let collapsedSessionKinds: Record<string, string[]> = {};
      let expandedCoordinatorOlder: Record<string, string[]> = {};
      let expandedProjectFolders: Record<string, string[]> = {};
      try {
        const raw = await readStartupKey(DISCLOSURE_STORAGE_KEY);
        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw);
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            for (const [machineId, entry] of Object.entries(parsed)) {
              if (typeof entry !== 'object' || entry === null) continue;
              const record = entry as Partial<PersistedMachineDisclosure>;
              expandedProjects = {
                ...expandedProjects,
                [machineId]: stringArray(record.expandedProjects),
              };
              expandedCollections = {
                ...expandedCollections,
                [machineId]: stringArray(record.expandedCollections),
              };
              expandedGroups = { ...expandedGroups, [machineId]: stringArray(record.expandedGroups) };
              collapsedSessionKinds = {
                ...collapsedSessionKinds,
                [machineId]: stringArray(record.collapsedSessionKinds),
              };
              expandedCoordinatorOlder = {
                ...expandedCoordinatorOlder,
                [machineId]: stringArray(record.expandedCoordinatorOlder),
              };
              expandedProjectFolders = {
                ...expandedProjectFolders,
                [machineId]: stringArray(record.expandedProjectFolders),
              };
            }
          }
        }
      } catch {
        // Corrupt disclosure state falls back to everything collapsed.
      }
      set({
        hydrated: true,
        expandedProjectsByMachine: expandedProjects,
        expandedCollectionsByMachine: expandedCollections,
        expandedGroupsByMachine: expandedGroups,
        collapsedSessionKindsByMachine: collapsedSessionKinds,
        expandedCoordinatorOlderByMachine: expandedCoordinatorOlder,
        expandedProjectFoldersByMachine: expandedProjectFolders,
      });
    },

    toggleProject: (machineId, projectKey) => toggleIn('expandedProjectsByMachine', machineId, projectKey),

    toggleCollection: (machineId, collectionId) => toggleIn('expandedCollectionsByMachine', machineId, collectionId),

    toggleGroup: (machineId, groupCollapseKey) => toggleIn('expandedGroupsByMachine', machineId, groupCollapseKey),

    toggleSessionKind: (machineId, kindCollapseKey) => {
      if (kindCollapseKey.endsWith('|drafts')) {
        const current = get().expandedDraftSessionKeysByMachine;
        set({
          expandedDraftSessionKeysByMachine: {
            ...current,
            [machineId]: toggled(current[machineId] ?? [], kindCollapseKey),
          },
        });
      } else if (/\|(parked|working|snoozed|autopilot)$/u.test(kindCollapseKey)) {
        // Working, Snoozed and Autopilot start folded like Parked (contract/grouping.ts `FOLDED_FIRST`), so they share its open list.
        const current = get().expandedParkedSessionKeysByMachine;
        set({
          expandedParkedSessionKeysByMachine: {
            ...current,
            [machineId]: toggled(current[machineId] ?? [], kindCollapseKey),
          },
        });
      } else {
        toggleIn('collapsedSessionKindsByMachine', machineId, kindCollapseKey);
      }
    },

    // In memory only: every coordinator starts folded on each launch, like Parked and Drafts.
    toggleCoordinator: (machineId, coordinatorKey) => {
      const current = get().expandedCoordinatorsByMachine;
      set({
        expandedCoordinatorsByMachine: {
          ...current,
          [machineId]: toggled(current[machineId] ?? [], coordinatorKey),
        },
      });
    },

    toggleCoordinatorOlder: (machineId, coordinatorKey) =>
      toggleIn('expandedCoordinatorOlderByMachine', machineId, coordinatorKey),

    toggleProjectFolders: (machineId, projectKey) => toggleIn('expandedProjectFoldersByMachine', machineId, projectKey),

    openProjectFolders: (machineId, projectKey) => {
      const { expandedProjectsByMachine: projects, expandedProjectFoldersByMachine: folders } = get();
      const projectOpen = (projects[machineId] ?? []).includes(projectKey);
      const foldersOpen = (folders[machineId] ?? []).includes(projectKey);
      if (projectOpen && foldersOpen) return;
      set({
        expandedProjectsByMachine: projectOpen
          ? projects
          : { ...projects, [machineId]: [...(projects[machineId] ?? []), projectKey] },
        expandedProjectFoldersByMachine: foldersOpen
          ? folders
          : { ...folders, [machineId]: [...(folders[machineId] ?? []), projectKey] },
      });
      persist();
    },

    openDrafts: (machineId, projectKey) => {
      const draftsKey = `${projectKey}|drafts`;
      const drafts = get().expandedDraftSessionKeysByMachine;
      const projects = get().expandedProjectsByMachine;
      const draftsOpen = (drafts[machineId] ?? []).includes(draftsKey);
      const projectOpen = (projects[machineId] ?? []).includes(projectKey);
      if (draftsOpen && projectOpen) return;
      set({
        expandedDraftSessionKeysByMachine: draftsOpen
          ? drafts
          : { ...drafts, [machineId]: [...(drafts[machineId] ?? []), draftsKey] },
        expandedProjectsByMachine: projectOpen
          ? projects
          : { ...projects, [machineId]: [...(projects[machineId] ?? []), projectKey] },
      });
      if (!projectOpen) persist();
    },

    openSession: (machineId, plan) => {
      const state = get();
      const opened = (list: readonly string[] | undefined, key: string | null): string[] | null =>
        key === null || (list ?? []).includes(key) ? null : [...(list ?? []), key];
      const update: Partial<CollapseState> = {};
      let persisted = false;
      const project = opened(state.expandedProjectsByMachine[machineId], plan.projectKey);
      if (project !== null) {
        update.expandedProjectsByMachine = { ...state.expandedProjectsByMachine, [machineId]: project };
        persisted = true;
      }
      const collection = opened(state.expandedCollectionsByMachine[machineId], plan.collectionId);
      if (collection !== null) {
        update.expandedCollectionsByMachine = { ...state.expandedCollectionsByMachine, [machineId]: collection };
        persisted = true;
      }
      const group = opened(state.expandedGroupsByMachine[machineId], plan.groupCollapseKey);
      if (group !== null) {
        update.expandedGroupsByMachine = { ...state.expandedGroupsByMachine, [machineId]: group };
        persisted = true;
      }
      // The heading, with the same three lists `toggleSessionKind` keeps.
      const kind = plan.kindCollapseKey;
      if (kind.endsWith('|drafts')) {
        const drafts = opened(state.expandedDraftSessionKeysByMachine[machineId], kind);
        if (drafts !== null)
          update.expandedDraftSessionKeysByMachine = { ...state.expandedDraftSessionKeysByMachine, [machineId]: drafts };
      } else if (/\|(parked|working|snoozed|autopilot)$/u.test(kind)) {
        const folded = opened(state.expandedParkedSessionKeysByMachine[machineId], kind);
        if (folded !== null)
          update.expandedParkedSessionKeysByMachine = { ...state.expandedParkedSessionKeysByMachine, [machineId]: folded };
      } else if ((state.collapsedSessionKindsByMachine[machineId] ?? []).includes(kind)) {
        update.collapsedSessionKindsByMachine = {
          ...state.collapsedSessionKindsByMachine,
          [machineId]: (state.collapsedSessionKindsByMachine[machineId] ?? []).filter((key) => key !== kind),
        };
        persisted = true;
      }
      if (Object.keys(update).length === 0) return;
      set(update);
      if (persisted) persist();
    },

    toggleMachine: (machineId) => {
      set({ collapsedMachineIds: toggled(get().collapsedMachineIds, machineId) });
    },

    collapseAllProjects: (machineId) => {
      set({
        expandedProjectsByMachine: { ...get().expandedProjectsByMachine, [machineId]: [] },
        expandedCollectionsByMachine: { ...get().expandedCollectionsByMachine, [machineId]: [] },
      });
      persist();
    },

    expandAllProjects: (machineId, projectKeys, collectionIds) => {
      set({
        expandedProjectsByMachine: {
          ...get().expandedProjectsByMachine,
          [machineId]: [...projectKeys],
        },
        expandedCollectionsByMachine: {
          ...get().expandedCollectionsByMachine,
          [machineId]: [...collectionIds],
        },
      });
      persist();
    },
  };
});
