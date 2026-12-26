/**
 * GBots on the phone: their own list, the GBots view of the Sessions screen (screens/SessionsScreen.tsx), the same
 * space the desktop's rail opens (packages/gx-core/src/sidebar_view/gbots.rs). The bots are the projects carrying
 * `gbotsBot` on the selected computer; each is one friendly row (face, name, the last thing it said, the time, unread
 * and waiting marks) that opens its main chat, its other chats folding under it. Pinned bots first, then the bots of
 * no department by their latest message, then each department under a small heading, its lead first.
 *
 * CDXC:GBots 2026-12-10 DECISION:
 * User (GBots get their own space; supersedes the 2026-11-09 Q2101 A placement "under Chief of Staff in Main Hub"):
 * GBots leave Ghostex AI for a place of their own. On the phone, "we have machines and voice agent in the bottom bar so
 * would be 6 this way which is too much. just shift the settings button to be bottom of the menu that appears when i
 * click on top right button of the sessions list / gbots list": no new bottom-bar button; the Sessions screen's menu
 * has GBots (and, in the GBots list, Sessions to go back), Settings near the bottom of it in both (above More since
 * 2026-12-25), and nothing of this shows while GBots are off. Rows are friendly like a chat app ("show next run in tooltip and other details like
 * that": on the phone the next run heads the long-press menu); faces are a ghost in the bot's colour, an emoji or a
 * picture; "1 main conversation basically which can be cleared if i want but i still want other sub sessions with
 * him": a row opens the bot's main chat (`gbotsChat.main`, the oldest chat from an older computer), Clear Chat starts it
 * fresh, its other chats fold under the row. "when i start a new bot it should send me a message": New GBot asks only
 * for a name ("just name is enough"), and the new bot says hello in its main chat, which opens.
 *
 * CDXC:GBots 2026-12-10 DECISION:
 * User (plan piece 6, kept in the new space, Q1214): departments are small sub-headings in the GBots list after the
 * bots of no department, each folding its bots: its lead first (with a small crown), the rest by latest message. Long
 * press on a department: Department Settings (its lead's GBot Settings on the Department tab), Remove Department; its
 * GBots stay. A pinned bot shows only under Pinned.
 * SEE-ALSO: packages/gx-core/src/sidebar_view/gbots.rs, apps/desktop/src/app/native_sidebar/gbots_space.rs,
 * server/src/gbots/look.rs, server/src/gbots/presentation.rs, contract/gbotsFilter.ts (the projects list's half),
 * components/sessions/GbotsList.tsx (the rows).
 */

import { coordinatorBadges, coordinatorRowKey } from './coordinatorTree';
import { parseGbotVoiceFromBot, type GbotVoiceState } from './gbotVoice';
import { countSessions, headerStatusCounts, type SessionItem } from './grouping';
import {
  visibleSessions,
  type GhostexGbotsBot,
  type GhostexMobileSummary,
  type GhostexProject,
  type GhostexSession,
} from './mobileSummary';

/** The section's heading and the product's name for them. */
export const GBOTS_LABEL = 'GBots';

/** GBots' built-in feature id, as the computer lists it in `builtInFeatures`. */
export const GBOTS_FEATURE = 'gbots';

/** The icon a GBot gets when none is picked (server/src/gbots/record.rs `DEFAULT_ICON`). */
export const GBOT_DEFAULT_ICON = 'robot';

/** A GBot's eight colours, in the order gxserver lists them (server/src/gbots/record.rs `COLORS`). */
export const GBOT_COLORS: readonly { id: string; hex: string }[] = [
  { id: 'periwinkle', hex: '#9fb0ff' },
  { id: 'sky', hex: '#59d9ff' },
  { id: 'mint', hex: '#4ee6b8' },
  { id: 'gold', hex: '#f3cc5f' },
  { id: 'coral', hex: '#ff8b6b' },
  { id: 'lavender', hex: '#d2a7ff' },
  { id: 'pink', hex: '#ff9ee7' },
  { id: 'rose', hex: '#ff5f73' },
];

/** The hex a colour id draws in: periwinkle for anything gxserver would not send. */
export function gbotColorHex(color: string, sent = ''): string {
  if (sent.length > 0) return sent;
  return (GBOT_COLORS.find((entry) => entry.id === color) ?? GBOT_COLORS[0]).hex;
}

/**
 * How much a GBot's chats may do without asking (server/src/gbots/record.rs `APPROVALS`): the computer's permission
 * level (`follow`, server/src/gbots/level.rs), or a level of its own.
 */
export type GbotApproval = 'follow' | 'ask' | 'edits' | 'auto' | 'full';
export const GBOT_APPROVALS: readonly { value: GbotApproval; label: string }[] = [
  { value: 'follow', label: 'Follow this computer' },
  { value: 'ask', label: 'Ask' },
  { value: 'edits', label: 'Edits' },
  { value: 'auto', label: 'Auto' },
  { value: 'full', label: 'Full permissions' },
];

/** What a Codex GBot below Full permissions can't do (server/src/gbots/session.rs `unattended_approval`). */
export const GBOT_CODEX_APPROVAL_NOTE =
  "Below Full permissions (or Skip permissions), Codex's sandbox stops this GBot reaching Ghostex.";

/** Which GBots Full permissions keeps out of the secret folders (server/src/agents/home_secret_folders.rs). */
export const GBOT_SECRET_FOLDERS_NOTE = 'Only Codex at Full permissions is kept out of your secret folders.';

/** Whether GBots are on for a computer (server/src/gbots/feature.rs). */
export function gbotsOnIn(summary: Pick<GhostexMobileSummary, 'builtInFeatures'> | null | undefined): boolean {
  return summary?.builtInFeatures.includes(GBOTS_FEATURE) === true;
}

/** The fold key of a department's sub-heading in the GBots list (gx-core `gbots_department_storage_id` with no home). */
export function gbotsDepartmentKey(departmentId: string): string {
  return `gbots-department::${departmentId}`;
}

/** One chat of a bot: the session row as the projects list would build it, and who opened it. */
export type GbotChatItem = SessionItem & { openedBy: string };

/** What a bot's row says under its name, and when (epoch ms) its time reads from. */
export type GbotPreview = { text: string; at: number | null; fromMessage: boolean };

export type GbotRowModel = {
  bot: GhostexGbotsBot;
  projectId: string;
  /** The fold key of its other chats (its folder's project key, `id:<projectId>`), open while it is in the expanded projects. */
  projectKey: string;
  /** The chat a tap opens: the one the computer marks main, else (an older computer) its oldest. Null with none open. */
  main: GbotChatItem | null;
  /** Its other chats, newest first, folded under the row. */
  others: GbotChatItem[];
  othersCollapsed: boolean;
  preview: GbotPreview;
  /** When it last heard from the bot, for the order (0 when never). */
  latestMs: number;
  /** Over all its chats: unread (attention), waiting (questions, approvals) and working. */
  status: { workingCount: number; attentionCount: number; questionCount: number; approvalCount: number };
  /** Its main chat is the open one. */
  active: boolean;
};

/** One department's sub-heading and its bots (the lead first). */
export type GbotsDepartmentModel = {
  departmentId: string;
  name: string;
  /** Its fold key (`gbotsDepartmentKey`), collapsed while it is in the collapsed session kinds. */
  headingKey: string;
  collapsed: boolean;
  bots: GbotRowModel[];
};

export type GbotsSpaceModel = {
  /** Every GBot. */
  bots: GbotRowModel[];
  /** Pinned, by latest message. */
  pinned: GbotRowModel[];
  /** Not pinned and in no department, by latest message. */
  loose: GbotRowModel[];
  /** Each department with its bots that are not pinned. */
  departments: GbotsDepartmentModel[];
};

export type GbotsFoldState = {
  expandedProjectKeys: ReadonlySet<string>;
  collapsedSessionKindKeys: ReadonlySet<string>;
};

function epochMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** When a chat last heard from its bot: its last message's time, else its last activity. */
function chatLatestMs(session: GhostexSession): number {
  return session.gbotsChat?.lastMessage?.at ?? epochMs(session.lastInteractionAt);
}

/** The main chat: the one marked main, else the oldest (an older computer marks none). */
function mainChat(own: readonly GhostexSession[]): GhostexSession | null {
  const marked = own.find((session) => session.gbotsChat?.main === true);
  if (marked !== undefined) return marked;
  return own.length === 0 ? null : [...own].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}

/** The chat a tap on a GBot opens; null while it has none. */
export function gbotMainSession(summary: GhostexMobileSummary, botId: string): GhostexSession | null {
  const project = summary.projects.find((entry) => entry.gbotsBot?.id === botId);
  if (project === undefined) return null;
  return mainChat(visibleSessions(summary.sessions).filter((session) => session.projectId === project.projectId));
}

function previewOf(bot: GhostexGbotsBot, main: GhostexSession | null, own: readonly GhostexSession[]): GbotPreview {
  const fromMain = main?.gbotsChat?.lastMessage;
  if (fromMain !== undefined)
    return { text: fromMain.text, at: fromMain.at ?? epochMs(main?.lastInteractionAt ?? ''), fromMessage: true };
  const newest = own
    .filter((session) => session.gbotsChat?.lastMessage !== undefined)
    .sort((left, right) => chatLatestMs(right) - chatLatestMs(left))[0];
  const last = newest?.gbotsChat?.lastMessage;
  if (newest !== undefined && last !== undefined) {
    return { text: last.text, at: last.at ?? epochMs(newest.lastInteractionAt), fromMessage: true };
  }
  if (bot.paused === true) return { text: 'Paused', at: null, fromMessage: false };
  if (bot.title.length > 0) return { text: bot.title, at: null, fromMessage: false };
  return { text: 'Say hi', at: null, fromMessage: false };
}

/**
 * The GBots list of one computer: `summary` is the computer's whole summary (a GBot belongs to no Space or workspace).
 * Null while GBots are off or the computer sent no bot.
 */
export function gbotsSpace(input: {
  machineId: string;
  summary: GhostexMobileSummary;
  fold: GbotsFoldState;
  /** The session the phone has open on this computer, if any. */
  activeSessionId?: string | null;
  nowMs?: number;
}): GbotsSpaceModel | null {
  const { machineId, summary, fold } = input;
  if (!gbotsOnIn(summary)) return null;
  const nowMs = input.nowMs ?? Date.now();
  const botProjects = summary.projects.filter(
    (project): project is GhostexProject & { gbotsBot: GhostexGbotsBot } => project.gbotsBot !== undefined,
  );
  if (botProjects.length === 0) return null;
  const sessions = visibleSessions(summary.sessions);
  const badges = coordinatorBadges(summary.sessions, summary.capabilities, nowMs);
  const bots = botProjects.map((project): GbotRowModel => {
    const bot = project.gbotsBot;
    const projectKey = `id:${project.projectId}`;
    const own = sessions.filter((session) => session.projectId === project.projectId);
    const item = (session: GhostexSession): GbotChatItem => ({
      type: 'SESSION',
      key: `gbot-chat:${projectKey}:${session.sessionId}`,
      machineId,
      projectKey,
      projectId: project.projectId,
      groupId: session.groupId,
      projectTitle: bot.name,
      projectPath: project.path ?? session.projectPath,
      session,
      capabilities: summary.capabilities,
      coordinatorBadge: session.isCoordinator
        ? (badges.get(coordinatorRowKey(session)) ?? { count: 0, tone: 'idle' })
        : undefined,
      openedBy: session.gbotsChat?.openedBy ?? 'user',
    });
    const main = mainChat(own);
    const others = own
      .filter((session) => session !== main)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map(item);
    const counts = headerStatusCounts(countSessions(own, summary.capabilities));
    return {
      bot,
      projectId: project.projectId,
      projectKey,
      main: main === null ? null : item(main),
      others,
      othersCollapsed: !fold.expandedProjectKeys.has(projectKey),
      preview: previewOf(bot, main, own),
      latestMs: own.reduce((latest, session) => Math.max(latest, chatLatestMs(session)), 0),
      status: {
        workingCount: counts.workingCount,
        attentionCount: counts.attentionCount,
        questionCount: counts.questionCount,
        approvalCount: counts.approvalCount,
      },
      active: main !== null && input.activeSessionId != null && main.sessionId === input.activeSessionId,
    };
  });
  const byLatest = (left: GbotRowModel, right: GbotRowModel): number =>
    right.latestMs - left.latestMs || left.bot.name.toLowerCase().localeCompare(right.bot.name.toLowerCase());
  const pinned = bots.filter((row) => row.bot.pinned === true).sort(byLatest);
  const rest = bots.filter((row) => row.bot.pinned !== true);
  const loose = rest.filter((row) => row.bot.departmentId === undefined).sort(byLatest);
  const departments: GbotsDepartmentModel[] = [];
  const inDepartments = rest
    .filter((row) => row.bot.departmentId !== undefined)
    .sort(
      (left, right) =>
        (left.bot.departmentOrder ?? 0) - (right.bot.departmentOrder ?? 0) ||
        (left.bot.departmentName ?? '').toLowerCase().localeCompare((right.bot.departmentName ?? '').toLowerCase()) ||
        (left.bot.departmentId ?? '').localeCompare(right.bot.departmentId ?? '') ||
        (left.bot.isLead === true ? 0 : 1) - (right.bot.isLead === true ? 0 : 1) ||
        byLatest(left, right),
    );
  for (const row of inDepartments) {
    const departmentId = row.bot.departmentId ?? '';
    const existing = departments.find((department) => department.departmentId === departmentId);
    if (existing !== undefined) {
      existing.bots.push(row);
      continue;
    }
    const key = gbotsDepartmentKey(departmentId);
    departments.push({
      departmentId,
      name: row.bot.departmentName ?? 'Department',
      headingKey: key,
      collapsed: fold.collapsedSessionKindKeys.has(key),
      bots: [row],
    });
  }
  return { bots, pinned, loose, departments };
}

/** Whether a chat was opened by Chief of Staff (its row's small "Chief" tag). */
export function openedByChief(chat: Pick<GbotChatItem, 'openedBy'>): boolean {
  return chat.openedBy === 'chief';
}

/** A row's time: the clock today, the weekday this week, else the date (desktop gbots_space.rs `time_label`). */
export function gbotTimeLabel(atMs: number, nowMs: number = Date.now()): string {
  const when = new Date(atMs);
  const now = new Date(nowMs);
  const day = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(now) - day(when)) / 86_400_000);
  if (days <= 0) return `${when.getHours()}:${String(when.getMinutes()).padStart(2, '0')}`;
  if (days < 7) return when.toLocaleDateString(undefined, { weekday: 'short' });
  return when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** When a routine runs next, in words ("in 3 h", "tomorrow"); null once it is past (desktop `next_run_words`). */
export function gbotNextRunWords(at: string, nowMs: number = Date.now()): string | null {
  const minutes = Math.floor((Date.parse(at) - nowMs) / 60_000);
  if (Number.isNaN(minutes) || minutes < 0) return null;
  if (minutes === 0) return 'now';
  if (minutes < 60) return `in ${minutes} min`;
  if (minutes < 1440) return `in ${Math.floor(minutes / 60)} h`;
  if (minutes < 2880) return 'tomorrow';
  return `in ${Math.floor(minutes / 1440)} days`;
}

/** The quiet line under a bot's long-press menu title: its next run, paused, where it runs. */
export function gbotMenuSubtitle(bot: GhostexGbotsBot, nowMs: number = Date.now()): string | undefined {
  const parts: string[] = [];
  if (bot.paused === true) parts.push('Paused');
  if (bot.nextRun !== undefined) {
    const when = gbotNextRunWords(bot.nextRun.at, nowMs);
    if (when !== null) parts.push(`${bot.nextRun.name.length > 0 ? bot.nextRun.name : 'Next run'} ${when}`);
  }
  if (bot.computer !== undefined && bot.computer.kind !== 'this' && bot.computer.name.length > 0) {
    parts.push(`Runs on ${bot.computer.name}`);
  }
  return parts.length === 0 ? undefined : parts.join(' · ');
}

/** The ghost's expressions, in the order the face picker shows them (server/src/gbots/look.rs `GHOST_FACES`). */
export const GBOT_GHOST_FACES = ['eyes', 'happy', 'wink', 'specs', 'cheek'] as const;
export type GbotGhostFace = (typeof GBOT_GHOST_FACES)[number] | 'sleepy';

/** The emoji the face picker offers (apps/desktop/src/app/window/gbot_settings_modal/model.rs `GBOT_FACE_EMOJI`). */
export const GBOT_FACE_EMOJI = ['🤖', '🦊', '🐙', '🦉', '🐝', '🍜', '📈', '🧠', '🛠️', '🎨', '📚', '🌱'] as const;

/** The largest picture gxserver keeps, as a data URL (server/src/gbots/look.rs `PICTURE_MAX_CHARS`). */
export const GBOT_PICTURE_MAX_CHARS = 48_000;

/** How a face string draws: its ghost expression, its emoji, or its picture. */
export type GbotFaceLook =
  | { kind: 'ghost'; expression: GbotGhostFace }
  | { kind: 'emoji'; emoji: string }
  | { kind: 'picture'; uri: string };

/**
 * A face as drawn: a paused bot sleeps (its ghost's `sleepy` face; an emoji or picture stays, dimmed by the caller); a
 * `picture` face without its picture, or no face at all (an older computer), is the plain ghost.
 */
export function gbotFaceLook(face: string | undefined, picture: string | undefined, paused: boolean): GbotFaceLook {
  if (face === 'picture' && picture !== undefined && picture.length > 0) return { kind: 'picture', uri: picture };
  if (face !== undefined && face.startsWith('emoji:') && face.length > 'emoji:'.length) {
    return { kind: 'emoji', emoji: face.slice('emoji:'.length) };
  }
  if (paused) return { kind: 'ghost', expression: 'sleepy' };
  const expression = face?.startsWith('ghost:') === true ? face.slice('ghost:'.length) : 'eyes';
  return {
    kind: 'ghost',
    expression: (GBOT_GHOST_FACES as readonly string[]).includes(expression) ? (expression as GbotGhostFace) : 'eyes',
  };
}

// ---------------------------------------------------------------------------
// `ghostex gbots … --json` answers.
// ---------------------------------------------------------------------------

/** A GBot as `ghostex gbots show <bot> --json` answers it (`bot`). */
export type GbotDetails = {
  botId: string;
  name: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  agentId: string;
  model: string;
  approval: GbotApproval;
  /** What following the computer means right now ("Skip permissions"); "" from a computer whose GBots can't follow it. */
  followedLevel: string;
  /** Its chats run on another computer or a Cloud Box, whose own level they follow. */
  runsElsewhere: boolean;
  departmentId: string;
  /** Its department's name ("" with none), and whether it leads it. */
  departmentName: string;
  isLead: boolean;
  soul: string;
  /** Set when SOUL.md was changed outside Ghostex: the computer's own sentence. */
  soulDriftMessage: string;
  /** The voice it answers calls in and the choices (contract/gbotVoice.ts); null from a Ghostex without them. */
  voice: GbotVoiceState | null;
  /** Its face (`ghost:…`, `emoji:…`, `picture`) and picture; "" from a Ghostex without faces. */
  face: string;
  picture: string;
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: Record<string, unknown>, key: string): string {
  const raw = value[key];
  return typeof raw === 'string' ? raw : '';
}

export function parseGbotDetails(json: unknown): GbotDetails | null {
  const bot = record(record(json).bot);
  const botId = text(bot, 'botId');
  if (botId.length === 0) return null;
  const approval = text(bot, 'approval');
  return {
    botId,
    name: text(bot, 'name'),
    title: text(bot, 'title'),
    description: text(bot, 'description'),
    icon: text(bot, 'icon') || GBOT_DEFAULT_ICON,
    color: text(bot, 'color') || GBOT_COLORS[0].id,
    agentId: text(bot, 'agentId'),
    model: text(bot, 'model'),
    // `approval` stays one of the four levels for older phones; `followsLevel` says it is the computer's.
    approval:
      bot['followsLevel'] === true
        ? 'follow'
        : GBOT_APPROVALS.some((entry) => entry.value === approval)
          ? (approval as GbotApproval)
          : 'ask',
    followedLevel: text(bot, 'followedLevelLabel'),
    runsElsewhere: text(bot, 'computer') !== '' && text(bot, 'computer') !== 'this',
    departmentId: text(bot, 'departmentId'),
    departmentName: text(bot, 'departmentName'),
    isLead: bot.isLead === true,
    soul: text(bot, 'soul'),
    soulDriftMessage: text(bot, 'soulDriftMessage'),
    voice: parseGbotVoiceFromBot(bot),
    face: text(bot, 'face'),
    picture: text(bot, 'picture'),
  };
}

/** The chat `ghostex gbots new-chat <bot> --json` opened (`chat`, server/src/gbots/session.rs `chat_summary`). */
export function parseGbotNewChat(json: unknown): { projectId: string; sessionId: string; title: string } | null {
  const chat = record(record(json).chat);
  const sessionId = text(chat, 'sessionId');
  return sessionId.length === 0 ? null : { projectId: text(chat, 'projectId'), sessionId, title: text(chat, 'title') };
}

/** What an edit or create sends: only the fields that changed (an edit) or were given (a create). */
export type GbotFields = Partial<{
  name: string;
  title: string;
  description: string;
  soul: string;
  icon: string;
  color: string;
  agentId: string;
  model: string;
  approval: GbotApproval;
}>;

/** The fields of `next` that differ from `saved`. */
export function changedGbotFields(saved: GbotDetails, next: Required<GbotFields>): GbotFields {
  const changed: GbotFields = {};
  const keys = ['name', 'title', 'description', 'soul', 'icon', 'color', 'agentId', 'model', 'approval'] as const;
  for (const key of keys) {
    if (next[key].trim() !== saved[key].trim()) (changed as Record<string, string>)[key] = next[key];
  }
  return changed;
}
