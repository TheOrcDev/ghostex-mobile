/**
 * One block of the Sessions list (drawerModel.ts `DrawerBlock`): a project with its rows and
 * session groups, a project group with its projects, or a lone row. Laid out as the desktop
 * sidebar lays them out (apps/desktop/src/app/native_sidebar/render.rs, rows.rs, collections.rs,
 * session_group_tree.rs), at DRAWER_SCALE with 44pt touch rows, per the approved design
 * docs/2026-10-21/phone-sessions-screen/sessions-like-sidebar.html.
 *
 * Pure rendering: every action goes back to SessionsScreen through `DrawerBlockActions`, which
 * also keeps this file renderable in the web harness the screenshots come from.
 *
 * The session wall (`tileColumns`): the same blocks with each run of session rows drawn as rows of tiles
 * (`screens/wall/`); headers, group headers and other rows stay as they are.
 */

import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NoticeCard } from '../../components/common/NoticeCard';
import type { GlyphName } from '../../chat/native/cards/icons';
import type { MenuAnchor } from '../../components/sessions/ContextMenu';
import type { DrawerBlock, ProjectCardBlock } from '../../components/sessions/drawerModel';
import { projectFoldSections } from '../../components/sessions/projectFold';
import {
  CollectionHeaderRow,
  collectionHeaderTint,
  ds,
  GroupHeaderRow,
  HEADER_CHEVRON_INSET,
  inkStyleSheets,
  ProjectEmptyRow,
  ProjectHeaderRow,
  projectRailColor,
  SessionListToggleRow,
  TOUCH_ROW_HEIGHT,
  useSidebarInk,
} from '../../components/sessions/rows';
import { SessionKindLabelRow } from '../../components/sessions/SectionKindLabelRow';
import { ChiefPlaceholderRow } from '../../components/sessions/ChiefRow';
import { ProjectFolderRows, ProjectFoldersChip } from '../../components/sessions/ProjectFolders';
import { machineDisplayLabel, useMachinesStore } from '../../machines/store';
import SessionRow, { treeAnchorBelowRow } from '../../components/sessions/SessionRow';
import type { WorkChipActions } from '../../components/sessions/WorkChips';
import { sessionLinksDisplay } from '../../chat/native/sessionLinks';
import type {
  CollectionHeaderItem,
  DrawerItem,
  GroupHeaderItem,
  ProjectHeaderItem,
  SessionItem,
  SessionKindLabelItem,
  StateCardItem,
} from '../../contract/grouping';
import type { GhostexAgentLauncher, GhostexMobileSummary } from '../../contract/mobileSummary';
import { colorWithOpacity } from '../../theme/palette';
import type { SidebarAppearance } from '../../theme/sidebarAppearance';
import { tileRuns } from '../wall/layout';
import SessionTile from '../wall/SessionTile';
import WallTileRow from '../wall/WallTileRow';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';

export type DrawerBlockActions = {
  toggleProject: (machineId: string, header: ProjectHeaderItem) => void;
  toggleCollection: (machineId: string, header: CollectionHeaderItem) => void;
  toggleGroup: (machineId: string, item: GroupHeaderItem) => void;
  toggleSessionKind: (machineId: string, item: SessionKindLabelItem) => void;
  toggleCoordinator: (machineId: string, item: SessionItem) => void;
  toggleCoordinatorOlder: (machineId: string, coordinatorKey: string) => void;
  openSession: (machineId: string, item: SessionItem) => void;
  sessionMenu: (machineId: string, item: SessionItem, anchor: MenuAnchor) => void;
  projectMenu: (machineId: string, header: ProjectHeaderItem) => void;
  collectionMenu: (machineId: string, header: CollectionHeaderItem) => void;
  groupMenu: (machineId: string, item: GroupHeaderItem) => void;
  /** Only the Parked heading has a menu. */
  parkedMenu: (machineId: string, item: SessionKindLabelItem) => void;
  launchPrimary: (machineId: string, header: ProjectHeaderItem, agent: GhostexAgentLauncher) => void;
  createProjectTerminal: (machineId: string, header: ProjectHeaderItem) => void;
  createGroupTerminal: (machineId: string, item: GroupHeaderItem) => void;
  agentMenu: (machineId: string, header: ProjectHeaderItem) => void;
  /** The slashed computer of a project whose folder is missing: its sheet (contract/folderProblem.ts). */
  folderMark: (machineId: string, header: ProjectHeaderItem) => void;
  /** A press on one of a project's folder rows (components/sessions/ProjectFolders.tsx): its menu; null is the main folder. */
  folderMenu: (machineId: string, header: ProjectHeaderItem, folder: string | null) => void;
  /** Main Hub's "Start here" row: starts the computer's Chief of Staff on its default agent. */
  openHomeChief: (machineId: string, header: ProjectHeaderItem) => void;
  /** Main Hub's "Start here" row long press: opens Earlier Chats even while no chat is open. */
  openHomeChiefMenu: (machineId: string, header: ProjectHeaderItem) => void;
  /** Main Hub's long press: what it is, Start Chief of Staff before its first open, the project's options. */
  homeMenu: (machineId: string, header: ProjectHeaderItem) => void;
  /** A state card's main button (its label is the item's `actionHint`). */
  stateCard: (machineId: string, item: StateCardItem) => void;
  /** An empty list's Try again: reads the computer again. */
  stateCardRetry: (machineId: string) => void;
  workChipActions: (machineId: string, item: SessionItem) => WorkChipActions | undefined;
};

export type DrawerBlockViewProps = {
  block: DrawerBlock;
  /** The open session's attachSessionKey (`<machineId>:<sessionId>`). */
  selectedSessionKey: string | null;
  appearance: SidebarAppearance;
  /** The neutral surface behind rows, which a status dot's ring is drawn in. */
  rowSurface: string;
  groupsOpacityPercent: number;
  /** The block's computer's latest summary (tags, links setting, Dim sleeping sessions). */
  summary: GhostexMobileSummary | null;
  /** The session a voice call on the phone is about right now, if any. */
  voiceCallSessionKey: string | null;
  primaryAgent: (header: ProjectHeaderItem) => GhostexAgentLauncher | null;
  /** A failure or connecting card the machine notice already says is drawn as nothing. */
  hideStateCard: (item: StateCardItem) => boolean;
  actions: DrawerBlockActions;
  /** The session wall: sessions as tiles, this many side by side; absent or null, the list's rows. */
  tileColumns?: number | null;
  /** The open Space's tile shows its first project's icon, so no project header draws one (spaces/firstProjectIcon.ts). */
  hideProjectIcons?: boolean;
};

const sessionKey = (machineId: string, sessionId: string): string => `${machineId}:${sessionId}`;

/** The tree line's x inside a project's fold: under the project header's chevron (session_group_tree.rs `LINE_X`). */
const FOLD_REACH = ds(12);
const TREE_LINE_X = FOLD_REACH - ds(7.5);
/** session_group_tree.rs: each session group sits 14px right of its project and 2px below what is above it. */
const GROUP_INDENT = ds(14);
const GROUP_GAP = ds(2);

export default function DrawerBlockView(props: DrawerBlockViewProps): ReactElement | null {
  const { block, actions, summary, selectedSessionKey } = props;
  const ink = useSidebarInk();
  const tree = treeInkStyles(ink);
  const machineId = block.machineId;
  const linksDisplay = sessionLinksDisplay(summary?.sidebarSessionLinks);
  const dimSleeping = summary?.dimSleepingSessions === true;

  const tileColumns = props.tileColumns ?? null;
  // Session group names are user-made; GroupHeaderRow draws them and builds its labels from them.
  const cards = block.kind === 'project' ? [block.card] : block.kind === 'collection' ? block.projects : [];
  const maskedGroupTitle = useWasmMaskedTexts(
    cards.flatMap((card) => card.children.flatMap((child) => (child.type === 'GROUP_HEADER' ? [child.title] : []))),
  );

  /**
   * Where a header's creating actions go: in the one list of every computer, the copy of the entry a session last
   * started in (`actionTarget`, contract/mergedComputers.ts), as the desktop's header does; else the list's own.
   */
  const acting = <H extends ProjectHeaderItem | GroupHeaderItem>(header: H): [string, H] =>
    header.actionTarget === undefined
      ? [machineId, header]
      : [header.actionTarget.machineId, { ...header, projectId: header.actionTarget.projectId }];

  // A row of the one list of every computer acts on its own computer (contract/mergedComputers.ts).
  const sessionRow = (item: SessionItem, tag?: string, treeAnchor?: number): ReactElement => {
    const rowMachineId = item.machineId;
    const key = sessionKey(rowMachineId, item.session.sessionId);
    return (
      <SessionRow
        key={item.key}
        session={item.session}
        capabilities={item.capabilities}
        active={selectedSessionKey === key || item.nesting?.containsActive === true}
        expandedGroupSurface={props.rowSurface}
        sidebarBackground={props.appearance.background}
        sidebarForeground={props.appearance.foreground}
        inCard
        customSessionTags={summary?.customSessionTags}
        nesting={item.nesting}
        treeAnchor={treeAnchor}
        coordinatorBadge={item.coordinatorBadge}
        worktree={item.worktree}
        threadProject={item.threadProject}
        onToggleThreads={() => actions.toggleCoordinator(machineId, item)}
        machineFold={item.machineFold}
        workActions={actions.workChipActions(rowMachineId, item)}
        sessionLinksDisplay={linksDisplay}
        dimSleeping={dimSleeping}
        voiceCall={props.voiceCallSessionKey === key}
        openerTag={tag}
        machineId={rowMachineId}
        onPress={() => actions.openSession(rowMachineId, item)}
        onMenu={(anchor) => actions.sessionMenu(rowMachineId, item, anchor)}
      />
    );
  };

  const childRow = (child: DrawerItem, header: ProjectHeaderItem, treeAnchor?: number): ReactElement | null => {
    switch (child.type) {
      case 'PROJECT_EMPTY': {
        // The project's remembered agent, the header's launch (GitHub #1426); a terminal only when no agent is offered.
        const primaryAgent = props.primaryAgent(header);
        return (
          <ProjectEmptyRow
            key={child.key}
            text={child.text}
            onPress={() =>
              primaryAgent !== null
                ? actions.launchPrimary(...acting(header), primaryAgent)
                : actions.createProjectTerminal(...acting(header))
            }
          />
        );
      }
      case 'SESSION':
        return sessionRow(child, undefined, treeAnchor);
      case 'SESSION_KIND_LABEL':
        return (
          <SessionKindLabelRow
            key={child.key}
            label={child.label}
            collapsed={child.collapsed}
            status={child.status}
            active={child.status.sessionIds.some((id) => sessionKey(machineId, id) === selectedSessionKey)}
            ringColor={props.rowSurface}
            onPress={() => actions.toggleSessionKind(machineId, child)}
            onMenu={child.section === 'parked' ? () => actions.parkedMenu(machineId, child) : undefined}
          />
        );
      case 'COORDINATOR_OLDER':
        return (
          <SessionListToggleRow
            key={child.key}
            label={child.label}
            threadDepth={child.depth + 1}
            passingLines={child.passingLines}
            onPress={() => actions.toggleCoordinatorOlder(machineId, child.coordinatorKey)}
          />
        );
      default:
        return null;
    }
  };

  /** One grid row of the session wall (`WallTileRow`). */
  const tileRow = (key: string, items: readonly SessionItem[], columns: number): ReactElement => (
    <WallTileRow key={key} firstKey={items[0].key} columns={columns}>
      {items.map((item) => (
        <SessionTile
          key={item.key}
          item={item}
          sessionKey={sessionKey(item.machineId, item.session.sessionId)}
          appearance={props.appearance}
          onPress={() => actions.openSession(item.machineId, item)}
          onMenu={(anchor) => actions.sessionMenu(item.machineId, item, anchor)}
        />
      ))}
    </WallTileRow>
  );

  /** A fold's rows as units: each a row, or on the session wall each run of sessions as rows of tiles. */
  const foldUnits = (items: readonly DrawerItem[], header: ProjectHeaderItem): ReactElement[] => {
    const asRow = (child: DrawerItem, treeAnchor?: number): ReactElement[] => {
      const row = childRow(child, header, treeAnchor);
      return row === null ? [] : [row];
    };
    if (tileColumns === null) {
      // A thread's tree line rises to the icon of the row above it, past the lines under that row's first (its
      // worktree's branch, its links line).
      return items.flatMap((child, index) => {
        const above = index > 0 ? items[index - 1] : undefined;
        const treeAnchor =
          child.type === 'SESSION' && above?.type === 'SESSION'
            ? treeAnchorBelowRow(
                above.session,
                linksDisplay,
                actions.workChipActions(above.machineId, above) !== undefined,
                above.worktree ?? above.threadProject,
                above.nesting?.cleanupInBanner === true,
              )
            : undefined;
        return asRow(child, treeAnchor);
      });
    }
    return tileRuns(items, tileColumns).flatMap((run) =>
      run.kind === 'tiles' ? [tileRow(run.key, run.items, tileColumns)] : asRow(run.item),
    );
  };

  /**
   * A project's open rows, then its session groups indented under it with a tree line from under
   * the project's chevron to each group's header (desktop session_group_tree.rs `project_tree`).
   * A group's rows are the GROUP_HEADER's following rows of the same group (`projectFoldSections`).
   */
  const projectFold = (card: ProjectCardBlock): ReactElement => {
    const sections = projectFoldSections(card.children);
    const own = foldUnits(sections.own, card.header);
    const groups = sections.groups.map((group) => ({ header: group.header, rows: foldUnits(group.rows, card.header) }));
    if (groups.length === 0) return <View style={styles.rows}>{own}</View>;
    return (
      <View style={styles.fold}>
        <View style={styles.foldPart}>
          <View style={styles.rows}>{own}</View>
          <View pointerEvents="none" style={[styles.treeLine, tree.line, { top: 0, bottom: 0 }]} />
        </View>
        {groups.map(({ header, rows }, index) => {
          const last = index === groups.length - 1;
          return (
            <View key={header.key} style={[styles.foldPart, styles.groupPart]}>
              <GroupHeaderRow
                title={maskedGroupTitle(header.title)}
                collapsed={header.collapsed}
                containsActive={header.containsActive}
                status={header.status}
                onPress={() => actions.toggleGroup(machineId, header)}
                onMenu={() => actions.groupMenu(...acting(header))}
                onCreateTerminal={() => actions.createGroupTerminal(...acting(header))}
              />
              {!header.collapsed && rows.length > 0 ? <View style={styles.rows}>{rows}</View> : null}
              <View
                pointerEvents="none"
                style={[
                  styles.treeLine,
                  tree.line,
                  last ? { top: 0, height: GROUP_GAP + TOUCH_ROW_HEIGHT / 2 } : { top: 0, bottom: 0 },
                ]}
              />
              <View pointerEvents="none" style={[styles.treeBranch, tree.line]} />
            </View>
          );
        })}
      </View>
    );
  };

  /** A project block: the header, then (open) its fold. `inCollection` drops the 18px block indent (collections.rs). */
  const projectCard = (card: ProjectCardBlock, inCollection: boolean): ReactElement => {
    const header = card.header;
    const primaryAgent = props.primaryAgent(header);
    return (
      <View
        key={`card:${header.key}`}
        style={[
          inCollection ? styles.projectInCollection : styles.projectTopLevel,
          inCollection && !header.collapsed ? styles.projectInCollectionOpen : null,
        ]}
      >
        <ProjectHeaderRow
          title={header.title}
          icon={header.icon}
          collapsed={header.collapsed}
          containsActive={header.containsActive}
          workingCount={header.workingCount}
          attentionCount={header.attentionCount}
          questionCount={header.questionCount}
          approvalCount={header.approvalCount}
          backgroundWorkCount={header.backgroundWorkCount}
          awakeCount={header.awakeCount}
          primaryAgent={primaryAgent}
          folderProblem={header.folderProblem}
          onFolderMark={() => actions.folderMark(machineId, header)}
          foldersChip={<ProjectFoldersChip machineId={machineId} header={header} />}
          onToggle={() => actions.toggleProject(machineId, header)}
          onMenu={() => actions.projectMenu(...acting(header))}
          onLaunchPrimary={() => {
            if (primaryAgent !== null) actions.launchPrimary(...acting(header), primaryAgent);
          }}
          onCreateTerminal={() => actions.createProjectTerminal(...acting(header))}
          onOpenAgentMenu={() => actions.agentMenu(...acting(header))}
          home={header.isHome === true ? { onMenu: () => actions.homeMenu(machineId, header) } : undefined}
          noProject={header.isNoProject === true}
          hideIcon={props.hideProjectIcons}
        />
        {/* Ghostex AI before Chief of Staff's first open: its row's place (ChiefRow.tsx). */}
        {header.isHome === true && !header.collapsed && header.chief === null ? (
          <ChiefPlaceholderRow
            onPress={() => actions.openHomeChief(machineId, header)}
            onLongPress={() => actions.openHomeChiefMenu(machineId, header)}
            machineId={machineId}
            machineLabel={homeMachineLabel(machineId)}
          />
        ) : null}
        {/* The folders are this list's own copy's, so their menu acts there, not on `actionTarget`. */}
        <ProjectFolderRows
          machineId={machineId}
          header={header}
          onMenu={(folder) => actions.folderMenu(machineId, { ...header, actionTarget: undefined }, folder)}
        />
        {!header.collapsed && card.children.length > 0 ? projectFold(card) : null}
      </View>
    );
  };

  if (block.kind === 'project') return projectCard(block.card, false);
  if (block.kind === 'collection') {
    const header = block.header;
    // collections.rs: the rail and the header band are the project group's color at 18%.
    const tint = colorWithOpacity(
      collectionHeaderTint(header.color, props.appearance.background),
      props.groupsOpacityPercent,
    );
    const rail = colorWithOpacity(
      projectRailColor(header.color, props.appearance.background),
      props.groupsOpacityPercent,
    );
    return (
      <View style={[styles.collection, header.collapsed ? styles.collectionClosed : null]}>
        <View
          pointerEvents="none"
          style={[
            styles.collectionRail,
            header.collapsed ? styles.collectionRailClosed : null,
            { backgroundColor: rail },
          ]}
        />
        <View style={[styles.collectionBand, { backgroundColor: tint }]}>
          <CollectionHeaderRow
            title={header.title}
            collapsed={header.collapsed}
            containsActive={header.containsActive}
            workingCount={header.workingCount}
            attentionCount={header.attentionCount}
            questionCount={header.questionCount}
            approvalCount={header.approvalCount}
            backgroundWorkCount={header.backgroundWorkCount}
            awakeCount={header.awakeCount}
            onPress={() => actions.toggleCollection(machineId, header)}
            onMenu={() => actions.collectionMenu(machineId, header)}
          />
        </View>
        {!header.collapsed && block.projects.length > 0 ? (
          <View style={styles.collectionBody}>{block.projects.map((card) => projectCard(card, true))}</View>
        ) : null}
      </View>
    );
  }
  const { item } = block;
  if (item.type === 'STATE_CARD') {
    if (props.hideStateCard(item)) return null;
    return (
      <View style={styles.stateCard}>
        <NoticeCard
          icon={STATE_CARD_ICON[item.variant]}
          title={item.title}
          detail={item.body}
          action={
            item.actionHint.length > 0
              ? { label: item.actionHint, onPress: () => actions.stateCard(machineId, item) }
              : null
          }
          // An empty list (not the tag filter's, whose button clears it) can also be read again.
          secondaryAction={
            item.variant === 'empty' && item.tagFilter !== true
              ? { label: 'Try again', onPress: () => actions.stateCardRetry(machineId) }
              : null
          }
        />
      </View>
    );
  }
  if (item.type === 'PROJECT_EMPTY') return <ProjectEmptyRow text={item.text} />;
  // The Autopilot list's rows stand on their own, where a project's open rows sit (drawerModel.ts `autopilotBlocks`).
  if (item.type === 'SESSION')
    return tileColumns === null ? (
      <View style={styles.loneRow}>{sessionRow(item)}</View>
    ) : (
      tileRow(item.key, [item], tileColumns)
    );
  if (item.type === 'COORDINATOR_OLDER')
    return (
      <View style={styles.loneRow}>
        <SessionListToggleRow
          label={item.label}
          threadDepth={item.depth + 1}
          passingLines={item.passingLines}
          onPress={() => actions.toggleCoordinatorOlder(machineId, item.coordinatorKey)}
        />
      </View>
    );
  return null;
}

const STATE_CARD_ICON: Record<StateCardItem['variant'], GlyphName> = {
  noMachines: 'device-desktop',
  connecting: 'loader',
  failure: 'wifi-off',
  empty: 'inbox',
};

const styles = StyleSheet.create({
  /** A state card keeps the rows' side inset. */
  stateCard: { paddingHorizontal: 6, paddingVertical: 8 },
  /*
   * render.rs: a top-level project block is padded 18px on the left (the header box reaches back
   * 15px of it for its chevron), 5px on the right and 10px below.
   */
  projectTopLevel: {
    paddingLeft: ds(18),
    marginRight: ds(5),
    marginBottom: ds(10),
  },
  /*
   * collections.rs: a project inside a project group sits 2px rail + 10px + 8px in, its header box
   * reaching back 15px of that. Here the block is padded 18px from the rail's right edge instead,
   * which lands the header and rows on the same pixels while every box stays inside its parent
   * (Android takes no touch outside a parent's bounds).
   */
  projectInCollection: {
    paddingLeft: HEADER_CHEVRON_INSET + ds(3),
    marginBottom: ds(5),
  },
  projectInCollectionOpen: {
    marginBottom: ds(7),
  },
  /* A row with no project around it, on the pixels it has under a top-level project. */
  loneRow: {
    paddingLeft: ds(18 + 3),
    paddingRight: ds(5 + 3),
  },
  /* rows.rs: the open rows, 3px in from each side (session_list.rs SESSION_INSET_X) and 3px below. */
  rows: {
    paddingHorizontal: ds(3),
    paddingBottom: ds(3),
  },
  /* session_group_tree.rs `reach_left`: the fold reaches 12px left so the tree line sits inside it. */
  fold: {
    marginLeft: -FOLD_REACH,
  },
  foldPart: {
    position: 'relative',
    paddingLeft: FOLD_REACH,
  },
  groupPart: {
    paddingTop: GROUP_GAP,
    paddingLeft: FOLD_REACH + GROUP_INDENT,
  },
  treeLine: {
    position: 'absolute',
    left: TREE_LINE_X,
    width: ds(1),
  },
  /* The turn towards a group's header, ending just short of its chevron. */
  treeBranch: {
    position: 'absolute',
    left: TREE_LINE_X,
    top: GROUP_GAP + TOUCH_ROW_HEIGHT / 2 - ds(0.5),
    width: ds(6),
    height: ds(1),
  },
  /* collections.rs: 3px left and 5px right of the list, 10px below, after the 2px rail. */
  collection: {
    marginLeft: ds(3),
    marginRight: ds(5),
    marginBottom: ds(10),
    paddingBottom: ds(5),
    paddingLeft: ds(2),
  },
  collectionClosed: {
    paddingBottom: 0,
  },
  collectionRail: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: ds(5),
    width: ds(2),
  },
  collectionRailClosed: {
    bottom: 0,
  },
  /* The header band runs from the rail across the whole block. */
  collectionBand: {},
  collectionBody: {
    paddingTop: ds(5),
  },
});

/** The tree line in the list's ink (session_group_tree.rs `line_color`). */
const treeInkStyles = inkStyleSheets((ink) => StyleSheet.create({ line: { backgroundColor: ink.threadLine } }));

/** A computer's name, as Ghostex AI's row before its first open shows it (CDXC:Chief 2026-11-27, Q5287 B). */
function homeMachineLabel(machineId: string): string | undefined {
  const record = useMachinesStore.getState().machines.find((machine) => machine.id === machineId);
  return record === undefined ? undefined : machineDisplayLabel(record);
}
