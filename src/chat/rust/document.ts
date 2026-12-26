/**
 * The "what to draw" contract: the frame the Rust chat core drains and the document inside it.
 *
 * Source of truth: `packages/gx-chat-core/src/document/` in the Ghostex main repo (`frame.rs`,
 * `snapshot.rs`, `transcript.rs`, `composer.rs`, `panels.rs`, `queue.rs`, `question.rs`,
 * `view.rs`). Every key below is the serde spelling of that crate, and the desktop renderer
 * (`apps/desktop/src/app/native_chat/`) reads the same JSON by key. Each field says which desktop
 * file draws it, so a screen agent can open that file to see exactly what the value looks like on
 * screen.
 *
 * Wire rules that are easy to get wrong:
 *
 * - Absent, `null` and a value are three different things. A field typed `?:` can be missing from
 *   the JSON (Rust `Tri` with `skip_serializing_if = "Tri::is_absent"`, or an `Option` that is
 *   skipped). A field typed `T | null` is always present and may be `null`. Keep the difference:
 *   "absent" usually means "not known yet", `null` means "known to be nothing".
 * - Rust `Tri<T>` fields WITHOUT the skip attribute (most of the `Tri<Value>` ones below) are
 *   always present: absent and null both serialize as `null`.
 * - Integers stay integers.
 * - `serde_json::Value` subtrees are typed `unknown` or with a loose record here. They belong to a
 *   port family that has not typed them in Rust yet; the desktop file named beside each one is the
 *   authority on what it reads.
 */

import type { UserAction } from './actions';

/** Any JSON value, for the subtrees the Rust core has not typed yet. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A JSON object whose keys the Rust core keeps free-form. */
export type JsonObject = { [key: string]: Json };

/** The worktree tray on top of a new chat's message box (gx-chat-core `menus/draft_worktree.rs`). */
export type WorktreeTrayMode = 'folder' | 'newWorktree' | 'existingWorktree' | 'cloudBox';

/** One step of the Cloud Box boot card (gx-chat-core `menus/cloud_box.rs`, `card`). */
export type CloudBoxCardStep = {
  label: string;
  state: 'waiting' | 'running' | 'done' | 'failed';
  seconds: number | null;
  detail: string | null;
};

export type CloudBoxCard = { title: string; message: string | null; boxName: string | null; steps: CloudBoxCardStep[] };

export type WorktreeTray = {
  mode: WorktreeTrayMode;
  /** The project the draft is in; its chip moves the draft. Null from an older computer. */
  projectName: string | null;
  segments: { mode: WorktreeTrayMode; label: string; icon?: string }[];
  currentBranch: string | null;
  baseBranch: string | null;
  branches: { name: string; current?: boolean; remote?: boolean }[];
  worktrees: { name: string; realName?: string; branch: string; worktreeKey: string }[];
  worktreeKey: string | null;
  worktreeLabel: string | null;
  /** The first message is moving the chat into a worktree. */
  busy: boolean;
  /**
   * The line under the bar about This folder's branch switch (gx-chat-core `menus/folder_branch.rs`):
   * how it went, or why it waits, with the ways on. Absent from an older core.
   */
  folderPrompt?: {
    tone: 'busy' | 'done' | 'warn' | 'error';
    message: string;
    actions: { label: string; glyph: string; command: { [key: string]: unknown } }[];
  } | null;
  status:
    | null
    | { state: 'creating' | 'opened'; label: string; card?: CloudBoxCard | null }
    | { state: 'failed'; message: string };
  /** With the Cloud Box segment on: the chip (what the box starts from) and the picker's menu rows. */
  cloudBox?: {
    chip: { label: string | null; star: boolean; agentbox?: boolean };
    menu: { [key: string]: unknown }[];
  };
  /**
   * The breadcrumb's where part (`where_part` in the core): what runs where now and the menu that picks
   * another, its rows numbered 1 to 4. Null in a folder that is not a git checkout. Absent from an older core.
   */
  where?: { label: string; glyph: string; menu: { [key: string]: unknown }[] } | null;
  /**
   * The breadcrumb's last part (`detail_part` in the core): This folder's branch (`folderBranch`, a menu
   * in sections that switches the folder, with `create` for its search; `branch` and a null menu from an
   * older core), a new worktree's base branch, the existing worktree, or the Cloud Box pick.
   */
  detail?: {
    kind: 'branch' | 'folderBranch' | 'baseBranch' | 'worktree' | 'cloudBox';
    /** This folder's branch search: "Create <typed> from <from>" runs `command` with the name. */
    create?: { from: string; command: { [key: string]: unknown } } | null;
    label: string;
    glyph: string;
    prefix?: string;
    tooltip?: string;
    star?: boolean;
    placeholder?: boolean;
    menuTitle?: string;
    menu: { [key: string]: unknown }[] | null;
  } | null;
  /**
   * A new worktree in a project that spans several repos (`repos_part` in the core): "2 of 3 repos"
   * and the menu whose checked rows are the repos the worktree session gets. Absent for one repo.
   */
  repos?: {
    label: string;
    glyph: string;
    tooltip?: string;
    menuTitle?: string;
    menu: { [key: string]: unknown }[];
    picked: string[];
  } | null;
};

/** The Run on row above a new thread's composer (gx-chat-core `menus/run_location.rs`). */
export type RunLocationRow = {
  label: string;
  /** The selected chip's `runLocation`: `local` or `agentbox:<provider>`. */
  selected: string;
  /** A switch is in flight. */
  busy: boolean;
  options: {
    runLocation: string;
    label: string;
    icon: 'computer' | 'box' | 'server' | 'cloud';
    tooltip: string | null;
  }[];
};

// ---------------------------------------------------------------------------------------------
// The frame envelope
// ---------------------------------------------------------------------------------------------

/**
 * One drain of the core (`Frame` in `document/frame.rs`): what changed since the host's last
 * revision. Every optional channel is left out when it did not change; a missing channel means
 * "keep what you have". Desktop applies it in `native_chat/state.rs` (`apply_output`).
 */
export type ChatFrame = {
  /** The changed window of the main transcript list. Apply it with {@link applyItemsSplice}. */
  itemsSplice?: ItemsSplice;
  /** The minimap rail, shipped whole and only when it changed. Desktop: `minimap.rs`. */
  minimap?: MinimapMarker[];
  /** The open subagent viewer's own transcript list, as a splice on its own channel.
   * Desktop: `subagent_view.rs`. */
  subagentSplice?: ItemsSplice;
  /** Details of the rows the screen reported open (the `rowDetails` action, as desktop sends it),
   * keyed by the screen's own row key. Replaces the previous map whole. Desktop: `row_details.rs`. */
  rowDetails?: RowDetails;
  /** Bumped once per publish. Pass the last value you applied back into the next drain. */
  revision: number;
  /** The whole view document, present only when `revision` moved past the one you passed. */
  snapshot?: ChatDocument;
  /** Always `[]` from the mobile binding: effects come back from `handle()` instead. */
  requests: unknown[];
  /** Milliseconds until the core's next timer, or `null` when none is armed. */
  nextWakeMs: number | null;
};

/**
 * Replace `deleteCount` items at `start` with `items` (`ItemsSplice` in `document/frame.rs`).
 * The first drain (and the first after `forgetSent`) is a splice from an empty list.
 */
export type ItemsSplice = {
  start: number;
  deleteCount: number;
  items: TranscriptItem[];
  /** The producer's own list length after the splice. Desktop ignores it; handy as a check. */
  length: number;
};

/**
 * Applies a splice to a copy of `current`. Unchanged items keep their object identity, so a
 * `FlatList` keyed by {@link transcriptItemKey} re-renders only the rows that moved.
 */
export function applyItemsSplice(current: readonly TranscriptItem[], splice: ItemsSplice): TranscriptItem[] {
  const start = Math.min(Math.max(0, splice.start), current.length);
  const end = Math.min(current.length, start + Math.max(0, splice.deleteCount));
  return [...current.slice(0, start), ...splice.items, ...current.slice(end)];
}

/** A stable React key for a transcript item: `native-presentation.ts`'s `transcriptItemKey`. */
export function transcriptItemKey(item: TranscriptItem): string {
  if (item.kind === 'message') {
    const id = (item.message as { id?: unknown } | undefined)?.id;
    return `message:${typeof id === 'string' ? id : ''}`;
  }
  const id = (item as { id?: unknown }).id;
  return `${String(item.kind)}:${typeof id === 'string' ? id : ''}`;
}

/**
 * One dash on the transcript minimap (`packages/gx-chat-core/src/extras/minimap.rs`). Desktop:
 * `minimap.rs`.
 */
export type MinimapMarker = {
  /** The user prompt's message id. */
  id: string;
  /** Index into the main transcript item list that the dash scrolls to. */
  item: number;
  /** One-line preview of the prompt, for the hover card. */
  prompt: string;
  /** One-line preview of the reply. */
  reply: string;
};

/**
 * Open-row details by the screen's row key. A file change card's value holds its diff lines; a
 * tool row's value holds its call arguments and result. Desktop: `row_details.rs`, drawn by
 * `file_change_card.rs` and `tool_run.rs`.
 */
export type RowDetails = { [rowKey: string]: Json };

// ---------------------------------------------------------------------------------------------
// Transcript items
// ---------------------------------------------------------------------------------------------

/**
 * One row group in the transcript (`TranscriptItem` in `document/transcript.rs`), tagged by
 * `kind`. Desktop dispatches on `kind` alone in `transcript.rs`.
 */
export type TranscriptItem = MessageItem | SummaryItem | CompletedWorkItem | GroupedWorkItem | UnknownItem;

/** A single message card. Desktop: `transcript.rs` then the per-kind row files. */
export type MessageItem = { kind: 'message'; message: ProjectedMessage };

/** One user turn in summary mode (the composer's Summary toggle): prompt, reply, and the work
 * between them folded. Desktop: `transcript.rs` (`item["kind"] == "summary"`). */
export type SummaryItem = {
  kind: 'summary';
  id: string;
  user: ProjectedMessage;
  /** The turn's reply, or `null` while the turn is still running. */
  final: ProjectedMessage | null;
  /** The replies before `final` in the same turn, oldest first (one per stretch a background task
   * finishing broke the turn into). Drawn above `final`. */
  earlierReplies?: ProjectedMessage[];
  /** The turn is the live one. */
  active: boolean;
  /** The running turn's rows behind its "Active work" fold. */
  work: ProjectedMessage[];
  /** The running turn's "Active work" fold starts open (gx-chat-core `summary_mode_turns`). */
  workOpen?: boolean;
  /** What ended a turn the agent wrote no reply to: a slash command's output ("Set effort level to
   * High") or the "Agent was interrupted" marker. Drawn under the prompt without a fold. */
  outcome?: ProjectedMessage[];
  /** The newest turn that has a reply: its "Agent reply" fold starts open. */
  latestReply?: boolean;
  /** The agent's messages in the turn that hold a page card or a chart, or a question still waiting
   * on the reader, drawn in full under the prompt; the folds leave them out (gx-chat-core
   * `summary_cards`). */
  cards?: ProjectedMessage[];
  /** The pictures the running turn's work opened from disk (image sources, like a message's
   * `images`), drawn under the closed "Active work" fold (gx-chat-core `read_images.rs`); omitted
   * when there are none. */
  readImages?: Json[];
  /** The closed line above the newest reply, or above a running turn's "Active work", that holds
   * `earlierReplies`: "2 earlier replies · 1 report" (gx-chat-core `turns::earlier_label`). */
  earlierLabel?: string;
  /** The quiet lines the open "Active work" draws over `work`, by row index (gx-chat-core
   * `quiet_view::summary_work_lines`): a row inside a line shows only while it is open. */
  workLines?: QuietStretch[];
};

/** One count beside a finished turn's "Worked for 2m 5s" (gx-chat-core `work_summary.rs`). */
export type WorkStat = {
  /** Picks the chip's glyph and tone. */
  kind: 'images' | 'tools' | 'files' | 'failed' | 'recovered' | 'messages' | 'answers';
  /** "3 images" (the pictures in the closed card's strip, first), "4 tool calls", "1 file", "1 failed, then passed",
   * "2 messages" and "1 answer" (the cards folded into the row, gx-chat-core `folded_cards.rs`). */
  label: string;
};

/** A finished turn in verbose mode: "Worked for 2m 5s" with its counts, plus its file changes in one
 * fold. Desktop: `completed_work_row.rs`, `deferred_work.rs`. */
export type CompletedWorkItem = {
  kind: 'completed-work';
  id: string;
  /** "Worked for 2m 5s". */
  label: string;
  /** The counts the summary bar shows beside the label; omitted when there are none. */
  stats?: WorkStat[];
  /** File change rows of the whole turn (same row shape as {@link ProjectedMessage.files}). */
  files: Json[];
  /** The file change card's header over `files` (`file_change_card` in the core). */
  filesCard?: Json;
  /** "N files changed" in verbose mode. */
  filesLabel: string;
  /** The same count in simple mode wording. */
  simpleFilesLabel: string;
  /** Whether the fold can open at all. */
  expandable: boolean;
  /** Present when the turn's work rows are not in the document and must be read on demand:
   * dispatch `{type: 'loadWork', id, work: deferred}`. Its load state is `document.deferredWork[id]`. */
  deferred?: Json;
  work: ProjectedMessage[];
  /** Answered question cards, hoisted out of the fold so they stay visible. */
  questions: Json[];
  /** Cards for the messages the turn's work sent other agents, hoisted out of the fold (same
   * shape as {@link ProjectedMessage.sentMessages}); omitted when there are none. */
  sentMessages?: Json[];
  /** The folded rows' Workflow call ids, whose cards (`document.workflowCards`) are drawn outside
   * the fold; omitted when there are none. */
  workflows?: Json[];
  /** The folded rows' plan cards (same shape as {@link ProjectedMessage.plans}), drawn outside the
   * fold; omitted when there are none. */
  plans?: Json[];
  /** "GBot added" cards the folded rows' commands printed, hoisted out of the fold (same shape as
   * {@link ProjectedMessage.gbotCards}); omitted when there are none. */
  gbotCards?: Json[];
  /** Rows that stay outside the fold (images and similar artifacts). */
  artifacts: ProjectedMessage[];
  /** The turn's reply; omitted (not null) when the turn has none. */
  final?: ProjectedMessage;
  /** The pictures the folded work opened from disk (image sources), its rows' and those of rows
   * still on the server, drawn under the closed fold (gx-chat-core `read_images.rs`); omitted when
   * there are none. */
  readImages?: Json[];
  /** The turn's messages between agents and answers fold into its row (gx-chat-core
   * `folded_cards.rs`): the `artifacts` marked `foldedIntoWork`, then `questions`, then
   * `sentMessages` are drawn at the top of the opened row instead of after it; absent when not. */
  cardsInFold?: boolean;
};

/** Agent work set to Reduced or Quiet (gx-chat-core `transcript/grouped_work.rs`): the finished turns the
 * agent ran for one message of the user's, folded into one line. The counts, files and work are the
 * merged turns' added up; each turn keeps what stays out of the line in `turns`. */
export type GroupedWorkItem = {
  kind: 'grouped-work';
  /** `grouped:` plus the first merged turn's id. */
  id: string;
  /** "Worked for 1m 16s": the merged turns' times added up. */
  label: string;
  /** The counts beside the label; omitted when there are none. */
  stats?: WorkStat[];
  /** File change rows of every merged turn (same row shape as {@link ProjectedMessage.files}). */
  files: Json[];
  /** The file change card's header over `files`, merged per path. */
  filesCard?: Json;
  /** "N files changed" in verbose mode. */
  filesLabel: string;
  /** The same count in simple mode wording. */
  simpleFilesLabel: string;
  /** Whether the line can open at all. */
  expandable: boolean;
  /** Every merged turn's folded rows, in turn order. */
  work: ProjectedMessage[];
  /** Each merged turn's tail, in turn order, drawn after the line. */
  turns: GroupedTurn[];
  /** The pictures the merged work opened from disk, each once, drawn under the closed line;
   * omitted when there are none. */
  readImages?: Json[];
  /** What the reply's work button says under Agent work Quiet, which draws no line: "24s · 5
   * tools · 2 files" (`native/transcript/hiddenWork.tsx`); absent from an older core. */
  workButton?: string;
  /** Agent work Quiet: the id of the reply whose time row carries the work button; absent when no
   * reply has one (the button then stands on its own row after the tails) and under Reduced. */
  workCarrier?: string;
  /** As on {@link CompletedWorkItem}, for every merged turn: what folds is drawn at the top of the
   * opened line instead of in the tails; absent when not. */
  cardsInFold?: boolean;
};

/** One turn a {@link GroupedWorkItem} merged, shaped like the same-named {@link CompletedWorkItem}
 * fields. Opening the line dispatches `{type: 'loadWork', id: deferred.startId, work: deferred}`
 * once per distinct `deferred` section (several wake-up turns can share their prompt's section);
 * its load state is `document.deferredWork[deferred.startId]`, which every turn it holds reads. */
export type GroupedTurn = {
  /** The turn's own id (its `completed-work` id). */
  id: string;
  deferred?: Json;
  questions: Json[];
  sentMessages?: Json[];
  gbotCards?: Json[];
  workflows?: Json[];
  plans?: Json[];
  artifacts: ProjectedMessage[];
  /** Omitted (not null) when the turn has no reply. */
  final?: ProjectedMessage;
};

/** Quiet View (gx-chat-core `transcript/quiet_view.rs`): what of a stretch's last row stays in
 * view after its line, per turn (`turn` is its place in a `grouped-work` row's `turns`, 0 for a
 * `completed-work` row). */
export type QuietTurnTail = {
  turn: number;
  /** The ids of its `artifacts` that stay in view. */
  artifacts?: string[];
  /** Its answered questions stay in view. */
  questions?: boolean;
  /** Its plan cards stay in view (gx-chat-core `plan_card.rs`). */
  plans?: boolean;
  /** Its Antigravity helpers cards stay in view. */
  helpers?: boolean;
  /** The places in its `sentMessages` of the messages that were not sent. */
  sends?: number[];
  /** Its reply stays in view. */
  reply?: boolean;
};

/** One quiet line and the rows it holds, `start..end` of the transcript list. */
export type QuietStretch = {
  /** The line's disclosure key, `quiet:<first row's id>`. */
  key: string;
  start: number;
  end: number;
  /** A line that holds only the work item lines under a reply and no row: drawn after this row. */
  after?: number;
  /** "3 reports · 1 message sent · 3 tool calls · 1 item updated". */
  text: string;
  /** What the line says while open, without its counts (`openText`, gx-chat-core quiet_view.rs). */
  openText?: string;
  /** "1:08 to 1:09 AM" on a line reports came in on. */
  time?: string;
  /** The turn still runs: the line counts up. */
  running?: boolean;
  /** Calm Quiet View's running line: when the turn began (ms); drawn "Working · 1m 12s", counting up. */
  startedAt?: number;
  /** Starts open (Expand the last turn). */
  open?: boolean;
  /** Opening it would show nothing: it has no arrow and stays shut (gx-chat-core `quiet_contents.rs`,
   *  where the user's decision is). */
  empty?: boolean;
  tail?: { row: number; turns: QuietTurnTail[] };
  /** The keys of the work item lines the line holds, drawn at the top of the opened line. */
  cards?: string[];
  /** How the finished turns the line holds draw once it is open; absent when they draw as in the
   *  full view (gx-chat-core `QuietTurnLook`). */
  turns?: QuietTurnLook[];
  /** The reads opening the line dispatches (`{type: 'loadWork', id, work}` each): the rows still
   *  on the computer of the turns it draws straight on its rail, or of the deferred turn card
   *  `openInner` opens with it. */
  loads?: { id: string; work: Json }[];
  /** The disclosure key of the last collapsible inner group this line holds, opened alongside the
   *  line on its expanding click (gx-chat-core `quiet_inner.rs`). */
  openInner?: string;
};

/** How one finished turn's row (`completed-work`, or a Reduced `grouped-work` line) draws on an
 *  opened Quiet View line's rail (gx-chat-core `QuietTurnLook`, where the user's decision is). */
export type QuietTurnLook = {
  /** The row, an index into the transcript list. */
  row: number;
  /** The card's (or Reduced line's) title in place of "Worked for 48s": "4 tool calls". */
  title?: string;
  /** The `kind` of the stat `title` names, which the pills then leave out. */
  titleKind?: string;
  /** The title while the card is open, when it differs: "Read 1 file" for a turn of one call. */
  openTitle?: string;
  /** Its calls sit straight on the rail, with no card or line of its own. */
  flat?: boolean;
  /** "Then · 22s" before the turn whose rows start at `at` in the row's `work`. */
  marks?: { at: number; text: string }[];
};

/** An answers card drawn shut as its own small line: a row's id, or `<turn id>#questions`. */
export type QuietAnswers = {
  id: string;
  key: string;
  text: string;
  count?: string;
  open?: boolean;
  outside?: boolean;
  /** The answered page to open again (`{url, title, file?}`), for one page; absent from older cores. */
  page?: { url?: string; title?: string };
};

/** The document's `quietView`: absent where the chat has no Quiet View settings (an older computer). */
export type QuietViewDocument = {
  /** The chat's choice: its own from the View menu, else its default. */
  on: boolean;
  /** What the chat would be in without a choice of its own. */
  defaultOn: boolean;
  stretches?: QuietStretch[];
  answers?: QuietAnswers[];
};

/** A kind this build does not know, kept verbatim so one new row cannot drop the list. Draw
 * nothing for it. */
export type UnknownItem = { kind: string } & JsonObject;

/**
 * A projected message: the wire message plus everything the renderer needs to draw it without
 * re-parsing markdown. Free-form in Rust; the producer is
 * `packages/gx-chat-core/src/transcript/presentation.rs`. The keys desktop reads are typed below;
 * the rest ride along in the index signature.
 *
 * A row with `pending: true` is a placeholder that the core fills in a following frame (the
 * backfill); draw it as a skeleton of its role.
 */
export type ProjectedMessage = {
  secretAttachments?: { name: string; path: string }[];
  /** The transcript row id. Also the key every per-message action carries (`messageId`). */
  id: string;
  /** `user`, `assistant`, `reasoning`, `tool`, `system`. */
  role: string;
  /** Raw content blocks from the wire (`ChatBlock`), for anything not projected below. */
  blocks?: Json[];
  /** Epoch ms, or null. */
  timestamp?: number | null;
  /** `transcript`, `hook`, or `client` (an optimistic echo of this device's send). */
  source?: string;
  turnId?: string;
  /** A prompt sitting in the agent CLI's own queue, not handed to the model yet. */
  queued?: boolean;
  /** A client echo of an accepted send still waiting for the terminal: `{promptId, state:
   * 'queued' | 'sending' | 'reconnecting' | 'failed' | 'unconfirmed', errorMessage?, waitReason?}`; `waitReason`
   * says why gxserver still holds it once it has waited about a minute, or, when `unconfirmed`, that it left the
   * queue and the conversation doesn't show it. Desktop: `startup_delivery.rs`. */
  startupDelivery?: { promptId: string; state: string; errorMessage?: string; waitReason?: string };
  /** Markdown body with the native marks (code block headers, alerts, typed file paths).
   * Desktop: `rich_markdown.rs`, `markdown_style.rs`, `code_block.rs`. */
  text?: string;
  /** Real-text twin of `text` while Broadcast mode masks it (never drawn). */
  realText?: string;
  /** What Copy copies. Desktop: `message_actions.rs`. */
  copyText?: string;
  /** On a message the user wrote: its number in this chat (12 for M12), from gxserver (core
   * `transcript/message_numbers.rs`). Absent before message IDs existed and from an older computer. */
  messageNumber?: number;
  /** The same message's ID written from anywhere, `G9jt7.M12` (inside `referenceLink`). */
  messageRef?: string;
  /** What Copy reference copies: `[Fix the sidebar spacing](message:G9jt7.M12)` (core `copied_message_link`). */
  referenceLink?: string;
  /** What Reference in chat inserts: `[Fix the sidebar spacing](message:M12)` (core `message_link_named`). */
  referencePill?: string;
  /** A one-line slash command: the bubble draws it in monospace (core `is_slash_command_line`). */
  slashCommand?: boolean;
  /** Whether Rewind is offered on this row. Desktop: `message_actions.rs`, `rewind.rs`. */
  canRewind?: boolean;
  /** Text the per-message actions (save prompt, copy) act on. */
  actionContent?: string;
  /** The row's time label. Desktop: `transcript.rs`. */
  time?: Json;
  /** Links and file references inside `text`, with their ranges. Desktop: `markdown_links.rs`. */
  markdownReferences?: Json;
  /** A long prompt's first lines, shown with Show more until it is expanded; null when the
   * prompt is short. Core: `long_prompt.rs`. Desktop: `transcript.rs` `prompt_body`. */
  collapsedText?: string | null;
  /** Real-text twin of `collapsedText` while Broadcast mode masks it (never drawn). */
  realCollapsedText?: string | null;
  /** `markdownReferences` for `collapsedText`. */
  collapsedReferences?: Json;
  /** On a message you sent: the messages other sessions held for it with `ghostex agents send
   * --with-next` (`{label, notes: [{from, body}]}`), drawn as "2 held notes went in with this
   * message"; null on every other row. Core: `presentation.rs` `held_notes_line`. Desktop:
   * `transcript.rs` `held_notes_line`. */
  heldNotes?: Json;
  /** A reasoning row split into headline and body. Desktop: `thinking.rs`. */
  reasoning?: Json;
  /** A message from another agent, with its display name. Desktop: `inter_agent_message.rs`. */
  agentMessage?: Json;
  /** A user row that is really an inter-agent handoff. Desktop: `inter_agent_message.rs`. */
  interAgentMessage?: Json;
  /** Question / answer exchanges on this row. Desktop: `question_exchange.rs`. */
  questions?: Json;
  /** First answered page or form envelope (`{pageId, title, rows, more, withText, page?}`). */
  pageAnswers?: Json;
  /** Additional answered page/form envelopes when one message carries multiple; omitted when single. */
  extraPageAnswers?: Json[];
  /** Quiet page context for an "Ask for changes…" user message (`{pageId, title, label, pickedCount, page?}`). */
  pageChange?: Json;
  /** Messages this row's tool calls sent other agents: `{key, title, detail, body, markdown,
   * markdownReferences, failed}`. Desktop: `inter_agent_message.rs`. */
  sentMessages?: Json;
  /** The Workflow calls this row made, by call id; each one's card is `document.workflowCards[id]`.
   * Desktop: `workflow_card.rs`. */
  workflows?: Json;
  /** The plans this row proposed (Claude's `ExitPlanMode`): `{id, label, text, markdown,
   * references}`; omitted when there are none. Desktop: `plan_card.rs`. */
  plans?: Json[];
  /** "GBot added" cards this row's commands printed: `{changeId, botId, name, icon, colorHex, title,
   * removedTitle, body}`; what can change is `document.gbotCardStates[changeId]`. Desktop: `gbot_card.rs`. */
  gbotCards?: Json[];
  /** Image sources on the row (machine paths). Load bytes with `{type: 'loadImage', path}`.
   * Desktop: `images.rs`. */
  images?: Json[];
  /** The pictures this row's tool calls opened from disk, in row order (each tool row also carries
   * its own `images`); gx-chat-core `read_images.rs`. */
  readImages?: Json[];
  /** How a suppressed row is presented, or null. */
  suppressed?: Json;
  /** A `/btw` side question kept in the transcript: `{question, answer, answerMarkdown, answerReferences}`. */
  sideQuestion?: Json;
  /** A system card (compaction, errors, agent messages...), or null. Desktop: `system_cards.rs`. */
  systemCard?: Json;
  /** A failed API call the agent recorded: `{kind, title, detail, icon}`, or null. Desktop: `api_error_card.rs`. */
  apiError?: Json;
  /** File change rows. Desktop: `file_change_card.rs`, `file_change_rows` in the core. */
  files?: Json[];
  /** The file change card's header over `files` (`file_change_card` in the core). */
  fileCard?: Json;
  /** "Edited N files" in simple mode. */
  simpleFileLabel?: string;
  /** "N tool calls" in simple mode. */
  simpleToolLabel?: string;
  /** What an opened group of tool calls says: "Read 1 file" for a group of one, else `simpleToolLabel`. */
  simpleToolOpenLabel?: string;
  /** Tool call rows: `{name, label, glyph, preview, failed, status: 'done' | 'failed' | 'running',
   * failure, duration, description, hasCall, hasDetail, exchange, sentMessage, subagent}`; `failure`
   * is what a failed call reported, `duration` how long it ran ("14.3s"), `description` the line
   * the agent gave the call and `label` what the row reads (that description in every mode, else
   * `name`), each empty when unknown.
   * Desktop: `tool_run.rs`, `terminal_tool_row.rs`. */
  tools?: Json[];
  /** How the tool rows fold. Desktop: `tool_run.rs`. */
  toolFold?: Json;
  /** Whether every tool row shows without a "show more". */
  toolsShowAllRows?: boolean;
  /** Agent work Quiet: the waiting call's quiet line under kept words, keyed apart from their `tools:<id>` chevron. */
  toolsLineKey?: string;
  /** Inside a turn fold: the text owns none of its calls, which follow it at the same level. */
  toolsFlat?: boolean;
  /** A message between agents or an answers card folded into its finished turn's row
   * (`cardsInFold`), drawn at the top of the opened row instead of after it. */
  foldedIntoWork?: boolean;
  /** A running summary turn's newest row: its tool calls start open (gx-chat-core `summary_mode_turns` in `transcript/turns.rs`). */
  toolsOpen?: boolean;
  /** Settings > Chat > Tool call cards: the message's calls and edits as one card (gx-chat-core
   * `transcript/tool_card.rs`): `{entries, icons, moreIcons, count, running, stopped, title, failed,
   * failedLabel, time, foldedLabel}`. Absent with the switch off. Phone: `ToolCard.tsx`. */
  toolCard?: Json;
  /** The card the agent is still adding to, which stays open (gx-chat-core `live_card_id`). */
  toolCardLive?: boolean;
  /** A thought of the running turn, drawn as one closed line (gx-chat-core `transcript/thinking_card.rs`):
   * `live` while it is the row being written, `preview` its newest finished line, `calls` the label
   * of the calls it folds behind its line ("3 tool calls"), absent when it owns none. */
  thinkingCard?: { live: boolean; preview: string; calls?: string };
  /** A thought's one line and whether opening it shows more (gx-chat-core `thinking_row`). */
  thinkingRow?: { preview: string; expandable: boolean };
  /** The live terminal tool row synthesized from the agent's screen. Desktop: `terminal_tool_row.rs`. */
  terminalTool?: Json;
  /** A `!` command the user ran, drawn as its tool card in the user's place. Desktop: `shell_command_card` in `tool_run.rs`. */
  shellCommand?: boolean;
  /** That card's header and output (gx-chat-core's `shell_card`): `{command, fullCommand, commandBody,
   * running, status, failed, stdout, stderr, hasBody, openByDefault}`, or null. */
  shellCard?: Json;
  /** A placeholder row the backfill has not projected yet. */
  pending?: boolean;
  [key: string]: unknown;
};

// ---------------------------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------------------------

/**
 * Everything the chat screen draws, in one value (`Document` in `document/snapshot.rs`).
 * Unknown keys are carried through (`extra` in Rust), hence the index signature.
 */
export type ChatDocument = {
  // ---- transcript state -------------------------------------------------------------------

  /** Which transcript picture to draw. Desktop: `new_session_welcome.rs`, `transcript_reveal.rs`. */
  view: ViewState;
  /** `loading`, `ready`, `working`, `error`, `notFound`, `starting`. Desktop: `launch.rs`,
   * `transcript_reveal.rs`, `composer.rs`. */
  status: string;
  /** The live turn's lifecycle `{state, turnId, timestamp}`, or null. Not drawn directly. */
  lifecycle: Json;
  /** The agent's blocking question or approval request, or null. Drawn through `questionCard`.
   * Desktop: `question.rs`, `approval.rs`, `keyboard.rs`. */
  prompt: Json;
  /** Async question ids already retired on the daemon. Not drawn. */
  retiredAsyncQuestionIds?: string[];
  /** The turn is live (the Stop button, the working strip). Desktop: `send_control.rs`. */
  working: boolean;
  /** Whether the transcript keeps the newest turn open. Consumed by the core's projection. */
  transcriptWorking: boolean;
  /** The session activity gxserver presents (the same source as the sidebar spinner). */
  sessionWorking: boolean;
  /** Model and effort read off the agent's own terminal. Feeds `optionLabels`. */
  selectedOptions: Json;
  /** The blocking or failed terminal state with its choices. Desktop: `notice.rs`,
   * `terminal_dialog.rs`. */
  terminalNotice: Json;
  /** The prompt the agent handed back after an Escape, or null. Handled through effects. */
  returnedPrompt: Json;
  /** Live on-screen progress such as compaction. Drawn through `workingStrip`. */
  terminalActivity: Json;
  /** Subagents the agent is running. Drawn through `agentFleetStrip`. */
  agentFleet: Json;
  /** The agent's task list. Drawn through `agentTasksPanel`. */
  agentTasks: Json;
  /** Latched once gxserver has read this session's screen. */
  screenProbed: boolean;
  /** True while this session runs in Native (Non-CLI) mode instead of an interactive Terminal CLI. */
  nonCliMode?: boolean;
  /** Transcript agent family (`claude`, `codex`, ...), or null. */
  agent: string | null;
  agentSessionId: string | null;
  /** A draft session's agent choices, or null. */
  availableAgents: Json;
  /** Same-family accounts the session can resume under. Desktop: `actions.rs` (Switch Account). */
  switchableAgents: Json;
  /** A draft's Run on row, absent when hidden. Desktop: `run_location.rs`. */
  runLocation?: RunLocationRow;
  worktreeTray?: WorktreeTray;
  /** The session's own launch agent id. Desktop: `launch.rs`. */
  sessionAgentId: string | null;
  /** The transcript-level failure copy, or null. */
  error: string | null;
  /** Whether older history exists above the first row. Desktop: `pagination.rs`. */
  hasMore: boolean;
  /** Byte cursor after the most recently accepted history window. */
  earlierPageCursor: number;
  /** A "Load earlier" read is in flight. Desktop: `pagination.rs`. */
  loadingEarlier: boolean;
  /** Ids of turns whose reply is final (per-message actions show only there).
   * Desktop: `message_actions.rs`. */
  finalIds: string[];
  /** Pages published with `ghostex show` whose answers arrived (gx-chat-core `page_answers.rs`). */
  answeredPages?: string[];
  /** Forms and pages whose answers card is the next row after the reply asking them, so their own
   * Answered line is left out (gx-chat-core `page_answers.rs` `answers_below`, Q2995). */
  answersBelow?: string[];
  /** When each answered page was answered, worded like the time under a message, by page id
   * (gx-chat-core `page_answers.rs` `answered_times`). Absent from cores before 2026-12-26. */
  pageAnsweredAt?: Record<string, { label: string; title: string }>;
  /** Where the reader's answer to a page is, by page id, for its card's menu (gx-chat-core
   * `page_menu.rs` `answers_of`). */
  pageAnswer?: Record<string, 'sent' | 'takenBack'>;
  /** When each page not yet answered was sent, the same way (gx-chat-core `sent_times`). */
  pageSentAt?: Record<string, { label: string; title: string }>;
  /** Question pages not answered whose questions were withdrawn, some or all, by page id
   * (gx-chat-core `open_questions.rs` `withdrawn_pages`). */
  withdrawnPages?: {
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
  /** How many open questions each Live page still asks, by page id
   * (gx-chat-core `questions/open_questions.rs` `page_open_question_counts`). */
  pageOpenQuestions?: { [pageId: string]: number };
  /** Question pages and forms put off "For later" that still wait (gx-chat-core `questions/later.rs`). */
  laterQuestions?: string[];
  /** The pages the reader starred, each on the newest version of its file (gx-chat-core `questions::later::starred_page_ids`). */
  starredPages?: string[];
  /** The question forms (```questions blocks) by id (`questions/forms.rs`). */
  questionForms?: { [id: string]: Json };
  /**
   * The form or chart a Resources row opened in the sheet, or null (gx-chat-core
   * `questions/resource_modal.rs`); a form's picks are in `questionForms` under its id.
   */
  resourceModal?: ResourceModalView | null;
  /** The Previous question pill and the jumps to a question (`questions/open_questions.rs`).
   * Desktop: `open_questions.rs`. */
  openQuestions?: OpenQuestionsState;
  /** Per completed-work row id: its on-demand read is loading, or failed with a retry.
   * Desktop: `deferred_work.rs`. */
  deferredWork: { [itemId: string]: DeferredWorkRow };
  /** Claude Code workflow runs drawn as cards, by Workflow call id (gx-chat-core
   * `transcript/workflow_card.rs`); a tool row's `workflow` names its card. Omitted when none. */
  workflowCards?: { [callId: string]: Json };
  /** Each "GBot added" card's live state by change id: `{loading, undone, note, undoLabel, undoEnabled,
   * settingsEnabled, error}`; a card with none dispatches `{type: 'gbotCard', op: 'load', changeId}`. */
  gbotCardStates?: { [changeId: string]: Json };

  // ---- composer ---------------------------------------------------------------------------

  /**
   * A new coordinator's first message, typed into the agent's input box and not sent, drawn as a
   * card at the top of the chat box; absent when nothing waits. Core: `composer/first_message.rs`;
   * phone: `composer/FirstMessageCard.tsx`.
   */
  firstMessageCard?: FirstMessageCard | null;
  /** Ghostex's own prompt queue above the composer. Desktop: `queue.rs`, `send_control.rs`. */
  queue: Queue;
  /**
   * The messages the agent itself queued that Unsend is offered on, oldest first.
   * Desktop: `message_actions.rs`; the core's `composer/queue_take_back.rs`.
   */
  queueTakeBackIds: string[];
  /** The message an Unsend is taking back right now, or null. */
  queueTakeBackBusy: string | null;
  /**
   * Your messages still waiting for pictures on their way into them: a loading tile per picture,
   * and once `status` the spinner and Unsend beside the bubble (core
   * `composer/attaching.rs`). Absent when there are none.
   */
  attachingMessages?: { id: string; pictures: number; status: boolean }[];
  /**
   * Your messages still waiting out their Unsend, oldest first (core `composer/unsend.rs`): when each leaves, how
   * long it waits in all, and whether its picture still uploads. Absent when there are none.
   */
  unsending?: { id: string; dueMs: number; waitMs: number; attaching?: boolean }[];
  /** The desktop composer's key for that Unsend, which its tooltip names. */
  queueTakeBackHotkey: string;
  /** The cross-client composer draft. Desktop: `composer.rs` (incoming draft bar). */
  draft: DraftState;
  /** Placeholder text for the composer field. Desktop: `state.rs` (`ensure_input`). */
  composerPlaceholder: string;
  /**
   * The agent's guess at the next message (gx-chat-core `composer/next_message.rs`): set only while the chat box is
   * empty, the agent idle and no question open, and only Native Claude chats send one. Actions: `acceptNextMessage`,
   * `dismissNextMessage`. Phone: `cards/SuggestedPromptPill.tsx`. Absent from an older core.
   */
  composerNextMessage?: string | null;
  /**
   * The chat box holds a key or a piece of one, so the core keeps its draft off the computer and it does not follow to
   * other devices (gx-chat-core `composer/draft_sync.rs`); a small note says so. Absent when false.
   */
  draftKeptOnDevice?: boolean;
  /**
   * The chat's computer can't switch its agent or move it (14.1.0 and older; gx-chat-core `menus/chat_switch.rs`
   * `hands_off`): another agent's model and More's Handoff / Export open the Handoff sheet. Absent when false.
   */
  handsOff?: boolean;
  /** Why sending is blocked, or null. Send shows the `sendBlockedToast` query's text instead.
   * Desktop: `composer.rs`, `send_control.rs`. */
  sendWillQueue?: boolean;
  sendBlockedReason: string | null;
  /** Which toolbar controls did not fit (fold them into More actions). Desktop: `toolbar.rs`. */
  composerOverflow: ComposerOverflow;
  /** Absent from a core older than Experience. */
  composerRow?: ComposerRow;
  /** Which composer controls this host can serve. Desktop: `toolbar.rs`. */
  composerActions: ComposerActions;
  /** The note dot, stash badge and pressed states. Desktop: `composer.rs`. */
  composerChrome: ComposerChrome;
  /** The slash command Send would complete to, or null (Send then dispatches
   * `completeComposerCommand` instead of sending). Desktop: `composer.rs`. */
  composerCommand: string | null;
  /** The `@` / `$` / `/` suggestion popup, or null when closed. Desktop: `suggestions/render.rs`,
   * `suggestions/window.rs`. */
  suggestions: Json;
  /** Up/Down currently walk the sent-prompt history. Desktop: `keyboard.rs`. */
  historyActive: boolean;
  /** Attachments still uploading (the send button spins). Desktop: `attachment_previews.rs`. */
  pendingAttachments: number;
  /** A draft handed to this chat from elsewhere, offered before it replaces the text.
   * Actions: `useIncomingDraft`, `dismissIncomingDraft`. Desktop: `composer.rs`. */
  incomingDraft: IncomingDraft | null;
  /** The Saved draft pill for `incomingDraft`, pinned at the left of the pill strip, or null.
   * Desktop: `saved_draft_pill.rs`; phone: `cards/SavedDraftPill.tsx`. */
  savedDraftPill?: SavedDraftPill | null;
  /** Where a running session runs, the two-part pill at the left of the pill strip, or null (a draft, no
   * answer yet, a computer too old for the read). Absent from an older core.
   * Desktop: `where_pill.rs`; phone: `cards/WherePill.tsx`. */
  wherePill?: WherePill | null;
  /** The Boosts (gx-chat-core `extras/boosts.rs`): the strip's Boost pill and its menu, every Boost
   * with its prompt, and the open prompt editor; null while the computer has none
   * (older, or not answered yet). Absent from an older core. Phone: `cards/Boosts.tsx`. */
  boosts?: BoostsDocument | null;
  /** The Ask-on-Enter compact-before-sending offer (`composer/compact_prompt.rs`), present when
   * the chat is long and its prompt cache has expired. Absent from an older core or older computer. */
  compactBeforeSend?: CompactBeforeSendOffer | null;
  /** The "Switch to Native" strip chip and `•••` menu offer (`extras/native_switch.rs`, `Q4768`–`Q4772`). */
  nativeSwitch?: NativeSwitchOffer | null;
  /** The session note sheet. Desktop: `note.rs`. */
  note: NoteState;
  /** The Catch me up button and card (`composer/catch_up.rs`). Desktop: `catch_up.rs`. */
  catchUp?: CatchUpState;
  filesLinks?: FilesLinksState;
  /** The History pill's list of the messages the user sent (`composer/sent_history.rs`). Desktop:
   * `sent_history.rs`. Absent from an older core. */
  sentHistory?: SentHistoryState;
  /** Timings both renderers share. Desktop: `send_control.rs`. */
  interaction: Interaction;
  /** The toast drawn in the Scroll to bottom pill's place: `notice` while a first Escape waits,
   * `error` (red) for "Agent was interrupted". Absent otherwise. Desktop: `scroll_bottom.rs`. */
  interruptToast?: { text: string; tone: 'notice' | 'error' } | null;
  /** The More actions menu's host rows. Desktop: `actions.rs`. */
  hostActions: HostActionRow[];
  /** The Side chat prefix (`/btw `) when the agent takes side questions, else null (`side_chat.rs`). */
  sideChat?: string | null;
  /** More actions > Skills: the Ghostex skills the agent has installed (core `ghostex_skills.rs`). */
  ghostexSkills?: GhostexSkill[];

  // ---- questions and notices --------------------------------------------------------------

  /** The blocking question card. Desktop: `question.rs`, `approval.rs`. */
  questionCard: QuestionCard;
  /** The card a safety check stop leaves above the chat box, or null. Desktop: `safety_stop.rs`. */
  safetyStop?: SafetyStop | null;
  /** The async question strip a working agent shows. Desktop: `async_questions.rs`. */
  asyncQuestions: AsyncQuestions;
  /** Whether the terminal notice card shows. Desktop: `notice.rs`. */
  noticeVisible: boolean;
  /** The failed queue row the visible card stands for, whose own line then gives way to the card. */
  sendFailureCardPromptId?: string | null;
  /**
   * The card under each waiting or failed message, by its `startupDelivery.promptId`: `{ promptId, level, icon, title, sentence,
   * buttons, menu }` (`level` is `working`, `needs` or `failed`; each button or row is `{ id, label, icon?, primary?, command }`).
   * `details` is the reason as it came, there while the card's Details are open.
   * Core: `composer/delivery_card.rs`. Absent from an older core.
   */
  deliveryCards?: { [promptId: string]: Json };
  noticeError?: string | null;
  /**
   * The approval answer the drawn notice or approval card waits on (`card` is `notice` or `prompt`): the card stays dimmed and held
   * with a spinner and `sending` until its prompt is gone. Core: `questions/pending_approval.rs`.
   */
  approvalPending?: { label: string; card: 'notice' | 'prompt'; sending: string } | null;
  /** The last refused operation's message. Desktop: `composer_not_ready.rs`, `composer.rs`. */
  operationError?: string | null;
  /** The refusal's code, so the composer can draw its not-ready card instead of an error line. */
  operationErrorCode: string | null;
  /** How the refusal is drawn (gx-chat-core `session/error_card.rs`): tone `error` or `wait`, a one-line title, the
   * status chip, and the whole message for the opened card (empty when the title says it all). Desktop: `error_card.rs`. */
  operationErrorCard?: { tone: string; title: string; chip: string; detail: string };
  /** The card above the chat box while the session's computer is offline (gx-chat-core
   * `session/computer.rs`): "Windows PC is offline · last seen 2h ago" and Retry, or
   * "… isn't answering · checking…" with a spinner. */
  computerNotice?: { title: string; detail?: string; checking?: boolean };
  /** The project's GitHub issues address (`https://github.com/<owner>/<repo>/issues/`) a
   * `ghostex-issue:<n>` link in the Markdown points at; absent without a GitHub remote, whose
   * links draw as plain `#<n>` (gx-chat-core `transcript/issue_links.rs`). */
  issueLinkBase?: string;
  /** With an `unreachable` refusal of a send: the mode (`send`, `queue`, `compact`) Retry submits the box with,
   * under the failed call's own `sendRequestId`. Desktop: `composer.rs` `unreachable_retry`. */
  operationErrorResend?: string | null;

  // ---- options, model picker, accounts ----------------------------------------------------

  /** The pill labels under the composer. Desktop: `option_pills.rs`, `toolbar.rs`. */
  optionLabels: Json;
  /** The menus behind those pills. Desktop: `option_menu/window.rs`, `option_pills.rs`. */
  optionMenus: Json;
  /** The session's option state and catalog. Not drawn directly. */
  sessionOptions: Json;
  /** The model menu's inputs. Not drawn directly. */
  modelMenuContext: Json;
  /** The projected model menu, or null when closed. Desktop: `option_menu/model_menu/`. */
  modelMenu: Json;
  /** Provider the model pills belong to; absent before the agent is known. */
  modelProvider?: string | null;
  /** The queued model selection and its outbox. Not drawn directly. */
  modelSelection: Json;
  /** The card above the composer while a failed model change holds queued messages
   * (`{tone, title, body, detail, note, action, heldCount}`); `body` is the plain sentence and `detail`
   * the diagnostic behind Details. Absent otherwise. Desktop: `model_hold_card.rs`. */
  modelHoldCard?: Json;
  /** The option dispatch in flight, or null. */
  optionDispatchId: string | null;
  /** The accounts read; absent until it answers. Desktop: `option_menu/accounts.rs`. */
  accounts?: Json;
  accountError?: string | null;
  /** The account switch's progress. */
  accountStatus: AccountStatus;
  /** The accounts panel (Switch Account), or null. Desktop: `option_menu/window.rs`, `notice.rs`. */
  accountPanel: Json;
  /** The account switch card, or null. Desktop: `account_switch_card.rs`. */
  accountSwitchCard: Json;
  /** The open API error card with gxserver's retry (`{messageId, kind, icon, tone, title, detail, status, actions}`), or null. Desktop: `api_error_card.rs`. */
  apiErrorCard?: Json;
  /** Handover heading color strength, 0 to 99 percent; absent at full colour
   * (gx-chat-core `transcript/marked_sections.rs` `heading_strength`). */
  markedHeadingStrength?: number;
  /** Text strength, 10 to 100 percent; absent at 0%, today's colour
   * (gx-chat-core `transcript/text_strength.rs` `text_strength`). */
  chatTextStrength?: number;
  /** The chat look settings (gx-chat-core `transcript/chat_look.rs`); absent while every one is
   * Default, today's chat. `messageLayout` is already the effective layout: Your messages Band
   * publishes `left`. */
  chatLook?: ChatLook;
  /** The agent a final reply's sender line names, present only while Show who sent each message is on. */
  replySender?: { name?: string; icon?: string | null };
  /** The switch gxserver reports, or null. */
  accountSwitch: Json;
  /** A model selection waiting on the agent. */
  pendingModelSelection?: Json;

  // ---- context ----------------------------------------------------------------------------

  /** The context meter under the composer, or null. Desktop: `context_meter.rs`. */
  contextMeter: Json;
  /** The context rows editor, or null when closed. Desktop: `context_editor/`. */
  contextEditor: Json;

  // ---- panels and extras ------------------------------------------------------------------

  /** The working word and live activity the working card reads them from (`workingCard`). */
  workingStrip: WorkingStrip;
  /** The agent terminal's last lines. Desktop: `terminal_ready.rs`, `composer_not_ready.rs`. */
  terminalTail: TerminalTail;
  /** The agent fleet strip, or null. Desktop: `agent_fleet.rs`. */
  agentFleetStrip: Json;
  /** The task panel, or null. Desktop: `agent_tasks.rs`. */
  agentTasksPanel: Json;
  /** A coordinator's Threads panel, or null. Desktop: `coordinator_threads.rs`. */
  coordinatorThreadsPanel: Json;
  /** A coordinator's board (gx-chat-core `extras/coordinator_board.rs`), or null. Desktop: `coordinator_board.rs`. */
  coordinatorBoard?: Json;
  /** The Side chats pill's sheet (gx-chat-core `extras/side_chats.rs`), or null. */
  sideChatsPanel?: Json;
  /** A side chat's own bar: `{ parentSessionId, parentTitle }`, or null for any other chat. */
  sideChatOf?: Json;
  /** The private secret request cards (gx-chat-core `extras/secret_requests.rs`), empty when none. Desktop: `secret_request.rs`. */
  canAttachSecret?: boolean;
  secretRequests?: Json;
  /** The cards above the chat box the core makes itself, Agent not responding and Branch changed (gx-chat-core `extras/composer_cards.rs`), empty when none. Desktop: `composer_cards.rs`. */
  composerCards?: Json;
  /** Coordinators v2 rollout summary (`coordinatorThreads.v2Upgrade`). */
  coordinatorV2?: Json;
  coordinatorControl?: boolean;
  /**
   * Ghostex Collab (gx-chat-core `extras/collab.rs`): who watches and types, the owner's "Message from"
   * cards (`cards`: `{ id, title, text, images, busy, answers?, extraAnswers? }`), or null while the chat is not shared.
   * Desktop: `collab.rs`.
   */
  collab?: Json;
  /** A coordinator's threads' relayed approval cards (gx-chat-core `extras/relayed_approvals.rs`), empty when none. Desktop: `relayed_approval.rs`. */
  relayedApprovals?: Json;
  /** A coordinator's work item cards (gx-chat-core `extras/work_cards/cards.rs`), drawn under their replies. */
  workCards?: Json;
  /** The dock above a coordinator's chat box (gx-chat-core `work_cards::dock`): `{cards, line}` or null. */
  workDock?: Json;
  /** How each work ask settled in the last hour went, by dock row key (gx-chat-core `work_cards::settled_asks`): `"answered"` or `"withdrawn"`. Absent from cores before 2026-11-14. */
  workAsksSettled?: Json;
  /** The question tags work items ask (gx-chat-core `card_tags`): such a one-click question is drawn as its ask card only. */
  workAskTags?: Json;
  /** A thread's "Approved from <coordinator>" lines, empty when none. Desktop: `relayed_approval.rs`. */
  /** The approval the agent waits on is a `workDock` row: which card steps aside (gx-chat-core `extras::dock_approvals`). */
  approvalInDock?: 'notice' | 'prompt' | null;
  /** An Inbox row's reply arrow goes straight to the chat box (Settings > Chat > Inbox reply arrow, `chatInboxReplyArrow` set to `chat`); absent from an older core. */
  inboxReplyInChat?: boolean;
  /** A coordinator's worker thread: messages between agents draw as bubbles, thread reports start opened (gx-chat-core `extras::agent_message_bubbles`). */
  agentMessageBubbles?: boolean;
  /** The background tasks the agent left running, or null; the Background pill's sheet. Desktop: `background_tasks.rs`. */
  backgroundTasksPanel: Json;
  /** The working card's pills, each opening the menu of one of the panels above. Desktop: `chat_pills.rs`. */
  chatPills: ChatPill[];
  /** Script extensions' HTML slots above the chat box for this session (gx-chat-core `extras/chat_extensions.rs`); absent from an older core. */
  chatExtensionSlots?: ChatExtensionSlot[];
  /** The chat extension action waiting for its answer, or null; the Extensions pill reads "<title>…" meanwhile. */
  chatExtensionBusy?: { extension: string; action: string; title: string } | null;
  /** An answer's Undo toast while it is due, raised once per `id`; its Undo sends `command`. */
  chatExtensionUndo?: { id: number; text: string; remainingMs: number; command: UserAction } | null;
  /** The view level as a status chip at the left of the pill strip, unless it is Normal (gx-chat-core `view_chips`). */
  viewChips?: ViewChip[];
  /** Quiet View's lines (gx-chat-core `transcript/quiet_view.rs`; `native/transcript/quietView.tsx`). */
  quietView?: QuietViewDocument;
  /** The working card right above the composer. Desktop: `working_card.rs`. */
  workingCard?: WorkingCard;
  /** The subagent viewer header state, or null when closed (its rows come in `subagentSplice`).
   * Desktop: `subagent_view.rs`. */
  subagent: Json;
  /** Transcript search, or null when closed. Desktop: `search.rs`. */
  transcriptSearch: Json;
  /** The fork branch picker, or null. Desktop: `fork_branches.rs`. */
  forkBranches: Json;
  /** The Save to Markdown sheet, or null. Desktop: `save_markdown/`. */
  saveMarkdown: Json;
  /** The rewind confirmation, or null. Desktop: `rewind.rs`. */
  rewind: Json;
  /** Whether this host can rewind at all. Desktop: `message_actions.rs`. */
  rewindAvailable: boolean;
  /** Whether rewinding is allowed right now. */
  rewindEnabled: boolean;
  /** Fork from here on a prompt or a reply (absent from an older core, read as false). */
  forkFromMessageAvailable?: boolean;
  /** Message ids that already have a saved prompt. Desktop: `message_actions.rs`. */
  savedPrompts: { [messageId: string]: Json };
  /** Read aloud's controls (core `read_aloud/document.rs`): the reply row and the ⋯ menu rows. */
  readAloud?: ReadAloudState;
  /** Latest screen reader announcement for the open, focused chat (core `announcements.rs`). */
  announcement?: ChatAnnouncement | null;

  // ---- modes and loading ------------------------------------------------------------------

  /** One row per turn. Desktop: `toolbar.rs`. */
  summaryMode: boolean;
  /** The chat's one view level (gx-chat-core `transcript/view_level.rs`); draw from this, not the records. */
  viewLevel?: 'summary' | 'normal' | 'detailed';
  /** Live page cards start folded to a single compact row in Summary view (gx-chat-core `view_level::collapse_page_cards`). */
  collapsePageCards?: boolean;
  /** The user's verbose override, or null to follow the setting. Desktop: `appearance.rs`. */
  verboseOverride: boolean | null;
  /** Headline and detail of an empty transcript. Desktop: `new_session_welcome.rs`. */
  emptyState: EmptyState;
  /** The greeting a brand new session shows, or null. Desktop: `new_session_welcome.rs`. */
  newSessionWelcome: NewSessionWelcome | null;
  /** Ask Ghostex AI's welcome card in place of the welcome's headline and tips; absent from older cores and every other chat. Desktop: `chief_welcome.rs`. */
  chiefWelcome?: ChiefWelcome | null;
  /** A GBot chat's desk above the transcript; absent from older cores and every other chat. Desktop: `gbot_desk.rs`. */
  gbotDesk?: GbotDesk | null;
  /** `blank`, `indicator` or `retry` while loading; null otherwise. Desktop: `transcript_reveal.rs`. */
  loadingStage: string | null;
  /** What the loading hold says once a read runs long, above its Try now button; null while it
   * stays blank. Desktop: `transcript_reveal.rs`. */
  loadingNotice?: LoadingNotice | null;
  /** The loading hold draws the skeleton rows: Ghostex is not answering and the core is retrying.
   * Desktop: `transcript_reveal.rs`. */
  transcriptSkeleton?: boolean;
  /** The line above the chat box while the chat shows its saved copy and Ghostex has not answered
   * yet; null otherwise. Absent from an older core. Desktop: `saved_copy_line.rs`. */
  savedCopy?: SavedCopyNotice | null;
  /** The line on the chat box while a typed `/clear` waits for the next message, with the button that takes it back
   * (core `composer/clear_arm.rs`). Desktop: `clear_armed.rs`. */
  clearArmed?: { text: string; keepLabel: string } | null;
  skillsLoading: boolean;
  filesLoading: boolean;
  /** A preview's own display settings; absent on a real session. */
  previewSettings?: JsonObject;

  [key: string]: unknown;
};

/** The document's `readAloud` key. */
export type ReadAloudState = {
  /** Draw the controls at all: the computer has Read aloud on and the phone has a voice. */
  available: boolean;
  /** The ⋯ menu's Auto-read row is checked. */
  autoRead: boolean;
  /** Something of this chat is being read: the ⋯ menu shows Stop reading. */
  speaking: boolean;
  /** The reply being read, whose row reads Stop reading. */
  speakingId: string | null;
  /** Why Auto-read is quiet for now, or null. */
  autoReadHeld: 'voiceConversation' | 'dictation' | null;
};

export type ViewState = {
  /** `ready`, `empty`, `loading`, `starting`, `notFound`, `error`. */
  kind: string;
  isWorking?: boolean | null;
  error?: string | null;
};

export type EmptyState = { title: string; detail: string; action?: string };

export type LoadingNotice = { title: string; detail: string; action: string };

/** `updating` (drawn with a spinner) or `busy`; `action` is the Try now label, empty while none. */
export type SavedCopyNotice = { stage: 'updating' | 'busy' | string; title: string; action: string };

export type NewSessionWelcome = {
  /** The agent's display name, or null when unknown. */
  agentName: string | null;
  /** The agent mark, or null. */
  icon: string | null;
  /** False once a notice or question card takes the space below the mark. */
  showTitle: boolean;
  title: string;
};

export type DeferredWorkRow = { loading: boolean; error?: string | null };

/** The `firstMessageCard` key (core `composer/first_message.rs`): every word the card shows is here. */
export type FirstMessageCard = {
  title: string;
  /** "In the agent's input box, not sent" while it sits there, else "Not sent yet". */
  note: string;
  /** The whole message. */
  text: string;
  /** The message without its blank lines, for the collapsed card. */
  preview?: string;
  inBox: boolean;
  /** Show all is open. */
  expanded: boolean;
  /** The lines shown before Show all. */
  collapsedLines: number;
  /** How many non-empty lines the message has. */
  lines: number;
  /** Start or Edit in flight. */
  busy: boolean;
  startLabel: string;
  editLabel: string;
  showAllLabel: string;
  showLessLabel: string;
  placeholder: string;
  /** "Low effort might give a degraded experience." while the effort it would start on is Low or below; absent from an older core. */
  degradedText?: string | null;
  /** The user confirmed that model and effort. */
  degradedConfirmed?: boolean;
  confirmLabel?: string;
  confirmedLabel?: string;
  /** Start waits for Confirm. */
  startBlocked?: boolean;
};

export type Queue = {
  capabilities: QueueCapabilities;
  /** Authoritative order, head first. */
  prompts: QueuedPrompt[];
};

/** `supported` stays false until a read carries a queue; hide every queue control until then. */
export type QueueCapabilities = {
  supported: boolean;
  canQueue: boolean;
  canEdit: boolean;
  canRemove: boolean;
  canReorder: boolean;
  canRetry: boolean;
  canSendNow: boolean;
  canSyncDraft: boolean;
};

export type QueuedPrompt = {
  id: string;
  /** A normal send held during startup: drawn in the transcript, not above the composer. */
  startupSend?: boolean | null;
  text: string;
  /** Real-text twin of `text` while Broadcast mode masks it (never drawn). */
  realText?: string;
  /** `queued`, `sending`, `failed`. */
  state: string;
  /** Why the delivery failed, only when `state` is `failed`. */
  errorMessage?: string | null;
  /** Why gxserver still holds a waiting row, once it has waited about a minute. */
  waitReason?: string | null;
  /** The status chip's few words for `waitReason` (server wait_reason.rs; "Waiting" from an older one). */
  waitLabel?: string | null;
  createdAt: string;
  updatedAt: string;
  /** The one line the row shows. */
  preview: string;
  /** Real-text twin of `preview` while Broadcast mode masks it (never drawn). */
  realPreview?: string;
  /** "+4 lines" when the message has more lines than the row shows (core `queue_row_more`). */
  moreLines?: string;
  /** The whole message, shown on a press when `moreLines` is set. */
  fullText?: string;
  /** Real-text twin of `fullText` while Broadcast mode masks it (never drawn). */
  realFullText?: string;
  /** The pictures the message carries, in the chat box tiles' shape (core `queue_row_pictures`); absent without. */
  images?: QueuedPicture[];
  /** "1 picture", "3 pictures": the row's picture chip. */
  picturesLabel?: string;
  /** The popup a tap on the row opens: its title and the whole message (core `queue_row_detail`). */
  detailTitle?: string;
  detailText?: string;
  /** `detailText` marked as a sent prompt's bubble is, so a picture written into it draws as its thumbnail (core `queue_row_detail_markdown`); absent from an older core. */
  detailMarkdown?: string;
  /** Real-text twin of `detailMarkdown` while Broadcast mode masks it (never drawn). */
  realDetailMarkdown?: string;
  /** `detailMarkdown`'s reference pills, a message's `markdownReferences` shape. */
  detailReferences?: unknown[];
  /** The sheet's picture tiles: `images` without those `detailMarkdown` already draws. */
  detailImages?: QueuedPicture[];
  /** The row's controls are held while it is mid-flight. */
  busy: boolean;
  /** The user paused it: it stays at the bottom of the queue and never sends on its own. Absent from an older gxserver. */
  paused?: boolean;
  /** Whether the row offers Pause or Resume (core `composer::document::queue`); absent from an older core. */
  canPause?: boolean;
  [key: string]: unknown;
};

/** A picture as the chat box tiles and the viewer read it: `{ transport: 'read', path, label, alt }`. */
export type QueuedPicture = { transport?: string; path?: string; label?: string; alt?: string; [key: string]: unknown };

export type DraftState = {
  /** This client's opaque id. */
  clientId: string;
  /** False means local-only drafts. */
  canSync: boolean;
  /** The latest draft gxserver reported from any device, or null. */
  synced: Json;
};

export type ComposerOverflow = { overflowed: string[]; optionsOverflowed: boolean };

/**
 * What the chat box row leaves out (Settings › Experience, gx-chat-core `composer/row.rs`): controls that sit in •••
 * (`folded`), no context ring, and why the terminal reads not ready while its button is off the row.
 */
export type ComposerRow = {
  folded?: string[];
  hideContextRing?: boolean;
  terminalIssue?: string;
};

export type ComposerActions = {
  summary: boolean;
  note: boolean;
  stash: boolean;
  attach: boolean;
  terminal: boolean;
  /** Files and links: the session has a conversation to list. Absent from an older core. */
  files?: boolean;
};

export type ComposerChrome = {
  notePresence: boolean;
  notePressed: boolean;
  /** The stash button's count as TEXT (`"1"`..`"9"`), or null when nothing is stashed. */
  stashBadge: string | null;
  summaryPressed: boolean;
};

export type NoteState = { open: boolean; value: string; saved: string; edited: boolean; loading: boolean };

/** `enabled` shows the composer's button; `markdown` has its marked sections tagged like a reply's. */
export type CatchUpState = {
  enabled: boolean;
  /** The composer shows the button: `enabled` and the chat box is empty. */
  button: boolean;
  open: boolean;
  loading: boolean;
  markdown: string;
  /** Real-text twin of `markdown` while Broadcast mode masks it (never drawn). */
  realMarkdown?: string;
  references: Json[];
  copyText: string;
  error: string | null;
  caption: string | null;
  /** Real-text twin of `caption` while Broadcast mode masks it (never drawn). */
  realCaption?: string;
};

/**
 * The Ask-on-Enter compact-before-sending offer (`composer/compact_prompt.rs`): present whenever a
 * long chat's prompt cache has expired and compacting first is offered. When `open` is `true`,
 * the confirmation card is shown above the chat box.
 */
export type CompactBeforeSendOffer = {
  open: boolean;
  tokens: number;
  tokensLabel: string;
  title: string;
  detail: string;
  /** What the countdown runs when it ends: the user's last pick (`send` before any). */
  choice?: 'compact' | 'send';
  /** Whole seconds left while the countdown runs; absent once the user typed or pressed the card. */
  countdownSeconds?: number | null;
  /** The label the button for `choice` shows while counting, e.g. "Compacting in 4s". */
  countdownLabel?: string | null;
  /** The opening whose countdown ran out: run `choice` once per new value, as if its button was pressed. */
  autoRun?: number | null;
};

/** The "Switch to Native" strip chip and `•••` menu offer (`extras/native_switch.rs`, `Q4768`–`Q4772`). */
export type NativeSwitchOffer = {
  family: string;
  agentName: string;
  showChip: boolean;
  queued: boolean;
  /** While queued: what the switch waits on and how to cancel it (two lines), shown when the
   * chip's (i) is tapped (gx-chat-core `extras/native_switch.rs`). Absent from older cores. */
  queuedTooltip?: string;
  nativeDefault: boolean;
  showMenuItem: boolean;
};

/** One Files and links row (core `composer/files_links.rs`). `icon` is photo, file, folder or link; `open` is the
 * action a tap runs, unless `image` is a picture the viewer can show; `jumps` are `{label, tooltip, command}`. */
export type FilesLinksRow = {
  key: string;
  label: string;
  detail: string;
  icon: string;
  tag: string | null;
  meta: string;
  open: Json;
  image: Json | null;
  jumps: { label: string; tooltip: string; command: Json }[];
  /** The file's or folder's path, for Copy Path; absent for a web link. */
  path?: string;
};

export type FilesLinksGroup = { key: string; title: string; rows: FilesLinksRow[] };

export type FilesLinksSection = {
  id: string;
  label: string;
  count: number;
  groups: FilesLinksGroup[];
  moreLabel: string;
  moreCount?: number;
};

/** The Files and links card: every attachment, file and link the session (and a coordinator's threads) mentioned. */
export type OpenQuestionsState = {
  /** Unanswered forms and question pages. */
  count: number;
  /** What the ? pill counts and shows for: the unanswered questions the dock cannot show. */
  pillCount?: number;
  /** The pill's text: "❓ 2 · Previous question ↑". */
  text: string;
  accessibilityLabel: string;
  /**
   * The newest unanswered form's or page's id, or null when none waits. A change without `count`
   * dropping means a new question arrived, which pings the pill (`ChatPills.tsx`).
   */
  newest?: string | null;
  /**
   * Scroll to `item` once per `revision`, then highlight `target` (a form's or page's id);
   * `question` is the tag a Q-tag link named, the form question the jump lands on.
   */
  jump: { revision: number; item: number; target: string; question?: string | null } | null;
  /** Every form and question page in the list; the pill shows while this is above zero. */
  total?: number;
  /** How many rows `sections` leaves out (the list pages); "Show more" while above zero. */
  remaining?: number;
  /** The list's header detail: "2 unanswered · 1 for later". */
  summary?: string;
  /** The ? pill's list for the picked filter, in order, each only when it has rows (newest first). */
  sections?: QuestionListSection[];
  /** All, Pages, Forms and Visuals over the list, each with its count. */
  filters?: { id: 'all' | 'html' | 'qa' | 'charts'; label: string; count: number }[];
  /** The picked filter's id; `questionListFilter` picks one. */
  filter?: string;
};

/** One folding section of the ? pill's list (gx-chat-core `questions/open_questions.rs`). */
export type QuestionListSection = {
  id: 'unanswered' | 'later' | 'answered' | 'withdrawn' | 'pages' | 'charts';
  title: string;
  count: number;
  rows: QuestionListRow[];
  /** How many of this group's rows the page cut: its own "Show more" sits under its rows. */
  remaining?: number;
};

/** The Resources sheet's item (`document.resourceModal`). */
export type ResourceModalView = {
  id: string;
  /** `form` or `chart`. */
  kind: 'form' | 'chart';
  title: string;
  /** Where it stands: `waiting`, `later`, `answered`, `withdrawn`, `canceled` or `other`. */
  status: string;
  /** It is being read back from the transcript. */
  loading: boolean;
  /** Why it could not be read; empty when it could. */
  missing: string;
  /** A chart's source. */
  source: string;
  /** Real-text twin of `source` while Broadcast mode masks it (never drawn). */
  realSource?: string;
  /** Go to chat is loading earlier messages. */
  going: boolean;
};

/** One form or question page in the list; a tap sends `jumpToQuestion`. */
export type QuestionListRow = {
  id: string;
  /** `form` (Q&A), `page` (HTML) or `chart`. */
  kind: 'form' | 'page' | 'chart';
  title: string;
  tags: string[];
  /** "14:03", "yesterday at 09:12"; empty when unknown. */
  time: string;
  /** How long ago ("now", "4m", "26h", "3d") as of the document; `atMs` lets the list keep it current. */
  age?: string;
  /** Epoch milliseconds it was asked at, when the transcript says. */
  atMs?: number | null;
  /**
   * Where it stands: `waiting`, `later` (put off For later, still unanswered), `answered`, `seen`
   * (a page that only waited to be seen, done with), `withdrawn`, `canceled` (removed by the reader
   * without an answer), `unread` or `opened` (a page that asks nothing and is not marked Seen),
   * or `other` for a chart or any other page.
   */
  status?: 'waiting' | 'later' | 'answered' | 'seen' | 'withdrawn' | 'canceled' | 'unread' | 'opened' | 'other';
  /** The thread that posted this page, on a row of a coordinator's Thread pages group. */
  thread?: string;
  /** A page the reader starred: the row shows a yellow star (Resources' Starred filter lists it). */
  starred?: boolean;
  timeTitle: string;
};

/** One sent message's card in the History list (core `composer/sent_history.rs`). */
export type SentHistoryItem = {
  id: string;
  timestamp: number | null;
  /**
   * The Live pages and forms the message answered, each one line (`Answered “Receipt layout” page`) in place of the
   * answers' envelope; `open` is the action that opens the page or shows the form. Absent from older cores and on a
   * message of words alone.
   */
  answered?: {
    id: string;
    /** `page` (a Live page) or `form` (a question form in the chat); absent from older cores, which read as a page. */
    kind?: 'page' | 'form';
    label: string;
    open: Json;
  }[];
  /** The words, links read as their labels, cut long; without the answers, so empty for a message that only answered. */
  preview: string;
  /** `{label, title}`: "14:03" and the full date. */
  time: { label?: string; title?: string };
  /** The pictures, as the transcript's image sources. */
  images: Json[];
  files: { label: string; path: string }[];
  /** What Copy puts on the clipboard. */
  copyText: string;
  /** What "Put back in the chat box" puts there: the words and the pictures' markers; empty when there is nothing to put back. */
  draft: string;
  /** Copy reference's link, for a numbered message. */
  referenceLink?: string | null;
  /** Reference in chat's inline pill, for a numbered message of the main chat. */
  referencePill?: string | null;
  /** From before the chat's agent, project or computer last changed: it can't be rewound to. */
  beforeChange?: boolean;
};

export type SentHistoryState = {
  /** The chat has a sent message: the History pill shows. */
  enabled: boolean;
  open: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  query: string;
  filters: { id: string; label: string; active: boolean }[];
  /** Oldest first. */
  items: SentHistoryItem[];
  hasMore: boolean;
  caption: string;
  emptyLabel: string;
  /** The search field's hint, naming a message number the list holds (absent from older cores). */
  searchPlaceholder?: string;
  /** Where the transcript scrolls, once per `revision`. */
  jump: { item: number; revision: number } | null;
};

export type FilesLinksState = {
  enabled: boolean;
  open: boolean;
  loading: boolean;
  error: string | null;
  query: string;
  /** The list is long enough for the filter box. */
  filter: boolean;
  sections: FilesLinksSection[];
  caption: string;
  emptyLabel: string;
  /** Where the transcript scrolls, once per `revision`. */
  jump: { item: number; revision: number } | null;
};

export type Interaction = { queueLongPressMs: number; stopButtonCooldownMs: number };

export type IncomingDraft = { content: string; version?: Json; [key: string]: unknown };

/** gx-chat-core `SavedDraftPill` (extras/chat_pills.rs `saved_draft_pill`). */
export type SavedDraftPill = {
  /** "Saved draft", where the strip has room. */
  label: string;
  /** "Draft", where it is narrow; narrower still the pill is its icon alone. */
  shortLabel: string;
  ariaLabel: string;
  /** "from another device or the terminal". */
  detail: string;
  /** The draft's first 600 characters. */
  preview: string;
  /** "Replaces what's in the box" while Use draft would replace typed text, else empty. */
  hint: string;
};

/** gx-chat-core `extras/where_pill.rs` `document`: where the session runs. */
export type WherePill = {
  project: string;
  /** A Main Hub session: the project reads "Main Hub" and the pill wears its flower (older cores send none). */
  mainHub?: boolean;
  machine: {
    /** `this`, `remote` (another computer), `cloudBox` or `box` (an agentbox). */
    kind: 'this' | 'remote' | 'cloudBox' | 'box' | string;
    /** The computer's name, "Cloud Box" or "<provider> box". */
    name: string;
    provider?: string | null;
    serverId?: string | null;
    offline?: boolean;
  };
  /** The checkout's branch, or null (no git). Off a branch (a detached HEAD) it is null too, or
   * "No branch" with `detached` while the branch half can pick one (`branchMenu`). */
  branch: string | null;
  detached?: boolean;
  /** The session runs in a worktree: the branch's icon is a fork. */
  worktree: boolean;
  /**
   * The branch half opens a branch list (core `extras/branch_picker.rs`), or null while it only
   * shows (an older computer, a session in a box; older cores send none). `{type: 'wherePill', do:
   * 'branches'}` reads the list again and `revision` moves on when the answer lands. `rows` are
   * the new chat's branch menu rows (`{label, detail, checked, section, command}`), `create` the
   * search's "Create <name> from <from>", `busy` a switch in flight.
   */
  branchMenu?: {
    loading: boolean;
    revision: number;
    busy: boolean;
    rows: { [key: string]: unknown }[];
    create?: { from: string; command: { [key: string]: unknown } } | null;
  } | null;
  /** The chat can go to another project or computer from here (gx-chat-core `extras/chat_move.rs`). */
  movable?: boolean;
  ariaLabel: string;
  /** The details: the project and computer as the header, then one row per other fact. */
  card: { title: string; subtitle: string; rows: WherePillRow[]; icon?: 'folder' | 'mainHub' | string };
};

/** One row of the where pill's details: a Tabler icon name, its label, its value and a muted detail.
 * `copy` is what a tap copies (`{type: 'wherePill', do: 'copy', row: id}`), absent when there is
 * nothing to copy; the Folder row's `buttons` are Copy path and Open folder. */
export type WherePillRow = {
  id: string;
  icon: string;
  label: string;
  value: string;
  detail?: string;
  copy?: string;
  buttons?: WherePillButton[];
};

/** A small icon button at the end of a details row: `copyPath` or `openFolder`. */
export type WherePillButton = { id: string; icon: string; label: string; action: Json };

/** One More actions row. `group` is `agent` or `session`. Pressing it is an app-shell action. */
export type HostActionRow = {
  id: string;
  label: string;
  hotkey?: string | null;
  group: string;
  [key: string]: unknown;
};

/** One row of More actions > Skills (core `composer/ghostex_skills.rs`). */
export type GhostexSkill = { name: string; description?: string | null; invocation?: string | null };

export type ApprovalTextSpan = { kind: 'text' | 'marker' | 'gap'; text: string };

export type ApprovalDisplay = {
  short?: ApprovalTextSpan[];
  /** A smaller start + gap + end for the sessions screen's quick approval card. */
  compact?: ApprovalTextSpan[];
  full: ApprovalTextSpan[];
  hasHidden?: boolean;
  hiddenCount?: number;
  omittedChars?: number;
  previewText: string;
  fullText: string;
};

export type ApprovalCardDisplay = {
  command?: ApprovalDisplay;
  detail?: ApprovalDisplay;
  reason?: ApprovalDisplay;
  /** What the computer left out of the command before it reached the card, said under it. */
  commandCut?: string;
};

export type SafetyStop = {
  title: string;
  text: string;
  /** Empty while the summary for a new chat is being written. A press sends `questionOption` with its index. */
  options: { label: string; primary: boolean }[];
  busy: boolean;
  reconnecting: boolean;
};

export type QuestionCard = {
  visible: boolean;
  /** Which question of the set the card shows. */
  questionIndex: number;
  controls: { hasAnswer: boolean; disabled: boolean; label: string };
  drafts: QuestionDraft[];
  answering: boolean;
  busy: boolean;
  loading: boolean;
  /** An approval card's question, worded for its tool ("Allow this edit?"); empty for a question. */
  approvalAsk?: string;
  /** Real-text twin of `approvalAsk` while Broadcast mode masks it (never drawn). */
  realApprovalAsk?: string;
  /** An approval card's title in plain words ("Claude Code wants to run a command"). */
  approvalTitle?: string;
  /** Real-text twin of `approvalTitle` while Broadcast mode masks it (never drawn). */
  realApprovalTitle?: string;
  /** The muted line under it: the tool, and the folder it runs in when known. */
  approvalDetail?: string;
  /** Real-text twin of `approvalDetail` while Broadcast mode masks it (never drawn). */
  realApprovalDetail?: string;
  /** Optional brief note explaining why an approval still reached the user (e.g. in Full access). */
  approvalReason?: string;
  /** Real-text twin of `approvalReason` while Broadcast mode masks it (never drawn). */
  realApprovalReason?: string;
  /** Processed approval display spans (hidden/bidi/control/escape markers + start/end shortening). */
  approvalDisplay?: ApprovalCardDisplay;
  /** The answer went out while gxserver was away and goes again once it is back. */
  reconnecting?: boolean;
  /**
   * Autopilot's line at the bottom of the card (`{ text, leave }`, gx-chat-core `extras/autopilot_card.rs`); absent
   * while Autopilot says nothing about this card, and from an older chat core.
   */
  autopilot?: { text: string; leave: { label: string; command: { type: string } } | null } | null;
};

export type QuestionDraft = { indices: number[]; other: string };

export type AsyncQuestions = {
  /** The question showing; absent when nothing is pending. */
  question?: { title: string; options?: string[]; key: string };
  draft: QuestionDraft;
  index: number;
  count: number;
  answer: string;
  disabled: boolean;
  canSend: boolean;
  working: boolean;
  collapsed: boolean;
  submitting: boolean;
  loading: boolean;
  error: string;
  previousDisabled: boolean;
  nextDisabled: boolean;
  selected: number[];
  previousKey?: string;
  nextKey?: string;
};

export type AccountStatus = {
  /** The card to draw, or null. */
  visible: Json;
  /** The clock the card's relative times are measured against. */
  now: number;
  /** A switch is in flight, so sending is held. */
  busy: boolean;
  [key: string]: unknown;
};

/** One script extension's HTML slot above the chat box (gx-chat-core `extras/chat_extensions.rs` `slots`). */
export type ChatExtensionSlot = {
  extension: string;
  id: string;
  title: string;
  /** Points, 24 to 320. */
  height: number;
  /** Moves whenever the slot's HTML changed: the page loads again. */
  revision: number;
  /** The desktop's address of the page; the phone asks for the page over the chat link instead. */
  url: string;
};

/** One pill on the working card (gx-chat-core `extras/chat_pills.rs`): one panel, whose rows its menu shows. */
export type ChatPill = {
  /** `threads`, `tasks`, `subagents` or `background`: which panel the card's section draws. */
  id: string;
  label: string;
  /** The number after the label ("3", "4/9"), or "" for none. */
  count: string;
  /**
   * What in the sheet waits on the user: `approval` (the sidebar's red approval dot), `question`
   * (its pink question dot), or '' for nothing.
   */
  waiting: string;
  /** A subagent or thread in the sheet is working: the ? pill's amber corner dot, pulsing. */
  running: boolean;
  /** The panel's muted detail ("2 working · 212 workers"). */
  meta: string;
  ariaLabel: string;
  /** What the pill flags, inside it after its label: a dot per tone followed by its count (gx-chat-core `PillDot`). */
  dots?: { tone: string; count: string }[];
  /**
   * A pill that is a switch (Autopilot, gx-chat-core `extras/autopilot.rs`): on or off, drawn with a
   * green dot after its label while on; a tap opens its sheet of `menu` rows.
   */
  switch?: boolean;
  /** A switch pill's sheet rows, in the chat menus' row shape (`label`, `iconPath`, `command`, `separator`). */
  menu?: { [key: string]: unknown }[];
  /**
   * A pill the user can fold to its icon (the coordinator's Low effort warning): true while folded
   * to a small "i", false while open with its X; absent on every other pill and from an older core.
   */
  collapsed?: boolean;
  /**
   * What the pill is for, in a plain sentence (gx-chat-core `ChatPill::hint`): the desktop's hover
   * text, and here the line under the sheet's title. Absent from an older core.
   */
  hint?: string;
};

/** One status chip at the left of the pill strip (gx-chat-core `extras/chat_pills.rs` `view_chips`). */
export type ViewChip = {
  /** `summary` or `detailed`. */
  id: string;
  /** "Summary view" or "Detailed view". */
  label: string;
  /** What a screen reader says for the chip, which goes back to Normal view. */
  ariaLabel: string;
  /** The action that goes back to Normal view. */
  command: UserAction;
};

/** The chat look the computer's Settings > Chat picks (`ChatLook` in gx-chat-core `transcript/chat_look.rs`). */
export type ChatLook = {
  messageLayout: 'default' | 'left';
  userStyle: 'default' | 'band';
  agentWork: 'default' | 'reduced' | 'quiet';
  statusInTranscript: boolean;
  /** Message spacing; the core leaves it out at Default (`native/transcript/messageSpacing.ts`). */
  spacing?: 'default' | 'compact';
  /** Agent replies in a bubble; the core leaves it out while off (`native/transcript/agentReplyBubble.tsx`). */
  agentBubble?: boolean;
  /** Show who sent each message; the core leaves it out while off (`native/transcript/senderLine.tsx`). */
  senderNames?: boolean;
};

/** The working card right above the composer (gx-chat-core `extras/working_card.rs`). It never opens. */
export type WorkingCard = {
  /** The row above the composer shows the card. */
  visible: boolean;
  phase: 'working' | 'worked' | 'idle';
  /** The spark turns. */
  working: boolean;
  /** One line: the running tool's, a live activity's, the working word or "Worked for 2m 13s"; null with pills only. */
  label: string | null;
  labelKind: 'tool' | 'activity' | 'word' | 'worked' | null;
  /** A live activity's clock and progress: `elapsedLabel`, `tokens`, `percent`, `indeterminate`, `hint`. */
  activity: Json;
  /** The pill ids (`chatPills`) on the card, in order. */
  pills: string[];
  ariaLabel: string;
  /** A tool label in runs for the two-row top row, file paths shortened (`dim` folders); empty
   * otherwise (gx-chat-core `extras/working_card_label.rs`). Absent from an older core. */
  labelParts?: { text: string; dim?: boolean }[];
  /** Status line in the chat draws this line as the transcript's last row (the transcript has rows); absent, the capsule shows. */
  inTranscript?: boolean;
  /** When the finished turn's last message came (epoch ms), while the Worked line shows: the line
   * goes a minute after it (desktop working_card.rs `worked_line_spent`). Absent from an older core. */
  workedAtMs?: number;
};

export type WorkingStrip = {
  /** The working word plus its clock, or null when idle. */
  label: string | null;
  activity: Json;
  presentation: Json;
  [key: string]: unknown;
};

export type TerminalTail = {
  readiness: string | null;
  /** The single line the composer shows. */
  preview: string;
  reason: string | null;
  notice: {
    open: boolean;
    loading: boolean;
    error: string | null;
    excerpt: string;
    /** Why the sheet is empty, as a sentence, or null. */
    empty: string | null;
  };
};

/** One Boost as the chat shows it (`boosts.list`). */
export type BoostRow = {
  id: string;
  label: string;
  /** The desktop's icon path, `titlebar/<name>.svg`. */
  iconPath: string;
  /** Its tab: `show`, `do`, `work` or `custom`. */
  category: string;
  description: string;
  /** What the desktop's preview beside the menu draws. */
  preview: string;
  /** What the agent is told now: the edited prompt, else Ghostex's; or the user's own. */
  prompt: string;
  /** Real-text twin of `prompt` while Broadcast mode masks it (never drawn). */
  realPrompt?: string;
  edited: boolean;
  /** One of the user's own Boosts. */
  custom: boolean;
  /** The prompt and "Double click to edit prompt" (desktop's hover). */
  tooltip: string;
  /** The Boost is in the chat box's text. */
  inDraft: boolean;
};

/** `boosts` (gx-chat-core `extras/boosts.rs` `document`). Actions: `toggleBoost {id}`,
 * `setBoostTab {tab}`, `refreshBoosts`, `saveAsBoost {text}`. */
export type BoostsDocument = {
  /** `hint`: what Boosts are, the sheet's line under its title (absent from an older core). */
  pill: { id: string; label: string; ariaLabel: string; hint?: string; active: boolean };
  /** Show, Actions, Work, and Custom once the user has a Boost of their own. */
  tabs: { id: string; label: string; count: number }[];
  /** The open tab. */
  tab: string;
  list: BoostRow[];
};

/** A prompt Ask Ghostex AI's welcome card offers: a tap fills the chat box with `fill`. */
export interface ChiefWelcomePrompt {
  label: string;
  icon: string;
  fill: string;
}

/** Latest screen reader announcement (gx-chat-core `announcements.rs`). */
export type ChatAnnouncement = {
  /** Monotonic sequence number (1, 2, ...). Speak each new `seq` once. */
  seq: number;
  /** Short plain-language text for screen readers. */
  text: string;
  /** `polite` for normal status changes, `assertive` for urgent prompts and failures. */
  politeness: 'polite' | 'assertive';
};

/** One row of a GBot desk section (gx-chat-core `extras/gbot_desk.rs`). */
export interface GbotDeskRow {
  title: string;
  detail: string;
  when: string;
  /** `good`, `bad`, `muted` or '': the row's dot. */
  tone: string;
  /** A file row's path, which a tap opens; '' otherwise. */
  path: string;
}

/** A GBot's desk (gx-chat-core `extras/gbot_desk.rs`). */
export interface GbotDesk {
  botId: string;
  name: string;
  colorHex: string;
  face: string;
  /** `working`, `waiting`, `idle` or `paused`. */
  status: string;
  statusLine: string;
  nextLine: string;
  counts: string[];
  open: boolean;
  role: string;
  sections: { id: string; title: string; rows: GbotDeskRow[]; empty: string; more: string }[];
  folder: string;
}

/** Ask Ghostex AI's welcome card (gx-chat-core `extras/chief_welcome.rs`). */
export interface ChiefWelcome {
  card: 'newUser' | 'setUp';
  title: string;
  line: string | null;
  steps: { label: string; fill: string; done: boolean }[];
  askTitle: string;
  askDetail: string;
  chips: ChiefWelcomePrompt[];
  status: { text: string; needs: string | null; attention: boolean; fill: string } | null;
  prompts: ChiefWelcomePrompt[];
}
