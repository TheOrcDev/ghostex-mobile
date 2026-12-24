/**
 * The Sessions screen's overlays: the menus, sheets and dialogs its `overlay` state opens (a session's, a project's,
 * the app menu with Sort & Filter, the computer picker, the agent menu and the project sheet), the Unified list's own
 * and the Cloud Box start prompt. Moved from src/screens/SessionsScreen.tsx, which keeps the state and the handlers.
 */

import { useEffect, type ReactNode } from 'react';
import { Platform } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { openTailscaleOrDownload } from '../../app/tailscale';
import SessionLinksSheet from '../../chat/native/SessionLinksSheet';
import { openSessionTab } from '../../chat/native/sessionShell';
import { ProjectPickerSheet } from '../../chat/native/composer/ProjectPickerSheet';
import { cloudBoxRowMenu } from '../../cloudBoxes/rowMenu';
import { runPhoneBoxStart, type PhoneBoxStart } from '../../cloudBoxes/phoneStartFlow';
import { cloudWhereItems } from '../../cloudBoxes/whereMenu';
import {
  cancelDelayedSendCommand,
  closeAfterDoneCommand,
  createAgentCommand,
  delayedSendCommand,
  relocateProjectCommand,
  removeProjectCommand,
} from '../../commands/ghostexCli';
import ActionSheet, { type ActionSheetItem } from '../../components/common/ActionSheet';
import type { Notice } from '../../components/common/NoticeToast';
import DetailsSheet from '../../components/common/DetailsSheet';
import LogsSheet from '../../components/common/LogsSheet';
import PromptDialog from '../../components/common/PromptDialog';
import {
  railMenuItems,
  type RailEntry,
  type useLiveMenuAnchor,
} from '../../components/common/verticalBar/VerticalBarArea';
import ConnectionsSheet from '../../components/sessions/ConnectionsSheet';
import ContextMenu, { type ContextMenuItem } from '../../components/sessions/ContextMenu';
import { ProjectMachineIcons } from '../../components/sessions/rows';
import { projectFolderLabel } from '../../components/sessions/ProjectFolders';
import DelayedSendDialog from '../../components/sessions/DelayedSendDialog';
import { ChevronLeftGlyph, FilterGlyph } from '../../components/sessions/icons';
import type { useConnectionEntries } from '../../components/sessions/useConnectionEntries';
import ExportTranscriptSheet from '../../components/terminal/ExportTranscriptSheet';
import { HOME_LABEL } from '../../contract/chief';
import { stateWithCollectionTitle } from '../../contract/collectionsState';
import { folderAskAiPrompt, folderFixedWords, type FolderProblemView } from '../../contract/folderProblem';
import { resolveGitHostProvider } from '../../contract/gitProvider';
import RecentProjectsSheet from './RecentProjectsSheet';
import { machineSessionCounts, tileStatusLines, type TileStatusCounts } from '../../contract/grouping';
import type { GhostexMobileSummary } from '../../contract/mobileSummary';
import type { ProjectSessionOrder } from '../../contract/mobileSummary/session';
import { ProgressCopy, ProjectRenameCopy, RenameCopy, SessionNoteCopy, StateCardCopy } from '../../copy';
import type { MachineInventory } from '../../inventory/store';
import LinksSheet from '../../links/LinksSheet';
import { refreshProjectAutopilot } from '../../machines/projectAutopilot';
import { machineDisplayLabel, machineName, type MachineRecord } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import { closeAfterDoneOnIn } from '../../sessions/delayedActionsSwitch';
import { renameInitialTitle, runSessionCommand as runSessionCommandOnMachine } from '../../sessions/sessionCommands';
import { setGroupSessionsByTags } from '../../settingsSync/groupingSwitch';
import { setSidebarSetting } from '../../settingsSync/settingsSync';
import { currentSessionOrderComputer } from '../../settingsSync/sessionOrderComputer';
import { currentSidebarOrganization, takesProjectSessionOrder } from '../../settingsSync/sidebarOrganization';
import type { Appearance } from '../../theme/useAppearance';
import CoordinatorDetailsSheet from './CoordinatorDetailsSheet';
import CoordinatorPlaybookSheet from './CoordinatorPlaybookSheet';
import { moveChatToProject, moveToProjectChoicesNow } from './move-to-project';
import { newSessionSheetChoicesNow } from './new-session-place';
import NewCoordinatorSheet from './NewCoordinatorSheet';
import {
  NONE,
  sessionTitle,
  type Overlay,
} from './session-actions';
import type { useSessionsScreenActions } from './use-sessions-screen-actions';
import type { useSessionsScreenMenus } from './use-sessions-screen-menus';
import { SHOW_ONLY_TAGGED_LABEL, showOnlyTaggedItems, showOnlyTaggedRow } from './sort-filter-tags';
import WorkLinkPicker from './work-link-picker';
import { useWasmMaskedText } from '../../broadcast/wasmMask';

/** A Space or computer tile's counts for its long-press menu's subtitle (grouping.ts `tileStatusLines`). */
export function tileCountsLine(counts: TileStatusCounts | undefined): string | undefined {
  const lines = counts === undefined ? [] : tileStatusLines(counts);
  return lines.length > 0 ? lines.join(' · ') : undefined;
}

/** What the Sort & Filter menu reads: the selected computer's organized summary and the Project list's tag filter. */
export type SortFilterInputs = {
  summary: GhostexMobileSummary | null;
  hideProjects: boolean;
  offeredTagFilters: readonly string[];
  tagFilters: readonly string[];
  tagLabel: (tag: string) => string;
};

/** The Session order the menu shows, read from the same computer that decides whether it shows; null hides it. */
function projectSessionOrderShown(orderSummary: GhostexMobileSummary | null): ProjectSessionOrder | null {
  return takesProjectSessionOrder(orderSummary) ? currentSidebarOrganization(orderSummary).projectSessionOrder : null;
}

const SESSION_ORDERS = [
  ['recent', 'Recent activity'],
  ['alphabetical', 'Alphabetical'],
  ['created', 'Created'],
] as const;
// Manual first, as the desktop's Sort & Filter lists it: the default since 2026-12-22 (gx-core sidebar_view/inputs.rs).
const PROJECT_ORDERS = [['manual', 'Manual'], ...SESSION_ORDERS] as const;
const PINNED_ORDERS = [
  ['manual', 'Manual'],
  ['recent', 'Last updated'],
] as const;

/**
 * The desktop's More › Sort & Filter (gx-core sidebar_menu/navigation.rs `more_menu`): the view switch, the list's
 * organization (synced with the computers through Sidebar organization sync) and, in the Project list, the tag
 * filter (this phone's own, as each desktop window keeps its own). The menu stays open so a pick shows at once.
 */
function sortFilterItems(
  { summary, hideProjects, offeredTagFilters, tagFilters }: SortFilterInputs,
  unifiedOn: boolean,
  setOverlay: (overlay: Overlay) => void,
  /**
   * The Project sidebar's Session order as the main computer, else the open one, has it (sessionOrderComputer.ts);
   * null when that computer's Ghostex is older and takes none.
   */
  projectOrder: ProjectSessionOrder | null,
  order: 'session' | 'pinned' | undefined,
  foreground: string,
): ContextMenuItem[] {
  const pinnedOrder = summary?.pinnedSessionOrder === 'recent' ? 'recent' : 'manual';
  const sessionOrder = unifiedOn ? (summary?.unifiedSessionOrder ?? 'recent') : projectOrder;
  const sessionChoices = unifiedOn ? SESSION_ORDERS : PROJECT_ORDERS;
  if (order !== undefined) {
    const choices = order === 'pinned' ? PINNED_ORDERS : sessionOrder === null ? [] : sessionChoices;
    const setting =
      order === 'pinned' ? 'pinnedSessionOrder' : unifiedOn ? 'unifiedSessionOrder' : 'projectSessionOrder';
    const selected = order === 'pinned' ? pinnedOrder : sessionOrder;
    return [
      {
        kind: 'item',
        key: 'back',
        label: 'Back',
        icon: <ChevronLeftGlyph size={14} color={foreground} />,
        onPress: () => setOverlay({ kind: 'sortFilter' }),
      },
      { kind: 'separator', key: 'sep-back' },
      ...choices.map(([value, label]): ContextMenuItem => ({
        kind: 'item',
        key: `${setting}-${value}`,
        label,
        selected: selected === value,
        onPress: () => setSidebarSetting(setting, value),
      })),
    ];
  }
  const items: ContextMenuItem[] = [
    {
      kind: 'item',
      key: 'view',
      label: unifiedOn ? 'Switch to Project View' : 'Switch to Unified View',
      onPress: () => {
        setOverlay(NONE);
        setSidebarSetting('sidebarView', unifiedOn ? 'project' : 'unified');
      },
    },
    { kind: 'separator', key: 'sep-view' },
  ];
  if (unifiedOn) {
    const grouping = summary?.groupSessionsByTags === true;
    items.push(
      {
        kind: 'item',
        key: 'group-by-project',
        label: 'Group by Project',
        selected: summary?.unifiedGroupByProject === true,
        onPress: () => setSidebarSetting('unifiedGroupByProject', summary?.unifiedGroupByProject !== true),
      },
      {
        kind: 'item',
        key: 'group-by-tags',
        label: 'Group by tags',
        selected: grouping,
        onPress: () => setGroupSessionsByTags(!grouping, summary),
      },
    );
    // No Moving section while the groups are on, so no row for it either; its setting is kept.
    if (!grouping) {
      items.push({
        kind: 'item',
        key: 'moving-section',
        label: 'Moving Section',
        selected: summary?.unifiedWorkingSection !== false,
        onPress: () => setSidebarSetting('unifiedWorkingSection', summary?.unifiedWorkingSection === false),
      });
    }
  } else {
    items.push(
      {
        kind: 'item',
        key: 'group-working',
        label: 'Group working sessions',
        selected: summary?.groupWorkingSessions === true,
        onPress: () => setSidebarSetting('groupWorkingSessions', summary?.groupWorkingSessions !== true),
      },
      {
        kind: 'item',
        key: 'hide-empty',
        label: 'Hide empty projects',
        selected: hideProjects,
        onPress: () => setSidebarSetting('sidebarHideProjectsWithoutSessions', !hideProjects),
      },
    );
  }
  items.push({ kind: 'separator', key: 'sep-order' });
  items.push({
    kind: 'item',
    key: 'pinned-order',
    label: 'Pinned order',
    currentValue: PINNED_ORDERS.find(([value]) => value === pinnedOrder)?.[1],
    submenu: true,
    onPress: () => setOverlay({ kind: 'sortFilter', order: 'pinned' }),
  });
  // Older computers have no Project ordering preference. Pinned order is independent.
  if (sessionOrder !== null) {
    items.push({
      kind: 'item',
      key: 'session-order',
      label: 'Session order',
      currentValue: sessionChoices.find(([value]) => value === sessionOrder)?.[1],
      submenu: true,
      onPress: () => setOverlay({ kind: 'sortFilter', order: 'session' }),
    });
  }
  // The tag rows are their own screen, Show only tagged (CDXC:Sidebar 2026-12-05 in ./sort-filter-tags.tsx).
  if (!unifiedOn && offeredTagFilters.length > 0) {
    items.push(
      { kind: 'separator', key: 'sep-tags' },
      showOnlyTaggedRow(tagFilters.length > 0, () => setOverlay({ kind: 'sortFilterTags' })),
    );
  }
  return items;
}

export type SessionsScreenOverlaysProps = {
  overlay: Overlay;
  setOverlay: (overlay: Overlay) => void;
  /**
   * The session menu shown: the open one, or (iOS) the one a row closed to start work once it has gone, drawn hidden
   * until its dismissal reports back to `onSessionMenuDismissed` (SessionsScreen `closeSessionMenuThen`).
   */
  sessionMenu: Extract<Overlay, { kind: 'sessionMenu' }> | null;
  onSessionMenuDismissed: () => void;
  navigation: NativeStackScreenProps<RootStackParamList, 'Sessions'>['navigation'];
  actions: ReturnType<typeof useSessionsScreenActions>;
  menus: ReturnType<typeof useSessionsScreenMenus>;
  unified: { on: boolean; overlays: ReactNode };
  sortFilter: SortFilterInputs;
  machines: MachineRecord[];
  machine: MachineRecord | null;
  selectMachine: (machineId: string) => void;
  machineById: (machineId: string) => MachineRecord | null;
  machineConnectionLine: (machineId: string) => string | undefined;
  retryMachineWithStatus: (target: MachineRecord) => void;
  inventoriesByMachineId: Record<string, MachineInventory>;
  sidebarAppearance: Appearance;
  appMenuAnchor: ReturnType<typeof useLiveMenuAnchor>;
  /** The header's buttons that had no room in the iPhone Duo's status band when the app menu opened, its first rows. */
  appMenuOverflow: readonly RailEntry[];
  /** The screen's toast: a message, or `null` to clear it, with its title and error mark. */
  setTransientStatus: (message: string | null, options?: Partial<Pick<Notice, 'title' | 'error'>>) => void;
  setProgress: (message: string | null) => void;
  phoneBoxStart: PhoneBoxStart | null;
  setPhoneBoxStart: (start: PhoneBoxStart | null) => void;
  /** What a pick in the project sheet opens once the sheet has gone. */
  afterProjectSheet: { current: (() => void) | null };
  sortedConnectionEntries: ReturnType<typeof useConnectionEntries>;
};

export function SessionsScreenOverlays({
  overlay,
  setOverlay,
  sessionMenu,
  onSessionMenuDismissed,
  navigation,
  actions,
  menus,
  unified,
  sortFilter,
  machines,
  machine,
  selectMachine,
  machineById,
  machineConnectionLine,
  retryMachineWithStatus,
  inventoriesByMachineId,
  sidebarAppearance,
  appMenuAnchor,
  appMenuOverflow,
  setTransientStatus,
  setProgress,
  phoneBoxStart,
  setPhoneBoxStart,
  afterProjectSheet,
  sortedConnectionEntries,
}: SessionsScreenOverlaysProps) {
  const {
    attach,
    runSessionCommand,
    runCreationFlow,
    submitRename,
    submitProjectRename,
    submitSessionNote,
    restoreRecentProject,
  } = actions;
  const {
    summaryFor,
    runCollectionsUpdate,
    sessionMenuView,
    projectMenuView,
    projectFolderMenuView,
    loadWorkLinkCandidates,
    saveWorkLinks,
    collectionMenuRootItems,
    collectionColorItems,
    groupMenuItems,
    parkedMenuItems,
    machineMenuItems,
    appMenuItems,
    appMenuMoreItems,
    agentMenuItems,
    placeItems,
    openAgentMenuAt,
    closeAgentMenuThen,
    onAgentMenuDismissed,
    openCoordinatorAgentStep,
    coordinatorAgentMenuItems,
    createCoordinatorOn,
    loadCoordinatorDetails,
    loadCoordinatorPlaybook,
    saveCoordinatorDetails,
    actionsMenuItems,
    recoveryItems,
    resolvePrimaryAgent,
  } = menus;
  const { tagFilters, tagLabel } = sortFilter;
  // A project menu's Autopilot row needs its computer's answer, asked for each time one opens.
  const autopilotMachine = overlay.kind === 'projectMenu' ? overlay.ctx.machine : null;
  const autopilotMachineId = autopilotMachine?.id;
  useEffect(() => {
    if (autopilotMachine !== null) void refreshProjectAutopilot(autopilotMachine).catch(() => undefined);
    // The record's identity changes with every list refresh; its id names the computer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autopilotMachineId]);
  // The New session sheet's rows, read while it is open: New Chat first, then the projects.
  const newSessionSheet =
    overlay.kind === 'newSessionProject'
      ? newSessionSheetChoicesNow(overlay.currentMachineId)
      : { newChat: null, projects: [] };
  // PromptDialog draws its body and error as given: a rename failure is the server's message, the box body a project.
  const renameError = useWasmMaskedText(overlay.kind === 'rename' ? (overlay.error ?? '') : '');
  const phoneBoxBody = useWasmMaskedText(
    phoneBoxStart !== null
      ? `Your computer is off. The phone starts a box for ${phoneBoxStart.projectTitle} from its Default snapshot and sends this first message.`
      : '',
  );
  return (
    <>
      {sessionMenu !== null ? (
        <ContextMenu
          visible={overlay.kind === 'sessionMenu'}
          // A computer's Ghostex AI or Autopilot row reads its short name; its menu names the computer in full.
          title={sessionMenu.ctx.item.machineFold?.title ?? sessionTitle(sessionMenu.ctx.item.session)}
          {...sessionMenuView(sessionMenu.ctx, sessionMenu.menuPath)}
          // A Cloud Box session's row holds the box's actions: the computer's session actions would
          // reach the computer, not the box (cloudBoxes/menu.tsx).
          {...cloudBoxRowMenu(
            sessionMenu.ctx,
            () => void attach(sessionMenu.ctx.machine, sessionMenu.ctx.item.session),
            (message) => setTransientStatus(message),
            () => setOverlay(NONE),
          )}
          onClose={() => setOverlay(NONE)}
          onDismissed={onSessionMenuDismissed}
        />
      ) : null}

      {overlay.kind === 'rename' ? (
        <PromptDialog
          visible
          title={RenameCopy.title}
          body={RenameCopy.body}
          placeholder={RenameCopy.inputHint}
          initialValue={renameInitialTitle(overlay.ctx.item.session)}
          error={overlay.error === null ? null : renameError}
          confirmLabel="Rename"
          onSubmit={(value) => void submitRename(overlay.ctx, value)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'sessionNote' ? (
        <PromptDialog
          visible
          multiline
          title={SessionNoteCopy.title}
          body={SessionNoteCopy.body}
          placeholder={SessionNoteCopy.inputHint}
          initialValue={overlay.ctx.item.session.sessionNote}
          confirmLabel="Save"
          onSubmit={(value) => void submitSessionNote(overlay.ctx, value)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {/* Move to project: the chat's computer's own projects; a pick moves it there and opens it. */}
      <ProjectPickerSheet
        visible={overlay.kind === 'moveToProject'}
        title="Move to project"
        choices={overlay.kind === 'moveToProject' ? moveToProjectChoicesNow(overlay.ctx.machine.id) : []}
        onClose={() => setOverlay(NONE)}
        onPick={(choice) => {
          if (overlay.kind !== 'moveToProject') return;
          const { machine, item } = overlay.ctx;
          const target = choice.machines[0];
          setOverlay(NONE);
          if (target === undefined) return;
          void moveChatToProject(
            machine,
            { projectId: item.session.projectId, sessionId: item.session.sessionId },
            target.projectId,
          )
            .then((moved) => openSessionTab(machine, moved.sessionId, moved.projectId))
            .catch((error: unknown) =>
              setTransientStatus(error instanceof Error ? error.message : String(error), {
                title: "Couldn't move the chat",
                error: true,
              }),
            );
        }}
      />

      {overlay.kind === 'sessionLinks' ? (
        <SessionLinksSheet
          visible
          onClose={() => setOverlay(NONE)}
          machine={overlay.ctx.machine}
          session={overlay.ctx.item.session}
          openTarget={inventoriesByMachineId[overlay.ctx.machine.id]?.summary?.sessionLinkOpenTarget ?? 'embedded'}
          openInApp={(url) => {
            const machineId = overlay.ctx.machine.id;
            setOverlay(NONE);
            navigation.navigate('WebPreview', { machineId, url });
          }}
          // Fix and Resolve put a task in this session's chat box: open the chat to show it.
          onTaskStaged={() => void attach(overlay.ctx.machine, overlay.ctx.item.session)}
        />
      ) : null}
      {overlay.kind === 'delayedSend' ? (
        <DelayedSendDialog
          agentIcon={overlay.ctx.item.session.agentIcon}
          agentName={
            overlay.ctx.item.session.agentName.length > 0
              ? overlay.ctx.item.session.agentName
              : overlay.ctx.item.session.agent
          }
          closeAfterDoneActive={overlay.ctx.item.session.closeAfterDone}
          supportsCloseAfterDone={
            !overlay.ctx.item.session.isCoordinator &&
            (closeAfterDoneOnIn(summaryFor(overlay.ctx.machine.id)) || overlay.ctx.item.session.closeAfterDone)
          }
          visible
          sessionTitle={sessionTitle(overlay.ctx.item.session)}
          remainingLabel={overlay.ctx.item.session.delayedSendRemainingLabel}
          delayedSendDeadlineAt={overlay.ctx.item.session.delayedSendDeadlineAt}
          sendWhenAllProjectSessionsStopActive={overlay.ctx.item.session.sendWhenAllProjectSessionsStopActive}
          sendWhenAgentStopsActive={overlay.ctx.item.session.sendWhenAgentStopsActive}
          onConfirm={async (trigger, delayMs) => {
            await runSessionCommand(
              overlay.ctx.machine,
              delayedSendCommand(overlay.ctx.item.session.sessionId, trigger, delayMs),
            );
          }}
          onCancelTimer={async () => {
            await runSessionCommand(overlay.ctx.machine, cancelDelayedSendCommand(overlay.ctx.item.session.sessionId));
          }}
          onToggleCloseAfterDone={async () => {
            await runSessionCommand(overlay.ctx.machine, closeAfterDoneCommand(overlay.ctx.item.session.sessionId));
          }}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'exportedTranscript' ? (
        <ExportTranscriptSheet
          visible
          sessionTitle={overlay.exported.sessionTitle}
          path={overlay.exported.path}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'projectMenu' ? (
        <ContextMenu
          visible
          title={overlay.ctx.header.title}
          headerAccessory={
            overlay.menuPath.length === 0 ? (
              <ProjectMachineIcons machineIds={overlay.ctx.header.machineIds ?? [overlay.ctx.machine.id]} />
            ) : undefined
          }
          {...projectMenuView(overlay.ctx, overlay.menuPath)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'projectFolderMenu' ? (
        <ContextMenu
          visible
          title={projectFolderLabel(overlay.ctx.header, overlay.folder)}
          subtitle={overlay.ctx.header.title}
          items={projectFolderMenuView(overlay.ctx, overlay.folder)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'collectionMenu' ? (
        <ContextMenu
          visible
          title={overlay.ctx.header.title}
          subtitle={overlay.view === 'colors' ? 'Group color' : 'Group'}
          items={overlay.view === 'colors' ? collectionColorItems(overlay.ctx) : collectionMenuRootItems(overlay.ctx)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'groupMenu' ? (
        <ContextMenu
          visible
          title={overlay.ctx.item.title}
          subtitle="Session group"
          items={groupMenuItems(overlay.ctx)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'parkedMenu' ? (
        <ContextMenu
          visible
          title={overlay.ctx.item.label}
          subtitle="Section"
          items={parkedMenuItems(overlay.ctx)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'machineMenu' ? (
        <ContextMenu
          visible
          title={machineDisplayLabel(overlay.ctx.machine)}
          subtitle={
            [
              machineConnectionLine(overlay.ctx.machine.id),
              tileCountsLine(machineSessionCounts(inventoriesByMachineId[overlay.ctx.machine.id]?.summary ?? null)),
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          }
          items={machineMenuItems(overlay.ctx.machine)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'appMenu' ? (
        <ContextMenu
          visible
          title="Ghostex"
          items={[
            ...railMenuItems(appMenuOverflow, () => setOverlay(NONE)),
            ...(unified.on
              ? [
                  {
                    kind: 'item' as const,
                    key: 'computers',
                    label: 'Computers',
                    onPress: () => setOverlay({ kind: 'machinePicker', purpose: 'select' }),
                  },
                ]
              : []),
            {
              kind: 'item' as const,
              key: 'sort-filter',
              label: 'Sort & Filter',
              icon: <FilterGlyph size={14} color={sidebarAppearance.foreground} />,
              submenu: true,
              onPress: () => setOverlay({ kind: 'sortFilter' }),
            },
            ...appMenuItems(machine, overlay.anchor),
          ]}
          onClose={() => setOverlay(NONE)}
          anchor={appMenuAnchor}
        />
      ) : null}

      {overlay.kind === 'appMenuMore' ? (
        <ContextMenu
          visible
          title="More"
          items={appMenuMoreItems(machine)}
          onClose={() => setOverlay(NONE)}
          anchor={appMenuAnchor}
        />
      ) : null}

      <LinksSheet
        visible={overlay.kind === 'links'}
        machine={machine}
        onClose={() => setOverlay(NONE)}
        onOpen={(url, machineId) => {
          setOverlay(NONE);
          navigation.navigate('WebPreview', { machineId, url });
        }}
      />

      {overlay.kind === 'sortFilter' ? (
        <ContextMenu
          visible
          title={
            overlay.order === 'session'
              ? 'Session order'
              : overlay.order === 'pinned'
                ? 'Pinned order'
                : 'Sort & Filter'
          }
          subtitle={
            overlay.order === undefined && tagFilters.length > 0
              ? `Showing ${tagFilters.map(tagLabel).join(' or ')}`
              : undefined
          }
          items={sortFilterItems(
            sortFilter,
            unified.on,
            setOverlay,
            projectSessionOrderShown(currentSessionOrderComputer(machine?.id ?? null)?.summary ?? null),
            overlay.order,
            sidebarAppearance.foreground,
          )}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'sortFilterTags' ? (
        <ContextMenu
          visible
          title={SHOW_ONLY_TAGGED_LABEL}
          subtitle={tagFilters.length > 0 ? `Showing ${tagFilters.map(tagLabel).join(' or ')}` : undefined}
          items={showOnlyTaggedItems(sortFilter.summary, tagFilters, tagLabel, sidebarAppearance.foreground, () =>
            setOverlay({ kind: 'sortFilter' }),
          )}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'machinePicker' ? (
        <ContextMenu
          visible
          title={overlay.purpose === 'addProject' ? 'Add project on' : 'Computers'}
          items={[
            ...machines.map((entry): ContextMenuItem => ({
              kind: 'item',
              key: entry.id,
              label: machineDisplayLabel(entry),
              machineId: entry.id,
              suffix: machineConnectionLine(entry.id),
              selected: overlay.purpose === 'select' && machine?.id === entry.id,
              disabled: overlay.purpose === 'addProject' && inventoriesByMachineId[entry.id]?.summary == null,
              onPress: () => {
                setOverlay(NONE);
                if (overlay.purpose === 'addProject') navigation.navigate('AddProjectSource', { machineId: entry.id });
                else selectMachine(entry.id);
              },
            })),
            ...(overlay.purpose === 'select'
              ? [
                  { kind: 'separator' as const, key: 'computer-actions' },
                  {
                    kind: 'item' as const,
                    key: 'add-computer',
                    label: 'Add a computer',
                    onPress: () => {
                      setOverlay(NONE);
                      navigation.navigate('ConnectChoose');
                    },
                  },
                ]
              : []),
            {
              kind: 'item' as const,
              key: 'manage-computers',
              label: 'Manage computers',
              onPress: () => {
                setOverlay(NONE);
                navigation.navigate('Machines');
              },
            },
          ]}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'projectRename' ? (
        <PromptDialog
          visible
          title={ProjectRenameCopy.title}
          body={ProjectRenameCopy.body}
          placeholder={ProjectRenameCopy.inputHint}
          initialValue={overlay.ctx.header.title}
          error={overlay.error}
          confirmLabel="Rename"
          onSubmit={(value) => void submitProjectRename(overlay.ctx, value)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'collectionRename' ? (
        <PromptDialog
          visible
          title="Rename group"
          body="Update this project group's title."
          placeholder="Group title"
          initialValue={overlay.ctx.header.title}
          error={overlay.error}
          confirmLabel="Rename"
          onSubmit={(value) => {
            const title = value.trim();
            if (title.length === 0) {
              setOverlay({
                kind: 'collectionRename',
                ctx: overlay.ctx,
                error: 'Enter a title.',
              });
              return;
            }
            const state = summaryFor(overlay.ctx.machine.id)?.projectCollectionsState ?? null;
            runCollectionsUpdate(
              overlay.ctx.machine,
              stateWithCollectionTitle(state, overlay.ctx.header.collectionId, title),
            );
          }}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {unified.overlays}

      {phoneBoxStart !== null ? (
        <PromptDialog
          visible
          multiline
          title={`${phoneBoxStart.agent.name} on a Cloud Box`}
          body={phoneBoxBody}
          placeholder="What should the agent do?"
          confirmLabel="Start"
          onSubmit={(value) => {
            const start = phoneBoxStart;
            setPhoneBoxStart(null);
            if (value.trim().length === 0) return;
            void runPhoneBoxStart(start, value.trim(), {
              setProgress,
              setTransientStatus,
              navigate: (params) => navigation.navigate('Terminal', params),
            });
          }}
          onCancel={() => setPhoneBoxStart(null)}
        />
      ) : null}

      {/* Stays mounted while hidden so its dismissal reports back (`closeAgentMenuThen`). */}
      <ContextMenu
        visible={overlay.kind === 'agentMenu'}
        title={overlay.kind === 'agentMenu' ? overlay.ctx.header.title : ''}
        subtitle="Start an agent session"
        items={
          overlay.kind === 'agentMenu'
            ? [
                ...placeItems(overlay.ctx),
                ...cloudWhereItems(
                  overlay.ctx.machine.id,
                  overlay.ctx.header.projectId,
                  setTransientStatus,
                  (agent) => {
                    const ctx = overlay.ctx;
                    closeAgentMenuThen(() =>
                      setPhoneBoxStart({
                        machine: ctx.machine,
                        projectId: ctx.header.projectId,
                        projectTitle: ctx.header.title,
                        agent,
                      }),
                    );
                  },
                ),
                ...agentMenuItems(overlay.ctx),
              ]
            : []
        }
        onClose={() => setOverlay(NONE)}
        onDismissed={onAgentMenuDismissed}
      />

      {/*
        The agent menu's project row and the header's New session when its project can't open the menu:
        a pick opens the agent menu there once the sheet has gone (iOS).
      */}
      <ProjectPickerSheet
        visible={overlay.kind === 'newSessionProject'}
        allComputers
        title="Choose a project"
        choices={newSessionSheet.projects}
        newChat={newSessionSheet.newChat}
        onClose={() => setOverlay(NONE)}
        onDismissed={() => {
          const work = afterProjectSheet.current;
          afterProjectSheet.current = null;
          work?.();
        }}
        onPick={(choice, machineIndex) => {
          const machine = choice.machines[machineIndex];
          setOverlay(NONE);
          if (machine === undefined) return;
          const work = (): void => openAgentMenuAt(machine);
          if (Platform.OS === 'ios') afterProjectSheet.current = work;
          else work();
        }}
      />

      {overlay.kind === 'workLinkPicker' ? (
        <WorkLinkPicker
          kind={overlay.linkKind}
          gitProvider={resolveGitHostProvider({
            provider: overlay.ctx.item.session.work?.pullRequestProvider,
            prUrl: overlay.ctx.item.session.work?.pullRequestUrl,
            remoteUrl: inventoriesByMachineId[overlay.ctx.machine.id]?.summary?.projects.find(
              (entry) => entry.projectId === overlay.ctx.item.session.projectId,
            )?.gitRemoteOriginUrl,
          })}
          sessionTitle={sessionTitle(overlay.ctx.item.session)}
          load={(query) => loadWorkLinkCandidates(overlay.ctx, overlay.linkKind, query)}
          onPick={(values) => saveWorkLinks(overlay.ctx, overlay.linkKind, values)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'newCoordinator' ? (
        <NewCoordinatorSheet
          key={overlay.ctx.header.key}
          projectTitle={overlay.ctx.header.title}
          copies={overlay.ctx.header.copies}
          defaultProjectId={overlay.ctx.header.defaultCopyProjectId}
          onNext={() => openCoordinatorAgentStep(overlay.ctx)}
          agentItems={(token, onPick, busy) => coordinatorAgentMenuItems(overlay.ctx, token, onPick, busy)}
          onCreate={(pick, agent, stillOpen) => createCoordinatorOn(overlay.ctx, pick, agent, stillOpen)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'coordinatorDetails' ? (
        <CoordinatorDetailsSheet
          mode={overlay.mode}
          load={() => loadCoordinatorDetails(overlay.ctx)}
          onSave={(edit) => saveCoordinatorDetails(overlay.ctx, edit)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'coordinatorPlaybook' ? (
        <CoordinatorPlaybookSheet
          load={() => loadCoordinatorPlaybook(overlay.ctx)}
          computer={machineName(overlay.ctx.machine)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'actionsMenu' ? (
        <ContextMenu
          visible
          title={overlay.ctx.header.title}
          subtitle="Quick actions"
          items={actionsMenuItems(overlay.ctx)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'folderProblem' && overlay.ctx.header.folderProblem !== undefined
        ? (() => {
            // CDXC:Projects 2026-11-20 DECISION: the sheet of one project whose folder is missing (Q4244, contract/
            // folderProblem.ts): Use the folder the computer found, Ask AI to fix in Main Hub, Remove project, which
            // asks once. No Locate Folder…: it needs the computer's folder picker.
            const { machine, header } = overlay.ctx;
            const problem = header.folderProblem as FolderProblemView;
            const summary = inventoriesByMachineId[machine.id]?.summary ?? null;
            const homeProjectId = summary?.projects.find((project) => project.isHome === true)?.projectId;
            const agent = resolvePrimaryAgent(header);
            const items: ActionSheetItem[] = [];
            if (problem.useFolder !== undefined && problem.useLabel !== undefined) {
              const folder = problem.useFolder;
              items.push({
                key: 'use',
                label: overlay.busy ? 'Moving…' : problem.useLabel,
                detail: `Found: ${folder}`,
                disabled: overlay.busy,
                onPress: () => {
                  setOverlay({ ...overlay, busy: true });
                  void runSessionCommandOnMachine(machine, relocateProjectCommand(header.projectId, folder), {
                    onError: (message: string) =>
                      setTransientStatus(message, { title: "Couldn't move the project", error: true }),
                  }).then((result) => {
                    setOverlay(NONE);
                    if (result !== null) setTransientStatus(folderFixedWords(header.title, folder));
                  });
                },
              });
            }
            if (homeProjectId !== undefined && agent !== null) {
              items.push({
                key: 'ask-ai',
                label: 'Ask AI to fix',
                detail: `Starts a chat in ${HOME_LABEL} with what Ghostex found`,
                onPress: () => {
                  setOverlay(NONE);
                  const agentName = agent.name !== undefined && agent.name.length > 0 ? agent.name : agent.agentId;
                  void runCreationFlow(
                    machine,
                    createAgentCommand(agent.agentId, homeProjectId, folderAskAiPrompt(header.title, problem)),
                    ProgressCopy.startingAgent(agentName, HOME_LABEL),
                  );
                },
              });
            }
            items.push({
              key: 'remove',
              label: 'Remove project',
              detail: 'Its folder on disk is not touched.',
              destructive: true,
              confirm: true,
              onPress: () => {
                setOverlay(NONE);
                void runSessionCommand(machine, removeProjectCommand(header.projectId));
              },
            });
            return (
              <ActionSheet
                visible
                title={problem.title}
                subtitle={problem.line}
                items={items}
                onClose={() => setOverlay(NONE)}
              />
            );
          })()
        : null}

      {overlay.kind === 'projectDetails' ? (
        <DetailsSheet
          visible
          title={overlay.ctx.header.title}
          subtitle="Project summary from the remote sidebar list."
          entries={[
            { label: 'Path', value: overlay.ctx.header.projectPath },
            {
              label: 'Sessions',
              value: String(overlay.ctx.header.sessionCount),
            },
            {
              label: 'Working',
              value: String(overlay.ctx.header.workingCount),
            },
            {
              label: 'Attention',
              value: String(overlay.ctx.header.attentionCount),
            },
            {
              label: 'Sleeping',
              value: String(overlay.ctx.header.sleepingCount),
            },
          ]}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'recentProjects' ? (
        <RecentProjectsSheet
          key={overlay.machine.id}
          machine={overlay.machine}
          summary={summaryFor(overlay.machine.id)}
          restore={restoreRecentProject}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}

      {overlay.kind === 'logs' ? (
        <LogsSheet visible exportNow={overlay.exportNow === true} onClose={() => setOverlay(NONE)} />
      ) : null}
      {overlay.kind === 'connections' ? (
        <ConnectionsSheet
          entries={sortedConnectionEntries}
          onClose={() => setOverlay(NONE)}
          onRetry={(machineId) => {
            const target = machineById(machineId);
            if (target !== null) retryMachineWithStatus(target);
          }}
          onOpenTailscale={() => void openTailscaleOrDownload()}
          onRemoteSettings={(machineId) => {
            setOverlay(NONE);
            navigation.navigate('MachineForm', { machineId });
          }}
          onLogs={(machineId) => setOverlay({ kind: 'logs', exportNow: machineId !== null })}
          onDeviceChecks={() => {
            setOverlay(NONE);
            navigation.navigate('SettingsPage', {
              page: 'connection',
              focus: { section: '', target: { kind: 'header', label: 'Devices' }, at: Date.now() },
            });
          }}
          onConnectionSettings={() => {
            setOverlay(NONE);
            navigation.navigate('SettingsPage', { page: 'connection' });
          }}
        />
      ) : null}

      {overlay.kind === 'recovery' ? (
        <ActionSheet
          visible
          title={overlay.machine !== null ? machineDisplayLabel(overlay.machine) : StateCardCopy.noMachines.title}
          items={recoveryItems(overlay.machine)}
          onClose={() => setOverlay(NONE)}
        />
      ) : null}
    </>
  );
}
