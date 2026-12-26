/**
 * SessionsScreen actions: opening a session on its terminal or chat, running session commands and
 * batches, the creation flows, Rename and Session note, quick actions and restoring a recent
 * project. Moved verbatim from src/screens/SessionsScreen.tsx; the overlays and menus they serve
 * stay there and in ./use-sessions-screen-menus.tsx.
 */

import { createdLaunchOptions } from '../../components/sessions/launchOptions';
import { useCallback } from 'react';
import { Keyboard, Linking } from 'react-native';
import { StackActions } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';

import { runQuickAction as runQuickActionOnMachine } from '../../actions/runAction';
import { parseAgentNotInstalled, showMissingAgentNotice } from '../../agents/missingAgent';
import { recordOnboardingStep } from '../../analytics/onboarding';
import { logAppEvent } from '../../app/appLog';
import { beginOpening } from '../../app/currentOpening';
import { navigationRef } from '../../app/deepLinks';
import type { QuickActionEntry } from '../../actions/quickActions';
import {
  answerWorkCleanupCommand,
  renameCommandCommand,
  restoreRecentProjectCommand,
  sessionNoteSaveCommand,
} from '../../commands/ghostexCli';
import type { Notice } from '../../components/common/NoticeToast';
import { createdSessionId, GhostexCliFailure, runGhostexCli } from '../../components/sessions/cli';
import type { WorkChipActions } from '../../components/sessions/WorkChips';
import { claudeCloudPageUrl } from '../../contract/claudeCloud';
import { projectKeyForSession, type ProjectHeaderItem } from '../../contract/grouping';
import { agentFamilyIcon, resolveAgentIconId, type GhostexSession } from '../../contract/mobileSummary';
import {
  ActionCopy,
  NewSessionCopy,
  ProgressCopy,
  RenameCopy,
  SessionCopy,
  StartingChatCopy,
} from '../../copy';
import { isDemoMachine } from '../../demo/identity';
import type { OptimisticInventoryChange } from '../../inventory/optimistic';
import { useInventoryStore } from '../../inventory/store';
import { machineDisplayLabel, type MachineRecord } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import {
  enqueueRemoteMutation,
  renameMutation,
  RENAME_CONFIRM_REFRESH_MS,
  runSessionCommand as runSessionCommandOnMachine,
  sessionNoteMutation,
} from '../../sessions/sessionCommands';
import { acknowledgeSessionAttention } from '../../terminal/attention';
import { markSessionOpen, markSessionOpenTap } from '../../terminal/openTiming';
import { attachSessionKey, TerminalOpenTimedOut, useTerminalStore } from '../../terminal/sessions';
import { holdTerminal } from '../../terminal/terminalHold';
import { handOverFirstMessage, handOverTyping, putFirstMessage, whenChatTakesText } from '../../chat/native/firstMessage';
import type { RustChatHost } from '../../chat/rust/host';
import { armSessionChatSearch } from '../../chat/native/sessionShell';
import { forgetStartingChatRetry, onStartingChatRetry } from '../../chat/native/startingChatRetry';
import { useStartingChats } from '../../chat/native/startingChats';
import { seedInitialPresentation } from '../../chat/rust/host';
import { sessionChatRpc } from '../../chat/rust/transport';
import { isSessionChatSupportedAgent } from '../../chat/session-chat-helpers';
import { trackUntouchedDraft } from '../../chat/native/untouchedDrafts';
import { sessionOpensInChatView } from '../terminal-screen/session-lookups';
import { cloudBoxOpenTarget } from '../../cloudBoxes/open';
import {
  NONE,
  sessionTitle,
  type BulkSessionAction,
  type Overlay,
  type ProjectContext,
  type SessionContext,
} from './session-actions';
import type { ChatFind } from '../../search/rows';
import { noteStarted } from './unified-list-store';

type SessionsNavigation = NativeStackScreenProps<RootStackParamList, 'Sessions'>['navigation'];

/**
 * A create the computer refused (`runCreationFlow`): the summarized sentence, the computer's own output (`raw`, read
 * before summarizing), and `open` when its output names a session it made anyway.
 */
export type CreationRefusal = {
  reason: string;
  raw: string;
  open?: () => Promise<void>;
};

export type SessionsScreenActionsDeps = {
  navigation: SessionsNavigation;
  setOverlay: (overlay: Overlay) => void;
  /** Full-screen progress line (null hides it). */
  setProgress: (message: string | null) => void;
  setTransientStatus: (message: string | null, options?: Partial<Pick<Notice, 'title' | 'error' | 'announce'>>) => void;
  refreshMachine: (machine: MachineRecord) => Promise<void>;
  retryMachine: (machineId: string) => Promise<void>;
};

export function useSessionsScreenActions({
  navigation,
  setOverlay,
  setProgress,
  setTransientStatus,
  refreshMachine,
  retryMachine,
}: SessionsScreenActionsDeps) {
  const attach = useCallback(
    async (
      listTarget: MachineRecord,
      listSession: GhostexSession,
      options?: { terminal?: boolean; chatSearch?: ChatFind | null },
    ): Promise<void> => {
      setOverlay(NONE);
      // A Cloud Box session is listed in its home project but runs on its box's hidden machine.
      const boxOpen = cloudBoxOpenTarget(listTarget, listSession);
      if (boxOpen !== null && 'refused' in boxOpen) {
        setTransientStatus(boxOpen.refused);
        return;
      }
      const target = boxOpen?.target ?? listTarget;
      const session = boxOpen?.session ?? listSession;
      // Desktop parity: opening a session from the list acknowledges its
      // attention status.
      acknowledgeSessionAttention(target.id, session.sessionId);
      const openKey = attachSessionKey(target.id, session.sessionId);
      // The tap is an opening of the session, also where it opens the Chat View: an earlier opening's attach no
      // longer navigates or holds its tab, and a held terminal is held no longer (`currentOpening.ts`).
      const opening = beginOpening(openKey);
      const chatSearch = options?.chatSearch ?? null;
      if (options?.terminal === true) {
        // Long-press Open Terminal: the terminal, even where a tap opens claude.ai or the chat.
        useTerminalStore.getState().setSessionViewMode(openKey, 'terminal');
      } else {
        if (
          chatSearch !== null &&
          isSessionChatSupportedAgent(resolveAgentIconId(session.agentIcon, session.agentName || session.agent))
        ) {
          const { query, messageId } = chatSearch;
          armSessionChatSearch(target.id, session.projectId, session.sessionId, query, messageId);
          useTerminalStore.getState().setSessionViewMode(openKey, 'chat');
        }
        // A Claude cloud session running on claude.ai opens its page there (claudeCloud.ts).
        const cloudPage = claudeCloudPageUrl(session.claudeCloud);
        if (cloudPage !== null) {
          void Linking.openURL(cloudPage).catch(() => setTransientStatus(SessionCopy.claudeCloudOpenFailed));
          return;
        }
      }
      markSessionOpenTap(openKey);
      if (options?.terminal !== true && sessionOpensInChatView(openKey, session)) {
        /**
         * CDXC:SessionChat 2026-10-08 DECISION:
         * User: "Clicking on a chat on the Android app to show takes a long time … Terminal is much less useful on phone", picking "Phone opens chat first", with the rule "pls dont break things for users who set default to terminal at all". A session that opens in Chat View navigates at once and paints its cached transcript. Since 2026-10-08 ("Chat-only, no terminal", `openChatTab` in terminal/sessions.ts) it attaches no terminal at all until the user switches to Terminal, where the Terminal view's own overlay shows the attach and its errors. A session that opens in Terminal View still waits for the attach before navigating, exactly as before.
         */
        useTerminalStore.getState().openChatTab(target, {
          sessionId: session.sessionId,
          projectId: session.projectId.length > 0 ? session.projectId : undefined,
          title: sessionTitle(session),
        });
        navigation.navigate('Terminal', {
          sessionKey: openKey,
          machineId: target.id,
          title: sessionTitle(session),
        });
        markSessionOpen(openKey, 'navigate');
        return;
      }
      setTransientStatus(ProgressCopy.preparingAttach(session.alias));
      let sessionKey: string;
      try {
        sessionKey = await useTerminalStore.getState().attachSession(target, {
          sessionId: session.sessionId,
          projectId: session.projectId.length > 0 ? session.projectId : undefined,
          title: sessionTitle(session),
        });
        markSessionOpen(sessionKey, 'terminalOpen');
        setTransientStatus(ProgressCopy.attached(session.alias, machineDisplayLabel(target)));
      } catch (error) {
        if (!(error instanceof TerminalOpenTimedOut)) {
          setTransientStatus(error instanceof Error ? error.message : String(error));
          return;
        }
        // Ended at the time limit: the tab shows the failure with Retry. Only while this opening is current
        // (`currentOpening.ts`) does the Terminal open, as on success, and is the tab held on its terminal
        // (`terminalHold.ts`). The notice is left alone either way: "Preparing" left after its 6 s long ago, and a
        // notice shown now belongs to something newer.
        if (!opening.current()) return;
        holdTerminal(error.sessionKey);
        sessionKey = error.sessionKey;
      }
      navigation.navigate('Terminal', {
        sessionKey,
        machineId: target.id,
        title: sessionTitle(session),
      });
      markSessionOpen(sessionKey, 'navigate');
    },
    [navigation, setTransientStatus],
  );

  /** Attach a session that only exists as an id (creation flows, §6). */
  const attachCreated = useCallback(
    async (
      target: MachineRecord,
      sessionId: string,
      chatLaunch?: {
        agentId: string;
        sessionAgentId?: string;
        projectId: string;
        title: string;
        trackUntouchedDraft?: boolean;
      },
      options?: {
        chatSearch?: ChatFind | null;
        projectId?: string;
        launchOptions?: unknown;
        /** Opens the chat another way than over the list: in the place of the screen that waited for it. */
        open?: (params: RootStackParamList['Terminal']) => void;
      },
    ): Promise<void> => {
      const summary = useInventoryStore.getState().inventoriesByMachineId[target.id]?.summary;
      const created = summary?.sessions.find((session) => session.sessionId === sessionId);
      const sessionKey = attachSessionKey(target.id, sessionId);
      const chatSearch = options?.chatSearch ?? null;
      const resolvedProjectId =
        chatLaunch?.projectId ??
        options?.projectId ??
        (created !== undefined && created.projectId.length > 0 ? created.projectId : undefined);
      if (chatSearch !== null && resolvedProjectId !== undefined) {
        armSessionChatSearch(target.id, resolvedProjectId, sessionId, chatSearch.query, chatSearch.messageId);
        useTerminalStore.getState().setSessionViewMode(sessionKey, 'chat');
      }
      if (chatLaunch) {
        useTerminalStore.getState().setSessionViewMode(sessionKey, 'chat');
        const agents = summary?.agents ?? [];
        const matched =
          (chatLaunch.sessionAgentId !== undefined
            ? agents.find((entry) => entry.agentId === chatLaunch.sessionAgentId)
            : undefined) ??
          agents.find((entry) => entry.agentId === chatLaunch.agentId) ??
          agents.find(
            (entry) =>
              resolveAgentIconId(
                entry.icon,
                entry.name !== undefined && entry.name.length > 0 ? entry.name : entry.agentId,
              ) === chatLaunch.agentId,
          );
        const rawIcon = matched?.icon !== undefined && matched.icon.length > 0 ? matched.icon : chatLaunch.agentId;
        const canonicalAgent =
          rawIcon === 'cursor-cli'
            ? 'cursor'
            : rawIcon === 'antigravity-cli'
              ? 'antigravity'
              : rawIcon === 'hermes-agent'
                ? 'hermes'
                : rawIcon === 'grok-build'
                  ? 'grok'
                  : agentFamilyIcon(rawIcon);
        const presentation: Record<string, unknown> = {
          agent: canonicalAgent,
          sessionAgentId: matched?.agentId ?? chatLaunch.sessionAgentId ?? chatLaunch.agentId,
        };
        if (matched?.nonCliMode === true) {
          presentation.nonCliMode = true;
        }
        if (options?.launchOptions) presentation.selectedOptions = options.launchOptions;
        if (chatLaunch.trackUntouchedDraft === true && agents.length > 0) {
          presentation.availableAgents = agents.map((entry) => ({
            agentId: entry.agentId,
            name: entry.name !== undefined && entry.name.length > 0 ? entry.name : entry.agentId,
            ...(entry.icon !== undefined && entry.icon.length > 0 ? { icon: entry.icon } : {}),
          }));
          const icons: string[] = [];
          for (const entry of agents) {
            const icon = entry.icon !== undefined && entry.icon.length > 0 ? entry.icon : entry.agentId;
            if (!icons.includes(icon)) icons.push(icon);
          }
          if (icons.length > 0) presentation.enabledAgentIcons = icons;
        }
        seedInitialPresentation(target.id, chatLaunch.projectId, sessionId, presentation);
      }
      if (chatLaunch?.trackUntouchedDraft === true) {
        trackUntouchedDraft(sessionKey, { machine: target, projectId: chatLaunch.projectId, sessionId });
      }
      const opening = beginOpening(sessionKey);
      const attaching = useTerminalStore.getState().attachSession(target, {
        sessionId,
        projectId:
          chatLaunch?.projectId ??
          (created !== undefined && created.projectId.length > 0 ? created.projectId : undefined),
        title: chatLaunch?.title ?? (created !== undefined ? sessionTitle(created) : undefined),
        agentId: chatLaunch?.agentId,
      });
      // CDXC:SessionChat 2026-09-09 DECISION:
      // User: open chat immediately while the terminal starts in the background. Creation supplies the identity, so inventory and SSH attachment do not gate navigation.
      if (!chatLaunch) {
        // Ended at the time limit: the tab shows the failure with Retry. Only while this opening is current
        // (`currentOpening.ts`) does the Terminal open, as on success, and is the tab held on its terminal
        // (`terminalHold.ts`); otherwise nothing opens or reaches the caller.
        const opens = await attaching.then(
          () => true,
          (error: unknown) => {
            if (!(error instanceof TerminalOpenTimedOut)) throw error;
            if (!opening.current()) return false;
            holdTerminal(error.sessionKey);
            return true;
          },
        );
        if (!opens) return;
      }
      // Issue #558: once a new session's draft started while the app stayed on the list; this line
      // in the Logs sheet tells the next report whether the app tried to open it.
      logAppEvent(`New session: opening its ${chatLaunch ? 'chat' : 'terminal'}`);
      const open = options?.open ?? ((params) => navigation.navigate('Terminal', params));
      open({
        sessionKey,
        machineId: target.id,
        title: chatLaunch?.title ?? (created !== undefined ? sessionTitle(created) : undefined),
      });
      if (chatLaunch)
        void attaching.catch((error: unknown) => {
          setTransientStatus(error instanceof Error ? error.message : String(error));
        });
    },
    [navigation, setTransientStatus],
  );

  const runSessionCommand = useCallback(
    async (
      target: MachineRecord,
      command: string,
      options?: {
        closeWarmSessionId?: string;
        optimisticChange?: OptimisticInventoryChange;
      },
    ): Promise<void> => {
      setOverlay(NONE);
      await runSessionCommandOnMachine(target, command, {
        ...options,
        onError: setTransientStatus,
      });
    },
    [setTransientStatus],
  );

  /**
   * What a work-mode card's chips do: a tap opens the link on the phone, a long press copies it,
   * and Clean up / Keep answer the merged-PR offer on the computer (`ghostex work-mode cleanup`).
   */
  const workChipActions = useCallback(
    (target: MachineRecord | null, session: GhostexSession): WorkChipActions | undefined => {
      if (target === null) return undefined;
      return {
        openLink: (url) => {
          void Linking.openURL(url).catch(() => setTransientStatus(`Could not open ${url}`));
        },
        copyLink: (url) => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          void Clipboard.setStringAsync(url)
            .then(() => setTransientStatus('Link copied'))
            .catch((error: unknown) => setTransientStatus(error instanceof Error ? error.message : String(error)));
        },
        answerCleanup: (answer) => {
          if (answer === 'cleanUp') setTransientStatus(SessionCopy.cleaningUp);
          void runSessionCommand(target, answerWorkCleanupCommand(session.sessionId, session.projectId, answer));
        },
      };
    },
    [runSessionCommand, setTransientStatus],
  );

  /** Run a session batch sequentially, retaining per-session rollback. */
  const runBulkSessionActions = useCallback(
    async (target: MachineRecord, actions: readonly BulkSessionAction[]): Promise<void> => {
      setOverlay(NONE);
      const changes = actions.flatMap((action) =>
        action.optimisticChange === undefined ? [] : [action.optimisticChange],
      );
      const mutationIds = useInventoryStore.getState().beginOptimisticMutations(target.id, changes);
      let mutationIndex = 0;
      const prepared = actions.map((action) => {
        const mutationId = action.optimisticChange === undefined ? null : mutationIds[mutationIndex++];
        return { action, mutationId };
      });
      const failures: string[] = [];
      let successCount = 0;

      for (const { action, mutationId } of prepared) {
        const actionMutationIds = mutationId === null ? [] : [mutationId];
        try {
          await enqueueRemoteMutation(target.id, `session:${action.sessionId}`, async (): Promise<void> => {
            if (action.closeWarmSession) {
              await useTerminalStore.getState().closeWarmSessionFor(target.id, action.sessionId);
            }
            await runGhostexCli(target, action.command);
            if (actionMutationIds.length > 0) {
              useInventoryStore.getState().commitOptimisticMutations(target.id, actionMutationIds);
            }
          });
          successCount++;
        } catch (error) {
          if (actionMutationIds.length > 0) {
            useInventoryStore.getState().rollbackOptimisticMutations(target.id, actionMutationIds);
          }
          failures.push(error instanceof Error ? error.message : String(error));
        }
      }

      if (successCount > 0) {
        await useInventoryStore.getState().refreshMachineFresh(target);
      }
      if (failures.length > 0) {
        const prefix = failures.length === 1 ? '1 chat was not changed' : `${failures.length} chats were not changed`;
        setTransientStatus(`${prefix}: ${failures[0]}`);
      }
    },
    [setTransientStatus],
  );

  /**
   * Runs a create command and opens what it made. Chat creation opens from the returned identity; inventory and
   * attachment finish in the background. With `keepOverlay` (the New Coordinator form) the form stays open while the
   * computer answers and closes only once it is created, and only while `stillOpen` says it is the form that asked
   * (one cancelled meanwhile gets a status line instead, and nothing opens over the newer form); a refusal is returned
   * for the form to show. When the computer says it made the session but could not start it (`createdSessionIdOf`
   * finds its id in the refusal), the refusal carries `open`, which opens that session instead of making another.
   */
  const runCreationFlow = useCallback(
    async (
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
        /** The session exists and opens next. */
        onCreated?: (sessionId: string) => void;
        /** The agent is not installed there: the asking form says so itself, instead of the notice card. */
        onMissingAgent?: (agentName: string) => void;
      },
    ): Promise<CreationRefusal | null> => {
      const keepOverlay = options?.keepOverlay === true;
      const stillOpen = (): boolean => options?.stillOpen?.() ?? true;
      if (!keepOverlay) {
        setOverlay(NONE);
        setProgress(message);
      }
      const open = async (sessionId: string, launchOptions?: unknown): Promise<void> => {
        if (!chatLaunch) await refreshMachine(target);
        setProgress(null);
        noteStarted(attachSessionKey(target.id, sessionId));
        await attachCreated(target, sessionId, chatLaunch, { launchOptions });
        if (chatLaunch)
          void refreshMachine(target).catch((error: unknown) => {
            setTransientStatus(error instanceof Error ? error.message : String(error));
          });
      };
      let result: Awaited<ReturnType<typeof runGhostexCli>>;
      try {
        result = await runGhostexCli(target, command);
      } catch (error) {
        const missingAgent = parseAgentNotInstalled(error);
        if (missingAgent !== null) {
          setProgress(null);
          if (options?.onMissingAgent !== undefined) {
            options.onMissingAgent(missingAgent.agentName);
          } else if (!keepOverlay || stillOpen()) {
            setOverlay(NONE);
            showMissingAgentNotice(target.id, missingAgent.agentName);
          }
          return null;
        }
        const reason = error instanceof Error ? error.message : String(error);
        const raw = error instanceof GhostexCliFailure ? error.raw : reason;
        setProgress(null);
        const openSession = async (sessionId: string): Promise<void> => {
          setOverlay(NONE);
          try {
            await open(sessionId);
          } catch (openError) {
            setTransientStatus(openError instanceof Error ? openError.message : String(openError));
          }
        };
        const createdId = options?.createdSessionIdOf?.(raw) ?? null;
        const refusal: CreationRefusal = {
          reason,
          raw,
          ...(createdId !== null ? { open: () => openSession(createdId) } : {}),
        };
        if (!keepOverlay || !stillOpen()) setTransientStatus(reason);
        return refusal;
      }
      if (keepOverlay && !stillOpen()) {
        void refreshMachine(target).catch(() => undefined);
        setTransientStatus(`${chatLaunch?.title ?? 'It'} was created.`);
        return null;
      }
      if (keepOverlay) setOverlay(NONE);
      try {
        const sessionId = createdSessionId(result);
        if (sessionId !== null) {
          if (!isDemoMachine(target)) recordOnboardingStep('first_session', target);
          options?.onCreated?.(sessionId);
          await open(sessionId, createdLaunchOptions(result.json));
        } else {
          if (!chatLaunch) await refreshMachine(target);
          setProgress(null);
          // It ran, but the answer names no session to open: say so instead of leaving the list as it was.
          setTransientStatus(NewSessionCopy.unopened, { title: NewSessionCopy.unopenedTitle });
          if (chatLaunch)
            void refreshMachine(target).catch((error: unknown) => {
              setTransientStatus(error instanceof Error ? error.message : String(error));
            });
        }
      } catch (error) {
        setProgress(null);
        setTransientStatus(error instanceof Error ? error.message : String(error));
      }
      return null;
    },
    [attachCreated, refreshMachine, setTransientStatus],
  );

  /**
   * Starts a chat and opens it at once, before the computer has made it (chat/native/startingChats.ts). The real chat
   * takes the starting screen's place once it is there; someone who left that screen is not taken back, and what they
   * typed or sent still reaches the chat.
   */
  const openNewChat = useCallback(
    async (
      target: MachineRecord,
      command: string,
      chatLaunch: NonNullable<Parameters<typeof attachCreated>[2]>,
    ): Promise<void> => {
      setOverlay(NONE);
      const starting = useStartingChats.getState();
      const startingId = starting.begin(`${target.id}:${chatLaunch.projectId}`, chatLaunch.title);
      const onScreen = (): boolean => {
        const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
        return route?.name === 'StartingChat' && route.params.startingId === startingId;
      };
      const fail = (problem: string): void => {
        starting.fail(startingId, problem);
        if (!onScreen()) setTransientStatus(problem, { error: true, title: StartingChatCopy.failedTitle });
      };
      const run = async (): Promise<void> => {
        let result: Awaited<ReturnType<typeof runGhostexCli>>;
        try {
          result = await runGhostexCli(target, command);
        } catch (error) {
          fail(error instanceof Error ? error.message : String(error));
          const missingAgent = parseAgentNotInstalled(error);
          if (missingAgent !== null) showMissingAgentNotice(target.id, missingAgent.agentName);
          return;
        }
        const sessionId = createdSessionId(result);
        if (sessionId === null) {
          fail(NewSessionCopy.unopened);
          return;
        }
        if (!isDemoMachine(target)) recordOnboardingStep('first_session', target);
        forgetStartingChatRetry(startingId);
        const created = { machine: target, projectId: chatLaunch.projectId, sessionId };
        const settle = (host: RustChatHost | null): void => {
          const message = starting.settle(startingId);
          if (message === null) return;
          if (host !== null) {
            putFirstMessage(host, message);
            return;
          }
          handOverFirstMessage(created, message, () => {
            void Clipboard.setStringAsync(message.text);
            setTransientStatus(StartingChatCopy.late, { error: true, title: StartingChatCopy.lateTitle });
          });
        };
        let settlesLater = false;
        const attached = attachCreated(target, sessionId, chatLaunch, {
          launchOptions: createdLaunchOptions(result.json),
          open: (params) => {
            if (!onScreen()) return;
            const show = (typing: boolean): void => {
              if (!onScreen()) return;
              if (typing) handOverTyping(target.id, sessionId);
              navigationRef.dispatch(StackActions.replace('Terminal', params));
            };
            // Asked of the chat, not of the field: a computer that answers at once is faster than the field's focus.
            const now = useStartingChats.getState().chats[startingId];
            if (now === undefined || !now.typing || now.text === '') {
              show(now?.typing === true);
              return;
            }
            // In the middle of the typing: the screen goes on taking it until the chat can.
            settlesLater = true;
            whenChatTakesText(created, startingId, (host) => {
              const typing = useStartingChats.getState().chats[startingId]?.typing === true;
              settle(host);
              if (host === null) Keyboard.dismiss();
              show(host !== null && typing);
            });
          },
        });
        if (!settlesLater) settle(null);
        try {
          await attached;
          await refreshMachine(target);
        } catch (error) {
          setTransientStatus(error instanceof Error ? error.message : String(error));
        }
      };
      onStartingChatRetry(startingId, () => {
        starting.again(startingId);
        void run();
      });
      navigation.navigate('StartingChat', { startingId, title: chatLaunch.title });
      await run();
    },
    [attachCreated, navigation, refreshMachine, setOverlay, setTransientStatus],
  );

  /**
   * Drop the machine's SSH connection and reconnect it. This is what the old
   * header Refresh button did, narrowed to one machine because it is now
   * reached from that machine's own tab menu.
   */
  const reconnectMachine = useCallback(
    async (target: MachineRecord): Promise<void> => {
      await retryMachine(target.id);
    },
    [retryMachine],
  );

  const submitRename = useCallback(
    async (ctx: SessionContext, value: string): Promise<void> => {
      const title = value.trim();
      if (title.length === 0) {
        setOverlay({ kind: 'rename', ctx, error: RenameCopy.emptyTitleError });
        return;
      }
      const { session } = ctx.item;
      const result = await runSessionCommand(
        ctx.machine,
        renameCommandCommand(session.sessionId, title, session.projectId.length > 0 ? session.projectId : undefined),
        { optimisticChange: renameMutation(session.sessionId, title) },
      );
      // gxserver shows the new name until the agent confirms it or the window runs out; one
      // refresh right after the window brings a refused name back (and its shake) without
      // waiting for the next poll.
      if (result !== null) {
        setTimeout(() => void refreshMachine(ctx.machine), RENAME_CONFIRM_REFRESH_MS);
      }
    },
    [refreshMachine, runSessionCommand],
  );

  /**
   * Save (or, with all-whitespace text, clear) the note on the session's agent
   * conversation. An empty value is a real edit here, so unlike Rename it is
   * submitted rather than rejected.
   */
  const submitSessionNote = useCallback(
    async (ctx: SessionContext, value: string): Promise<void> => {
      const { session } = ctx.item;
      const note = value.trim();
      await runSessionCommand(ctx.machine, sessionNoteSaveCommand(session.sessionId, session.projectId, note), {
        optimisticChange: sessionNoteMutation(session.sessionId, note),
      });
    },
    [runSessionCommand],
  );

  const runQuickAction = useCallback(
    (target: MachineRecord, projectId: string, projectTitle: string, entry: QuickActionEntry): void => {
      void runQuickActionOnMachine(
        {
          machine: target,
          globalQuickActionsSupported: () => {
            const summary = useInventoryStore.getState().inventoriesByMachineId[target.id]?.summary;
            return summary?.globalQuickActionsSupported === true;
          },
          refresh: () => refreshMachine(target),
          attach: (sessionId) => attachCreated(target, sessionId),
          openWebPreview: (previewTarget) => {
            setOverlay(NONE);
            navigation.navigate('WebPreview', {
              machineId: target.id,
              remotePort: previewTarget.remotePort,
              path: previewTarget.path,
              scheme: previewTarget.scheme,
              host: previewTarget.host,
            });
          },
          openUrl: (url) => Linking.openURL(url),
          setProgress,
          showStatus: setTransientStatus,
          showStartFailure: (failure) =>
            setTransientStatus(failure.message, {
              title: ActionCopy.startFailedTitle(failure.name),
              error: true,
              announce: true,
            }),
        },
        { projectId, projectTitle, entry },
      );
    },
    [attachCreated, navigation, refreshMachine, setOverlay, setProgress, setTransientStatus],
  );

  const restoreRecentProject = useCallback(
    async (target: MachineRecord, projectId: string, title: string): Promise<void> => {
      setOverlay(NONE);
      setTransientStatus(ProgressCopy.restoringProject(title));
      try {
        await runGhostexCli(target, restoreRecentProjectCommand(projectId));
        await refreshMachine(target);
        setTransientStatus(ProgressCopy.restoredProject(title));
      } catch (error) {
        setTransientStatus(error instanceof Error ? error.message : String(error));
      }
    },
    [refreshMachine, setTransientStatus],
  );

  /**
   * Close Project, as the desktop's: gxserver parks the project in Recent Projects and its sessions keep running, so
   * nothing is said when it worked. The project leaves the list on the tap and is back, with the reason, when it could
   * not be closed. The list is read again after an error too: an answer lost on the way back says the
   * computer couldn't be reached though it has closed the project, and only the list shows which it was.
   */
  const closeProject = useCallback(
    async (target: MachineRecord, projectId: string): Promise<void> => {
      const inventory = useInventoryStore.getState();
      const mutationIds = inventory
        .beginOptimisticMutations(target.id, [{ kind: 'projectHide', projectId }])
        .filter((id) => id !== null);
      const answer = await sessionChatRpc(target, 'closeProjectToRecent', { projectId });
      if (answer.error === null) inventory.commitOptimisticMutations(target.id, mutationIds);
      else {
        inventory.rollbackOptimisticMutations(target.id, mutationIds);
        setTransientStatus(answer.error.message, { error: true });
      }
      await useInventoryStore.getState().refreshMachineFresh(target);
    },
    [setTransientStatus],
  );

  const sessionsForProject = useCallback((target: MachineRecord, header: ProjectHeaderItem): GhostexSession[] => {
    const summary = useInventoryStore.getState().inventoriesByMachineId[target.id]?.summary;
    if (summary === null || summary === undefined) return [];
    return summary.sessions.filter((session) => projectKeyForSession(session) === header.projectKey);
  }, []);

  return {
    attach,
    attachCreated,
    runSessionCommand,
    workChipActions,
    runBulkSessionActions,
    runCreationFlow,
    openNewChat,
    reconnectMachine,
    submitRename,
    submitSessionNote,
    runQuickAction,
    restoreRecentProject,
    closeProject,
    sessionsForProject,
  };
}
