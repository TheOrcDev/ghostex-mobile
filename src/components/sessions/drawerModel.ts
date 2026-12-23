/**
 * Sessions drawer list assembly: turns the selected machine's
 * `buildDrawerItems` output into a list of render BLOCKS matching the desktop
 * layered-panel skin — plain rows (section labels and state cards), project
 * cards (header + child rows in one bordered card), and collection panels
 * (tinted panel containing member project cards).
 *
 * With Separate by machine on, the drawer shows ONE machine, the one its tab strip has selected, filtered to the
 * workspace that machine's workspace tile has selected, then to the Space its Space row has selected. Off (the
 * default), and always for Active projects, it is one list of every connected computer (`everyComputerList`,
 * contract/mergedComputers.ts), as the desktop's sidebar is.
 */

import {
  buildDrawerItems,
  countTileStatus,
  isAutopilotRowOf,
  NO_TILE_STATUS,
  stateCardItem,
  type CollectionHeaderItem,
  type DrawerItem,
  type MachineFoldInfo,
  type ProjectHeaderItem,
  type SessionItem,
  type TileStatusCounts,
} from '../../contract/grouping';
import { CHIEF_LABEL } from '../../contract/chief';
import { computerShortName } from '../../machines/computerShortNames';
import { coordinatorRowKey } from '../../contract/coordinatorTree';
import { creatingCopy, mergeComputers, type MergedComputers, type SessionOrigin } from '../../contract/mergedComputers';
import { matchesTagFilters } from '../../contract/sessionTagList';
import { effectiveSessionTag } from '../../contract/sessionTags';
import { visibleSessions, type GhostexMobileSummary } from '../../contract/mobileSummary';
import { StateCardCopy } from '../../copy';
import type { MachineInventory } from '../../inventory/store';
import { machineDisplayLabel, machineName, type MachineRecord } from '../../machines/store';
import { ACTIVE_SPACE_ID } from '../../spaces/activeProjects';
import { filterSummaryForSpace } from '../../spaces/spaceFilter';
import { filterSummaryForWorkspace } from '../../workspaces/workspaceFilter';

export type ProjectCardBlock = {
  header: ProjectHeaderItem;
  children: DrawerItem[];
};

export type DrawerBlock =
  | { kind: 'row'; listKey: string; machineId: string; item: DrawerItem }
  | { kind: 'project'; listKey: string; machineId: string; card: ProjectCardBlock }
  | {
      kind: 'collection';
      listKey: string;
      machineId: string;
      header: CollectionHeaderItem;
      projects: ProjectCardBlock[];
    };

export type DrawerCollapseInput = {
  expandedProjectsByMachine: Record<string, string[]>;
  expandedCollectionsByMachine: Record<string, string[]>;
  expandedGroupsByMachine: Record<string, string[]>;
  collapsedSessionKindsByMachine: Record<string, string[]>;
  expandedCoordinatorsByMachine?: Record<string, string[]>;
  expandedCoordinatorOlderByMachine?: Record<string, string[]>;
  expandedParkedSessionKeysByMachine?: Record<string, string[]>;
  expandedDraftSessionKeysByMachine?: Record<string, string[]>;
};

export type DrawerListInput = {
  nowMs?: number;
  /** The open session's attachSessionKey (`<machineId>:<sessionId>`), if any. */
  selectedSessionKey?: string | null;
  /** Enabled machines only; empty means the "no machines" state card. */
  machines: MachineRecord[];
  /** The machine whose content the drawer renders; null falls back to the first. */
  selectedMachineId: string | null;
  inventoriesByMachineId: Record<string, MachineInventory>;
  /** Resolved Space id for the selected machine (a Space id, or "other"). */
  selectedSpaceId: string;
  /** Resolved workspace id for the selected machine; null when it has no workspaces. */
  selectedWorkspaceId: string | null;
  /** Each other computer's resolved workspace id, for the one list of every computer (null: none). */
  workspaceIdOf?: (machineId: string) => string | null;
  /** The tag filter (./tagFilterStore.ts), already pruned to the tags the list offers; empty keeps every session. */
  tagFilters?: readonly string[];
  /** The tag filter's labels, for its empty card ("No sessions tagged Bug."). */
  tagFilterLabel?: string;
  collapse: DrawerCollapseInput;
  /** The Autopilot list (`autopilotBlocks`) in place of the Project list. */
  autopilot?: boolean;
  /** Each computer's picked short name (machines/computerIcons.ts `shortName`), by machine id. */
  pickedShortNames?: Readonly<Record<string, string | null | undefined>>;
};

/**
 * The tag filter (gx-core sidebar_view/tags.rs `matches_session_filters`, applied in groups.rs): only the sessions
 * carrying a picked tag (or no tag, for No tag), and no project the filter leaves empty, Main Hub included.
 */
export function withTagFilter(
  summary: GhostexMobileSummary,
  filters: readonly string[] | undefined,
): GhostexMobileSummary {
  if (filters === undefined || filters.length === 0) return summary;
  const sessions = summary.sessions.filter((session) => matchesTagFilters(effectiveSessionTag(session), filters));
  const withSessions = new Set(sessions.map((session) => session.projectId));
  const parentOf = new Map(summary.projects.map((project) => [project.projectId, project.worktreeParentProjectId]));
  for (const projectId of [...withSessions]) {
    const parent = parentOf.get(projectId);
    if (parent !== undefined && parent.length > 0) withSessions.add(parent);
  }
  return {
    ...summary,
    sessions,
    projects: summary.projects.filter((project) => withSessions.has(project.projectId)),
  };
}

/** The empty card while the tag filter leaves nothing (gx-core assemble.rs's "No sessions tagged X."). */
function tagFilterEmptyBlock(machineId: string, label: string | undefined): DrawerBlock {
  return rowBlock(
    machineId,
    {
      ...stateCardItem(
        'empty',
        `No sessions tagged ${label ?? 'that'}`,
        'Long-press a session and pick Tag As to tag it.',
        'Clear the filter',
      ),
      tagFilter: true,
    },
  );
}

function rowBlock(machineId: string, item: DrawerItem): DrawerBlock {
  return { kind: 'row', listKey: `${machineId}:${item.key}`, machineId, item };
}

function isProjectChild(item: DrawerItem): boolean {
  return (
    item.type === 'PROJECT_EMPTY' ||
    item.type === 'GROUP_HEADER' ||
    item.type === 'SESSION' ||
    item.type === 'SESSION_KIND_LABEL' ||
    item.type === 'COORDINATOR_OLDER'
  );
}

/**
 * The mobile Sessions page starts at the project list: the "Projects" header row is gone.
 *
 * CDXC:Sessions 2026-10-08 DECISION:
 * User: "Please remove the 'Projects' header in the sessions list and instead make holding on the machine itself at the top do what the 3 dots button next to Projects does." The list draws no section header rows; the machine menu (long press on the machine tab or the page title) carries the actions the header's ⋮ button had.
 */
function withoutSectionLabels(items: DrawerItem[]): DrawerItem[] {
  return items.filter((item) => item.type !== 'SECTION_LABEL');
}

/** Group the flat builder output into card/panel blocks. */
export function blocksFromItems(machineId: string, items: DrawerItem[]): DrawerBlock[] {
  const blocks: DrawerBlock[] = [];
  let index = 0;

  const collectCard = (header: ProjectHeaderItem): ProjectCardBlock => {
    const children: DrawerItem[] = [];
    while (index < items.length && isProjectChild(items[index])) {
      children.push(items[index]);
      index++;
    }
    return { header, children };
  };

  while (index < items.length) {
    const item = items[index];
    if (item.type === 'COLLECTION_HEADER') {
      index++;
      const projects: ProjectCardBlock[] = [];
      while (index < items.length) {
        const member = items[index];
        if (member.type !== 'PROJECT_HEADER' || member.collectionColor === undefined) break;
        index++;
        projects.push(collectCard(member));
      }
      blocks.push({
        kind: 'collection',
        listKey: `${machineId}:${item.key}`,
        machineId,
        header: item,
        projects,
      });
      continue;
    }
    if (item.type === 'PROJECT_HEADER') {
      index++;
      blocks.push({
        kind: 'project',
        listKey: `${machineId}:${item.key}`,
        machineId,
        card: collectCard(item),
      });
      continue;
    }
    blocks.push(rowBlock(machineId, item));
    index++;
  }
  return blocks;
}

function machineBlocks(
  machine: MachineRecord,
  inventory: MachineInventory | undefined,
  selectedSpaceId: string,
  selectedWorkspaceId: string | null,
  collapse: DrawerCollapseInput,
  nowMs: number,
  selectedSessionKey: string | null,
  tagFilters?: readonly string[],
  tagFilterLabel?: string,
  pickedShortNames?: DrawerListInput['pickedShortNames'],
): DrawerBlock[] {
  const label = machineDisplayLabel(machine);
  if (inventory === undefined || (inventory.summary === null && !inventory.hasLoaded)) {
    return [
      rowBlock(
        machine.id,
        stateCardItem(
          'connecting',
          StateCardCopy.connecting.title,
          StateCardCopy.connecting.body(label),
          StateCardCopy.connecting.actionHint,
        ),
      ),
    ];
  }
  if (inventory.summary === null) {
    return [
      rowBlock(
        machine.id,
        stateCardItem(
          'failure',
          StateCardCopy.failure.title,
          inventory.lastError ?? StateCardCopy.failure.fallbackBody,
          StateCardCopy.failure.actionHint,
        ),
      ),
    ];
  }
  const items = withoutSectionLabels(
    buildDrawerItems({
      machineId: machine.id,
      nowMs,
      activeSessionId: selectedSessionKey?.startsWith(`${machine.id}:`)
        ? selectedSessionKey.slice(machine.id.length + 1)
        : null,
      expandedDraftSessionKeys: new Set(collapse.expandedDraftSessionKeysByMachine?.[machine.id] ?? []),
      summary: withTagFilter(
        filterSummaryForSpace(
          selectedWorkspaceId === null
            ? inventory.summary
            : filterSummaryForWorkspace(inventory.summary, selectedWorkspaceId),
          selectedSpaceId,
        ),
        tagFilters,
      ),
      expandedProjectKeys: new Set(collapse.expandedProjectsByMachine[machine.id] ?? []),
      expandedCollectionIds: new Set(collapse.expandedCollectionsByMachine[machine.id] ?? []),
      expandedGroupKeys: new Set(collapse.expandedGroupsByMachine[machine.id] ?? []),
      collapsedSessionKindKeys: new Set(collapse.collapsedSessionKindsByMachine[machine.id] ?? []),
      expandedParkedSessionKeys: new Set(collapse.expandedParkedSessionKeysByMachine?.[machine.id] ?? []),
      expandedCoordinatorKeys: new Set(collapse.expandedCoordinatorsByMachine?.[machine.id] ?? []),
      expandedCoordinatorOlderKeys: new Set(collapse.expandedCoordinatorOlderByMachine?.[machine.id] ?? []),
      autopilotRows: 'apart',
    }),
  );
  if (items.length === 0) {
    if ((tagFilters?.length ?? 0) > 0) return [tagFilterEmptyBlock(machine.id, tagFilterLabel)];
    return [
      rowBlock(
        machine.id,
        stateCardItem('empty', StateCardCopy.empty.title, StateCardCopy.empty.body, StateCardCopy.empty.actionHint),
      ),
    ];
  }
  // One computer: its Ghostex AI and Autopilot rows still read the computer's name (`nameHomeMachineRows`).
  // GBots have their own list since 2026-12-10 (contract/gbots.ts), so Main Hub carries none.
  return nameHomeMachineRows(blocksFromItems(machine.id, items), machine.id, [machine], pickedShortNames);
}

/**
 * The computer the Sessions screen draws its Project list, Space row and Sort & Filter for: the selected computer,
 * unless it can't give a list and another listed computer can, then the first connected one with a list.
 *
 * "Can't give a list": it is not one of the listed computers (none picked, hidden, a Cloud Box's id), or its read
 * failed with nothing read yet. A computer still on its first read keeps its place, so the list doesn't hop to
 * another computer while the app starts. With no other list it stays, and its own state card and notice speak.
 *
 * CDXC:RemoteMachines 2026-11-19: user, "i can't see my sessions on android". The selected computer was the one
 * that couldn't connect (a red cloud icon), so the list was its failure card alone, which the screen hides behind
 * the notice line, and the line is left out while its red icon shows (2026-11-15): the list was empty, with no
 * Space row, while two other computers were connected.
 */
export function listMachine(
  selected: MachineRecord | null,
  machines: readonly MachineRecord[],
  inventoriesByMachineId: Record<string, MachineInventory>,
): MachineRecord | null {
  const listed = selected === null ? undefined : machines.find((entry) => entry.id === selected.id);
  if (listed !== undefined) {
    const inventory = inventoriesByMachineId[listed.id];
    if (inventory === undefined || inventory.summary !== null || inventory.lastError === null) return listed;
  }
  const withList = machines.filter((entry) => inventoriesByMachineId[entry.id]?.summary != null);
  const anchor = withList.find((entry) => inventoriesByMachineId[entry.id]?.lastError === null) ?? withList[0];
  return anchor ?? selected;
}

export function buildDrawerList(input: DrawerListInput): DrawerBlock[] {
  const { machines, selectedMachineId, inventoriesByMachineId, selectedSpaceId, selectedWorkspaceId, collapse } = input;
  if (machines.length === 0) {
    return [
      rowBlock(
        '',
        stateCardItem(
          'noMachines',
          StateCardCopy.noMachines.title,
          StateCardCopy.noMachines.body,
          StateCardCopy.noMachines.actionHint,
        ),
      ),
    ];
  }
  const machine = machines.find((entry) => entry.id === selectedMachineId) ?? machines[0];
  if (input.autopilot === true) return autopilotBlocks(input, machine);
  const merged = everyComputerList(input, machine);
  if (merged !== null) return mergedBlocks(input, machine, merged);
  return machineBlocks(
    machine,
    inventoriesByMachineId[machine.id],
    selectedSpaceId,
    selectedWorkspaceId,
    collapse,
    input.nowMs ?? Date.now(),
    input.selectedSessionKey ?? null,
    input.tagFilters,
    input.tagFilterLabel,
    input.pickedShortNames,
  );
}

/**
 * Whether the Project list leaves out projects without sessions: the synced Hide projects without sessions, laid
 * over the computer's summary (settingsSync/sidebarOrganization.ts).
 */
export function hidesProjectsWithoutSessions(summary: GhostexMobileSummary | null | undefined): boolean {
  return summary?.sidebarHideProjectsWithoutSessions === true;
}

/**
 * Hide projects without sessions: the list without project cards that draw no session, and how many it left out,
 * for the Show all projects row (`sidebar_view/assemble.rs` on desktop).
 *
 * The card decides, not the session list: a card draws its own sessions plus those of its worktrees and of the
 * repository copies merged into it (`header.sessionCount`, in any state), so a project whose sessions all live
 * in a worktree or a merged copy stays. Main Hub's home card always stays, as on the desktop.
 *
 * CDXC:Sidebar 2026-10-31 DECISION:
 * User (Q851, "show all row"; Q856): the Project list has the same Show all projects row. With `showAll` they come back in their own places and the row stays, as the way back. Since 2026-11-09 the phone has its own switch for it (`sessionsListHideProjectsWithoutSessions`).
 */
export function hideProjectsWithoutSessions(
  blocks: DrawerBlock[],
  hide: boolean,
  showAll: boolean,
): { blocks: DrawerBlock[]; emptyProjects: number } {
  if (!hide) return { blocks, emptyProjects: 0 };
  // Ghostex AI's row, and No project with its New Chat row (Q5283 A), stay without sessions.
  const hasSessions = (card: ProjectCardBlock): boolean =>
    card.header.isHome === true || card.header.isNoProject === true || card.header.sessionCount > 0;
  let emptyProjects = 0;
  const kept: DrawerBlock[] = [];
  for (const block of blocks) {
    if (block.kind === 'project') {
      if (hasSessions(block.card)) kept.push(block);
      else emptyProjects += 1;
    } else if (block.kind === 'collection') {
      // A folded collection draws no cards, so its header knows which members are empty.
      const projects = block.projects.filter(hasSessions);
      const empty = block.header.projectsWithoutSessions;
      emptyProjects += empty;
      if (block.header.projectCount - empty > 0) kept.push({ ...block, projects });
    } else {
      kept.push(block);
    }
  }
  return { blocks: showAll ? blocks : kept, emptyProjects };
}

/**
 * Whether the Project list is one list of every connected computer (contract/mergedComputers.ts), and that list's
 * summary before any Space: while Separate by machine is off and another computer is connected, and always for
 * Active projects, which lists every computer's active projects (gx-core active_projects.rs
 * `project_list_merges_machines`). Each computer is read in its own shown workspace. `null`: the selected computer's
 * list alone.
 */
export function everyComputerList(
  input: Pick<DrawerListInput, 'machines' | 'inventoriesByMachineId' | 'selectedWorkspaceId' | 'workspaceIdOf' | 'selectedSpaceId'>,
  selected: MachineRecord,
): MergedComputers | null {
  const ownInventory = input.inventoriesByMachineId[selected.id];
  const ownSummary = ownInventory?.summary ?? null;
  if (ownSummary === null) return null;
  /*
   * CDXC:RemoteMachines 2026-11-15 DECISION (packages/gx-core/src/sidebar_view/merged.rs): with Hide sessions and
   * projects from computers that aren't connected on, the selected computer's last rows leave the list too while it
   * is not connected (another computer's never join it), and come back once it answers. Its settings still drive the
   * list, so its summary stays the list's first, with no sessions and only Main Hub's project.
   */
  const ownOffline = ownSummary.hideDisconnectedMachines === true && (ownInventory?.lastError ?? null) !== null;
  const own: GhostexMobileSummary = ownOffline
    ? { ...ownSummary, sessions: [], projects: ownSummary.projects.filter((project) => project.isHome === true) }
    : ownSummary;
  const others = input.machines.filter((machine) => {
    if (machine.id === selected.id) return false;
    const inventory = input.inventoriesByMachineId[machine.id];
    // A computer that is not connected gives no rows until it answers again, as on the desktop.
    return inventory?.summary != null && inventory.lastError === null;
  });
  const active = input.selectedSpaceId === ACTIVE_SPACE_ID;
  if (!active && (own.separateByMachine === true || (others.length === 0 && !ownOffline))) return null;
  const inWorkspace = (summary: GhostexMobileSummary, workspaceId: string | null) =>
    workspaceId === null ? summary : filterSummaryForWorkspace(summary, workspaceId);
  const ownShown = inWorkspace(own, input.selectedWorkspaceId);
  const merged = mergeComputers([
    { machineId: selected.id, summary: ownShown },
    ...others.map((machine) => ({
      machineId: machine.id,
      summary: withoutSpacesFiledElsewhere(
        inWorkspace(input.inventoriesByMachineId[machine.id]!.summary!, input.workspaceIdOf?.(machine.id) ?? null),
        own,
        ownShown,
      ),
    })),
  ]);
  // The left-out selected computer gives the list nothing, so it is not one of the computers project headers name.
  return ownOffline ? { ...merged, computerCount: others.length } : merged;
}

/**
 * Another computer's summary without the Spaces the selected computer files in a workspace it is not showing, matched
 * as `unionSpaces` (contract/mergedComputers.ts) matches them: by id, else by name. A name the shown Spaces also use
 * still joins, and a Space the selected computer does not have joins as before. The projects filed in such a Space
 * (directly, through their group, or as a worktree of such a project) leave with it, with their sessions, instead of
 * falling to Other.
 *
 * CDXC:Workspaces 2026-11-21 SEE-ALSO: the WHY and the DECISION (option b) at `OtherWorkspaceSpaces` in
 * packages/gx-core/src/sidebar_view/merged.rs. Settings sync gives every computer the same Spaces but not their
 * workspace, so the other computer holds a Work Space in its own default workspace, and the one list showed it (empty)
 * in Personal too, and its projects under Other.
 */
function withoutSpacesFiledElsewhere(
  theirs: GhostexMobileSummary,
  own: GhostexMobileSummary,
  ownShown: GhostexMobileSummary,
): GhostexMobileSummary {
  const key = (name: string) => name.trim().toLowerCase();
  const shownIds = new Set(ownShown.sidebarSpaces.order);
  const shownNames = new Set(Object.values(ownShown.sidebarSpaces.spaces).map((space) => key(space.name)));
  const elsewhere = Object.values(own.sidebarSpaces.spaces).filter((space) => !shownIds.has(space.spaceId));
  if (elsewhere.length === 0) return theirs;
  const elsewhereIds = new Set(elsewhere.map((space) => space.spaceId));
  const elsewhereNames = new Set(elsewhere.map((space) => key(space.name)));
  const keep = (spaceId: string): boolean => {
    const space = theirs.sidebarSpaces.spaces[spaceId];
    if (space === undefined) return false;
    if (shownIds.has(spaceId)) return true;
    if (elsewhereIds.has(spaceId)) return false;
    return shownNames.has(key(space.name)) || !elsewhereNames.has(key(space.name));
  };
  const order = theirs.sidebarSpaces.order.filter(keep);
  if (order.length === theirs.sidebarSpaces.order.length) return theirs;
  const spaces = Object.fromEntries(order.map((spaceId) => [spaceId, theirs.sidebarSpaces.spaces[spaceId]!]));
  // The projects the left-out Spaces hold, directly or through a group; a worktree follows its parent.
  const filed = new Set<string>();
  for (const spaceId of theirs.sidebarSpaces.order) {
    const space = theirs.sidebarSpaces.spaces[spaceId];
    if (space === undefined || keep(spaceId)) continue;
    for (const projectId of space.memberProjectIds) filed.add(projectId);
    for (const collection of theirs.projectCollections) {
      if (space.memberCollectionIds.includes(collection.collectionId)) {
        for (const projectId of collection.projectIds) filed.add(projectId);
      }
    }
  }
  const leaves = (projectId: string, parentProjectId: string) =>
    filed.has(parentProjectId.length > 0 ? parentProjectId : projectId);
  const projects = theirs.projects.filter(
    (project) => project.autopilotSupervisorProject === true || !leaves(project.projectId, project.worktreeParentProjectId),
  );
  const kept = new Set(projects.map((project) => project.projectId));
  const known = new Set(theirs.projects.map((project) => project.projectId));
  const sessions = theirs.sessions.filter((session) => !known.has(session.projectId) || kept.has(session.projectId));
  return { ...theirs, projects, sessions, sidebarSpaces: { order, spaces } };
}

/** Each drawn row of the one list given back its own computer, and each entry's header its creating copy. */
function withOrigins(items: DrawerItem[], merged: MergedComputers, listMachineId: string, summaryOf: (machineId: string) => GhostexMobileSummary | null): DrawerItem[] {
  return items.map((item): DrawerItem => {
    if (item.type === 'SESSION') {
      const origin = merged.origins.get(item.session);
      if (origin === undefined || origin.machineId === listMachineId) return item;
      return {
        ...item,
        machineId: origin.machineId,
        // The list's folds were read under the list's copy, whose project may be renamed to the entry's.
        listCoordinatorKey: coordinatorRowKey(item.session),
        session: origin.session,
        capabilities: origin.capabilities,
        projectId: origin.session.projectId,
      };
    }
    if (item.type === 'PROJECT_HEADER' && item.isNoProject === true) {
      // The one No project entry names no computer (its rows carry theirs), and its New Chat starts on the list's
      // computer, not on the copy a chat last started in (gx-core merged.rs `is_one_no_project_entry`, Q313); only a
      // list whose computer has no No project of its own creates on the entry's first copy.
      const copy = merged.copies.get(item.projectId)?.[0];
      if (copy === undefined || (copy.machineId === listMachineId && copy.projectId === item.projectId)) return item;
      const theirs = summaryOf(copy.machineId);
      return {
        ...item,
        actionTarget: copy,
        agents: theirs?.agents ?? item.agents,
        quickActions: theirs?.quickActionsByProject[copy.projectId] ?? [],
      };
    }
    if (item.type === 'PROJECT_HEADER') {
      // While the list holds more than one computer every project names its computers with their icons after its
      // title, one on a single computer too (gx-core view.rs `MachineChip`, CDXC:RemoteMachines 2026-11-15 in
      // sidebar_view/merged.rs).
      const machineIds = [...new Set((merged.copies.get(item.projectId) ?? []).map((copy) => copy.machineId))];
      const withMachines =
        machineIds.length > 1 || (machineIds.length > 0 && merged.computerCount > 1) ? { ...item, machineIds } : item;
      const copy = creatingCopy(merged, item.projectId);
      if (copy === null || (copy.machineId === listMachineId && copy.projectId === item.projectId)) return withMachines;
      const theirs = summaryOf(copy.machineId);
      return {
        ...withMachines,
        actionTarget: copy,
        closeTarget: merged.copies.get(item.projectId)?.[0],
        agents: theirs?.agents ?? item.agents,
        quickActions: theirs?.quickActionsByProject[copy.projectId] ?? [],
      };
    }
    if (item.type === 'GROUP_HEADER') {
      const copy = merged.copies.get(item.projectId)?.[0];
      if (copy === undefined || (copy.machineId === listMachineId && copy.projectId === item.projectId)) return item;
      return { ...item, actionTarget: copy };
    }
    return item;
  });
}

/** The open session's id in the one list's summary, on whichever computer it runs; null when the list has it not. */
function focusedInMerged(merged: MergedComputers, focused: string | null): string | null {
  if (focused === null) return null;
  for (const [, origin] of merged.origins) {
    if (focused === `${origin.machineId}:${origin.session.sessionId}`) return origin.session.sessionId;
  }
  return null;
}

/** The one list's summary as the shown Space and the tag filter leave it. */
function shownOfMerged(
  merged: MergedComputers,
  shown: Pick<DrawerListInput, 'selectedSpaceId' | 'tagFilters'> & { nowMs: number; focusedSessionId: string | null },
): GhostexMobileSummary {
  const { nowMs, focusedSessionId } = shown;
  return withTagFilter(
    filterSummaryForSpace(merged.summary, shown.selectedSpaceId, { nowMs, focusedSessionId }),
    shown.tagFilters,
  );
}

/**
 * The sessions the one list of every computer holds in the shown Space under the tag filter, each as its own computer
 * lists it, for "Waiting for you" above that list (`mergedTriageWaits`). `null`: the list is the selected computer's
 * alone.
 */
export function everyComputerSessions(
  input: Parameters<typeof everyComputerList>[0] &
    Pick<DrawerListInput, 'nowMs' | 'selectedSessionKey' | 'tagFilters'>,
  selected: MachineRecord,
): SessionOrigin[] | null {
  const merged = everyComputerList(input, selected);
  if (merged === null) return null;
  const { sessions } = shownOfMerged(merged, {
    selectedSpaceId: input.selectedSpaceId,
    tagFilters: input.tagFilters,
    nowMs: input.nowMs ?? Date.now(),
    focusedSessionId: focusedInMerged(merged, input.selectedSessionKey ?? null),
  });
  return sessions.flatMap((session) => merged.origins.get(session) ?? []);
}

/** The one list of every computer, drawn with the selected computer's folds. */
function mergedBlocks(input: DrawerListInput, selected: MachineRecord, merged: MergedComputers): DrawerBlock[] {
  const nowMs = input.nowMs ?? Date.now();
  const { collapse } = input;
  const focusedSessionId = focusedInMerged(merged, input.selectedSessionKey ?? null);
  const summary = shownOfMerged(merged, {
    selectedSpaceId: input.selectedSpaceId,
    tagFilters: input.tagFilters,
    nowMs,
    focusedSessionId,
  });
  const items = withoutSectionLabels(
    buildDrawerItems({
      machineId: selected.id,
      nowMs,
      activeSessionId: focusedSessionId,
      expandedDraftSessionKeys: new Set(collapse.expandedDraftSessionKeysByMachine?.[selected.id] ?? []),
      summary,
      expandedProjectKeys: new Set(collapse.expandedProjectsByMachine[selected.id] ?? []),
      expandedCollectionIds: new Set(collapse.expandedCollectionsByMachine[selected.id] ?? []),
      expandedGroupKeys: new Set(collapse.expandedGroupsByMachine[selected.id] ?? []),
      collapsedSessionKindKeys: new Set(collapse.collapsedSessionKindsByMachine[selected.id] ?? []),
      expandedParkedSessionKeys: new Set(collapse.expandedParkedSessionKeysByMachine?.[selected.id] ?? []),
      expandedCoordinatorKeys: new Set(collapse.expandedCoordinatorsByMachine?.[selected.id] ?? []),
      expandedCoordinatorOlderKeys: new Set(collapse.expandedCoordinatorOlderByMachine?.[selected.id] ?? []),
      autopilotRows: 'apart',
    }),
  );
  if (items.length === 0) {
    if ((input.tagFilters?.length ?? 0) > 0) return [tagFilterEmptyBlock(selected.id, input.tagFilterLabel)];
    const copy = input.selectedSpaceId === ACTIVE_SPACE_ID ? StateCardCopy.activeProjectsEmpty : StateCardCopy.empty;
    return [rowBlock(selected.id, stateCardItem('empty', copy.title, copy.body, 'actionHint' in copy ? copy.actionHint : ''))];
  }
  const restored = withOrigins(
    items,
    merged,
    selected.id,
    (machineId) => input.inventoriesByMachineId[machineId]?.summary ?? null,
  );
  const namedBlocks = nameHomeMachineRows(
    blocksFromItems(selected.id, restored),
    selected.id,
    input.machines,
    input.pickedShortNames,
  );
  return namedBlocks;
}

/**
 * Ghostex AI's per-computer rows (mirroring gx-core `sidebar_view/chief.rs` `order_machine_kind`,
 * `name_home_chief_rows`): each computer's Ask Ghostex AI row and each computer's Autopilot supervisor row reads its
 * computer's name with the computer's icon, this computer's row first, the others after it in list order, each with
 * its threads under it.
 */
function nameHomeMachineRows(
  blocks: DrawerBlock[],
  leadMachineId: string,
  machines: readonly MachineRecord[],
  pickedShortNames: DrawerListInput['pickedShortNames'] = {},
): DrawerBlock[] {
  /*
   * CDXC:RemoteMachines 2026-12-05 SEE-ALSO: the user's decision in packages/gx-core/src/computer_short_names.rs
   * ("Short computer names for Ghostex AI threads too please and let the user pick those names please"): each row
   * reads its computer's short name, and its long-press menu's title keeps the full name.
   */
  const machineFold = (item: SessionItem): MachineFoldInfo => {
    // The computer's own name (`machineName`, without the Easy Connect mark the list's labels carry).
    const record = machines.find((entry) => entry.id === item.machineId);
    const full = record === undefined ? item.machineId : machineName(record);
    const what = item.session.isChief ? CHIEF_LABEL : AUTOPILOT_SUPERVISOR_LABEL;
    return {
      role: 'machine',
      machineLabel: computerShortName(full, pickedShortNames[item.machineId]),
      machineId: item.machineId,
      title: `${what} on ${full}`,
    };
  };
  const subtreeEnd = (items: readonly DrawerItem[], rootIdx: number): number => {
    let sub = rootIdx + 1;
    while (sub < items.length) {
      const subItem = items[sub];
      const subDepth =
        subItem.type === 'SESSION'
          ? (subItem.nesting?.depth ?? 0)
          : subItem.type === 'COORDINATOR_OLDER'
            ? subItem.depth + 1
            : 0;
      if (subDepth <= 0) break;
      sub += 1;
    }
    return sub;
  };
  const nameCard = (card: ProjectCardBlock): ProjectCardBlock => {
    if (card.header.isHome !== true) return card;
    const chiefRows = nameMachineRows([...card.children], (item) => item.session.isChief);
    return { ...card, children: nameMachineRows(chiefRows, (item) => item.isAutopilotSupervisor === true) };
  };
  /*
   * CDXC:Chief 2026-11-27 DECISION:
   * User (Q5286, Q5287 B): Main Hub is Ghostex AI, and each computer's agent is its own row showing only the computer's
   * name, with the computer's icon. The "+N" fold of the other computers' Ask Ghostex AI rows is gone: this computer's
   * row comes first, then the others in list order, each with its threads under it. Mirrors gx-core
   * sidebar_view/chief.rs (`order_machine_kind`, `name_home_chief_rows`).
   *
   * CDXC:Chief 2026-11-29 DECISION:
   * User (from the phone, approved on a Live page): "Pls make auto pilot sessions show like ghostex ai sessions for
   * each machine". The Autopilot section lists one row per computer named by its computer with its icon, as the Pinned
   * Ghostex AI rows do; the "Autopilot supervisor" parent row with its "+N" fold is gone, on the phone and the desktop.
   * Supersedes the 2026-11-24 fold that Autopilot kept after the Ghostex AI rows lost theirs.
   */
  function nameMachineRows(children: DrawerItem[], matches: (item: SessionItem) => boolean): DrawerItem[] {
    const indices: number[] = [];
    for (let i = 0; i < children.length; i++) {
      const item = children[i];
      if (item.type === 'SESSION' && (item.nesting?.depth ?? 0) === 0 && matches(item)) indices.push(i);
    }
    if (indices.length === 0) return children;
    const onLead = (idx: number): boolean => {
      const item = children[idx];
      return item.type === 'SESSION' && item.machineId === leadMachineId;
    };
    const named = namedPerMachine(children, indices);
    // This computer's rows first, then each other computer's in list order; a computer's named row leads its own.
    const byMachine = [...indices.filter(onLead), ...indices.filter((idx) => !onLead(idx))];
    const machineOf = (idx: number): string => {
      const item = children[idx];
      return item.type === 'SESSION' ? item.machineId : '';
    };
    const machineOrder = [...new Set(byMachine.map(machineOf))];
    const ordered = machineOrder.flatMap((machineId) => {
      const own = byMachine.filter((idx) => machineOf(idx) === machineId);
      return [...own.filter((idx) => named.has(idx)), ...own.filter((idx) => !named.has(idx))];
    });
    const moved = new Set<number>();
    const rows: DrawerItem[] = [];
    for (const idx of ordered) {
      const end = subtreeEnd(children, idx);
      for (let sub = idx; sub < end; sub++) {
        moved.add(sub);
        const item = children[sub];
        rows.push(
          sub === idx && item.type === 'SESSION' && named.has(idx) ? { ...item, machineFold: machineFold(item) } : item,
        );
      }
    }
    const anchor = indices[0];
    return [
      ...children.slice(0, anchor).filter((_, idx) => !moved.has(idx)),
      ...rows,
      ...children.slice(anchor).filter((_, idx) => !moved.has(anchor + idx)),
    ];
  }
  /*
   * One row per computer reads its computer's name: after a usage-limit switch Autopilot starts a new supervisor and
   * keeps the old one asleep in the same project (gxserver autopilot_judge.rs), so a computer can have two. The awake
   * one is named (else the newest); any other keeps its own title. Mirrors gx-core chief.rs `named_per_machine`.
   */
  function namedPerMachine(children: readonly DrawerItem[], indices: readonly number[]): Set<number> {
    const best = new Map<string, number>();
    const rank = (idx: number): [number, number] => {
      const item = children[idx];
      if (item.type !== 'SESSION') return [0, 0];
      const created = Date.parse(item.session.createdAt);
      return [item.session.isSleeping ? 0 : 1, Number.isNaN(created) ? 0 : created];
    };
    for (const idx of indices) {
      const item = children[idx];
      if (item.type !== 'SESSION') continue;
      const current = best.get(item.machineId);
      if (current === undefined) {
        best.set(item.machineId, idx);
        continue;
      }
      const [awake, created] = rank(idx);
      const [bestAwake, bestCreated] = rank(current);
      if (awake > bestAwake || (awake === bestAwake && created > bestCreated)) best.set(item.machineId, idx);
    }
    return new Set(best.values());
  }
  return blocks.map((block) => {
    if (block.kind === 'project') return { ...block, card: nameCard(block.card) };
    if (block.kind === 'collection') return { ...block, projects: block.projects.map(nameCard) };
    return block;
  });
}

/** What an Autopilot supervisor row is, in its menu's title once the row reads its computer's name (gx-core chief.rs). */
const AUTOPILOT_SUPERVISOR_LABEL = 'Autopilot supervisor';

/**
 * The computers the Autopilot list reads: the selected one, and every other one connected now, as the one list of
 * every computer reads them (`everyComputerList`).
 */
function autopilotComputers(
  input: Pick<DrawerListInput, 'machines' | 'inventoriesByMachineId'>,
  selectedId: string | null,
): GhostexMobileSummary[] {
  return input.machines.flatMap((machine) => {
    const inventory = input.inventoriesByMachineId[machine.id];
    const summary = inventory?.summary ?? null;
    if (summary === null || (machine.id !== selectedId && inventory?.lastError !== null)) return [];
    return [summary];
  });
}

/**
 * The Autopilot entry above the list (SessionsScreen.tsx): `null` while no computer has an Autopilot row, which hides
 * it; else what its rows wait on the user for (a question, an approval, a red or a pink row), which its dot shows.
 * Working and background work are left out: the entry's dot only asks for the user.
 */
export function autopilotEntryStatus(
  input: Pick<DrawerListInput, 'machines' | 'inventoriesByMachineId'>,
  selectedId: string | null,
): TileStatusCounts | null {
  let total: TileStatusCounts | null = null;
  for (const summary of autopilotComputers(input, selectedId)) {
    const rows = visibleSessions(summary.sessions).filter(isAutopilotRowOf(summary));
    if (rows.length === 0) continue;
    const counts = countTileStatus(rows, summary.capabilities);
    const sum: TileStatusCounts = total ?? { ...NO_TILE_STATUS };
    total = {
      ...sum,
      approvalCount: sum.approvalCount + counts.approvalCount,
      failedCount: sum.failedCount + counts.failedCount,
      questionCount: sum.questionCount + counts.questionCount,
      attentionCount: sum.attentionCount + counts.attentionCount,
    };
  }
  return total;
}

/**
 * The Autopilot list: only Autopilot's rows, one per computer named by its computer (`nameHomeMachineRows`), this
 * computer's first, each with the threads it started, and no header, Space, workspace's Spaces, tag filter or project
 * around them. Every connected computer's rows show, with Separate by machine on too.
 *
 * CDXC:Autopilot 2026-12-05 SEE-ALSO: the user's decision in packages/gx-core/src/sidebar_view/chief.rs
 * `split_autopilot_rows` ("i think we only show the autopilot rows when i click on autopilot new icon in the rail that
 * shows me sidebar of autopilot threads that i can click on and see basically (like we do for hermes bots now where
 * they have their own space"). The phone has no rail and no bots list of its own (its GBots are a section of Ghostex
 * AI's card), so its Autopilot entry is a tile at the start of the Space row, where a tap switches the list as a Space
 * tile does; a tap on it again, or on a Space, brings the Project list back. Ghostex AI's card keeps only its own rows
 * (`autopilotRows: 'apart'`). Supersedes the Autopilot section under Ghostex AI (CDXC:Chief 2026-11-29 above).
 */
function autopilotBlocks(input: DrawerListInput, selected: MachineRecord): DrawerBlock[] {
  const nowMs = input.nowMs ?? Date.now();
  const { collapse } = input;
  // Active projects' rule merges every connected computer whatever Separate by machine says.
  const merged = everyComputerList({ ...input, selectedSpaceId: ACTIVE_SPACE_ID }, selected);
  const summary = merged?.summary ?? input.inventoriesByMachineId[selected.id]?.summary ?? null;
  if (summary === null) return [];
  const focused = input.selectedSessionKey ?? null;
  // The open session's id in the list's summary, on whichever computer it runs (as `mergedBlocks` finds it).
  const activeSessionId = (() => {
    if (focused === null) return null;
    if (merged === null) return focused.startsWith(`${selected.id}:`) ? focused.slice(selected.id.length + 1) : null;
    for (const [, origin] of merged.origins) {
      if (focused === `${origin.machineId}:${origin.session.sessionId}`) return origin.session.sessionId;
    }
    return null;
  })();
  const items = buildDrawerItems({
    machineId: selected.id,
    nowMs,
    activeSessionId,
    summary,
    expandedProjectKeys: new Set(),
    expandedCollectionIds: new Set(),
    expandedGroupKeys: new Set(),
    collapsedSessionKindKeys: new Set(),
    expandedCoordinatorKeys: new Set(collapse.expandedCoordinatorsByMachine?.[selected.id] ?? []),
    expandedCoordinatorOlderKeys: new Set(collapse.expandedCoordinatorOlderByMachine?.[selected.id] ?? []),
    autopilotRows: 'only',
  });
  const restored =
    merged === null
      ? items
      : withOrigins(
          items,
          merged,
          selected.id,
          (machineId) => input.inventoriesByMachineId[machineId]?.summary ?? null,
        );
  const named = nameHomeMachineRows(
    blocksFromItems(selected.id, restored),
    selected.id,
    input.machines,
    input.pickedShortNames,
  );
  return named
    .flatMap((block) =>
      block.kind === 'project'
        ? block.card.children
        : block.kind === 'collection'
          ? block.projects.flatMap((card) => card.children)
          : [],
    )
    .map((item) => ({ kind: 'row', listKey: `${selected.id}:autopilot:${item.key}`, machineId: selected.id, item }));
}
