/**
 * The session list drawn as the desktop's Unified sidebar: every computer's sessions in one list
 * (contract/unified/), with its header (the search field, the filter, Add project; New session is in
 * the screen's title row), its cards, project groups and shelves, its swipe buttons, and the menus
 * they open.
 *
 * CDXC:Sidebar 2026-11-12 DECISION:
 * User: "I want my phone sessions list to be just kind my macbook sessions list exactly pls add all the settings and stuff we need and add sync for this please". Unified or Project, Group by project, the Moving section, parking, Pinned order and the project groups' order follow the synced Sidebar organization (settingsSync/sidebarOrganization.ts), as on the computers, and a change on the phone syncs to them. Supersedes Q933 (the phone picked its own layout). Q934 stands: Unified lists every computer's sessions together, and its filter narrows by computer, Space and project. The swipe buttons still come from the selected computer (a look, kept per computer).
 *
 * The session wall (`wall`, the iPhone Duo's inner display with tiles chosen): each run of cards and shelf rows is
 * drawn as rows of tiles (`screens/wall/`) in the list's order, its group and shelf headers keeping their place; a
 * tile's badge is its card's status, a tap and a long press do what the card's do.
 *
 * With Group sessions by tags on (contract/unified/sessionGroups.ts) the cards stand in status and tag groups across
 * every project, each under a header of the same stream (between the wall's runs of tiles too), with Drafts and Pinned
 * above them and Snoozed and Parked below, and no Moving section; Group by project then puts project headings inside
 * the groups. The view itself is built as before, so the reveal, the clocks, the icons and the triage read every
 * session whatever group it stands in.
 */

import { useEffect, useMemo, useReducer, useRef, useState, type ReactElement } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View, type FlatListProps, type ViewInstance } from 'react-native';

import { projectHeaderOf, projectKeyForSession, type ActionTarget, type SessionItem } from '../../contract/grouping';
import {
  NO_SUMMARY_CAPABILITIES,
  type GhostexMobileSummary,
  type GhostexSession,
} from '../../contract/mobileSummary';
import {
  admittingFilter,
  EMPTY_UNIFIED_FILTER,
  isUnifiedFilterEmpty,
  type UnifiedFilter,
  type UnifiedRow,
  type UnifiedShelf,
  type UnifiedStatus,
} from '../../contract/unified/build';
import { joiningFilter, unifiedProjectChoices, type UnifiedProjectChoice } from '../../contract/unified/choices';
import { toggleUnifiedFilter, unifiedFilterLabel, unifiedFilterMenu } from '../../contract/unified/filterMenu';
import {
  closableProjects,
  repoIcons,
  unifiedListOf,
  unifiedMachineInput,
  type UnifiedComputer,
} from '../../contract/unified/fromSummary';
import {
  groupedUnifiedSettings,
  groupUnifiedBySessionTags,
  sessionGroupInputsKey,
  sessionGroupInputsOf,
  type SessionGroupHeader as GroupHeader,
} from '../../contract/unified/sessionGroups';
import { useSidebarOrganization } from '../../settingsSync/sidebarOrganization';
import { useOpenUnifiedDraftsOnArrival } from '../../components/sessions/useDraftArrivals';
import { groupUnifiedList, moveUnifiedProject, unifiedGroupCount, type UnifiedGroup } from '../../contract/unified/grouping';
import { setSidebarSetting } from '../../settingsSync/settingsSync';
import { unifiedSwipeActions } from '../../contract/unified/strip';
import { pickSnoozeEnd } from '../../components/common/dialog/pickSnoozeEnd';
import { CUSTOM_SNOOZE_LABEL, SNOOZE_CHOICES, snoozeEnd } from '../../contract/unified/snooze';
import { chatMachineLink } from '../../chat/rust/machine-link';
import { prefetchCoordinatorDetails } from '../../coordinators/coordinatorCache';
import ContextMenu, { type ContextMenuItem, type MenuAnchor } from '../../components/sessions/ContextMenu';
import { ds, inkStyleSheets, inkWash, SessionListToggleRow, sidebarInk, useSidebarInk } from '../../components/sessions/rows';
import { lastInteractionLabel } from '../../components/sessions/sessionStatus';
import { FilterGlyph, FolderPlusGlyph, AlarmGlyph } from '../../components/sessions/unified/glyphs';
import { PlusGlyph } from '../../components/sessions/icons';
import {
  CARD_HAT_ANCHOR,
  ONE_LINE_CARD_HAT_ANCHOR,
  SLIM_HAT_ANCHOR,
  StatusSlot,
  statusLook,
  UnifiedCard,
  UnifiedGroupHeader,
  UnifiedShelfHeader,
  UnifiedSlimRow,
} from '../../components/sessions/unified/UnifiedCard';
import { SessionGroupHeader, SessionGroupProjectHeading } from '../../components/sessions/unified/groupHeaders';
import SessionRow, { treeAnchorBelowRow } from '../../components/sessions/SessionRow';
import type { WorkChipActions } from '../../components/sessions/WorkChips';
import { CoordinatorFold } from '../../components/sessions/CoordinatorFold';
import { showsFoldedStatus, UnifiedCrewCount, UnifiedFoldedStatus } from '../../components/sessions/unified/crew';
import { sessionLinksDisplay } from '../../chat/native/sessionLinks';
import { SessionCopy } from '../../copy';
import { NoticeCard } from '../../components/common/NoticeCard';
import { staysUnderCoordinator, type RowNesting } from '../../contract/coordinatorTree';
import { ancestorsOf, drawnLines, rowsInTree } from '../../contract/unified/tree';
import { useInventoryStore, type MachineInventory } from '../../inventory/store';
import { agentMenuNotice, type NewSessionNotice } from './new-session-button';
import { machineDisplayLabel, type MachineRecord } from '../../machines/store';
import { attachSessionKey } from '../../terminal/sessions';
import { entryDanger, entryLabel, useSessionMenuLayout } from '../../session-menu/layout';
import type { SidebarAppearance } from '../../theme/sidebarAppearance';
import { resolveWorkspaceId } from '../../workspaces/workspaceFilter';
import { tileRunsOf } from '../wall/layout';
import { sessionTarget, type PreviewTarget } from '../wall/previews';
import { UnifiedSessionTile } from '../wall/SessionTile';
import WallTileRow from '../wall/WallTileRow';
import { lifecycleSessionAction, parkSessionAction, type BulkSessionAction, type Overlay } from './session-actions';
import { shelfOpen, startedJustNow, useUnifiedListStore } from './unified-list-store';
import { unifiedPinnedPeersOf } from './pinned-move';
import { useSettingsStore } from '../../settings/store';
import { useWasmMaskedText } from '../../broadcast/wasmMask';

export { shelfOpen, useUnifiedListStore };

const SNOOZE_TIMEOUT_MS = 15_000;

/**
 * Snooze (a wake time) or Unsnooze (`null`) through gxserver, as the desktop's does
 * (gx-core sidebar_actions/snooze.rs): gxserver owns the wake time and refuses one in the past,
 * and an accepted snooze is followed by an ordinary sleep. The row moves on the tap and goes back
 * when gxserver refuses.
 *
 * CDXC:Sessions 2026-12-24 DECISION: User, on the page "What else can feel instant", picked "Pin, park or snooze": it shows at once, and a refusal puts the row back and says why. The phone matches the desktop (gx-core sidebar_actions/press.rs).
 */
export function makeSnoozeSession(deps: {
  runBulkSessionActions: (target: MachineRecord, actions: readonly BulkSessionAction[]) => Promise<void>;
  refreshMachine: (target: MachineRecord) => Promise<void>;
  setTransientStatus: (message: string | null) => void;
}) {
  return async (target: MachineRecord, session: GhostexSession, wakeAt: Date | null): Promise<void> => {
    const params = { projectId: session.projectId, sessionId: session.sessionId };
    const patch = { snoozedUntil: wakeAt?.toISOString() };
    const mutationIds = useInventoryStore
      .getState()
      .beginOptimisticMutations(target.id, [
        { kind: 'sessionPatch', sessionId: session.sessionId, patch, confirmPatch: patch },
      ])
      .filter((id) => id !== null);
    const answer = await chatMachineLink(target).rpc(
      wakeAt === null ? 'unsnoozeSession' : 'snoozeSession',
      wakeAt === null ? params : { ...params, snoozedUntil: wakeAt.toISOString() },
      SNOOZE_TIMEOUT_MS,
    );
    if (answer.error !== null) {
      useInventoryStore.getState().rollbackOptimisticMutations(target.id, mutationIds);
      deps.setTransientStatus(
        wakeAt === null
          ? `Couldn't unsnooze: ${answer.error.message}`
          : `Couldn't snooze: ${answer.error.message}. The session may be working or waiting on you.`,
      );
      return;
    }
    useInventoryStore.getState().commitOptimisticMutations(target.id, mutationIds);
    // A snoozed Native chat is not put to sleep: Ghostex stops its idle agent by itself (CDXC:SessionSleep 2026-11-27 in sidebar-menus.ts `canSleep`).
    if (wakeAt !== null && session.nonCliMode !== true) {
      await deps.runBulkSessionActions(target, [lifecycleSessionAction(session, true)]);
    } else await deps.refreshMachine(target);
  };
}

type UnifiedListItem =
  | { kind: 'group'; key: string; repoKey: string; label: string; count: number; open: boolean; urgent: UnifiedStatus | null }
  /** Group sessions by tags: a group's header, and a project's heading inside a group (neither folds). */
  | { kind: 'statusGroup'; key: string; header: GroupHeader }
  | { kind: 'groupProject'; key: string; repoKey: string; label: string; count: number }
  | { kind: 'shelf'; key: string; shelf: UnifiedShelf; repoKey: string | null; count: number; open: boolean }
  | { kind: 'card'; key: string; row: UnifiedRow<GhostexSession>; inGroup?: boolean }
  | { kind: 'slim'; key: string; shelf: UnifiedShelf; row: UnifiedRow<GhostexSession> }
  /**
   * A thread drawn under its card (contract/unified/tree.ts `drawnLines`), as the project list's `SessionRow`: its own
   * item, so a card draws only itself. `anchor` is set on the first one, whose tree line rises to the card's hat.
   */
  | { kind: 'thread'; key: string; row: UnifiedRow<GhostexSession>; nesting: RowNesting; anchor?: number }
  /** A coordinator's older-threads row. */
  | {
      kind: 'older';
      key: string;
      coordinatorKey: string;
      label: string;
      nesting: RowNesting;
    }
  | { kind: 'gap'; key: string }
  | { kind: 'divider'; key: string }
  /** Nothing to show: no projects, no sessions yet, or a search or filter that leaves nothing (each its own card). */
  | { kind: 'empty'; key: string; state: UnifiedEmptyState }
  | { kind: 'tiles'; key: string; rows: UnifiedRow<GhostexSession>[] };

type UnifiedEmptyState =
  | { kind: 'noProjects' }
  | { kind: 'noSessions'; computer: string | null }
  | { kind: 'noSearchMatch'; query: string }
  | { kind: 'noFilterMatch' };

/** The items the session wall draws as tiles: every session the list shows, a card's drawn threads too. */
type TileItem = Extract<UnifiedListItem, { kind: 'card' | 'slim' | 'thread' }>;

/** The most urgent status among rows and every thread under them, which a folded project header shows (desktop groups.rs `most_urgent`). */
function mostUrgent(rows: UnifiedRow<GhostexSession>[]): UnifiedStatus | null {
  // A worker's status is already only its red dot (build.ts `unifiedRowStatus`).
  const statuses = new Set(rows.flatMap((row) => rowsInTree(row).map((inTree) => inTree.status)));
  return (['Approval', 'Question', 'Failed', 'Done', 'Working'] as const).find((status) => statuses.has(status)) ?? null;
}

export type UnifiedListDeps = {
  machines: MachineRecord[];
  selectedMachine: MachineRecord | null;
  inventoriesByMachineId: Record<string, MachineInventory>;
  selectedWorkspaceIdByMachine: Record<string, string>;
  selectedSessionKey: string | null;
  sidebarBackground: string;
  /** Whether the Sessions screen is in front; its clock stops behind another screen. */
  focused: boolean;
  setOverlay: (overlay: Overlay) => void;
  /** Opens Ask Ghostex AI's long-press menu (New Chat, Earlier Chats, Change Agent, then `more` session options). */
  openChiefMenu?: (target: MachineRecord, session: GhostexSession, more: () => void) => void;
  attach: (target: MachineRecord, session: GhostexSession) => Promise<void>;
  runBulkSessionActions: (target: MachineRecord, actions: readonly BulkSessionAction[]) => Promise<void>;
  snoozeSession: (target: MachineRecord, session: GhostexSession, wakeAt: Date | null) => Promise<void>;
  /** Parks a computer's project in Recent Projects (`closeProject` in ./use-sessions-screen-actions.ts). */
  closeProject: (target: MachineRecord, projectId: string) => Promise<void>;
  openAddProject: (machineId: string) => void;
  /** The screen's New session (its title row's "+"), for the empty list's card. */
  openNewSession?: () => void;
  /** The screen's toast. */
  notify: (notice: NewSessionNotice) => void;
  /** What a thread row's chips do (its links line, a merged PR's Clean up / Keep), as the Project list wires them. */
  workChipActions: (target: MachineRecord | null, session: GhostexSession) => WorkChipActions | undefined;
  /** The session wall: tiles this many side by side, drawn in `appearance`; absent or null, the list's cards. */
  wall?: { columns: number; appearance: SidebarAppearance } | null;
};

/** A session's row as the long-press menu and the Project list know it (sidebar extensions' session items too). */
export function sessionItemOf(machineId: string, session: GhostexSession, summary: GhostexMobileSummary | null): SessionItem {
  const project = summary?.projects.find((entry) => entry.projectId === session.projectId);
  const projectKey = projectKeyForSession(session);
  return {
    type: 'SESSION',
    key: `session:${projectKey}:${session.sessionId}`,
    machineId,
    projectKey,
    projectId: session.projectId,
    groupId: session.groupId,
    projectTitle: project?.name ?? session.projectName,
    projectPath: project?.path ?? session.projectPath,
    session,
    capabilities: summary?.capabilities ?? NO_SUMMARY_CAPABILITIES,
  };
}

/** Counts working time each second, otherwise ages each half minute, only while the Unified list is in front. */
function useListClock(running: boolean, ticking: boolean): number {
  const [, wake] = useReducer((tick: number) => tick + 1, 0);
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(wake, ticking ? 1_000 : 30_000);
    return () => clearInterval(timer);
  }, [running, ticking]);
  return Date.now();
}

export function useUnifiedList(deps: UnifiedListDeps) {
  const {
    machines,
    selectedMachine,
    inventoriesByMachineId,
    selectedWorkspaceIdByMachine,
    selectedSessionKey,
    sidebarBackground,
    focused,
    setOverlay,
    openChiefMenu,
    attach,
    runBulkSessionActions,
    snoozeSession,
    closeProject,
    openAddProject,
    openNewSession,
    notify,
    workChipActions,
    wall = null,
  } = deps;
  const selectedSummary = selectedMachine === null ? null : (inventoriesByMachineId[selectedMachine.id]?.summary ?? null);
  // The synced Sidebar organization, laid over each computer's summary (settingsSync/sidebarOrganization.ts).
  const organization = useSidebarOrganization(selectedSummary);
  const on = organization.sidebarView === 'unified';
  const grouping = organization.groupSessionsByTags;
  const unifiedSettings = useMemo(
    () =>
      groupedUnifiedSettings(
        {
          workingSection: organization.unifiedWorkingSection,
          parking: organization.enableSessionParking,
          pinnedOrder: organization.pinnedSessionOrder,
          sessionOrder: organization.unifiedSessionOrder,
        },
        grouping,
      ),
    [
      organization.unifiedWorkingSection,
      organization.enableSessionParking,
      organization.pinnedSessionOrder,
      organization.unifiedSessionOrder,
      grouping,
    ],
  );
  const ink = useSidebarInk();
  const styles = unifiedListStyles(ink);
  const sessionMenuLayout = useSessionMenuLayout();
  const filter = useUnifiedListStore((state) => state.filter);
  const setFilter = useUnifiedListStore((state) => state.setFilter);
  const toggledShelves = useUnifiedListStore((state) => state.toggledShelves);
  const toggleShelf = useUnifiedListStore((state) => state.toggleShelf);
  const foldedGroups = useUnifiedListStore((state) => state.foldedGroups);
  const toggleGroup = useUnifiedListStore((state) => state.toggleGroup);
  const lastMachines = useUnifiedListStore((state) => state.lastMachines);
  const recentRepos = useUnifiedListStore((state) => state.recentRepos);
  const unfoldedCoordinators = useUnifiedListStore((state) => state.unfoldedCoordinators);
  const olderShownCoordinators = useUnifiedListStore((state) => state.olderShownCoordinators);
  const toggleCoordinator = useUnifiedListStore((state) => state.toggleCoordinator);
  const toggleOlderThreads = useUnifiedListStore((state) => state.toggleOlderThreads);
  const folds = useMemo(
    () => ({ unfolded: unfoldedCoordinators, olderShown: olderShownCoordinators }),
    [unfoldedCoordinators, olderShownCoordinators],
  );
  const setQuery = useUnifiedListStore((state) => state.setQuery);
  useEffect(() => useUnifiedListStore.getState().hydrate(), []);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  /** What a filter row's "+" opens once the filter menu has gone (iOS presents one modal at a time). */
  const afterFilterMenu = useRef<(() => void) | null>(null);
  /**
   * The project whose header's long-press menu is open. `moves` is a project group's header, which can move; a heading
   * inside a status group keeps the place its group gives it, so its menu has Close Project alone. `close` is the
   * project Close Project closes, null for none, held from the opening: the list can change under the open menu (a
   * computer drops out, another one is selected), and the second tap must close the copy the first one asked about.
   */
  const [groupMenuFor, setGroupMenuFor] = useState<{
    repoKey: string;
    label: string;
    moves: boolean;
    close: ActionTarget | null;
  } | null>(null);
  const [snoozeFor, setSnoozeFor] = useState<{ machine: MachineRecord; session: GhostexSession; anchor: MenuAnchor } | null>(
    null,
  );

  const computers = useMemo((): UnifiedComputer[] => {
    if (!on) return [];
    const list: UnifiedComputer[] = [];
    for (const machine of machines) {
      const inventory = inventoriesByMachineId[machine.id];
      const summary = inventory?.summary ?? null;
      if (summary === null) continue;
      // CDXC:Sidebar 2026-11-05 DECISION: a computer that is not connected gives no cards, filter
      // choices or counts until it answers again, as on the desktop (gx-core
      // unified_sidebar/machines.rs `unified_shows_machine`): "the sessions from the other machine
      // still show in sidebar when that machine goes disconnected".
      if ((inventory?.lastError ?? null) !== null) continue;
      list.push({
        machineId: machine.id,
        label: machineDisplayLabel(machine),
        summary,
        workspaceId:
          summary.workspaces === null
            ? null
            : resolveWorkspaceId(summary.workspaces, selectedWorkspaceIdByMachine[machine.id]),
      });
    }
    return list;
  }, [on, machines, inventoriesByMachineId, selectedWorkspaceIdByMachine]);

  const [clockTicking, setClockTicking] = useState(false);
  const nowMs = useListClock(on && focused, clockTicking);
  // The open session, which is never tucked behind an older-threads row (contract/unified/tree.ts).
  const focusedSession = useMemo(() => {
    for (const computer of computers) {
      const session = computer.summary.sessions.find(
        (candidate) => attachSessionKey(computer.machineId, candidate.sessionId) === selectedSessionKey,
      );
      if (session !== undefined) return { machineId: computer.machineId, sessionId: session.sessionId };
    }
    return null;
  }, [computers, selectedSessionKey]);
  const view = useMemo(
    () => unifiedListOf(computers, unifiedSettings, filter, nowMs, folds, focusedSession),
    [computers, unifiedSettings, filter, nowMs, folds, focusedSession],
  );
  const quotaSubMinute = (row: UnifiedRow<GhostexSession>): boolean => {
    const state = row.session.quotaWaitState;
    const resetsAt = row.session.quotaResetsAt;
    if ((state !== 'blocked' && state !== 'waiting') || resetsAt === undefined || resetsAt.length === 0) return false;
    const deadline = Date.parse(resetsAt);
    if (Number.isNaN(deadline)) return false;
    const remaining = deadline - nowMs;
    // Stay on the 1s clock before crossing 60s so the 30s idle interval never stalls `2m -> 59s`.
    return remaining > 0 && remaining <= 95_000;
  };
  const working =
    view.working.some((row) => row.status === 'Working') ||
    view.active.some((row) => row.status === 'Working') ||
    [...view.drafts, ...view.pinned, ...view.active, ...view.working, ...view.snoozed, ...view.parked].some(
      (row) =>
        quotaSubMinute(row) ||
        drawnLines(row).some((line) => line.kind === 'thread' && (line.row.status === 'Working' || quotaSubMinute(line.row))),
    );
  /**
   * Opening a session brings it on screen, from the list, a coordinator's Workers sheet, a notification or a link, as
   * the desktop's reveal does (gx-core unified_sidebar/reveal.rs): the coordinators above it unfold, the shelf and
   * project group holding its card open, and a filter or search that leaves it out gives way (a session just started
   * here joins the filter instead). The open session is watched rather than each way in, and a reveal completes only
   * once the saved folds are read and every computer's list has answered, so a thread whose coordinator's computer answers later still nests and unfolds. Each time a
   * session is opened it is revealed once (again only when a computer that answers later gives it coordinators it did not have),
   * so folding its coordinator again afterwards sticks; a session in no list yet stays pending until it is. The open
   * session is listed rather than its coordinator's older threads (`focusedSession`).
   */
  /**
   * The open session (a new one each time the selection changes, also back to an earlier one) and, once it has been
   * revealed, the coordinators above it then (the desktop's `reveal_watch`); `null` until it is found in a list.
   */
  const activation = useRef<{ key: string | null; ancestors: string | null }>({ key: null, ancestors: null });
  const storeReady = useUnifiedListStore((state) => state.ready);
  const inventoriesReady = useMemo(
    () =>
      machines
        .filter((machine) => machine.disabled !== true)
        .every((machine) => inventoriesByMachineId[machine.id]?.hasLoaded === true),
    [machines, inventoriesByMachineId],
  );
  useEffect(() => {
    // Every change of the open session is a new activation, even back to one revealed before.
    if (activation.current.key !== selectedSessionKey) activation.current = { key: selectedSessionKey, ancestors: null };
    if (!on || selectedSessionKey === null || !storeReady || !inventoriesReady) return;
    const isOpen = (row: UnifiedRow<GhostexSession>) =>
      attachSessionKey(row.machine, row.session.sessionId) === selectedSessionKey;
    const findIn = (list: typeof view) => {
      for (const card of [...list.drafts, ...list.pinned, ...list.active, ...list.working, ...list.snoozed, ...list.parked]) {
        const row = rowsInTree(card).find(isOpen);
        if (row !== undefined) return { card, row };
      }
      return null;
    };
    const narrowed = !isUnifiedFilterEmpty(view.filter) || (view.filter.query ?? '').trim().length > 0;
    // Left out by the filter or the search: found in the list with nothing filtering.
    const found =
      findIn(view) ??
      (narrowed
        ? findIn(unifiedListOf(computers, unifiedSettings, EMPTY_UNIFIED_FILTER, nowMs, folds, focusedSession))
        : null);
    // Not in any list yet (a session opened before its computer's next answer): stays pending.
    if (found === null) return;
    const { card, row } = found;
    const ancestors = ancestorsOf(card, row.id) ?? [];
    const chain = ancestors.join('\n');
    const revealedWith = activation.current.ancestors;
    if (revealedWith !== null) {
      // Revealed in this activation already: again only when it now has coordinators it did not have (one on a
      // computer that answered later), so a fold the user makes afterwards sticks.
      if (revealedWith === chain) return;
      activation.current = { key: selectedSessionKey, ancestors: chain };
      if (ancestors.length === 0) return;
    }
    activation.current = { key: selectedSessionKey, ancestors: chain };
    const shelf = card.shelf;
    // With the status groups the project headings neither fold nor hold shelves, and Pinned has a fold of its own.
    const inGroup = layout.groupByProject && !grouping && shelf !== 'drafts';
    const repoKey = inGroup ? card.repo.key : null;
    const foldsShelf =
      shelf === 'working' ||
      shelf === 'snoozed' ||
      shelf === 'parked' ||
      shelf === 'drafts' ||
      (grouping && shelf === 'pinned');
    useUnifiedListStore.getState().revealThread({
      ancestors,
      shelfKey:
        foldsShelf && !shelfOpen(shelf, toggledShelves, repoKey) ? (repoKey === null ? shelf : `${repoKey}|${shelf}`) : null,
      groupKey: inGroup ? card.repo.key : null,
      // Every revealed row is let through: a search can keep its coordinator for a sibling and still hide it.
      // A session just started here joins the picks instead, and leaves the search as it is.
      filter: startedJustNow(selectedSessionKey) ? joiningFilter(view.filter, row) : admittingFilter(view.filter, row),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, selectedSessionKey, view, storeReady, inventoriesReady]);
  const liveUnifiedDrafts = useMemo(
    () =>
      view.drafts.filter((row) => {
        const inv = inventoriesByMachineId[row.machine];
        return inv !== undefined && inv.hasLoaded && !inv.fromCache;
      }),
    [view.drafts, inventoriesByMachineId],
  );
  const anyLiveComputer = computers.some((computer) => {
    const inv = inventoriesByMachineId[computer.machineId];
    return inv !== undefined && inv.hasLoaded && !inv.fromCache;
  });
  useOpenUnifiedDraftsOnArrival(liveUnifiedDrafts, on && anyLiveComputer);
  const layout = { groupByProject: organization.unifiedGroupByProject, projectOrder: organization.unifiedProjectOrder };
  const groups = useMemo(
    (): UnifiedGroup<GhostexSession>[] =>
      layout.groupByProject && !grouping ? groupUnifiedList(view, layout.projectOrder) : [],
    // `projectOrder` is a new array per summary read, so its content is the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, layout.groupByProject, grouping, layout.projectOrder.join('\n')],
  );
  const catalog = selectedSummary?.customSessionTags;
  // `projectOrder` and the tag list are new arrays per summary read; their content, in one lossless key, is what the
  // groups depend on.
  const inputsKey = sessionGroupInputsKey(layout.projectOrder, organization.sidebarSessionTagListItems);
  const groupByProject = layout.groupByProject;
  const sessionGroups = useMemo(() => {
    if (!grouping) return [];
    const { projectOrder, tagList } = sessionGroupInputsOf(inputsKey);
    return groupUnifiedBySessionTags(view, { tagList, catalog: catalog ?? null, projectOrder, groupByProject });
  }, [view, grouping, catalog, groupByProject, inputsKey]);
  const choices = useMemo((): UnifiedProjectChoice[] => {
    if (!on) return [];
    return unifiedProjectChoices(
      computers.map((computer) => {
        const { projects, sessions } = unifiedMachineInput(computer, false);
        const withSessions = new Set(sessions.filter((session) => !session.isBrowser).map((session) => session.projectId));
        const inv = inventoriesByMachineId[computer.machineId];
        return {
          machine: computer.machineId,
          label: computer.label,
          connected: inv !== undefined && inv.hasLoaded && !inv.fromCache && inv.lastError === null,
          projects: projects.map((project) => ({ ...project, hasSessions: withSessions.has(project.projectId) })),
        };
      }),
      lastMachines,
      recentRepos,
      selectedMachine?.id ?? '',
      selectedMachine?.id ?? '',
    );
  }, [on, computers, inventoriesByMachineId, lastMachines, recentRepos, selectedMachine]);
  // Kept between draws: the list draws again with every tick of its clock, and this reads every computer's summary.
  const closable = useMemo(
    () => closableProjects(computers, selectedMachine?.id ?? null),
    [computers, selectedMachine],
  );
  useEffect(() => setClockTicking(working), [working]);

  const icons = useMemo(() => repoIcons(computers, selectedMachine?.id ?? null), [computers, selectedMachine]);

  // One-line cards: the first thread's tree line rises a shorter way to the hat (UnifiedCard `ONE_LINE_CARD_HAT_ANCHOR`).
  const oneLineCards = useSettingsStore((state) => state.settings.sessionsUnifiedOneLineCards);
  const items = useMemo((): UnifiedListItem[] => {
    const list: UnifiedListItem[] = [];
    // A card, then the threads drawn under it, each its own item (tiles on the wall).
    const pushCard = (item: Extract<UnifiedListItem, { kind: 'card' | 'slim' }>): void => {
      list.push(item);
      // The first thread's tree line rises to the card's hat; each later one to the row above it, one line or two.
      let anchor: number | undefined =
        item.kind === 'slim' ? SLIM_HAT_ANCHOR : oneLineCards ? ONE_LINE_CARD_HAT_ANCHOR : CARD_HAT_ANCHOR;
      for (const line of drawnLines(item.row)) {
        if (line.kind === 'thread') {
          list.push({ kind: 'thread', key: `thread:${line.row.id}`, row: line.row, nesting: line.nesting, anchor });
          const session = line.row.session.source!;
          const summary = inventoriesByMachineId[line.row.machine]?.summary ?? null;
          anchor = treeAnchorBelowRow(
            session,
            sessionLinksDisplay(summary?.sidebarSessionLinks),
            workChipActions(machines.find((machine) => machine.id === line.row.machine) ?? null, session) !== undefined,
            // The Unified list never folds worktrees into a project, so its rows draw no branch line.
            undefined,
            line.nesting.cleanupInBanner,
          );
        } else {
          if (line.coordinator.crew !== null && line.coordinator.crew.olderRow) {
            const crew = line.coordinator.crew;
            list.push({
              kind: 'older',
              key: `older:${crew.key}`,
              coordinatorKey: crew.key,
              label: SessionCopy.olderThreadsRow(crew.older, crew.finished, crew.olderShown, crew.olderAreSubworkers),
              nesting: line.nesting,
            });
          }
          // As the project list starts the rows after an older-threads row.
          anchor = undefined;
        }
      }
    };
    if (view.drafts.length > 0) {
      const open = shelfOpen('drafts', toggledShelves);
      list.push({ kind: 'shelf', key: 'shelf:drafts', shelf: 'drafts', repoKey: null, count: view.drafts.length, open });
      if (open) for (const row of view.drafts) pushCard({ kind: 'card', key: row.id, row });
      list.push({ kind: 'gap', key: 'gap:drafts' });
    }
    const pushShelf = (shelf: 'working' | 'snoozed' | 'parked', rows: UnifiedRow<GhostexSession>[], repoKey: string | null): void => {
      const open = shelfOpen(shelf, toggledShelves, repoKey);
      const scope = repoKey === null ? '' : `${repoKey}|`;
      list.push({ kind: 'shelf', key: `shelf:${scope}${shelf}`, shelf, repoKey, count: rows.length, open });
      if (!open) return;
      for (const row of rows) {
        pushCard(shelf === 'working' ? { kind: 'card', key: row.id, row, inGroup: repoKey !== null } : { kind: 'slim', key: row.id, shelf, row });
      }
    };
    if (grouping) {
      // Drafts and Pinned above the groups, Snoozed and Parked below, whatever Group by project says.
      if (view.pinned.length > 0) {
        const open = shelfOpen('pinned', toggledShelves);
        list.push({
          kind: 'shelf',
          key: 'shelf:pinned',
          shelf: 'pinned',
          repoKey: null,
          count: view.pinned.length,
          open,
        });
        if (open) for (const row of view.pinned) pushCard({ kind: 'card', key: row.id, row });
      }
      for (const group of sessionGroups) {
        if (group.header !== null)
          list.push({ kind: 'statusGroup', key: `status-group:${group.key}`, header: group.header });
        else list.push({ kind: 'gap', key: 'gap:ungrouped' });
        if (group.projects === null) {
          for (const row of group.rows) pushCard({ kind: 'card', key: row.id, row });
          continue;
        }
        for (const project of group.projects) {
          list.push({
            kind: 'groupProject',
            key: `group-project:${group.key}|${project.repoKey}`,
            repoKey: project.repoKey,
            label: project.label,
            count: project.rows.length,
          });
          for (const row of project.rows) pushCard({ kind: 'card', key: row.id, row, inGroup: true });
        }
      }
      const shelves = (['snoozed', 'parked'] as const).filter((shelf) => view[shelf].length > 0);
      if (shelves.length > 0) list.push({ kind: 'gap', key: 'gap:shelves' });
      for (const shelf of shelves) pushShelf(shelf, view[shelf], null);
    } else if (layout.groupByProject) {
      for (const group of groups) {
        const open = !foldedGroups.includes(group.repoKey);
        const urgent = mostUrgent([...group.pinned, ...group.active, ...group.working, ...group.snoozed, ...group.parked]);
        list.push({ kind: 'group', key: `group:${group.repoKey}`, repoKey: group.repoKey, label: group.label, count: unifiedGroupCount(group), open, urgent });
        if (!open) continue;
        for (const row of [...group.pinned, ...group.active]) pushCard({ kind: 'card', key: row.id, row, inGroup: true });
        for (const shelf of ['working', 'snoozed', 'parked'] as const) {
          if (group[shelf].length > 0) pushShelf(shelf, group[shelf], group.repoKey);
        }
      }
    } else {
      for (const row of [...view.pinned, ...view.active]) pushCard({ kind: 'card', key: row.id, row });
      const shelves = (['working', 'snoozed', 'parked'] as const).filter((shelf) => view[shelf].length > 0);
      if (shelves.length > 0) list.push({ kind: 'gap', key: 'gap:shelves' });
      for (const shelf of shelves) pushShelf(shelf, view[shelf], null);
    }
    // The Drafts area ends in a hairline once sessions follow it, like the desktop's Unified sidebar; alone it keeps its plain gap.
    const draftsGap = list.findIndex((item) => item.key === 'gap:drafts');
    if (draftsGap !== -1 && draftsGap < list.length - 1) list[draftsGap] = { kind: 'divider', key: 'divider:drafts' };
    if (list.length === 0) {
      const anyProjects = computers.some((computer) => computer.summary.projects.length > 0);
      const query = (view.filter.query ?? '').trim();
      list.push({
        kind: 'empty',
        key: 'empty',
        state: !anyProjects
          ? { kind: 'noProjects' }
          : query.length > 0
            ? { kind: 'noSearchMatch', query }
            : view.total > 0
              ? { kind: 'noFilterMatch' }
              : { kind: 'noSessions', computer: computers.length === 1 ? computers[0].label : null },
      });
    }
    return list;
  }, [
    view,
    toggledShelves,
    computers,
    groups,
    sessionGroups,
    grouping,
    foldedGroups,
    layout.groupByProject,
    machines,
    inventoriesByMachineId,
    workChipActions,
    oneLineCards,
  ]);

  // The session wall: each run of cards and shelf rows as rows of tiles; every other item keeps its place.
  const wallColumns = wall?.columns ?? null;
  const shownItems = useMemo((): UnifiedListItem[] => {
    if (wallColumns === null) return items;
    return tileRunsOf(
      items,
      wallColumns,
      (item): item is TileItem => item.kind === 'card' || item.kind === 'slim' || item.kind === 'thread',
    ).map(
      (run): UnifiedListItem =>
        run.kind === 'row' ? run.item : { kind: 'tiles', key: run.key, rows: run.items.map((item) => item.row) },
    );
  }, [items, wallColumns]);
  /** The sessions drawn as tiles, whose thumbnails the wall reads. */
  const wallTargets = useMemo(
    (): PreviewTarget[] =>
      shownItems.flatMap((item) =>
        item.kind === 'tiles'
          ? item.rows.map((row) => {
              const session = row.session.source;
              if (session === undefined) throw new Error('Unified session is missing its source');
              return sessionTarget(
                row.machine,
                session,
                inventoriesByMachineId[row.machine]?.summary?.capabilities ?? NO_SUMMARY_CAPABILITIES,
              );
            })
          : [],
      ),
    [shownItems, inventoriesByMachineId],
  );

  const machineById = (machineId: string): MachineRecord | null =>
    machines.find((machine) => machine.id === machineId) ?? null;
  const summaryOf = (machineId: string) => inventoriesByMachineId[machineId]?.summary ?? null;

  const openMenu = (row: UnifiedRow<GhostexSession>): void => {
    const target = machineById(row.machine);
    if (target === null) return;
    const session = row.session.source!;
    if (session.isCoordinator || session.isChief) {
      prefetchCoordinatorDetails(target, {
        projectId: session.projectId,
        sessionId: session.sessionId,
        globalRef: session.globalRef,
      });
    }
    const sessionOptions = (): void =>
      setOverlay({
        kind: 'sessionMenu',
        ctx: {
          machine: target,
          item: sessionItemOf(target.id, session, summaryOf(target.id)),
          unified: true,
          pinnedPeers: unifiedPinnedPeersOf(
            row,
            view,
            {
              pinnedOrder: unifiedSettings.pinnedOrder,
              groupByProject: layout.groupByProject,
              projectOrder: layout.projectOrder,
              grouping,
            },
            summaryOf,
          ),
        },
        menuPath: [],
      });
    // Ask Ghostex AI's row opens its own menu first (New Chat, Earlier Chats, Change Agent), as in Project View.
    if (session.isChief && openChiefMenu !== undefined) {
      openChiefMenu(target, session, sessionOptions);
      return;
    }
    sessionOptions();
  };

  const swipeActions = unifiedSwipeActions(
    selectedSummary?.unifiedSessionCardHoverButtons,
    unifiedSettings.parking,
  );

  /**
   * The agent picker in one project; nothing is opened first, so no default agent starts. When it
   * can't open (the computer is off, not read yet, or the project is gone) the toast says why.
   */
  const openPickerIn = (place: UnifiedProjectChoice['machines'][number]): void => {
    const target = machineById(place.machineId);
    if (target === null) return;
    const summary = summaryOf(place.machineId);
    const projectHeader =
      summary === null
        ? null
        : projectHeaderOf(place.machineId, summary, place.projectId, { throughCollections: true });
    const notice = agentMenuNotice({
      connected: place.connected,
      computer: place.label,
      read: summary !== null,
      found: projectHeader !== null,
    });
    if (notice !== null) notify(notice);
    else if (projectHeader !== null) setOverlay({ kind: 'agentMenu', ctx: { machine: target, header: projectHeader } });
  };

  /**
   * A project's "+" (its group header, its filter row): the agent menu on that project, on the
   * machine it starts on (gx-core `default_machine`); the menu's chips change the machine.
   */
  const openGroupNewSession = (repoKey: string): void => {
    const choice = choices.find((entry) => entry.repoKey === repoKey);
    const machine = choice?.machines[choice.selected];
    if (machine !== undefined) openPickerIn(machine);
  };

  /** The empty list's card, with the one button that gets the list going again. */
  const emptyCard = (state: UnifiedEmptyState): ReactElement => {
    switch (state.kind) {
      case 'noProjects':
        return (
          <NoticeCard
            icon="folder"
            title="No projects yet"
            detail="Add a project folder and start an agent in it."
            action={
              selectedMachine === null
                ? null
                : { label: 'Add project', onPress: () => openAddProject(selectedMachine.id) }
            }
          />
        );
      case 'noSessions':
        return (
          <NoticeCard
            icon="inbox"
            title="No sessions yet"
            detail={
              state.computer === null
                ? 'Start an agent on one of your computers and it shows up here.'
                : `Start an agent on ${state.computer} and it shows up here.`
            }
            action={openNewSession === undefined ? null : { label: 'New session', onPress: openNewSession }}
          />
        );
      case 'noSearchMatch':
        return (
          <NoticeCard
            icon="search"
            title="No sessions found"
            detail={`No sessions match "${state.query}".`}
            action={{ label: 'Clear the search', onPress: () => setQuery('') }}
          />
        );
      case 'noFilterMatch':
        return (
          <NoticeCard
            icon="search"
            title="No sessions found"
            detail="No sessions match this filter."
            action={{ label: 'Clear the filter', onPress: () => setFilter(EMPTY_UNIFIED_FILTER) }}
          />
        );
    }
  };

  const openGroupMenu = (repoKey: string, label: string, moves: boolean): void =>
    setGroupMenuFor({ repoKey, label, moves, close: closable.get(repoKey) ?? null });

  const renderItem: FlatListProps<UnifiedListItem>['renderItem'] = ({ item }) => {
    if (item.kind === 'gap') return <View style={styles.gap} />;
    if (item.kind === 'divider') return <View style={styles.divider} />;
    if (item.kind === 'empty') return <View style={styles.empty}>{emptyCard(item.state)}</View>;
    if (item.kind === 'shelf') {
      const shelfKey = item.repoKey === null ? item.shelf : `${item.repoKey}|${item.shelf}`;
      return <UnifiedShelfHeader shelf={item.shelf} count={item.count} open={item.open} onToggle={() => toggleShelf(shelfKey)} />;
    }
    if (item.kind === 'statusGroup') return <SessionGroupHeader header={item.header} catalog={catalog} />;
    if (item.kind === 'groupProject') {
      return (
        <SessionGroupProjectHeading
          label={item.label}
          icon={icons.get(item.repoKey) ?? null}
          count={item.count}
          onNew={() => openGroupNewSession(item.repoKey)}
          onMenu={closable.has(item.repoKey) ? () => openGroupMenu(item.repoKey, item.label, false) : undefined}
        />
      );
    }
    if (item.kind === 'group') {
      return (
        <UnifiedGroupHeader
          label={item.label}
          icon={icons.get(item.repoKey) ?? null}
          count={item.count}
          open={item.open}
          onToggle={() => toggleGroup(item.repoKey)}
          onNew={() => openGroupNewSession(item.repoKey)}
          onMenu={() => openGroupMenu(item.repoKey, item.label, true)}
          urgent={item.urgent}
        />
      );
    }
    if (item.kind === 'tiles') {
      if (wall === null) return null;
      return (
        <WallTileRow firstKey={item.rows[0].id} columns={wall.columns} style={styles.tiles}>
          {item.rows.map((row) => {
            const tileTarget = machineById(row.machine);
            const tileSession = row.session.source!;
            // A folded coordinator's tile carries what its fold hides, as its card does: the crew count that unfolds
            // it and the dots of its threads, and its word and ring follow the most urgent of them.
            const folded = showsFoldedStatus(row);
            const tileStatus = folded ? mostUrgent([row]) : row.status;
            return (
              <UnifiedSessionTile
                key={row.id}
                session={tileSession}
                sessionKey={attachSessionKey(row.machine, tileSession.sessionId)}
                appearance={wall.appearance}
                slot={
                  <View style={styles.tileSlot}>
                    {row.crew !== null ? (
                      <CoordinatorFold collapsed={!row.crew.open} onToggle={() => toggleCoordinator(row.crew!.key)} />
                    ) : null}
                    <UnifiedCrewCount row={row} />
                    {folded ? (
                      <UnifiedFoldedStatus row={row} ringColor={wall.appearance.card} nowMs={nowMs} />
                    ) : (
                      <StatusSlot row={row} nowMs={nowMs} />
                    )}
                  </View>
                }
                statusWord={tileStatus ?? lastInteractionLabel(tileSession, nowMs)}
                status={tileStatus}
                statusColor={tileStatus === null ? null : statusLook(tileStatus, ink).color}
                onPress={() => tileTarget !== null && void attach(tileTarget, tileSession)}
                onMenu={() => openMenu(row)}
              />
            );
          })}
        </WallTileRow>
      );
    }
    if (item.kind === 'older') {
      return (
        <View style={styles.threadInset}>
          <SessionListToggleRow
            label={item.label}
            threadDepth={item.nesting.depth + 1}
            passingLines={item.nesting.passingLinesBelow}
            onPress={() => toggleOlderThreads(item.coordinatorKey)}
          />
        </View>
      );
    }
    const { row } = item;
    const target = machineById(row.machine);
    const session = row.session.source!;
    const active = selectedSessionKey === attachSessionKey(row.machine, session.sessionId);
    const repoIcon = icons.get(row.repo.key) ?? null;
    if (item.kind === 'thread') {
      const summary = inventoriesByMachineId[row.machine]?.summary ?? null;
      const crew = row.crew;
      return (
        <View style={styles.threadInset}>
          <SessionRow
            session={session}
            capabilities={summary?.capabilities ?? NO_SUMMARY_CAPABILITIES}
            active={active || crew?.containsActive === true}
            expandedGroupSurface={sidebarBackground}
            sidebarBackground={sidebarBackground}
            sidebarForeground={ink.text}
            inCard
            customSessionTags={summary?.customSessionTags}
            nesting={item.nesting}
            coordinatorBadge={crew?.badge}
            onToggleThreads={crew !== null ? () => toggleCoordinator(crew.key) : undefined}
            treeAnchor={item.anchor}
            workActions={workChipActions(target, session)}
            sessionLinksDisplay={sessionLinksDisplay(summary?.sidebarSessionLinks)}
            dimSleeping={summary?.dimSleepingSessions === true}
            machineId={row.machine}
            onPress={() => target !== null && void attach(target, session)}
            onMenu={() => openMenu(row)}
          />
        </View>
      );
    }
    if (item.kind === 'slim') {
      return (
        <UnifiedSlimRow
          row={row}
          shelf={item.shelf}
          repoIcon={repoIcon}
          active={active}
          nowMs={nowMs}
          sidebarBackground={sidebarBackground}
          onPress={() => target !== null && void attach(target, session)}
          onMenu={() => openMenu(row)}
          onRestore={() => {
            if (target === null) return;
            if (item.shelf === 'snoozed') void snoozeSession(target, session, null);
            else void runBulkSessionActions(target, [parkSessionAction(session, false)]);
          }}
          onToggleCrew={toggleCoordinator}
        />
      );
    }
    return (
      <UnifiedCard
        row={row}
        repoIcon={repoIcon}
        active={active}
        nowMs={nowMs}
        sidebarBackground={sidebarBackground}
        onPress={() => target !== null && void attach(target, session)}
        onMenu={() => openMenu(row)}
        onSnooze={(anchor) => target !== null && setSnoozeFor({ machine: target, session, anchor })}
        onPark={() => target !== null && void runBulkSessionActions(target, [parkSessionAction(session, true)])}
        onSleep={() => target !== null && void runBulkSessionActions(target, [lifecycleSessionAction(session, true)])}
        // A coordinator's thread has no Snooze or Park (CDXC:Coordinators 2026-11-25 in contract/coordinatorTree.ts).
        swipeActions={
          staysUnderCoordinator(session)
            ? swipeActions.filter((action) => action !== 'snooze' && action !== 'park')
            : swipeActions
        }
        inGroup={item.inGroup === true}
        onToggleCrew={toggleCoordinator}
      />
    );
  };

  const filtered = !isUnifiedFilterEmpty(view.filter);
  const filterButtonRef = useRef<ViewInstance | null>(null);
  // The picked filter is named by its project.
  const shownFilterLabel = useWasmMaskedText(unifiedFilterLabel(view.options, view.filter));
  const header: ReactElement | null = on ? (
    <View style={styles.header}>
      <View style={styles.search}>
        <TextInput
          accessibilityLabel="Search sessions"
          placeholder="Search sessions"
          placeholderTextColor={ink.muted}
          value={filter.query ?? ''}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
          returnKeyType="search"
          style={styles.searchInput}
        />
      </View>
      <Pressable
        ref={filterButtonRef}
        accessibilityRole="button"
        accessibilityLabel={`Filter sessions: ${shownFilterLabel}`}
        onPress={() => setFilterMenuOpen(true)}
        style={({ pressed }) => [styles.iconButton, filtered || pressed ? styles.filterOn : null]}
      >
        <FilterGlyph size={ds(15)} color={ink.text} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add project"
        style={styles.iconButton}
        onPress={() => selectedMachine !== null && openAddProject(selectedMachine.id)}
      >
        <FolderPlusGlyph size={ds(15)} color={ink.text} />
      </Pressable>
    </View>
  ) : null;

  const filterItems = (): ContextMenuItem[] =>
    unifiedFilterMenu(view.options, view.filter).map((row, index): ContextMenuItem => {
      switch (row.kind) {
        case 'all':
          return {
            kind: 'item',
            key: 'all',
            label: 'All sessions',
            selected: row.checked,
            onPress: () => {
              setFilter(EMPTY_UNIFIED_FILTER);
              setFilterMenuOpen(false);
            },
          };
        case 'separator':
          return { kind: 'separator', key: row.key };
        case 'heading':
          return { kind: 'heading', key: `heading-${index}`, label: row.label };
        case 'pick':
          return {
            kind: 'item',
            key: `${row.filterKind}:${row.key}`,
            label: row.label,
            suffix: row.detail ?? undefined,
            selected: row.checked,
            // A project row's "+" starts a session there without changing the filter (Q1163 C).
            secondary:
              row.filterKind === 'repos'
                ? {
                    icon: <PlusGlyph size={14} color={ink.text} />,
                    label: `New session in ${row.label}`,
                    onPress: () => {
                      const repoKey = row.key;
                      setFilterMenuOpen(false);
                      const work = (): void => void openGroupNewSession(repoKey);
                      if (Platform.OS === 'ios') afterFilterMenu.current = work;
                      else work();
                    },
                  }
                : undefined,
            onPress: () => {
              setFilter(toggleUnifiedFilter(view.filter, row.filterKind, row.key));
              setFilterMenuOpen(false);
            },
          };
      }
    });

  /**
   * A project group's place, where the desktop drags its header (gx-core unified_sidebar/grouping.rs
   * `move_unified_project`): one step up or down among the groups drawn, the whole order written out so what is off
   * screen keeps its place, and synced with the computers (`unifiedProjectOrder`).
   */
  const groupMoveItems = (repoKey: string): ContextMenuItem[] => {
    const drawn = groups.map((group) => group.repoKey);
    const at = drawn.indexOf(repoKey);
    const move = (target: string | undefined, after: boolean) => () => {
      setGroupMenuFor(null);
      if (target === undefined) return;
      setSidebarSetting(
        'unifiedProjectOrder',
        moveUnifiedProject(layout.projectOrder, view.options.repos, repoKey, target, after),
      );
    };
    return [
      { kind: 'item', key: 'up', label: 'Move Up', disabled: at <= 0, onPress: move(drawn[at - 1], false) },
      {
        kind: 'item',
        key: 'down',
        label: 'Move Down',
        disabled: at < 0 || at >= drawn.length - 1,
        onPress: move(drawn[at + 1], true),
      },
    ];
  };

  /**
   * A project header's Close Project, last in its menu as in the project menu and with that row's name and colour from
   * the shared layout; no icon, since Move Up and Move Down have none. None for a project that never closes.
   */
  const groupCloseItems = (copy: ActionTarget | null): ContextMenuItem[] => {
    if (copy === null) return [];
    return [
      {
        kind: 'item',
        key: 'close',
        label: entryLabel(sessionMenuLayout, 'closeProject'),
        destructive: entryDanger(sessionMenuLayout, 'closeProject'),
        confirm: true,
        onPress: () => {
          setGroupMenuFor(null);
          const target = machineById(copy.machineId);
          if (target !== null) void closeProject(target, copy.projectId);
        },
      },
    ];
  };

  const groupMenuItems = ({ repoKey, moves, close: copy }: NonNullable<typeof groupMenuFor>): ContextMenuItem[] => {
    const close = groupCloseItems(copy);
    if (!moves) return close;
    if (close.length === 0) return groupMoveItems(repoKey);
    return [...groupMoveItems(repoKey), { kind: 'separator', key: 'close-separator' }, ...close];
  };

  const overlays = (
    <>
      {/* Stays mounted while hidden so a row's "+" can open the agent menu once it has gone (iOS). */}
      {on ? (
        <ContextMenu
          visible={filterMenuOpen}
          title="Filter sessions"
          items={filterMenuOpen ? filterItems() : []}
          maxHeight={420}
          onClose={() => setFilterMenuOpen(false)}
          onDismissed={() => {
            const work = afterFilterMenu.current;
            afterFilterMenu.current = null;
            work?.();
          }}
        />
      ) : null}
      {groupMenuFor !== null ? (
        <ContextMenu
          visible
          title={groupMenuFor.label}
          items={groupMenuItems(groupMenuFor)}
          onClose={() => setGroupMenuFor(null)}
        />
      ) : null}
      {snoozeFor !== null ? (
        <ContextMenu
          visible
          title={snoozeFor.session.displayTitle}
          subtitle="Snooze"
          items={[
            ...SNOOZE_CHOICES.map(({ length, label }) => ({
              kind: 'item' as const,
              key: label,
              label,
              // The menu's surface is dark in both appearances (ContextMenu `MENU_BG`).
              icon: <AlarmGlyph size={14} color={sidebarInk(false).text} />,
              onPress: () => {
                const { machine, session } = snoozeFor;
                setSnoozeFor(null);
                void snoozeSession(machine, session, new Date(snoozeEnd(length, Date.now())));
              },
            })),
            { kind: 'separator' as const, key: 'sep-custom' },
            {
              kind: 'item' as const,
              key: 'custom',
              label: CUSTOM_SNOOZE_LABEL,
              icon: <AlarmGlyph size={14} color={sidebarInk(false).text} />,
              onPress: () => {
                const { machine, session } = snoozeFor;
                setSnoozeFor(null);
                pickSnoozeEnd((untilMs) => void snoozeSession(machine, session, new Date(untilMs)));
              },
            },
          ]}
          onClose={() => setSnoozeFor(null)}
        />
      ) : null}
    </>
  );

  const keyExtractor = (item: UnifiedListItem): string => item.key;
  return { on, header, overlays, items: shownItems, renderItem, keyExtractor, view, wallTargets };
}

const unifiedListStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    header: {
      height: ds(36),
      paddingHorizontal: ds(8),
      flexDirection: 'row',
      alignItems: 'center',
      gap: ds(2),
    },
    /** The border is on this wrapper so Android draws no underline in the field (see `searchInput`). */
    search: {
      flex: 1,
      minWidth: 0,
      height: ds(28),
      paddingHorizontal: ds(8),
      borderRadius: ds(6),
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: inkWash(ink, 0.12),
      justifyContent: 'center',
    },
    /** CDXC:Sidebar 2026-12-06 SEE-ALSO: composer/ProjectPickerSheet.tsx, why an Android field with its own border keeps an underline. */
    searchInput: { flex: 1, paddingVertical: 0, color: ink.text, fontSize: ds(13) },
    filterOn: { backgroundColor: inkWash(ink, 0.07) },
    iconButton: {
      width: ds(26),
      height: ds(26),
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: ds(5),
    },
    gap: { height: ds(10) },
      divider: { height: StyleSheet.hairlineWidth, marginVertical: ds(6), marginHorizontal: ds(9), backgroundColor: inkWash(ink, 0.12) },
    /* A row of tiles keeps the cards' side inset. */
    tiles: { paddingHorizontal: ds(3) },
    tileSlot: { flexDirection: 'row', alignItems: 'center', gap: ds(4) },
    /**
     * A thread's row under a card: inset so its tree line falls under the card's hat (the card's 3dp gap and 8dp
     * padding against SessionRow's 5dp icon inset), with the card's 3dp on the right.
     */
    threadInset: { paddingLeft: ds(6), paddingRight: ds(3) },
    empty: {
      paddingVertical: ds(16),
      paddingHorizontal: ds(6),
    },
  }),
);
