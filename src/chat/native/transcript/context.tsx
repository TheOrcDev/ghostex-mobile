/**
 * What every transcript row reads besides its own item.
 *
 * `NativeChatUiProvider` (mounted once per chat screen) owns the drawing state that outlives one
 * list: open rows, the row-detail demand and the loaded-image requests. The subagent viewer's rows
 * share all of it with the main transcript, as desktop's one `NativeChatView` does. The image
 * viewer and the table preview are `NativeChatOverlays`' (`../cards/overlayStore.ts`).
 */

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, type ReactNode } from 'react';

import type { RustChat } from '../../rust/useRustChat';
import { ChatShownContext } from '../chatShown';
import type { ChatDocument, ChatLook, Json } from '../../rust/document';
import { arr, obj, str, type JsonRecord } from './json';
import { OPEN_STATUSES } from '../cards/questionAge';
import { relayedByReport } from '../cards/relayedApprovals';
import { withoutHeldCards } from './quietLines';
import { workCardIndex, type WorkCardIndex } from '../cards/WorkCards';
import { openChatImageViewer, type openChatDiagramPreview, type openChatTablePreview } from '../cards/overlayStore';
import { dictationInserted, DictationTargets } from '../composer/dictationTarget';
import { DisclosureStore, RowDetailDemand } from './state';
import { currentTranscriptTheme, type TranscriptTheme } from './theme';

/** A picture as the document projects it (`transport`, `path`, `url`, `label`, `alt`). */
export type ChatImageSource = JsonRecord;

export type NativeChatUi = {
  disclosures: DisclosureStore;
  demand: RowDetailDemand;
  /** The question form boxes this chat's Dictate can type into (`composer/dictationTarget.ts`). */
  dictationTargets: DictationTargets;
  /** Asks the core for a machine image's bytes once (`loadImage`); the answer lands in `state.images`. */
  requestImage(path: string): void;
  /**
   * Lays out one ```visual block at `width` through the core (`renderVisual`): its scene as SVG with
   * tooltip regions, a page card, or an error; null when the core could not answer.
   */
  renderVisual(source: string, width: number, theme: JsonRecord, progress?: number): JsonRecord | null;
  /** The same layout, awaited: the core answers a moment later (draw-in frames). */
  renderVisualAsync(source: string, width: number, theme: JsonRecord, progress?: number): Promise<JsonRecord | null>;
  /**
   * Opens the image viewer on a picture the transcript shows, with every picture the transcript
   * shows to step through (the core's `transcriptPictures`, CDXC:SessionChat 2026-10-24 in
   * gx-chat-core `transcript/pictures.rs`); `fallback` is the list it opens on when the core cannot answer.
   */
  openPicture(image: ChatImageSource, fallback: readonly ChatImageSource[], index: number): void;
  /**
   * An MCP app's logo for a tool-call card (the core's `toolAppLogo`, gx-chat-core
   * `transcript/tool_apps.rs`), as SVG text; null until the core answers or for an unknown app.
   */
  toolAppLogo(key: string): string | null;
  /**
   * Where a `ghostex-issue:<n>` link goes: the project's GitHub issues address, its number
   * appended (the document's `issueLinkBase`); null without a GitHub remote, whose links stay text.
   */
  issueLinkBase: string | null;
  /**
   * The phone's id of the computer this chat runs on, which a session pill compares a session's
   * computer with (`mentionedSession.ts`); null while the chat has no target.
   */
  homeMachineId: string | null;
  /**
   * The chat's own session ID (`G9jt7`), for the references the phone writes itself: a question's
   * Copy reference names it (`question:G9jt7.Q4933`, gx-chat-core `item_references.rs`). '' outside a chat.
   */
  sessionId: string;
  /**
   * The chat's own project ID; with `homeMachineId` and `sessionId` it names this chat's session (where a question
   * Reply goes). '' outside a chat.
   */
  projectId: string;
  /**
   * This mounted chat screen, apart from any other screen of the same session: the app can hold two Terminal routes
   * of one session (a notification opened over Accounts). A question Reply belongs to the screen that opened it. ''
   * outside a chat.
   */
  instanceId: string;
};

const UiContext = createContext<NativeChatUi | null>(null);
/**
 * Whether the reader sees this chat: its screen is focused, it is not parked (`WarmChats.tsx`) and it is visible. Only
 * then does it show a question's Reply sheet (`QuestionReply.tsx`). Its own context, so a chat that parks or comes back
 * redraws only what reads it, not every row that reads `NativeChatUi`.
 */
const InViewContext = createContext(false);

export function NativeChatUiProvider({
  chat,
  shown = true,
  sessionId = '',
  projectId = '',
  inView = shown,
  children,
}: {
  chat: RustChat;
  /** The chat's own session ID (`NativeChatUi.sessionId`). */
  sessionId?: string;
  /** The chat's own project ID (`NativeChatUi.projectId`). */
  projectId?: string;
  /** Whether the chat is on screen; its views that animate forever stop while it is not (`chatShown.ts`). */
  shown?: boolean;
  /** Whether the reader sees the chat (`useChatInView`); `shown` when not given. */
  inView?: boolean;
  children: ReactNode;
}) {
  const disclosures = useMemo(() => new DisclosureStore(), []);
  const instanceId = useId();
  const dictationTargets = useMemo(() => new DictationTargets(), []);
  const dispatchRef = useRef(chat.dispatch);
  dispatchRef.current = chat.dispatch;
  const queryAsyncRef = useRef(chat.queryAsync);
  queryAsyncRef.current = chat.queryAsync;
  const demand = useMemo(() => new RowDetailDemand((action) => dispatchRef.current(action)), []);
  useEffect(() => () => demand.dispose(), [demand]);
  // A new core (the host changed) has forgotten which rows are open and which images it read.
  const requested = useRef(new Set<string>());
  useMemo(() => {
    disclosures.resetAnswerMigration();
    requested.current = new Set();
  }, [chat.dispatch, disclosures]);
  useEffect(() => {
    demand.reset();
  }, [chat.dispatch, demand]);
  useMemo(() => {
    disclosures.reconcilePageAnswers(chat.state?.items);
  }, [disclosures, chat.state?.items]);
  useEffect(() => {
    disclosures.flushAnswerMigrationNotifications();
  }, [disclosures, chat.state?.items]);
  const requestImage = useCallback((path: string) => {
    if (path.length === 0 || requested.current.has(path)) return;
    requested.current.add(path);
    dispatchRef.current({ type: 'loadImage', path });
  }, []);
  // Keyed on `chat.query`, which changes when a late core answer arrives, so a chart drawn before
  // its layout came back draws again.
  const { query } = chat;
  const renderVisual = useCallback(
    (source: string, width: number, theme: JsonRecord, progress?: number): JsonRecord | null =>
      obj(
        query(
          'renderVisual',
          progress === undefined ? [source, width, theme, 'System'] : [source, width, theme, 'System', progress],
        ),
      ),
    [query],
  );
  const renderVisualAsync = useCallback(
    async (source: string, width: number, theme: JsonRecord, progress?: number): Promise<JsonRecord | null> =>
      obj(
        await queryAsyncRef.current(
          'renderVisual',
          progress === undefined ? [source, width, theme, 'System'] : [source, width, theme, 'System', progress],
        ),
      ),
    [],
  );
  const toolAppLogo = useCallback(
    (key: string): string | null => {
      const svg = query('toolAppLogo', [key]);
      return typeof svg === 'string' ? svg : null;
    },
    [query],
  );
  const openPicture = useCallback((image: ChatImageSource, fallback: readonly ChatImageSource[], index: number) => {
    void queryAsyncRef
      .current('transcriptPictures', [image])
      .catch(() => null)
      .then((answer) => {
        const gallery = obj(answer);
        const images = arr(gallery?.images)
          .map((entry) => obj(entry))
          .filter((entry): entry is ChatImageSource => entry !== null);
        const at = typeof gallery?.index === 'number' ? gallery.index : -1;
        if (images.length > 0 && at >= 0) openChatImageViewer(images, at);
        else openChatImageViewer(fallback, index);
      });
  }, []);
  const issueLinkBase = chat.state?.document?.issueLinkBase ?? null;
  const homeMachineId = chat.machine?.id ?? null;
  const value = useMemo<NativeChatUi>(
    () => ({
      issueLinkBase,
      homeMachineId,
      sessionId,
      projectId,
      instanceId,
      disclosures,
      demand,
      dictationTargets,
      requestImage,
      renderVisual,
      renderVisualAsync,
      openPicture,
      toolAppLogo,
    }),
    [
      demand,
      dictationTargets,
      disclosures,
      homeMachineId,
      issueLinkBase,
      requestImage,
      sessionId,
      projectId,
      instanceId,
      renderVisual,
      renderVisualAsync,
      openPicture,
      toolAppLogo,
    ],
  );
  return (
    <UiContext.Provider value={value}>
      <ChatShownContext.Provider value={shown}>
        <InViewContext.Provider value={inView}>
          {/* For the pictures of the cards and sheets beside the transcript (an answer's tiles). */}
          <ChatImagesProvider value={chat.state?.images ?? NO_IMAGES}>{children}</ChatImagesProvider>
        </InViewContext.Provider>
      </ChatShownContext.Provider>
    </UiContext.Provider>
  );
}

/**
 * Shows the chat's question form boxes what the core says their drafts hold after a dictation
 * (`dictationInserted`), whether or not the chat box, whose microphone asked, is on screen. Drawn
 * once by `NativeChatScreen`, inside its `NativeChatUiProvider`.
 */
export function DictatedFormBoxes({ chat }: { chat: RustChat }): null {
  const { dictationTargets } = useNativeChatUi();
  const { onViewRequest } = chat;
  useEffect(
    () =>
      onViewRequest((request) => {
        if (request.kind !== 'hostAction' || request.action !== 'dictationInserted') return;
        const result = dictationInserted(request.params);
        if (result !== null) dictationTargets.inserted(result);
      }),
    [onViewRequest, dictationTargets],
  );
  return null;
}

/** The chat screen's shared drawing state, or null outside `NativeChatScreen` (Markdown in a card). */
export function useOptionalNativeChatUi(): NativeChatUi | null {
  return useContext(UiContext);
}

/** Whether the reader sees this chat (`InViewContext`); false outside a chat screen. */
export function useChatInView(): boolean {
  return useContext(InViewContext);
}

/** The computer this chat runs on (`NativeChatUi.homeMachineId`), or null outside a chat screen. */
export function useHomeMachineId(): string | null {
  return useContext(UiContext)?.homeMachineId ?? null;
}

/** The chat's own session ID (`NativeChatUi.sessionId`), or '' outside a chat screen. */
export function useChatSessionId(): string {
  return useContext(UiContext)?.sessionId ?? '';
}

/** The chat's `issueLinkBase`, or null outside a chat screen (a sheet drawn on its own). */
export function useIssueLinkBase(): string | null {
  return useContext(UiContext)?.issueLinkBase ?? null;
}

const noopDispatch: RustChat['dispatch'] = () => undefined;

let warnedMissingNativeChatUi = false;
let fallbackNativeChatUi: NativeChatUi | null = null;

function getFallbackNativeChatUi(): NativeChatUi {
  if (fallbackNativeChatUi === null) {
    fallbackNativeChatUi = {
      disclosures: new DisclosureStore(),
      demand: new RowDetailDemand(noopDispatch),
      dictationTargets: new DictationTargets(),
      requestImage: () => undefined,
      renderVisual: () => null,
      renderVisualAsync: async () => null,
      openPicture: (_image, fallback, index) => {
        if (fallback.length > 0) openChatImageViewer(fallback, index);
      },
      toolAppLogo: () => null,
      issueLinkBase: null,
      homeMachineId: null,
      sessionId: '',
      projectId: '',
      instanceId: '',
    };
  }
  return fallbackNativeChatUi;
}

/** The chat screen's shared drawing state, or a safe no-op fallback outside `NativeChatUiProvider`. */
export function useNativeChatUi(): NativeChatUi {
  const value = useContext(UiContext);
  if (value !== null) return value;
  if (typeof __DEV__ !== 'undefined' && __DEV__ && !warnedMissingNativeChatUi) {
    warnedMissingNativeChatUi = true;
    console.warn('useNativeChatUi called outside NativeChatUiProvider; using fallback UI state');
  }
  return getFallbackNativeChatUi();
}

/**
 * Wraps any action dispatcher so cancelling a queued prompt (via Remove buttons, long-press
 * actions, or the queue strip) records its promptId before its card leaves the list.
 */
export function useDispatchWithAnswerCancel(dispatch: RustChat['dispatch']): RustChat['dispatch'] {
  const ui = useOptionalNativeChatUi();
  return useCallback<RustChat['dispatch']>(
    (action) => {
      if (action.type === 'removeQueue' && action.promptId.length > 0) {
        ui?.disclosures.noteCancelledPrompt(action.promptId);
      }
      dispatch(action);
    },
    [dispatch, ui],
  );
}

/** How one list draws (`ChatAppearance` plus the list it belongs to). */
export type TranscriptEnv = {
  /** The chat's `dispatch`, stable per chat (the `RustChat` object itself changes every frame). */
  dispatch: RustChat['dispatch'];
  theme: TranscriptTheme;
  /**
   * The Normal look (Normal or Summary view, `viewLevel`): tool runs and a message's file edits
   * fold behind a count, and tool rows hide their command preview (desktop `ChatAppearance::simple`).
   */
  simple: boolean;
  /**
   * Live page cards start folded to a single compact row: on in Summary view
   * (`collapsePageCards`, desktop `ChatAppearance::collapse_page_cards`).
   */
  collapsePageCards?: boolean;
  /**
   * The folds under each agent message (its tool calls, a thought's tools, a finished turn's
   * "Worked" log) start open: in Detailed view (desktop
   * `ChatAppearance::work_open`, CDXC:SessionChat 2026-10-14 DECISION).
   */
  workOpen: boolean;
  /** The session is working: a call still running sweeps its shimmer (desktop `snapshot["working"]`). */
  working?: boolean;
  /** Tool call lines (`chatToolCallLines`): a tool card draws as one quiet line with its calls as rows under it (desktop `ChatAppearance::tool_lines`). */
  toolLines?: boolean;
  /** File edit previews: file cards show their first lines without a tap. */
  filePreviews: boolean;
  /** Grey thinking (`sessionChatMutedThinking`): thinking muted, replies in the foreground (desktop `ChatAppearance::thinking_lane`). */
  mutedThinking: boolean;
  /** This session's own transcript (not the subagent viewer): only it offers rewind. */
  main: boolean;
  /** Uploads files and answers their paths, for images pasted into a question form's boxes. */
  uploadFiles?: RustChat['uploadFiles'];
  /** The core's pure helpers, for the reference a pasted image writes into a form's box. */
  queryAsync?: RustChat['queryAsync'];
  /** Where a table's and a diagram's larger view open when no chat draws them (`MarkdownBox`); else the chat's own. */
  previews?: TranscriptPreviews;
};

export type TranscriptPreviews = {
  openTable: typeof openChatTablePreview;
  openDiagram: typeof openChatDiagramPreview;
};

/**
 * The screen's Fork from here (a prompt's or a reply's menu row): a new session of the same agent whose conversation
 * ends at that message, or `null` where the screen cannot fork.
 */
const ForkFromMessageContext = createContext<((messageId: string) => void) | null>(null);
export const ForkFromMessageProvider = ForkFromMessageContext.Provider;

export function useForkFromMessage(): ((messageId: string) => void) | null {
  return useContext(ForkFromMessageContext);
}

/**
 * The screen's way to open Settings > Autopilot (the Autopilot card's "Open Autopilot log"), or `null` where the
 * screen has no Settings to open.
 */
const OpenAutopilotSettingsContext = createContext<(() => void) | null>(null);
export const OpenAutopilotSettingsProvider = OpenAutopilotSettingsContext.Provider;

export function useOpenAutopilotSettings(): (() => void) | null {
  return useContext(OpenAutopilotSettingsContext);
}

const EnvContext = createContext<TranscriptEnv | null>(null);
export const TranscriptEnvProvider = EnvContext.Provider;

let warnedMissingTranscriptEnv = false;
const fallbackTranscriptEnvs = new WeakMap<TranscriptTheme, TranscriptEnv>();

function getFallbackTranscriptEnv(): TranscriptEnv {
  const theme = currentTranscriptTheme();
  let env = fallbackTranscriptEnvs.get(theme);
  if (env === undefined) {
    env = {
      dispatch: noopDispatch,
      theme,
      simple: false,
      workOpen: false,
      filePreviews: false,
      mutedThinking: false,
      main: false,
    };
    fallbackTranscriptEnvs.set(theme, env);
  }
  return env;
}

/** The transcript's drawing env, or a safe fallback (current theme, no-op dispatch) outside a transcript. */
export function useTranscriptEnv(): TranscriptEnv {
  const value = useContext(EnvContext);
  if (value !== null) return value;
  if (typeof __DEV__ !== 'undefined' && __DEV__ && !warnedMissingTranscriptEnv) {
    warnedMissingTranscriptEnv = true;
    console.warn('useTranscriptEnv called outside a transcript; using fallback env');
  }
  return getFallbackTranscriptEnv();
}

export type UnsendingMessage = NonNullable<ChatDocument['unsending']>[number];

/** The document fields rows read, gathered once per document so rows compare cheaply. */
export type TranscriptFlags = {
  finalIds: ReadonlySet<string>;
  /** Pages whose answers arrived, so their cards read Answered (desktop `visual.rs`). */
  answeredPages: ReadonlySet<string>;
  /** Forms and pages whose answers card sits right under them, so they draw nothing (Q2995). */
  answersBelow: ReadonlySet<string>;
  /** When each answered page was answered, by page id, for the words left of its Answered chip. */
  pageAnsweredAt: Readonly<Record<string, { label: string; title: string }>>;
  /** Where the reader's answer is (`pageAnswer`): the card's menu offers to take it back or put it back. */
  pageAnswer: Readonly<Record<string, 'sent' | 'takenBack'>>;
  pageSentAt: Readonly<Record<string, { label: string; title: string }>>;
  /** Question pages whose questions were withdrawn, some or all (desktop `page_card.rs`). */
  withdrawnPages: {
    [pageId: string]: {
      tags: string[];
      total: number;
      replaced?: boolean;
      replacedBy?: { id?: string; title?: string; url?: string };
      withdrawnByUser?: boolean;
      retired?: boolean;
      updating?: boolean;
      updatingTarget?: string;
    };
  };
  /** How many open questions each Live page still asks, by page id (desktop `page_card.rs`). */
  pageOpenQuestions: { [pageId: string]: number };
  /** Question pages and forms still unanswered, which offer For later (gx-chat-core `questions/later.rs`). */
  unansweredQuestions: ReadonlySet<string>;
  /** Question pages and forms put off For later, which offer Back to unanswered. */
  laterQuestions: ReadonlySet<string>;
  /** The pages the reader starred (`starredPages`): their cards' ⋯ offers Unstar. */
  starredPages: ReadonlySet<string>;
  /** Question pages and forms the reader removed without answering: their cards read Canceled. */
  canceledQuestions: ReadonlySet<string>;
  savedPrompts: { [messageId: string]: Json };
  rewindAvailable: boolean;
  rewindEnabled: boolean;
  /** The agent's conversation can be cut at a message (Fork from here; core `agent_supports_fork_from_message`). */
  forkFromMessageAvailable: boolean;
  /** The host can stash (Save prompt on a user row). */
  canSavePrompt: boolean;
  /** The queue's Edit and Delete, which a user row still waiting for the agent offers too. */
  canEditQueued: boolean;
  canRemoveQueued: boolean;
  /** The failed row whose card is showing, so its own line only says it was not sent. */
  sendFailureCardPromptId: string | null;
  /** The card under each waiting or failed message, by its delivery's promptId (core `composer/delivery_card.rs`). */
  deliveryCards: { [promptId: string]: Json };
  /** Messages the agent itself queued, which Unsend takes back into the chat box. */
  takeBackIds: ReadonlySet<string>;
  /** The message an Unsend is taking back right now. */
  takeBackBusy: string | null;
  /** Your messages still waiting for their pictures (core `composer/attaching.rs`), by id. */
  attaching: ReadonlyMap<string, { pictures: number; status: boolean }>;
  /** Your messages still waiting out their Unsend (core `composer/unsend.rs`), by id. */
  unsending: ReadonlyMap<string, UnsendingMessage>;
  deferredWork: { [itemId: string]: { loading: boolean; error?: string | null } };
  /** The open API error card (`apiErrorCard`); the row whose id it names draws it, other failed-call rows a quiet line. */
  apiErrorCard: Json;
  /** Handover heading color strength, 0 to 1 (`markedHeadingStrength`; absent is 60%). */
  markedHeadingStrength: number;
  /** Text strength, 0 to 100 (`chatTextStrength`; absent is 0, today's colour). */
  chatTextStrength: number;
  /** Claude Code workflow runs drawn as cards, by Workflow call id (`workflowCards`). */
  workflowCards: { [callId: string]: Json };
  /** What can change on each "GBot added" card, by change id (`gbotCardStates`). */
  gbotCardStates: { [changeId: string]: Json };
  /** Read aloud's reply row shows (`readAloud.available`). */
  readAloudAvailable: boolean;
  /** The reply being read, whose row reads Stop reading (`readAloud.speakingId`). */
  readAloudSpeakingId: string | null;
  /** A coordinator's relayed thread approval cards, by the report row each is drawn under (`anchorId`). */
  relayedApprovals: { [messageId: string]: JsonRecord };
  /** A coordinator's work item cards, by the reply each sits under and by summary-mode turn (`workCards`). */
  workCards: WorkCardIndex;
  /** The question tags work items ask, uppercased (`workAskTags`): a one-click question asking one is not drawn. */
  workAskTags: ReadonlySet<string>;
  /**
   * Every card on the chat's board by ref (`B4`) with its title now (`coordinatorBoard.itemTitles`,
   * gx-chat-core `board_reference`): a board mention reads its label from it and draws dimmed when
   * its ref is not in it. Null on a chat without a board, or a gxserver that sends no index.
   */
  boardItemTitles: { [ref: string]: string } | null;
  /** The chat look (`chatLook`; absent is all Default, today's chat). Every path it opens is gated on a non-Default value. */
  chatLook: ChatLook;
  /** A coordinator's worker thread: messages between agents draw as bubbles (`agentMessageBubbles`, `AgentMessageBubble.tsx`). */
  agentMessageBubbles: boolean;
  /** Show who sent each message: the agent and model a final reply's line names, or null while off (`senderLine.tsx`). */
  replySender: ReplySender | null;
};

/** Every chat look setting at Default: today's chat. */
export const DEFAULT_CHAT_LOOK: ChatLook = {
  messageLayout: 'default',
  userStyle: 'default',
  agentWork: 'default',
  statusInTranscript: false,
  spacing: 'default',
  agentBubble: false,
  senderNames: false,
};

/** The document's chat look; a missing look or an unknown value reads as Default (gx-chat-core `transcript/chat_look.rs`). */
export function chatLookOf(document: ChatDocument | null): ChatLook {
  const look = obj(document?.chatLook);
  if (look === null) return DEFAULT_CHAT_LOOK;
  const userStyle = look.userStyle === 'band' ? 'band' : 'default';
  return {
    // `effective_layout`: Your messages Band draws on the left.
    messageLayout: look.messageLayout === 'left' || userStyle !== 'default' ? 'left' : 'default',
    userStyle,
    agentWork: look.agentWork === 'reduced' || look.agentWork === 'quiet' ? look.agentWork : 'default',
    statusInTranscript: look.statusInTranscript === true,
    spacing: look.spacing === 'compact' ? 'compact' : 'default',
    agentBubble: look.agentBubble === true,
    senderNames: look.senderNames === true,
  };
}

/** Agent work is Reduced or Quiet: the work draws in the quiet style (desktop `ChatAppearance::quiet_style`). */
export function quietStyle(look: ChatLook): boolean {
  return look.agentWork !== 'default';
}

/** Agent work is Quiet: no line before a reply, the work in its footer (`hiddenWork.tsx`, desktop `ChatAppearance::hidden_work`). */
export function hiddenWork(look: ChatLook): boolean {
  return look.agentWork === 'quiet';
}

/** A final reply's sender: the chat's agent as the app writes it, its artwork id and the model the chat is on. */
export type ReplySender = { name: string; icon: string | null; model: string | null };

/** The document's `replySender` plus `optionLabels.modelDisplay` (desktop `sender_line.rs` `reply_sender_line`). */
function replySenderOf(document: ChatDocument): ReplySender | null {
  if (document.chatLook?.senderNames !== true) return null;
  const sender = obj(document.replySender);
  const name = typeof sender?.name === 'string' ? sender.name.trim() : '';
  if (name.length === 0) return null;
  const labels = obj(document.optionLabels);
  const model = [labels?.modelDisplay, labels?.model].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  return { name, icon: typeof sender?.icon === 'string' ? sender.icon : null, model: model?.trim() ?? null };
}

const EMPTY_FLAGS: TranscriptFlags = {
  finalIds: new Set(),
  answeredPages: new Set(),
  answersBelow: new Set(),
  pageAnsweredAt: {},
  pageAnswer: {},
  pageSentAt: {},
  withdrawnPages: {},
  pageOpenQuestions: {},
  unansweredQuestions: new Set(),
  laterQuestions: new Set(),
  starredPages: new Set(),
  canceledQuestions: new Set(),
  savedPrompts: {},
  rewindAvailable: false,
  rewindEnabled: false,
  forkFromMessageAvailable: false,
  canSavePrompt: false,
  canEditQueued: false,
  canRemoveQueued: false,
  sendFailureCardPromptId: null,
  deliveryCards: {},
  takeBackIds: new Set(),
  takeBackBusy: null,
  attaching: new Map(),
  unsending: new Map(),
  deferredWork: {},
  apiErrorCard: null,
  markedHeadingStrength: 0.6,
  chatTextStrength: 0,
  workflowCards: {},
  gbotCardStates: {},
  readAloudAvailable: false,
  readAloudSpeakingId: null,
  relayedApprovals: {},
  workCards: { byAnchor: {}, byTurn: {} },
  workAskTags: new Set(),
  boardItemTitles: null,
  chatLook: DEFAULT_CHAT_LOOK,
  agentMessageBubbles: false,
  replySender: null,
};

const FlagsContext = createContext<TranscriptFlags>(EMPTY_FLAGS);

/**
 * True inside a summary-mode turn: its work item cards are drawn under the whole turn
 * (`TranscriptItemRow.tsx`), not under the reply inside its fold (desktop `in_summary_turn`).
 */
const SummaryTurnContext = createContext(false);
export const SummaryTurnProvider = SummaryTurnContext.Provider;
export function useInSummaryTurn(): boolean {
  return useContext(SummaryTurnContext);
}
export const TranscriptFlagsProvider = FlagsContext.Provider;
export function useTranscriptFlags(): TranscriptFlags {
  return useContext(FlagsContext);
}

/**
 * The chat look on its own (the flags' `chatLook`), for the rows that read nothing else from the
 * flags: reading it through `useTranscriptFlags` redrew every row whenever any flag moved (a turn's
 * `finalIds`, Read aloud), with every look at Default too.
 */
const ChatLookContext = createContext<ChatLook>(DEFAULT_CHAT_LOOK);
export const ChatLookProvider = ChatLookContext.Provider;
export function useChatLook(): ChatLook {
  return useContext(ChatLookContext);
}

export function transcriptFlags(document: ChatDocument | null): TranscriptFlags {
  if (document === null) return EMPTY_FLAGS;
  return {
    finalIds: new Set(arr(document.finalIds).filter((id): id is string => typeof id === 'string')),
    answeredPages: new Set(arr(document.answeredPages).filter((id): id is string => typeof id === 'string')),
    pageAnsweredAt: document.pageAnsweredAt ?? {},
    pageAnswer: document.pageAnswer ?? {},
    pageSentAt: document.pageSentAt ?? {},
    answersBelow: new Set(arr(document.answersBelow).filter((id): id is string => typeof id === 'string')),
    withdrawnPages: obj(document.withdrawnPages) === null ? {} : (document.withdrawnPages ?? {}),
    pageOpenQuestions: obj(document.pageOpenQuestions) === null ? {} : (document.pageOpenQuestions ?? {}),
    unansweredQuestions: new Set(
      // By status, not by group: a page that asks nothing sits under Earlier and can still be put off.
      (document.openQuestions?.sections ?? []).flatMap((section) =>
        section.rows.filter((row) => OPEN_STATUSES.has(row.status ?? '')).map((row) => row.id),
      ),
    ),
    laterQuestions: new Set(arr(document.laterQuestions).filter((id): id is string => typeof id === 'string')),
    starredPages: new Set(arr(document.starredPages).filter((id): id is string => typeof id === 'string')),
    canceledQuestions: new Set(
      (document.openQuestions?.sections ?? []).flatMap((section) =>
        // A seen-only page cleared from the Inbox lists as `seen`; its card reads Seen (`PageCard`).
        section.rows.filter((row) => row.status === 'canceled' || row.status === 'seen').map((row) => row.id),
      ),
    ),
    savedPrompts: obj(document.savedPrompts) === null ? {} : document.savedPrompts,
    rewindAvailable: document.rewindAvailable === true,
    rewindEnabled: document.rewindEnabled === true,
    forkFromMessageAvailable: document.forkFromMessageAvailable === true,
    canSavePrompt: obj(document.composerActions)?.stash === true,
    canEditQueued: obj(obj(document.queue)?.capabilities)?.canEdit === true,
    canRemoveQueued: obj(obj(document.queue)?.capabilities)?.canRemove === true,
    sendFailureCardPromptId:
      typeof document.sendFailureCardPromptId === 'string' ? document.sendFailureCardPromptId : null,
    deliveryCards: obj(document.deliveryCards) === null ? {} : (document.deliveryCards as { [promptId: string]: Json }),
    takeBackIds: new Set(arr(document.queueTakeBackIds).filter((id): id is string => typeof id === 'string')),
    takeBackBusy: typeof document.queueTakeBackBusy === 'string' ? document.queueTakeBackBusy : null,
    attaching: new Map(
      arr(document.attachingMessages)
        .map((entry) => obj(entry))
        .filter((entry): entry is { id: string; pictures: number; status: boolean } => typeof entry?.id === 'string')
        .map((entry) => [entry.id, { pictures: Number(entry.pictures) || 0, status: entry.status === true }]),
    ),
    unsending: new Map((document.unsending ?? []).map((entry) => [entry.id, entry])),
    deferredWork: obj(document.deferredWork) === null ? {} : document.deferredWork,
    apiErrorCard: document.apiErrorCard ?? null,
    markedHeadingStrength:
      typeof document.markedHeadingStrength === 'number'
        ? Math.min(Math.max(document.markedHeadingStrength / 100, 0), 1)
        : 0.6,
    chatTextStrength: typeof document.chatTextStrength === 'number' ? document.chatTextStrength : 0,
    workflowCards: obj(document.workflowCards) === null ? {} : (document.workflowCards ?? {}),
    gbotCardStates: obj(document.gbotCardStates) === null ? {} : (document.gbotCardStates ?? {}),
    readAloudAvailable: document.readAloud?.available === true,
    readAloudSpeakingId: typeof document.readAloud?.speakingId === 'string' ? document.readAloud.speakingId : null,
    relayedApprovals: relayedByReport(document),
    // Under Quiet View the line after a reply holds its work item lines (`quietLines.ts`).
    workCards: withoutHeldCards(workCardIndex(document), document),
    workAskTags: new Set(
      arr(document.workAskTags)
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.toUpperCase()),
    ),
    boardItemTitles: boardItemTitles(document),
    chatLook: chatLookOf(document),
    agentMessageBubbles: document.agentMessageBubbles === true,
    replySender: replySenderOf(document),
  };
}

function boardItemTitles(document: ChatDocument): { [ref: string]: string } | null {
  const titles = obj(obj(document.coordinatorBoard)?.itemTitles);
  if (titles === null) return null;
  return Object.fromEntries(
    Object.entries(titles).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

/** Row details by row key; changes only when the core ships new ones. */
const DetailsContext = createContext<{ [key: string]: Json }>({});
export const RowDetailsProvider = DetailsContext.Provider;
export function useRowDetails(): { [key: string]: Json } {
  return useContext(DetailsContext);
}

/** Loaded image bytes by machine path. */
const ImagesContext = createContext<RustChatImages>({});
export type RustChatImages = NonNullable<RustChat['state']>['images'];
const NO_IMAGES: RustChatImages = {};
export const ChatImagesProvider = ImagesContext.Provider;
export function useChatImages(): RustChatImages {
  return useContext(ImagesContext);
}

/** Registers an open row's demand for its detail while mounted, and returns the detail (or null). */
export function useRowDetail(
  key: string,
  kind: 'tool' | 'file',
  messageId: string,
  index: number,
  active: boolean,
): Json {
  const { demand } = useNativeChatUi();
  const details = useRowDetails();
  useEffect(() => {
    if (!active) return undefined;
    return demand.add({ key, kind, messageId, index });
  }, [active, demand, index, key, kind, messageId]);
  return active ? (details[key] ?? null) : null;
}

/** What an image tile shows: a URI React Native can load, a spinner, or the picture's own words. */
export type ImageDisplay =
  { state: 'ready'; uri: string } | { state: 'loading' } | { state: 'unavailable'; reason: string };

/** Resolves one projected image source, asking the core for machine bytes the first time (`images.rs`). */
export function useImageDisplay(image: ChatImageSource): ImageDisplay {
  const images = useChatImages();
  const { requestImage } = useNativeChatUi();
  const transport = str(image, 'transport');
  const path = str(image, 'path');
  const url = str(image, 'url');
  useEffect(() => {
    if (transport === 'read' && path.length > 0 && images[path] === undefined) requestImage(path);
  }, [images, path, requestImage, transport]);
  if (transport === 'url' || transport === 'data')
    return url.length > 0 ? { state: 'ready', uri: url } : { state: 'unavailable', reason: 'unavailable' };
  if (transport !== 'read' || path.length === 0) return { state: 'unavailable', reason: 'unavailable' };
  const loaded = images[path];
  if (loaded === undefined) return { state: 'loading' };
  if (loaded.status === 'failed') return { state: 'unavailable', reason: loaded.reason };
  return { state: 'ready', uri: `data:${loaded.mediaType};base64,${loaded.base64Data}` };
}
