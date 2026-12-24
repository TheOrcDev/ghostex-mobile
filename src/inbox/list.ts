/**
 * The Inbox of every project, across computers: each computer's gxserver lists its own (`/api/readInbox`), and this
 * joins them into the one list the Sessions screen's Inbox row counts and opens, grouped by project in the list's
 * order.
 *
 * CDXC:Inbox 2026-12-23 SEE-ALSO: the user's decisions and the same rules are in the main repo's
 * packages/gx-core/src/inbox_list.rs (the desktop's copy); what a computer lists is server/src/inbox_list/. The two
 * copies change together.
 */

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

export type InboxItem = {
  id: string;
  sessionId: string;
  /** `approval`, `page`, `todo`, `blocked`, `wait`, `question`, `card`, or `note` and `report` for finished work. */
  kind: string;
  finished: boolean;
  title: string;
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
  /** The command that marks a finished item read. */
  read: unknown;
  /** For something the reader should look at (gx-chat-core `inbox_review`); null for the rest. */
  review: { pill: string; icon: string; what: string; opened: boolean; approve: unknown } | null;
  /** The computer's print of what it offers, sent back with an answer so it never lands on something else. */
  offer: string;
  /** Why the last answer did not go through. */
  refused: string;
};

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
  snoozed: InboxSnoozed[];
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
  /** The computers that cannot be reached and had something waiting when last read. */
  offline: string[];
  /** The computers whose Inbox is in it. */
  machines: string[];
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
  offline: [],
  machines: [],
  loaded: false,
};

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : {};
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fields) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function itemOf(row: Fields): InboxItem {
  const allows = fields(row.allows);
  const review = fields(row.review);
  const approve = fields(review.approve).command;
  const answers =
    // Several answers at once are picked in the chat.
    row.multiple !== true && Array.isArray(row.answers) && row.answers.length > 0
      ? list(row.answers).map((answer) => ({
          label: text(answer.label),
          description: text(answer.description),
          recommended: answer.recommended === true,
          opensChat: answer.opensChat === true,
          tone: text(answer.tone),
          command: answer.command,
        }))
      : null;
  const page = fields(row.page);
  return {
    id: text(row.id),
    sessionId: text(row.sessionId),
    kind: text(row.kind),
    finished: row.finished === true,
    title: text(row.title),
    chat: text(row.chat),
    from: text(row.from),
    at: typeof row.at === 'number' ? row.at : null,
    detail: text(row.detail),
    allows:
      typeof row.allows === 'object' && row.allows !== null
        ? { code: text(allows.code), path: text(allows.path), more: text(allows.more), why: text(allows.why) }
        : null,
    page:
      text(page.pageId).length > 0 && text(page.url).length > 0 ? { id: text(page.pageId), url: text(page.url) } : null,
    busy: row.busy === true,
    answers,
    read: row.read ?? null,
    review:
      typeof row.review === 'object' && row.review !== null
        ? {
            pill: text(review.pill),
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

export type InboxEntry = { project: InboxProject; item: InboxItem };

/**
 * Everything shown, in the order Catch up goes through it: project by project as listed, in each the chats with pings
 * before those with something to review and those that only finished something, and each chat's own items the same way.
 */
export function inboxInOrder(inbox: InboxList): InboxEntry[] {
  return inbox.shown.flatMap((project) => {
    const chats = new Map<string, InboxEntry[]>();
    for (const item of [...project.pings, ...project.review, ...project.finished]) {
      if (item.sessionId.length === 0) continue;
      const entries = chats.get(item.sessionId);
      if (entries === undefined) chats.set(item.sessionId, [{ project, item }]);
      else entries.push({ project, item });
    }
    return [...chats.values()].flat();
  });
}

const open = (project: InboxProject): boolean =>
  project.pings.length + project.review.length + project.finished.length > 0;

export type MachineInbox = {
  machineId: string;
  name: string;
  online: boolean;
  /** Undefined before its first read, and for a Ghostex without an Inbox. */
  projects: readonly InboxProject[] | undefined;
  /** Its project ids in the list's order; undefined before its session list was read, and its Inbox waits for that. */
  order: readonly string[] | undefined;
};

/**
 * Joins every computer's list, each in its own project order. An offline computer's rows leave until it is back.
 * `leaving` are the items a tap just answered (`inboxItemKey`), `asked` whether a Live page was just asked to be changed.
 */
export function joinedInbox(
  machines: readonly MachineInbox[],
  leaving: ReadonlySet<string>,
  asked: (machineId: string, pageId: string) => boolean,
): InboxList {
  const projects: InboxProject[] = [];
  const offline: string[] = [];
  const listing: string[] = [];
  for (const machine of machines) {
    const { order } = machine;
    if (machine.projects === undefined || order === undefined) continue;
    const listed = machine.projects.map((project) => withoutLeaving(project, leaving, asked));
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
    pings: sum((project) => project.pings.length),
    review: sum((project) => project.review.length),
    finished: sum((project) => project.finished.length),
    offline,
    machines: listing,
    loaded: listing.length > 0,
  };
}

function withoutLeaving(
  project: InboxProject,
  leaving: ReadonlySet<string>,
  asked: (machineId: string, pageId: string) => boolean,
): InboxProject {
  const stays = (row: { sessionId: string; id: string }): boolean => !leaving.has(inboxItemKey(project.machineId, row));
  const listed = (row: InboxItem): boolean =>
    stays(row) && !(row.page !== null && asked(project.machineId, row.page.id));
  const pings = project.pings.filter(listed);
  const review = project.review.filter(listed);
  const finished = project.finished.filter(listed);
  const kept = pings.length + review.length + finished.length;
  if (leaving.size === 0 && kept === project.pings.length + project.review.length + project.finished.length) {
    return project;
  }
  return {
    ...project,
    unread: Math.max(0, project.unread - (project.pings.length - pings.length)),
    pings,
    review,
    finished,
    snoozed: project.snoozed.filter(stays),
  };
}
