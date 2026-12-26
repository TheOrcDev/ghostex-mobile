/**
 * What a ghostex:// or pairing link does, with the app's stores and navigation passed in
 * (`DeepLinkDeps`, wired in `deepLinks.ts`), so the rules are testable under `bun test`.
 *
 * - `ghostex://voice` opens the voice screen (the "Voice mode on" notification).
 * - `ghostex://settings/notifications` opens Settings › Notifications (iOS in-app notification settings) on top of the
 *   Settings list, as the list's own row opens it (`settingsPageStack`).
 * - A pairing link (`https://ghostex.dev/pair#…`) opens the scanner with it.
 * - `ghostex://session?machineId=…&sessionId=…[&title=…][&view=question]` opens the session as a tap in
 *   the Sessions list does: in its Chat View when it opens there, else its terminal (attached first).
 *   The Android persistent notification's rows, the agent notifications and the Live Activity's rows send it.
 *   A row of the Android persistent notification adds `source=notification`: its tap also marks the session's rows
 *   read, as opening it from the bell's list does (`markOpened`), so a Done session leaves the list on both.
 *   `item=<id>` names a line of that computer's Inbox: it opens by itself, with its answers, and the session only
 *   when the line is gone. An app from before it opens the session.
 *   `view=question` (a "has a question" notification or Live Activity row) opens the Chat View, where the
 *   question card stands in place of the composer; a session without a Chat View opens its terminal.
 *   At a cold start the link waits until the stores that decide or overwrite the session's view are
 *   loaded (`storesReady`); the computer's session list may still be missing then: the session is
 *   attached, and once the list shows it (during the attach, or read anew right after it) a question link
 *   switches to its Chat View when it has one, but only after an attach that succeeded: one that ended at the time
 *   limit keeps its tab on the terminal, where the failure and Retry show. An ordinary link forces no view: the
 *   Terminal screen picks it with the rule a tap in the Sessions list uses (`chatModeArmed`) as soon as the list is
 *   there.
 *   A link that opens a tapped notification carries its opening's check (`current`): once a later tap came
 *   or the person left, no step of the opening selects, switches the view or navigates any more.
 *   An attach that ended at the terminal open's time limit opens the terminal as a successful one does (its tab shows
 *   the failure with Retry), but only while the link's opening is the latest of every entry path and the person has
 *   not moved on since it began (`beginOpening`; a tapped notification's begins at its tap, `opening`).
 */

import { readPairingCode } from '../machines/pairingCodes';
import { parseRemoteScreenLink, type RemoteScreenLink } from '../notifications/screenTarget';

const SESSION_LINK = 'ghostex://session';
const ACCOUNTS_LINK = 'ghostex://accounts';
const APPROVALS_LINK = 'ghostex://approvals';
const COMPUTER_LOAD_LINK = 'ghostex://computer-load';
const NOTIFICATIONS_SETTINGS_LINK = 'ghostex://settings/notifications';

export type SessionLinkView = 'question';

export type SessionLink = {
  machineId: string;
  sessionId: string;
  title: string;
  view: SessionLinkView | null;
  /** `notification`: a row of the Android persistent notification, which opens the session as the bell's row does. */
  source: 'notification' | null;
  /** The line of the Inbox to open instead of the session, while it is there. */
  item: string | null;
};

/** The link that opens Settings › Notifications (iOS's in-app notification settings button). */
export function notificationsSettingsDeepLink(): string {
  return NOTIFICATIONS_SETTINGS_LINK;
}

/** Whether `url` asks for Settings › Notifications (`ghostex://settings/notifications`). */
function isNotificationsSettingsLink(url: string): boolean {
  return (
    url === NOTIFICATIONS_SETTINGS_LINK ||
    url.startsWith(`${NOTIFICATIONS_SETTINGS_LINK}?`) ||
    url.startsWith(`${NOTIFICATIONS_SETTINGS_LINK}/`)
  );
}

/** A route of the root stack as a reset takes it: one that keeps its key keeps its screen. */
export type StackRoute = { key?: string; name: string; params?: object };

/**
 * The root stack that shows Settings › `page` with the Settings list under it, as the list's own row opens a page:
 * every route stays (their keys keep those screens), a new Settings follows unless Settings is on top, then the page.
 * Two columns show the list beside the page only with Settings under it (`settingsColumnsFor`); on a narrow screen
 * Back goes to the list first, then to the screen the link came over.
 */
export function settingsPageStack(routes: readonly StackRoute[], page: 'notifications'): StackRoute[] {
  const kept = routes.at(-1)?.name === 'Settings' ? [...routes] : [...routes, { name: 'Settings' }];
  return [...kept, { name: 'SettingsPage', params: { page } }];
}

/** The link that opens the Accounts & usage screen (for a specific computer when `machineId` is given). */
export function accountsDeepLink(machineId?: string): string {
  return machineId !== undefined && machineId.length > 0
    ? `${ACCOUNTS_LINK}?machineId=${encodeURIComponent(machineId)}`
    : ACCOUNTS_LINK;
}

/**
 * CDXC:Security 2026-12-05 DECISION:
 * User ("Yes, add the push"): a computer pushes its paired phones a waiting request that lets a new device or computer
 * in (pairing and server link requests only); tapping it only opens that computer's Approvals page, never approves, and
 * the notification has no approve action. gxserver sends `data.url` `ghostex://approvals` (it doesn't know the phone's
 * id for it); the tap adds the push's own `machineId` (`openTapped` in notifications/feedStore.ts). A link for a
 * computer this phone hasn't saved opens nothing.
 * SEE-ALSO: server/src/audit/notify.rs in the Ghostex repo (which waiting requests push).
 */
export function approvalsDeepLink(machineId: string): string {
  return `${APPROVALS_LINK}?machineId=${encodeURIComponent(machineId)}`;
}

/** Parses `ghostex://approvals[?machineId=...]`, or null for any other link. */
export function parseApprovalsLink(url: string): { machineId: string | null } | null {
  if (url !== APPROVALS_LINK && !url.startsWith(`${APPROVALS_LINK}?`) && !url.startsWith(`${APPROVALS_LINK}/`)) {
    return null;
  }
  const machineId = queryParam(url, 'machineId');
  return { machineId: machineId !== null && machineId.length > 0 ? machineId : null };
}

/**
 * A computer short of disk or memory (CDXC:Resources 2026-12-16 in src/machines/computerLoad.ts): its push carries
 * `data.url` `ghostex://computer-load`, and the tap adds the push's own `machineId` (`openTapped` in
 * notifications/feedStore.ts). Opening it starts the fix chat on that computer.
 */
export function computerLoadDeepLink(machineId: string): string {
  return `${COMPUTER_LOAD_LINK}?machineId=${encodeURIComponent(machineId)}`;
}

/** Parses `ghostex://computer-load[?machineId=...]`, or null for any other link. */
export function parseComputerLoadLink(url: string): { machineId: string | null } | null {
  if (url !== COMPUTER_LOAD_LINK && !url.startsWith(`${COMPUTER_LOAD_LINK}?`) && !url.startsWith(`${COMPUTER_LOAD_LINK}/`)) {
    return null;
  }
  const machineId = queryParam(url, 'machineId');
  return { machineId: machineId !== null && machineId.length > 0 ? machineId : null };
}

/** Parses `ghostex://accounts[?machineId=...]`, or null for any other link. */
export function parseAccountsLink(url: string): { machineId: string | null } | null {
  if (url !== ACCOUNTS_LINK && !url.startsWith(`${ACCOUNTS_LINK}?`) && !url.startsWith(`${ACCOUNTS_LINK}/`)) {
    return null;
  }
  const machineId = queryParam(url, 'machineId');
  return { machineId: machineId !== null && machineId.length > 0 ? machineId : null };
}

/** The link that opens a session (and, for `view: 'question'`, its question card). */
export function sessionDeepLink(link: {
  machineId: string;
  sessionId: string;
  title?: string;
  view?: SessionLinkView;
  item?: string;
}): string {
  const query = [
    `machineId=${encodeURIComponent(link.machineId)}`,
    `sessionId=${encodeURIComponent(link.sessionId)}`,
    ...(link.title !== undefined && link.title.length > 0 ? [`title=${encodeURIComponent(link.title)}`] : []),
    ...(link.view !== undefined ? [`view=${link.view}`] : []),
    ...(link.item !== undefined ? [`item=${encodeURIComponent(link.item)}`] : []),
  ];
  return `${SESSION_LINK}?${query.join('&')}`;
}

function queryParam(url: string, name: string): string | null {
  const match = new RegExp(`[?&]${name}=([^&#]*)`).exec(url);
  if (match === null) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** The session a `ghostex://session` link names, or null for any other link or one without both ids. */
export function parseSessionLink(url: string): SessionLink | null {
  if (!url.startsWith(SESSION_LINK)) return null;
  const machineId = queryParam(url, 'machineId') ?? '';
  const sessionId = queryParam(url, 'sessionId') ?? '';
  if (machineId.length === 0 || sessionId.length === 0) return null;
  return {
    machineId,
    sessionId,
    title: queryParam(url, 'title') ?? '',
    view: queryParam(url, 'view') === 'question' ? 'question' : null,
    source: queryParam(url, 'source') === 'notification' ? 'notification' : null,
    item: queryParam(url, 'item') || null,
  };
}

/** A computer as the terminal store connects to it. */
export type DeepLinkMachine = {
  id: string;
  host: string;
  username: string;
  port: number;
  transport?: 'ssh' | 'tailcat';
};

/** The session as the computer's session list has it. */
export type DeepLinkSession = {
  projectId: string;
  /** Its freshest title ('' when it has none). */
  title: string;
  hasChatView: boolean;
  /** A tap in the Sessions list opens its Chat View (Default Agent View or this tab's last choice). */
  opensInChatView: boolean;
};

export type TerminalRoute = { sessionKey: string; machineId: string; title?: string };

export type DeepLinkDeps = {
  /**
   * False until the saved computers and the saved view choices are loaded (a cold start); the link waits for
   * them, so the loading does not overwrite the view the link chose.
   */
  storesReady(): boolean;
  machine(machineId: string): DeepLinkMachine | undefined;
  session(machineId: string, sessionId: string): DeepLinkSession | undefined;
  /** Opens one line of the computer's Inbox; false when it is not there. */
  openInboxItem?(machineId: string, item: string, current?: () => boolean): Promise<boolean>;
  /** Reads the computer's session list anew (a read that starts now) and gives the session as it then lists it. */
  loadSession(machineId: string, sessionId: string): Promise<DeepLinkSession | undefined>;
  /** Back from the Terminal lands on the list of the workspace this session is in. */
  revealWorkspace(machineId: string, sessionId: string): void;
  /** Opens (or selects) the session's tab for its Chat View, without attaching its terminal. */
  openChatTab(machine: DeepLinkMachine, session: { sessionId: string; projectId?: string; title?: string }): string;
  /**
   * Shows this tab's Chat View from now on, as the Terminal screen's own toggle does, for a question's link: full
   * screen, the panes waiting until the person brings them back (`usePaneStore`'s `questionHold`).
   */
  showChatView(sessionKey: string): void;
  /**
   * Attaches the session's terminal and selects its tab. `current`, when the link opens a tapped notification, is
   * that opening's check: an attach that waited for an opening under way selects nothing once it fails.
   */
  attachSession(
    machine: DeepLinkMachine,
    session: { sessionId: string; title?: string },
    current?: () => boolean,
  ): Promise<string>;
  /**
   * `current`, when the link opens a tapped notification, is that opening's check; a navigation that waits until
   * the screens are ready checks it again before it runs.
   */
  navigate(
    route:
      | { name: 'Terminal'; params: TerminalRoute }
      | { name: 'Voice' }
      | { name: 'Accounts'; params: { machineId: string } }
      | { name: 'Approvals'; params: { machineId: string } }
      | { name: 'RemoteScreenSnapshot'; params: RemoteScreenLink }
      | { name: 'SettingsPage'; params: { page: 'notifications' } }
      | { name: 'ScanCode'; url: string },
    current?: () => boolean,
  ): void;
  /** The computer to show when `ghostex://accounts` carries no `machineId` (selected or first enabled computer). */
  defaultMachineId?(): string | undefined;
  /** Starts the low disk or memory fix chat on a saved computer (`computerLoadFix.ts`). */
  fixComputerLoad?(machineId: string): void;
  /** Runs `retry` again shortly (stores hydrate within moments of launch). */
  later(retry: () => void): void;
  /**
   * Marks read on the computer the session's rows that opening it from the bell's list marks read (`readOnOpen`),
   * once its feed is read: the tap of an Android persistent notification row.
   */
  markOpened(machineId: string, sessionId: string): void;
  /**
   * The session key of an attach that ended at the terminal open's time limit (its tab shows the failure with Retry),
   * else null.
   */
  openTimedOut(error: unknown): string | null;
  /**
   * Holds that tab on its terminal, where the failure with Retry shows, also where the session's view is its Chat View
   * (`terminalHold.ts`): the person started this open.
   */
  holdTerminal(sessionKey: string): void;
  /**
   * Begins an opening of the session from this entry path; every earlier opening of any entry path stops being
   * current. Its check is true while no later opening began and the person has not moved on since (the screens and
   * the Terminal screen's selected tab went nowhere but to this session).
   */
  beginOpening(machineId: string, sessionId: string): () => boolean;
};

/**
 * The terminal attach each opening started, as whether it succeeded. A tapped notification's opening (`opening`, begun
 * at its tap for its one session) can hand the handler a second link: a waiting push opens the session after 5 s and
 * follows with its question link once the session list shows the question (`openWaitingPush` in
 * src/notifications/feedStore.ts). That follow-up switches to the Chat View only once the attach of the same opening
 * succeeded: never while it runs, and never after it failed or ended at the time limit, where the tab stays on its
 * failure with Retry. Any other link begins its own opening.
 */
const openingAttaches = new WeakMap<() => boolean, Promise<boolean>>();

/**
 * `current` is the check of a tapped notification's opening: false once a later tap came or the person left (the
 * caller decides). It is checked at the start, at every retry while the stores load, inside the attach once an
 * opening of the same tab under way finished (before it selects), once the attach is done and once the session list
 * is read, so a superseded opening never selects, switches the view or navigates. `opening` is this link's opening
 * among every entry path's (`DeepLinkDeps.beginOpening`): an attach that ended at the time limit goes on only while it
 * holds too, up to a navigation that waits for the screens, and a later question link of that opening waits for that
 * attach (`openingAttaches`).
 */
function openSession(
  link: SessionLink,
  deps: DeepLinkDeps,
  current: (() => boolean) | undefined,
  opening: () => boolean,
): void {
  if (current?.() === false) return;
  if (!deps.storesReady()) {
    deps.later(() => openSession(link, deps, current, opening));
    return;
  }
  const machine = deps.machine(link.machineId);
  if (machine === undefined) return;
  if (link.item !== null && deps.openInboxItem !== undefined) {
    const session = { ...link, item: null };
    void deps.openInboxItem(link.machineId, link.item, current).then(
      (opened) => {
        if (!opened) openSession(session, deps, current, opening);
      },
      () => openSession(session, deps, current, opening),
    );
    return;
  }
  deps.revealWorkspace(link.machineId, link.sessionId);
  const session = deps.session(link.machineId, link.sessionId);
  const title =
    session !== undefined && session.title.length > 0 ? session.title : link.title.length > 0 ? link.title : undefined;
  const chat = session !== undefined && (link.view === 'question' ? session.hasChatView : session.opensInChatView);
  if (chat) {
    const openChat = (): void => {
      const sessionKey = deps.openChatTab(machine, {
        sessionId: link.sessionId,
        projectId: session.projectId.length > 0 ? session.projectId : undefined,
        title,
      });
      if (link.view === 'question') deps.showChatView(sessionKey);
      deps.navigate({ name: 'Terminal', params: { sessionKey, machineId: machine.id, title } }, current);
    };
    // A question link that follows an opening whose terminal attach it started: Chat only once that attach succeeded.
    const attach = link.view === 'question' ? openingAttaches.get(opening) : undefined;
    if (attach === undefined) openChat();
    else
      void attach.then((succeeded) => {
        if (succeeded && current?.() !== false) openChat();
      });
    return;
  }
  const attaching = deps.attachSession(machine, { sessionId: link.sessionId, title }, current);
  openingAttaches.set(
    opening,
    attaching.then(
      () => true,
      () => false,
    ),
  );
  void attaching
    .then(
      (sessionKey) => ({ sessionKey, check: current, timedOut: false }),
      (error: unknown) => {
        // Ended at the time limit: the tab shows the failure with Retry, so the terminal opens as on success, but only
        // while this opening is still current.
        const sessionKey = deps.openTimedOut(error);
        if (sessionKey === null) throw error;
        return { sessionKey, check: () => current?.() !== false && opening(), timedOut: true };
      },
    )
    .then(async ({ sessionKey, check, timedOut }) => {
      // The attach can take long: a later tap or the person may have moved on meanwhile.
      if (check?.() === false) return;
      // Only a current opening's timeout holds the tab on its terminal: a newer opening of the session (in its Chat
      // View, say) is the person's newer choice.
      if (timedOut) deps.holdTerminal(sessionKey);
      // On a cold start the summary may only have arrived during the attach.
      deps.revealWorkspace(link.machineId, link.sessionId);
      // A question's Chat View only after a successful attach: a timed-out tab stays on its terminal's failure and
      // Retry, also when the session list shows the session during or after the attach.
      const question = !timedOut && link.view === 'question' && session === undefined;
      const arrived = question ? deps.session(link.machineId, link.sessionId) : undefined;
      if (arrived?.hasChatView === true) deps.showChatView(sessionKey);
      deps.navigate({ name: 'Terminal', params: { sessionKey, machineId: machine.id, title } }, check);
      if (!question || arrived !== undefined) return;
      // Not there yet: read it, then show the question card when the session has a Chat View.
      const loaded = await deps.loadSession(link.machineId, link.sessionId);
      if (loaded?.hasChatView === true && check?.() !== false) deps.showChatView(sessionKey);
    })
    .catch(() => {
      // Connection failures surface on the Sessions screen as usual.
    });
}

function openAccounts(
  link: { machineId: string | null },
  deps: DeepLinkDeps,
  current: (() => boolean) | undefined,
): void {
  if (current?.() === false) return;
  if (!deps.storesReady()) {
    deps.later(() => openAccounts(link, deps, current));
    return;
  }
  const requested = link.machineId !== null && deps.machine(link.machineId) !== undefined ? link.machineId : undefined;
  const machineId = requested ?? deps.defaultMachineId?.();
  if (machineId === undefined || machineId.length === 0) return;
  deps.navigate({ name: 'Accounts', params: { machineId } }, current);
}

/** A saved computer's Approvals page, and nothing else: approving there stays the person's own tap. */
function openApprovals(
  link: { machineId: string | null },
  deps: DeepLinkDeps,
  current: (() => boolean) | undefined,
): void {
  if (current?.() === false) return;
  if (!deps.storesReady()) {
    deps.later(() => openApprovals(link, deps, current));
    return;
  }
  if (link.machineId === null || deps.machine(link.machineId) === undefined) return;
  deps.navigate({ name: 'Approvals', params: { machineId: link.machineId } }, current);
}

function openComputerLoadFix(
  link: { machineId: string | null },
  deps: DeepLinkDeps,
  current: (() => boolean) | undefined,
): void {
  if (current?.() === false) return;
  if (!deps.storesReady()) {
    deps.later(() => openComputerLoadFix(link, deps, current));
    return;
  }
  if (link.machineId === null || deps.machine(link.machineId) === undefined) return;
  deps.fixComputerLoad?.(link.machineId);
}

/** Opens the fresh waiting-window snapshot viewer only for a saved computer. */
function openRemoteScreenSnapshot(
  link: RemoteScreenLink,
  deps: DeepLinkDeps,
  current: (() => boolean) | undefined,
): void {
  if (current?.() === false) return;
  if (!deps.storesReady()) {
    deps.later(() => openRemoteScreenSnapshot(link, deps, current));
    return;
  }
  if (deps.machine(link.machineId) === undefined) return;
  deps.navigate({ name: 'RemoteScreenSnapshot', params: link }, current);
}

/**
 * Handles one incoming link (cold start or while running); links the app does not own are ignored. `current`: see
 * `openSession` (a tapped notification's opening); links from outside the app and attention-list rows have none.
 * `opening`: a tapped notification's entry-path opening, begun at its tap; any other session link begins its own here.
 */
export function handleDeepLink(
  url: string | null,
  deps: DeepLinkDeps,
  current?: () => boolean,
  opening?: () => boolean,
): void {
  if (url === null) return;
  if (url.startsWith('ghostex://voice')) {
    deps.navigate({ name: 'Voice' });
    return;
  }
  if (isNotificationsSettingsLink(url)) {
    deps.navigate({ name: 'SettingsPage', params: { page: 'notifications' } }, current);
    return;
  }
  const accounts = parseAccountsLink(url);
  if (accounts !== null) {
    openAccounts(accounts, deps, current);
    return;
  }
  const approvals = parseApprovalsLink(url);
  if (approvals !== null) {
    openApprovals(approvals, deps, current);
    return;
  }
  const computerLoad = parseComputerLoadLink(url);
  if (computerLoad !== null) {
    openComputerLoadFix(computerLoad, deps, current);
    return;
  }
  const remoteScreen = parseRemoteScreenLink(url);
  if (remoteScreen !== null) {
    openRemoteScreenSnapshot(remoteScreen, deps, current);
    return;
  }
  const pairing = readPairingCode(url);
  if (pairing !== null && pairing.kind !== 'legacyAddress') {
    deps.navigate({ name: 'ScanCode', url });
    return;
  }
  const link = parseSessionLink(url);
  if (link === null || link.sessionId.startsWith('account:') || link.sessionId.startsWith('computer:')) return;
  if (link.source === 'notification') deps.markOpened(link.machineId, link.sessionId);
  openSession(link, deps, current, opening ?? deps.beginOpening(link.machineId, link.sessionId));
}
