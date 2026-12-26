/**
 * Everything the user can do in the chat, as the screen reports it to the Rust core.
 *
 * Source of truth: `ActionKind` in `packages/gx-chat-core/src/action.rs` (the wire spelling of each
 * kind) and the per-family `actions.rs` handlers under `packages/gx-chat-core/src/` (the fields each reads).
 * The fields below are the ones desktop sends (`json!({"type": ...})` sites under
 * `apps/desktop/src/app/native_chat/`), which is the reference for what to send and when.
 *
 * Shape on the wire: `{type: '<kind>', ...fields}`, flat. Dispatch it with the host's `dispatch`,
 * which wraps it as `{type: 'action', action}`. Extra fields survive the trip (the core keeps an
 * unmodelled field), and a kind the core does not know is kept verbatim and ignored.
 *
 * UTF-16: every text offset (`caret`, `start`, `end`) is a JavaScript string index.
 */

import type { Json } from './document';

/** `{draftId, revision}`: the composer revision a send, save or edit is claimed under. */
export type DraftVersion = { draftId: string; revision: number };

/** The fields each action kind carries. `{}` means the kind carries none. */
export type ActionFields = {
  // ---- view state the sub-controllers answer first ----------------------------------------
  /** Rows drawn open, so only they ship details. Desktop sends this action too (`row_details.rs`);
   * the `openRowDetails` measurement is an unused alternative. */
  rowDetails: { open: Json };
  toggleAgentFleet: { open: boolean };
  toggleAgentTasks: { open: boolean };
  /** The Tasks pill's done list: how many "Show more" presses it has had (0 is the short form). Desktop: `agent_tasks.rs`. */
  toggleAgentTasksCompleted: { step: number };
  /** A coordinator's Threads panel fold, and the step its list is at (0 in flight, 1 recent, 2+ 30 more each). Desktop: `coordinator_threads.rs`. */
  toggleCoordinatorThreadsMore: { step: number };
  /** A coordinator board group's fold, and showing all of a group's rows. Desktop: `coordinator_board.rs`. */
  toggleCoordinatorBoardGroup: { group: string };
  /** A new chat's Coordinator switch: on, the Reasoning list dims what a coordinator can't run on. Desktop: `worktree_tray.rs`. */
  setDraftCoordinator: { on: boolean };
  coordinatorBoardMore: { group: string };
  /** A board card's reference put in the chat box at the caret, so the user can comment on it. */
  insertBoardReference: { reference: string; text: string; start?: number; end?: number };
  /** One of a board card's answers, sent to the coordinator ("B4: Yes"). A pick-several ask's Send
   * names its ticked answers in `picks` instead ("W5 Q12: macOS, Windows"). */
  coordinatorBoardAnswer: { key: string; label: string; text: string; picks?: string[] };
  /** Optimistic Live page submission lifecycle synced from `pageAnswers.ts` into `gx-chat-core`. */
  pageSubmitPending: { pageId: string; seenOnly?: boolean; atMs?: number };
  pageSubmitSettled: { pageId: string; seenOnly?: boolean };
  pageSubmitFailed: { pageId: string; error?: string };
  /** The same for a change asked for on the open page ("Ask for changes"). */
  pageChangePending: { pageId: string; title: string; note: string; atMs?: number };
  pageChangeSettled: { pageId: string };
  pageChangeFailed: { pageId: string; error?: string };
  /** Run an allowlisted Ghostex command attached to an open Needs you card on the connected computer. */
  runNeedsYouCommand: { key: string; item: string; ask?: string };
  /** Stop an in-flight Needs you command running on the connected computer. */
  stopNeedsYouCommand: { key: string; item: string; ask?: string };
  /** "Don't show again" on the coordinator tips: gxserver drops their pill from every coordinator. Desktop: `coordinator_intro.rs`. */
  hideCoordinatorIntro: {};
  /** A coordinator's How to use pill: gxserver publishes (or reuses) the coordinator flow page and the core opens it (gx-chat-core `extras/coordinator_intro.rs` `open_flow_page`). */
  openCoordinatorFlowPage: {};
  /** The Autopilot pill: Autopilot itself on a coordinator, this session elsewhere (gx-chat-core `extras/autopilot.rs`). */
  toggleAutopilot: {};
  /** The switch on an Autopilot row (gx-chat-core `extras/autopilot_switch.rs`): this chat, or `everywhere`. */
  setAutopilot: { everywhere: boolean; on: boolean };
  /** Chat extensions (gx-chat-core `extras/chat_extensions.rs`): an Extensions pill row, a slot page's answer, Undo. */
  runChatExtensionAction: { extension: string; action: string };
  applyChatExtensionEffects: { extension: string; effects: unknown[]; draftText: string; error?: string };
  undoChatExtension: { id: number };
  /** Autopilot's "Leave it" on the card it is looking at (gx-chat-core `extras/autopilot_card.rs`). */
  leaveAutopilotCard: {};
  /** Boosts (gx-chat-core `extras/boosts.rs`): a Boost into or out of the chat box (`text` is the
   * box's text when the host has it, else the core's copy), its prompt editor, and the hint. */
  toggleBoost: { id: string; text?: string };
  setBoostTab: { tab: string };
  refreshBoosts: {};
  /** The suggested next message (gx-chat-core `composer/next_message.rs`): accept puts it in the chat box with the
   * caret after it; dismiss hides this guess until the agent makes another. Phone: `cards/SuggestedPromptPill.tsx`. */
  acceptNextMessage: {};
  dismissNextMessage: {};
  /** Selected words become one of the user's Boosts, named by their first words. */
  saveAsBoost: { text: string };
  /** A coordinator's Low effort warning: its X folds it to an "i" icon (`collapsed: true`), a tap on the icon opens it again (gx-chat-core `extras/coordinator_quality.rs`). Phone: `cards/ChatPills.tsx` `QualityPill`. */
  setCoordinatorQualityCollapsed: { collapsed: boolean };
  /** A GBot chat's desk strip opens the desk (`open: true`) or folds it (gx-chat-core `extras/gbot_desk.rs`). Phone: `cards/GbotDesk.tsx`. */
  setGbotDeskOpen: { open: boolean };
  /** The owner's Send, Edit or Decline on a guest's message (gx-chat-core `extras/collab.rs`). Desktop: `collab.rs`. */
  resolveCollabMessage: { heldId: string; action: 'send' | 'edit' | 'decline' };
  /** A coordinator tip's example put in the chat box at the caret; nothing is sent. */
  useCoordinatorIntroExample: { example: string; text: string; start?: number; end?: number };
  /** The grouped background-task row's fold. Desktop: `background_tasks.rs`. */
  toggleBackgroundTasks: { open: boolean };
  /** Stop all running background work for this session (Background pill sheet). Desktop: `background_tasks.rs`. */
  stopBackgroundWork: {};
  /** Open one of the coordinator's threads: gxserver resumes it if closed, then the host opens its tab. */
  openCoordinatorThread: { projectId: string; sessionId: string };
  openSideChat: { projectId: string; sessionId: string };
  /** `sessionId` names one of this chat's side chats; without it, this chat itself. */
  bringBackSideChat: { sessionId?: string };
  deleteSideChat: { sessionId?: string };
  /** Save (`secret`), Decline (`decline: true`) or a reply (`text`) of a secret request card; the value is never kept. */
  answerSecretRequest: {
    requestId: string;
    open?: boolean;
    name?: string;
    secret?: string;
    decline?: boolean;
    dismiss?: boolean;
    text?: string;
  };
  /** Finish sign-in under a sign-in card's code box (core `questions/sign_in.rs`); the code is never kept. */
  signInCode: { agentId: string; signInId: string; code: string };
  /** A button of a card the core makes above the chat box (gx-chat-core `extras/composer_cards.rs`). */
  composerCard: { card: string; do: string };
  /** One button of a thread's approval card relayed to its coordinator's chat (core `extras/relayed_approvals.rs`). */
  answerRelayedApproval: { key: string; choice: number };
  /** `messageId` opens Find on the match in that message; a core from before it starts at the first match. */
  searchOpen: { query?: string; messageId?: string };
  searchClose: {};
  searchQuery: { query: string };
  searchNext: {};
  searchPrevious: {};
  /** The open and closed folds, so find searches only what the reader can see (core `transcript_search.rs`). */
  searchFolds: { expanded: string[]; collapsed: string[]; simple: boolean; workOpen: boolean };
  terminalTailHover: {};
  terminalTailToggle: {};
  /** Copy Report (gx-chat-core `extras/report.rs`). */
  copyReport: {};
  /** Open a subagent's transcript from its tool row or fleet chip. Desktop: `subagent_view.rs`. */
  openSubagent: { selector: Json; name?: string; task?: string; agentType?: string; model?: string; effort?: string };
  subagentBack: {};
  subagentClose: {};
  subagentRetry: {};
  subagentLoadEarlier: {};

  // ---- composer text, suggestions and references ------------------------------------------
  completeComposerCommand: {};
  /** The caret moved inside the text (drives the `@` / `$` / `/` popup). */
  composerSelection: { text: string; caret: number };
  /** A popup key: `up`, `down`, `enter`, `tab`, `escape`. */
  suggestionKey: { key: string };
  suggestionPick: { index: number };
  suggestionHighlight: { index: number };
  suggestionRetry: {};
  suggestionDismiss: {};
  measureComposer: { measurements: Json };
  /** Transcript selection menu: append the selection to the draft. `inline` (a message's Reference in chat) puts a pill
   * after the words, a space apart; without `draft` the core uses the chat box's own text. */
  appendToDraft: { text: string; draft?: string; inline?: boolean };
  /** The composer text changed (every keystroke). `history`/`preserveError` only from a replace. */
  editDraft: { text: string; draftVersion: DraftVersion; history?: boolean; preserveError?: boolean };
  /** Push the draft to gxserver (blur, replace). */
  saveDraft: { content: string; draftVersion: DraftVersion; preserveError?: boolean };
  /** Up / Down history recall (`keyboard.rs`): `up` walks back, anything else forward. */
  recallHistory: { direction: 'up' | 'down' };
  openComposerReference: { href: string };
  /** A link in the transcript; `external` for http(s). A Q-tag link (`#gx-question=Q80`) jumps to its question. */
  openMarkdownLink: { href: string; external?: boolean };
  /** Expand text on a sent message's quote pill: the quote shows as plain words while the chat is open. */
  expandSentQuote: { href: string };
  /** The Previous question pill: the next older unanswered question, wrapping to the newest. */
  previousQuestion: {};
  /** A row of the ? pill's list: scroll to that form or page and flash it, answered or not. */
  jumpToQuestion: { id: string };
  /** "For later" (`later: true`) or "Back to unanswered" on a question form or page (gx-chat-core `questions/later.rs`). */
  questionForLater: { id: string; later: boolean };
  /** A page card's or sheet's Export: the page's exported file comes back as the `pageExported` host action (gx-chat-core `questions/page_export.rs`). */
  exportPage: { pageId: string };
  /** An exported page's answers JSON, picked or pasted: gxserver gives them to the agent (gx-chat-core `questions/page_import.rs`). */
  importPageAnswers: { text: string };
  /** The X on a For later row: removes a form or page without answering it; it reads Canceled (gx-chat-core `questions/later.rs`). */
  questionRemove: { id: string };
  /** Takes the answer to a Live page back: it is open again with everything filled in, and its agent is told nothing (gx-chat-core `extras/page_menu.rs`). */
  takeBackAnswer: { id: string };
  /** Puts an answer that was taken back in its place again. */
  putAnswerBack: { id: string };
  /** Stars a page in this chat, or takes its star off every version of its file (gx-chat-core `questions/later.rs` `star`). */
  pageStar: { id: string; starred: boolean };
  /** The dock's Mark all read: removes every page that waits only to be looked at, as `questionRemove` does; their cards read Seen (gx-chat-core `questions/later.rs` `mark_seen`). */
  markPagesSeen: { ids: string[] };
  /** Snooze on a form or page: For later for `hours`, until `snoozeUntil` (epoch milliseconds), when gxserver brings it back, or with no end (gx-protocol `snooze.rs`). */
  snoozeQuestion: { id: string; hours?: number; snoozeUntil?: number; snoozeIndefinite?: boolean };
  /** Withdraw a Live page right away (reversible for 10 s via `undoWithdrawPage`). */
  withdrawPage: { id: string; title?: string };
  /** Reverse a Live page withdrawal within the 10-second Undo window. */
  undoWithdrawPage: { id: string };
  /** Ask the owning agent to revise and replace a Live page, keeping draft answers. */
  requestPageChanges: { id: string; text: string; title?: string; pickedSoFar?: string };
  /** A form or chart of the Resources list opens in the sheet and the chat stays where it is (gx-chat-core `questions/resource_modal.rs`). */
  openResource: { id: string };
  closeResource: {};
  /** The sheet's Go to chat: scrolls to the item, loading earlier messages first when it is older than the loaded rows. */
  goToResource: { id: string };
  /** The ? pill's list shows what the filter picks: `all`, `html`, `qa` or `charts`. */
  questionListFilter: { filter: string };
  /** The list's search field: only the rows that match stay (cleared by `questionListReset`). */
  questionListSearch: { text: string };
  /** The list's "Show more" (and scrolling to its end after one): one more page of rows (gx-chat-core `questions/open_questions.rs`). */
  questionListMore: {};
  /** The list closed: back to its first page. */
  questionListReset: {};
  /** A session name's pill on an agent message card: the other session, focused. Desktop: `inter_agent_message.rs`. */
  /** `serverId` names the session's computer (its Global Ref's first part); the core passes it to the host when it is not the chat's own. */
  openAgentSession: { projectId: string; sessionId: string; serverId?: string };
  /** A command in a reply, run in the project's Commands panel terminal (gx-chat-core `run_command.rs`). */
  runInTerminal: { command: string };
  /** The same, typed into that terminal without pressing Enter. */
  pasteInTerminal: { command: string };
  /** Re-read the stash badge and note dot. The host sends it once the composer is ready. */
  refreshComposerChrome: { sessionId: string };
  /** Stash the draft into Saved Prompts. */
  stash: { text: string; draftVersion: DraftVersion };
  restoreReturned: { text?: string };
  /** The host's answer to a `returnedPrompt` request: the prompt plus the current field text. */
  applyReturned: { text: string; current: string };
  /** A failed send's text back into the field, merged with what was typed since. */
  restoreSubmission: { text: string; current: string };

  // ---- attachments --------------------------------------------------------------------------
  /**
   * An upload began. Pair with `attachmentsFinished` under the same `id`: a send made before it
   * lands takes it along (core `composer/attaching.rs`).
   */
  attachmentsStarted: { id?: number };
  attachmentsFinished: { id?: number; paths?: string[]; error?: string };
  /** Local files picked on the phone; the host uploads them (`importNativeAttachments`). */
  attachPaths: { paths: string[] };
  /** Insert reference pills for machine paths at the selection. */
  insertAttachments: { paths: string[]; text: string; start: number; end: number };
  removeAttachment: { text: string; start: number; end: number };
  /** Side chat on or off: adds or removes the `/btw ` prefix on `text` (core `side_chat.rs`). */
  toggleSideChat: { text: string };
  /** More actions > Skills: the Ghostex skill's pill at the selection, not sent (core `ghostex_skills.rs`). */
  insertSkill: { name: string; text: string; start: number; end: number };
  /** Read an image's bytes for a thumbnail or the viewer; answered as a `chatImage` request. */
  loadImage: { path: string };
  /** A published page's picture for its card; answered as a `pageThumbnail` host action. */
  loadPageThumbnail: { pageId: string; theme?: 'dark' | 'light'; fresh?: boolean };
  /** A "GBot added" card: read its state once (`load`), or Undo the add (core `gbot_cards.rs`). */
  /** A "GBot added" or "Routine set" card (gx-chat-core `gbot_cards.rs`, `routine_cards.rs`). */
  gbotCard: {
    op: 'load' | 'undo' | 'openSettings' | 'pause' | 'resume' | 'edit';
    changeId: string;
    botId?: string;
    routineId?: string;
  };

  // ---- sending ------------------------------------------------------------------------------
  /** `interrupt`: interrupt and send, which stops the agent's running turn first (the core's `interrupts_turn`). */
  /** `caret`: where pictures still uploading go in `text` (core `composer/attaching.rs`). `clearArm`: a typed `/clear` may wait for the next message (`clearArmed`). */
  send: { text: string; draftVersion: DraftVersion; imagePaths?: string[]; sendNow?: boolean; interrupt?: boolean; caret?: number; clearArm?: boolean };
  /** Keep this session: takes a waiting `/clear` back (core `composer/clear_arm.rs`). */
  clearKeep: {};
  queue: { text: string; draftVersion: DraftVersion; caret?: number };
  compact: { text: string; draftVersion: DraftVersion; caret?: number };
  /** Ask-on-Enter compact-before-sending prompt (core `composer/compact_prompt.rs`). */
  compactPromptOpen: {};
  compactPromptClose: {};
  compactPromptDismiss: { scope: 'session' | 'always' };
  /** Stops the compact card's countdown (a press on the card). */
  compactPromptHold: {};
  /** A terminal key: `enter`, `shift-tab`, `shift-up`, `shift-down`. */
  sendKey: { key: string; marker?: string };
  interrupt: {};
  /** Hand the draft to the agent's terminal composer. */
  handoff: { text: string; draftVersion: DraftVersion };
  receiveHandoff: { handoffId: string; content: string; current: string; draftVersion?: DraftVersion };
  dismissIncomingDraft: {};
  useIncomingDraft: {};

  // ---- the queue ----------------------------------------------------------------------------
  retryQueue: { promptId: string };
  pauseQueue: { promptId: string; paused: boolean };
  /** `edit: true` moves the row's text back into the composer. */
  removeQueue: { promptId: string; edit?: boolean };
  sendQueue: { promptId: string };
  reorderQueue: { promptIds: string[] };
  moveQueue: { promptId: string; targetId: string };
  /** Unsend: a message the agent itself queued comes back to the chat box. */
  takeBackQueued: { messageId?: string };
  /** Unsend a message that still waits (`unsending`): it comes back to the chat box (core `composer/unsend.rs`). */
  unsend: { messageId?: string };
  /** End a waiting message's countdown and send it now, all of them without `messageId`; `appLeft` sends those the computer keeps no copy of. */
  sendWaitingNow: { messageId?: string; appLeft?: boolean };

  // ---- a new coordinator's first message (core `composer/first_message.rs`) ----------------
  /** Start on the card: hand the waiting first message to the agent. */
  firstMessageStart: {};
  /** Edit on the card: take the message out of the agent's box into the chat box. */
  firstMessageEdit: {};
  /** Show all / Show less on the card. */
  firstMessageToggle: {};
  /** Confirm on the card's degraded-model line (a second press takes it back). */
  firstMessageConfirmModel: {};

  // ---- questions, approvals and notices -----------------------------------------------------
  /** Answer the blocking prompt or a terminal dialog. Desktop: `approval.rs`, `notice.rs`,
   * `terminal_dialog.rs`. */
  answer: {
    answer?: Json;
    kind?: string;
    text?: string;
    dialogId?: string;
    dialogAction?: string;
    approvalSend?: boolean;
    keyModifiers?: Json;
  };
  questionText: { text: string };
  questionBack: {};
  questionOption: { index: number };
  questionNext: {};
  questionCancel: {};
  formChoice: { form: string; question: number; choice: number };
  /**
   * A box's whole text after an edit. `core` and `rev` say which draft the copy that sends it
   * showed before the edit: the core that gave it and how many dictations it held (the form's
   * `core` and `dictated` in the document, or a `dictationInserted` answer's), and `caret` is the
   * copy's caret after the edit. The core puts a dictation the copy had not shown yet back into
   * the text there, and refuses a text another core's draft was edited into (`edited` in
   * `questions/dictation.rs`). Without `rev` the text is taken as it is.
   */
  formText: { form: string; question: number; text: string; core?: string; rev?: number; caret?: number };
  formNotes: { form: string; text: string; core?: string; rev?: number; caret?: number };
  formSend: { form: string };
  formToggle: { form: string };
  /**
   * Dictate's words, for the core to type into a draft (`questions/dictation.rs`): the question
   * form box the recording started in (`form`, `slot`) while it still takes text, else the chat
   * box (`draft`, `start`, `end`). `shown*` is that form box as this screen draws it now, left out
   * when it is not drawn. `spacing` is on when absent. The chat box's text is the host's: the
   * screen leaves `draft`, `start` and `end` out and the host puts them in (`dictate` in host.ts).
   * Answered by the `dictationInserted` host action with the same `id`, which the host takes too:
   * a chat box that changed meanwhile sends the action again, as it is then and with no `form`.
   */
  insertDictation: {
    text: string;
    spacing?: boolean;
    id?: string;
    draft?: string;
    start?: number;
    end?: number;
    form?: string;
    slot?: number | 'notes';
    shown?: string;
    shownStart?: number;
    shownEnd?: number;
  };
  /**
   * Phone host only, never sent to the core: a recording starts (or, with `clear`, is cancelled).
   * The host keeps the chat box's text and selection as they are now, and the recording's words
   * go there if the text is still the same when they arrive (`dictate` in host.ts).
   */
  dictationAnchor: { clear?: boolean };
  inlineAnswer: { form: string; choice: number };
  inlineAnswerChange: { form: string };
  /** The reader's own words as a one-click question's answer: by its form, or its tag alone. */
  inlineAnswerText: { form?: string; tag?: string; text: string };
  /** The reader's own words on a whole form or page (its dock row's Reply), sent as one message
   * already tagged with the questions it still asks ("Q12 Q13: words"). Desktop: `reply_popover.rs`. */
  questionsReply: { id: string; text: string; reply?: string };
  asyncQuestionToggle: {};
  asyncQuestionNavigate: { direction: string };
  asyncQuestionText: { key: string; text: string };
  asyncQuestionOption: { key: string; index: number };
  asyncQuestionSend: {};
  asyncQuestionSkip: {};
  /** Pictures for the answer are being saved: its Send waits (core `questions/async_controller.rs`). */
  asyncQuestionImagesPending: { pending: boolean };
  dismissNotice: {};
  noticePrimary: { kind?: string; choiceIndex?: number };
  noticeSecondary: { kind?: string; choiceIndex?: number };

  // ---- options, models and accounts ---------------------------------------------------------
  /** Pick an option row (`optionMenus` rows carry the exact payload to send). */
  selectOption: { descriptorId?: string; value?: Json; [field: string]: unknown };
  /** `tab: null` is the picker opening, which also re-reads the stars (`model_menu_view`); `legacyOpen` opens or closes the tab's Legacy models. */
  modelMenuView: { tab?: string | null; query?: string; legacyOpen?: boolean };
  modelMenuFavorite: { key: string };
  /** `effort` is the reasoning level the pick carries (desktop's Left and Right); left out, the model keeps its own. */
  modelMenuPick: { key: string; secondary?: boolean; effort?: string };
  modelMenuTrait: { id: string; value: Json; exitPlan?: boolean; secondary?: boolean };
  /** Fetch latest models: reads the tab's agent's model list from its CLI again (`menus/picker/refresh.rs`). */
  modelMenuRefresh: { tab: string };
  /** Accounts panel operations: `{operation, request?, accountId?, policy?, refresh?}`. */
  accounts: { operation?: string; request?: Json; accountId?: string; policy?: Json; refresh?: boolean };
  switchDraftAgent: { agentId: string };
  /** The Run on row: move a draft to this computer (`local`) or a box (`agentbox:<provider>`). */
  switchDraftRunLocation: { runLocation: string };
  /** The worktree tray: where a new chat runs, a new worktree's base branch, or an existing worktree. */
  setDraftWorktree: { mode?: string; baseBranch?: string; worktreeKey?: string };
  /** The Cloud Box picker: a snapshot, a blank box, a running box to reuse, the provider or the size (`null` clears). */
  setDraftCloudBox: {
    provider?: string | null;
    snapshotId?: string | null;
    size?: string | null;
    reuseBoxId?: string | null;
    blank?: boolean;
  };
  /** Settings › Cloud Boxes (or `projects` for snapshots); the phone points at the computer. */
  openCloudBoxSettings: { page?: string };
  /** The model picker's "+": Settings › Agents on desktop, this computer's Agent CLIs on the phone.
   * With `search`, the settings row the compact card's Settings opens; an automatic compaction's ⋯ also
   * names its key (`setting`) and the page it is on. */
  openAgentSettings: { search?: string; page?: string; setting?: string };
  /** An automatic compaction's ⋯ and Undo: turns the setting that made it off or on, from the row `id`. */
  setAutomaticCompaction: { id: string; setting: string; on: boolean };
  selectForkBranch: { [field: string]: unknown };
  bringBackFork: {};
  goBackToModel: { id: string };

  // ---- context ------------------------------------------------------------------------------
  contextEdit: { id?: string };
  contextCancel: {};
  contextQuery: { query: string };
  contextShown: { id: string; shown: boolean };
  contextStar: { id: string };
  /** Folds or unfolds Customize session details' More group. */
  contextMore: {};
  /** Move row `from` onto row `to` (both row ids) in `group`, or `starred` for the status line order. */
  contextReorder: { group: string; from: string; to: string };
  contextReset: {};
  contextSave: {};
  contextCompact: {};

  // ---- the session note and Save to Markdown ------------------------------------------------
  toggleNote: {};
  editNote: { text: string };
  clearNote: {};
  saveNote: {};
  /** Catch me up: the composer's button (opens and asks, or closes), the card's Refresh and Close. */
  catchUp: {};
  catchUpRefresh: {};
  catchUpClose: {};
  /** Files and links: the toolbar button (opens and reads, or closes), Refresh, Close, the filter, a section's
   * "Show all", and a row's jump to the message that mentioned it. */
  filesLinks: {};
  filesLinksRefresh: {};
  filesLinksClose: {};
  filesLinksFilter: { text: string };
  filesLinksShowAll: { section: string };
  filesLinksJump: { messageId: string; timestamp?: number | null; projectId?: string; sessionId?: string };
  /** History: the pill (opens and reads, or closes), Close, the search, a filter, the next older
   * page, and a card's jump to its message. */
  sentHistory: {};
  sentHistoryClose: {};
  sentHistoryFilter: { text: string };
  sentHistoryKind: { filter: string };
  sentHistoryMore: {};
  sentHistoryJump: { messageId: string; timestamp?: number | null };
  markdownSaveOpen: { markdown: string };
  markdownSaveFolder: { [field: string]: unknown };
  markdownSaveName: { [field: string]: unknown };
  markdownSaveCancel: {};
  markdownSaveSubmit: {};

  // ---- per-message actions ------------------------------------------------------------------
  rewindOpen: { messageId: string; prompt: string };
  rewindCancel: {};
  rewindSubmit: {};
  savePrompt: { messageId: string; prompt: string };

  // ---- Read aloud (core `read_aloud/actions.rs`) ---------------------------------------------
  /** A reply's Read aloud row; on the reply already speaking it stops instead. */
  readAloudMessage: { messageId: string };
  /** The ⋯ menu's Auto-read row; `on` left out toggles. */
  readAloudAuto: { on?: boolean };
  /** The ⋯ menu's Stop reading row. */
  readAloudStop: {};
  /** Reads the newest final reply from the start (the desktop's hotkey). */
  readAloudLastReply: {};

  // ---- modes and loading --------------------------------------------------------------------
  toggleSummary: {};
  setVerbose: { enabled: boolean };
  /** More actions > View: the chat's one level (gx-chat-core `transcript/view_level.rs`). */
  setDetailLevel: { level: 'summary' | 'normal' | 'detailed' };
  /** Quiet View's choice from the View menu, or `null` (the chip) to go back to the default (gx-chat-core `transcript/quiet_view.rs`). */
  setQuietView: { on: boolean | null };
  retry: {};
  /** Retry on the card of a session whose computer is offline (gx-chat-core `session/computer.rs`). */
  computerRetry: {};
  refresh: {};
  loadEarlier: {};
  /** Read a completed turn's off-screen work: `work` is the item's `deferred` value. */
  loadWork: { id: string; work: Json };
};

/** Every action kind the core knows, as the wire spells it. */
export type ActionKind = keyof ActionFields;

/** One user action as the screen sends it. */
export type UserAction = {
  [Kind in ActionKind]: { type: Kind } & ActionFields[Kind] & { [extra: string]: unknown };
}[ActionKind];

/** Builds a typed action. */
export function action<Kind extends ActionKind>(type: Kind, fields: ActionFields[Kind]): UserAction {
  return { type, ...fields } as UserAction;
}
