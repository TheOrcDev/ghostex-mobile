/**
 * The Inbox of every project, across computers: each computer's gxserver lists its own (`/api/readInbox`), and this
 * joins them into the one list the Sessions screen's Inbox row counts and opens, grouped by project in the list's
 * order.
 *
 * CDXC:Inbox 2026-12-23 SEE-ALSO: the user's decisions and the same rules are in the main repo's
 * packages/gx-core/src/inbox_list.rs (the desktop's copy); what a computer lists is server/src/inbox_list/. The two
 * copies change together.
 */

import { coreText } from '../i18n/coreText';
import type { ApprovalRequest } from '../security/approvalPayload';
import type { Gone } from './gone';

export type InboxAnswer = {
  label: string;
  description?: string;
  recommended?: boolean;
  /** It goes on in the chat (a prepared message waits there), so the chat opens on it. */
  opensChat?: boolean;
  /** `primary` for the one that goes ahead (Allow). */
  tone?: string;
  command: unknown;
};

/** What the reader sends in their own words, or several picks at once: the command takes them as `text` or `picks`. */
export type InboxReply = { name: string; command: Record<string, unknown> };

/** What a secret request is answered with (`secret.ts`): the value itself is never part of an item. */
export type InboxSecret = {
  requestId: string;
  /** What goes in the private field. */
  placeholder: string;
  /** Where the value goes, under the field. */
  note: string;
  keepLabel: string;
  /** How long it can be kept, the default first; empty on a computer that does not ask. */
  keeps: { value: string; label: string; note: string }[];
  /** Whether the words of a reply reach the agent that asked. */
  canReply: boolean;
  /** "You wrote: …", after a reply. */
  replied: string;
  /** Said instead of sending a reply that holds the key. */
  refuseKeys: string;
};

export type InboxItem = {
  id: string;
  sessionId: string;
  /**
   * `secret`, `approval`, `page`, `todo`, `blocked`, `wait`, `question`, `card`, `suggestion`, or `note` and `report` for
   * finished work.
   */
  kind: string;
  finished: boolean;
  /** What a suggestion is about: the word in front of its title ("Save time") and its icon. */
  suggestion: { word: string; icon: string } | null;
  title: string;
  /** What a notice asks in a few words ("Run: git push"), for its row; empty for everything else. */
  notice: string;
  /** The name of the chat it is in. */
  chat: string;
  /** "To-do from Checkout": what it is and who asks. */
  from: string;
  at: number | null;
  detail: string;
  /** What an approval would allow; null for everything else. */
  allows: { code: string; path: string; more: string; why: string } | null;
  /** The Live page it is about, by id and address; null for everything else. */
  page: { id: string; url: string } | null;
  busy: boolean;
  /** Null when it can only be answered in its chat. */
  answers: InboxAnswer[] | null;
  /** The request its answers go to (`approvals.ts`), for one only the owner's own devices may answer. */
  approval: ApprovalRequest | null;
  /** An agent has stopped until this is answered. */
  urgent: boolean;
  /** Its agent went on without it (a step Autopilot held). */
  nobodyWaits: boolean;
  /** A ping not marked read. */
  unread: boolean;
  /** An answer to a deleted chat that can be taken out of the list (`clearAll.ts`). */
  removable: boolean;
  /** The words under the title, as Markdown. */
  body: string;
  /** Its links and numbers, as Markdown, which its card shows once For agents is picked in its ⋯. */
  forAgents: string;
  /** Text to run in a terminal, for its Copy. */
  copies: string;
  /** The words that led to it ("You asked for this"). */
  why: { label: string; text: string } | null;
  /** What can be ticked where several answers go together, sent through `reply`. */
  choices: { label: string; description: string; recommended: boolean }[];
  /** Snooze's rows with their commands (`runSnoozeChoice`), a line among them as `{separator: true}`. */
  snooze: Record<string, unknown>[];
  /** Takes it out of the Inbox without an answer. */
  dismiss: { label: string; command: unknown } | null;
  /** A link that is no Live page, for Catch up's Open; null from a computer whose Ghostex does not send it. */
  link: { label: string; url: string } | null;
  /** The rows folded into it, by id; none from an older Ghostex. */
  copyIds: string[];
  /** Closes a question that was answered in the chat in the reader's own words. */
  markAnswered: unknown;
  /** Its menu's rows, in order (`menu.ts`); null from a Ghostex that lists none yet. */
  menu: InboxMenuEntry[] | null;
  /** The Live page it is about, for the rows of the page's own menu; null for the rest. */
  pageMenu: InboxPageMenu | null;
  /** What Copy reference copies. */
  reference: string;
  reply: InboxReply | null;
  /** Set on a secret request, which has no answers and no reply of its own; null for the rest. */
  secret: InboxSecret | null;
  /** The command that marks a finished item seen. */
  read: unknown;
  /** For something the reader should look at (gx-chat-core `inbox_review`); null for the rest. */
  review: { pill: string; icon: string; what: string; opened: boolean; approve: unknown } | null;
  /** The computer's print of what it offers, sent back with an answer so it never lands on something else. */
  offer: string;
  /** Why the last answer did not go through. */
  refused: string;
  /** The reply that did not go through, for its box. */
  unsent?: string;
};

/** A row of an item's menu, or with no action a heading over the ones after it (a plain line without a label). `rows` are those More opens. */
export type InboxMenuEntry = { action: string | null; label: string; rows?: InboxMenuEntry[] };

/** gx-chat-core `extras/page_menu.rs` `mark`. */
export type InboxPageMenu = { id: string; url: string; title: string; reference: string; starred: boolean };

export type InboxSnoozed = {
  id: string;
  sessionId: string;
  title: string;
  /** "back in 40m". */
  back: string;
  unsnooze: unknown;
  offer: string;
};

export type InboxProject = {
  /** Its place in a list that holds several computers' projects. */
  key: string;
  machineId: string;
  projectId: string;
  name: string;
  muted: boolean;
  leftOut: boolean;
  /** The pings not marked read. */
  unread: number;
  pings: InboxItem[];
  /** The finished items to look at, between the pings and the rest of what is finished. */
  review: InboxItem[];
  finished: InboxItem[];
  /** What an agent suggests; none from a Ghostex that lists none yet. */
  suggestions: InboxItem[];
  snoozed: InboxSnoozed[];
  /** Whether its computer marks all of its pings read at once. */
  marksPingsRead: boolean;
};

export type InboxList = {
  /** Every project with something in it, or that is muted or left out, in the list's order. */
  projects: InboxProject[];
  /** The projects shown: neither muted nor left out, with something open. */
  shown: InboxProject[];
  /** The unread pings of the projects shown: the number on the Inbox row. */
  count: number;
  pings: number;
  review: number;
  finished: number;
  suggestions: number;
  /** The computers that cannot be reached and had something waiting when last read. */
  offline: string[];
  /** The computers whose Inbox is in it. */
  machines: string[];
  /** The chats with something just answered (`machine:session`). */
  answered: ReadonlySet<string>;
  /** Whether any computer has answered yet. */
  loaded: boolean;
};

export const EMPTY_INBOX: InboxList = {
  projects: [],
  shown: [],
  count: 0,
  pings: 0,
  review: 0,
  finished: 0,
  suggestions: 0,
  offline: [],
  machines: [],
  answered: new Set(),
  loaded: false,
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : {};
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fields) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A menu's rows; a line between them has no action and no words. */
function menuRows(rows: unknown, inEnglish: boolean): InboxMenuEntry[] | null {
  if (!Array.isArray(rows)) return null;
  return list(rows).map((entry) => {
    const label = inEnglish ? coreText(text(entry.label)) : text(entry.label);
    const under = menuRows(entry.rows, inEnglish);
    return {
      action: entry.heading === true || entry.separator === true ? null : text(entry.action),
      label,
      ...(under === null ? {} : { rows: under }),
    };
  });
}

function itemOf(row: Fields): InboxItem {
  const allows = fields(row.allows);
  const review = fields(row.review);
  const approve = fields(review.approve).command;
  const offered = Array.isArray(row.ownerAnswers) ? row.ownerAnswers : row.answers;
  const approval = fields(row.approvalRequest);
  const answers =
    // Several answers at once are picked in the chat.
    row.multiple !== true && Array.isArray(offered) && offered.length > 0
      ? list(offered).map((answer) => ({
          label: text(answer.label),
          description: text(answer.description),
          recommended: answer.recommended === true,
          opensChat: answer.opensChat === true,
          tone: text(answer.tone),
          command: answer.command,
        }))
      : null;
  const page = fields(row.page);
  const why = fields(row.why);
  const dismiss = fields(row.dismiss);
  const link = fields(row.link);
  const reply = fields(row.reply);
  const secret = fields(row.secret);
  const pageMenu = fields(row.pageMenu);
  const suggestion = fields(row.suggestionType);
  return {
    id: text(row.id),
    sessionId: text(row.sessionId),
    kind: text(row.kind),
    finished: row.finished === true,
    suggestion: text(suggestion.word).length > 0 ? { word: text(suggestion.word), icon: text(suggestion.icon) } : null,
    title: text(row.title),
    notice: text(row.notice),
    chat: text(row.chat),
    from: text(row.from),
    at: typeof row.at === 'number' ? row.at : null,
    detail: row.kind === 'savedAnswer' ? coreText(text(row.detail)) : text(row.detail),
    allows:
      typeof row.allows === 'object' && row.allows !== null
        ? { code: text(allows.code), path: text(allows.path), more: text(allows.more), why: text(allows.why) }
        : null,
    page:
      text(page.pageId).length > 0 && text(page.url).length > 0 ? { id: text(page.pageId), url: text(page.url) } : null,
    busy: row.busy === true,
    answers,
    approval: text(approval.id).length > 0 ? (approval as ApprovalRequest) : null,
    urgent: row.urgent === true,
    nobodyWaits: row.nobodyWaits === true,
    unread: row.unread === true,
    removable: row.removable === true,
    body: text(row.body),
    forAgents: text(row.forAgents),
    copies: text(row.command),
    why: text(why.text).length > 0 ? { label: text(why.label), text: text(why.text) } : null,
    choices: list(row.choices).map((choice) => ({
      label: text(choice.label),
      description: text(choice.description),
      recommended: choice.recommended === true,
    })),
    snooze: list(row.snooze),
    dismiss: typeof dismiss.command === 'object' ? { label: text(dismiss.label), command: dismiss.command } : null,
    link: text(link.url).length > 0 ? { label: text(link.label), url: text(link.url) } : null,
    copyIds: Array.isArray(row.copyIds) ? row.copyIds.map(text) : [],
    markAnswered: row.markAnswered ?? null,
    menu: menuRows(Array.isArray(row.pageRows) ? row.pageRows : row.menu, row.kind === 'savedAnswer'),
    pageMenu:
      text(pageMenu.id).length > 0
        ? {
            id: text(pageMenu.id),
            url: text(pageMenu.url),
            title: text(pageMenu.title),
            reference: text(pageMenu.reference),
            starred: pageMenu.starred === true,
          }
        : null,
    reference: text(row.reference),
    reply:
      typeof reply.command === 'object' && reply.command !== null
        ? { name: text(reply.name), command: fields(reply.command) }
        : null,
    secret:
      text(secret.requestId).length > 0
        ? {
            requestId: text(secret.requestId),
            placeholder: text(secret.placeholder),
            note: text(secret.note),
            keepLabel: text(secret.keepLabel),
            keeps: list(secret.keeps).map((keep) => ({
              value: text(keep.value),
              label: text(keep.label),
              note: text(keep.note),
            })),
            canReply: secret.canReply === true,
            replied: text(secret.replied),
            refuseKeys: text(secret.refuseKeys),
          }
        : null,
    read: row.read ?? null,
    review:
      typeof row.review === 'object' && row.review !== null
        ? {
            // The computer that holds the chat names the row, and one from before 2026-12-25 still names
            // every row (Pictures, Page, To check; gx-chat-core `extras/inbox_review.rs`).
            pill: text(review.icon) === 'git-pull-request' ? text(review.pill) : '',
            icon: text(review.icon),
            what: text(review.what),
            opened: review.opened === true,
            approve: approve ?? null,
          }
        : null,
    offer: text(row.offer),
    refused: text(row.refused),
  };
}

/** One computer's answer to `/api/readInbox`, as the phone keeps it. */
export function parseInbox(machineId: string, answer: unknown): InboxProject[] {
  return list(fields(answer).projects).map((project) => {
    const finished = list(project.finished).map(itemOf);
    return {
      key: `${machineId}:${text(project.projectId)}`,
      machineId,
      projectId: text(project.projectId),
      name: text(project.name),
      muted: project.muted === true,
      leftOut: project.leftOut === true,
      unread: typeof project.unread === 'number' ? project.unread : 0,
      pings: list(project.pings).map(itemOf),
      review: finished.filter((item) => item.review !== null),
      finished: finished.filter((item) => item.review === null),
      suggestions: list(project.suggestions).map(itemOf),
      marksPingsRead: project.marksPingsRead === true,
      snoozed: list(project.snoozed).map((row) => ({
        id: text(row.id),
        sessionId: text(row.sessionId),
        title: text(row.title),
        back: text(row.back),
        unsnooze: row.unsnooze ?? null,
        offer: text(row.offer),
      })),
    };
  });
}

/** An item's key over every computer. */
export function inboxItemKey(machineId: string, item: { sessionId: string; id: string }): string {
  return `${machineId}:${item.sessionId}:${item.id}`;
}

/** The same item put off: snoozing it takes only its open row away. */
export const snoozedKey = (machineId: string, item: { sessionId: string; id: string }): string =>
  `snoozed:${inboxItemKey(machineId, item)}`;

/** Every item about this Live page. */
export const pageKey = (pageId: string): string => `page:${pageId}`;

export type InboxEntry = { project: InboxProject; item: InboxItem };

/** An item's title where its place already says that it is a suggestion. */
export const plainTitle = (item: InboxItem): string =>
  item.kind === 'suggestion' ? item.title.replace(/^Suggestion: /, '') : item.title;

// Saved answers stay visible for copying, but no chat is waiting for them.
export const needsReply = (item: InboxItem): boolean => item.kind !== 'savedAnswer';

/** Everything open in a project, in the order the list shows it. */
export const itemsOf = (project: InboxProject): InboxItem[] => [
  ...project.suggestions,
  ...project.pings,
  ...project.review,
  ...project.finished,
];

/** How much the main Catch up goes through: everything open but what is finished, which has a Catch up of its own. */
export const mainCount = (inbox: InboxList): number => inbox.pings + inbox.review + inbox.suggestions;

/**
 * Secret requests lead what is urgent, the oldest of them first, whichever project they are from; the rest keeps its
 * order (`secrets_first` in the desktop's copy).
 */
export function secretsFirst(left: InboxItem, right: InboxItem): number {
  const secret = (item: InboxItem): boolean => item.kind === 'secret';
  if (secret(left) !== secret(right)) return secret(left) ? -1 : 1;
  return secret(left) ? (left.at ?? 0) - (right.at ?? 0) : 0;
}

/**
 * The items an agent has stopped for, for the Urgent group on top of the list. One thing in the whole Inbox needs no
 * group.
 */
export function urgentIn(inbox: InboxList): InboxEntry[] {
  if (mainCount(inbox) + inbox.finished < 2) return [];
  return inbox.shown
    .flatMap((project) => project.pings.filter((item) => item.urgent).map((item) => ({ project, item })))
    .sort((left, right) => secretsFirst(left.item, right.item));
}

/** What the agents of the projects shown suggest, for the group under the projects. */
export const suggestionsIn = (inbox: InboxList): InboxEntry[] =>
  inbox.shown.flatMap((project) => project.suggestions.map((item) => ({ project, item })));

/**
 * What the line above the Sessions screen's bottom bar counts, in the main Catch up's order (`run.ts`): what an agent has stopped for, then project by project its pings before what waits for a review, each chat's own together,
 * and the suggestions last. What is finished is not in it: it has a Catch up of its own.
 */
export function inboxInOrder(inbox: InboxList): InboxEntry[] {
  const first = urgentIn(inbox);
  const led = new Set(first.map(({ item }) => item));
  const rest = inbox.shown.flatMap((project) => {
    const byChat = (items: readonly InboxItem[]): InboxEntry[] => {
      const chats = new Map<string, InboxEntry[]>();
      for (const item of items) {
        if (led.has(item)) continue;
        const entries = chats.get(item.sessionId);
        if (entries === undefined) chats.set(item.sessionId, [{ project, item }]);
        else entries.push({ project, item });
      }
      return [...chats.values()].flat();
    };
    return [...byChat(project.pings), ...byChat(project.review)];
  });
  return [...first, ...rest, ...suggestionsIn(inbox)].filter(({ item }) => item.sessionId.length > 0);
}

const open = (project: InboxProject): boolean =>
  project.pings.length + project.review.length + project.finished.length + project.suggestions.length > 0;

export type MachineInbox = {
  machineId: string;
  name: string;
  online: boolean;
  /** Undefined before its first read, and for a Ghostex without an Inbox. */
  projects: readonly InboxProject[] | undefined;
  /** Its project ids in the list's order; undefined before its session list was read, and its Inbox waits for that. */
  order: readonly string[] | undefined;
};

/** What was just answered on this phone (`gone.ts`), and what of that did not go through. */
export type Answered = {
  /** By `inboxItemKey`, `snoozedKey` or `pageKey`. */
  gone: Readonly<Record<string, Gone>>;
  /** By `inboxItemKey`. */
  notSent: Readonly<Record<string, { line: string; unsent?: string }>>;
};

/** Joins every computer's list, each in its own project order. An offline computer's rows leave until it is back. */
export function joinedInbox(machines: readonly MachineInbox[], answered: Answered): InboxList {
  const projects: InboxProject[] = [];
  const offline: string[] = [];
  const listing: string[] = [];
  for (const machine of machines) {
    const { order } = machine;
    if (machine.projects === undefined || order === undefined) continue;
    const listed = machine.projects.map((project) => withoutAnswered(project, answered));
    if (!machine.online) {
      if (listed.some((project) => !project.muted && !project.leftOut && open(project))) offline.push(machine.name);
      continue;
    }
    listing.push(machine.machineId);
    const place = (project: InboxProject): number => {
      const at = order.indexOf(project.projectId);
      return at < 0 ? Number.MAX_SAFE_INTEGER : at;
    };
    projects.push(...listed.sort((left, right) => place(left) - place(right)));
  }
  const shown = projects.filter((project) => !project.muted && !project.leftOut && open(project));
  const sum = (of: (project: InboxProject) => number): number => shown.reduce((total, each) => total + of(each), 0);
  return {
    projects,
    shown,
    count: sum((project) => project.unread),
    pings: sum((project) => project.pings.filter(needsReply).length),
    review: sum((project) => project.review.length),
    finished: sum((project) => project.finished.length),
    suggestions: sum((project) => project.suggestions.length),
    offline,
    machines: listing,
    answered: new Set(Object.values(answered.gone).map(({ machineId, sessionId }) => `${machineId}:${sessionId}`)),
    loaded: listing.length > 0,
  };
}

function withoutAnswered(project: InboxProject, { gone, notSent }: Answered): InboxProject {
  const { machineId } = project;
  const open = (rows: InboxItem[]): InboxItem[] => {
    const left = rows.flatMap((row) => {
      const key = inboxItemKey(machineId, row);
      if (gone[key] !== undefined || (row.page !== null && gone[pageKey(row.page.id)] !== undefined)) return [];
      const failed = notSent[key];
      // Its computer's own words come first.
      return [failed === undefined || row.refused.length > 0 ? row : { ...row, refused: failed.line, unsent: failed.unsent }];
    });
    return left.length === rows.length && left.every((row, index) => row === rows[index]) ? rows : left;
  };
  const pings = open(project.pings);
  const review = open(project.review);
  const finished = open(project.finished);
  const suggestions = open(project.suggestions);
  const snoozed = project.snoozed.filter((row) => gone[snoozedKey(machineId, row)] === undefined);
  if (
    pings === project.pings &&
    review === project.review &&
    finished === project.finished &&
    suggestions === project.suggestions &&
    snoozed.length === project.snoozed.length
  ) {
    return project;
  }
  const unreadIn = (items: readonly InboxItem[]): number => items.filter((item) => item.unread).length;
  const unread = Math.max(0, project.unread - (unreadIn(project.pings) - unreadIn(pings)));
  return { ...project, unread, pings, review, finished, suggestions, snoozed };
}
