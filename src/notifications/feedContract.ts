/**
 * The computer's notification feed as the phone reads it: `POST /api/readNotificationFeed` and the
 * `updateNotificationFeed` answer (both return the whole feed state). Wire inventory:
 * `server/src/notification_feed/store.rs` (`item_from_row`) and
 * `packages/shared/notification-feed/notification-feed-contract.ts` in the Ghostex repo.
 *
 * The parser is the phone's trust boundary for this data. It keeps only what the attention list and
 * the event mapper use. The row's message text (`body`) is kept for the attention list's rows only, which show it as
 * the desktop's bell does; no notification, Live Activity, persistent notification or log may show it.
 *
 * CDXC:Notifications 2026-11-08 DECISION: User, on the phone's bell: "make notification look like the one on desktop
 * please". The desktop's card shows the row's body ("2 questions are waiting for your answers: …"), so the phone's
 * list rows do too; this supersedes the 2026-10-30 rule that kept the body off the phone entirely. It stays off
 * every surface outside the app's own list.
 * A row of a kind the phone does not know is skipped, never shown or notified.
 * Kept free of React Native so it is testable under `bun test`.
 */

import { parseScreenTarget, type ScreenTarget } from './screenTarget';

export const FEED_KINDS = [
  'finished',
  'needsInput',
  'bell',
  'custom',
  'resetExpiring',
  'resetRedeemed',
  // The computer's kind for an agent that ended with an error: after its five quick retries of a transient error, at
  // once for a permanent one or a program error (the session's state stays), never on a user abort. A computer that
  // predates it never sends it.
  'failed',
  // A chat message the computer could not send for good ("Not sent" on the desktop's bell, drawn red). A row in the
  // list only: no notification, as on the desktop, and the computer pushes none. An unread one stays beside the
  // session's newer rows and goes read when the failure is dealt with. A computer that predates it never sends it.
  'sendFailed',
  // A security log entry the computer recorded (`server/src/audit/notify.rs`): a row of the Notifications list only,
  // with no session behind it (`securityEntry`, `sessionId` "security:<n>"); never notified. A computer that predates
  // it never sends it.
  'security',
  // The computer is short of free disk or memory (`server/src/computer_load/notice.rs`): one row per episode, with
  // no session behind it (`sessionId` "computer:load"), removed by the computer once it has room again. A tap starts
  // the fix chat on that computer (`computerLoadFix.ts`). The computer pushes it itself (the `failed` wire kind), so
  // the phone raises no notification of its own for it. A computer that predates it never sends it.
  'computerLoad',
] as const;

export type FeedKind = (typeof FEED_KINDS)[number];

/**
 * The most rows a computer's feed holds: the host keeps its 40 newest rows and deletes older ones, read or
 * unread (`NOTIFICATION_FEED_RETENTION_LIMIT`, `server/src/notification_feed/store.rs`); it also deletes a
 * session's unread row when it writes the session's next one, and every row on Clear All.
 */
export const FEED_RETENTION_ROWS = 40;

/** Account rows (banked usage resets and exhausted account pools) belong to no session: their `sessionId` starts with this prefix. */
export const ACCOUNT_SESSION_PREFIX = 'account:';

/** Per-provider exhausted account pool rows (`account:pool:<provider>`): tapping opens Accounts. */
export const ACCOUNT_POOL_SESSION_PREFIX = 'account:pool:';

/** Computer rows (low disk or memory) belong to no session: their `sessionId` starts with this prefix. */
export const COMPUTER_SESSION_PREFIX = 'computer:';

/** Security rows belong to no session: their `sessionId` is this prefix plus the security log entry. */
export const SECURITY_SESSION_PREFIX = 'security:';

export type FeedRow = {
  /**
   * The row id, never reused (the host writes a new UUID per row). A session's new attention gets a new row
   * (the host drops its older unread one); the host also changes an unread row's `kind` in place (`finished`
   * to `needsInput`, see `eventSource.ts`).
   */
  id: string;
  projectId: string;
  sessionId: string;
  kind: FeedKind;
  /** The session title when the row was written; for an account row the host's own one-line notice. */
  title: string;
  /** The project name when the row was written; for an account row the account. */
  subtitle: string;
  /** The row's message text (the desktop card's body); '' when it has none. Shown only in the attention list. */
  body?: string;
  /** The agent icon slug the host overlays (claude, codex, ...); '' when unknown. */
  agentName: string;
  /** ISO time the row was written. */
  createdAt: string;
  read: boolean;
  /** Whether the bell panel has already shown this row (badge cleared), even while still unread. */
  seen?: boolean;
  /** Present on account rows only. */
  accountId?: string;
  /**
   * On the security row for a phone the computer added for Easy Connect without a click, while that phone is still
   * paired there: the device its Remove takes off (CDXC:RemotePairing 2026-11-12 in
   * `server/src/notification_feed/security_actions.rs`). A computer that predates it never sends it.
   */
  removeDevice?: { id: string; name: string };
  /**
   * The session's newest row while its approval is open: the computer sends it unread whatever its read state, and
   * Mark as Read, Clear and Clear all leave it, until the approval is answered (CDXC:Notifications 2026-11-02 in
   * `server/src/notification_feed/store.rs`).
   */
  awaitingApproval?: boolean;
  /**
   * Coordinator-owned `needsInput` row fired directly from a worker question in the coordinator's Inbox
   * (CDXC:Notifications 2026-12-23 in `server/src/notification_feed/worker_ask.rs`). A computer that
   * predates it never sends it.
   */
  coordinatorAsk?: boolean;
  /** The line of the Inbox it is about, which a tap opens (its id in `readInbox`); older computers never send it. */
  inboxItem?: string;
  /**
   * The session a tap opens when it is not the row's own: a coordinator's thread's approval opens the coordinator,
   * where the card is relayed (CDXC:Notifications 2026-11-14 in `server/src/worker_alerts.rs`). A computer that
   * predates it never sends it.
   */
  openSessionId?: string;
  /** Optional waiting-window target attached by newer computers (`server/src/notification_feed/screen_target.rs`). */
  screenTarget?: ScreenTarget;
};

export type FeedSnapshot = {
  readonly rows: readonly FeedRow[];
};

function text(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  return typeof value === 'string' ? value : undefined;
}

/** One wire row, or null when it lacks an identity, a time or a known kind. */
export function parseFeedRow(value: unknown): FeedRow | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  // The cast holds: `value` is a non-null object that is no array; every field taken from it is checked below.
  const raw = value as Record<string, unknown>;
  const id = text(raw, 'id');
  const projectId = text(raw, 'projectId');
  const sessionId = text(raw, 'sessionId');
  const sentKind = text(raw, 'kind');
  const kind = FEED_KINDS.find((known) => known === sentKind);
  const createdAt = text(raw, 'createdAt');
  if (!id || projectId === undefined || !sessionId || !createdAt || Number.isNaN(Date.parse(createdAt))) return null;
  if (kind === undefined) return null;
  const accountId = text(raw, 'accountId');
  const openSessionId = text(raw, 'openSessionId');
  const inboxItem = text(raw, 'inboxItem') ?? '';
  const screenTarget = parseScreenTarget(raw.screenTarget);
  const removeRaw = raw.removeDevice;
  const removeDevice =
    typeof removeRaw === 'object' && removeRaw !== null && !Array.isArray(removeRaw)
      ? { id: text(removeRaw as Record<string, unknown>, 'id') ?? '', name: text(removeRaw as Record<string, unknown>, 'name') ?? '' }
      : null;
  return {
    id,
    projectId,
    sessionId,
    kind,
    title: text(raw, 'title') ?? '',
    subtitle: text(raw, 'subtitle') ?? '',
    body: text(raw, 'body')?.trim() ?? '',
    agentName: text(raw, 'agentName')?.trim() ?? '',
    createdAt,
    read: raw.read === true,
    ...(typeof raw.seen === 'boolean' ? { seen: raw.seen } : {}),
    ...(accountId !== undefined && accountId.length > 0 ? { accountId } : {}),
    ...(raw.awaitingApproval === true ? { awaitingApproval: true } : {}),
    ...(raw.coordinatorAsk === true ? { coordinatorAsk: true } : {}),
    ...(inboxItem.length > 0 ? { inboxItem } : {}),
    ...(openSessionId !== undefined && openSessionId.length > 0 ? { openSessionId } : {}),
    ...(screenTarget !== undefined ? { screenTarget } : {}),
    ...(removeDevice !== null && removeDevice.id.length > 0 ? { removeDevice } : {}),
  };
}

/** The feed state's rows (newest first, as the host sends them), or null when `value` is no feed state. */
export function parseFeedState(value: unknown): FeedSnapshot | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  // The cast holds: `value` is a non-null object that is no array; `items` is checked to be an array next.
  const items = (value as Record<string, unknown>).items;
  if (!Array.isArray(items)) return null;
  const rows: FeedRow[] = [];
  for (const item of items) {
    const row = parseFeedRow(item);
    if (row !== null) rows.push(row);
  }
  // The cast holds: `value` is a non-null object that is no array (checked above).
  const state = value as Record<string, unknown>;
  return { rows };
}

/** An account row: no session behind it, never an OS notification (pool-limit rows open Accounts on tap). */
export function isAccountRow(row: FeedRow): boolean {
  return row.accountId !== undefined || row.sessionId.startsWith(ACCOUNT_SESSION_PREFIX);
}

/** A per-provider exhausted account pool row (`account:pool:<provider>`): no session behind it; tapping opens Accounts. */
export function isAccountPoolRow(row: Pick<FeedRow, 'sessionId' | 'accountId'>): boolean {
  return (
    row.sessionId.startsWith(ACCOUNT_POOL_SESSION_PREFIX) ||
    (row.accountId !== undefined && row.accountId.startsWith('pool:'))
  );
}

/** The one reminder before a Claude sign-in ends (gxserver's `signin:` rows): tapping opens Accounts, where it is renewed. */
export function isSignInEndsRow(row: Pick<FeedRow, 'sessionId' | 'accountId'>): boolean {
  return row.sessionId.startsWith(`${ACCOUNT_SESSION_PREFIX}signin:`) || row.accountId?.startsWith('signin:') === true;
}

/** A security log row: no session behind it, never an OS notification, a tap only marks it read. */
export function isSecurityRow(row: FeedRow): boolean {
  return row.kind === 'security' || row.sessionId.startsWith(SECURITY_SESSION_PREFIX);
}

/** A low disk or memory row of the computer itself: no session behind it, never an OS notification from the phone. */
export function isComputerRow(row: Pick<FeedRow, 'kind' | 'sessionId'>): boolean {
  return row.kind === 'computerLoad' || row.sessionId.startsWith(COMPUTER_SESSION_PREFIX);
}

/** A row with no session behind it (an account, a security or a computer row). */
export function isSessionlessRow(row: FeedRow): boolean {
  return isAccountRow(row) || isSecurityRow(row) || isComputerRow(row);
}
