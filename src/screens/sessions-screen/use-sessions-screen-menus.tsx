/**
 * SessionsScreen context menus: the session and project menus (built as
 * gx-core-shaped data in ./sidebar-menus.ts, drawn by ./sidebar-menu-view.tsx,
 * and run here through the `ghostex` CLI), the collection/group/section menus,
 * the agent + actions split-button menus, and the recovery sheet items. The
 * three useCallback hooks inside (runCollectionsUpdate, resolvePrimaryAgent,
 * launchAgent) run in their original relative order.
 */

import { staysUnderCoordinator } from '../../contract/coordinatorTree';
import { filteredNewSessionTarget, unifiedNewSessionTarget, type ActiveProject } from '../../contract/unified/choices';
import { pickSnoozeEnd } from '../../components/common/dialog/pickSnoozeEnd';
import { snoozeEnd } from '../../contract/unified/snooze';
import { useCallback, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { openTailscaleOrDownload } from '../../app/tailscale';
import type { ActionSheetItem } from '../../components/common/ActionSheet';
import { firstSpaceTarget } from '../../spaces/spaceEditorTarget';
import { showToast } from '../../components/common/appToast';
import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { isSessionChatSupportedAgent } from '../../chat/session-chat-helpers';
import { runGhostexCli } from '../../components/sessions/cli';
import { loadCoordinatorPlaybook as loadPlaybook } from './CoordinatorPlaybookSheet';
import { type ContextMenuItem, type MenuAnchor } from '../../components/sessions/ContextMenu';
import type { WorkChipActions } from '../../components/sessions/WorkChips';
import { NewSessionProjectRow } from '../../components/sessions/NewSessionPlace';
import { blockedDetail } from '../../components/sessions/sessionStatus';
import { noteNewSessionIn, projectChoicesNow, repoKeyOfProject } from './new-session-place';
import { ShareNewChatCopy } from '../../copy/share';
import type { NewChatOpener } from './newChatOpener';
import { agentMenuNotice } from './new-session-button';
import { useUnifiedListStore } from './unified-list-store';
import { hidesProjectsWithoutSessions, type DrawerBlock } from '../../components/sessions/drawerModel';
import {
  ArrowGlyph,
  BookGlyph,
  ChevronDownGlyph,
  ClockGlyph,
  CrewGlyph,
  DotsGlyph,
  DownloadGlyph,
  EyeOffGlyph,
  InfoGlyph,
  MachinesGlyph,
  LinkGlyph,
  ListGlyph,
  MessageCircleGlyph,
  MessagePlusGlyph,
  PaletteGlyph,
  PencilGlyph,
  PinGlyph,
  PlayGlyph,
  PlusGlyph,
  RefreshGlyph,
  SearchGlyph,
  SettingsGlyph,
  SleepGlyph,
  TerminalGlyph,
  TrashGlyph,
  WorldGlyph,
  XGlyph,
} from '../../components/sessions/icons';
import { agentDefaultsFor } from '../../agents/agentDefaults';
import {
  resolveAgentChoice,
  standsIn,
  type AgentChoiceContext,
  type AgentChoices,
} from '../../components/sessions/agentChoice';
import { useLauncherStore, lastActionKey } from '../../components/sessions/launcherStore';
import {
  coordinatorOptionsCommand,
  createAgentCommand,
  createCoordinatorCommand,
  createSessionCommand,
  exportSessionTranscriptCommand,
  forkSessionCommand,
  moveProjectCommand,
  projectFolderCommand,
  removeProjectCommand,
  setSessionWorkLinksCommand,
  workLinkCandidatesCommand,
  type WorkLinkKind,
  updateProjectCollectionsCommand,
} from '../../commands/ghostexCli';
import {
  COLLECTION_COLOR_OPTIONS,
  collectionIdForProject,
  stateWithCollectionColor,
  stateWithNewCollection,
  stateWithoutCollection,
  stateWithoutProject,
  stateWithProjectInCollection,
} from '../../contract/collectionsState';
import {
  lastRunEntry,
  quickActionDisplayName,
  quickActionEntries,
  quickActionListRows,
  type QuickActionEntry,
  type QuickActionRef,
} from '../../actions/quickActions';
import { recentProjectsWithoutGbots } from '../../contract/gbotsFilter';
import { GbotGhost } from '../../components/sessions/GbotFace';
import { noProjectIdIn } from '../../contract/chief';
import { projectHeaderOf, type ProjectHeaderItem } from '../../contract/grouping';
import {
  agentIconColor,
  agentIconTint,
  displayStatus,
  EMPTY_CUSTOM_SESSION_TAGS,
  resolveAgentArtId,
  resolveAgentIconId,
  type GhostexAgentLauncher,
  type GhostexSession,
} from '../../contract/mobileSummary';
import {
  AutomationsCopy,
  ConnectionsCopy,
  FeedbackCopy,
  GhostexDocsCopy,
  ImportChatsCopy,
  LinksCopy,
  ProgressCopy,
  InboxCopy,
  StripCopy,
  WebPreviewCopy,
} from '../../copy';
import { isDemoMachine } from '../../demo/identity';
import { Glyph } from '../../chat/native/cards/icons';
import { currentInbox } from '../../inbox/store';
import type { OptimisticInventoryChange } from '../../inventory/optimistic';
import { useInventoryStore } from '../../inventory/store';
import { setProjectAutopilot, useProjectAutopilotStore } from '../../machines/projectAutopilot';
import {
  enabledMachines,
  isMachineEnabled,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { useSettingsStore } from '../../settings/store';
import { openNoProjectFolder } from '../../settings/openOnComputer';
import { setSidebarSetting } from '../../settingsSync/settingsSync';
import type { RootStackParamList } from '../../navigation/types';
import { OpenScreenMenuRow } from '../../remoteScreen/OpenScreenMenuRow';

import { useAppearance } from '../../theme/useAppearance';
import { loadHandoffPrefs } from '../../chat/native/composer/handoffPrefsStore';
import { handoffLastTurns } from '../../contract/handoff/handoff';
import {
  cancelDelayedSendSessionAction,
  closeAfterDoneSessionAction,
  closeSessionAction,
  closeSessionActionFrom,
  lifecycleSessionAction,
  NONE,
  parkSessionAction,
  markUnreadSessionAction,
  pinSessionAction,
  pinnedOrderAction,
  reloadSessionAction,
  sessionTitle,
  tagSessionAction,
  type BulkSessionAction,
  type CollectionContext,
  type GroupContext,
  type Overlay,
  type ParkedContext,
  type ProjectContext,
  type SessionContext,
} from './session-actions';
import { NEW_ORCHESTRATOR_BENEFITS, coordinatorAgentWarnings, type NewCoordinatorPick } from './NewCoordinatorSheet';
import type { CreationRefusal } from './use-sessions-screen-actions';
import {
  type CoordinatorDetails,
  type CoordinatorDetailsEdit,
  type CoordinatorDetailsMode,
} from './CoordinatorDetailsSheet';
import {
  fetchCoordinatorDetails,
  prefetchCoordinatorDetails,
  prefetchCoordinatorPlaybook,
  saveCoordinatorDetailsRpc,
} from '../../coordinators/coordinatorCache';
import { parseWorkLinkCandidates, type WorkLinkCandidates } from './work-link-picker';
import { sidebarMenuView } from './sidebar-menu-view';
import { pinnedMovesOf, planPinnedMove, writesPinnedOrder, type PinnedPeer } from './pinned-move';
import { entryLabel, useSessionMenuLayout } from '../../session-menu/layout';
import {
  COORDINATOR_UPDATED_NOTICE,
  COPY_NOTICES,
  copyWithNotice,
  makeCoordinator as makeCoordinatorWith,
  makeMainCoordinator as makeMainCoordinatorWith,
  resolveCoordinatorThread as resolveCoordinatorThreadWith,
  sleepInactiveCoordinatorThreads as sleepInactiveCoordinatorThreadsWith,
  bringBackFork as bringBackForkWith,
  unlinkLead as unlinkLeadWith,
  type SessionMenuFeedback,
} from './session-menu-actions';
import { chatMachineLink } from '../../chat/rust/machine-link';
import { callVoiceAbout } from '../../voice/callAbout';
import { VOICE_SUPPORTED } from '../../voice/conversation';
import { voiceAgentOnFor } from '../../voice/VoiceButton';
import { sessionNotesOnIn } from '../../sessions/sessionNotesSwitch';
import { closeAfterDoneOnIn, delayedSendOnIn } from '../../sessions/delayedActionsSwitch';
import { sessionTagsOnIn } from '../../sessions/sessionTagsSwitch';
import { beadsOnIn } from '../../beads/featureSwitch';
import {
  buildProjectMenu,
  buildSessionMenu,
  projectFolderMenu,
  type ProjectFoldersInput,
  isInactiveSession,
  isSleepableSession,
  isRunningSession as isRunningMenuSession,
  isBrowserSession as isBrowserMenuSession,
  type ProjectOwnAction,
  type SidebarMenuCommand,
  type SidebarMenuMessage,
} from './sidebar-menus';

const GHOSTEX_DOCS_URL = 'https://ghostex.dev/docs';

type SessionsNavigation = NativeStackScreenProps<RootStackParamList, 'Sessions'>['navigation'];

/**
 * The folders a project's Folders row and folder rows list: none for a worktree (its chats use the main project's),
 * Main Hub, No project or a project with no folder; a project the summary gave no id lists its main folder alone,
 * since Make Main Folder and Remove from Project name the project by its id (gx-core sidebar_menu/project.rs).
 */
function projectFoldersOf(header: ProjectHeaderItem): ProjectFoldersInput | null {
  if (header.icon.isWorktree || header.isHome === true || header.isNoProject === true) return null;
  if (header.projectPath.length === 0) return null;
  // In the one list of every computer the menu acts on another copy (`actionTarget`), whose extra folders the list
  // does not carry, so that menu lists the main folder alone.
  const own = header.projectId.length > 0 && header.actionTarget === undefined;
  return { main: header.projectPath, extras: own ? (header.extraFolders ?? []) : [] };
}

/**
 * The session id in `ghostex coordinator create`'s "Created coordinator <ref>, but its agent did not start" refusal
 * (server/src/ghostex_cli/coordinator/command.rs): the coordinator exists, so the phone opens it rather than making
 * another. Null for any other refusal.
 */
export function createdButNotStartedSessionId(reason: string): string | null {
  const reference = /Created coordinator ([^\s,]+), but its agent did not start/.exec(reason)?.[1];
  const sessionId = reference?.split(':').pop();
  return sessionId !== undefined && sessionId.length > 0 ? sessionId : null;
}

export type SessionsScreenMenusDeps = {
  entries: DrawerBlock[];
  collapse: {
    collapseAllProjects: (machineId: string) => void;
    expandAllProjects: (machineId: string, projectKeys: string[], collectionIds: string[]) => void;
  };
  lastActionByProject: Record<string, QuickActionRef>;
  navigation: SessionsNavigation;
  /** Opens a session on its terminal, whatever a tap on its row opens (a Claude cloud session's page). */
  openSessionTerminal: (target: MachineRecord, session: GhostexSession) => Promise<void>;
  /** The phone's remembered agent picks (last anywhere, per project, per Space). */
  agentChoices: AgentChoices;
  /** The computer's "Remember the agent you pick" and where a project's pick is remembered. */
  agentChoiceContext: (machineId: string, projectId: string) => AgentChoiceContext;
  /** Full-screen progress line (null hides it). */
  setProgress: (message: string | null) => void;
  /**
   * Add Project on a computer (it asks which one when there are several); null leaves the ☰ menu's row out, as in the
   * Unified list, whose header has its own Add project button.
   */
  openAddProject: ((machineId: string) => void) | null;
  /** Drop and re-establish one machine's SSH connection, then refresh it. */
  reconnectMachine: (target: MachineRecord) => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshMachine: (machine: MachineRecord) => Promise<void>;
  /** Opens a session just created, in chat when `chatLaunch` names it (use-sessions-screen-actions.ts). */
  attachCreated: (
    target: MachineRecord,
    sessionId: string,
    chatLaunch?: {
      agentId: string;
      sessionAgentId?: string;
      projectId: string;
      title: string;
      trackUntouchedDraft?: boolean;
    },
  ) => Promise<void>;
  runBulkSessionActions: (target: MachineRecord, actions: readonly BulkSessionAction[]) => Promise<void>;
  runCreationFlow: (
    target: MachineRecord,
    command: string,
    message: string,
    chatLaunch?: {
      agentId: string;
      sessionAgentId?: string;
      projectId: string;
      title: string;
      trackUntouchedDraft?: boolean;
    },
    options?: {
      keepOverlay?: boolean;
      stillOpen?: () => boolean;
      createdSessionIdOf?: (reason: string) => string | null;
      onCreated?: (sessionId: string) => void;
      onMissingAgent?: (agentName: string) => void;
    },
  ) => Promise<CreationRefusal | null>;
  /** Starts a chat and opens it before the computer has made it (use-sessions-screen-actions.ts). */
  openNewChat: (
    target: MachineRecord,
    command: string,
    chatLaunch: {
      agentId: string;
      sessionAgentId?: string;
      projectId: string;
      title: string;
      trackUntouchedDraft?: boolean;
    },
  ) => Promise<void>;
  runQuickAction: (target: MachineRecord, projectId: string, projectTitle: string, entry: QuickActionEntry) => void;
  runSessionCommand: (
    target: MachineRecord,
    command: string,
    options?: {
      closeWarmSessionId?: string;
      optimisticChange?: OptimisticInventoryChange;
    },
  ) => Promise<void>;
  sessionsForProject: (target: MachineRecord, header: ProjectHeaderItem) => GhostexSession[];
  /** Parks a computer's project in Recent Projects (`closeProject` in ./use-sessions-screen-actions.ts). */
  closeProject: (target: MachineRecord, projectId: string) => Promise<void>;
  setOverlay: (overlay: Overlay) => void;
  /**
   * Closes the long-press session menu, then runs `work` once the menu has gone (iOS; at once on Android), for a row
   * whose work presents a modal of its own; dropped with a notice if the menu does not report that it has gone in
   * time (SessionsScreen.tsx `afterSessionMenu`).
   */
  closeSessionMenuThen: (work: () => void) => void;
  setTransientStatus: (message: string | null, options?: { title?: string }) => void;
  /** The Unified list's Snooze (a wake time) and Unsnooze (`null`), through gxserver. */
  snoozeSession?: (target: MachineRecord, session: GhostexSession, wakeAt: Date | null) => Promise<void>;
  /** What a row's work chips do; Clean Up Worktree and Keep Worktree run its `answerCleanup`, as the row's sheet does. */
  workChipActions: (target: MachineRecord | null, session: GhostexSession) => WorkChipActions | undefined;
  /** The GBots list (contract/gbots.ts): offered while the drawn computer has GBots on, and whether it shows now. */
  gbotsSpace: { available: boolean; shown: boolean; show: (shown: boolean) => void };
};

export function useSessionsScreenMenus({
  entries,
  collapse,
  lastActionByProject,
  navigation,
  openSessionTerminal,
  agentChoices,
  agentChoiceContext,
  setProgress,
  openAddProject,
  reconnectMachine,
  refreshAll,
  refreshMachine,
  attachCreated,
  runBulkSessionActions,
  runCreationFlow,
  openNewChat,
  runQuickAction,
  runSessionCommand,
  sessionsForProject,
  closeProject,
  setOverlay,
  closeSessionMenuThen,
  setTransientStatus,
  snoozeSession,
  workChipActions,
  gbotsSpace,
}: SessionsScreenMenusDeps) {
  // The one session menu's layout (session-menu/layout.ts): the chat core's, or the bundled copy until it answers.
  const sessionMenuLayout = useSessionMenuLayout();
  const autopilotByMachineId = useProjectAutopilotStore((state) => state.byMachineId);

  // Desktop-parity context menus ---------------------------------------------

  const summaryFor = (machineId: string) =>
    useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary ?? null;

  /**
   * A project menu's actions: the project's own from the header it was opened from, the Global Actions from the
   * computer's current summary, so an open menu loses them as soon as the computer no longer offers them (the screen
   * renders open menus again on every list change).
   */
  const currentQuickActionEntries = (ctx: ProjectContext): QuickActionEntry[] =>
    quickActionEntries(
      ctx.header.quickActions,
      ctx.header.projectId.length > 0 ? (summaryFor(ctx.machine.id)?.globalQuickActions ?? []) : [],
    );

  /** The entry an Actions… row (the project menu's, a Unified row's) takes its icon from; null hides the row. */
  const actionsEntryOf = (ctx: ProjectContext): QuickActionEntry | null =>
    lastRunEntry(
      currentQuickActionEntries(ctx),
      lastActionByProject[lastActionKey(ctx.machine.id, ctx.header.projectId)],
    );

  /**
   * A Unified row's project, for its menu's Actions…: the row's own computer and the project's header as the Project
   * list draws it from the computer's current summary, also when the project sits in a saved collection. Null without
   * a stable project id, which lists no action.
   */
  const sessionProjectContext = (ctx: SessionContext): ProjectContext | null => {
    const { projectId } = ctx.item.session;
    const summary = summaryFor(ctx.machine.id);
    if (projectId.length === 0 || summary === null) return null;
    const header = projectHeaderOf(ctx.machine.id, summary, projectId, { throughCollections: true });
    return header === null ? null : { machine: ctx.machine, header };
  };

  const isBrowserSession = (session: GhostexSession): boolean =>
    session.kind === 'browser' || session.surface === 'browser';

  const isRunningSession = (session: GhostexSession): boolean => session.status === 'running';

  const isSleepingSession = (session: GhostexSession): boolean => {
    const status = displayStatus(session);
    return session.isSleeping || status === 'sleep' || status === 'sleeping';
  };

  /** Write the FULL collections state back through the CLI, then refresh. */
  const runCollectionsUpdate = useCallback(
    (target: MachineRecord, state: unknown): void => {
      void runSessionCommand(target, updateProjectCollectionsCommand(state), {
        optimisticChange: { kind: 'projectCollections', state },
      });
    },
    [runSessionCommand],
  );

  const collectionMemberSessions = (ctx: CollectionContext): GhostexSession[] => {
    const summary = summaryFor(ctx.machine.id);
    if (summary === null) return [];
    const collection = summary.projectCollections.find((entry) => entry.collectionId === ctx.header.collectionId);
    if (collection === undefined) return [];
    return summary.sessions.filter((session) => collection.projectIds.includes(session.projectId));
  };

  const groupMemberSessions = (ctx: GroupContext): GhostexSession[] => {
    const summary = summaryFor(ctx.machine.id);
    if (summary === null) return [];
    const groups = summary.workspaceGroups?.projects?.[ctx.item.projectId]?.groups ?? [];
    const group = groups.find((entry) => entry.groupId === ctx.item.groupId);
    const memberIds = new Set(group?.sessionIds ?? []);
    return summary.sessions.filter((session) => memberIds.has(session.sessionId));
  };

  const appearance = useAppearance();
  const menuIconColor = appearance.foreground;
  const dangerIconColor = appearance.danger;

  // Session and project menus (desktop sidebar parity) ------------------------

  const sessionById = (machineId: string, sessionId: string): GhostexSession | null =>
    summaryFor(machineId)?.sessions.find((entry) => entry.sessionId === sessionId) ?? null;

  /** A session a menu command names, which must still be on the machine. */
  const menuSession = (machine: MachineRecord, sessionId: string): GhostexSession => {
    const session = sessionById(machine.id, sessionId);
    if (session === null) throw new Error('That chat was closed on the computer.');
    return session;
  };

  /**
   * The sessions drawn under this row in its group, which is what Sleep Below and Close Below act
   * on (gx-core `rows_below`). A named session group is a group of its own, as on the desktop, and
   * rows inside a collapsed section are not drawn, so they are not below anything.
   */
  const sessionsBelow = (ctx: SessionContext): GhostexSession[] => {
    for (let blockIndex = 0; blockIndex < entries.length; blockIndex++) {
      const block = entries[blockIndex];
      if (block.machineId !== ctx.machine.id) continue;
      if (block.kind === 'row') {
        if (block.item.key !== ctx.item.key) continue;
        const below: GhostexSession[] = [];
        for (const next of entries.slice(blockIndex + 1)) {
          if (next.kind !== 'row') break;
          if (next.item.type === 'SESSION') below.push(next.item.session);
          else if (next.item.type !== 'SESSION_KIND_LABEL' && next.item.type !== 'COORDINATOR_OLDER') break;
        }
        return below;
      }
      const cards = block.kind === 'project' ? [block.card] : block.projects;
      for (const card of cards) {
        const pressedIndex = card.children.findIndex((child) => child.key === ctx.item.key);
        if (pressedIndex < 0) continue;
        const below: GhostexSession[] = [];
        let segment: string | null = null;
        let pressedSegment: string | null = null;
        card.children.forEach((child, index) => {
          if (child.type === 'GROUP_HEADER') segment = child.groupId;
          else if (child.type === 'SESSION_KIND_LABEL') segment = null;
          else if (child.type === 'SESSION') {
            if (index === pressedIndex) pressedSegment = segment;
            else if (index > pressedIndex && segment === pressedSegment) below.push(child.session);
          }
        });
        return below;
      }
    }
    return [];
  };

  /**
   * The pinned rows drawn with a pinned row, in order, which its Move rows place it among (./pinned-move.ts): the
   * Unified card's own (`pinnedPeers`), or in the Project list the pinned rows of its group in its project, as the
   * desktop's Pinned drag renumbers them. None while Pinned order is Most recently updated or the computer can't
   * write the order.
   */
  const pinnedPeersFor = (ctx: SessionContext): readonly PinnedPeer[] => {
    if (ctx.unified === true) return ctx.pinnedPeers ?? [];
    const summary = summaryFor(ctx.machine.id);
    if (!ctx.item.session.isPinned || summary?.pinnedSessionOrder === 'recent' || !writesPinnedOrder(summary))
      return [];
    const peer = (session: GhostexSession): PinnedPeer => ({
      machineId: ctx.machine.id,
      sessionId: session.sessionId,
      sidebarOrder: session.sidebarOrder,
    });
    for (let blockIndex = 0; blockIndex < entries.length; blockIndex++) {
      const block = entries[blockIndex];
      if (block.machineId !== ctx.machine.id) continue;
      if (block.kind === 'row') {
        if (block.item.key !== ctx.item.key) continue;
        // The run of session rows this one is drawn in.
        const inRun = (index: number): boolean => {
          const other = entries[index];
          return (
            other !== undefined &&
            other.kind === 'row' &&
            other.machineId === ctx.machine.id &&
            (other.item.type === 'SESSION' ||
              other.item.type === 'SESSION_KIND_LABEL' ||
              other.item.type === 'COORDINATOR_OLDER')
          );
        };
        let first = blockIndex;
        while (inRun(first - 1)) first--;
        let last = blockIndex;
        while (inRun(last + 1)) last++;
        return entries
          .slice(first, last + 1)
          .flatMap((other) =>
            other.kind === 'row' && other.item.type === 'SESSION' && other.item.session.isPinned
              ? [peer(other.item.session)]
              : [],
          );
      }
      const cards = block.kind === 'project' ? [block.card] : block.projects;
      for (const card of cards) {
        if (!card.children.some((child) => child.key === ctx.item.key)) continue;
        const segments: { session: GhostexSession; segment: string | null; pressed: boolean }[] = [];
        let segment: string | null = null;
        for (const child of card.children) {
          if (child.type === 'GROUP_HEADER') segment = child.groupId;
          else if (child.type === 'SESSION_KIND_LABEL') segment = null;
          else if (child.type === 'SESSION') {
            segments.push({ session: child.session, segment, pressed: child.key === ctx.item.key });
          }
        }
        const pressedSegment = segments.find((entry) => entry.pressed)?.segment ?? null;
        return segments
          .filter((entry) => entry.segment === pressedSegment && entry.session.isPinned)
          .map((entry) => peer(entry.session));
      }
    }
    return [];
  };

  /** One session-scoped message as the CLI action that performs it. */
  const sessionMessageAction = (machine: MachineRecord, message: SidebarMenuMessage): BulkSessionAction => {
    switch (message.type) {
      case 'setSessionSleeping':
        return lifecycleSessionAction(menuSession(machine, message.sessionId), message.sleeping);
      case 'setSessionPinned':
        return pinSessionAction(menuSession(machine, message.sessionId), message.pinned);
      case 'markSessionUnread':
        return markUnreadSessionAction(menuSession(machine, message.sessionId));
      case 'setSessionParked':
        return parkSessionAction(menuSession(machine, message.sessionId), message.parked);
      case 'setSessionTag':
        return tagSessionAction(menuSession(machine, message.sessionId), message.sessionTag);
      case 'toggleCloseAfterDone':
        return closeAfterDoneSessionAction(menuSession(machine, message.sessionId));
      case 'fullReloadSession':
        return reloadSessionAction(menuSession(machine, message.sessionId));
      case 'cancelDelayedSend':
        return cancelDelayedSendSessionAction(menuSession(machine, message.sessionId));
      default:
        throw new Error(`Menu message ${message.type} is not a single-session change.`);
    }
  };

  /** Export: the daemon writes the markdown and answers with its absolute path. */
  const exportTranscript = async (ctx: SessionContext): Promise<void> => {
    const { machine } = ctx;
    const { session } = ctx.item;
    setOverlay(NONE);
    setProgress('Exporting transcript…');
    try {
      const { include, history } = await loadHandoffPrefs();
      const result = await runGhostexCli(
        machine,
        exportSessionTranscriptCommand(session.sessionId, session.projectId, include, handoffLastTurns(history)),
      );
      const path = typeof result.json?.path === 'string' ? result.json.path.trim() : '';
      if (path.length === 0) {
        throw new Error('gxserver exported the transcript without reporting its path.');
      }
      setOverlay({
        kind: 'exportedTranscript',
        exported: {
          sessionTitle: sessionTitle(session),
          path,
        },
      });
    } catch (error) {
      setTransientStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setProgress(null);
    }
  };

  /** The coordinator rows' progress line and notices (./session-menu-actions.ts, shared with the chat's and terminal's ⋯). */
  const menuFeedback: SessionMenuFeedback = {
    setProgress,
    notify: (message) => setTransientStatus(message),
  };
  const makeCoordinator = (machine: MachineRecord, session: GhostexSession) =>
    makeCoordinatorWith(machine, session, menuFeedback);
  const makeMainCoordinator = (machine: MachineRecord, session: GhostexSession) =>
    makeMainCoordinatorWith(machine, session, menuFeedback);
  const sleepInactiveCoordinatorThreads = (machine: MachineRecord, session: GhostexSession) =>
    sleepInactiveCoordinatorThreadsWith(machine, session, menuFeedback);
  const resolveCoordinatorThread = (machine: MachineRecord, session: GhostexSession, resolved: boolean) =>
    resolveCoordinatorThreadWith(machine, session, resolved, menuFeedback);
  const unlinkLead = (machine: MachineRecord, session: GhostexSession, allOfLead: boolean) =>
    unlinkLeadWith(machine, session, allOfLead, menuFeedback);

  /** What the Goal & Instructions and Memory editors refresh from (direct HTTP with CLI fallback). */
  const loadCoordinatorDetails = (
    ctx: SessionContext,
    mode: CoordinatorDetailsMode,
  ): Promise<CoordinatorDetails> =>
    fetchCoordinatorDetails(
      ctx.machine,
      {
        projectId: ctx.item.session.projectId,
        sessionId: ctx.item.session.sessionId,
        globalRef: ctx.item.session.globalRef,
        title: sessionTitle(ctx.item.session),
      },
      { includeStandingRules: mode === 'memory' },
    );

  /** The playbook the coordinator reads (direct HTTP `/api/readCoordinatorGuide` with CLI fallback). */
  const loadCoordinatorPlaybook = (ctx: SessionContext): Promise<string> =>
    loadPlaybook(ctx.machine, ctx.item.session.projectId);

  /** Saves an editor's copy via direct HTTP (with CLI fallback) and keeps caches synchronized. */
  const saveCoordinatorDetails = async (ctx: SessionContext, edit: CoordinatorDetailsEdit): Promise<void> => {
    await saveCoordinatorDetailsRpc(
      ctx.machine,
      {
        projectId: ctx.item.session.projectId,
        sessionId: ctx.item.session.sessionId,
        globalRef: ctx.item.session.globalRef,
        title: sessionTitle(ctx.item.session),
      },
      edit,
    );
    setOverlay(NONE);
    setTransientStatus(COORDINATOR_UPDATED_NOTICE);
  };

  /** The Link to picker's suggestions for `query` (`ghostex link-session --candidates`). */
  const loadWorkLinkCandidates = async (
    ctx: SessionContext,
    kind: WorkLinkKind,
    query: string,
  ): Promise<WorkLinkCandidates> => {
    const { session } = ctx.item;
    const result = await runGhostexCli(
      ctx.machine,
      workLinkCandidatesCommand(session.sessionId, session.projectId, kind, query),
      { timeoutMs: 45_000 },
    );
    return parseWorkLinkCandidates(result.json);
  };

  /** A pick in the Link to picker: the chosen values replace what that kind linked to. */
  const saveWorkLinks = (ctx: SessionContext, kind: WorkLinkKind, values: readonly string[]): void => {
    const { session } = ctx.item;
    setOverlay(NONE);
    const links =
      kind === 'pullRequest'
        ? { pullRequest: values[0] ?? 'none' }
        : kind === 'linearProject'
          ? { linearProject: values[0] ?? '' }
          : kind === 'githubProject'
            ? { githubProject: values[0] ?? 'none' }
            : kind === 'linearIssue'
              ? { linearIssues: values }
              : { githubIssues: values };
    void runSessionCommand(ctx.machine, setSessionWorkLinksCommand(session.sessionId, session.projectId, links));
  };

  /** Close the menu, put `text` on the phone's clipboard and say so. */
  const copyToClipboard = (text: string, notice: string): void => {
    setOverlay(NONE);
    copyWithNotice(text, notice, menuFeedback);
  };

  /** One `command` message from a session or project menu. */
  const runMenuMessage = (
    machine: MachineRecord,
    message: SidebarMenuMessage,
    scope: { session?: SessionContext; project?: ProjectContext },
  ): void => {
    const requireSession = (): SessionContext => {
      if (scope.session === undefined) throw new Error(`Menu message ${message.type} needs a session.`);
      return scope.session;
    };
    const requireProject = (): ProjectContext => {
      if (scope.project === undefined) throw new Error(`Menu message ${message.type} needs a project.`);
      return scope.project;
    };
    // Close, Close Below, Close Inactive, Close Project, Remove Worktree and Make Coordinator asked "Are you sure?" on
    // their own row already (./confirm-commands.ts), so they act at once.
    switch (message.type) {
      case 'closeSession': {
        const action = closeSessionAction(requireSession().item.session, 'phone.sessionMenu');
        void runSessionCommand(machine, action.command, {
          closeWarmSessionId: action.sessionId,
          optimisticChange: action.optimisticChange,
        });
        return;
      }
      case 'closeSessions': {
        requireSession();
        const sessions = message.sessionIds.map((sessionId) => menuSession(machine, sessionId));
        void runBulkSessionActions(machine, sessions.map(closeSessionActionFrom('phone.closeBelow')));
        return;
      }
      case 'setSessionsSleeping':
        void runBulkSessionActions(
          machine,
          message.sessionIds.map((sessionId) => lifecycleSessionAction(menuSession(machine, sessionId), true)),
        );
        return;
      case 'forkSession':
        void runCreationFlow(
          machine,
          forkSessionCommand(message.sessionId),
          ProgressCopy.creatingTerminal(requireSession().item.projectTitle),
        );
        return;
      case 'bringBackFork':
        void bringBackForkWith(machine, requireSession().item.session, menuFeedback);
        return;
      case 'exportSessionTranscript':
        void exportTranscript(requireSession());
        return;
      case 'makeCoordinator': {
        const { session } = requireSession().item;
        setOverlay(NONE);
        void makeCoordinator(machine, session);
        return;
      }
      case 'sleepInactiveCoordinatorThreads':
        void sleepInactiveCoordinatorThreads(machine, requireSession().item.session);
        return;
      case 'copyWorkspaceProjectPathForGroup': {
        const { header } = requireProject();
        copyToClipboard(header.projectPath, COPY_NOTICES.path);
        return;
      }
      case 'copySessionDetails':
        copyToClipboard(message.text, COPY_NOTICES.details);
        return;
      case 'copyText':
        copyToClipboard(message.text, COPY_NOTICES.text);
        return;
      case 'copyProjectFolderPath':
        copyToClipboard(message.path, COPY_NOTICES.path);
        return;
      case 'setSessionWorkLinks': {
        const { session } = requireSession().item;
        setOverlay(NONE);
        void runSessionCommand(
          machine,
          setSessionWorkLinksCommand(session.sessionId, session.projectId, message.links),
        );
        return;
      }
      case 'removeWorkspaceProjectForGroup': {
        const { header } = requireProject();
        void runSessionCommand(machine, removeProjectCommand(header.projectId), {
          optimisticChange: { kind: 'projectHide', projectId: header.projectId },
        });
        return;
      }
      case 'setProjectMainFolder':
      case 'removeProjectFolder': {
        const { header } = requireProject();
        const action = message.type === 'setProjectMainFolder' ? 'main' : 'remove';
        void runSessionCommand(machine, projectFolderCommand(action, header.projectId, message.folder));
        return;
      }
      case 'wakeProjectSleepingSessions': {
        const sessions = sessionsForProject(machine, requireProject().header);
        void runBulkSessionActions(
          machine,
          sessions
            .filter(isSleepableSession)
            .filter(isSleepingSession)
            .map((session) => lifecycleSessionAction(session, false)),
        );
        return;
      }
      case 'sleepInactiveProjectSessions': {
        const sessions = sessionsForProject(machine, requireProject().header);
        void runBulkSessionActions(
          machine,
          sessions
            .filter(isSleepableSession)
            .filter(isInactiveSession)
            .map((session) => lifecycleSessionAction(session, true)),
        );
        return;
      }
      case 'fullReloadProjectZmxSessions': {
        const sessions = sessionsForProject(machine, requireProject().header);
        void runBulkSessionActions(
          machine,
          sessions.filter((session) => !isBrowserSession(session)).map(reloadSessionAction),
        );
        return;
      }
      case 'closeInactiveProjectSessions': {
        const { header } = requireProject();
        const inactive = sessionsForProject(machine, header).filter(isInactiveSession);
        void runBulkSessionActions(machine, inactive.map(closeSessionActionFrom('phone.closeInactive')));
        return;
      }
      case 'closeWorkspaceProjectForGroup': {
        const { header } = requireProject();
        const copy = header.closeTarget ?? { machineId: machine.id, projectId: header.projectId };
        const target = useMachinesStore.getState().machines.find((entry) => entry.id === copy.machineId);
        setOverlay(NONE);
        if (target !== undefined) void closeProject(target, copy.projectId);
        return;
      }
      default: {
        const action = sessionMessageAction(machine, message);
        void runSessionCommand(machine, action.command, {
          closeWarmSessionId: action.closeWarmSession ? action.sessionId : undefined,
          optimisticChange: action.optimisticChange,
        });
      }
    }
  };

  /** Runs a menu row's command the way the desktop's sidebar dispatcher does, through the CLI. */
  const runMenuCommand = (
    machine: MachineRecord,
    menuCommand: SidebarMenuCommand,
    scope: { session?: SessionContext; project?: ProjectContext },
  ): void => {
    try {
      switch (menuCommand.type) {
        case 'command':
          runMenuMessage(machine, menuCommand.message, scope);
          return;
        case 'batch':
          void runBulkSessionActions(
            machine,
            menuCommand.messages.map((message) => sessionMessageAction(machine, message)),
          );
          return;
        case 'sessionAction': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('A session action needs a session.');
          if (menuCommand.action === 'rename') setOverlay({ kind: 'rename', ctx, error: null });
          else if (menuCommand.action === 'note') setOverlay({ kind: 'sessionNote', ctx });
          else if (menuCommand.action === 'linkWork') {
            setOverlay({ kind: 'workLinkPicker', ctx, linkKind: menuCommand.kind });
          } else setOverlay({ kind: 'delayedSend', ctx });
          return;
        }
        case 'snooze':
        case 'unsnooze': {
          const ctx = scope.session;
          if (ctx === undefined || snoozeSession === undefined) throw new Error('Snooze needs a session.');
          setOverlay(NONE);
          const { session } = ctx.item;
          if (menuCommand.type === 'unsnooze') void snoozeSession(machine, session, null);
          else if (menuCommand.length === null) {
            pickSnoozeEnd((untilMs) => void snoozeSession(machine, session, new Date(untilMs)));
          } else void snoozeSession(machine, session, new Date(snoozeEnd(menuCommand.length, Date.now())));
          return;
        }
        case 'answerWorkCleanup': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Clean up needs a session.');
          setOverlay(NONE);
          workChipActions(machine, ctx.item.session)?.answerCleanup(menuCommand.answer);
          return;
        }
        case 'movePinned': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Moving needs a session.');
          const writes = planPinnedMove(pinnedPeersFor(ctx), machine.id, menuCommand.sessionId, menuCommand.move);
          setOverlay(NONE);
          // Each row's place is written on its own computer, as the desktop's pinned drag does.
          const computers = useMachinesStore.getState().machines;
          for (const machineId of new Set(writes.map((write) => write.machineId))) {
            const target = computers.find((entry) => entry.id === machineId);
            if (target === undefined) continue;
            void runBulkSessionActions(
              target,
              writes
                .filter((write) => write.machineId === machineId)
                .map((write) => pinnedOrderAction(write.sessionId, write.sidebarOrder)),
            );
          }
          return;
        }
        case 'moveToProject': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Move to Project needs a chat.');
          setOverlay({ kind: 'moveToProject', ctx });
          return;
        }
        case 'sessionLinks': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Links need a session.');
          setOverlay({ kind: 'sessionLinks', ctx });
          return;
        }
        case 'changes': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Changes need a session.');
          const { session } = ctx.item;
          const project = summaryFor(machine.id)?.projects.find((entry) => entry.projectId === session.projectId);
          setOverlay(NONE);
          navigation.navigate('Changes', {
            machineId: machine.id,
            projectId: session.projectId,
            projectName: project?.name ?? session.projectName,
          });
          return;
        }
        case 'beads': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Beads need a session.');
          if (!beadsOnIn(summaryFor(machine.id))) throw new Error(`Beads is turned off on ${machineName(machine)}.`);
          const { session } = ctx.item;
          const project = summaryFor(machine.id)?.projects.find((entry) => entry.projectId === session.projectId);
          setOverlay(NONE);
          navigation.navigate('Beads', {
            machineId: machine.id,
            projectId: session.projectId,
            projectName: project?.name ?? session.projectName,
            projectPath: project?.path ?? '',
          });
          return;
        }
        case 'projectActions': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Actions… needs a session.');
          const project = sessionProjectContext(ctx);
          if (project === null) throw new Error('That project is no longer on the computer.');
          setOverlay({ kind: 'actionsMenu', ctx: project });
          return;
        }
        case 'claudeCloudTerminal': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('Open Terminal needs a session.');
          void openSessionTerminal(machine, ctx.item.session);
          return;
        }
        case 'voiceCall': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('A voice call needs a session.');
          const { session } = ctx.item;
          setOverlay(NONE);
          callVoiceAbout(
            machine,
            {
              projectId: session.projectId,
              sessionId: session.sessionId,
              title: session.displayTitle.length > 0 ? session.displayTitle : session.sessionId,
            },
            () => navigation.navigate('Voice'),
          );
          return;
        }
        case 'coordinatorSessionAction': {
          const ctx = scope.session;
          if (ctx === undefined) throw new Error('A coordinator action needs a session.');
          if (menuCommand.action === 'goal' || menuCommand.action === 'memory') {
            setOverlay({ kind: 'coordinatorDetails', ctx, mode: menuCommand.action });
            return;
          }
          if (menuCommand.action === 'viewPlaybook') {
            setOverlay({ kind: 'coordinatorPlaybook', ctx });
            return;
          }
          if (menuCommand.action === 'makeMain') {
            closeSessionMenuThen(() => void makeMainCoordinator(machine, ctx.item.session));
            return;
          }
          if (menuCommand.action === 'unlinkLead' || menuCommand.action === 'stopLeading') {
            setOverlay(NONE);
            void unlinkLead(machine, ctx.item.session, menuCommand.action === 'stopLeading');
            return;
          }
          setOverlay(NONE);
          void resolveCoordinatorThread(machine, ctx.item.session, menuCommand.action === 'markDone');
          return;
        }
        case 'host':
          // Only the terminal's ⋯ makes these rows (components/terminal/TerminalMenu.tsx).
          return;
        case 'projectMembership': {
          const ctx = scope.project;
          if (ctx === undefined) throw new Error('A project group change needs a project.');
          const state = summaryFor(machine.id)?.projectCollectionsState ?? null;
          const projectId = ctx.header.projectId;
          setOverlay(NONE);
          runCollectionsUpdate(
            machine,
            menuCommand.action === 'createCollection'
              ? stateWithNewCollection(state, projectId)
              : menuCommand.collectionId === undefined
                ? stateWithoutProject(state, projectId)
                : stateWithProjectInCollection(state, menuCommand.collectionId, projectId),
          );
          return;
        }
      }
    } catch (error) {
      setOverlay(NONE);
      setTransientStatus(error instanceof Error ? error.message : String(error));
    }
  };

  /** The session row's context menu at `menuPath` (./sidebar-menus.ts builds it). */
  const sessionMenuView = (
    ctx: SessionContext,
    menuPath: readonly string[],
  ): { subtitle: string; items: ContextMenuItem[] } => {
    const layout = sessionMenuLayout;
    const actionsProject = ctx.unified === true ? sessionProjectContext(ctx) : null;
    const actionsEntry = actionsProject === null ? null : actionsEntryOf(actionsProject);
    const menu = buildSessionMenu(
      {
        session: ctx.item.session,
        capabilities: ctx.item.capabilities,
        customTags: summaryFor(ctx.machine.id)?.customSessionTags ?? EMPTY_CUSTOM_SESSION_TAGS,
        below: sessionsBelow(ctx),
        threads: ctx.item.session.isCoordinator
          ? (summaryFor(ctx.machine.id)?.sessions ?? []).filter(
              (thread) =>
                thread.coordinatorProjectId === ctx.item.session.projectId &&
                thread.coordinatorSessionId === ctx.item.session.sessionId,
            )
          : [],
        project:
          summaryFor(ctx.machine.id)?.projects.find((project) => project.projectId === ctx.item.session.projectId) ??
          null,
        voiceCall:
          VOICE_SUPPORTED &&
          chatMachineLink(ctx.machine).capabilities()?.includes('voiceAgent') === true &&
          voiceAgentOnFor(ctx.machine.id),
        sessionNotes: sessionNotesOnIn(summaryFor(ctx.machine.id)),
        sessionTags: sessionTagsOnIn(summaryFor(ctx.machine.id)),
        delayedSend: delayedSendOnIn(summaryFor(ctx.machine.id)),
        closeAfterDone: closeAfterDoneOnIn(summaryFor(ctx.machine.id)),
        beads: beadsOnIn(summaryFor(ctx.machine.id)),
        // Both lists offer Snooze, as both desktop sidebars do (the Project list's Snoozed section, contract/grouping.ts).
        snooze: true,
        tagListItems: summaryFor(ctx.machine.id)?.sessionTagListItems,
        parking: summaryFor(ctx.machine.id)?.enableSessionParking !== false,
        pinnedMoves: pinnedMovesOf(pinnedPeersFor(ctx), ctx.machine.id, ctx.item.session.sessionId),
        actionsIcon:
          actionsEntry === null ? undefined : actionsEntry.action.actionType === 'browser' ? 'world' : 'player-play',
      },
      layout,
    );
    const view = sidebarMenuView(
      menu,
      menuPath,
      {
        openPath: (next) => {
          if (
            ctx.item.session.isCoordinator &&
            next.length > 0 &&
            next[next.length - 1] === entryLabel(layout, 'coordinator')
          ) {
            prefetchCoordinatorPlaybook(ctx.machine, ctx.item.session.projectId);
            prefetchCoordinatorDetails(
              ctx.machine,
              {
                projectId: ctx.item.session.projectId,
                sessionId: ctx.item.session.sessionId,
                globalRef: ctx.item.session.globalRef,
                title: sessionTitle(ctx.item.session),
              },
              { includeStandingRules: true },
            );
          }
          setOverlay({ kind: 'sessionMenu', ctx, menuPath: next });
        },
        run: (menuCommand) => runMenuCommand(ctx.machine, menuCommand, { session: ctx }),
      },
      appearance.foreground,
    );
    // CDXC:SessionStatus 2026-10-15 SEE-ALSO: contract/programStatus.ts (the line the program reported, shown on long press only).
    const programLine = ctx.item.session.programStatusLine;
    // CDXC:Notifications 2026-11-08 SEE-ALSO: components/sessions/sessionStatus.ts `isBlocked` (why the red dot is red, on long press, as the desktop row's hover says it).
    const blocked = blockedDetail(ctx.item.session);
    const notes = [
      ...(blocked !== null ? [{ kind: 'note' as const, key: 'blocked', label: blocked }] : []),
      ...(programLine.length > 0 ? [{ kind: 'note' as const, key: 'program-status', label: programLine }] : []),
    ];
    const items =
      view.openedLabel === null && notes.length > 0
        ? [...notes, { kind: 'separator' as const, key: 'program-status-sep' }, ...view.items]
        : view.items;
    return { subtitle: view.openedLabel ?? ctx.item.projectTitle, items };
  };

  /** Where the project sits among its computer's drawn projects, for Move Project Up and Down. */
  const projectOrderOf = (ctx: ProjectContext) => {
    const orderedHeaders: ProjectHeaderItem[] = [];
    for (const block of entries) {
      if (block.machineId !== ctx.machine.id) continue;
      if (block.kind === 'project') orderedHeaders.push(block.card.header);
      else if (block.kind === 'collection') {
        for (const projectBlock of block.projects) orderedHeaders.push(projectBlock.header);
      }
    }
    const projectIds = orderedHeaders.map((entry) => entry.projectId).filter((projectId) => projectId.length > 0);
    const index = projectIds.indexOf(ctx.header.projectId);
    const canMove = ctx.header.projectId.length > 0 && index >= 0;
    const moved = (direction: 'up' | 'down'): string[] => {
      const next = [...projectIds];
      const destination = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || destination < 0 || destination >= next.length) return next;
      const [projectId] = next.splice(index, 1);
      next.splice(destination, 0, projectId);
      return next;
    };
    return { canMoveUp: canMove && index > 0, canMoveDown: canMove && index < projectIds.length - 1, moved };
  };

  /** One of the phone's own project menu rows (./sidebar-menus.ts `ProjectOwnAction`). */
  const runProjectOwn = (ctx: ProjectContext, action: ProjectOwnAction): void => {
    const { header } = ctx;
    switch (action) {
      case 'projectActions':
        setOverlay({ kind: 'actionsMenu', ctx });
        return;
      case 'renameProject':
        setOverlay(NONE);
        navigation.navigate('ProjectEditor', { machineId: ctx.machine.id, projectId: header.projectId });
        return;
      case 'files':
        setOverlay(NONE);
        navigation.navigate('Docs', {
          machineId: ctx.machine.id,
          projectId: header.projectId,
          projectName: header.title,
          projectPath: header.projectPath,
        });
        return;
      case 'automations':
        setOverlay(NONE);
        navigation.navigate('Automations', {
          machineId: ctx.machine.id,
          projectId: header.projectId,
          projectName: header.title,
          projectPath: header.projectPath,
        });
        return;
      case 'autopilot':
        setOverlay(NONE);
        void setProjectAutopilot(
          ctx.machine,
          header.projectId,
          autopilotByMachineId[ctx.machine.id]?.[header.projectId] !== true,
        );
        return;
      case 'projectDetails':
        setOverlay({ kind: 'projectDetails', ctx });
        return;
      case 'moveProjectUp':
      case 'moveProjectDown': {
        const direction = action === 'moveProjectUp' ? 'up' : 'down';
        void runSessionCommand(ctx.machine, moveProjectCommand(header.projectId, direction), {
          optimisticChange: { kind: 'projectOrder', projectOrder: projectOrderOf(ctx).moved(direction) },
        });
        return;
      }
      case 'refreshSessions':
        setOverlay(NONE);
        void refreshMachine(ctx.machine);
        return;
    }
  };

  /**
   * The project header's context menu at `menuPath`: the project menu's layout (./sidebar-menus.ts
   * `buildProjectMenu`), with the phone's own rows in their places.
   *
   * CDXC:Sessions 2026-10-08 DECISION:
   * User: "move almost all of the buttons that appear next to an expanded project into the 3 dots menu; just keep the agent picker one and the new agent one." The project's quick actions used to be header buttons; they are this menu's Actions… row. New Terminal stays the header's own button and is not in this menu (CDXC:ContextMenus 2026-12-06 in gx-core sidebar_menu/layout.rs: "Remove terminal button from here please"). (Its Show fewer sessions row went with the compact list on 2026-10-13, CDXC:Projects in contract/grouping.ts.)
   */
  const projectMenuView = (
    ctx: ProjectContext,
    menuPath: readonly string[],
  ): { subtitle?: string; items: ContextMenuItem[] } => {
    const { header } = ctx;
    /*
     * CDXC:Projects 2026-11-27 DECISION:
     * User (Q5282 A): No project's menu is New Chat and Hide only (gx-core sidebar_menu/project.rs). The phone hides
     * no project, so it keeps New Chat alone.
     * CDXC:Projects 2026-12-15 DECISION: User (Q1605 notes): No project's menu also has Configure, which opens the
     * folder its chats start in. That field is on the computer only, so Configure opens it there (screens/settings/search/computerOnlySettings.ts).
     */
    if (header.isNoProject === true) {
      return {
        items: [
          {
            kind: 'item',
            key: 'new-chat',
            label: 'New Chat',
            icon: <MessagePlusGlyph size={14} color={menuIconColor} />,
            onPress: () => {
              setOverlay(NONE);
              const primary = resolvePrimaryAgent(header);
              if (primary !== null) launchAgent(ctx.machine, header, primary, true);
              else setOverlay({ kind: 'agentMenu', ctx });
            },
          },
          {
            kind: 'item',
            key: 'configure',
            label: 'Configure',
            icon: <SettingsGlyph size={14} color={menuIconColor} />,
            onPress: () => {
              setOverlay(NONE);
              void openNoProjectFolder(ctx.machine);
            },
          },
        ],
      };
    }
    const summary = summaryFor(ctx.machine.id);
    const order = projectOrderOf(ctx);
    // Ghostex AI's project options start no work in the home folder (Q5299, gx-core sidebar_menu/header.rs).
    const home = header.isHome === true;
    const own: ProjectOwnAction[] = ['projectDetails', 'moveProjectUp', 'moveProjectDown', 'refreshSessions'];
    if (!home && actionsEntryOf(ctx) !== null) own.push('projectActions');
    if (header.projectId.length > 0 && header.projectPath.length > 0) own.push('files');
    if (header.projectId.length > 0) own.push('automations');
    const ownDisabled: ProjectOwnAction[] = [];
    if (!order.canMoveUp) ownDisabled.push('moveProjectUp');
    if (!order.canMoveDown) ownDisabled.push('moveProjectDown');
    const bot = summary?.projects.some(
      (project) => project.projectId === header.projectId && project.gbotsProject === true,
    );
    // A GBot's folder is named after its bot, as on the desktop (gx-core sidebar_menu/project.rs).
    if (!home && bot !== true && header.projectId.length > 0) own.push('renameProject');
    const menu = buildProjectMenu(
      {
        groupId: header.projectKey,
        projectId: header.projectId,
        isWorktree: header.icon.isWorktree,
        isHome: home,
        sessions: sessionsForProject(ctx.machine, header),
        collectionId: collectionIdForProject(summary?.projectCollectionsState ?? null, header.projectId),
        collections: summary?.projectCollections ?? [],
        own,
        ownDisabled,
        autopilot: home || bot === true ? null : (autopilotByMachineId[ctx.machine.id]?.[header.projectId] ?? null),
        folders: home || bot === true ? null : projectFoldersOf(header),
      },
      sessionMenuLayout,
    );
    const view = sidebarMenuView(
      menu,
      menuPath,
      {
        openPath: (next) => setOverlay({ kind: 'projectMenu', ctx, menuPath: next }),
        run: (menuCommand) =>
          menuCommand.type === 'projectOwn'
            ? runProjectOwn(ctx, menuCommand.action)
            : runMenuCommand(ctx.machine, menuCommand, { project: ctx }),
      },
      appearance.foreground,
    );
    // CDXC:ProjectHeader 2026-11-26: no "Project" under the name; the root shows the project's computer icons there.
    return view.openedLabel !== null ? { subtitle: view.openedLabel, items: view.items } : { items: view.items };
  };

  /**
   * A long press on one of the project's folder rows (components/sessions/ProjectFolders.tsx): that folder's rows of the
   * project menu's Folders submenu (`projectFolderMenu`); `folder` is null for the main folder.
   */
  const projectFolderMenuView = (ctx: ProjectContext, folder: string | null): ContextMenuItem[] => {
    const folders = projectFoldersOf(ctx.header);
    if (folders === null) return [];
    const view = sidebarMenuView(
      projectFolderMenu(ctx.header.projectKey, folders, folder),
      [],
      {
        openPath: () => undefined,
        run: (menuCommand) => runMenuCommand(ctx.machine, menuCommand, { project: ctx }),
      },
      appearance.foreground,
    );
    return view.items;
  };

  /** COLLECTION header menu root — desktop project-collection menu. */
  const collectionMenuRootItems = (ctx: CollectionContext): ContextMenuItem[] => {
    const summary = summaryFor(ctx.machine.id);
    const state = summary?.projectCollectionsState ?? null;
    const sessions = collectionMemberSessions(ctx);
    // Native chats are never slept or woken from a menu (CDXC:SessionSleep 2026-11-27 in sidebar-menus.ts `canSleep`).
    const awake = sessions.filter(isSleepableSession).filter(isRunningSession);
    const sleeping = sessions.filter(isSleepableSession).filter(isSleepingSession);
    // A coordinator's thread is never pinned (CDXC:Coordinators 2026-11-25 in contract/coordinatorTree.ts).
    const unpinned = sessions.filter((session) => !session.isPinned && !staysUnderCoordinator(session));
    const pinned = sessions.filter((session) => session.isPinned);
    const nonBrowser = sessions.filter((session) => !isBrowserSession(session));
    const items: ContextMenuItem[] = [];

    if (awake.length > 0) {
      items.push({
        kind: 'item',
        key: 'sleep',
        label: 'Sleep sessions',
        icon: <SleepGlyph size={14} color={menuIconColor} />,
        onPress: () =>
          void runBulkSessionActions(
            ctx.machine,
            awake.map((session) => lifecycleSessionAction(session, true)),
          ),
      });
    }
    if (sleeping.length > 0) {
      items.push({
        kind: 'item',
        key: 'wake',
        label: 'Wake sessions',
        icon: <PlayGlyph size={14} color={menuIconColor} />,
        onPress: () =>
          void runBulkSessionActions(
            ctx.machine,
            sleeping.map((session) => lifecycleSessionAction(session, false)),
          ),
      });
    }
    if (unpinned.length > 0) {
      items.push({
        kind: 'item',
        key: 'pin',
        label: 'Pin sessions',
        icon: <PinGlyph size={14} color={menuIconColor} />,
        onPress: () =>
          void runBulkSessionActions(
            ctx.machine,
            unpinned.map((session) => pinSessionAction(session, true)),
          ),
      });
    }
    if (pinned.length > 0) {
      items.push({
        kind: 'item',
        key: 'unpin',
        label: 'Unpin sessions',
        icon: <PinGlyph size={14} color={menuIconColor} />,
        onPress: () =>
          void runBulkSessionActions(
            ctx.machine,
            pinned.map((session) => pinSessionAction(session, false)),
          ),
      });
    }
    if (nonBrowser.length > 0) {
      items.push({
        kind: 'item',
        key: 'full-reload',
        label: 'Full Reload sessions',
        icon: <RefreshGlyph size={14} color={menuIconColor} />,
        onPress: () => void runBulkSessionActions(ctx.machine, nonBrowser.map(reloadSessionAction)),
      });
    }
    if (items.length > 0) items.push({ kind: 'separator', key: 'sep-1' });
    items.push({
      kind: 'item',
      key: 'rename',
      label: 'Rename group',
      icon: <PencilGlyph size={14} color={menuIconColor} />,
      onPress: () => setOverlay({ kind: 'collectionRename', ctx, error: null }),
    });
    items.push({
      kind: 'item',
      key: 'color',
      label: 'Group color',
      icon: <PaletteGlyph size={14} color={menuIconColor} />,
      submenu: true,
      onPress: () => setOverlay({ kind: 'collectionMenu', ctx, view: 'colors' }),
    });
    items.push({
      kind: 'item',
      key: 'delete',
      label: 'Delete group',
      icon: <TrashGlyph size={14} color={dangerIconColor} />,
      destructive: true,
      confirm: true,
      onPress: () => runCollectionsUpdate(ctx.machine, stateWithoutCollection(state, ctx.header.collectionId)),
    });
    items.push({
      kind: 'item',
      key: 'close-all',
      label: 'Close all sessions',
      icon: <XGlyph size={14} color={dangerIconColor} />,
      destructive: true,
      disabled: sessions.length === 0,
      confirm: true,
      onPress: () => void runBulkSessionActions(ctx.machine, sessions.map(closeSessionActionFrom('phone.closeAll'))),
    });
    return items;
  };

  /** COLLECTION "Group color" submenu — shared desktop/mobile swatch radio list. */
  const collectionColorItems = (ctx: CollectionContext): ContextMenuItem[] => {
    const summary = summaryFor(ctx.machine.id);
    const state = summary?.projectCollectionsState ?? null;
    const items: ContextMenuItem[] = [
      {
        kind: 'item',
        key: 'back',
        label: 'Back',
        icon: <ArrowGlyph size={14} color={menuIconColor} direction="left" />,
        onPress: () => setOverlay({ kind: 'collectionMenu', ctx, view: 'root' }),
      },
      { kind: 'separator', key: 'sep-back' },
    ];
    for (const option of COLLECTION_COLOR_OPTIONS) {
      items.push({
        kind: 'item',
        key: option.value,
        label: option.label,
        swatch: option.value,
        selected: ctx.header.color === option.value,
        onPress: () =>
          runCollectionsUpdate(ctx.machine, stateWithCollectionColor(state, ctx.header.collectionId, option.value)),
      });
    }
    return items;
  };

  /** Named session-group header menu — desktop group-head menu. */
  const groupMenuItems = (ctx: GroupContext): ContextMenuItem[] => {
    const sessions = groupMemberSessions(ctx);
    const running = sessions.filter(isSleepableSession).filter(isRunningSession);
    const sleeping = sessions.filter(isSleepableSession).filter(isSleepingSession);
    const allSleeping = running.length === 0 && sleeping.length > 0;
    const nonBrowser = sessions.filter((session) => !isBrowserSession(session));
    const items: ContextMenuItem[] = [];
    if (nonBrowser.length > 0) {
      items.push({
        kind: 'item',
        key: 'full-reload',
        label: 'Full Reload',
        icon: <RefreshGlyph size={14} color={menuIconColor} />,
        onPress: () => void runBulkSessionActions(ctx.machine, nonBrowser.map(reloadSessionAction)),
      });
    }
    items.push({
      kind: 'item',
      key: 'sleep',
      label: allSleeping ? 'Wake' : 'Sleep',
      icon: allSleeping ? (
        <PlayGlyph size={14} color={menuIconColor} />
      ) : (
        <SleepGlyph size={14} color={menuIconColor} />
      ),
      disabled: allSleeping ? sleeping.length === 0 : running.length === 0,
      onPress: () => {
        const targets = allSleeping ? sleeping : running;
        void runBulkSessionActions(
          ctx.machine,
          targets.map((session) => lifecycleSessionAction(session, !allSleeping)),
        );
      },
    });
    items.push({ kind: 'separator', key: 'sep-1' });
    items.push({
      kind: 'item',
      key: 'close',
      label: 'Close',
      icon: <XGlyph size={14} color={dangerIconColor} />,
      destructive: true,
      disabled: sessions.length === 0,
      confirm: true,
      onPress: () => void runBulkSessionActions(ctx.machine, sessions.map(closeSessionActionFrom('phone.closeGroup'))),
    });
    return items;
  };

  /**
   * The Parked heading's menu (gx-core `section_menu`): Sleep All and Close All act on every parked
   * session of the project, the ones a collapsed heading hides too.
   *
   * CDXC:Sessions 2026-10-09 DECISION:
   * User: right-clicking the Parked header offers Sleep All and Close All; the phone's long press on the Parked heading opens the same menu. Sleep All sleeps the running parked sessions and is greyed when there are none; Close All asks first, like the other bulk closes.
   *
   * SEE-ALSO: packages/gx-core/src/sidebar_menu/section.rs.
   */
  const parkedMenuItems = (ctx: ParkedContext): ContextMenuItem[] => {
    const summary = summaryFor(ctx.machine.id);
    const parked = ctx.item.status.sessionIds.flatMap((sessionId) => {
      const session = summary?.sessions.find((entry) => entry.sessionId === sessionId);
      return session === undefined ? [] : [session];
    });
    const sleepable = parked.filter(
      (session) => !isBrowserMenuSession(session) && isSleepableSession(session) && isRunningMenuSession(session),
    );
    return [
      {
        kind: 'item',
        key: 'sleep-all',
        label: 'Sleep All',
        icon: <SleepGlyph size={14} color={menuIconColor} />,
        disabled: sleepable.length === 0,
        onPress: () => {
          setOverlay(NONE);
          void runBulkSessionActions(
            ctx.machine,
            sleepable.map((session) => lifecycleSessionAction(session, true)),
          );
        },
      },
      { kind: 'separator', key: 'sep-1' },
      {
        kind: 'item',
        key: 'close-all',
        label: 'Close All',
        icon: <XGlyph size={14} color={dangerIconColor} />,
        destructive: true,
        disabled: parked.length === 0,
        confirm: true,
        onPress: () => void runBulkSessionActions(ctx.machine, parked.map(closeSessionActionFrom('phone.closeParked'))),
      },
    ];
  };

  /**
   * Project-list rows of the machine menu: what the removed "Projects" header's ⋮ button reached
   * that the machine menu did not already have.
   *
   * CDXC:Sessions 2026-10-08 DECISION:
   * User: "Please remove the 'Projects' header in the sessions list and instead make holding on the machine itself at the top do what the 3 dots button next to Projects does." Recent Projects, Collapse All and Expand All join the machine menu (long press on the machine tab or the page title).
   */
  const projectListMenuItems = (target: MachineRecord): ContextMenuItem[] => {
    const summary = summaryFor(target.id);
    const projectKeys: string[] = [];
    for (const project of summary?.projects ?? []) projectKeys.push(`id:${project.projectId}`);
    const collectionIds = (summary?.projectCollections ?? []).map((entry) => entry.collectionId);
    const hidesEmpty = hidesProjectsWithoutSessions(summary);
    return [
      { kind: 'separator', key: 'sep-project-list' },
      {
        kind: 'item',
        key: 'recent',
        label: 'Recent Projects',
        icon: <RefreshGlyph size={14} color={menuIconColor} />,
        onPress: () => setOverlay({ kind: 'recentProjects', machine: target }),
      },
      {
        kind: 'item',
        key: 'collapse-all',
        label: 'Collapse All',
        icon: <ChevronDownGlyph size={14} color={menuIconColor} rotated />,
        onPress: () => {
          setOverlay(NONE);
          collapse.collapseAllProjects(target.id);
        },
      },
      {
        kind: 'item',
        key: 'expand-all',
        label: 'Expand All',
        icon: <ChevronDownGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          collapse.expandAllProjects(target.id, projectKeys, collectionIds);
        },
      },
      {
        kind: 'item',
        key: 'hide-projects-without-sessions',
        label: 'Hide Projects Without Sessions',
        selected: hidesEmpty,
        hint: 'Leaves projects with no sessions out of the Project list, here and on your computers',
        onPress: () => {
          setOverlay(NONE);
          setSidebarSetting('sidebarHideProjectsWithoutSessions', !hidesEmpty);
        },
      },
    ];
  };

  /**
   * Machine tab long-press menu (mobile-06-sessions.html): the four rows the
   * mockup lists, then the machine-scoped entry points that have no other
   * always-visible home. Retry drops and re-establishes the connection, like
   * the desktop tab glyph; Hide flips the same "Show in Sessions" switch the
   * Machines list and Edit machine expose, without touching live terminals.
   */
  const machineMenuItems = (target: MachineRecord): ContextMenuItem[] => {
    // Same tab order as the strip: the visible machines in saved order. Like the
    // project menu's Move rows, an edge row stays but is disabled; with a single
    // machine neither row shows.
    const visibleMachines = useMachinesStore.getState().machines.filter(isMachineEnabled);
    const tabIndex = visibleMachines.findIndex((entry) => entry.id === target.id);
    const moveRows: ContextMenuItem[] =
      visibleMachines.length > 1 && tabIndex >= 0
        ? [
            {
              kind: 'item',
              key: 'move-left',
              label: StripCopy.menu.moveLeft,
              icon: <ArrowGlyph size={14} color={menuIconColor} direction="left" />,
              disabled: tabIndex === 0,
              onPress: () => {
                setOverlay(NONE);
                useMachinesStore.getState().moveMachine(target.id, 'left');
              },
            },
            {
              kind: 'item',
              key: 'move-right',
              label: StripCopy.menu.moveRight,
              icon: <ArrowGlyph size={14} color={menuIconColor} direction="right" />,
              disabled: tabIndex === visibleMachines.length - 1,
              onPress: () => {
                setOverlay(NONE);
                useMachinesStore.getState().moveMachine(target.id, 'right');
              },
            },
          ]
        : [];
    return [
      // Open screen first while that computer has Remote screen on (remoteScreen/OpenScreenMenuRow.tsx).
      {
        kind: 'custom',
        key: 'open-screen',
        render: () => (
          <OpenScreenMenuRow
            machine={target}
            onOpen={() => {
              setOverlay(NONE);
              navigation.navigate('RemoteScreen', { machineId: target.id });
            }}
          />
        ),
      },
      ...(useInventoryStore.getState().inventoriesByMachineId[target.id]?.lastError != null
        ? [
            {
              kind: 'item' as const,
              key: 'what-can-i-check',
              label: StripCopy.menu.whatCanICheck,
              icon: <InfoGlyph size={14} color={menuIconColor} />,
              onPress: () => {
                setOverlay(NONE);
                navigation.navigate('CantReach', { machineId: target.id });
              },
            },
          ]
        : []),
      {
        kind: 'item',
        key: 'retry',
        label: StripCopy.menu.retry,
        icon: <RefreshGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          void reconnectMachine(target);
        },
      },
      {
        kind: 'item',
        key: 'edit',
        label: StripCopy.menu.edit,
        icon: <PencilGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('MachineForm', { machineId: target.id });
        },
      },
      ...moveRows,
      {
        kind: 'item',
        key: 'hide',
        label: StripCopy.menu.hide,
        icon: <EyeOffGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          useMachinesStore.getState().setMachineDisabled(target.id, true);
        },
      },
      {
        kind: 'item',
        key: 'all-machines',
        label: StripCopy.menu.allMachines,
        icon: <MachinesGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('Machines');
        },
      },
      { kind: 'separator', key: 'sep-1' },
      {
        kind: 'item',
        key: 'add-project',
        label: StripCopy.menu.addProject,
        icon: <PlusGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('AddProjectSource', { machineId: target.id });
        },
      },
      {
        kind: 'item',
        key: 'automations',
        label: AutomationsCopy.menuLabel,
        icon: <ClockGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('Automations', { machineId: target.id });
        },
      },
      {
        kind: 'item',
        key: 'web-preview',
        label: WebPreviewCopy.menuLabel,
        icon: <WorldGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('WebPreviewPorts', { machineId: target.id });
        },
      },
      ...projectListMenuItems(target),
    ];
  };

  /**
   * Header hamburger menu: the everyday rows, then Settings and More. Machine-scoped
   * actions are available only when the selected machine has the required data.
   *
   * CDXC:RemoteMachines 2026-12-06 DECISION:
   * User (phone menus survey, Q669 B): "six everyday rows, the rest under More". Sort & Filter (with
   * Computers when every computer shows), Search Prompts, Add Project and Recent Projects stay on top; More
   * holds Automations, Import from computer, Links, Send Bug / Feedback and Logs (`appMenuMoreItems`). The user chose
   * knowingly to move Import from computer into More, superseding its place after Recent Projects (Q6017).
   *
   * CDXC:GBots 2026-12-10 DECISION: GBots (in the GBots list: Sessions, to go back) is the menu's first row while the
   * computer has GBots on (the DECISION in contract/gbots.ts).
   *
   * CDXC:RemoteMachines 2026-12-25 DECISION: the menu ends with Settings, then More, and has no Logout: "Remove logout
   * from here (why do we need it even). Also move settings to switched with more." Supersedes Logout at the end (Q669 B)
   * and Settings under More (2026-12-10). Logout was Android only and just closed the app with its
   * connections, with no sign-out: Exit on Android's Ghostex notification stops the background part, swiping the app
   * away closes the rest, and a computer is removed in Devices. More's icon is three dots
   * in a row (Q2902, picked over four squares, layers, a box and a briefcase): "change icon for more to be something
   * else i dont like this one", about three dots one above the other.
   */
  const appMenuItems = (target: MachineRecord | null, anchor?: MenuAnchor): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];
    if (gbotsSpace.shown) {
      items.push({
        kind: 'item',
        key: 'sessions-list',
        label: 'Sessions',
        icon: <ListGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          gbotsSpace.show(false);
        },
      });
    } else if (gbotsSpace.available) {
      items.push({
        kind: 'item',
        key: 'gbots-list',
        label: 'GBots',
        icon: <GbotGhost color={menuIconColor} size={14} features={false} />,
        onPress: () => {
          setOverlay(NONE);
          gbotsSpace.show(true);
        },
      });
    }
    // The way to the Inbox itself; the line above the bottom bar goes to Catch up (triage/InboxLine.tsx).
    if (currentInbox().loaded) {
      items.push({
        kind: 'item',
        key: 'inbox',
        label: InboxCopy.title,
        icon: <Glyph name="inbox" size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('Inbox');
        },
      });
    }
    items.push({
      kind: 'item',
      key: 'search-prompts',
      label: 'Search Prompts',
      icon: <SearchGlyph size={14} color={menuIconColor} />,
      disabled: target === null,
      onPress: () => {
        if (target === null) return;
        setOverlay(NONE);
        navigation.navigate('FindPrompts', { machineId: target.id });
      },
    });
    // CDXC:RemoteMachines 2026-11-20 DECISION: Add Project sits in the ☰ menu right above Recent Projects (issue #679, the user's triage answer): the redesign that moved Recent Projects here left Add Project only on a computer tab's long-press, where nobody found it.
    if (target !== null && openAddProject !== null) {
      items.push({
        kind: 'item',
        key: 'add-project',
        label: StripCopy.menu.addProject,
        icon: <PlusGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          openAddProject(target.id);
        },
      });
    }
    const recentSummary = target === null ? null : summaryFor(target.id);
    if (target !== null && (recentSummary?.moreRecentProjects || recentProjectsWithoutGbots(recentSummary).length > 0)) {
      items.push({
        kind: 'item',
        key: 'recent-projects',
        label: 'Recent Projects',
        icon: <ClockGlyph size={14} color={menuIconColor} />,
        onPress: () => setOverlay({ kind: 'recentProjects', machine: target }),
      });
    }
    items.push({
      kind: 'item',
      key: 'settings',
      label: 'Settings',
      icon: <SettingsGlyph size={14} color={menuIconColor} />,
      onPress: () => {
        setOverlay(NONE);
        navigation.navigate('Settings');
      },
    });
    items.push({
      kind: 'item',
      key: 'more',
      label: 'More',
      icon: <DotsGlyph size={14} color={menuIconColor} />,
      submenu: true,
      onPress: () => setOverlay({ kind: 'appMenuMore', anchor }),
    });
    return items;
  };

  /** The ☰ menu's More (Q669 B, see `appMenuItems`): the rows used less often. */
  const appMenuMoreItems = (target: MachineRecord | null): ContextMenuItem[] => {
    const automationsTarget = target ?? enabledMachines(useMachinesStore.getState())[0] ?? null;
    const firstSpace = target === null ? null : firstSpaceTarget(target.id, summaryFor(target.id));
    const items: ContextMenuItem[] = [
      {
        kind: 'item',
        key: 'automations',
        label: AutomationsCopy.menuLabel,
        icon: <ClockGlyph size={14} color={menuIconColor} />,
        disabled: automationsTarget === null,
        onPress: () => {
          if (automationsTarget === null) return;
          setOverlay(NONE);
          navigation.navigate('Automations', { machineId: automationsTarget.id });
        },
      },
      ...(firstSpace === null
        ? []
        : [
            {
              kind: 'item' as const,
              key: 'new-space',
              label: 'New Space',
              icon: <PlusGlyph size={14} color={menuIconColor} />,
              onPress: () => {
                setOverlay(NONE);
                navigation.navigate('SpaceEditor', firstSpace);
              },
            },
          ]),
      {
        kind: 'item',
        key: 'media-gen',
        label: 'Media Gen',
        icon: <PaletteGlyph size={14} color={menuIconColor} />,
        disabled: automationsTarget === null,
        onPress: () => {
          if (automationsTarget === null) return;
          setOverlay(NONE);
          navigation.navigate('MediaGen', { machineId: automationsTarget.id });
        },
      },
    ];
    // CDXC:ChatImport 2026-12-06 DECISION: Import from computer is in the ☰ menu's More (Q669 B, chosen knowingly over
    // its place after Recent Projects, Q6017), shown only while a computer is picked, since the import runs on that computer.
    if (target !== null) {
      items.push({
        kind: 'item',
        key: 'import-chats',
        label: ImportChatsCopy.menuLabel,
        icon: <DownloadGlyph size={14} color={menuIconColor} />,
        onPress: () => {
          setOverlay(NONE);
          navigation.navigate('ImportChats', { machineId: target.id });
        },
      });
    }
    // CDXC:Sidebar 2026-11-22 SEE-ALSO: src/links/links.ts; the desktop's links stand in its sidebar ⋯ menu, the phone's here.
    items.push({
      kind: 'item',
      key: 'links',
      label: LinksCopy.menuLabel,
      icon: <LinkGlyph size={14} color={menuIconColor} />,
      submenu: true,
      onPress: () => setOverlay({ kind: 'links' }),
    });
    items.push({ kind: 'separator', key: 'sep-help' });
    // CDXC:Feedback 2026-10-16 SEE-ALSO: the phone's place for Send Bug / Feedback (src/screens/FeedbackScreen.tsx).
    items.push({
      kind: 'item',
      key: 'feedback',
      label: FeedbackCopy.menuLabel,
      icon: <MessageCircleGlyph size={14} color={menuIconColor} />,
      onPress: () => {
        setOverlay(NONE);
        navigation.navigate('Feedback', target === null ? undefined : { machineId: target.id });
      },
    });
    items.push({
      kind: 'item',
      key: 'ghostex-docs',
      label: GhostexDocsCopy.menuLabel,
      icon: <BookGlyph size={14} color={menuIconColor} />,
      onPress: () => {
        setOverlay(NONE);
        void Linking.openURL(GHOSTEX_DOCS_URL).catch(() =>
          showToast(GhostexDocsCopy.failed, { error: true, title: GhostexDocsCopy.failedTitle }),
        );
      },
    });
    // CDXC:RemoteMachines 2026-11-12 DECISION: the user put Logs in the ☰ menu too (Q2737), once the Sessions status line that opened them went. Since Q669 B it is one level down, under More.
    items.push({
      kind: 'item',
      key: 'logs',
      label: ConnectionsCopy.logs,
      icon: <ListGlyph size={14} color={menuIconColor} />,
      onPress: () => setOverlay({ kind: 'logs' }),
    });
    return items;
  };

  // Desktop agent split-button + actions button menus -----------------------

  /**
   * The agent a project's button starts: its remembered pick while offered, else the computer's Default
   * agent, else the last pick, else the computer's fallback, then Claude (src/agents/agentDefaults.ts).
   */
  const resolvePrimaryAgent = useCallback(
    (header: ProjectHeaderItem): GhostexAgentLauncher | null => {
      const context = agentChoiceContext(header.machineId, header.projectId);
      return resolveAgentChoice(header.agents, agentChoices, context, agentDefaultsFor(header.machineId));
    },
    [agentChoiceContext, agentChoices],
  );

  const launchAgent = useCallback(
    (target: MachineRecord, header: ProjectHeaderItem, agent: GhostexAgentLauncher, byItself = false): void => {
      if (header.projectId.length === 0) {
        setTransientStatus(ProgressCopy.noStableProjectId);
        return;
      }
      // Every launch from a project (its button or its agent menu) becomes that project's pick, as on the desktop,
      // except one started by itself that only stands in for another (./agentChoice.ts `standsIn`).
      const context = agentChoiceContext(header.machineId, header.projectId);
      if (!byItself || !standsIn(agent.agentId, agentChoices, context)) {
        useLauncherStore.getState().rememberAgent(agent.agentId, context.place, context.defaultAgentId);
      }
      // CDXC:Sidebar 2026-11-03 SEE-ALSO: new-session-place.ts; the project's machine and Recent, and a Unified filter that would hide the session gains it (gx-core `widen_filter_for_new_session`).
      noteNewSessionIn(target.id, header.projectId);
      const agentName = agent.name !== undefined && agent.name.length > 0 ? agent.name : agent.agentId;
      const iconId = resolveAgentIconId(agent.icon, agentName);
      const chatFirst =
        useSettingsStore.getState().settings.preferredAgentInterface === 'chat' && isSessionChatSupportedAgent(iconId);
      const command = createAgentCommand(agent.agentId, header.projectId, undefined, chatFirst, true);
      const chatLaunch = {
        agentId: iconId,
        sessionAgentId: agent.agentId,
        projectId: header.projectId,
        title: agentName,
        trackUntouchedDraft: true,
      };
      // The demo makes its chat at once, and its scripted chat takes no text from outside.
      if (chatFirst && !isDemoMachine(target)) void openNewChat(target, command, chatLaunch);
      else {
        const message = ProgressCopy.startingAgent(agentName, header.title);
        void runCreationFlow(target, command, message, chatFirst ? chatLaunch : undefined);
      }
    },
    [agentChoiceContext, agentChoices, openNewChat, runCreationFlow, setTransientStatus],
  );

  /**
   * Agent menu: "New Coordinator…" first, then one row per agent (brand icon + name + optional chat
   * marker; selection emphasizes text).
   *
   * CDXC:Coordinators 2026-10-03 DECISION:
   * User: "On mobile app I can't start a coordinator thread from the agents drop down" and "Please move this to the top in both apps". The phone's agent menu offers New Coordinator… as its first row, as the desktop launcher does (gx-core `agent_launcher_items_with_accounts`), and it opens the phone's New Coordinator form.
   */
  /**
   * What a pick in the agent menu starts once the menu is gone: it opens another modal (the
   * creation progress, the phone box start sheet), and iOS cannot present one while the menu's own
   * is still dismissing. The second never showed and left an invisible window over the list that
   * swallowed every touch until the app restarted. Android has no `onDismiss`, so it runs at once.
   */
  const afterAgentMenu = useRef<(() => void) | null>(null);
  const closeAgentMenuThen = useCallback(
    (work: () => void): void => {
      setOverlay(NONE);
      if (Platform.OS === 'ios') afterAgentMenu.current = work;
      else work();
    },
    [setOverlay],
  );
  /** An agent menu opening: work a menu that never reported its dismissal left behind must not run on this one's. */
  const forgetAgentMenuWork = useCallback((): void => {
    afterAgentMenu.current = null;
  }, []);
  const onAgentMenuDismissed = useCallback((): void => {
    const work = afterAgentMenu.current;
    afterAgentMenu.current = null;
    work?.();
  }, []);

  /** The agent menu on a project of a computer; nothing is opened first, so no default agent starts. */
  const openAgentMenuAt = (place: {
    machineId: string;
    projectId: string;
    connected: boolean;
    label: string;
  }): void => {
    const machine = useMachinesStore.getState().machines.find((entry) => entry.id === place.machineId) ?? null;
    if (machine === null) return;
    const summary = summaryFor(place.machineId);
    const header =
      summary === null
        ? null
        : projectHeaderOf(place.machineId, summary, place.projectId, { throughCollections: true });
    // The computer is off, not read yet, or the project is gone: say so instead of opening nothing.
    const notice = agentMenuNotice({
      connected: place.connected,
      computer: place.label,
      read: summary !== null,
      found: header !== null,
    });
    if (notice !== null) setTransientStatus(notice.message, { title: notice.title });
    else if (header !== null) setOverlay({ kind: 'agentMenu', ctx: { machine, header } });
  };

  /**
   * The header's New session (./new-session-button.tsx): immediately creates a Native draft in the
   * open session's project; with no open session, in the one project the Unified list is filtered to
   * (`filteredNewSessionTarget`), else No project (falling back to `unifiedNewSessionTarget`), and
   * opens its empty chat without showing a picker. With no connected project to start in, returns
   * false so the screen offers Add computer, Add project, or says why.
   */
  const openNewSessionMenu = (input: {
    currentMachineId: string;
    selectedSessionKey: string | null;
    unifiedOn: boolean;
  }): boolean => {
    const { currentMachineId, selectedSessionKey, unifiedOn } = input;
    const inventories = useInventoryStore.getState().inventoriesByMachineId;
    const machines = enabledMachines(useMachinesStore.getState());
    const findConnectedHeader = (
      machineId: string,
      projectId: string,
    ): { machine: MachineRecord; header: ProjectHeaderItem } | null => {
      const machine = machines.find((entry) => entry.id === machineId) ?? null;
      const inventory = inventories[machineId];
      const summary = inventory?.summary ?? null;
      if (machine === null || summary === null || (inventory?.lastError ?? null) !== null) return null;
      const header = projectHeaderOf(machineId, summary, projectId, { throughCollections: true });
      return header === null ? null : { machine, header };
    };

    let resolved: { machine: MachineRecord; header: ProjectHeaderItem } | null = null;
    const active = activeProjectOf(selectedSessionKey);
    if (active !== null) {
      resolved = findConnectedHeader(active.machineId, active.projectId);
    } else if (unifiedOn) {
      const target = filteredNewSessionTarget(
        useUnifiedListStore.getState().filter,
        projectChoicesNow(currentMachineId),
      );
      if (target !== null) resolved = findConnectedHeader(target.machineId, target.projectId);
    }
    if (resolved === null) {
      // No open session (or its computer is disconnected): a chat in No project on the current or first connected
      // computer (CDXC:Projects 2026-11-27, Q5260 C: chats without a project live there, not in Ghostex AI).
      const preferredOrder = [
        ...machines.filter((entry) => entry.id === currentMachineId),
        ...machines.filter((entry) => entry.id !== currentMachineId),
      ];
      for (const candidate of preferredOrder) {
        const homeId = noProjectIdIn(inventories[candidate.id]?.summary ?? null);
        if (homeId !== null) {
          resolved = findConnectedHeader(candidate.id, homeId);
          if (resolved !== null) break;
        }
      }
    }
    if (resolved === null) {
      const choices = projectChoicesNow(currentMachineId);
      const filter = unifiedOn ? useUnifiedListStore.getState().filter : { repos: [], machines: [] };
      const target = unifiedNewSessionTarget(filter, choices, active);
      if (target === null) return false;
      resolved = findConnectedHeader(target.machineId, target.projectId);
      if (resolved === null) {
        setOverlay({ kind: 'newSessionProject', currentMachineId });
        return true;
      }
    }

    const primaryAgent = resolvePrimaryAgent(resolved.header);
    if (primaryAgent !== null) {
      launchAgent(resolved.machine, resolved.header, primaryAgent, true);
    } else {
      setOverlay({ kind: 'agentMenu', ctx: resolved });
    }
    return true;
  };

  /**
   * After pairing (use-pairing-landing.ts): an empty Native Chat draft on that computer only, in its No project, else
   * its top project, on the agent New session would pick. It starts nothing and opens no menu: false (stay on
   * Sessions) when the computer has no project to start in, no agent to start, or the agent would open in a terminal.
   */
  const openPairingChat = (machineId: string): boolean => {
    const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === machineId) ?? null;
    const inventory = useInventoryStore.getState().inventoriesByMachineId[machineId];
    const summary = inventory?.summary ?? null;
    if (
      machine === null ||
      inventory === undefined ||
      !inventory.hasLoaded ||
      inventory.fromCache ||
      summary === null ||
      inventory.lastError !== null
    ) {
      return false;
    }
    const headerOf = (projectId: string): ProjectHeaderItem | null =>
      projectHeaderOf(machineId, summary, projectId, { throughCollections: true });
    const homeId = noProjectIdIn(summary);
    let header = homeId === null ? null : headerOf(homeId);
    if (header === null) {
      const target = unifiedNewSessionTarget({ repos: [], machines: [] }, projectChoicesNow(machineId), null);
      if (target === null || target.machineId !== machineId) return false;
      header = headerOf(target.projectId);
    }
    if (header === null || header.projectId.length === 0) return false;
    const agent = resolvePrimaryAgent(header);
    if (agent === null) return false;
    const agentName = agent.name !== undefined && agent.name.length > 0 ? agent.name : agent.agentId;
    const opensInChat =
      useSettingsStore.getState().settings.preferredAgentInterface === 'chat' &&
      isSessionChatSupportedAgent(resolveAgentIconId(agent.icon, agentName));
    if (!opensInChat) return false;
    launchAgent(machine, header, agent, true);
    return true;
  };

  /**
   * "New chat in…" on the share picker (./newChatOpener.ts): a chat in the picked project on the agent New session
   * would pick there, or the first one with a chat when that one has none, always in its Chat View (a share goes into
   * a chat box). The picker stays up until the chat exists, and says itself why one did not start.
   */
  const openNewChatFor: NewChatOpener = async (place, request) => {
    const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === place.machineId) ?? null;
    const summary = summaryFor(place.machineId);
    const header =
      summary === null
        ? null
        : projectHeaderOf(place.machineId, summary, place.projectId, { throughCollections: true });
    const notice = agentMenuNotice({
      connected: place.connected && machine !== null,
      computer: place.label,
      read: summary !== null,
      found: header !== null && header.projectId.length > 0,
    });
    if (notice !== null || machine === null || header === null) return notice?.message ?? ShareNewChatCopy.failed;
    const nameOf = (agent: GhostexAgentLauncher): string =>
      agent.name !== undefined && agent.name.length > 0 ? agent.name : agent.agentId;
    const iconOf = (agent: GhostexAgentLauncher): string => resolveAgentIconId(agent.icon, nameOf(agent));
    const primary = resolvePrimaryAgent(header);
    const agent = [...(primary === null ? [] : [primary]), ...header.agents].find((entry) =>
      isSessionChatSupportedAgent(iconOf(entry)),
    );
    if (agent === undefined) return ShareNewChatCopy.noChatAgent;
    let created = false;
    let missing = false;
    const refusal = await runCreationFlow(
      machine,
      createAgentCommand(agent.agentId, header.projectId, undefined, true, true),
      ProgressCopy.startingAgent(nameOf(agent), header.title),
      {
        agentId: iconOf(agent),
        sessionAgentId: agent.agentId,
        projectId: header.projectId,
        title: nameOf(agent),
        trackUntouchedDraft: true,
      },
      {
        keepOverlay: true,
        stillOpen: request.stillWanted,
        onCreated: (sessionId) => {
          created = true;
          noteNewSessionIn(machine.id, header.projectId);
          request.onCreated(sessionId);
        },
        onMissingAgent: () => {
          missing = true;
        },
      },
    );
    if (created || !request.stillWanted()) return null;
    if (missing) return ShareNewChatCopy.notInstalled;
    return refusal?.reason ?? ShareNewChatCopy.failed;
  };

  /** The project of the session open on the phone (`machineId:sessionId`), on its computer, or null. */
  const activeProjectOf = (sessionKey: string | null): ActiveProject | null => {
    if (sessionKey === null) return null;
    const split = sessionKey.indexOf(':');
    if (split <= 0) return null;
    const machineId = sessionKey.slice(0, split);
    const sessionId = sessionKey.slice(split + 1);
    const session = summaryFor(machineId)?.sessions.find((entry) => entry.sessionId === sessionId);
    if (session === undefined || session.projectId.length === 0) return null;
    const repoKey = repoKeyOfProject(machineId, session.projectId);
    return repoKey === null ? null : { repoKey, machineId, projectId: session.projectId };
  };

  /** The project row above the agents, naming the computer while there is more than one. */
  const placeItems = (ctx: ProjectContext): ContextMenuItem[] => {
    const repoKey = repoKeyOfProject(ctx.machine.id, ctx.header.projectId);
    const choice =
      repoKey === null ? undefined : projectChoicesNow(ctx.machine.id).find((entry) => entry.repoKey === repoKey);
    if (choice === undefined) return [];
    const machineLabel =
      enabledMachines(useMachinesStore.getState()).length > 1
        ? (choice.machines.find((machine) => machine.machineId === ctx.machine.id)?.label ?? null)
        : null;
    return [
      {
        kind: 'custom',
        key: 'place-project',
        render: () => (
          <NewSessionProjectRow
            label={choice.label}
            machineLabel={machineLabel}
            onPress={() =>
              closeAgentMenuThen(() => setOverlay({ kind: 'newSessionProject', currentMachineId: ctx.machine.id }))
            }
          />
        ),
      },
      { kind: 'separator', key: 'place-separator' },
    ];
  };

  /** One agent's row (brand icon, name, chat marker), as the agent menu and the coordinator's agent step draw it. */
  const agentRow = (
    agent: GhostexAgentLauncher,
    selected: boolean,
    onPress: () => void,
    info?: string,
    disabled = false,
  ): ContextMenuItem => {
    const name = agent.name !== undefined && agent.name.length > 0 ? agent.name : agent.agentId;
    const iconId = resolveAgentIconId(agent.icon, name);
    const artId = resolveAgentArtId(agent.icon, name);
    const Icon = AGENT_ICONS[artId] ?? AGENT_ICONS.terminal;
    const supportsChat = isSessionChatSupportedAgent(agent.agentId) || isSessionChatSupportedAgent(iconId);
    return {
      kind: 'item' as const,
      key: agent.agentId,
      label: name,
      icon: <Icon size={14} color={agentIconColor(artId, appearance.light, appearance.foreground)} />,
      selected,
      selectedPresentation: 'emphasis' as const,
      trailingIcon: supportsChat ? <MessageCircleGlyph size={14} color={appearance.mutedGlyph} /> : undefined,
      trailingIconLabel: supportsChat ? 'Supports chat' : undefined,
      ...(info !== undefined ? { info } : {}),
      disabled,
      onPress,
    };
  };

  /**
   * The New Coordinator form's warnings for the agent step, by agent id, once the computer's
   * `ghostex coordinator options` has been read for that opening (`token`).
   */
  const [coordinatorWarnings, setCoordinatorWarnings] = useState<{
    token: number;
    warnings: Record<string, string>;
  } | null>(null);
  const coordinatorStepToken = useRef(0);

  /**
   * The New Coordinator form's Next: reads the computer's `ghostex coordinator options` for the agent step's
   * warnings while the form shows that step in its own window.
   */
  const openCoordinatorAgentStep = (ctx: ProjectContext): number => {
    coordinatorStepToken.current += 1;
    const token = coordinatorStepToken.current;
    setCoordinatorWarnings(null);
    void runGhostexCli(ctx.machine, coordinatorOptionsCommand()).then(
      (result) => {
        if (coordinatorStepToken.current === token)
          setCoordinatorWarnings({ token, warnings: coordinatorAgentWarnings(result.json) });
      },
      () => undefined,
    );
    return token;
  };

  /**
   * The coordinator's agent step: every agent of the project but Claude (cloud) (a coordinator runs the `ghostex` CLI
   * on the computer), each weak-model agent with its warning behind the (i), and a note saying what the (i) means.
   * A pick hands the agent to the form (`onPick`), which creates the coordinator without leaving its window.
   */
  const coordinatorAgentMenuItems = (
    ctx: ProjectContext,
    token: number,
    onPick: (agent: GhostexAgentLauncher) => void,
    busy: boolean,
  ): ContextMenuItem[] => {
    const warnings = coordinatorWarnings?.token === token ? coordinatorWarnings.warnings : {};
    const agents = ctx.header.agents.filter((agent) => agent.agentId !== 'claude-cloud');
    const warned = agents.some((agent) => warnings[agent.agentId] !== undefined);
    return [
      ...(warned
        ? [
            {
              kind: 'note' as const,
              key: 'coordinator-quality-note',
              label: 'An agent with ⓘ starts on a model a coordinator may work worse on.',
            },
          ]
        : []),
      ...agents.map((agent) => agentRow(agent, false, () => onPick(agent), warnings[agent.agentId], busy)),
    ];
  };

  const agentMenuItems = (ctx: ProjectContext): ContextMenuItem[] => {
    const selected = resolvePrimaryAgent(ctx.header);
    const newCoordinator: ContextMenuItem[] =
      ctx.header.projectId.length > 0
        ? [
            {
              kind: 'item',
              key: 'new-coordinator',
              label: 'New Coordinator…',
              icon: <CrewGlyph size={14} color={appearance.mutedGlyph} />,
              info: NEW_ORCHESTRATOR_BENEFITS,
              // The form is its own modal, so it opens once the menu has gone (iOS), like the rows below.
              onPress: () => closeAgentMenuThen(() => setOverlay({ kind: 'newCoordinator', ctx })),
            },
            { kind: 'separator', key: 'new-coordinator-separator' },
          ]
        : [];
    return [
      ...newCoordinator,
      ...ctx.header.agents.map((agent) =>
        agentRow(agent, selected !== null && selected.agentId === agent.agentId, () =>
          closeAgentMenuThen(() => launchAgent(ctx.machine, ctx.header, agent)),
        ),
      ),
      // The desktop New Thread picker's Terminal row (new_thread_picker.rs); the phone has no browser pane, so no Browser row.
      { kind: 'separator', key: 'terminal-separator' },
      {
        kind: 'item',
        key: 'new-terminal',
        label: 'Terminal',
        icon: <TerminalGlyph size={14} color={appearance.mutedGlyph} />,
        onPress: () => closeAgentMenuThen(() => createProjectTerminal(ctx)),
      },
    ];
  };

  /** A new terminal session in the project: the header's New Terminal button and the agent menu's Terminal row. */
  const createProjectTerminal = (ctx: ProjectContext): void => {
    const { header } = ctx;
    // As an agent launch does: the project's machine and Recent, and a Unified filter that would hide the terminal gains it.
    if (header.projectId.length > 0) noteNewSessionIn(ctx.machine.id, header.projectId);
    void runCreationFlow(
      ctx.machine,
      createSessionCommand({
        projectId: header.projectId.length > 0 ? header.projectId : undefined,
        groupId: header.projectId.length === 0 && header.legacyGroupId.length > 0 ? header.legacyGroupId : undefined,
      }),
      ProgressCopy.creatingTerminal(header.title),
    );
  };

  /**
   * The coordinator's agent step's pick: `ghostex coordinator create` on that agent, in the folder the form's Folder
   * row picked (a project cloned twice on this computer), else the project's own; gxserver gives it its start model
   * and effort and types its first message into the agent's box, where it waits for Start (CDXC:Coordinators
   * 2026-11-18 in server/src/session_chat_first_message.rs). The form stays open while the computer answers and closes once it is
   * created (`keepOverlay`); the coordinator opens in chat, where its reports read best (as on the desktop). A refusal
   * comes back to the form as a sentence; when the computer made the coordinator but its agent did not start
   * (`ghostex coordinator create` says so), that one is opened instead of making another.
   *
   * CDXC:Coordinators 2026-11-15 WHY:
   * The agent step used to be a separate menu window opened as the form's window closed, and the create waited for that menu's iOS dismissal callback. iOS cannot present a window while another is still closing, so the callback could fail to come and a pick then created nothing (no progress, no notice, nothing sent to the computer). The step is drawn inside the form's own window now and the create runs straight from the pick, so no step waits on a window hand-off.
   */
  const createCoordinatorOn = async (
    ctx: ProjectContext,
    pick: NewCoordinatorPick,
    agent: GhostexAgentLauncher,
    stillOpen: () => boolean,
  ): Promise<string | null> => {
    const projectId = pick.projectId ?? ctx.header.projectId;
    const summary = summaryFor(ctx.machine.id);
    if (!(summary?.projects ?? []).some((project) => project.projectId === projectId)) {
      return 'That folder is no longer open. Close this and open New Coordinator again.';
    }
    const agentName = agent.name !== undefined && agent.name.length > 0 ? agent.name : agent.agentId;
    const iconId = resolveAgentIconId(agent.icon, agentName);
    const title = pick.title.length > 0 ? pick.title : 'Coordinator';
    const refusal = await runCreationFlow(
      ctx.machine,
      createCoordinatorCommand({ projectId, agentId: agent.agentId, title: pick.title, model: '', effort: '' }),
      ProgressCopy.startingCoordinator(ctx.header.title),
      { agentId: iconId, projectId, title },
      { keepOverlay: true, stillOpen, createdSessionIdOf: createdButNotStartedSessionId },
    );
    if (refusal === null) return null;
    if (refusal.open !== undefined) {
      // A form cancelled meanwhile already got the computer's sentence as a status line; nothing opens over the list.
      if (stillOpen()) void refusal.open();
      return null;
    }
    return refusal.reason;
  };

  /** Actions menu: the project's actions, then the computer's Global Actions, check on the last run. */
  const actionsMenuItems = (ctx: ProjectContext): ContextMenuItem[] =>
    quickActionListRows(
      currentQuickActionEntries(ctx),
      lastActionByProject[lastActionKey(ctx.machine.id, ctx.header.projectId)],
    ).map((row): ContextMenuItem => {
      if (row.kind !== 'action') return row;
      const { entry } = row;
      const name = quickActionDisplayName(entry.action);
      const commandId = entry.action.commandId ?? '';
      const iconId = resolveAgentIconId(entry.action.icon, entry.action.actionType === 'browser' ? 'browser' : name);
      const Icon = AGENT_ICONS[iconId];
      return {
        kind: 'item',
        key: row.key,
        label: name,
        icon:
          Icon !== undefined ? (
            <Icon size={14} color={agentIconColor(iconId, appearance.light, appearance.foreground)} />
          ) : (
            <WorldGlyph size={14} color={agentIconTint('browser')} />
          ),
        selected: row.selected,
        onPress: () => {
          setOverlay(NONE);
          if (commandId.length > 0) {
            useLauncherStore.getState().setLastAction(ctx.machine.id, ctx.header.projectId, {
              scope: entry.scope,
              commandId,
            });
          }
          runQuickAction(ctx.machine, ctx.header.projectId, ctx.header.title, entry);
        },
      };
    });

  const recoveryItems = (target: MachineRecord | null): ActionSheetItem[] => [
    {
      key: 'retry',
      label: 'Retry connection',
      onPress: () => {
        setOverlay(NONE);
        if (target !== null) void refreshMachine(target);
        else void refreshAll();
      },
    },
    {
      key: 'tailscale',
      label: 'Open Tailscale',
      onPress: () => {
        setOverlay(NONE);
        void openTailscaleOrDownload();
      },
    },
    {
      key: 'setup',
      label: 'Setup',
      onPress: () => {
        setOverlay(NONE);
        navigation.navigate('Machines');
      },
    },
    {
      key: 'add',
      label: 'Add a computer',
      onPress: () => {
        setOverlay(NONE);
        navigation.navigate('ConnectChoose');
      },
    },
    {
      key: 'manage',
      label: 'Manage devices',
      onPress: () => {
        setOverlay(NONE);
        navigation.navigate('Machines');
      },
    },
    {
      key: 'tutorial',
      label: 'Tutorial',
      onPress: () => {
        setOverlay(NONE);
        navigation.navigate('Machines');
      },
    },
  ];

  return {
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
    resolvePrimaryAgent,
    launchAgent,
    createProjectTerminal,
    agentMenuItems,
    placeItems,
    openAgentMenuAt,
    openPairingChat,
    openNewChatFor,
    openNewSessionMenu,
    closeAgentMenuThen,
    onAgentMenuDismissed,
    forgetAgentMenuWork,
    openCoordinatorAgentStep,
    coordinatorAgentMenuItems,
    createCoordinatorOn,
    loadCoordinatorDetails,
    loadCoordinatorPlaybook,
    saveCoordinatorDetails,
    actionsMenuItems,
    recoveryItems,
  };
}
