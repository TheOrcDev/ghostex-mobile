/**
 * The native chat screen: the Rust chat core's document drawn with React Native views. It is the
 * phone's only chat view.
 *
 * Layout follows desktop's `native_chat/render.rs`: a host-level error line, the transcript search
 * bar, the transcript (or the empty/welcome state standing in for it), the cards stacked above the
 * composer, then the composer; overlays (account switch, subagent viewer, image viewer, table
 * preview, rewind confirmation) go over everything. The screen also performs the view requests the
 * core hands the phone (copy, toast, open, Save to Markdown, app-shell actions), the way desktop's
 * `apply_output` and the app shell do.
 *
 * CDXC:SessionChat 2026-09-25 DECISION:
 * User: "Ok i want parity between the chat in gpui and mobile." Every feature of the GPUI chat view
 * (`apps/desktop/src/app/native_chat/`) has its phone form here, drawn from the same core document
 * and sending the same actions; only the gesture changes where desktop uses hover, a right press or
 * a keyboard (long presses and sheets). A desktop feature the phone leaves out is one tied to the
 * desktop itself (hover, keyboard shortcuts, windows and glass), or one that needs an
 * app-level screen or setting the chat cannot add on its own.
 */

import { useNavigation } from '@react-navigation/native';
import { useMachinesStore } from '../../machines/store';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { DocsCopy } from '../../copy';
import { openAgentClisScreen, reportMissingAgentError } from '../../agents/missingAgent';
import { openComputerFile, openComputerFileInBrowser, phoneOpensFile } from '../../docs/openComputerFile';
import { remotePathForChatFile } from '../../docs/openDoc';
import GhostexImageIntakeView from '../../../modules/ghostex-native/src/GhostexImageIntakeView';
import { useInventoryStore } from '../../inventory/store';
import { openChatLink } from '../../links/chatLink';
import { openStartedBoxChat } from '../../cloudBoxes/open';
import type { MachineConnectionTarget } from '../../machines/credentials';
import type { RootStackParamList } from '../../navigation/types';
import { classifyMachineLink, visualPageAddress, type ComputerAddress } from '../../webPreview/machineLinks';
import { useOpenMachineLink } from '../../webPreview/useOpenMachineLink';
import type { ChatViewRequest } from '../rust/effects';
import type { ChatDocument, NativeSwitchOffer } from '../rust/document';
import { chatMachineLink } from '../rust/machine-link';
import { sessionChatRpc } from '../rust/transport';
import { useRustChat, type RustChat } from '../rust/useRustChat';
import { useSharedItemsDelivery } from '../../share/useSharedItemsDelivery';
import { attachSessionKey } from '../../terminal/sessions';
import { callVoiceAbout } from '../../voice/callAbout';
import { useGbotOfChat } from '../../voice/gbotCall';
import { useVoiceCapability } from '../../voice/VoiceButton';
import { startVoice, useVoiceStore, voiceActive } from '../../voice/conversation';
import { sessionNotesOnIn } from '../../sessions/sessionNotesSwitch';
import { compactionPlace } from '../../screens/settings/compactionPlace';
import { offersSwitchToTerminalBased } from '../../settings/experience';
import { useSettingsStore } from '../../settings/store';
import { agentsHubProjectPath, openAgentsHubAt } from '../../settings/agentsHub';
import { pickSettingsComputer } from '../../settings/settingsComputer';
import { pickConnectorsComputer } from '../../settings/connectors';
import GbotSettingsHost from '../../screens/sessions-screen/GbotSettingsHost';
import type { GbotSettingsTab } from '../../screens/sessions-screen/GbotSettingsSheet';
import { useKeyboardTop } from '../../components/common/keyboard/keyboardFrame';
import { useArmedActions } from './armedActions';
import { NativeChatCards, NativeChatOverlays, PageHostContext, PageSheet, ResourceSheet, questionReplacesComposer } from './cards';
import { ErrorLine } from './cards/ErrorLine';
import { WorkDock, dockHeightCap, workDockShown } from './cards/WorkCards';
import { SuggestedPromptPill, suggestedPromptGapBelow } from './cards/SuggestedPromptPill';
import { SUGGESTED_PROMPTS_ON_PHONE } from './cards/suggestedPromptsOnPhone';
import { useChatColumn } from './chatColumn';
import { ChatPlacementProvider, type ChatPlacement } from './chatPlacement';
import { PillMenuSheet } from './cards/ChatPills';
import { SessionDetailsSheet } from './cards/SessionDetailsSheet';
import { readExportedPage, shareExportedPage } from './cards/pageExport';
import { openNamedSession, showNamedProject, usePageLinks } from './cards/pageLinks';
import { keepReplyDraft, SESSION_REPLY_ROW } from './cards/replyDrafts';
import { PageAnswersWaiting } from './cards/PageAnswersWaiting';
import { ConnectionLostNotice, SpinnerNotice, useConnectionLostNoticeShown } from './cards/ConnectionLostNotice';
import type { BoardFocus } from './cards/CoordinatorBoard';
import { num, obj, str } from './cards/json';
import { remoteWorkerNotice, remoteWorkerOfAction } from './cards/remoteWorker';
import { PILLS_IN_DOCK_BAR, PillsStrip, type PillsStripLinks } from './cards/PillsStrip';
import { SwitchToNativeSheet, SwitchToTerminalSheet } from './cards/SwitchToNativeSheet';
import { GbotDeskBar } from './cards/GbotDesk';
import { SideChatBar } from './cards/SideChats';
import { useTerminalStore } from '../../terminal/sessions';
import { ScreenArtBackdrop } from '../../theme/ScreenArtBackdrop';
import { LoneScrollBottom, WorkingCard, cardGap, dockStatusCard, useWorkedLineSpent } from './cards/WorkingCard';
import {
  COMPOSER_TOP_PADDING,
  NativeChatErrorCards,
  STACK_GAP,
  chatCardsShown,
  chatErrorCardsShown,
} from './cards/NativeChatCards';
import { PrivatePasteProvider } from './cards/SecretRequestCard';
import { NativeComposer } from './composer';
import type { UserAction } from '../rust/actions';
import { ChatMoveStopped, chatMoveRequest, moveChat } from './chatMove';
import { ExportSheet } from './composer/ExportSheet';
import { HandoffSheet, type HandoffRequest } from './composer/HandoffSheet';
import { ChiefAgentChange, type ChiefAgentPick } from './ChiefAgentChange';
import { ModelMenuSheet } from './composer/ModelMenuSheet';
import type { MenuRow } from './composer/MenuSheet';
import { attachIntakeImages } from './composer/imageIntake';
import { SavedPromptsSheet } from './composer/SavedPromptsSheet';
import {
  onComposerInsert,
  openForkBranch,
  runCommandInTerminal,
  takeComposerInsert,
  takeLaunchDraft,
  takeSessionChatSearch,
} from './sessionShell';
import {
  DictatedFormBoxes,
  NativeChatUiProvider,
  NativeTranscript,
  RewindDialog,
  TranscriptSearchBar,
  useSubagentRowRenderer,
  useTranscriptTheme,
} from './transcript';
import { ForkFromMessageProvider, OpenAutopilotSettingsProvider } from './transcript/context';
import { SaveMarkdownDialog } from './transcript/SaveMarkdownDialog';
import type { ToastKind } from '../../components/common/toastLook';
import { extensionNotice } from './extensionNotice';
import { ChatToast, toastKindOfLevel, type Toast } from './ChatToast';
import { ChatExtensionSlots } from './extensions/ChatExtensionSlots';
import { useChatExtensionUndo } from './extensions/useChatExtensionUndo';
import { TabSwipeView, type TabSwipe } from './TabSwipe';
import { TranscriptMenuSheet, type TranscriptMenuHost } from './transcript/TranscriptMenu';
import {
  hiddenPagesChatKey,
  readHiddenPageStatus,
  useHiddenPages,
  useHiddenPagesStore,
  type HiddenPage,
} from './cards/hiddenPages';
import { pageIdOfPath } from './cards/pageSheetScript';

export type NativeChatScreenProps = {
  machine: MachineConnectionTarget;
  projectId: string;
  sessionId: string;
  /** Shows the session's terminal (the Terminal View buttons, the core's `switchToTerminal`). */
  onSwitchToTerminal: () => void;
  /**
   * The app-shell actions the host screen performs for the composer's More actions rows and the
   * cards (desktop's `sessionChatHostAction`: `rename`, `sleep`, `fork`, ...). `terminalView` is
   * always served, through `onSwitchToTerminal`.
   */
  hostActions?: readonly string[];
  onHostAction?: (action: string, params: Record<string, unknown>) => void;
  /** Keeps the chat loading offscreen until chat mode is selected. */
  visible: boolean;
  /**
   * Kept mounted for a recent tab that is not the selected one (`WarmChats.tsx`), with `visible` false: the chat keeps
   * its full size, so its rows and its scroll position are there the moment its tab is selected again, but draws
   * nothing, takes no touches, closes its sheets and the keyboard, and tells the core it is hidden.
   */
  parked?: boolean;
  /**
   * Whether the screen this chat is on is the focused one (the navigator's `isFocused`): another screen pushed over it
   * leaves the chat mounted and `visible`, but out of the reader's sight, so it shows no question Reply.
   */
  screenFocused?: boolean;
  /** Bumped by the terminal header's Find; each new value opens the search bar. */
  openSearchRequestId?: number;
  /** Bumped by the header's Session Note; each new value opens the note. */
  openSessionNoteRequestId?: number;
  /** The Ghostex queue's length, for the terminal view's "Queued: N" button. Never called before
   * the machine reports a queue at all. */
  onQueueCountChange?: (count: number) => void;
  /**
   * Whether the chat box shows (no question card in its place): it then keeps the bottom inset inside its own
   * background, so the terminal screen drops its spacer below the chat.
   */
  onComposerShownChange?: (shown: boolean) => void;
  /** The session's links for the working card's Links pill and the tap that opens their sheet. */
  links?: PillsStripLinks | null;
  /**
   * In one of the iPhone Duo's pane slots (`src/panes/`): the pane ends at the keyboard or the fold, so the composer
   * lifts nothing itself, and the cards, tables and pictures are sized by this chat, not the window (`chatPlacement`).
   */
  inPane?: boolean;
  /** Bumped when the composer is to take the keyboard (the pane it stands in became the active one); 0 asks nothing. */
  focusRequestId?: number;
  /** A sideways swipe on the transcript goes to the previous or next tab (`TabSwipe.tsx`); null: no swipe. */
  tabSwipe?: TabSwipe | null;
  style?: StyleProp<ViewStyle>;
};

export default function NativeChatScreen({
  machine,
  projectId,
  sessionId,
  onSwitchToTerminal,
  hostActions = NO_HOST_ACTIONS,
  onHostAction,
  visible,
  parked = false,
  screenFocused = true,
  openSearchRequestId = 0,
  openSessionNoteRequestId = 0,
  onQueueCountChange,
  onComposerShownChange,
  links = null,
  inPane = false,
  focusRequestId = 0,
  tabSwipe = null,
  style,
}: NativeChatScreenProps) {
  const chat = useRustChat({ machine, projectId, sessionId });
  // Share into Ghostex: what another app shared, once the chat picker chose this chat.
  useSharedItemsDelivery(chat, attachSessionKey(machine.id, sessionId));
  const theme = useTranscriptTheme();
  const document = chat.state?.document ?? null;
  const [exporting, setExporting] = useState(false);
  const place = useMemo(() => ({ machineId: machine.id, projectId }), [machine.id, projectId]);
  // More actions is still sliding away as this arrives, and iOS drops a modal presented during another's dismissal;
  // Android's dialogs have no such wait.
  const openExport = useCallback(() => {
    if (Platform.OS === 'ios') setTimeout(() => setExporting(true), SHEET_OPEN_DELAY_MS);
    else setExporting(true);
  }, []);
  // On a computer that can't switch or move a chat, the model menu and More open the Handoff sheet instead.
  const handsOff = document?.handsOff === true;
  const [handoff, setHandoff] = useState<HandoffRequest | null>(null);
  const openHandoff = useCallback((next: HandoffRequest) => {
    if (Platform.OS === 'ios') setTimeout(() => setHandoff(next), SHEET_OPEN_DELAY_MS);
    else setHandoff(next);
  }, []);
  const [chiefPick, setChiefPick] = useState<ChiefAgentPick | null>(null);
  const openChiefAgentChange = useCallback((next: ChiefAgentPick) => {
    if (Platform.OS === 'ios') setTimeout(() => setChiefPick(next), SHEET_OPEN_DELAY_MS);
    else setChiefPick(next);
  }, []);
  // The published page a page card (or a link to one) opened, shown in the chat's page sheet.
  const [page, setShownPage] = useState<ComputerAddress | null>(null);
  // The pages this chat's page sheet put aside with Hide, as pills in the strip (`cards/hiddenPages.ts`).
  const hiddenChat = hiddenPagesChatKey(machine.id, sessionId);
  const hiddenPages = useHiddenPages(hiddenChat);
  /** Opens a page in the sheet; a page waiting as a pill comes back from it instead of twice. */
  const setPage = useCallback(
    (next: ComputerAddress | null) => {
      const nextId = next === null ? null : pageIdOfPath(next.path);
      if (nextId !== null) useHiddenPagesStore.getState().remove(hiddenChat, nextId);
      setShownPage(next);
    },
    [hiddenChat],
  );
  // The GBot whose settings the "GBot added" card's Open settings opened (the core's `openGbotSettings`).
  // A "Routine set" card's Edit opens the same sheet on its Routines tab (`editGbotRoutine`).
  const [gbotSettings, setGbotSettings] = useState<{ botId: string; tab?: GbotSettingsTab } | null>(null);
  // The core's own switchToTerminal (a model the Native host cannot run, the not-delivered card's button): on a Native
  // chat it asks and switches like the More actions row (`askOrShowTerminal`, set once that path is defined below).
  const coreSwitchToTerminal = useRef<() => void>(onSwitchToTerminal);
  const requestSwitchToTerminal = useCallback(() => coreSwitchToTerminal.current(), []);
  const { toast, show, showUndo } = useChatViewRequests(
    chat,
    machine,
    projectId,
    sessionId,
    onSwitchToTerminal,
    requestSwitchToTerminal,
    openHandoff,
    openChiefAgentChange,
    setPage,
    setGbotSettings,
  );
  // A chat extension's answer that changed the draft raises its Undo toast once (gx-chat-core `chatExtensionUndo`).
  useChatExtensionUndo(chat, document?.chatExtensionUndo ?? null, showUndo);
  const openPageLink = usePageLinks(machine, projectId, setPage, show);
  const closePage = useCallback(() => setPage(null), [setPage]);
  const starredPages = document?.starredPages;
  /** What Catch up's own page needs (`CatchUpPageCard.tsx`). */
  const pageHost = useMemo(
    () => ({
      chat,
      machine,
      sentFrom: { projectId, sessionId },
      starredPages: starredPages ?? [],
      onOpenLink: openPageLink,
    }),
    [chat, machine, projectId, sessionId, starredPages, openPageLink],
  );
  /** Hide in the sheet: the page waits as a pill, which asks its computer how much is answered. */
  const hidePage = useCallback(
    (pageTitle: string) => {
      const pageId = page === null ? null : pageIdOfPath(page.path);
      if (page !== null && pageId !== null) {
        useHiddenPagesStore
          .getState()
          .put(hiddenChat, { pageId, page, title: pageTitle, questionsLeft: false, counts: null });
        readHiddenPageStatus(hiddenChat, machine, pageId);
      }
      setShownPage(null);
    },
    [hiddenChat, machine, page],
  );
  const showHiddenPage = useCallback((hidden: HiddenPage) => setPage(hidden.page), [setPage]);
  const closeHiddenPage = useCallback(
    (hidden: HiddenPage) => useHiddenPagesStore.getState().remove(hiddenChat, hidden.pageId),
    [hiddenChat],
  );
  const menuHost = useTranscriptMenuHost(machine.id, projectId, sessionId, show);

  // The session title the core names saved files after and shows in the context meter.
  const title = useInventoryStore(
    (store) =>
      store.inventoriesByMachineId[machine.id]?.summary?.sessions.find((entry) => entry.sessionId === sessionId)
        ?.displayTitle ?? '',
  );
  // More actions' Sleep row reads Wake while the session sleeps.
  const sleeping = useInventoryStore(
    (store) =>
      store.inventoriesByMachineId[machine.id]?.summary?.sessions.find((entry) => entry.sessionId === sessionId)
        ?.isSleeping === true,
  );
  const { setTitle } = chat;
  useEffect(() => {
    setTitle(title.length > 0 ? title : null);
  }, [setTitle, title]);

  // More actions' "Voice call about this chat", on a computer whose gxserver has the voice agent.
  const voiceNavigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // The chat box's headset (the voice agent, which the top bar held before) needs the same computer capability.
  const voiceAgent = useVoiceCapability(machine);
  const voiceCallable = voiceAgent && sessionId.length > 0 && projectId.length > 0;
  const machineName = useMachinesStore((store) => store.machines.find((entry) => entry.id === machine.id)?.name ?? '');
  // A GBot's chat offers "Call <GBot>" there instead, a call with the GBot about this chat.
  const chatGbot = useGbotOfChat(machine.id, projectId, sessionId);
  // More actions' Session note, while the computer has Session notes on (Settings > Extensions).
  const sessionNotesOn = useInventoryStore((store) =>
    sessionNotesOnIn(store.inventoriesByMachineId[machine.id]?.summary),
  );

  // A Handoff's new conversation opens with the handover link gxserver staged for it.
  const composerReady = chat.state?.composer.ready === true;
  const composerInput = chat.composer;
  useEffect(() => {
    if (!composerReady || composerInput === null) return;
    const draft = takeLaunchDraft(machine.id, projectId, sessionId);
    if (draft !== null) composerInput.replace(draft);
  }, [composerInput, composerReady, machine.id, projectId, sessionId]);

  // The links sheet's Fix and Resolve add a ready task under what the box already holds
  // (`stageComposerInsert`); a parked chat leaves it for the one on screen.
  const composerTextRef = useRef('');
  composerTextRef.current = chat.state?.composer.text ?? '';
  useEffect(() => {
    if (!composerReady || composerInput === null || parked) return;
    const take = () => {
      const text = takeComposerInsert(machine.id, projectId, sessionId);
      if (text === null) return;
      const current = composerTextRef.current.trimEnd();
      const next = current.length > 0 ? `${current}\n\n${text}` : text;
      composerInput.replace(next, next.length);
    };
    take();
    return onComposerInsert(take);
  }, [composerInput, composerReady, parked, machine.id, projectId, sessionId]);

  // Armed Delayed Send / Close After Done on the working row; a tap opens Delayed Actions.
  const armed = useArmedActions(machine.id, sessionId);
  const openDelayedActions = useMemo(
    () =>
      hostActions.includes('delayedActions') && onHostAction !== undefined
        ? () => onHostAction('delayedActions', {})
        : undefined,
    [hostActions, onHostAction],
  );

  // The notice card's Switch account opens the composer's Accounts & limits panel.
  const [accountsRequestId, setAccountsRequestId] = useState(0);
  // The held-messages card's Pick model opens the composer's model sheet, the one the model pill opens (while a
  // question takes the composer's place, the same sheet hosted by `QuestionModelSheet`).
  const [modelRequestId, setModelRequestId] = useState(0);
  // The Stash button's Saved prompts (empty draft, or a long press), like desktop's Stashed Prompts modal.
  const [savedPromptsOpen, setSavedPromptsOpen] = useState(false);
  // "Switch to Native?" confirmation bottom sheet (`Q4768`, `Q4769`, `Q4771`).
  const [switchToNativeOffer, setSwitchToNativeOffer] = useState<NativeSwitchOffer | null>(null);
  const [switchToNativeSource, setSwitchToNativeSource] = useState<'pill' | 'more_menu'>('pill');
  const [switchToNativeBusy, setSwitchToNativeBusy] = useState(false);

  const openSwitchToNative = useCallback(
    (offer: NativeSwitchOffer, fromSheet = false, source: 'pill' | 'more_menu' = 'pill') => {
      setSwitchToNativeSource(source);
      if (fromSheet && Platform.OS === 'ios') {
        setTimeout(() => setSwitchToNativeOffer(offer), SHEET_OPEN_DELAY_MS);
      } else {
        setSwitchToNativeOffer(offer);
      }
    },
    [],
  );

  const cancelSwitchToNative = useCallback(() => {
    void sessionChatRpc(machine, 'switchSessionCliToAcp', { projectId, sessionId, cancel: true }).then((answer) => {
      if (answer.error !== null) {
        show(answer.error.message, true, 'Could not cancel switch');
      }
    });
  }, [machine, projectId, sessionId, show]);

  const dismissNativeSwitch = useCallback(
    (family: string) => {
      chat.dispatch({ type: 'dismissNativeSwitchOffer', family } as unknown as Parameters<typeof chat.dispatch>[0]);
      void (async () => {
        const link = chatMachineLink(machine);
        let existing: string[] = [];
        try {
          const read = await link.rpc('readSharedSettings', {}, 8_000);
          const raw =
            read.error === null &&
            typeof (read.result as { settings?: { nativeSwitchOfferDismissedAgents?: unknown } })?.settings
              ?.nativeSwitchOfferDismissedAgents === 'string'
              ? ((read.result as { settings: { nativeSwitchOfferDismissedAgents: string } }).settings
                  .nativeSwitchOfferDismissedAgents as string)
              : '';
          existing = raw
            .split(',')
            .map((entry) => entry.trim())
            .filter((entry) => entry.length > 0);
        } catch {
          existing = [];
        }
        if (!existing.includes(family)) existing.push(family);
        await link.rpc(
          'dispatchRendererCommand',
          {
            action: 'updateSettingsPatch',
            payload: {
              patch: { nativeSwitchOfferDismissedAgents: existing.join(',') },
              source: 'mobile:nativeSwitchOfferDismiss',
            },
          },
          10_000,
        );
      })();
    },
    [chat, machine],
  );

  const confirmSwitchToNative = useCallback(
    (offer: NativeSwitchOffer, useAsDefault: boolean) => {
      setSwitchToNativeBusy(true);
      void (async () => {
        try {
          if (useAsDefault && !offer.nativeDefault && offer.family.length > 0) {
            const link = chatMachineLink(machine);
            let modes: Record<string, string> = {};
            try {
              const read = await link.rpc('readSharedSettings', {}, 8_000);
              const rawModes =
                read.error === null
                  ? (read.result as { settings?: { agentSessionMode?: Record<string, unknown> } })?.settings
                      ?.agentSessionMode
                  : null;
              if (rawModes !== null && typeof rawModes === 'object' && !Array.isArray(rawModes)) {
                for (const [k, v] of Object.entries(rawModes)) {
                  if (v === 'non-cli' || v === 'agent-cli') modes[k] = v;
                }
              }
            } catch {
              modes = {};
            }
            modes[offer.family] = 'non-cli';
            await link.rpc(
              'dispatchRendererCommand',
              {
                action: 'updateSettingsPatch',
                payload: {
                  patch: { agentSessionMode: modes },
                  source: 'mobile:switchToNative',
                },
              },
              10_000,
            );
          }
          const answer = await sessionChatRpc(machine, 'switchSessionCliToAcp', {
            projectId,
            sessionId,
            source: switchToNativeSource,
            client: 'mobile',
          });
          if (answer.error !== null) {
            show(answer.error.message, true, 'Could not switch to Native');
          } else {
            const payload = (answer.result ?? {}) as {
              queued?: unknown;
              switched?: unknown;
              reason?: unknown;
              wait?: unknown;
            };
            if (payload.queued === true) {
              show(queuedSwitchReason(payload.wait), false, 'Switch to Native');
            } else if (payload.switched !== true) {
              const reason =
                typeof payload.reason === 'string' && payload.reason.trim().length > 0
                  ? payload.reason.trim()
                  : 'This chat could not switch to Native right now.';
              show(reason, true, 'Could not switch to Native');
            }
          }
        } finally {
          setSwitchToNativeBusy(false);
          setSwitchToNativeOffer(null);
        }
      })();
    },
    [machine, projectId, sessionId, show, switchToNativeSource],
  );

  /*
   * CDXC:SessionChat 2026-11-25 DECISION:
   * User (option A of the phone's Switch to Terminal-based page): the phone's Switch to Terminal-based really
   * switches, as the computer does, asking first in the Switch to Native sheet with the computer's words. After the
   * confirm the chat stays on screen with its draft, "Switching to Terminal-based" sits above the chat box while the
   * agent reopens and Send waits; it used to only show the terminal screen while the agent stayed Native. Since
   * 2026-12-26 only the chat core and its cards ask for it: the More actions row is gone (menus.ts).
   * SEE-ALSO: apps/desktop/src/app/session_chat/drafts_and_attachments.rs (`ask_and_switch_non_cli_session_to_terminal`), server/src/acp/host_mode_switching.rs (`switchingHostMode`).
   */
  const [switchToTerminalAsked, setSwitchToTerminalAsked] = useState(false);
  // This phone's own switch request is out.
  const [ownTerminalSwitch, setOwnTerminalSwitch] = useState(false);
  // gxserver's flag: any switch of this session, whoever asked (another device, the computer's bulk Turn on Native mode).
  const serverSwitching = useInventoryStore(
    (store) =>
      store.inventoriesByMachineId[machine.id]?.summary?.sessions.find((entry) => entry.sessionId === sessionId)
        ?.switchingHostMode === true,
  );
  // Once this phone's own switch has answered, the pushed list may still carry the raised flag for a moment: it is
  // not read again until it has come down, or for `OWN_SWITCH_SETTLE_MS` at most.
  const [ownSwitchSettling, setOwnSwitchSettling] = useState(false);
  useEffect(() => {
    if (!serverSwitching) setOwnSwitchSettling(false);
  }, [serverSwitching]);
  useEffect(() => {
    if (!ownSwitchSettling) return undefined;
    const timer = setTimeout(() => setOwnSwitchSettling(false), OWN_SWITCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ownSwitchSettling]);
  const switchingHostMode = ownTerminalSwitch || (serverSwitching && !ownSwitchSettling);
  // Which way the switch goes, decided when it starts: one that starts on a Native chat goes to Terminal-based (the
  // chat stops being Native before the flag comes down).
  const nativeNow = document?.nonCliMode === true;
  const [switchingTo, setSwitchingTo] = useState<'terminal' | 'native' | null>(null);
  useEffect(() => {
    if (!switchingHostMode) setSwitchingTo(null);
    else setSwitchingTo((current) => current ?? (ownTerminalSwitch || nativeNow ? 'terminal' : 'native'));
  }, [nativeNow, ownTerminalSwitch, switchingHostMode]);
  const switchingToTerminal = switchingTo === 'terminal';

  const openSwitchToTerminal = useCallback(() => {
    if (switchingHostMode) return;
    // Regular offers no Switch to Terminal-based (src/settings/experience.ts); the core already drops its rows.
    if (!offersSwitchToTerminalBased(useSettingsStore.getState().settings)) return;
    if (Platform.OS === 'ios') setTimeout(() => setSwitchToTerminalAsked(true), SHEET_OPEN_DELAY_MS);
    else setSwitchToTerminalAsked(true);
  }, [switchingHostMode]);

  const confirmSwitchToTerminal = useCallback(() => {
    setSwitchToTerminalAsked(false);
    setOwnTerminalSwitch(true);
    void (async () => {
      try {
        // `interrupt` as the computer sends it: a reply in progress stops, an idle agent has none to stop.
        const answer = await sessionChatRpc(machine, 'switchSessionAcpToCli', {
          projectId,
          sessionId,
          interrupt: true,
          source: 'more_menu',
          client: 'mobile',
        });
        if (answer.error !== null) show(answer.error.message, true, 'Could not switch to Terminal-based');
        else show('Same chat. Switch to Native is in More actions.', false, 'Switched to Terminal-based');
      } finally {
        setOwnSwitchSettling(true);
        setOwnTerminalSwitch(false);
      }
    })();
  }, [machine, projectId, sessionId, show]);
  // A request to work in the terminal: on a Native chat it is the switch, asked first; otherwise the terminal shows.
  const askOrShowTerminal = useCallback(() => {
    if (nativeNow) openSwitchToTerminal();
    else onSwitchToTerminal();
  }, [nativeNow, onSwitchToTerminal, openSwitchToTerminal]);
  coreSwitchToTerminal.current = askOrShowTerminal;
  // Every opening of the Handoff sheet needs its own id; the model menu's count up, More's count down.
  const exportCount = useRef(0);
  const hostAction = useCallback(
    (action: string, params: Record<string, unknown> = {}) => {
      if (action === 'terminalView') onSwitchToTerminal();
      else if (action === 'switchToTerminal') askOrShowTerminal();
      else if (action === 'pickModel') setModelRequestId((current) => current + 1);
      else if (action === 'openAgentSettings') {
        openAgentClisScreen(machine.id);
      } else if (action === 'switchAccount' && Object.keys(params).length === 0)
        setAccountsRequestId((current) => current + 1);
      else if (action === 'switchAccount') {
        // A switchable-agent row (agents without the Accounts panel): rewrite the session's agent,
        // then Full Reload so it resumes under the new one, as desktop's `switchSessionAgent` does.
        const agentId = typeof params.agentId === 'string' ? params.agentId : '';
        if (agentId.length === 0) return;
        void sessionChatRpc(machine, 'switchSessionAgent', { projectId, sessionId, agentId }).then((answer) => {
          if (answer.error === null) {
            if (hostActions.includes('fullReload')) onHostAction?.('fullReload', {});
            return;
          }
          if (reportMissingAgentError(machine.id, answer.error)) return;
          show(answer.error.message, true, 'Switch Account failed');
        });
      } else if (action === 'toast') show(String(params.message ?? ''), params.level === 'error');
      else if (action === 'autopilotSettings') {
        // The Autopilot pill's "Autopilot settings…": Settings › Autopilot, on this chat's computer.
        useMachinesStore.getState().selectMachine(machine.id);
        pickSettingsComputer(machine.id);
        voiceNavigation.navigate('SettingsPage', { page: 'autopilot' });
      } else if (action === 'openAgentsHub') {
        // The Skills menu's Manage skills: Settings › Agents Hub on this chat's computer and project.
        openAgentsHubAt(machine.id, agentsHubProjectPath(machine.id, projectId));
        voiceNavigation.navigate('SettingsPage', { page: 'agentsHub' });
      } else if (action === 'voiceSettings') {
        // The Dictate menu's Voice settings: Settings › Dictation, already on this chat's computer.
        pickSettingsComputer(machine.id);
        voiceNavigation.navigate('SettingsPage', { page: 'dictation' });
      } else if (action === 'voiceCall') {
        callVoiceAbout(
          machine,
          {
            projectId,
            sessionId,
            title: title.length > 0 ? title : 'this chat',
            ...(chatGbot !== null ? { gbot: chatGbot } : {}),
          },
          () => voiceNavigation.navigate('Voice'),
        );
      } else if (action === 'voiceAgent') {
        // The headset in the chat box: a conversation with the voice agent on this computer, or the running one.
        if (!voiceActive(useVoiceStore.getState().phase)) {
          void startVoice(machine, machineName.length > 0 ? machineName : machine.username);
        }
        voiceNavigation.navigate('Voice');
      } else if (action === 'exportTranscript') {
        if (handsOff) {
          exportCount.current += 1;
          openHandoff({ id: -exportCount.current, target: null });
        } else openExport();
      } else if (action === 'stashedPrompts') {
        // Stash folded into More actions opens this from that sheet, which iOS must finish closing first.
        if (Platform.OS === 'ios') setTimeout(() => setSavedPromptsOpen(true), SHEET_OPEN_DELAY_MS);
        else setSavedPromptsOpen(true);
      } else if (action === 'switchToNative') {
        const offer: NativeSwitchOffer = document?.nativeSwitch ?? {
          family: typeof params.family === 'string' ? params.family : '',
          agentName: typeof params.agentName === 'string' ? params.agentName : 'this agent',
          showChip: false,
          queued: false,
          nativeDefault: params.nativeDefault === true,
          showMenuItem: true,
        };
        openSwitchToNative(offer, true, 'more_menu');
      } else if (action === 'cancelSwitchToNative') {
        cancelSwitchToNative();
      } else if (hostActions.includes(action)) {
        // Kill Session names this chat's session: the screen can have another one selected, also by the end of the wait.
        const asked = action === 'killSession' ? { machineId: machine.id, sessionId } : params;
        // A dialog or an alert from a More actions row waits for that sheet to finish closing on iOS, which drops a
        // presentation made during another's dismissal (Export's wait).
        if (Platform.OS === 'ios' && OPENS_OVER_SHEET.has(action))
          setTimeout(() => onHostAction?.(action, asked), SHEET_OPEN_DELAY_MS);
        else onHostAction?.(action, asked);
      }
    },
    [
      chatGbot,
      hostActions,
      machine,
      machineName,
      onHostAction,
      onSwitchToTerminal,
      askOrShowTerminal,
      handsOff,
      openExport,
      openHandoff,
      openSwitchToNative,
      cancelSwitchToNative,
      document?.nativeSwitch,
      projectId,
      sessionId,
      show,
      title,
      voiceNavigation,
    ],
  );
  const composerHostActions = useMemo(
    () => [
      'terminalView',
      ...(sessionId.length > 0 && projectId.length > 0 ? ['exportTranscript', 'stashedPrompts', 'switchAccount'] : []),
      ...(voiceCallable ? ['voiceCall'] : []),
      ...(sessionNotesOn ? ['sessionNote'] : []),
      ...hostActions.filter((action) => action !== 'exportTranscript'),
    ],
    [hostActions, projectId, sessionId, sessionNotesOn, voiceCallable],
  );

  // The header's requests, one per new value (0 runs nothing).
  const handledSearch = useRef(openSearchRequestId);
  useEffect(() => {
    if (openSearchRequestId === handledSearch.current) return;
    handledSearch.current = openSearchRequestId;
    if (openSearchRequestId > 0) chat.dispatch({ type: 'searchOpen' });
  }, [chat, openSearchRequestId]);
  // A chat-text result picked in Sessions search arms Find on the matched words; start it once
  // this chat is shown (both on a fresh mount and when returning to a parked warm tab).
  useEffect(() => {
    if (!visible || !screenFocused || chat.state === null) return;
    const pending = takeSessionChatSearch(machine.id, projectId, sessionId);
    if (pending === null) return;
    const { query, messageId } = pending;
    chat.dispatch({ type: 'searchOpen', query, ...(messageId.length > 0 ? { messageId } : {}) });
  }, [chat, machine.id, projectId, screenFocused, sessionId, visible]);
  const handledNote = useRef(openSessionNoteRequestId);
  useEffect(() => {
    if (openSessionNoteRequestId === handledNote.current) return;
    handledNote.current = openSessionNoteRequestId;
    if (openSessionNoteRequestId > 0 && sessionNotesOn && document?.note.open !== true) {
      chat.dispatch({ type: 'toggleNote' });
    }
  }, [chat, document?.note.open, openSessionNoteRequestId, sessionNotesOn]);

  // The Session details sheet (cards/SessionDetailsSheet.tsx), opened by the ring in the pill strip.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const openDetails = useCallback(() => setDetailsOpen(true), []);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);
  // Its second tab's Choose details opens the context meter's editor (the chat box's `ContextEditorSheet`) once this
  // sheet has gone: iOS waits for it to go (`onDismissed`); Android never reports that, and its sheets are dialogs
  // that open over a closing one, so it opens at once (the More pills sheet's way, `PillsStrip.tsx`).
  const editAfterDismiss = useRef(false);
  const chooseDetails = useCallback(() => {
    setDetailsOpen(false);
    if (Platform.OS === 'ios') editAfterDismiss.current = true;
    else chat.dispatch({ type: 'contextEdit' });
  }, [chat]);
  const detailsDismissed = useCallback(() => {
    if (!editAfterDismiss.current) return;
    editAfterDismiss.current = false;
    chat.dispatch({ type: 'contextEdit' });
  }, [chat]);
  // Switching to the terminal takes the sheet away with the chat.
  useEffect(() => {
    if (!visible) setDetailsOpen(false);
  }, [visible]);

  const queueSupported = document?.queue.capabilities.supported === true;
  const queueCount = document?.queue.prompts.length ?? 0;
  useEffect(() => {
    if (queueSupported) onQueueCountChange?.(queueCount);
  }, [onQueueCountChange, queueCount, queueSupported]);

  // An image dropped anywhere on the chat view joins the draft, as the attach button adds one.
  const composerShown = !questionReplacesComposer(document);
  // The chat box keeps the bottom inset inside its own background (`NativeComposer`'s dock), so the screen keeps none
  // below the chat while it shows; a question card in its place leaves the screen's spacer as it was.
  useEffect(() => {
    onComposerShownChange?.(composerShown);
  }, [composerShown, onComposerShownChange]);
  // More actions' Expand: the chat box fills the chat (`NativeComposer`'s `expanded`); another session starts collapsed.
  const [composerExpanded, setComposerExpanded] = useState(false);
  useEffect(() => setComposerExpanded(false), [sessionId]);
  // The sheet outlives the composer when a live question replaces it, including during modal dismissal.
  const [pillMenu, setPillMenu] = useState<string | null>(null);
  // The card a board pill in the chat asked to see (gx-chat-core `show_item`): the board opens at
  // it once per tap. The first document a chat shows leaves an older tap alone.
  const [boardFocus, setBoardFocus] = useState<BoardFocus | null>(null);
  const closePillMenu = useCallback(() => {
    setPillMenu(null);
    setBoardFocus(null);
  }, []);

  /*
   * CDXC:SessionChat 2026-11-12 DECISION:
   * User: switching between session tabs "reloads each chat from scratch every time"; switching is to be instant, with
   * the chats kept warm. A chat whose tab is no longer the selected one stays mounted for a while (`WarmChats.tsx`)
   * instead of closing. Out of sight it must not act like the chat on screen: its sheets close as the chat that
   * unmounted closed them, the keyboard its field held goes down (the field would otherwise keep typing into a chat
   * nobody sees), and its core holds its redraw clocks (`setShown`), while its events keep arriving and applying.
   */
  const { setShown } = chat;
  useEffect(() => {
    setShown(!parked);
    if (!parked) return undefined;
    setDetailsOpen(false);
    setShownPage(null);
    setExporting(false);
    setHandoff(null);
    setChiefPick(null);
    setGbotSettings(null);
    setSavedPromptsOpen(false);
    closePillMenu();
    if (TextInput.State.currentlyFocusedInput() !== null) Keyboard.dismiss();
    // A screen that lets go of a host it shared leaves it shown.
    return () => setShown(true);
  }, [closePillMenu, parked, setShown]);
  // The dock bar's Work items button: the Work sheet, as the Work pill opens it.
  const openWorkSheet = useCallback(() => {
    setBoardFocus(null);
    setPillMenu('board');
  }, []);
  const focus = obj(obj(document?.coordinatorBoard)?.focus);
  const focusKey = str(focus, 'key');
  const focusGroup = str(focus, 'group');
  const focusSeq = num(focus, 'seq') ?? null;
  const seenFocus = useRef<number | null | undefined>(undefined);
  // Before the chat has a document there is no tap to see yet; the first document's focus counts as seen.
  const hasDocument = document !== null;
  // Screen reader announcements (gx-chat-core `announcements.rs`): speak each new `seq` once while
  // this chat is open and not parked. The first document's seq counts as seen so opening a warm
  // chat never re-speaks an earlier announcement.
  const announcement = document?.announcement ?? null;
  const announcementSeq = announcement?.seq ?? null;
  const announcementText = announcement?.text ?? '';
  const seenAnnouncementSeq = useRef<number | undefined>(undefined);
  useEffect(() => {
    seenAnnouncementSeq.current = undefined;
  }, [sessionId]);
  useEffect(() => {
    if (!hasDocument) return;
    if (seenAnnouncementSeq.current === undefined) {
      seenAnnouncementSeq.current = announcementSeq ?? 0;
      return;
    }
    if (announcementSeq === null || announcementSeq <= seenAnnouncementSeq.current) {
      return;
    }
    seenAnnouncementSeq.current = announcementSeq;
    if (!parked && announcementText.length > 0) {
      AccessibilityInfo.announceForAccessibility(announcementText);
    }
  }, [hasDocument, parked, announcementSeq, announcementText]);
  useEffect(() => {
    if (!hasDocument) return;
    if (seenFocus.current === undefined || focusSeq === null || focusSeq === seenFocus.current) {
      seenFocus.current = focusSeq;
      return;
    }
    seenFocus.current = focusSeq;
    setBoardFocus({ key: focusKey, group: focusGroup || undefined, seq: focusSeq });
    setPillMenu('board');
  }, [focusKey, focusGroup, focusSeq, hasDocument]);
  const [dropActive, setDropActive] = useState(false);
  const receiveImages = useCallback(
    (event: { nativeEvent: unknown }) => attachIntakeImages(chat, event.nativeEvent, (message) => show(message, true)),
    [chat, show],
  );

  /**
   * The composer's `room`: the column's height less what sits above the transcript, a strip of
   * transcript kept in view and the rows between the transcript and the composer (the working card,
   * the cards, the pills). None of these move while the composer's card tweens its height, so the room
   * does not chase it (`chatColumn.ts`).
   */
  const { column, transcript, composer, frame: columnFrame, measure: measureColumn } = useChatColumn();
  // In a pane, the chat's own size stands for the window's (`chatPlacement`).
  const [paneSize, setPaneSize] = useState<{ width: number; height: number } | null>(null);
  const placement = useMemo<ChatPlacement>(() => ({ inPane, size: inPane ? paneSize : null }), [inPane, paneSize]);
  const composerRoom =
    columnFrame.composerHeight < 0
      ? undefined
      : columnFrame.height -
        columnFrame.transcriptTop -
        (composerExpanded ? 0 : TRANSCRIPT_KEPT_IN_VIEW) -
        columnFrame.between;

  // The dock's height cap: a share of the space between what sits above the transcript and the
  // chat box (`dockHeightCap`), and whether the chat box has the caret with the keyboard up, which
  // folds the dock to its bar.
  const keyboardUp = useKeyboardTop() !== null;
  const [composerFocused, setComposerFocused] = useState(false);
  const [composerLong, setComposerLong] = useState(false);
  // A tap on the suggested prompt brings the keyboard up over the words it put in the chat box.
  const [promptFocusRequests, setPromptFocusRequests] = useState(0);
  const dockCap =
    columnFrame.height < 0
      ? undefined
      : dockHeightCap(
          columnFrame.height - columnFrame.transcriptTop - Math.max(0, columnFrame.composerHeight),
          keyboardUp,
        );
  // The working status rides on the dock's bar while the dock shows (desktop `composer.rs`: with a
  // dock the status has no bar of its own); a finished turn's Worked line goes after its minute.
  const workedLineSpent = useWorkedLineSpent(document?.workingCard);
  const dockStatus = document === null ? null : dockStatusCard(document, workedLineSpent);
  const dockShown = document !== null && workDockShown(document, dockStatus);
  const connectionLostShown = useConnectionLostNoticeShown(machine, visible, document);
  const errorCardsShown = document !== null && chatErrorCardsShown(document);
  const errorBannerShown = connectionLostShown || errorCardsShown;
  const workingBarShown =
    document !== null &&
    !dockShown &&
    !workedLineSpent &&
    document.workingCard?.inTranscript !== true &&
    document.workingCard?.visible === true &&
    document.workingCard?.label !== null;
  const belowErrorsPresent =
    dockShown || workingBarShown || (document !== null && chatCardsShown(document));

  // A prompt's or a reply's Fork from here, where this screen forks (More actions' Fork).
  const forkFromMessage = useMemo(
    () =>
      hostActions.includes('forkFromMessage') && onHostAction !== undefined
        ? (messageId: string) => onHostAction('forkFromMessage', { messageId })
        : null,
    [hostActions, onHostAction],
  );
  // The Autopilot card's "Open Autopilot log": Settings › Autopilot, as the Autopilot pill's settings row.
  const openAutopilotSettings = useCallback(() => hostAction('autopilotSettings'), [hostAction]);
  const renderSubagentRow = useSubagentRowRenderer(chat);
  // While the subagent viewer is open its modal carries the transcript menu (see `TranscriptMenuSheet`).
  const subagentOpen = document?.subagent !== undefined && document.subagent !== null;

  return (
    <NativeChatUiProvider
      chat={chat}
      shown={visible}
      sessionId={sessionId}
      projectId={projectId}
      inView={visible && !parked && screenFocused}
    >
      <ForkFromMessageProvider value={forkFromMessage}>
        <OpenAutopilotSettingsProvider value={openAutopilotSettings}>
          <DictatedFormBoxes chat={chat} />
          <PrivatePasteProvider key={JSON.stringify([machine?.id,projectId,sessionId])}>
          <ChatPlacementProvider value={placement}>
            {/* An Expo view takes no `pointerEvents`, so the preloading chat's stays on the view inside. */}
            <GhostexImageIntakeView
              style={[styles.root, style, !visible && (parked ? styles.parked : styles.preloading)]}
              dropTarget={visible && composerShown}
              onImages={receiveImages}
              onDropActive={(event) => setDropActive(event.nativeEvent.active)}
            >
              <View
                ref={column}
                style={[styles.root, { backgroundColor: theme.background, overflow: 'hidden' }]}
                pointerEvents={visible ? 'auto' : 'none'}
                onLayout={(event) => {
                  const { width, height } = event.nativeEvent.layout;
                  measureColumn();
                  if (inPane)
                    setPaneSize((now) => (now?.width === width && now.height === height ? now : { width, height }));
                }}
              >
                <ScreenArtBackdrop baseColor={theme.background} area="chat" lightOverride={theme.light} />
                {chat.state?.error ? <ErrorLine message={chat.state.error} style={styles.error} /> : null}
                {document ? <GbotDeskBar chat={chat} document={document} /> : null}
                {document ? <SideChatBar chat={chat} document={document} /> : null}
                <TranscriptSearchBar chat={chat} />
                <View ref={transcript} style={styles.transcript} onLayout={measureColumn}>
                  <TabSwipeView swipe={tabSwipe} shown={!parked}>
                    <NativeTranscript chat={chat} active={visible} sessionKey={attachSessionKey(machine.id, sessionId)} />
                    {/* Scroll-to-bottom, floating over the transcript's bottom edge. */}
                    {document === null ? null : <LoneScrollBottom />}
                  </TabSwipeView>
                  {/* The chat's toast, just above its controls (ChatToast.tsx). */}
                  <ChatToast toast={toast} active={visible && !parked && screenFocused} />
                </View>
                {/* Error and connection banners sit above the Inbox dock and collapse it to its header
                  row while shown (`NativeChatErrorCards`, `ConnectionLostNotice`). The offline computer
                  is a row of the dock (gx-chat-core `extras/dock_stack.rs`), so "Reconnecting to …"
                  steps aside while it shows. */}
                <PageAnswersWaiting
                  machineId={machine.id}
                  sessionId={sessionId}
                  gapBelow={errorBannerShown || belowErrorsPresent ? 0 : STACK_GAP - COMPOSER_TOP_PADDING}
                />
                {document?.computerNotice != null ? null : (
                  <ConnectionLostNotice
                    machine={machine}
                    active={visible}
                    document={document}
                    gapBelow={errorCardsShown || belowErrorsPresent ? 0 : STACK_GAP - COMPOSER_TOP_PADDING}
                  />
                )}
                <NativeChatErrorCards
                  chat={chat}
                  onHostAction={hostAction}
                  gapBelow={belowErrorsPresent ? 0 : STACK_GAP - COMPOSER_TOP_PADDING}
                />
                {/* Claude's guess at the next message, above the Inbox dock and the chat box
                  (`SuggestedPromptPill.tsx`). Off for now (`suggestedPromptsOnPhone.ts`). */}
                {SUGGESTED_PROMPTS_ON_PHONE && composerShown ? (
                  <SuggestedPromptPill
                    document={document}
                    dispatch={chat.dispatch}
                    machine={machine}
                    gapBelow={suggestedPromptGapBelow(dockShown)}
                    onAccepted={() => setPromptFocusRequests((count) => count + 1)}
                    onToast={(message, error) => show(message, error)}
                  />
                ) : null}
                {/* Chat extensions' HTML slots, above the dock as on the desktop (`extensions/ChatExtensionSlots.tsx`). */}
                {composerShown ? (
                  <ChatExtensionSlots
                    chat={chat}
                    slots={document?.chatExtensionSlots}
                    machine={machine}
                    projectId={projectId}
                    sessionId={sessionId}
                    gapBelow={suggestedPromptGapBelow(dockShown)}
                  />
                ) : null}
                {/* The dock: what needs the reader, under any error banners and over the working card
                  (`WorkCards.tsx`).

                  CDXC:Coordinators 2026-11-12 DECISION:
                  User, of the phone's stack over the chat box: "Worked for 24s: that card needs to be
                  below. That bar needs to be right above the composer. The Needs You part needs to be
                  above it." The gaps are the desktop's stack (`composer.rs` footer: 8 between members,
                  8 above the dock; `WORKING_CARD_GAP` 9 from the working card to the box). */}
                <PageHostContext.Provider value={pageHost}>
                  <WorkDock
                    document={document}
                    chat={chat}
                    onHostAction={hostAction}
                    projectId={projectId}
                    sessionId={sessionId}
                    status={dockStatus}
                    onOpenWork={openWorkSheet}
                    onAskSettled={(title) => show(title, false)}
                    onUndoToast={showUndo}
                    typing={composerShown && ((composerFocused && keyboardUp) || composerLong)}
                    errorShown={errorBannerShown}
                    artFrame={column}
                    {...(dockCap !== undefined ? { maxHeight: dockCap } : {})}
                    gapBelow={
                      document === null
                        ? STACK_GAP - COMPOSER_TOP_PADDING
                        : dockStatus !== null
                          ? // In the working card's place: its gap to what is under it.
                            cardGap(document)
                          : chatCardsShown(document)
                            ? 0
                            : STACK_GAP - COMPOSER_TOP_PADDING
                    }
                  />
                </PageHostContext.Provider>
                {/* The working card in its own row right above the cards and the composer. */}
                {document === null ? null : <WorkingCard document={document} hidden={dockShown || workedLineSpent} />}
                <NativeChatCards chat={chat} onHostAction={hostAction} />
                {switchingToTerminal ? (
                  <SpinnerNotice title="Switching to Terminal-based" gapBelow={STACK_GAP - COMPOSER_TOP_PADDING} />
                ) : null}
                {!composerShown ? null : (
                  <View ref={composer} onLayout={measureColumn}>
                    <NativeComposer
                      projectId={projectId}
                      sessionId={sessionId}
                      chat={chat}
                      onHostAction={hostAction}
                      hostActions={composerHostActions}
                      openAccountsRequestId={accountsRequestId}
                      openModelRequestId={modelRequestId}
                      focusRequestId={focusRequestId + promptFocusRequests}
                      onFocusChange={setComposerFocused}
                      onLongTextChange={setComposerLong}
                      voiceCallTitle={title}
                      voiceCallGbotName={chatGbot?.name}
                      sleeping={sleeping}
                      voiceAgent={voiceAgent}
                      holdSend={switchingToTerminal}
                      expanded={composerExpanded}
                      onExpandedChange={setComposerExpanded}
                      {...(composerRoom !== undefined ? { room: composerRoom } : {})}
                      {...(document !== null
                        ? {
                            renderStrip: (draftToggles, controlPanel) => (
                              <PillsStrip
                                chat={chat}
                                document={document}
                                draftToggles={draftToggles}
                                controlPanel={controlPanel}
                                menu={pillMenu}
                                onMenuChange={setPillMenu}
                                armed={armed}
                                links={links}
                                hiddenPages={hiddenPages}
                                {...(dockShown ? { omitPills: PILLS_IN_DOCK_BAR } : {})}
                                onShowPage={showHiddenPage}
                                onClosePage={closeHiddenPage}
                                onSessionDetailsPress={openDetails}
                                place={place}
                                onRemoteScreen={() => voiceNavigation.navigate('RemoteScreen', { machineId: machine.id })}
                                onSwitchToNative={(offer) => openSwitchToNative(offer, false, 'pill')}
                                onCancelSwitchToNative={cancelSwitchToNative}
                                onDismissNativeSwitch={dismissNativeSwitch}
                                // The where pill's Open folder: the screen's Files browser for this project
                                // (the terminal menu's Files, `handleTerminalMenuAction('docs')`).
                                {...(onHostAction !== undefined
                                  ? { onOpenFolder: () => onHostAction('docs', {}) }
                                  : {})}
                                {...(sessionId.length > 0 && projectId.length > 0
                                  ? { onStashedPress: () => hostAction('stashedPrompts') }
                                  : {})}
                                {...(openDelayedActions !== undefined ? { onArmedPress: openDelayedActions } : {})}
                              />
                            ),
                          }
                        : {})}
                    />
                  </View>
                )}
                {composerShown || document === null ? null : (
                  <QuestionModelSheet chat={chat} document={document} openRequestId={modelRequestId} />
                )}
                {/* The Work sheet stays up while the chat's masks are held, so an open Topic editor keeps its words
                    (`CoordinatorBoardList`); it draws nothing of the chat until they are in. */}
                {document !== null || (pillMenu === 'board' && chat.state?.masksStale === true) ? (
                  <PillMenuSheet
                    chat={chat}
                    document={document ?? HELD_DOCUMENT}
                    open={pillMenu}
                    onClose={closePillMenu}
                    onHost={hostAction}
                    boardFocus={boardFocus}
                  />
                ) : null}
                <RewindDialog chat={chat} />
                <SaveMarkdownDialog chat={chat} />
                <TranscriptMenuSheet chat={chat} host={menuHost} enabled={!subagentOpen} />
                <SavedPromptsSheet
                  visible={savedPromptsOpen}
                  machine={machine}
                  projectId={projectId}
                  sessionId={sessionId}
                  onClose={() => setSavedPromptsOpen(false)}
                  onInsert={(content) => chat.composer?.replace(content)}
                  onChanged={() => chat.dispatch({ type: 'refreshComposerChrome', sessionId })}
                />
                <SwitchToNativeSheet
                  offer={switchToNativeOffer}
                  working={document?.working === true}
                  busy={switchToNativeBusy}
                  onCancel={() => setSwitchToNativeOffer(null)}
                  onConfirm={confirmSwitchToNative}
                />
                <SwitchToTerminalSheet
                  visible={switchToTerminalAsked}
                  working={document?.working === true}
                  onCancel={() => setSwitchToTerminalAsked(false)}
                  onConfirm={confirmSwitchToTerminal}
                />
                <ExportSheet
                  visible={exporting}
                  machine={machine}
                  projectId={projectId}
                  sessionId={sessionId}
                  onClose={() => setExporting(false)}
                />
                <HandoffSheet
                  request={handoff}
                  machine={machine}
                  projectId={projectId}
                  sessionId={sessionId}
                  onClose={() => setHandoff(null)}
                  onFailure={(failure, message) => show(message, true, failure)}
                />
                <ChiefAgentChange
                  pick={chiefPick}
                  machine={machine}
                  projectId={projectId}
                  sessionId={sessionId}
                  onClose={() => setChiefPick(null)}
                  onFailure={(failure, message) => show(message, true, failure)}
                />
                <NativeChatOverlays
                  chat={chat}
                  renderTranscriptItem={renderSubagentRow}
                  subagentMenu={<TranscriptMenuSheet chat={chat} host={menuHost} />}
                />
                <PageSheet
                  chat={chat}
                  machine={machine}
                  page={page}
                  sentFrom={{ projectId, sessionId }}
                  starredPages={document?.starredPages ?? []}
                  onClose={closePage}
                  {...(pageIdOfPath(page?.path ?? '') !== null ? { onHide: hidePage } : {})}
                  onOpenLink={openPageLink}
                />
                <ResourceSheet chat={chat} document={document} />
                <SessionDetailsSheet
                  chat={chat}
                  document={document}
                  visible={detailsOpen}
                  // The ring opens it, on the first tab scrolled to the Context card.
                  focus="context"
                  onClose={closeDetails}
                  // The context meter's editor lives in the chat box, which a question replaces: no Choose details then.
                  {...(composerShown ? { onChooseDetails: chooseDetails } : {})}
                  onDismissed={detailsDismissed}
                />
                {gbotSettings !== null ? (
                  <GbotSettingsHost
                    target={machine}
                    botId={gbotSettings.botId}
                    name={gbotNameOn(machine.id, gbotSettings.botId)}
                    initialTab={gbotSettings.tab}
                    onClose={() => setGbotSettings(null)}
                    onSaved={(name) => show('Chats opened from now on start with the changes.', false, `${name} saved`)}
                  />
                ) : null}
                {dropActive ? (
                  <View
                    pointerEvents="none"
                    style={[styles.dropHighlight, { borderColor: theme.ring, backgroundColor: theme.ringGlow }]}
                  >
                    <Text
                      style={[styles.dropLabel, { color: theme.foreground, backgroundColor: theme.cardBackground }]}
                    >
                      Drop to attach
                    </Text>
                  </View>
                ) : null}
              </View>
            </GhostexImageIntakeView>
          </ChatPlacementProvider>
          </PrivatePasteProvider>
        </OpenAutopilotSettingsProvider>
      </ForkFromMessageProvider>
    </NativeChatUiProvider>
  );
}

const NO_HOST_ACTIONS: readonly string[] = [];
/** The Work sheet's document while the chat's masks are held: nothing of the chat. */
const HELD_DOCUMENT = {} as ChatDocument;

/** Longest a raised `switchingHostMode` is ignored after this phone's own switch answered (the list's push lag). */
const OWN_SWITCH_SETTLE_MS = 8_000;

/** The More actions rows (once the top bar menu's) whose action presents a dialog or an alert over the chat. */
// `sessionMenu`: the rows shared with the long-press menu, which open alerts and sheets of the screen
// (screens/terminal-screen/use-session-menu-runner.tsx).
const OPENS_OVER_SHEET = new Set(['disconnect', 'killSession', 'sessionMenu']);

/**
 * The queued Switch to Native toast: what gxserver's `switchSessionCliToAcp` answer says the switch
 * waits on (`wait`), in the chip tooltip's words. A copy of gx-chat-core's `queued_reason`
 * (`extras/native_switch.rs`), since this toast is shown from the answer, before the chat state
 * that carries the tooltip arrives; an older gxserver sends no `wait` and gets the reply wording.
 */
function queuedSwitchReason(wait: unknown): string {
  if (wait === 'background') return 'Switches to Native when background work ends.';
  if (wait === 'answer') return 'Switches to Native after you answer.';
  return 'Switches to Native when this reply ends.';
}

/**
 * The composer's model sheet while a question takes the composer's place: the held-messages card's Pick model
 * (`openRequestId`, the request the composer answers otherwise) opens it here, the same sheet with the same
 * actions, and only requests made while it is mounted count.
 *
 * CDXC:SessionChat WHY: The sheet's own host is the composer, which a question unmounts, and Pick
 * model has to open the model sheet in that state too (desktop's Pick model works there). Hosting the same sheet
 * here keeps the question in the composer's place and leaves the composer's path untouched.
 */
function QuestionModelSheet({
  chat,
  document,
  openRequestId,
}: {
  chat: RustChat;
  document: ChatDocument;
  openRequestId: number;
}) {
  const [open, setOpen] = useState(false);
  const handledRequest = useRef(openRequestId);
  useEffect(() => {
    if (openRequestId === handledRequest.current) return;
    handledRequest.current = openRequestId;
    if (openRequestId > 0) setOpen(true);
  }, [openRequestId]);
  const close = useCallback(() => setOpen(false), []);
  return (
    <ModelMenuSheet
      menu={obj(document.modelMenu)}
      visible={open}
      ownProvider={str(document.modelMenuContext, 'provider')}
      onClose={close}
      dispatch={chat.dispatch}
    />
  );
}

/**
 * Performs what the core asks of the screen (`ChatViewRequest`): the clipboard, a toast, opening a
 * link through the machine-aware opener (loopback links go to the Web preview), Save to Markdown's
 * result, and the app-shell actions this screen can serve. `focusComposer` is the composer's.
 */
function useChatViewRequests(
  chat: RustChat,
  machine: MachineConnectionTarget,
  projectId: string,
  sessionId: string,
  onSwitchToTerminal: () => void,
  /** The core's `switchToTerminal`: the switch, asked first, on a Native chat (`askOrShowTerminal`). */
  onCoreSwitchToTerminal: () => void,
  onHandoff: (request: HandoffRequest) => void,
  onChangeChiefAgent: (pick: ChiefAgentPick) => void,
  onOpenPage: (page: ComputerAddress) => void,
  onOpenGbotSettings: (settings: { botId: string; tab?: GbotSettingsTab }) => void,
): {
  toast: Toast;
  show: (message: string, error: boolean, title?: string) => void;
  showUndo: (message: string, durationMs: number, undo: () => void, detail?: string) => void;
} {
  const machineId = machine.id;
  const openMachineLink = useOpenMachineLink();
  const handoffs = useRef(0);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [toast, setToast] = useState<Toast>(null);
  const counter = useRef(0);
  // The Workers sheet's rows as they are now, for a worker on another computer (read when it is asked
  // to open one, not a dependency of the listener below).
  const workerRows = useRef<unknown>(null);
  workerRows.current = obj(chat.state?.document?.coordinatorThreadsPanel)?.rows ?? null;
  const show = useCallback((message: string, error: boolean, title?: string, kind?: ToastKind) => {
    counter.current += 1;
    setToast({
      id: counter.current,
      message,
      error,
      ...(title !== undefined ? { title } : {}),
      ...(kind !== undefined ? { kind } : {}),
    });
  }, []);
  // The Inbox's Undo toast (WorkCards.tsx `onUndoToast`): what was marked, with Undo, and what stayed (`detail`).
  const showUndo = useCallback((message: string, durationMs: number, undo: () => void, detail = '') => {
    counter.current += 1;
    setToast({
      id: counter.current,
      ...(detail.length > 0 ? { title: message, message: detail } : { message }),
      error: false,
      durationMs,
      action: { label: 'Undo', onPress: undo },
    });
  }, []);
  useEffect(
    () =>
      chat.onViewRequest((request: ChatViewRequest) => {
        switch (request.kind) {
          case 'copy':
            void Clipboard.setStringAsync(request.text);
            show('Copied', false);
            return;
          case 'toast':
            if (request.action !== undefined) {
              counter.current += 1;
              setToast({
                id: counter.current,
                message: request.message,
                error: request.level === 'error',
                ...(toastKindOfLevel(request.level) !== undefined ? { kind: toastKindOfLevel(request.level) } : {}),
                ...(request.title !== undefined ? { title: request.title } : {}),
                action: request.action,
                ...(request.durationMs !== undefined ? { durationMs: request.durationMs } : {}),
              });
              return;
            }
            {
              const notice = extensionNotice(request.message);
              show(notice.message, request.level === 'error', request.title ?? notice.title, toastKindOfLevel(request.level));
            }
            return;
          case 'open':
            if (request.target.kind === 'url') {
              // A page card's Open (or a link to a published page) opens the chat's page sheet.
              const page = visualPageAddress(request.target.url);
              if (page !== null) {
                onOpenPage(page);
                return;
              }
              // An address the session printed is the computer's (`webPreview/machineLinks.ts`).
              openMachineLink(machineId, request.target.url, { projectId, notify: show });
            } else {
              // A relative path is the session project's; `openComputerFile` picks where it opens.
              const projectPath = projectPathFor(machineId, projectId);
              const path = remotePathForChatFile(request.target.path, projectPath);
              if (path === null) {
                void Clipboard.setStringAsync(request.target.path);
                show(DocsCopy.pathCopiedNote(request.target.path), false, DocsCopy.cantPreview);
                return;
              }
              openComputerFile(navigation, machineId, path, { projectId, notify: show, openPage: onOpenPage });
            }
            return;
          case 'markdownSaved':
            void Clipboard.setStringAsync(request.path);
            show('Saved to Markdown', false);
            return;
          case 'hostAction': {
            if (request.action === 'workReplyFailed') {
              const failedText = (request.params as { text?: unknown } | null)?.text;
              if (typeof failedText === 'string' && failedText.length > 0) {
                keepReplyDraft({ machine, projectId, sessionId }, SESSION_REPLY_ROW, failedText);
              }
              return;
            }
            if (request.action === 'terminalView') onSwitchToTerminal();
            else if (request.action === 'switchToTerminal') onCoreSwitchToTerminal();
            // A page's Export (gx-chat-core `questions/page_export.rs`): shared on the iPhone, saved on Android.
            else if (request.action === 'pageExported') {
              const page = readExportedPage(request.params);
              if (page !== null)
                void shareExportedPage(page).then(
                  (done) => {
                    if (done !== null) show(done, false, 'Page exported');
                  },
                  (failure: unknown) =>
                    show(
                      failure instanceof Error ? failure.message : String(failure),
                      true,
                      'Could not export the page',
                    ),
                );
            }
            // Copy Report's last step (gx-chat-core `extras/report.rs`): Send Bug / Feedback with its agent switch on.
            // The "GBot added" card's Open settings (gx-chat-core `gbot_cards.rs`): the bot is on this chat's computer.
            else if (request.action === 'openGbotSettings') {
              const botId = (request.params as { botId?: unknown } | null)?.botId;
              if (typeof botId === 'string' && botId.length > 0) onOpenGbotSettings({ botId });
            } else if (request.action === 'editGbotRoutine') {
              // The phone has no Automate view: Edit opens the GBot's Routines (gx-chat-core `routine_cards.rs`).
              const botId = (request.params as { botId?: unknown } | null)?.botId;
              if (typeof botId === 'string' && botId.length > 0) onOpenGbotSettings({ botId, tab: 'routines' });
            } else if (request.action === 'sendFeedback')
              navigation.navigate('Feedback', { machineId, collectWithAgent: true });
            else if (request.action === 'selectForkBranch') {
              void openForkBranch(machine, request.params).catch(() =>
                show(
                  'Open it from your chat list.',
                  true,
                  "Couldn't open that branch",
                ),
              );
            } else if (
              request.action === 'openAgentSession' &&
              typeof (request.params as { machineId?: unknown } | null)?.machineId === 'string'
            ) {
              // A Cloud Box start finished: its chat now runs on the box (`cloudbox:<boxId>`) and opens there.
              const opened = request.params as { machineId: string; projectId?: unknown; sessionId?: unknown };
              // The draft's own title (its first message) until the box's session reports its own.
              const draftTitle =
                useInventoryStore
                  .getState()
                  .inventoriesByMachineId[machineId]?.summary?.sessions.find(
                    (session) => session.sessionId === sessionId,
                  )?.title ?? 'Cloud Box';
              void openStartedBoxChat(
                machineId,
                opened.machineId,
                typeof opened.sessionId === 'string' ? opened.sessionId : '',
                typeof opened.projectId === 'string' ? opened.projectId : '',
                draftTitle,
                (params) => navigation.navigate('Terminal', params),
              ).then((done) => {
                if (!done)
                  show('The chat now runs on its cloud box. Open it from your chat list.', false, 'Cloud box ready');
              });
            } else if (
              request.action === 'openSettingsPage' &&
              pageOf(request.params) === 'agents' &&
              searchOf(request.params).length > 0
            ) {
              // The compact card's Settings (the row that says when it asks) and an automatic compaction's
              // Open this setting: the row the core names, on this chat's computer.
              pickSettingsComputer(machineId);
              navigation.navigate('SettingsPage', compactionPlace(searchOf(request.params)));
            } else if (request.action === 'openSettingsPage' && pageOf(request.params) === 'agents') {
              // The model picker's "+": this computer's Agent CLIs, where agents are installed.
              navigation.navigate('MachineSection', { machineId, section: 'tools' });
            } else if (request.action === 'openSettingsPage' && pageOf(request.params) === 'connectors') {
              // The Session details panel's Connectors Manage: Settings › Connectors at this chat's computer.
              pickConnectorsComputer(machineId);
              navigation.navigate('SettingsPage', { page: 'connectors' });
            } else if (request.action === 'openSettingsPage' && pageOf(request.params) === 'extensions') {
              // Quick Compact's switch is on the computer; the row's own ⋯ turns it off from here.
              show('Open Settings › Extensions in Ghostex on your computer.', false, 'Quick Compact');
            } else if (request.action === 'openSettingsPage') {
              // Connecting a provider and managing snapshots stay on the computer (D7).
              show('Open Settings › Cloud Boxes in Ghostex on your computer.', false, 'Cloud Boxes');
            } else if (request.action === 'openAgentsHubSkill') {
              // A skill in the Session details sheet opens at its SKILL.md, as the phone opens any other document
              // of the computer (an older computer has no Agents Hub to show it in); one without a file opens its
              // page in Settings › Agents Hub.
              const params = request.params as { path?: unknown; name?: unknown } | null;
              const path = params?.path;
              if (typeof path === 'string' && path.length > 0) {
                openComputerFile(navigation, machineId, path, { projectId, notify: show, openPage: onOpenPage });
              } else {
                const name = typeof params?.name === 'string' ? params.name : '';
                openAgentsHubAt(machineId, agentsHubProjectPath(machineId, projectId), name);
                navigation.navigate('SettingsPage', { page: 'agentsHub' });
              }
            } else if (request.action === 'reviewChanges') {
              // The Session details sheet's Changes: the phone's Changes view of this project, which
              // lists the changed files and opens each one's diff.
              const project = useInventoryStore
                .getState()
                .inventoriesByMachineId[machineId]?.summary?.projects.find((entry) => entry.projectId === projectId);
              if (projectId.length > 0) {
                navigation.navigate('Changes', { machineId, projectId, projectName: project?.name ?? '' });
              }
            } else if (request.action === 'openAgentSession') {
              // An agent message card's Go to session, or a mention.
              openNamedSession(machine, request.params, show);
            } else if (request.action === 'openProject') {
              if (showNamedProject(request.params)) navigation.navigate('Sessions');
              else show("It's on a computer this phone isn't connected to.", true, "Couldn't open that project");
            } else if (request.action === 'openCoordinatorThread') {
              // A worker on another computer (`serverId`) cannot be opened from here: say where it runs
              // (cards/remoteWorker.ts). The sheet's row says so before asking; this covers any other way in.
              const elsewhere = remoteWorkerOfAction(request.params, workerRows.current);
              if (elsewhere !== null) {
                const notice = remoteWorkerNotice(elsewhere);
                show(notice.message, false, notice.title);
                return;
              }
              // A coordinator's thread opens like a fork branch, as its tab. gxserver already resumed it when it was
              // closed (`openCoordinatorThread`), so the action carries no lifecycleState and nothing is woken here.
              void openForkBranch(machine, request.params).catch(() =>
                show(
                  'Open it from your chat list.',
                  true,
                  "Couldn't open that worker",
                ),
              );
            } else if (request.action === 'openSideChat') {
              // A side chat (gx-chat-core `extras/side_chats.rs`) opens as its own chat tab, like a worker.
              void openForkBranch(machine, request.params).catch(() =>
                show('The side chat could not be opened. Try again.', true, 'Could not open that side chat'),
              );
            } else if (request.action === 'sideChatDeleted') {
              // A deleted side chat's tab goes; deleted from its own chat, its main session's chat comes back.
              const params = (
                typeof request.params === 'object' && request.params !== null ? request.params : {}
              ) as Record<string, unknown>;
              const deleted = typeof params.sessionId === 'string' ? params.sessionId : '';
              const parent = typeof params.parentSessionId === 'string' ? params.parentSessionId : '';
              const leave =
                deleted === sessionId && parent.length > 0
                  ? openForkBranch(machine, { projectId, sessionId: parent }).catch(() => undefined)
                  : Promise.resolve();
              void leave.then(() => {
                if (deleted.length > 0) void useTerminalStore.getState().closeWarmSessionFor(machineId, deleted);
              });
            } else if (request.action === 'runInTerminal' || request.action === 'pasteInTerminal') {
              // A command in a reply: the project's Commands panel terminal on the computer (or a new
              // terminal in this session's folder) runs it (or, for Paste, only types it), opened as
              // its tab so the user can answer what it asks (`ghostex run-in-terminal`).
              const params = (
                typeof request.params === 'object' && request.params !== null ? request.params : {}
              ) as Record<string, unknown>;
              const command = typeof params.command === 'string' ? params.command : '';
              if (command.trim().length === 0) return;
              const paste = request.action === 'pasteInTerminal';
              void runCommandInTerminal(machine, projectId, sessionId, command, paste).catch((error: unknown) =>
                show(
                  error instanceof Error && /unknown command|run-in-terminal/i.test(error.message)
                    ? 'Update Ghostex on the computer to run commands from the chat.'
                    : 'The terminal could not be started. Try again.',
                  true,
                  'Could not run the command',
                ),
              );
            } else if (request.action === 'handoffToModel' || request.action === 'changeChiefAgent') {
              const params = (
                typeof request.params === 'object' && request.params !== null ? request.params : {}
              ) as Record<string, unknown>;
              const text = (key: string): string =>
                typeof params[key] === 'string' ? (params[key] as string).trim() : '';
              if (text('provider').length === 0 || text('model').length === 0) return;
              const pick = { provider: text('provider'), model: text('model'), effort: text('effort') };
              if (request.action === 'changeChiefAgent') {
                onChangeChiefAgent(pick);
                return;
              }
              // Only from a computer that can't switch the chat in place (gx-chat-core `hands_off`).
              handoffs.current += 1;
              onHandoff({ id: handoffs.current, target: pick });
            } else if (request.action === 'moveChat') {
              // The where pill's project or computer list (chatMove.ts). The core says why when it did not go.
              const go = chatMoveRequest(request.params);
              if (go === null) return;
              void moveChat(machine, { projectId, sessionId }, go).then(
                () => chat.dispatch({ type: 'wherePill', do: 'moved' } as unknown as UserAction),
                (error: unknown) =>
                  chat.dispatch({
                    type: 'wherePill',
                    do: 'moveStopped',
                    code: error instanceof ChatMoveStopped ? error.code : '',
                    message: error instanceof Error ? error.message : '',
                    question: error instanceof ChatMoveStopped ? error.question : null,
                  } as unknown as UserAction),
              );
            }
            return;
          }
          case 'focusComposer':
            return;
        }
      }),
    [
      chat.onViewRequest,
      machine,
      machineId,
      navigation,
      onChangeChiefAgent,
      onHandoff,
      onOpenGbotSettings,
      onOpenPage,
      onCoreSwitchToTerminal,
      onSwitchToTerminal,
      openMachineLink,
      projectId,
      sessionId,
      show,
    ], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return { toast, show, showUndo };
}

/** How long a sheet waits on iOS for the sheet it was opened from to finish going away. */
const SHEET_OPEN_DELAY_MS = 450;

/** A GBot's name on a computer, from the sessions list it last read; "GBot" until it has one. */
function gbotNameOn(machineId: string, botId: string): string {
  return (
    useInventoryStore
      .getState()
      .inventoriesByMachineId[machineId]?.summary?.projects.find((project) => project.gbotsBot?.id === botId)?.gbotsBot
      ?.name ?? 'GBot'
  );
}

/** The project's folder on the machine, which a relative chat file path is under. */
/** The `page` a host action names (`openSettingsPage`), or ''. */
function pageOf(params: unknown): string {
  const page = (params as { page?: unknown } | null)?.page;
  return typeof page === 'string' ? page : '';
}

/** The settings row a host action names (`openSettingsPage`), or ''. */
function searchOf(params: unknown): string {
  const search = (params as { search?: unknown } | null)?.search;
  return typeof search === 'string' ? search : '';
}

function projectPathFor(machineId: string, projectId: string): string {
  return (
    useInventoryStore
      .getState()
      .inventoriesByMachineId[machineId]?.summary?.projects.find((project) => project.projectId === projectId)?.path ??
    ''
  );
}

/**
 * What the transcript menu's rows do on the phone (desktop's `handle_action` and the app shell's
 * `openLink` / `openFile` / `locateFile`). Rows the phone cannot perform are left out: Open in
 * Code (the phone has no code editor), Open File/Folder Location (the file is on the computer), and
 * Open in Files or Open Image for a file the phone cannot open (`phoneOpensFile`).
 */
function useTranscriptMenuHost(
  machineId: string,
  projectId: string,
  sessionId: string,
  show: (message: string, error: boolean, title?: string) => void,
): TranscriptMenuHost {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const openMachineLink = useOpenMachineLink();
  return useMemo<TranscriptMenuHost>(() => {
    const filePath = (command: MenuRow): string | null => {
      const path =
        typeof command.path === 'string'
          ? remotePathForChatFile(command.path, projectPathFor(machineId, projectId))
          : null;
      return path !== null && phoneOpensFile(path) ? path : null;
    };
    // A computer that hands out browser links (`browserLink`); an older one keeps today's menu.
    const browserLinks = (): boolean => {
      const machine = useMachinesStore.getState().machines.find((candidate) => candidate.id === machineId);
      return machine !== undefined && chatMachineLink(machine).capabilities()?.includes('browserLinks') === true;
    };
    return {
      serves: (command) => {
        const type = command.type;
        if (type === 'copyText') return true;
        if (type !== 'host') return false;
        if (command.action === 'openLink') return typeof command.url === 'string';
        // Open in Browser (`openComputerFileInBrowser`): the Embedded row, relabelled in
        // TranscriptMenu.tsx; the External row has no phone browser that reaches the computer.
        if (command.action === 'openInBrowser')
          return (
            command.external !== true &&
            typeof command.path === 'string' &&
            projectId.length > 0 &&
            sessionId.length > 0 &&
            browserLinks()
          );
        // "Open in Files", and "Open Image" (no `view`: the host picks where a picture opens).
        if (command.action === 'openFile')
          return (command.view === 'docs' || command.view === undefined) && filePath(command) !== null;
        return false;
      },
      perform: (command) => {
        if (command.type === 'copyText') {
          void Clipboard.setStringAsync(typeof command.text === 'string' ? command.text : '');
          show('Copied', false);
          return;
        }
        if (command.action === 'openLink' && typeof command.url === 'string') {
          const url = command.url;
          if (openChatLink(url)) return;
          const link = classifyMachineLink(url);
          /*
           * An address on the computer opens in the Web preview whichever browser was asked for:
           * the phone's own browser cannot reach the computer's loopback.
           */
          if (link.kind !== 'web') {
            openMachineLink(machineId, url, { projectId, notify: show });
            return;
          }
          if (command.external === true) {
            void Linking.openURL(url).catch(() => undefined);
            return;
          }
          navigation.navigate('WebPreview', { machineId, url });
          return;
        }
        if (command.action === 'openFile') {
          const path = filePath(command);
          if (path !== null) openComputerFile(navigation, machineId, path, { projectId, notify: show });
          return;
        }
        if (command.action === 'openInBrowser' && typeof command.path === 'string') {
          openComputerFileInBrowser(navigation, machineId, command.path, { projectId, sessionId, notify: show });
        }
      },
    };
  }, [machineId, navigation, openMachineLink, projectId, sessionId, show]);
}

/** The transcript strip the composer leaves in view when its field has to give up lines. */
const TRANSCRIPT_KEPT_IN_VIEW = 48;

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  transcript: { flex: 1, minHeight: 0 },
  error: { paddingHorizontal: 16, paddingVertical: 12 },
  preloading: { position: 'absolute', top: -2, left: -2, width: 1, height: 1, opacity: 0 },
  /** A warm chat out of sight keeps its size, so its rows and its scroll position stay laid out (`WarmChats.tsx`). */
  parked: { opacity: 0 },
  dropHighlight: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 6,
    bottom: 6,
    borderWidth: 2,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropLabel: {
    fontSize: 14,
    fontWeight: '500',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    overflow: 'hidden',
  },
});
