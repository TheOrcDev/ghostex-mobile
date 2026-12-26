/**
 * Centralized user-facing copy quoted verbatim from the specs:
 * - docs/specs/sessions-drawer.md (§§2,4,5,6)
 * - docs/specs/onboarding.md (§1)
 * Keep these strings exactly as specified; screens must import from here, or, for the Computers screens and their
 * forms, from ./copy/machines.ts.
 *
 * CDXC:Copy 2026-09-03:
 * User decision: Ghostex-owned user-facing copy in the desktop, web, and mobile apps uses no em dashes; use punctuation that preserves the sentence's natural reading instead.
 */

import { localized, t } from './i18n';
import { gitHostTerms, type GitHostProvider } from './contract/gitProvider';
import { plural } from './plural';
import {
  RemoteScreenFilesErrorCopy,
  RemoteScreenKeyboardCopy,
  RemoteScreenSecurityCopy,
  RemoteScreenSnapshotCopy,
} from './copy/remoteScreen';

/** The first screen, shown while no computer is saved: the app's name over the connect steps. */
export const WelcomeCopy = localized({
  headline: 'Ghostex',
  subheadline: 'Your agents, from your pocket.',
} as const);

/**
 * The connect steps, the first screen's and Add a computer's: what to do on each device, in the words the
 * computer's own menu uses, then one button that opens the scanner.
 *
 * CDXC:RemotePairing 2026-11-10 DECISION:
 * The user picked the suggested first screen of the pairing page (Q2181) with "add 1 more item there please and i
 * like having icons like in the old one", and the suggested chooser without the demo (Q2182, "remove try a demo
 * computer from here pls"): three steps with icons (getting Ghostex on the computer is the third, since nothing
 * else on the screen works without it), Scan the code as the one button, and Paste a code and Use Tailscale as a
 * sheet behind "Other ways to connect". The demo stays a small link on the first screen only, where App Review
 * finds it.
 */
export const ConnectStartCopy = localized({
  /** The title of the Add a computer screen (the sessions screen's + and its menu). */
  addTitle: 'Add a computer',
  steps: [
    {
      key: 'install',
      title: 'Get Ghostex on your computer',
      lead: 'Free at ',
      link: 'ghostex.dev',
      tail: '. Skip this if it is already there.',
    },
    {
      key: 'computer',
      title: 'On your computer',
      lead: 'Open the Ghostex menu and click Connect a Phone.',
      link: '',
      tail: '',
    },
    {
      key: 'phone',
      title: 'On this phone',
      lead: 'Scan the code it shows.',
      link: '',
      tail: '',
    },
  ],
  installUrl: 'https://ghostex.dev',
  scanButton: 'Scan the code',
  otherWays: 'Other ways to connect',
  /** The quiet link beside "Other ways to connect": type the computer's SSH details instead of a code. */
  sshDetails: 'Use SSH details',
  otherWaysSheet: {
    title: 'Other ways to connect',
    paste: { title: 'Paste a code', detail: "When the camera can't scan it." },
    tailscale: { title: 'Use Tailscale', detail: "Type the computer's address and password." },
  },
} as const);

/**
 * Scan the code: one scanner for both code kinds, laid out as two steps with the camera as step 2.
 *
 * CDXC:RemotePairing 2026-11-10 DECISION:
 * The user picked take C of the scan screen page (Q2208, "Two steps, the camera is step 2"): the first screen's
 * two numbered items with icons, the camera inside step 2, Paste a code as a real second way, and "It won't scan"
 * opening its sheet. Android keeps its live camera there; an iPhone keeps Apple's scanner for now and shows the
 * still "Open the scanner" tile in the camera's place, until an in-app camera that can focus close up has been
 * tried on a real iPhone. The light is offered only where the in-app camera runs.
 */
export const ScanCopy = localized({
  title: 'Scan the code',
  steps: {
    computer: { title: '1. On your computer', detail: 'Open the Ghostex menu and click Connect a Phone.' },
    phone: { title: '2. On this phone', detail: 'Point the camera at the code it shows.' },
  },
  stillTile: 'The camera opens over this screen.',
  cameraOff: 'The camera is off for Ghostex.',
  pasteButton: 'Paste a code instead',
  openScanner: 'Open the scanner',
  lightOn: 'Turn on the light',
  lightOff: 'Turn off the light',
  wontScan: "It won't scan",
  wontScanSheet: {
    title: "It won't scan",
    hold: { title: 'Hold the phone a hand away from the screen', detail: 'Too close and the camera cannot focus.' },
    brightness: {
      title: "Turn up the computer's brightness",
      detail: 'A dim screen is hard to read.',
      detailWithLight: 'Or tap the light on this phone.',
    },
    stillNothing: {
      title: 'Still nothing?',
      detail: 'On the computer, click the Copy button under the code, send the text to this phone and paste it.',
    },
    olderComputer:
      "No Connect a Phone in the computer's menu? Ghostex 11.6 and earlier call it Connect a Device (11.3: Connect a phone); on 11.2 or earlier, click Mobile & Remote, then Connect.",
    paste: 'Paste a code',
  },
  found: (computer: string) => `Found ${computer}`,
  connecting: 'Connecting…',
  tailscaleFound: (user: string, address: string) => `Tailscale code · ${user}@${address}`,
  rejected: {
    title: "That's not a Ghostex code",
    detail: "Point at the code in the computer's Connect a device window.",
  },
  outdated: {
    title: 'This code needs a newer Ghostex app',
    detail: 'Update Ghostex on this phone, or click Copy the code on the computer and paste the code here.',
  },
  cameraDenied: 'Camera access is off for Ghostex, so paste the code instead.',
  cameraDeniedSettingsLink: 'Allow the camera in Settings',
  paste: {
    title: 'Paste an Easy Connect code',
    ledePrefix: 'On the computer, open the Ghostex menu and click Connect a Phone, then click ',
    ledeStrong: 'Copy the code',
    ledeSuffix: ', and send the text to this phone.',
    placeholder: 'ghostex-ec1:…',
    validEasyConnect: (user: string, computer: string) => `Looks like an Easy Connect code for ${user} on ${computer}`,
    validTailscale: (user: string, computer: string) =>
      `Looks like a Ghostex Tailscale code for ${user} on ${computer}`,
    validLegacy: 'Looks like a pairing address. You will be asked for the computer name and user next.',
    invalid: "That doesn't look like a Ghostex code.",
    outdated: 'This code is from a newer Ghostex. Update Ghostex on this phone to pair with it.',
    button: 'Pair',
  },
  tailscalePassword: {
    eyebrow: 'Tailscale',
    title: 'One more thing: your computer password',
    lede: "The code filled in everything else. The password is saved in this phone's secure keystore and never leaves it.",
    summary: { computer: 'Computer', address: 'Address', username: 'Username' },
    passwordLabel: (user: string) => `Password for ${user}`,
    button: 'Save and connect',
    keyHint: "Prefer an SSH key? Skip the password and set one up later on the computer's page, under Advanced.",
    emptyPassword: 'Enter the password for this user on the computer.',
  },
} as const);

/** Under a pairing PIN, and why words show instead while one of the two is older (`PairingCode.tsx`). */
export const PairingCodeCopy = localized({
  hidden: 'PIN hidden in Broadcast mode',
  older: 'One of the two has an older Ghostex, so both show words. Update it to get a PIN instead.',
  olderThere: (computer: string) =>
    t('{name} has an older Ghostex, so both show words. Update Ghostex there to get a PIN instead.').replace(
      '{name}',
      () => computer,
    ),
});

/**
 * After a code is scanned: the screen that waits for Approve on the computer, and the screen a failed pairing
 * stays on until the person acts. Each failure names what really happened, in the computer's own words for the
 * way back ("Connect a Phone").
 */
export const PairingCopy = localized({
  checkTitle: 'Check your computer',
  checkPinLede: (computer: string) =>
    `${computer} shows a PIN. If it matches this one, click Approve there.`,
  checkLede: (computer: string) =>
    `${computer} shows words. If they are the same as these, click Approve there. ${PairingCodeCopy.olderThere(computer)}`,
  waiting: 'Waiting for Approve on the computer…',
  minutesLeft: (minutes: number) => (minutes <= 1 ? 'Less than a minute left' : `${minutes} minutes left`),
  showsNothing: 'The computer shows nothing',
  cancel: 'Cancel',
  showsNothingSheet: {
    title: 'The computer shows nothing?',
    steps: [
      {
        title: 'Look for the PIN on the computer',
        detail:
          'It shows in its Connect a device window, or in a window called "Is this your phone?". It can take a few seconds.',
      },
      {
        title: 'Open Settings > Devices there',
        detail: 'A phone that waits for approval is listed there, with its PIN and Approve.',
      },
      {
        title: 'Still nothing? Start again',
        detail: 'Tap Cancel, click Connect a Phone on the computer again, and scan the new code.',
      },
    ],
  },
  scanAgain: 'Scan again',
  pasteInstead: 'Paste a code instead',
  details: 'Details',
  hideDetails: 'Hide details',
  backToComputer: 'On the computer, click Connect a Phone again, then scan the new code.',
  failure: {
    timedOut: {
      title: 'Nobody approved this phone in time',
      body: (computer: string, minutes: number | null) =>
        `${minutes !== null && minutes > 0 ? `${computer} waited ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.` : `${computer} stopped waiting.`} On the computer, click Connect a Phone again, then scan the new code.`,
    },
    dropped: {
      title: 'The computer stopped waiting',
      body: (computer: string) =>
        `${computer} let go of this phone's request before anyone approved it, for example because Ghostex there restarted. Click Connect a Phone there again, then scan the new code.`,
    },
    expired: {
      title: 'That code is used up',
      body: 'A code works once, for 3 minutes. On the computer, click Connect a Phone again, then scan the new code.',
    },
    denied: {
      title: 'The computer said no',
      body: (computer: string) =>
        `This phone was turned away on ${computer}. If that was a mistake, click Connect a Phone there again and scan the new code.`,
    },
    noSecret: {
      title: 'That code is not complete',
      body: 'It was copied while the Connect a device window was closed. Open that window on the computer and scan the code it shows.',
    },
    wordsMismatch: {
      title: 'The PIN did not match',
      body: 'So pairing stopped, to keep this phone safe. On the computer, click Connect a Phone again, then scan the new code.',
    },
    needsUpdate: { title: 'Update Ghostex on this phone' },
    computerTooOld: { title: 'Update Ghostex on the computer' },
    unreachable: {
      title: (computer: string) => `Can't reach ${computer}`,
      body: 'Keep Ghostex open on the computer and check that both have internet, then scan again.',
    },
    notFinished: {
      title: (computer: string) => `Lost touch with ${computer}`,
      body: (computer: string) => `If you approved this phone there, ${computer} couldn't be reached to finish.`,
    },
    rejected: { title: (computer: string) => `Couldn't pair with ${computer}` },
  },
  /** The line on top of Sessions once a new computer answers: pairing ends in the sessions list. */
  connected: (computer: string) => `Connected to ${computer}`,
  connectedSessions: (total: number, working: number) =>
    `${total} ${total === 1 ? 'session' : 'sessions'}${working > 0 ? `, ${working} working` : ''}`,
  dismiss: 'Dismiss',
} as const);

export const SessionCopy = localized({
  /** Row/menu title fallback when a session has no display title. */
  fallbackTitle: 'Ghostex Session',
  /** A worktree session's branch, as its badge reads to a screen reader (the Project list's row, a Session Wall tile). */
  inWorktree: (branch: string) => `In worktree ${branch}`,
  inProject: (project: string) => `In project ${project}`,
  /** A Unified card's third line for a session whose folder is not under git. */
  noSourceControl: 'Untracked',
  /** A Unified card's third line while its branch is not known and none was seen before. */
  noBranch: 'No branch',
  /** A Claude cloud session row's leading orange cloud, for screen readers. */
  claudeCloud: "Runs in Claude's cloud",
  /** Tapping a cloud row when the phone could not open its claude.ai page. */
  claudeCloudOpenFailed: "Couldn't open Claude's page. Try again.",
  /** Desktop parity: project cards say exactly "No sessions". */
  /** The row an open project with no sessions shows; a tap starts the project's remembered agent there (desktop rows.rs "New Session"). */
  emptyProjectRow: 'New Session',
  /**
   * What a coordinator's older-threads row reads: `finished` of its `count` older threads are finished (merged or
   * cleaned up), and when they all are it names them so (desktop threads.rs `render_older_threads_row`).
   */
  olderThreadsRow: (count: number, finished: number, shown: boolean, subworkers = false): string => {
    if (subworkers) {
      if (shown) return 'Hide finished subworkers';
      return count === 1 ? '1 finished subworker' : `${count} finished subworkers`;
    }
    const allFinished = finished === count;
    if (shown) return allFinished ? 'Hide finished threads' : 'Hide older threads';
    if (allFinished) return count === 1 ? '1 finished thread' : `${count} finished threads`;
    return count === 1 ? '1 older thread' : `${count} older threads`;
  },
  /** A coordinator's merged-worktrees banner (CleanupBanner.tsx; desktop cleanup_banner.rs). */
  mergedWorktrees: (count: number) => (count === 1 ? '1 merged worktree' : `${count} merged worktrees`),
  cleanUpAll: 'Clean up all',
  cleanUpAllHint: (count: number) =>
    count === 1
      ? 'Remove the worktree of this thread and put it to sleep. A worktree with uncommitted changes is kept.'
      : `Remove the worktrees of these ${count} threads and put them to sleep. A worktree with uncommitted changes is kept.`,
  keepWorktrees: 'Keep',
  keepWorktreesHint: "Keep these threads and their worktrees. Ghostex won't ask again for these PRs.",
  cleanedUpWorktrees: (count: number) => (count === 1 ? 'Cleaned up 1 worktree' : `Cleaned up ${count} worktrees`),
  /** Why the computer kept merged threads' worktrees (gx-core `CleanupKept::words`). */
  keptWorktrees: (count: number, reasons: readonly string[]): string => {
    const words: Record<string, string> = {
      uncommitted: 'uncommitted changes',
      ignored: 'ignored files',
      hidden: 'hidden changes',
      unmerged: 'unmerged commits',
    };
    return `${count} kept: ${reasons.map((reason) => words[reason] ?? 'other reasons').join(', ')}`;
  },
  undoCleanup: 'Undo',
  undoCleanupHint: 'Put the worktrees back on their branches and keep them.',
  dismissCleanupHint: 'Hide this line. The threads stay asleep under the coordinator.',
  cleaningUp: 'Cleaning up…',
  /**
   * A row's merged-PR/MR offer: its line-1 badge and the sheet the badge opens (MergedPrSheet.tsx,
   * the desktop's merged-PR popup). `prNumber` is null when the computer did not send the number.
   */
  mergedPrTitle: (prNumber: number | null, provider: GitHostProvider = 'github') => {
    const terms = gitHostTerms(provider);
    return prNumber === null ? `${terms.short} is merged` : `${terms.short} ${terms.numberPrefix}${prNumber} is merged`;
  },
  mergedPrBadgeHint: 'Opens Clean up and Keep for this worktree',
  mergedPrBody:
    "Clean up removes this session's worktree and parks the session. Keep leaves both and won't ask again for this PR.",
  mergedPrBodyFor: (provider: GitHostProvider = 'github') => {
    const terms = gitHostTerms(provider);
    return `Clean up removes this session's worktree and parks the session. Keep leaves both and won't ask again for this ${terms.short}.`;
  },
  mergedPrOpen: 'Open PR',
  mergedPrOpenFor: (provider: GitHostProvider = 'github') => gitHostTerms(provider).openShort,
  mergedPrKeep: 'Keep',
  mergedPrCleanUp: 'Clean up',
  /** Desktop reference sidebar section label. */
  projectsSectionTitle: 'Projects',
  /**
   * Desktop in-project kind disclosures (session-group-section.tsx renders
   * these as Browser / Pinned / Sessions above the first row of each kind).
   */
  browserKindLabel: 'Browser',
  pinnedKindLabel: 'Pinned',
  autopilotKindLabel: 'Autopilot',
  /** The Space row's Autopilot tile (components/sessions/SpaceTabs.tsx): what a tap on it does. */
  autopilotTileHint: 'Shows only Autopilot. Tap again for your projects.',
  draftsKindLabel: 'Drafts',
  parkedKindLabel: 'Parked',
  workingKindLabel: 'Working',
  snoozedKindLabel: 'Snoozed',
  sessionsKindLabel: 'Sessions',
  unknownRecency: 'Unknown',
  attachCommandCopied: 'Attach command copied',
} as const);

/**
 * The session wall: the Sessions list's list/tiles switch on the unfolded iPhone Duo and its tiles (the session wall
 * design's words). A badge says in a word what the row's dot says by colour; waiting for approval, which
 * the design predates, takes the agents pane's words.
 */
export const WallCopy = localized({
  showList: 'Show as list',
  showTiles: 'Show as tiles',
  badge: {
    approval: 'Waiting for approval',
    question: 'Has a question',
    failed: 'Failed',
    working: 'Working',
    attention: 'Waiting',
    backgroundWork: 'Background work',
  },
  /** The thumbnail of a session whose screen the computer could not read. */
  previewUnavailable: 'No preview',
  /**
   * A tile for VoiceOver: its title, then its badge word or the row's time label when it has one, then the worktree
   * its session runs in when its row names one.
   */
  tile: (title: string, status: string | null, worktree?: string) =>
    [title, status, worktree === undefined ? null : SessionCopy.inWorktree(worktree)]
      .filter((part) => part !== null)
      .join(', '),
} as const);

/**
 * Group sessions by tags: the Unified list's group headers, the switch in Sort & Filter and Settings, and the Session
 * Tags settings' status entries and reordering (the approved status-groups design's words).
 */
export const SessionGroupsCopy = localized({
  switchLabel: 'Group sessions by tags',
  switchDetail: 'Group Unified by the Session Tags order. Change the order in Session Tags.',
  /** The switch's Settings search result while the Project sidebar is chosen, which does not show the switch. */
  searchInProjectSidebar: 'In the Unified sidebar. Choose Unified sidebar under Sidebar, and the switch shows below.',
  movingKept: 'The Moving section is not shown while grouping is on. Its setting is kept.',
  /** The status entries' names, which are also their groups' headers. */
  status: {
    'status-needs-you': 'Needs you',
    'status-question': 'Question',
    'status-error': 'Error',
    'status-finished': 'Finished (not yet read)',
    'status-working': 'Working',
    'status-idle': 'Idle',
  },
  noTag: 'No tag',
  /** The quiet caption of a status entry in Session Tags. */
  statusCaption: 'Status',
  /** A group header or a project heading inside a group, for VoiceOver: "Needs you, 1 card". */
  headerLabel: (name: string, count: number) => `${name}, ${count} ${count === 1 ? 'card' : 'cards'}`,
  /** The "+" beside a project heading inside a group. */
  newSessionIn: (project: string) => `New session in ${project}`,
  tags: {
    reorderCaption:
      'Drag a handle to reorder, or tap it for Move Up and Move Down. Add, rename or delete tags on a computer.',
    statusCaption:
      'Status follows the agent. These entries are never offered in Tag As. The first enabled entry that applies sets the group.',
    syncCaption:
      'The order changes on this phone now. It reaches a connected computer at the next exchange only while Carry settings between computers is on and that computer syncs Sidebar organization. Otherwise it stays on this phone.',
    handleLabel: (name: string, position: number, total: number) => `Move ${name}, position ${position} of ${total}`,
    menuTitle: (name: string, position: number) => `${name}, position ${position}`,
    moveUp: 'Move Up',
    moveDown: 'Move Down',
    moveToTop: 'Move to top',
    done: 'Done',
    moved: (name: string, position: number) => `${name} moved to position ${position}.`,
  },
} as const);

/**
 * Sessions that wait with nothing in the Inbox, on the line above the Sessions screen's bottom bar (`InboxLine.tsx`).
 */
export const TriageCopy = localized({
  /** Beside the title of the one session that waits with nothing in the Inbox. */
  waitsForYou: 'Waiting for you',
  /** Several of them. */
  waiting: (count: number) => `${count} waiting`,
} as const);

/** The floating context menu (`ContextMenu.tsx`). */
export const ContextMenuCopy = localized({
  /** The dimmed screen around the menu, as VoiceOver names it: a tap on it closes the menu. */
  close: 'Close menu',
  /**
   * A session menu row whose work waits for the menu to go (Make Main Coordinator), when the menu did not report
   * that it had gone in time: the work was dropped, not started (SessionsScreen.tsx `SESSION_MENU_DISMISS_LIMIT_MS`).
   */
  notStarted: "That didn't run. Try again.",
} as const);

/** Session search (the Sessions header's search button), worded as the desktop's Sessions search. */
export const SessionSearchCopy = localized({
  buttonLabel: 'Search sessions',
  close: 'Close search',
  clear: 'Clear search',
  nothingFound: (words: string) => t('Nothing has the words “{words}”').replace('{words}', () => words),
  nothingFoundDetail: 'Check the spelling, or try a shorter word.',
  noSessionsTitle: 'No sessions yet',
  noSessions: 'Start an agent and it shows up here.',
  noClosedTitle: 'No closed sessions yet',
  closedFailedTitle: "Closed sessions didn't load",
  unknownDay: 'Unknown day',
  loadingClosed: 'Loading closed sessions...',
  closedUnavailable: (computers: string) => `Closed sessions could not be loaded from ${computers}.`,
  restoring: 'Restoring...',
  restoreFailed: (reason: string) => `Could not restore this session. ${reason}`,
  notRestorable: 'This session can no longer be restored.',
} as const);

/** Find Prompts (the GUI for `gx f`) and the prompt screen it opens. */
export const FindPromptsCopy = localized({
  title: 'Find Prompts',
  promptTitle: 'Prompt',
  placeholder: 'Search every prompt you have sent',
  clear: 'Clear search',
  allAgents: 'All agents',
  allProjects: 'All projects',
  agentsTitle: 'Filter by agent',
  projectsTitle: 'Filter by project',
  projectsPlaceholder: 'Filter projects...',
  noProjects: 'No projects found.',
  groupByDay: 'Days',
  groupByDayOn: 'Stop grouping results by day',
  groupByDayOff: 'Group results by day',
  noHistory: (computer: string) => `No agent prompt history was found on ${computer}.`,
  noMatches: 'No prompts match this search.',
  searchFailed: 'Pull down to try again.',
  noProject: 'No project',
  favorite: 'Favorite this prompt',
  unfavorite: 'Remove this prompt from favorites',
  resume: 'Resume',
  fork: 'Fork',
  forkTitle: 'Fork prompt into',
  copy: 'Copy',
  star: 'Star',
  starred: 'Starred',
  copied: 'Prompt copied to the clipboard.',
  copyFailed: 'Could not copy.',
  resumeFailed: 'Could not resume.',
  forkFailed: 'Could not fork.',
  gone: 'This prompt is no longer in the results. Go back and search again.',
} as const);

/** STATE_CARD copy + status lines, sessions-drawer.md §5. */
export const StateCardCopy = localized({
  noMachines: {
    title: 'Add your computer',
    body: 'Add the computer that runs Ghostex and its sessions.',
    actionHint: 'Add a computer',
    status: 'Add a machine to connect to Ghostex over Tailscale.',
  },
  connecting: {
    title: 'Connecting',
    body: (label: string) => `Opening SSH to ${label} and loading its Ghostex sessions.`,
    actionHint: 'Show connection options',
  },
  failure: {
    title: 'Connection needs attention',
    fallbackBody: 'Could not connect to the selected machine.',
    actionHint: 'Show connection options',
  },
  empty: {
    title: 'No sessions yet',
    body: 'The computer is connected and has no sessions. Start an agent and it shows up here.',
    actionHint: 'New session',
  },
  /** Active projects with nothing in it (src/spaces/activeProjects.ts). */
  activeProjectsEmpty: {
    title: 'Nothing active right now',
    body: 'A project shows here while an agent works or waits in it, and for 8 hours after you last used it.',
    actionHint: 'New session',
  },
} as const);

/** The names of the path an Easy Connect link is on (`easyConnectRouteName` in machines/easyConnectPathModel.ts). */
export const RouteNameCopy = localized({
  privateRelay: 'Private Relay',
  globalRelay: 'Global Relay',
  direct: 'Direct',
  sameNetwork: 'Same network',
} as const);

/**
 * Fall back to Easy Connect: the dialog the phone shows the first time it connects to a Tailscale or SSH computer that
 * can offer Easy Connect (src/components/security/EasyConnectFallbackAsk.tsx), and the switch on the computer's page
 * (CDXC:RemotePairing 2026-11-13 in src/machines/easyConnectRoute.ts). Neither answer is preselected.
 */
export const EasyConnectFallbackCopy = localized({
  askTitle: 'Fall back to Easy Connect?',
  /** `via` is how this phone reaches the computer otherwise: "Tailscale", or "SSH" for a plain SSH pairing. */
  askBody: (computer: string, via: string) =>
    `When ${via} can't reach ${computer}, this phone can connect through Easy Connect instead. You can change this later on ${computer}'s page in Devices.`,
  yes: 'Fall back',
  no: "Don't fall back",
  label: 'Fall back to Easy Connect',
  on: (via: string) => `When ${via} can't reach it, this phone connects through Easy Connect.`,
  off: (via: string) => `Off. This phone connects over ${via} only.`,
  undecided: (via: string) =>
    `Not chosen yet. On: when ${via} can't reach it, this phone connects through Easy Connect.`,
  waiting: (computer: string) => `Asking ${computer} to add this phone to Easy Connect.`,
  notAdded: (computer: string) => `${computer} hasn't added this phone to Easy Connect yet.`,
  computerOff: (computer: string) =>
    `Easy Connect is off on ${computer}. Turn it on in Ghostex Settings › Devices there.`,
  askAgain: 'Ask again',
} as const);

/** The Connections sheet (src/components/sessions/ConnectionsSheet.tsx) and the Sessions screen's computer icons. */
export const ConnectionsCopy = localized({
  title: 'Connections',
  summary: (counts: { failed: number; slow: number; fine: number }) =>
    [
      counts.failed > 0 ? `${counts.failed} can't connect` : null,
      counts.slow > 0 ? `${counts.slow} slow` : null,
      counts.fine > 0 ? `${counts.fine} fine` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(', '),
  status: {
    failed: "Can't connect",
    slow: 'Slow',
    connecting: 'Connecting…',
    connected: 'Connected',
    notConnected: 'Not connected',
  },
  tailscaleOff: 'Tailscale is off on this phone.',
  tailscaleOffFix: 'Turn it on in the Tailscale app, then come back. Ghostex reconnects by itself.',
  slowRoundTrip: (ms: number) => `Each round trip takes about ${ms} ms.`,
  slowDrops: (count: number) => `Its connection dropped ${count} times in the last 5 minutes.`,
  openTailscale: 'Open Tailscale',
  retry: 'Retry',
  retryAll: 'Retry all',
  retrying: 'Retrying',
  resetConnection: 'Reset connection',
  resetAll: 'Reset all',
  /**
   * A problem group's title and what to do, for one computer (`one`) or several (`many`); CDXC:RemoteMachines
   * 2026-12-06 in src/components/sessions/connectionProblems.ts.
   */
  problems: {
    notAnswering: {
      title: 'Not answering',
      one: "Make sure it's awake, online and Ghostex is open.",
      many: "Make sure they're awake, online and Ghostex is open.",
    },
    tailscaleOff: {
      title: 'Tailscale is off',
      one: 'Turn it on in the Tailscale app. Ghostex reconnects by itself.',
      many: 'Turn it on in the Tailscale app. Ghostex reconnects by itself.',
    },
    busy: {
      title: 'Computer is busy',
      one: "Reset connection frees it up. Programs in terminals that aren't agents end.",
      many: "Reset all frees them up. Programs in terminals that aren't agents end.",
    },
    dropped: {
      title: 'Connection dropped',
      one: 'Ghostex reconnects by itself.',
      many: 'Ghostex reconnects by itself.',
    },
    sshOff: {
      title: 'SSH is off',
      one: 'Turn on SSH on the computer, and check the saved port.',
      many: 'Turn on SSH on each computer, and check the saved ports.',
    },
    password: {
      title: 'Password refused',
      one: 'Save the right password in Remote Settings.',
      many: 'Save the right passwords in Remote Settings.',
    },
    needsPassword: {
      title: 'Needs a password',
      one: 'Save a password or set up SSH keys in Remote Settings.',
      many: 'Save a password or set up SSH keys in Remote Settings.',
    },
    hostKey: {
      title: "Computer's key changed",
      one: "Check it's the right computer, then reset its key in Remote Settings.",
      many: "Check they're the right computers, then reset their keys in Remote Settings.",
    },
    ghostexNotRunning: {
      title: "Ghostex isn't answering",
      one: 'Open Ghostex on the computer.',
      many: 'Open Ghostex on each computer.',
    },
    slow: {
      title: 'Slow',
      one: 'If it stays slow, send the logs.',
      many: 'If they stay slow, send the logs.',
    },
    other: {
      title: "Can't connect",
    },
  },
  /** The quiet list under the problem groups. */
  connectedList: 'Connected',
  othersList: 'Other computers',
  remoteSettingsFor: (name: string) => `Remote Settings for ${name}`,
  retryFor: (name: string) => `Retry ${name}`,
  remoteSettings: 'Remote Settings',
  sendLogs: 'Send logs',
  logs: 'Logs',
  devices: 'Devices',
  easyConnect: 'Easy Connect',
  tailscale: 'Tailscale',
  demo: 'Sample, on this phone',
  roundTrip: (ms: number) => `${ms} ms`,
  /** Settings › Devices. */
  computers: 'Computers',
  noComputers: 'No computers yet',
  noComputersDetail: 'Add a computer to see its connection here.',
  addComputer: 'Add a computer',
  troubleshooting: 'Troubleshooting',
} as const);

/** The Logs sheet (src/components/common/LogsSheet.tsx). */
export const LogsCopy = localized({
  export: 'Export',
  exporting: 'Exporting…',
  exportFailed: "Couldn't export",
  subtitleNewest: (shown: number, total: number) =>
    `The newest ${shown} of ${plural(total, 'event', 'events')} on this phone. Copy, Export and Send take them all.`,
} as const);

/** Logs › Send to developer (src/components/common/SendLogsReview.tsx, src/feedback/logReport.ts). */
export const SendLogsCopy = localized({
  button: 'Send to developer',
  title: 'Send these logs?',
  lede: 'They go to the Ghostex developer as a bug report. Check what is in them first; nothing is sent until you press Send.',
  public:
    'The report becomes a GitHub issue in the public Ghostex repository (github.com/maddada/Ghostex), where anyone can read it.',
  included: {
    events: "This phone's connection and status events",
    device: 'The app version and the phone system (such as iOS 27)',
    routes: 'Routes and timings: relays, round trips, drops',
  },
  lines: (count: number) => `· ${count} ${count === 1 ? 'line' : 'lines'}`,
  replaced: 'IP addresses, user names, computer names, host names and keys',
  replacedDetail: '(replaced with placeholders)',
  never: 'Your sessions, chats, prompts and terminal text',
  neverDetail: '(never included)',
  notePlaceholder: 'What went wrong? (optional)',
  usernamePlaceholder: 'Your GitHub username, to hear back (optional)',
  badUsername: 'That is not a GitHub username.',
  showText: 'See the exact text that will be sent',
  hideText: 'Hide the exact text',
  cancel: 'Cancel',
  send: 'Send',
  sent: (issue: number) => `Sent as issue #${issue}`,
  sentDetail: 'Thanks. The developer reads every report.',
  openIssue: 'Open issue',
  done: 'Done',
} as const);

/** Failure summarization copy map, sessions-drawer.md §5. */
export const FailureCopy = localized({
  hostKey:
    "SSH host key verification failed. Reset this phone's saved host key on its page, under Advanced › Host key, or confirm you are connecting to the right computer.",
  permissionDeniedWithPassword:
    'SSH rejected the saved password. Update the saved machine password or choose another machine.',
  permissionDeniedWithoutPassword:
    'SSH needs a key or password. Open the machine settings and save a password, or configure SSH keys/Tailscale SSH.',
  refused:
    'The computer is reachable, but SSH refused the connection. Turn on SSH access on the computer and confirm the saved SSH port.',
  unreachable:
    'Could not reach the computer. Confirm both devices are online and the computer is awake. For a Tailscale connection, check Tailscale on both devices.',
  timedOut:
    "The computer didn't answer. The connection timed out; check that the computer is awake and Ghostex is open.",
  /** A Tailscale computer while Tailscale is off on this phone: it isn't dialled (src/remote/tailscaleOff.ts). */
  tailscaleOff: 'Tailscale is off on this phone. Turn it on in the Tailscale app and Ghostex connects by itself.',
  /** The SSH socket closed under a running command (libssh2's socket errors, "Exec read failed: -43"). */
  connectionDropped:
    'The connection to the computer dropped. Ghostex reconnects by itself; if it keeps dropping, check that the computer is awake and on the network.',
  /** The computer refused a new channel on a working connection, or the phone's own slots were full. */
  channelsBusy:
    "Ghostex is busy on the computer and tries again by itself. If it stays busy, Reset connection frees it up; programs running in terminals that aren't agents end, and those terminals need opening again.",
  /** The sessions list's line while Ghostex on the computer starts; the store sets it there. */
  ghostexNotAnswering: "They'll appear in a moment.",
  /** Any other action that failed because Ghostex on the computer didn't answer. */
  ghostexNotRunning: "Ghostex on the computer isn't answering yet. Open it there, or try again in a moment.",
  /** Ghostex on the computer was too busy to finish (its database stayed locked); trying again works. */
  computerBusy: "Ghostex on the computer was busy and couldn't finish that. Try again in a moment.",
  /** An action the computer refused for a reason the phone doesn't recognise; the raw text goes to the app log. */
  computerRefused:
    "Ghostex on the computer couldn't do that. Try again; if it keeps failing, check Ghostex on the computer.",
  /** The same failure after about 30 s, the sidebar's and the chat's long-wait line. */
  ghostexNotAnsweringLong: 'Sessions are taking longer than usual to load. If this keeps happening, restart Ghostex.',
  noCli:
    'Connected over SSH, but the computer could not find the Ghostex CLI. Install Ghostex CLI and make sure ghostex is available in the SSH login shell.',
  oldCli:
    'Connected over SSH, but this computer has an older Ghostex CLI. Update Ghostex on that computer, then try again.',
  outdatedForFeature:
    "This machine's Ghostex is too old for this feature. Update Ghostex on the machine, then try again.",
  persistenceNotZmx:
    'One setting on the computer needs changing: open Ghostex Settings there and turn on keeping terminals running in the background.',
  zmxMissing: 'Part of Ghostex is missing on the computer. Reinstall Ghostex there, then try again.',
  wslUnavailable: 'Initialize the WSL distribution selected in Windows Ghostex settings.',
  emptyOutput: 'Could not connect to the machine.',
  noJson: 'Ghostex CLI did not return JSON.',
  incompleteJson: 'Ghostex CLI returned incomplete JSON.',
} as const);

/** Machine list/editor copy, sessions-drawer.md §4. */
export const MachineCopy = localized({
  emptyCard: {
    title: 'No computers yet',
    body: 'Add the computer that runs Ghostex and its sessions.',
  },
  editor: {
    addTitle: 'Add a computer',
    editTitle: 'Edit machine',
    body: 'Ghostex connects over SSH, then runs the Ghostex CLI on this computer to list and attach its sessions.',
    passwordBody:
      'Leave the password empty to use SSH keys or Tailscale SSH. If entered without saving, it stays only in memory for this app run.',
    savePasswordCheckbox: 'Save password securely on this device',
    passwordHintNew: 'SSH password (optional)',
    passwordHintEdit: 'SSH password (leave blank to keep saved password)',
  },
  /** "Scan" affordance next to the Easy Connect address field; opens the Scan code screen. */
  scanner: {
    buttonLabel: 'Scan',
    buttonAccessibilityLabel: 'Scan the Easy Connect code shown on the computer',
  },
  validation: {
    port: 'Use a port from 1 to 65535.',
    duplicate: 'This SSH target is already saved.',
    duplicateComputer: (name: string) => `This computer is already saved as ${name}. Edit that one instead.`,
    savePasswordWithoutPassword: 'Enter a password or uncheck Save password.',
    general: 'Fix the highlighted machine details.',
    emptyPassword: 'Enter the SSH password.',
    tailcatTokenEmpty: 'Paste the Easy Connect pairing address for this computer.',
    tailcatTokenPrefix: 'An Easy Connect pairing address starts with "tc".',
  },
  card: {
    neverConnected: 'Never connected',
    lastConnected: (recency: string) => `Last connected ${recency}`,
    switchHint: 'Tap this card to switch to this machine.',
    selectedSuffix: ' · Selected',
  },
} as const);

/** Attach/creation progress copy, sessions-drawer.md §§5,6. */
export const ProgressCopy = localized({
  preparingAttach: (alias: string) => `Opening ${alias}…`,
  attached: (alias: string, label: string) => `Opened ${alias} on ${label}.`,
  creatingTerminal: (project: string) => `Creating a terminal in ${project}…`,
  startingAgent: (agent: string, project: string) => `Starting ${agent} in ${project}…`,
  startingCoordinator: (project: string) => `Starting a coordinator in ${project}…`,
  noStableProjectId: "Can't start a chat in this project here. Reopen it on the computer, then try again.",
  openedInBrowser: (name: string) => `Opened ${name} in the browser.`,
  restoringProject: (title: string) => `Restoring ${title}...`,
  restoredProject: (title: string) => `Restored ${title}.`,
} as const);

/**
 * The Sessions header's New session button (screens/sessions-screen/new-session-button.tsx): its
 * project sheet and what it says when it cannot start, as card wording (a short title, then what
 * happened and what to do).
 */
/** A new chat that opens before its computer has made it (screens/StartingChatScreen.tsx). */
export const StartingChatCopy = localized({
  starting: 'Starting the chat…',
  sendsWhenReady: 'Sends when the chat is ready…',
  placeholder: 'Type your first message',
  send: 'Send',
  failedTitle: "Couldn't start the chat",
  tryAgain: 'Try again',
  lateTitle: 'Message not sent',
  late: 'The chat took too long to start. Your message was copied, so you can paste it there.',
});

export const NewSessionCopy = localized({
  button: 'New session',
  offlineTitle: 'Computer not connected',
  offline: (computer: string) => `${computer} isn't connected. Reconnect it, then try again.`,
  unreachable: (computers: readonly string[]) =>
    computers.length === 1
      ? `Can't reach ${computers[0]}. Reconnect it, then try again.`
      : "Can't reach your computers. Reconnect them, then try again.",
  goneTitle: 'Project not found',
  gone: (computer: string) => `This project is no longer on ${computer}. Pick another one.`,
  loadingTitle: 'Still loading',
  loading: 'Your computers are still loading. Try again in a moment.',
  loadingOne: (computer: string) => `${computer} is still loading. Try again in a moment.`,
  unopenedTitle: "Couldn't open it",
  unopened: "The computer didn't say what it started. Look for it in the list.",
} as const);

/** The project header's Actions… list and the hint shown when an action cannot start. */
export const ActionCopy = localized({
  /** Section names of the desktop's Actions settings. */
  projectHeading: 'Project Actions',
  globalHeading: 'Global Actions',
  startFailedTitle: (name: string) => `Couldn't start ${name}`,
  /** A Global Action tapped after the computer's latest summary stopped offering them. */
  globalActionsUnavailable: (computer: string) => `Global Actions are no longer available on ${computer}.`,
} as const);

/**
 * Add Project flow copy,
 * adapted to Ghostex mobile: the machine is chosen by the entry-point context
 * menu, and there is no in-app source-control settings screen to deep-link to.
 */
export const AddProjectCopy = localized({
  githubSignInNextStep: 'Signed out of GitHub here. Sign in on the next step to list your repositories.',
  sourceTitle: 'Add Project',
  localTitle: 'Local folder',
  destinationTitle: 'Clone destination',
  machineLine: (label: string) => `Adding a project on ${label}.`,
  machineMissing: 'This machine is no longer saved on this device.',
  sourcesSection: 'Choose a source',
  localRowTitle: 'Local folder',
  localRowDescription: 'Browse a folder on disk',
  askRowTitle: 'Ask an agent',
  askRowDescription: 'Say which project you want',
  askQuestion: 'Which project do you want?',
  askPlaceholder: 'Get the pricing site',
  askHint:
    "The agent looks on your computers first and clones the project from GitHub if it isn't there. It asks when it isn't sure, and never overwrites a folder.",
  askButton: 'Ask',
  askNoAnswer: "The computer didn't answer. Try again.",
  browseSection: 'Browse folders',
  browseEmpty: 'No folders here',
  /** The empty folder card's line: with New folder (Add project › on this computer), or without (the destination). */
  browseEmptyNewFolder: 'Make a new folder here, or go up a level.',
  browseEmptyNoNewFolder: 'Go up a level, or type another path.',
  parentRow: '..',
  pathLabel: 'Project path',
  pathPlaceholder: '~/projects/my-app',
  addButton: 'Add project',
  createAndAddButton: 'Create & add project',
  createHint: 'This folder does not exist yet and will be created.',
  duplicateTitle: 'Project already exists',
  duplicateBody: (title: string) => `${title} is already open on this machine.`,
  repositorySection: 'Repository',
  urlPlaceholder: 'https://github.com/org/repo.git',
  repositoryPlaceholder: (label: string, hint: string) => `${label} repository (${hint})`,
  continueButton: 'Continue',
  lookupButton: 'Lookup repository',
  destinationSection: 'Select where to clone',
  destinationPreview: (path: string) => `Clones into ${path}`,
  cloneButton: 'Clone project',
  cloningButton: 'Cloning…',
  discoveryPending: 'Checking which hosting CLIs this machine can clone with…',
  providerUnavailableHint: 'Provider status unavailable on this machine.',
  providerUnauthenticatedHint: (label: string) => `${label} is not signed in on this machine.`,
  setupRequired: 'Setup required',
  emptyPathError: 'Enter a project path.',
  emptyRepositoryError: 'Enter a repository.',
  emptyUrlError: 'Enter a Git clone URL.',
  suggestedSection: 'Suggested repositories',
  suggestedShowAll: 'Show all',
  suggestedShowLess: 'Show fewer',
  suggestedFromOtherApps: 'Found in other apps',
  suggestedFromFolder: (folder: string) => `In ${folder}`,
  quickAddButton: 'Add',
  placesSection: 'Places',
  allPlacesButton: 'All places',
  hidePlacesButton: 'Hide places',
  placeHome: 'Home',
  placeDefaultBadge: 'Default',
  placesPinnedSection: 'Pinned',
  placesProjectFoldersSection: 'Project folders',
  placesRecentSection: 'Recent',
  placesOtherAppsSection: 'Found in other apps',
  placesStandardSection: 'Folders',
  placesDrivesSection: 'Drives',
  placesLocationsSection: 'Locations',
  placeKindExternal: 'External',
  placeKindNetwork: 'Network',
  placeKindWsl: 'WSL',
  pinFolderButton: 'Pin',
  pinnedFolderButton: 'Pinned',
  unpinAccessibilityLabel: (name: string) => `Unpin ${name}`,
  inGhostexBadge: 'In Ghostex',
  gitBadge: 'Git',
  newFolderButton: 'New folder',
  newFolderPlaceholder: 'Folder name',
  newFolderCreateButton: 'Create',
  newFolderCancelButton: 'Cancel',
  newFolderEmptyError: 'Enter a folder name.',
  repositoryGroupPersonal: 'Personal',
  repositoryGroupOrganisation: 'Organisation',
  repositoryGroupShared: 'Shared with you',
  repositoryListLoading: 'Loading your GitHub repositories…',
  repositoryListUpdating: 'Updating from GitHub…',
  repositoryListNoMatches: 'None of your repositories match. Lookup repository still uses what you typed.',
  repositoryListTruncated: 'Showing your most recently pushed repositories.',
  repositoryListFailed: "Couldn't list your repositories",
  repositoryListRetry: 'Try again',
  repositoryPrivate: 'Private',
  repositoryFork: 'Fork',
  repositoryPushedAgo: (age: string) => `pushed ${age} ago`,
  githubCliMissing: (machine: string) => `GitHub CLI isn't on ${machine}`,
  githubCliMissingDetail: (machine: string) =>
    `Ghostex lists your repositories with it. Install it from ${machine}'s tools, or type a repository's address above.`,
  githubCliInstall: (machine: string) => `Open ${machine}'s tools`,
  githubCliCheckAgain: 'Check again',
  githubSignInTitle: (machine: string) => `Sign in to GitHub on ${machine}`,
  githubSignInButton: 'Sign in',
  githubSignInCodeHint: 'Enter this code on github.com',
  githubSignInCopyButton: 'Copy',
  githubSignInCopiedButton: 'Copied',
  githubSignInOpenButton: 'Open github.com',
  githubSignInWaiting: 'Waiting for GitHub…',
  githubSignInFailed: 'GitHub sign-in did not finish.',
  githubSignInUnanswered: "The computer didn't answer the sign-in request.",
  githubSignInTryAgain: 'Try again',
} as const);

/** Rename prompt copy, sessions-drawer.md §2. */
export const RenameCopy = localized({
  title: 'Rename session',
  body: 'This updates the session title in Ghostex on the connected computer.',
  inputHint: 'Session title',
  emptyTitleError: 'Enter a session title.',
} as const);

/**
 * Session note prompt copy. The body says "conversation", not "session",
 * because that is literally what the note is attached to: it survives closing
 * the session and resuming the same agent thread later.
 */
export const SessionNoteCopy = localized({
  title: 'Session note',
  body: 'Attached to this agent conversation, so it comes back when you resume it. Clear the text to remove the note.',
  inputHint: "What's next in this thread…",
} as const);

/**
 * Web preview copy: forwarding a port the computer is listening on and browsing
 * it on the phone. The user's mental model is the computer's own address bar,
 * so every string here names `localhost:<port>` on the computer and never the
 * phone-side forwarded port or the machine id.
 */
export const WebPreviewCopy = localized({
  menuLabel: 'Web Preview',
  pickerTitle: 'Web Preview',
  previewTitle: 'Web Preview',
  /** Picker intro; `label` is the machine's display label, never its id. */
  pickerIntro: (label: string) => `Open a web app running on ${label} in a preview here on the phone.`,
  manualSection: 'Address',
  manualPlaceholder: 'localhost:3000 or website address',
  manualHint: 'Enter a website address or a port on your computer, such as 3000.',
  openButton: 'Open',
  invalidAddress: 'Enter an HTTP or HTTPS address, or a port from 1 to 65535.',
  listeningSection: 'Pages & ports',
  listeningLoading: 'Asking the computer which ports are listening…',
  listeningEmptyTitle: 'No pages running',
  listeningEmpty: 'Nothing is listening on the computer right now. Start a dev server there, then refresh.',
  refreshButton: 'Refresh',
  tryAgain: 'Try again',
  /** Row title: exactly what the same page would be at on the computer. */
  portRowTitle: (port: number) => `localhost:${port}`,
  portRowUnknownCommand: 'Unknown process',
  listeningFailedTitle: 'Could not list the computer’s ports',
  listeningFailedHint: 'Enter an address or port above to open it anyway.',
  oldCli:
    'The computer’s ghostex CLI is too old to list ports. Update Ghostex on the computer, or enter a port manually.',
  machineMissing: 'This machine is no longer saved on this device.',
  connecting: (port: number) => `Forwarding localhost:${port} from the computer…`,
  loadingAddress: (url: string) => `Loading ${url}…`,
  errorTitle: 'Web preview needs attention',
  notListening: (port: number) => `Nothing is listening on port ${port} on the computer.`,
  notListeningHint: 'Start the web app on the computer, then tap Retry.',
  forwardingProhibited:
    'The computer’s SSH server does not allow port forwarding. Set AllowTcpForwarding yes in its sshd config, then tap Retry.',
  connectionLost: 'The SSH connection to the computer dropped, so the forwarded port closed.',
  connectionLostHint: 'Tap Retry to reconnect and forward the port again.',
  /**
   * A page on a forwarded port that would not load. The tunnel is plain TCP, so
   * an https address only works when the computer's server actually speaks TLS
   * on that port — the preview cannot tell the two causes apart from here, so
   * both are named.
   */
  httpsTunnelFailed: (port: number) =>
    `Could not load https://localhost:${port}. The tunnel carries the connection as-is, so check that the server speaks HTTPS on that port.`,
  forwardedPageFailed: (port: number) => `Could not load localhost:${port} from the computer.`,
  /** A page the preview followed off the computer and onto the open web. */
  externalPageFailed: (url: string) => `Could not load ${url}.`,
  externalPageFailedHint: 'Check this phone’s internet connection, then tap Retry.',
  retryButton: 'Retry',
  closeLabel: 'Close preview',
  backLabel: 'Back',
  forwardLabel: 'Forward',
  reloadLabel: 'Reload',
  desktopSiteLabel: 'Desktop site',
  openInBrowserLabel: 'Open in browser',
  openInBrowserFailed: 'No app on this phone could open that address.',
  /** Touch and hold a link in a page (webPreview/linkLongPress.ts); the desktop's page menu says the same. */
  openLinkInDefaultBrowser: 'Open link in default browser',
  copyLink: 'Copy link',
} as const);

/**
 * Sessions machine strip (docs/2026-09-03/mobile-setup/mobile-06-sessions.html):
 * the cloud glyph's states, its long-press menu, and the failed-machine card.
 */
export const StripCopy = localized({
  connection: {
    busy: 'Connecting',
    connected: 'Connected',
    disconnected: 'Not connected',
    failed: 'Connection failed',
  },
  /** The tab glyph's press: the Connections sheet (src/components/sessions/ConnectionsSheet.tsx). */
  glyphAction: 'Show connection',
  /** Status line while a glyph / card retry is in flight. */
  retryingStatus: (name: string) => `Retrying ${name}…`,
  addTab: 'Add a computer',
  menu: {
    retry: 'Retry connection',
    edit: 'Edit machine',
    hide: 'Hide from this strip',
    whatCanICheck: 'What can I check?',
    moveLeft: 'Move left',
    moveRight: 'Move right',
    allMachines: 'All devices',
    addProject: 'Add Project',
  },
} as const);

/**
 * The Sessions screen's one line about a computer that is not connected, in the status row above the
 * search row (src/components/sessions/machineNotice.ts holds the rule). Short enough to read whole on
 * a phone; a tap opens the full reason with Retry. The wording follows gx-core's `machine_state_copy`
 * (packages/gx-core/src/sidebar_view/machine_connection.rs), with the computer named.
 */
export const MachineNoticeCopy = localized({
  connecting: (name: string) => `Connecting to ${name}…`,
  cannotReach: (name: string) => `Can't reach ${name}`,
  cannotSignIn: (name: string) => `Can't sign in to ${name}`,
  setupNeeded: (name: string) => `${name} needs remote setup`,
  /** Connected, but its connection is slow or keeps dropping. */
  slow: (name: string) => `${name} is slow to answer`,
  reconnecting: (name: string) => `Waiting for Ghostex on ${name}`,
  busy: (name: string) => `Ghostex is busy on ${name}`,
  /** Unified, more than one computer not connected. */
  several: (count: number) => (count === 1 ? "1 computer isn't connected" : `${count} computers aren't connected`),
  severalSlow: (count: number) => `${count} computers are slow to answer`,
  /** After the title while the list is the copy read before the failure. */
  staleShort: (ago: string) => `list from ${ago}`,
  justNow: 'a moment ago',
  minutesAgo: (minutes: number) => `${minutes} min ago`,
  hoursAgo: (hours: number) => `${hours} h ago`,
  daysAgo: (days: number) => `${days} d ago`,
  /** The line's hint: a tap opens the Connections sheet. */
  detailsHint: "Shows every computer's connection",
} as const);

/**
 * The low disk and memory notice at the bottom of the Sessions list, one per connected computer that is short
 * (src/components/sessions/ComputerLoadNotices.tsx). Same words as the computer's own sidebar notice.
 */
export const ComputerLoadCopy = localized({
  diskTitle: (name: string) => `Disk almost full on ${name}`,
  memoryTitle: (name: string) => `Memory low on ${name}`,
  bothTitle: (name: string) => `Memory and disk low on ${name}`,
  diskLeft: (free: string) => `Only ${free} of disk left. Agents may fail to save files.`,
  diskLeftWithMemory: (free: string) => `Only ${free} of disk left, and memory is low.`,
  memoryLow: 'This computer is running low on memory, which slows the agents.',
  fix: 'Fix it',
  inspectMemory: 'Inspect memory',
  snoozed: 'Memory alerts snoozed for 2 hours.',
  actionFailed: 'Action failed. Try again.',
  fixFailed: (name: string) => `Couldn't start the fix on ${name}. Try again.`,
  fixUnavailable: (name: string) => `${name} needs a newer Ghostex to start the fix from here.`,
  roomAgain: (name: string) => `${name} has room again.`,
  hide: "Hide until there's room again",
  hideFailed: (name: string) => `Couldn't reach ${name}. Try again.`,
} as const);

/**
 * Files: the project's Markdown and HTML documents, listed from the computer and opened in a
 * viewer on the phone. HTML pages carry Agentation so they can be annotated.
 *
 * CDXC:Docs 2026-10-20 DECISION:
 * User: "rename docs to files." The phone calls this screen Files everywhere it is shown (menu
 * rows, title, search, empty and error text), matching the desktop's Files view; code names stay
 * Docs. "Docs folders" and "Docs directory" are the computer's setting names, so they stay.
 */
/** The read-only Changes screen (a project's diff against main or HEAD, like the desktop Changes tab). */
export const ChangesCopy = localized({
  menuLabel: 'Changes',
  title: 'Changes',
  scopeMain: 'Whole branch',
  scopeUncommitted: 'Uncommitted only',
  scopeMainDetail: (base: string) => `Everything this branch changed against ${base}, committed or not`,
  scopeUncommittedDetail: 'Only what is not committed yet',
  scopeBranch: 'Against a branch',
  scopeBranchDetail: 'Pick any branch to compare with',
  scopeCommit: 'One commit',
  scopeCommitDetail: 'Show what a single commit changed',
  scopeAgainst: (branch: string) => `vs ${branch}`,
  pickBranch: 'Compare with',
  pickCommit: 'Show one commit',
  filterBranches: 'Filter branches',
  filterCommits: 'Filter commits',
  refsLoading: 'Loading…',
  refsNoMatch: 'Nothing matches.',
  scopeBack: 'Back',
  noChangesAgainstBranch: (branch: string) => `No changes against ${branch}.`,
  emptyCommitTitle: 'No files changed',
  emptyCommit: 'This commit changed no files.',
  scopeMenu: 'Choose which changes to show',
  loading: 'Reading this project’s changes…',
  loadFailed: 'Could not read this project’s changes',
  oldCli: 'Update Ghostex on the computer to see a project’s changes from the phone.',
  /** Under "Update Ghostex on <computer>" on the update card. */
  oldCliDetail: 'Its Ghostex is too old to show a project’s changes on the phone.',
  gitMissingTitle: 'Git is not installed',
  gitMissing: 'Install it on the computer to see changes here.',
  notRepoTitle: 'Not a Git project',
  notRepo: 'This project is not a Git repository, so it has no changes to show.',
  noChangesTitle: 'No changes on this branch',
  noChangesAgainstBase: 'This branch has no changes against its base.',
  noUncommittedTitle: 'No uncommitted changes',
  noUncommitted: 'Everything in this project is committed.',
  showWholeBranch: 'Show the whole branch',
  truncated: 'The diff is too large to show completely (over 4 MB); some files are left out.',
  machineMissing: 'This machine is no longer saved on this device.',
  retry: 'Retry',
  reload: 'Reload',
  filesChanged: (count: number) => (count === 1 ? '1 file changed' : `${count} files changed`),
  against: (base: string) => `against ${base}`,
  unchangedLines: (count: number) => (count === 1 ? '1 unchanged line' : `${count} unchanged lines`),
  lineCopied: 'Line copied',
  previousPage: 'Previous page',
  nextPage: 'Next page',
  foldFile: 'Fold file',
  unfoldFile: 'Unfold file',
  hideTestFiles: 'Hide test files',
  showTestFiles: 'Show test files',
  testFilesHidden: (count: number) => (count === 1 ? '1 test file hidden' : `${count} test files hidden`),
  showTests: 'Show',
  onlyTestFiles: 'Only test files changed.',
  repoFiles: (count: number) => (count === 1 ? '1 file' : `${count} files`),
  onBranch: (branch: string) => `on ${branch}`,
  commitRepos: (count: number) => (count === 1 ? 'Commit 1 repo' : `Commit ${count} repos`),
  committing: 'Committing…',
  commitMessage: 'Commit message (empty: the agent writes it)',
  commitDone: (count: number) => (count === 1 ? 'Done in 1 repo' : `Done in ${count} repos`),
  commitFailed: (failed: number, total: number) =>
    `${failed} of ${total} ${total === 1 ? 'repo' : 'repos'} didn’t finish`,
  commitCouldNot: 'Could not commit',
  committed: 'Committed',
  tryAgain: 'Try again',
  close: 'Close',
});

/** The Beads screens: a project's beads as the desktop Beads view's Tree shows them, and one bead full screen. */
export const BeadsCopy = localized({
  menuLabel: 'Beads',
  title: 'Beads',
  search: 'Search beads',
  filters: 'Filter beads',
  loading: 'Reading this project’s beads…',
  loadFailed: 'Couldn’t read the beads',
  staleList: 'This is the list from the last read. Try again; Details has what went wrong.',
  retry: 'Retry',
  reload: 'Reload',
  /** Under "Update Ghostex on <computer>" on the update card. */
  oldComputerDetail: 'Its Ghostex is too old to show this project’s beads on the phone.',
  machineMissing: 'This computer is no longer saved on this phone.',
  noWorkspaceTitle: 'No beads here yet',
  noWorkspace: (folder: string | null) =>
    folder !== null
      ? `Beads found no workspace in ${folder}. Ask an agent to set up Beads there.`
      : 'Beads found no workspace for this project. Ask an agent to set up Beads there.',
  noBdTitle: 'Beads isn’t installed',
  noBd: 'Install Beads (bd) on that computer, then reload.',
  failedTitle: 'Beads didn’t answer',
  failedBody: 'Beads couldn’t read this project’s workspace. Try again; Details has what it said.',
  coreFailed:
    'This phone’s Ghostex couldn’t lay it out. Try again; if it keeps failing, update the app. Details has what it said.',
  listFailedTitle: 'Couldn’t show the beads',
  pageFailedTitle: 'Couldn’t show this bead',
  backToList: 'Back to the list',
  showDone: 'Show done',
  emptyAll: 'No beads yet',
  emptyAllDetail: 'This project has no beads yet. New ones show up here.',
  emptyFiltered: 'Nothing matches',
  emptyFilteredDetail: 'No bead matches this search or filter.',
  clearFilter: 'Clear the filter',
  refresh: 'Refresh',
  tryAgain: 'Try again',
  readinessPausedTitle: 'Ready and Blocked paused',
  readinessPaused: 'They come back on the next refresh.',
  done: (count: number) => `${count} done`,
  notInEpic: 'Not in an epic',
  details: 'Details',
  hideDetails: 'Hide details',
  dismiss: 'Dismiss',
  syncTitle: 'Sync',
  syncNotYet: 'Not synced yet',
  synced: (ago: string) => `Synced ${ago}`,
  pulling: 'Pulling…',
  pushing: 'Pushing…',
  syncFailedPill: 'Sync failed',
  remote: (name: string, url: string) => `Remote: ${name} ${url}`.trim(),
  noRemote: 'No remote set up',
  lastPush: (ago: string) => `Last push: ${ago}`,
  lastPull: (ago: string) => `Last pull: ${ago}`,
  syncHelp: (computer: string) => `Push sends ${computer}’s changes. Pull brings in changes from your other computers.`,
  pull: 'Pull',
  push: 'Push',
  pullFailed: 'Pull didn’t start',
  pushFailed: 'Push didn’t start',
  // The bead screen
  copyId: 'Copy ID',
  idCopied: 'ID copied',
  close: 'Close',
  reopen: 'Reopen',
  defer: 'Defer',
  bringBack: 'Bring back',
  claim: 'Claim',
  deferTomorrow: 'Tomorrow',
  deferNextWeek: 'Next week',
  deferOnIce: 'On ice',
  deferOnIceDetail: 'Waits until you bring it back',
  priority: 'Priority',
  labels: 'Labels',
  addLabel: 'Add label',
  addLabelPlaceholder: 'Label',
  removeLabel: (label: string) => `Remove ${label}`,
  links: 'Links',
  externalLink: 'External link',
  specLink: 'Spec',
  addLink: 'Add link',
  linkPlaceholder: 'https://… or docs/spec.md',
  changeLink: 'Change',
  progress: 'Progress',
  clearLink: 'Remove',
  linksReadOnly: 'Update Ghostex on that computer to edit links.',
  epic: 'Epic',
  claimedBy: 'Claimed by',
  nobody: 'Nobody yet',
  description: 'Description',
  noDescription: 'No description.',
  comments: (count: number) => `Comments ${count}`,
  addComment: 'Add a comment',
  comment: 'Comment',
  decision: 'Needs a decision',
  respond: 'Answer',
  respondPlaceholder: 'Your answer',
  dismissDecision: 'Dismiss the decision',
  beadGone: 'This bead is no longer in the list.',
  // Start work (CDXC:ProjectBoard 2026-12-05 in server/src/board_start_work_target.rs)
  sendToCoordinator: 'Send to coordinator',
  startNewSession: 'Start new session',
  startWorkGoesTo: 'Start work goes to',
  coordinatorChoice: 'Coordinator',
  newSessionChoice: 'New session',
  sentToCoordinator: 'Sent to coordinator',
  coordinatorWillStart: (name: string) =>
    name.length > 0
      ? `${name} will start a chat for it and link it to this card.`
      : 'The coordinator will start a chat for it and link it to this card.',
  newSessionStarted: 'New chat started',
  newSessionLinked: 'It’s linked to this card.',
  alreadyWorkedTitle: 'Already being worked on',
  alreadyWorked: 'A chat is already working on this card.',
  save: 'Save',
  cancel: 'Cancel',
  failed: {
    close: 'Couldn’t close this bead',
    reopen: 'Couldn’t reopen this bead',
    defer: 'Couldn’t defer this bead',
    undefer: 'Couldn’t bring it back',
    claim: 'Couldn’t claim this bead',
    priority: 'Couldn’t change the priority',
    label: 'Couldn’t change the labels',
    link: 'Couldn’t change the link',
    comment: 'Couldn’t add the comment',
    respond: 'Couldn’t send the answer',
    dismiss: 'Couldn’t dismiss the decision',
    show: 'Couldn’t read this bead',
    sendToCoordinator: 'Couldn’t send it to the coordinator',
    startNewSession: 'Couldn’t start a new session',
  },
});

/**
 * Files: the project file browser (`DocsScreen`) and its shared document viewer (`DocViewerScreen`). The browser's labels
 * and status lines are the desktop files list's where the phone has the same thing
 * (apps/desktop/src/app/native_docs/files_list.rs, type_filter.rs, actions.rs).
 */
export const DocsCopy = localized({
  menuLabel: 'Files',
  listTitle: 'Files',
  searchPlaceholder: 'Search files',
  /** The search row's back arrow (`files/FilesSearchBar.tsx`). */
  closeSearch: 'Close the search',
  // The switch under Files' search field (`files/textSearch.ts`).
  searchInLabel: 'Search in',
  searchNames: 'File names',
  searchText: 'Words in files',
  textSearchSection: (matches: number, files: number) =>
    (matches === 1
      ? t('1 match in 1 file')
      : files === 1
        ? t('{matches} matches in 1 file')
        : t('{matches} matches in {files} files')
    )
      .replace('{matches}', String(matches))
      .replace('{files}', String(files)),
  moreMatches: (count: number) => t('Show {count} more').replace('{count}', String(count)),
  openAtLineHint: 'Opens the file at this line',
  noTextMatches: (words: string) => t('No file has the words “{words}”').replace('{words}', () => words),
  noTextMatchesDetail: 'Files that Git ignores and copied-in code are not searched.',
  textSearchCapped: (limit: number) =>
    t('Showing the first {limit} matches. Type more to narrow them.').replace('{limit}', String(limit)),
  /** Under "Update Ghostex on <computer>" on the update card. */
  textSearchOldDetail: 'Searching the words in files needs a newer Ghostex. File names still work.',
  recentSection: 'Recently changed',
  searchSection: (count: number) => (count === 1 ? t('1 match') : t('{count} matches').replace('{count}', String(count))),
  loading: 'Listing this project’s files…',
  noFiles: 'No files found',
  noFilesDetail: 'This project has no files to show yet.',
  noMatches: (words: string) => t('No file has “{words}” in its name').replace('{words}', () => words),
  noMatchesDetail: 'Check the spelling, or try a shorter word.',
  noTypeMatches: 'No files of these types',
  noTypeMatchesDetail: 'Pick other types in the ⋯ menu.',
  searching: 'Searching…',
  searchIncompleteDetail: 'This project is large, so search covers its first 200,000 files and folders.',
  searchFailed: 'Couldn’t search the files',
  tryAgain: 'Try again',
  searchTruncated: 'Showing the best matches. Type more to narrow them.',
  filterTruncated: 'Showing the first 3,000 files of these types. Type a name to narrow them.',
  clearSearch: 'Clear search',
  filterByType: 'Show only',
  filterShowing: (types: readonly string[]) => t('Showing only: {types}').replace('{types}', () => types.join(', ')),
  showEveryType: 'Show every type of file',
  allFiles: 'All files',
  typeFilterLabels: { markdown: 'Markdown', html: 'HTML', excalidraw: 'Excalidraw', image: 'Image', video: 'Video' },
  filesMenu: 'Files menu',
  refresh: 'Refresh',
  showHiddenFiles: 'Show Hidden Files',
  open: 'Open',
  openFile: (name: string) => `Open ${name}`,
  copyFullPath: 'Copy Full Path',
  /** A chat file's hold menu: the file in the Web preview (`openComputerFileInBrowser`). */
  openInBrowser: 'Open in Browser',
  // Reference in Session: the desktop's row label and its messages (native_docs/actions.rs,
  // gpui_engine_terminal_attachment.rs), in the row menu and a text preview's header; the notices are the design's.
  addToSessionContext: 'Reference in Session',
  contextAdded: (session: string) => `Added to ${session}`,
  contextNotSent: 'Not sent yet. Write your message there and send it.',
  contextFailed: (name: string) => `Can't add ${name}`,
  contextNoSession: 'Open a chat first, then try again.',
  contextNoText: 'The computer sent no text for this file. Update Ghostex on the computer and try again.',
  // Share… in the row menu and on the name-and-size view, Share in a text preview's header.
  share: 'Share…',
  shareButton: 'Share',
  shareFetching: (name: string) => `Getting ${name}…`,
  shareFetchingDetail: (size: string | null) => (size === null ? 'From the computer' : `${size} from the computer`),
  shareFailed: (name: string) => `Can't share ${name}`,
  shareNoData: 'The computer sent no file. Update Ghostex on the computer and try again.',
  // Why a share failed, could not open or was interrupted (`shareSheet.ts`); a plain cancel shows nothing.
  shareSheetUnavailable: 'The share sheet could not open. Try again.',
  shareActivityFailed: 'The app you picked could not share the file.',
  shareSheetInterrupted: 'The share sheet closed before it finished. Try again.',
  shareFallbackName: 'File',
  folderLoading: 'Folder not loaded yet',
  folderFailed: (message: string) => `This folder could not load: ${message}`,
  listFailed: 'Could not list this project’s files',
  oldCli: 'Update Ghostex on the computer to list its files from the phone.',
  /** Under "Update Ghostex on <computer>" on the update card. */
  oldCliDetail: 'Its Ghostex is too old to list a project’s files on the phone.',
  retry: 'Retry',
  machineMissing: 'This machine is no longer saved on this device.',
  opening: 'Opening…',
  readingFile: 'Reading the file from the computer…',
  openFailed: 'Could not open this file',
  fileMissing: 'This file is no longer on the computer.',
  reload: 'Reload',
  copyPath: 'Copy path',
  copyFailed: 'Could not copy the path',
  /** The pencil over a drawing: shows the drawing tools, and puts them away again. */
  editDrawing: 'Edit the drawing',
  stopEditingDrawing: 'Stop editing',
  drawingFailed: 'The computer could not open this drawing. Try again.',
  drawingOldComputer: 'Update Ghostex on the computer to open drawings on the phone.',
  sourceView: (name: string) => `Source of ${name}`,
  infoWhy: {
    image: 'The phone can’t show this kind of picture.',
    binary: 'Binary files are not shown on the phone.',
    large: 'Files over 2 MB are not shown on the phone.',
    largeImage: 'Pictures over 12 MB are not shown on the phone.',
  },
  infoKind: (extension: string, image: boolean) =>
    extension.length === 0 ? 'File' : `${extension.toUpperCase()} ${image ? 'image' : 'file'}`,
  infoMeta: (size: string, kind: string) => `${size} · ${kind}`,
  sizeUnknown: 'Size unknown',
  justNow: 'just now',
  minutesAgo: (minutes: number) => `${minutes}m ago`,
  hoursAgo: (hours: number) => `${hours}h ago`,
  daysAgo: (days: number) => `${days}d ago`,
  pathCopied: 'Path copied',
  annotateOn: 'Hide annotation tools',
  annotateOff: 'Annotate with Agentation',
  annotationsCopied: 'Annotations copied',
  annotationsCopiedHint: 'Paste them into a session’s chat or terminal.',
  agentationFailed: 'The notes tool didn’t load. Connect this phone to the internet, then try again.',
  // Ask before leaving a Docs page (CDXC:Docs 2026-11-14 in docs/page.ts); the other-app question is the
  // desktop's (CDXC:Navigation 2026-11-05 in session_chat/runnable_links.rs).
  linkAskTitle: { otherApp: 'Open a link in another app?', notTapped: 'Open a link from this page?' },
  linkAskDetail: (target: string, ask: 'otherApp' | 'notTapped') =>
    ask === 'otherApp'
      ? `${target}\n\nThis link comes from the page. Another app on this phone opens it, so open it only if you trust where it came from.`
      : `${target}\n\nThe page asked to open this without a tap. Open it only if you trust where the page came from.`,
  linkAskCancel: 'Cancel',
  linkAskOpen: 'Open',
  skippedAssets: (count: number) =>
    count === 1
      ? 'One file this page uses was too large to copy to the phone.'
      : `${count} files this page uses were too large to copy to the phone.`,
  cantPreview: "Can't preview this file on the phone",
  pathCopiedNote: (path: string) => `${path} (path copied)`,
  openingPdf: 'Downloading the PDF from the computer…',
  noPdfApp: (path: string) =>
    `No app on this phone opens PDFs. Install a PDF viewer, or open it on the computer: ${path}`,
  /** The file viewer's button that hands a PDF or ZIP file to the phone (`files/handToPhone.ts`). */
  openOnPhone: 'Open',
  openOnPhoneHint: (kind: 'pdf' | 'zip') =>
    kind === 'pdf'
      ? 'Opens the PDF in the phone’s own viewer.'
      : 'Downloads it and opens it with a ZIP app on the phone.',
  pdfPreviewFailed: (path: string) => `The phone could not show this PDF. Open it on the computer: ${path}`,
  openingZip: 'Downloading the ZIP file from the computer…',
  zipAskTitle: (name: string) => `Download ${name}?`,
  zipAskBody: (size: string | null) =>
    `${size === null ? 'The file' : `The file (${size})`} comes from the computer to this phone, then opens in an app that unpacks ZIP files.`,
  zipAskDownload: 'Download and open',
  zipAskCancel: 'Cancel',
  noZipApp: (path: string) => `No app on this phone opens ZIP files. Install one, or open it on the computer: ${path}`,
  zipShareFailed: (message: string) => `The share sheet could not open. ${message}`,
  /** The image viewer's Save and Share (`chat/native/cards/ImageViewer.tsx`). */
  photosDenied: 'Ghostex may not add to Photos. Allow it in Settings › Ghostex › Photos.',
  saveNeedsNewerAndroid: 'Saving to Photos needs Android 10 or later. Use Share instead.',
  pictureSaveFailed: (message: string) => `The picture could not be saved. ${message}`,
  pictureShareFailed: (message: string) => `The share sheet could not open. ${message}`,
} as const);

/** Share into Ghostex: the chat picker another app's share opens (src/screens/ShareToChatScreen.tsx). */
export const ShareCopy = {
  title: 'Send to a chat',
  cancel: 'Cancel',
  search: 'Search chats',
  sharing: (what: string) => `Sharing ${what}. Pick the chat it goes to; it waits in the chat box until you send.`,
  sendTo: (title: string) => `Send to ${title}`,
  noChats: 'No chats yet. Start a chat on your computer, then share again.',
  noMatch: 'No chat matches.',
} as const;

/**
 * Send Bug / Feedback (src/feedback/FeedbackScreen.tsx): the phone's form of the computer's
 * pop-up (apps/desktop/src/app/window/feedback_modal/render.rs), worded the same where the
 * two say the same thing.
 */
/**
 * The ☰ menu's Links: the phone's own saved links (src/links/), worded like the desktop's sidebar ⋯ menu and its
 * Add link dialog (apps/desktop/src/app/window/custom_link_modal.rs in the Ghostex main repo).
 */
export const LinksCopy = localized({
  menuLabel: 'Links',
  title: 'Links',
  empty: 'No links yet. Add a page you open often, such as a local dashboard.',
  add: 'Add link…',
  /** `computer`: the selected computer's short name. */
  copyFrom: (computer: string) => `Copy links from ${computer}`,
  copying: (computer: string) => `Reading ${computer}’s links…`,
  copied: (count: number, computer: string) =>
    count === 1 ? `Copied 1 link from ${computer}.` : `Copied ${count} links from ${computer}.`,
  updatedIcons: (count: number, computer: string) =>
    count === 1 ? `Updated 1 link icon from ${computer}.` : `Updated ${count} link icons from ${computer}.`,
  nothingNew: (computer: string) => `${computer} has no links this phone lacks.`,
  tooOld: (computer: string) => `Update Ghostex on ${computer} to copy its links.`,
  copyFailed: (computer: string, message: string) => `Could not read ${computer}’s links. ${message}`,
  rowOptions: 'Link options',
  edit: 'Edit…',
  remove: 'Remove',
  addTitle: 'Add link',
  addBody: 'Open any page from the ☰ menu, such as a local dashboard.',
  editTitle: 'Edit link',
  editBody: 'Change where this link goes or what the menu calls it.',
  addressLabel: 'Address',
  addressPlaceholder: 'localhost:8317 or https://example.com',
  nameLabel: 'Name',
  namePlaceholder: 'Optional',
  iconLabel: 'Icon',
  iconDefault: 'Site icon',
  iconChoose: 'Choose',
  iconChange: 'Change',
  iconReset: 'Reset',
  iconSearchPlaceholder: 'Search icons…',
  /** Under the address when it is on a computer: where it opens. */
  opensOn: (computer: string) => `Opens on ${computer}, through its connection.`,
  needsComputer: 'Opens on the selected computer, once one is connected.',
  badAddress: 'Enter a web address, such as localhost:8317 or example.com.',
  addButton: 'Add',
  saveButton: 'Save',
  cancelButton: 'Cancel',
} as const);

export const FeedbackCopy = localized({
  title: 'Send Bug / Feedback',
  menuLabel: 'Send Bug / Feedback with AI',
  intro:
    'Tell us what is broken, confusing or missing. You review the issue before it is posted publicly on the Ghostex GitHub.',
  introAgent:
    'Tell us what is broken, confusing or missing. Start Agent opens a session on your computer where an agent gathers the details and drafts the issue for the Ghostex GitHub.',
  usernameLabel: 'GitHub username',
  usernamePlaceholder: 'name or @name',
  usernameHint: "Required. The issue mentions you, so GitHub lets you know when it's fixed.",
  usernameInvalid: "That isn't a GitHub username: letters, digits and single hyphens, up to 39 characters.",
  messageLabel: 'Feedback',
  messagePlaceholder: 'What happened, what did you expect, or what would you like to see?',
  imagesHint: 'You can attach up to 5 PNG, JPEG or WebP screenshots of 5 MB each.',
  addScreenshots: 'Add Screenshots',
  pasteImage: 'Paste Image',
  removeImage: 'Remove screenshot',
  agentLabel: 'Collect details with AI to help the developer',
  agentDescription:
    'An agent on your computer reads its Ghostex logs and settings, looks into the problem without changing anything, and shows you the issue before it posts it.',
  agentFixNote:
    'Reports with details from an agent on a good model get fixed within 1 day and help Ghostex improve faster. What the agent gathers stays completely private until you edit and confirm the post.',
  review: 'Review',
  startAgent: 'Start Agent',
  reviewTitle: 'Review Issue',
  reviewIntro: 'This is exactly what will be posted publicly on the Ghostex GitHub. Edit anything before you send it.',
  issueTitleLabel: 'Title',
  issueBodyLabel: 'Description',
  back: 'Back',
  send: 'Send',
  sentTitle: 'Thanks for the feedback',
  sentBody: (number: number) => `Issue #${number} is on GitHub now. You can follow it there.`,
  openIssue: 'Open Issue',
  done: 'Done',
  added: (screenshots: number, footer: string) =>
    `Added when it is posted: ${
      screenshots === 0 ? '' : screenshots === 1 ? '1 screenshot and ' : `${screenshots} screenshots and `
    }“${footer}”.`,
  /** CDXC:Feedback 2026-11-20: ask for the update first, as the computer's Send Bug / Feedback does. */
  newerVersion: (installed: string | null, latest: string) =>
    `${installed === null ? "You're not on the newest version" : `You're on ${installed}`}; ${latest} is out. Please update first: it may already be fixed.`,
  updateReady: 'An update is ready. Please restart to update first: it may already be fixed.',
  updateNow: 'Update now',
  restartNow: 'Restart to update',
  agentUnsupported: (computer: string) => `Update Ghostex on ${computer} to start the feedback agent from the phone.`,
  agentNoSession: 'The agent started, but Ghostex did not say which session it is in.',
  crashAttached: 'Crash report attached',
  crashAttachedHint: (when: string | null) =>
    `${when === null ? '' : `${when} · Saved on this phone when Ghostex closed. `}Personal details such as names, addresses, emails and keys are removed; you see the exact text in Review.`,
  crashAgentHint: 'The agent gets this report too and removes anything personal it still finds.',
  attachCrash: (when: string | null) => `Attach Crash Report${when === null ? '' : ` (${when})`}`,
  removeCrash: 'Remove',
  showCrash: 'Show Report',
  hideCrash: 'Hide Report',
  agentPickLabel: 'Agent',
  agentInfoLabel: 'Where the agent comes from',
  agentInfo:
    'Start Agent runs the agent for Ghostex’s own prompts from Settings > Agents on the computer, on the model its new sessions start on. Pick another here for bug reports.',
  agentPillLabel: 'Agent for bug reports',
  agentPicked: 'Picked for bug reports.',
  agentUseDefault: 'Use the agent from Settings',
  agentSheetTitle: 'Agent for bug reports',
  agentModelsTitle: (agent: string) => `${agent} model`,
  agentDefault: 'Default',
  agentUsualModel: 'Usual model',
  agentOwnModel: (agent: string) => `${agent}'s own`,
} as const);

/** The one-time notice on a TestFlight install: 11.8.0 is the last TestFlight build (src/updates/testFlightNotice.ts). */
/** The ☰ menu's More › Ghostex docs, which opens ghostex.dev/docs in the browser. */
export const GhostexDocsCopy = localized({
  menuLabel: 'Ghostex docs',
  failedTitle: "Couldn't open the docs",
  failed: 'Open ghostex.dev in your browser.',
} as const);

/** A project's More › Autopilot row (machines/projectAutopilot.ts). */
export const ProjectAutopilotCopy = localized({
  on: 'Autopilot is on for this project.',
  off: 'Autopilot is off for this project.',
  failedTitle: "Autopilot didn't change",
  failed: "Your computer didn't save it. Try again.",
} as const);

/** A coordinator's Details › Notes. */
export const CoordinatorNotesCopy = localized({
  passedOn: 'The coordinator passes on the notes a thread needs when it briefs it.',
} as const);

/** What became of a failed dictation's recording, at the end of its message (voice/dictation.ts `keptSentence`). */
export const DictationKeptCopy = localized({
  onComputer: 'Your recording is in Settings > Voice > Past recordings.',
} as const);

export const TestFlightNoticeCopy = localized({
  title: 'Switch to the App Store version',
  body: 'This is the last TestFlight build. New versions of Ghostex come only on the App Store now, so please switch. Install it from the App Store without deleting this app first, and your computers and sessions stay as they are.',
  open: 'Open the App Store',
  later: 'Later',
} as const);

/** The next-launch offer to send the crash report the last run left behind. */
export const CrashReportCopy = localized({
  title: 'Ghostex closed unexpectedly',
  body: (when: string | null) =>
    `${when === null ? '' : `It closed on ${when}. `}A crash report is saved on this phone; sending it helps us fix the cause. You review it first, and personal details are removed.`,
  send: 'Send Report',
  dismiss: 'Dismiss',
} as const);

/**
 * Header buttons shared by the system header, the screens' own headers and the iPhone Duo's chrome
 * (status band and side bar).
 */
export const DuoChromeCopy = localized({
  back: 'Back',
  /** A screen's "…", and the side bar's own one holding the buttons it has no room for. */
  more: 'More options',
} as const);

/** The terminal screen's header buttons, on top, in the status band or in the side bar. */
export const TerminalHeaderCopy = localized({
  chatView: 'Chat view',
  terminalView: 'Terminal view',
} as const);

/**
 * Panes on the unfolded iPhone Duo: the header's Panes button, the panes' title bars, divider and chooser, and the
 * pane types (the panes design's labels and descriptions).
 */
export const PanesCopy = localized({
  addPane: 'Panes: add a pane',
  closeSecondPane: 'Panes: close the second pane',
  /** While the chooser (titled "New pane") is on screen the Panes button closes it, the other pane staying. */
  closeNewPane: 'Panes: close the new pane',
  move: (title: string) => `Move ${title} pane`,
  /** The title opens the pane type menu. */
  title: (title: string, typeLabel: string) => `${title}, ${typeLabel} pane`,
  close: (title: string) => `Close ${title} pane`,
  typeMenuTitle: 'Pane type',
  typeMenuSubtitle: 'Shown in this pane',
  sessionType: 'Session',
  sessionTypeDescription: 'Another agent session next to this one',
  /** The checked Session in a session pane's type menu beside another session pane: it opens the chooser there. */
  switchSessionHint: 'Opens the session choice for this pane',
  /** A session pane showing the session's chat view: its title bar names it a chat. */
  chatType: 'Chat',
  browserType: 'Web Preview',
  browserTypeDescription: 'A page from your computer',
  filesType: 'Files',
  filesTypeDescription: 'The project’s files',
  gitType: 'Git Changes',
  gitTypeDescription: 'Changed files and their diff',
  agentsType: 'Agents',
  agentsTypeDescription: 'All sessions with their status',
  usageType: 'Usage',
  usageTypeDescription: 'Claude and Codex limits, cost and tokens',
  attentionType: 'Attention',
  attentionTypeDescription: 'Notifications from your agents',
  /** The agents pane's summary over its sessions (the panes design's chips). */
  agentsSummary: 'Summary',
  agentsChip: {
    question: (count: number) => `${count} question`,
    working: (count: number) => `${count} working`,
    done: (count: number) => `${count} done`,
    failed: (count: number) => `${count} failed`,
  },
  agentsEmptyTitle: 'No sessions yet',
  agentsEmpty: (computer: string) => `Nothing is running on ${computer}. Start an agent and it shows up here.`,
  newPane: 'New pane',
  /** The chooser's pane types, above its sessions. */
  chooserTypesLead: 'Show in this pane',
  chooserLead: 'Open a session here',
  chooserEmptyTitle: 'No other sessions',
  chooserEmpty: (computer: string) => `Nothing else is running on ${computer}. Start an agent to open it here.`,
  chooserLoading: 'Loading sessions',
  /** The chooser's first row: closes it, as its close button does. */
  chooserClose: 'Close',
  /** A new terminal session in the project of the session beside the chooser, opened in the chooser's pane. */
  newTerminalIn: (project: string) => `New terminal in ${project}`,
  /** The computer's Add Project flow, full screen. */
  addProject: 'Add project',
  newTerminalFailed: 'New Terminal Failed',
  /** A files or Git changes pane while the computer's session list is read. */
  projectLoading: 'Loading the project',
  /** A files or Git changes pane whose session (its project's) the computer no longer lists. */
  projectGone: (computer: string) =>
    `The session this pane was opened from is no longer on ${computer}, so its project is not known.`,
  resize: 'Resize panes',
  /** While the divider is dragged: both shares, and "limit" at 25 or 75 percent. */
  shares: (first: number, second: number, atLimit: boolean) => `${first} % · ${second} %${atLimit ? ' · limit' : ''}`,
  releaseToSwap: 'Release to swap',
  status: {
    question: 'Has a question',
    approval: 'Waiting for approval',
    working: 'Working',
    done: 'Done',
    failed: 'Failed',
    backgroundWork: 'Background work',
    idle: 'Idle',
  },
} as const);

/**
 * The usage of a computer's saved accounts (Claude, Codex, and usage-only accounts such as Cursor and
 * Copilot), in a usage pane and full screen: the chat Accounts panel's head, meters and sentences
 * (`AccountsPanel.tsx`), and the computer it is for.
 */
export const UsageCopy = localized({
  readingFrom: (computer: string) => `From ${computer}`,
  readingOffline: (computer: string) => `${computer} offline`,
  readingAge: (minutes: number) => (minutes < 1 ? 'Just now' : `${minutes} min ago`),
  readingUnknown: 'Age unknown',
  lastReading: 'Last reading',
  /** The strip at the top of Usage: today's limits, then the computer's Cost and Tokens. */
  tabs: { limits: 'Limits', cost: 'Cost', tokens: 'Tokens' },
  tabsLabel: 'Usage view',
  period: { 1: 'Today', 7: '7 days', 30: '30 days', 90: '90 days' },
  periodLabel: 'Period',
  refreshCost: 'Read the usage again',
  loadingCost: 'Reading usage…',
  allComputers: 'All computers',
  allAgents: 'All agents',
  agentsHead: 'Agents',
  computersHead: 'Computers',
  sessions: (count: number) => `${count} ${count === 1 ? 'session' : 'sessions'}`,
  /** Under the total, as the computer's Usage writes it. */
  totalLine: (sessions: number, cost: boolean) =>
    `${sessions} ${sessions === 1 ? 'session' : 'sessions'}${cost ? ' · at API prices' : ''}`,
  unpricedNote: (part: string, all: string) => `${part} of ${all} tokens have no known price.`,
  setPrices: 'Set prices',
  tokenCount: (count: string) => `${count} tokens`,
  chartTitle: (metric: 'cost' | 'tokens', hourly: boolean) =>
    metric === 'tokens'
      ? hourly
        ? 'Hourly processed tokens'
        : 'Daily processed tokens'
      : hourly
        ? 'Hourly cost'
        : 'Daily cost',
  chartLabel: 'Chart. Press and drag to read a day.',
  tile: {
    processedTokens: 'Processed tokens',
    cacheSavings: 'Cache savings',
    cachedInput: 'Cached input',
    uncachedInput: 'Uncached input',
    output: 'Output',
    sessions: 'Sessions',
    cost: 'Cost',
    tokens: 'Tokens',
    perMillion: 'Per 1M tokens',
    cacheHit: 'Cache hit',
  },
  costByType: 'Cost by type',
  tokensByType: 'Tokens by type',
  type: { cacheRead: 'Cache read', output: 'Output', cacheWrite: 'Cache write', input: 'Input' },
  breakdown: { model: 'Model', day: 'Day', hour: 'Hour', computer: 'Computer' },
  breakdownLabel: 'Breakdown',
  unpriced: 'Unpriced',
  noKnownPrice: 'No known price',
  modelMeta: (agent: string, part: string, sessions: number) =>
    `${agent} · ${part} of cost · ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`,
  costPerDay: 'Cost per day',
  tokensPerDay: 'Tokens per day',
  costPerHour: 'Cost per hour',
  tokensPerHour: 'Tokens per hour',
  /** Why a computer the phone cannot reach right now did not answer (a failed row's details). */
  noConnection: 'this phone cannot reach it right now',
  pricedList: 'Priced at the public API list',
  pricedOwn: 'Priced at your own price',
  /** A model the public list has no price for, priced with the cost its agent recorded. */
  pricedAgent: 'Priced at the cost the agent recorded',
  /** A model the public list has no price for, whose agent recorded a cost of 0. */
  pricedFree: 'Free, as the agent recorded it',
  setPrice: 'Set price',
  pricePerMillion: 'Price per 1M tokens',
  savePrice: 'Save',
  saving: 'Saving…',
  useListPrice: 'Use the list price',
  priceNumbers: 'Prices are numbers, such as 3 or 0.30.',
  priceInputOutput: 'Enter the input and output prices.',
  /**
   * The Computers card's first line, as the computer's Usage writes it (usage_window/render.rs
   * `render_computers_card`): while computers are read, then how many are counted.
   */
  cardReadingOne: (computer: string) => `Reading ${computer}…`,
  cardReadingSome: (count: number) => `Reading ${count} computers…`,
  cardCountedOne: (computer: string) => `${computer} counted`,
  cardCountedAll: (count: number) => `All ${count} computers counted`,
  cardCountedSome: (counted: number, all: number) =>
    all === 1 ? `${counted} of 1 computer counted` : `${counted} of ${all} computers counted`,
  /** The card's first line for VoiceOver: what tapping it does. */
  showComputers: 'Show each computer',
  hideComputers: 'Hide each computer',
  /** A computer row whose Ghostex is too old to count its usage. */
  needsUpdate: 'Needs an update',
  /** Its button: checks for and installs that computer's update, as its Updates page does. */
  update: 'Update',
  updating: 'Updating…',
  /** A computer row that did not answer; Try again asks it once more. */
  didntAnswer: "Didn't answer",
  /** Under a counted computer whose records were only partly read. */
  partialRow: "Some records couldn't be read. Its figure may be low.",
  /** Beside a computer's saved figure while it is read again: how old the figure is. */
  savedAgo: (minutes: number) =>
    minutes < 1
      ? 'Saved just now'
      : minutes < 60
        ? `Saved ${minutes} min ago`
        : minutes < 48 * 60
          ? `Saved ${Math.floor(minutes / 60)} ${Math.floor(minutes / 60) === 1 ? 'hour' : 'hours'} ago`
          : `Saved ${Math.floor(minutes / 1440)} days ago`,
  /** Under the total while a computer still being read adds its saved figures. */
  notLatest: 'Not the latest yet. Saved figures show until every computer is read.',
  /** Limits has no computer chip, so its heading names the computer once (the title is just Usage). */
  head: (computer: string) => `Accounts & limits on ${computer}`,
  refresh: 'Refresh accounts and usage',
  /** One account's Refresh now: reads that account's usage again on the computer. */
  refreshAccount: (name: string) => `Refresh ${name}'s usage now`,
  loading: 'Reading accounts and usage…',
  /** A usage-only account whose first usage read is still in flight on the computer. */
  loadingAccount: 'Reading usage…',
  unavailable: 'Usage is unavailable for this login.',
  /** Beside a CLIProxyAPI hub account's name: the hub it is on. */
  onHub: (hub: string) => `on ${hub}`,
  /** Opens the Accounts screen on this computer: sign-ins and Reconnect (src/accounts/). */
  manageAccounts: 'Manage accounts',
  /** Opens the CLIProxyAPI status screen for this computer. */
  cliProxyStatus: 'CLIProxyAPI status',
  /** The amber line at the top of a signed-out account's section. */
  signedOutOn: (computer: string) => `Signed out on ${computer}`,
  /** The amber line for a signed-out usage-only account, which reconnects in desktop Settings > Accounts. */
  signedOutUsageOnly: (computer: string) => `Signed out on ${computer}. Reconnect in Ghostex there.`,
  /** Its button: the Accounts screen on that computer, with the account's sign-in started. */
  signInAgain: 'Sign in again',
  /** The x beside it: the computer stops warning about this account until it signs in there again. */
  dontUseOn: (computer: string) => `Don't use on ${computer}`,
  /** The line an account the user said isn't used on the computer shows instead, with its Undo. */
  notUsedOn: (computer: string) => `Not used on ${computer}`,
  undo: 'Undo',
  /** No saved and enabled account to show: none saved, or every saved one turned off on the computer. */
  noAccounts: (computer: string) =>
    `No account is enabled in Ghostex on ${computer}. Enable or add one there to see its usage and reset times here.`,
  /** A meter for VoiceOver, as the Accounts panel reads it. */
  meter: (name: string, value: string, resetIn: string) =>
    `${name} ${value}${resetIn.length > 0 ? `, resets in ${resetIn}` : ''}`,
  /** The countdown under a meter's bar. */
  resetIn: (resetIn: string) => `↻ ${resetIn}`,
  /** A Limits row's reset time, after its reset icon: the bare countdown, or "now" under a minute. */
  resetTime: (resetIn: string) => (resetIn === 'due' ? 'now' : resetIn),
  /** A limit for VoiceOver: its name, what is used and when it resets. */
  limitUsed: (limit: string, value: string, usedUp: boolean, resetIn: string | null) =>
    `${limit}: ${usedUp ? 'used up' : `${value} used`}${resetIn === null ? '' : resetIn === 'due' ? ', resets now' : `, resets in ${resetIn}`}`,
  /** An account whose limits could not be read, above its Try again. */
  couldNotRead: 'Could not read its limits.',
  tryAgain: 'Try again',
  /** Try again while it reads. */
  reading: 'Reading…',
  /**
   * The account's banked limit resets (gxserver's `resetCredits`): Claude's from Anthropic's reset grants, Codex's from
   * its reset credits. A reset gives back a used-up limit at once; desktop's usage popup uses one.
   */
  resetsLeft: (count: number) =>
    count === 0 ? 'No limit resets left' : `${count} limit ${count === 1 ? 'reset' : 'resets'} left`,
  /** The chevron beside it, for VoiceOver: opens and closes the account's list of resets. */
  showResets: 'Show limit resets',
  hideResets: 'Hide limit resets',
  /** A reset in that list: when it expires, and its button. */
  resetExpiresIn: (expiresIn: string) => `Expires in ${expiresIn}`,
  resetNoExpiry: 'No expiry reported',
  /** "Expires in 2d 4h · Fable": a reset that only covers one model names it first; an all-usage reset shows no label. */
  resetScoped: (scope: string | null, words: string) => (scope !== null ? `${words} · ${scope}` : words),
  useReset: 'Use',
  /** Use's in-place "Are you sure?", its buttons, and the claim while it runs. */
  useResetTitle: (scope: string | null) => (scope !== null ? `Use this ${scope} reset now?` : 'Use this reset now?'),
  confirmReset: 'Reset',
  cancelReset: 'Cancel',
  resetting: 'Resetting your usage…',
  resetFailed: "Couldn't use the reset. Please try again.",
  /** Known provider display names for Home Screen widget bars and fallbacks. */
  provider: {
    claude: 'Claude',
    codex: 'Codex',
    antigravity: 'Antigravity',
    cursor: 'Cursor',
    copilot: 'Copilot',
    grok: 'Grok Build',
  },
  /** A Home Screen widget bar: the provider's or, with several accounts of one provider, the account's name. */
  widgetBar: (owner: string, window: string) => `${owner} ${window}`,
} as const);

/** The CLIProxyAPI status screen (src/accounts/CliProxyStatusScreen.tsx). */
export const CliProxyCopy = localized({
  title: 'CLIProxyAPI',
  unknownComputer: 'this computer',
  computerLabel: (computer: string) => `CLIProxyAPI on ${computer}`,
  computerDescription: 'Shows hubs configured on this computer, their Claude and Codex accounts, and cooldown status.',
  pickComputer: 'Show CLIProxyAPI on',
  pickSubtitle: 'Pick the computer whose CLIProxyAPI hubs you want to check.',
  asking: 'Checking…',
  cantReachShort: "Couldn't reach it",
  extensionOffShort: 'Extension off',
  hubCount: (count: number) => (count === 1 ? '1 hub' : `${count} hubs`),
  refresh: 'Refresh CLIProxyAPI status',
  loading: (computer: string) => `Reading CLIProxyAPI status from ${computer}…`,
  unreachableTitle: (computer: string) => `Can't reach ${computer}`,
  unreachable: (computer: string) => `${computer} isn't connected right now. Try again once it is.`,
  readFailedTitle: "Couldn't read CLIProxyAPI",
  tryAgain: 'Try again',
  /** The phone can't turn CLIProxyAPI on or add a hub: the cards say where, and Check again reads it once it's done. */
  checkAgain: 'Check again',
  extensionOffTitle: (computer: string) => `CLIProxyAPI is off on ${computer}`,
  extensionOffBody: (computer: string) =>
    `Turn it on in Settings > Accounts in Ghostex on ${computer}, then check again to see its hubs and accounts here.`,
  multiMachineNote:
    'Built-in Ghostex accounts work well for 1 to 2 accounts on 1 to 2 machines. With more accounts or several machines, running CLIProxyAPI on one always-on machine keeps you from constantly re-logging in.',
  warningTitle: 'Important warnings',
  warningBody:
    'Do not add Antigravity to CLIProxyAPI (account bans). Using 2 accounts of the same provider on the same PC is also not recommended.',
  noHubsTitle: 'No CLIProxyAPI hubs yet',
  noHubsBody: (computer: string) =>
    `CLIProxyAPI is on, but ${computer} has no hub yet. Add one in Settings > Accounts in Ghostex there, then check again.`,
  statusReady: 'Connected',
  statusUnavailable: 'Unavailable',
  statusNoManagementKey: 'Client key only',
  statusLoading: 'Loading',
  readyCount: (count: number) => `${count} ready`,
  coolingCount: (count: number) => `${count} cooling down`,
  sessionAffinityOn: 'Session affinity on',
  sessionAffinityOff: 'Session affinity off',
  noManagementKeyNote:
    'Add this hub’s management key in desktop Settings > Accounts to see its pooled Claude and Codex accounts, cooldowns, and session affinity here.',
  noAccountsOnHub:
    'No Claude or Codex accounts signed in on this hub yet. Sign them in from desktop Settings > Accounts.',
  accountReady: 'Ready',
  coolingDown: 'Cooling down',
  disabled: 'Disabled',
  needsSignIn: 'Sign in needed',
  error: 'Error',
  clearCooldown: 'Clear cooldown',
  clearingCooldown: 'Clearing…',
} as const);

/** The Accounts screen: one computer's saved accounts and sign-ins (src/accounts/). */
export const AccountsCopy = localized({
  title: 'Accounts',
  computerLabel: (computer: string) => `Accounts on ${computer}`,
  computerDescription: 'Logins stay on each computer. Sign-ins here run there.',
  pickComputer: 'Show accounts on',
  pickComputerHint: 'Picks another computer',
  pickSubtitle: 'Each computer keeps its own saved logins.',
  asking: 'Asking…',
  reachable: (count: number) => (count === 1 ? '1 account' : `${count} accounts`),
  cantReachShort: "Couldn't reach it",
  loading: (computer: string) => `Reading the accounts on ${computer}…`,
  /** Q2781: the honest card in place of buttons that can't work: its title over `unreachableDetail`. */
  unreachableTitle: (computer: string) => `Can't reach ${computer}`,
  unreachableDetail: (computer: string) =>
    `Its accounts sign in on ${computer}. Reconnect there in Ghostex, or try again once it's connected.`,
  /** The card's title over a failed read's message. */
  readFailedTitle: "Couldn't read the accounts",
  cliProxyButton: 'CLIProxyAPI status',
  cliProxyDescription: 'Check connected CLIProxyAPI hubs, account cooldowns, and session affinity.',
  tryAgain: 'Try again',
  /** The empty list's card: its title over `noAccountsDetail`, and its Add an account button. */
  noAccountsTitle: 'Choose your agent',
  noAccountsDetail: (computer: string) =>
    `Save a Claude or Codex account on ${computer} to see its usage and switch accounts when one runs out.`,
  addAnAccount: 'Add account',
  /** The Add account sheet's title while nothing is saved yet. */
  chooseAgentTitle: 'Choose your agent',
  provider: { claude: 'Claude', codex: 'Codex' },
  usageOnlyHeading: 'One account per computer',
  reconnectOnComputer: (computer: string) => `Sign in again in Ghostex on ${computer}.`,
  /** The foot of the list (AddAccountFoot): one Add account button, as Settings › Accounts on the computer. */
  addAccountButton: '+ Add account',
  addAccountTitle: 'Add account',
  /** `elsewhere`: the kinds that computer adds in its own Settings (Antigravity only where it offers it). */
  addSheetSubtitle: (computer: string, elsewhere: readonly string[]) =>
    elsewhere.length === 0
      ? `The sign-in runs on ${computer}.`
      : `The sign-in runs on ${computer}. ${
          elsewhere.length === 1
            ? elsewhere[0]
            : `${elsewhere.slice(0, -1).join(', ')} and ${elsewhere[elsewhere.length - 1]}`
        } usage ${elsewhere.length === 1 ? 'is' : 'are'} added in Ghostex on ${computer}.`,
  /** Under the Antigravity entry: the computer's words, with "here" said as "on that computer". */
  antigravityOneAccount:
    "Antigravity works with one account per computer: the one signed in on that computer. Using Antigravity regularly in Ghostex is safe as per the latest Google policy (1 December 2026). Switching between several accounts on one computer isn't recommended, since it can get an account banned. To use another account, sign it in on another computer and run a coordinator's threads there.",
  reconnect: 'Reconnect',
  signInAgain: 'Sign in again',
  /** "Sign-in ends 21 Jan", or how many days are left in its last week; '' when the day is not known. */
  signInEnds: (at: string, soon: boolean, nowMs: number) => {
    const ends = Date.parse(at);
    if (Number.isNaN(ends)) return '';
    if (!soon) {
      return `Sign-in ends ${new Date(ends).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
    }
    const days = Math.floor((ends - nowMs) / 86_400_000);
    if (days < 1) return 'Sign-in ends within a day';
    return days === 1 ? 'Sign-in ends in 1 day' : `Sign-in ends in ${days} days`;
  },
  turnedOff: 'Turned off',
  needsSignIn: 'Sign in needed',
  signingInOn: (computer: string) => `Signing in on ${computer}`,
  finishInBrowser: 'Finish in your browser with the account you want. If it shows a code, paste it here.',
  finishCodex: 'Open the page, sign in, then enter this code there.',
  openPage: 'Open the sign-in page',
  waitingForPage: 'Waiting for the sign-in page…',
  codeLabel: 'Enter this code on the page',
  copy: 'Copy',
  copied: 'Copied',
  pasteCode: 'Paste the code',
  /** A Codex code sign-in, for a ChatGPT workspace that has code sign-in turned off: the usual sign-in instead. */
  signInAnotherWay: 'Sign in another way',
  finishCodexAddress:
    "Sign in on the page that opened. Its last page won't load: copy that page's address from the address bar and paste it here.",
  pasteAddress: 'Paste the address',
  send: 'Send',
  cancel: 'Cancel',
  saving: 'Saving the login…',
  connected: 'Connected',
  done: 'Done',
  failed: 'The sign-in did not finish.',
  close: 'Close',
  /** The Antigravity row's Sign in, on a computer that takes the phone's sign-in (gxserver's `signInFromPhone`). */
  signIn: 'Sign in',
  signedOutOn: (computer: string) => `Signed out on ${computer}, so its usage can't be read.`,
  /** The Antigravity sign-in card (AntigravitySignInCard.tsx), as the phone's chat card words it. */
  antigravityOpenAndPaste: 'Open the sign-in page, sign in with Google, then paste the code its last page shows.',
  /** A Switch Google account the computer runs: it stays on the computer from start to finish. */
  switchingTitle: 'Switching Google account',
  antigravitySwitching: (computer: string) => `This happens in Settings on ${computer}. Finish or cancel it there.`,
  checkingCode: 'Checking the code…',
  finish: 'Finish',
  codeDidntWork: "That code didn't work",
  didntFinish: "Sign-in didn't finish",
} as const);

/** What Ghostex reads, at the top of Accounts (src/accounts/AgentReadsSection.tsx); the desktop's words. */
export const AgentReadsCopy = localized({
  heading: 'What Ghostex reads',
  signInsTitle: 'Claude and Codex sign-ins',
  askLine:
    'Ghostex reads them to show your usage and limits, switch accounts when one hits its limit, claim free limit resets, open Claude cloud sessions and use ChatGPT for voice.',
  detailsLine:
    'It reads the sign-in files Claude Code and Codex keep, the copies Claude Swap and Codex Swap save and, on a Mac, their Keychain items. They go to Anthropic or OpenAI, and your Codex sign-in also to your cloud boxes.',
  allow: 'Allow',
  deny: "Don't allow",
  details: 'Details',
  lessDetails: 'Less',
  allowedLine: 'Allowed. Ghostex shows your usage and limits.',
  deniedLine:
    'Not allowed. Usage and limits, account switching and badges, limit resets, Claude cloud sessions and ChatGPT voice are off, and Allow turns them back on. Cloud boxes already running keep their copy of your Codex sign-in.',
  outsideChatsTitle: 'Read chats from outside Ghostex',
  outsideChatsLine:
    'Search by Prompt, Import Sessions, session search and the Last 30 days chart also use the chats you had outside Ghostex. Off: only chats started in Ghostex.',
  cantReach: "Couldn't reach the computer.",
  saveFailed: (error: string) => `Couldn't save it: ${error}`,
} as const);

/** Titles of the Settings screens that are not pages of their own (the pages' are in screens/settings/pages.ts). */
export const SettingsCopy = localized({
  title: 'Settings',
  extraKeysTitle: 'Extra Keys',
  agentHotkeysTitle: 'Agent Hotkeys',
  padKeysTitle: 'Pad Keys',
  /** Settings > Keyboard > Extra keys layout: the rows feed the command pad's Keys layer. */
  extraKeysStatus: "Customize the two key rows of the command pad's Keys layer. Tap a key to move or remove it.",
  /** Settings > Keyboard > Agent hotkeys. */
  agentHotkeysIntro:
    "Configure the exact terminal shortcuts shown on the command pad's Agent layer for each agent. These keys never type slash commands.",
} as const);

/**
 * The rows at the end of the Settings list asking for a GitHub star and, on a later day than the star,
 * for a post on X. Both open the phone's own browser, where the reader is signed in.
 */
export const StarRequestCopy = localized({
  starTitle: 'Star Ghostex on GitHub',
  starDescription: 'Ghostex is free and open source. A star helps more people find it.',
  postTitle: 'Post about Ghostex on X',
  postDescription: 'Thanks for the star! Tell people what you like about it.',
  /** What the X compose box starts with; the reader finishes the sentence. Same words as the desktop's card. */
  postText: "I've been using Ghostex, a free, open source workspace for coding agents. What I like about it:",
} as const);

/** The search at the top of the Settings list, worded as the desktop's Settings search. */
export const SettingsSearchCopy = localized({
  placeholder: 'Search settings',
  clear: 'Clear search',
  noMatches: 'No settings match',
  noMatchesHint: 'Try another word, such as theme, font or notifications.',
  count: (count: number) => (count === 1 ? '1 result' : `${count} results`),
  /** A result's spoken name: the setting and where it is. */
  resultLabel: (title: string, breadcrumb: string) => `${title}, in ${breadcrumb}`,
  computerOnly: 'Only on the computer',
  /** Where a setting is on the computer; `system` when only computers with that system have it. */
  computerPlace: (page: string, system?: string) =>
    system === undefined ? `Settings › ${page}` : `Settings › ${page} · ${system} only`,
  openOnComputer: (computer: string) => `Open on ${computer}`,
  /** What became of it, by its state. */
  computerOpened: {
    opening: (computer: string) => `Opening on ${computer}…`,
    opened: (computer: string) => `Opened on ${computer}`,
    unreached: (computer: string) => `Couldn't reach ${computer}. Try again in a moment.`,
    old: (computer: string) => `Update Ghostex on ${computer} to open this page from here.`,
    closed: (computer: string) => `Couldn't open it. Is the Ghostex app open on ${computer}?`,
  },
  showMore: (count: number) => `Show ${count} more`,
} as const);

/**
 * The Befehlspad (command pad) in the terminal, its Keys and Agent layers and the text editor, and its rows in
 * Settings > Keyboard (wording of the designs).
 */
export const CommandPadCopy = localized({
  toggle: 'Command pad',
  /** The toggle's accessibility actions that move the pad; a held toggle drags it. */
  moveLeft: 'Move to the left side',
  moveRight: 'Move to the right side',
  keysLayer: 'Keys',
  agentLayer: 'Agent hotkeys',
  /** Why the Agent button is unavailable: only Codex, Claude Code and Pi have agent hotkeys. */
  agentUnavailableHint: "This session's agent has no agent hotkeys",
  editor: 'Text editor',
  showKeyboard: 'Show keyboard',
  hideKeyboard: 'Hide keyboard',
  extraKeys: 'Extra keys',
  moreKeys: 'More keys',
  padSettings: 'Pad settings',
  /** A layer's own close button, shown while it stands in for the open pad (too little room for both). */
  closeLayer: 'Close',
  closeLayerHint: 'Opens the command pad again',
  /**
   * The text editor's own close button in the same state: it does what the pen does. Named for what it closes, as the
   * editor has no titled head that tells which "Close" it is.
   */
  closeEditor: 'Close text editor',
  closeEditorHint: 'Keeps the text for the next opening; the keyboard stays up',
  holdHintIdle: 'Hold a key to see what it does',
  holdHint: 'Hold to see what this key does',
  modifierHint: 'Tap for one key, or hold to lock until tapped again',
  /** The chip beside the toggle while a modifier is armed. */
  modifierLocked: (label: string) => `${label} locked`,
  editorField: 'Terminal text editor',
  editorPlaceholder: 'Type text to send to the terminal',
  sendEnter: 'Send Enter to terminal',
  insertText: 'Insert text into terminal',
  paste: 'Paste',
  upload: 'Upload',
  newLine: 'New line',
  /** A pad position whose custom action or agent hotkey was deleted; it sends nothing. */
  unavailable: 'Not available',
  /** Spoken and shown names of keys by terminal key name. */
  keyNames: {
    escape: 'Esc',
    tab: 'Tab',
    enter: 'Enter',
    backspace: 'Backspace',
    delete: 'Delete',
    insert: 'Insert',
    home: 'Home',
    end: 'End',
    pageUp: 'Page Up',
    pageDown: 'Page Down',
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
  } as Readonly<Record<string, string>>,
  /** Shorter faces where the name does not fit a pad key. */
  keyFaces: {
    backspace: 'Bksp',
    delete: 'Del',
    insert: 'Ins',
    pageUp: 'PgUp',
    pageDown: 'PgDn',
  } as Readonly<Record<string, string>>,
  modifierNames: { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' },
  agentKey: (agent: string, label: string) => `${agent}: ${label}`,
  // Settings > Keyboard
  settingsSection: 'Command pad',
  settingsCaption:
    'Shows the pad button in terminals. The pad holds the arrow keys, Enter, Esc, Tab, Ctrl+C and Upload.',
  vibration: 'Key vibration',
  padKeys: 'Pad keys',
  padKeysDescription: 'Choose what the nine pad keys do.',
  layersSection: 'Pad layers',
  extraKeysLayout: 'Extra keys layout',
  extraKeysLayoutDescription: 'Keys layer: your two rows of keys and custom actions.',
  agentHotkeys: 'Agent hotkeys',
  agentHotkeysDescription: 'Agent layer: hotkeys for Codex, Claude Code and Pi.',
  // Settings > Keyboard > Pad keys
  editorIntro: 'Tap a key to change it. Arrow keys repeat while you hold them.',
  positions: {
    topLeft: 'Top left',
    top: 'Top',
    topRight: 'Top right',
    left: 'Left',
    centre: 'Centre',
    right: 'Right',
    bottomLeft: 'Bottom left',
    bottom: 'Bottom',
    bottomRight: 'Bottom right',
  },
  positionKey: (position: string, key: string) => `${position}: ${key}`,
  pickerTitle: (position: string) => `${position} key`,
  done: 'Done',
  sectionKeys: 'Keys',
  sectionModifiers: 'Modifiers',
  sectionShortcuts: 'Shortcuts',
  sectionAgent: (agent: string) => `Agent hotkeys · ${agent}`,
  sectionOther: 'Other',
  sectionCustom: 'Custom actions',
  customEmpty: 'None yet. Add text or shortcut keys in Extra keys layout; they appear here.',
  reset: 'Reset',
} as const);

/**
 * What was sent from a Live page and still waits on the phone for its computer (`chat/native/cards/PageAnswersWaiting.tsx`).
 */
export const PageAnswersCopy = localized({
  waitingTitle: {
    answers: 'Answers not sent yet',
    change: 'Change request not sent yet',
    archive: 'Page not archived yet',
  },
  waiting: (page: string, computer: string) =>
    t('{computer} has not answered yet. The phone keeps trying to send “{page}” for up to 24 hours.')
      .replace('{page}', () => page)
      .replace('{computer}', () => computer),
  stoppedTitle: { answers: 'Answers not sent', change: 'Change request not sent', archive: 'Page not archived' },
  stopped: (page: string, computer: string) =>
    t('{computer} did not answer for 24 hours. What you sent for “{page}” is kept here.')
      .replace('{computer}', () => computer)
      .replace('{page}', () => page),
  /** The page's name when it has none. */
  untitled: 'Live page',
  cancel: 'Cancel',
  sendAgain: 'Send again',
  cancelledTitle: 'Not sent',
  cancelled: 'Open the page to send it again.',
  alreadySentTitle: 'Already sent',
  alreadySent: (computer: string) =>
    t('It reached {computer} before you cancelled.').replace('{computer}', () => computer),
  unchangedTitle: 'Nothing changed',
  unchanged: (page: string) =>
    t('Nothing was sent. “{page}” has the same answers as before.').replace('{page}', () => page),
  /** Why the words of a change request are back in the page’s box. */
  youCancelled: 'You cancelled it.',
} as const);

/** The Inbox of every project: its row on the Sessions screen and the page it opens (`inbox/`). */
export const InboxCopy = localized({
  title: 'Inbox',
  /** In a finished item's ⋯, and over the links and numbers it shows on the card. */
  forAgents: 'For agents',
  /** On the line above the Sessions screen's bottom bar: what Catch up goes through, in its order. */
  waits: (blocked: number, pings: number, review: number, suggestions: number) =>
    [
      blocked > 0 ? `${blocked} blocked` : '',
      pings > 0 ? plural(pings, 'ping', 'pings') : '',
      review > 0 ? `${review} to review` : '',
      suggestions > 0 ? plural(suggestions, 'suggestion', 'suggestions') : '',
    ]
      .filter((part) => part.length > 0)
      .join(', '),
  /** On the same line, once nothing but these is left: Catch up does not go through them. */
  unsent: (count: number) => plural(count, 'answer not sent', 'answers not sent'),
  /** Its swipe down, for a screen reader. */
  hideLine: 'Hide until something new waits',
  projectLabel: (name: string, pings: number, finished: number, review: number) =>
    `${name}, ${plural(pings, 'needs you', 'need you')}, ${review > 0 ? `${review} to review, ` : ''}${finished} finished`,
  finished: (count: number) => `${count} finished`,
  /** The line that offers what is finished once the main Catch up has nothing left. */
  finishedToSee: (count: number) => `${count} finished to look at`,
  lookAtFinished: 'Look at them',
  /** The Catch up of what is finished: its ▶ beside the Finished line. */
  catchUpFinished: 'Go through what finished',
  suggestions: 'Suggestions',
  /** The ⋯ of the whole Inbox and of a project. */
  allActions: 'More for the whole Inbox',
  projectActions: (name: string) => `More for ${name}`,
  suggestionActions: 'More for Suggestions',
  /** What the two check marks of Finished say to a screen reader, and the rows of a section's ⋯ (`inbox/clearAll.ts`). */
  clearAll: 'Clear all',
  clearFinished: 'Clear All Finished',
  readAllPings: 'Mark All Pings as Read',
  readAllPingsNote: 'They stay here, but no longer count as new. Answer them later.',
  approveAll: 'Approve All in Review',
  dismissSuggestions: 'Dismiss All',
  removeAnswers: 'Remove All Answers Not Sent',
  removeAnswer: 'Remove',
  finishedCleared: (count: number) => `${count} finished cleared`,
  finishedNotCleared: (count: number) => `${count} finished could not be cleared`,
  allApproved: (count: number) => `${count} approved`,
  notApproved: (count: number) => (count === 1 ? '1 was not approved' : `${count} were not approved`),
  suggestionsDismissed: (count: number) => plural(count, 'suggestion dismissed', 'suggestions dismissed'),
  suggestionsNotDismissed: (count: number) =>
    count === 1 ? '1 suggestion was not dismissed' : `${count} suggestions were not dismissed`,
  answersRemoved: (count: number) => plural(count, 'answer removed', 'answers removed'),
  answersNotRemoved: (count: number) =>
    count === 1 ? '1 answer was not removed' : `${count} answers were not removed`,
  pingsRead: (count: number) => plural(count, 'ping marked as read', 'pings marked as read'),
  pingsNotRead: 'Pings not marked as read',
  snoozed: (count: number) => `${count} snoozed`,
  muted: (count: number) => plural(count, 'muted project', 'muted projects'),
  projects: 'Projects',
  projectsShown: (shown: number, all: number) => (shown === all ? 'All projects' : `${shown} of ${all} projects`),
  mutedMark: 'Muted',
  mute: 'Mute Project',
  /** In a project's menu for its own pings, and under the projects for those of every one shown. */
  dismissAll: 'Dismiss All Pings',
  /** This note and `readAllPingsNote` are the desktop's hover words (gx-chat-core `inbox_hints`). */
  dismissAllNote: 'They go away without an answer, except permissions and secrets. You can undo it.',
  pingsDismissed: (dismissed: number, permissions: number, secrets: number, others: number) => {
    const wait = [
      permissions > 0 ? plural(permissions, 'permission', 'permissions') : '',
      secrets > 0 ? plural(secrets, 'secret', 'secrets') : '',
    ].filter((part) => part.length > 0);
    const words = [plural(dismissed, 'ping dismissed', 'pings dismissed')];
    if (wait.length > 0) {
      words.push(`${wait.join(' and ')} still ${permissions + secrets === 1 ? 'waits' : 'wait'} for your answer.`);
    }
    if (others > 0) words.push(`${others} can't be dismissed.`);
    return words.length > 1 ? `${words[0]}. ${words.slice(1).join(' ')}` : words[0];
  },
  pingsNotDismissed: (count: number) =>
    count === 1 ? '1 ping was not dismissed' : `${count} pings were not dismissed`,
  unmute: 'Unmute',
  /** Beside a muted project. */
  notCounted: (pings: number, finished: number, review: number) => {
    const parts = [
      pings > 0 ? plural(pings, 'ping', 'pings') : '',
      review > 0 ? `${review} to review` : '',
      finished > 0 ? `${finished} finished` : '',
    ].filter((part) => part.length > 0);
    const last = parts.pop();
    if (last === undefined) return '';
    return `${parts.length > 0 ? `${parts.join(', ')} and ` : ''}${last}, not counted`;
  },
  catchUp: 'Catch up',
  /** The group of what an agent has stopped for, on top of the list. */
  urgent: 'Urgent',
  /** Over an item of that group in Catch up. */
  agentWaits: 'An agent waits for this',
  notPaired: 'Pair this phone first, or answer it on the computer.',
  start: 'Start',
  justAPart: 'Or just a part',
  /** Catch up's parts (`inbox/run.ts`). */
  part: {
    quick: 'Quick answers',
    page: 'Pages that ask you',
    suggestion: 'Suggestions',
    review: 'To review',
    finished: 'Finished',
  },
  /** What an item is, over its title in Catch up. */
  /** A secret request's own buttons (`screens/inbox/SecretFoot.tsx`). */
  decline: 'Decline',
  savePrivately: 'Save privately',
  kinds: {
    secret: 'Secret request',
    approval: 'Approval',
    todo: 'To-do',
    blocked: 'Blocked',
    wait: 'Waiting',
    question: 'Question',
    page: 'Live page',
    suggestion: 'Suggestion',
    review: 'To review',
    finished: 'Finished',
  },
  stop: 'Stop Catch Up',
  showList: 'Show the List',
  place: (at: number, of: number) => `${at} of ${of}`,
  later: 'Later',
  snooze: 'Snooze',
  snoozedMark: 'Snoozed',
  reply: 'Reply',
  replied: 'Replied',
  answered: 'Answered',
  replyTo: (name: string) => (name.length > 0 ? `Reply to ${name}` : 'Your reply'),
  send: 'Send',
  cancel: 'Cancel',
  copy: 'Copy',
  next: 'Next',
  elsewhere: 'This was answered somewhere else.',
  skip: (project: string) => `Skip ${project}`,
  skipShort: 'Skip',
  skipped: 'Skipped',
  newMark: 'New',
  /** An item with nothing to tap in Catch up: a form of several questions. */
  answerInChat: 'Answer it there, then come back to go on',
  backToInbox: 'Back to the Inbox',
  done: 'Done',
  goOn: 'Go on',
  caughtUp: "You're all caught up",
  openChat: 'Open Chat',
  showInChat: 'Show in chat',
  /** Also before a finished item's title while it can be taken back, like the two after it. */
  read: 'Seen',
  dismiss: 'Dismiss',
  /** An item's own link, in Catch up's bar. */
  openLink: 'Open',
  dismissed: 'Dismissed',
  markedAnswered: 'Marked answered',
  approve: 'Approve',
  whatToCheck: 'What to check',
  /** Before a reviewed item's title while it can be taken back. */
  approved: 'Approved',
  recommended: 'Recommended',
  /** At the end of a text that goes on below. */
  more: 'More',
  bringBack: 'Bring back',
  sending: 'Sending…',
  undo: 'Undo',
  tooLate: 'Too late to undo',
  /** On a done item of Catch up: it is open again. */
  restore: 'Restore',
  notRestored: 'Not restored',
  /** On an answered page: it is open again with the answers still filled in, and its agent is told nothing. */
  takeBack: 'Take back answer',
  /** The same, where there is no room for it all. */
  takeBackShort: 'Take back',
  putBack: 'Put answer back',
  takenBack: 'Answer taken back',
  takenBackWords: 'The agent wasn’t told.',
  notTakenBack: 'Answer not taken back',
  notPutBack: 'Answer not put back',
  /** On a done page that can be taken back. */
  answeredPage: 'You answered this. Take your answer back to change it.',
  updateThatComputer: 'Update Ghostex on that computer first.',
  pageStarNotSaved: 'The page’s star was not changed',
  pageNotExported: 'Page not exported',
  pageExported: 'Page exported',
  answersImported: 'Answers imported',
  answersImportedWords: 'The agent has them now.',
  answersNotImported: 'Answers not imported',
  /** Back from a done item to where the reader was. */
  back: 'Back',
  /** Why a done item has no Restore. */
  staysApproved: 'You approved this. The agent was told, so it stays done.',
  staysAnswered: 'You answered this. The answer was sent, so it stays done.',
  staysClosed: 'This stays done here.',
  answerNotSent: 'Your answer was not sent',
  /** Why an answer was not sent, once its item is back with it. */
  notReached: 'The computer couldn’t be reached.',
  /** On an item that is back because its answer did not go through: the answer, and why. */
  notSent: (answer: string, why: string) => `Not sent: “${answer}”. ${why}`,
  /** On an item whose Live page is back with what was typed on it. */
  pageNotSent: (why: string) => `Your answers were not sent, and are kept on the page. ${why}`,
  changeNotSent: (why: string) => `Your request for a change was not sent, and is kept on the page. ${why}`,
  choiceNotSaved: 'Your choice was not saved',
  unreachable: 'This computer can’t be reached now.',
  offline: (computers: readonly string[]) =>
    computers.length === 1
      ? `${computers[0]} is offline. What waits there shows up here when it is back.`
      : `${computers.slice(0, -1).join(', ')} and ${computers[computers.length - 1]} are offline. What waits there shows up here when they are back.`,
  loading: 'Looking through your projects…',
  emptyTitle: 'All caught up',
  emptyText: 'Nothing waits in the projects shown here.',
} as const);

/**
 * Agent notifications and the attention list (the notifications design and the state inbox): the
 * four event wordings, the list, the bell and Settings > Notifications. Text level: event and session
 * only, never anything the agent wrote.
 */
export const NotificationsCopy = localized({
  /** The line under "agent · project" in a notification. */
  event: {
    finished: 'Finished',
    approval: 'Waiting for approval',
    waiting: 'Waiting for you',
    question: 'Has a question',
    failed: 'Ended with an error',
  },
  /** The state line of an attention list row. */
  rowKind: {
    approval: 'Waiting for approval',
    question: 'has a question',
    waiting: 'waiting',
    finished: 'finished · not opened',
    failed: 'ended with an error',
    sendFailed: 'not sent',
    ended: 'Ended',
    resetExpiring: 'reset expiring',
    resetRedeemed: 'reset used',
  },
  /** A row's state in its footer, in the desktop bell's words (`GpuiNotificationFeedKind::label`). */
  rowState: {
    needsInput: 'Needs input',
    finished: 'Finished',
    failed: 'Failed',
    sendFailed: 'Not sent',
    ended: 'Ended',
    resetExpiring: 'Reset expiring',
    resetRedeemed: 'Reset used',
  },
  /** A waiting row's body when the computer's feed holds no message for the wait (gxserver's own wording). */
  waitBody: {
    approval: 'Waiting for your approval',
    question: (count: number) =>
      count > 1 ? `${count} questions are waiting for your answers` : 'A question is waiting for your answer',
    waiting: 'Waiting for your input',
  },
  /** A row's title when the session has none (the desktop bell's "Chat"). */
  untitledSession: 'Chat',
  /** The Notifications list in the desktop panel's words (`titlebar_notifications_panel.rs`). */
  feed: {
    deviceId: 'Device ID',
    /** The card's kind word (`GpuiNotificationFeedKind::label`). */
    kind: {
      finished: 'Finished',
      needsInput: 'Needs input',
      bell: 'Bell',
      custom: 'Notification',
      sendFailed: 'Not sent',
      failed: 'Failed',
      resetExpiring: 'Reset expiring',
      resetRedeemed: 'Reset used',
      security: 'Check this was you',
      computerLoad: 'Low on space',
    },
    unread: 'Unread',
    read: 'Read',
    markAllRead: 'Mark all read',
    clearAll: 'Clear all',
    emptyTitle: 'No notifications yet',
    emptyText: 'Agents that finish or need you will show up here.',
    offlineOne: (machine: string) => `${machine} is offline. Its notifications show again when it reconnects.`,
    offlineMany: (machines: string, last: string) =>
      `${machines} and ${last} are offline. Their notifications show again when they reconnect.`,
    offlineOneTitle: 'A computer is offline',
    offlineManyTitle: 'Some computers are offline',
    reconnect: 'Reconnect',
    notificationSettings: 'Notification settings',
    justNow: 'just now',
    yesterday: 'yesterday',
    /** The card's check, by what it does: an unread row is marked read, a read one is cleared from the list. */
    checkRead: 'Mark as read',
    checkClear: 'Clear',
    rowMenu: 'More actions',
    /** The Remove on the row for a phone added for Easy Connect without a click. */
    removeDevice: 'Remove',
    removeDeviceLabel: (name: string, computer: string) => `Remove ${name} from ${computer}`,
    unreadBell: (count: number) => `Notifications, ${count} unread`,
  },
  /** The attention list's sections, in their order. */
  section: {
    needsYou: 'Needs you',
    /** Needs you while one of its waits comes from a computer that cannot be reached now. */
    needsYouLastKnown: 'Needs you · last known',
    done: 'Done',
    failed: 'Failed',
    accounts: 'Accounts',
  },
  /** Who a row names when the computer did not say which agent it was. */
  unknownAgent: 'Agent',
  title: 'Notifications',
  /** Under Needs you while nothing waits; Done, Failed and Accounts stay below it. */
  emptyTitle: 'Nothing needs you',
  emptyText: 'No open approvals, questions or replies waiting for you.',
  loading: 'Loading notifications…',
  offline: (machine: string) => `${machine} is offline. Its rows show what was last known until it reconnects.`,
  /** Beside a row of a computer that cannot be reached now. */
  lastKnown: 'last known',
  cantLoadTitle: 'Can’t load notifications',
  cantLoadText: (machine: string) => `The list loads again as soon as the phone reaches ${machine}.`,
  tooOld: (machine: string) =>
    `${machine} runs a Ghostex that can’t share its notifications with the phone. Update Ghostex on that computer.`,
  /** Under "Update Ghostex on <computer>" on the update card. */
  tooOldDetail: (machine: string) => `${machine}’s Ghostex is too old to send its notifications to this phone.`,
  tryAgain: 'Try again',
  bell: 'Notifications',
  bellNeedsYou: (count: number) => `Notifications, ${plural(count, 'needs you', 'need you')}`,
  /** The bell while one of the waits it counts comes from a computer that cannot be reached now. */
  bellLastKnown: (count: number) => `Notifications, last known count ${count}`,
  rowUnread: 'Unread.',
  menuTitle: 'Notifications',
  menuSubtitle: 'Read state is shared with the bell on your computer',
  clearDone: 'Clear Done',
  openSession: 'Open Session',
  openAccounts: 'Open Accounts',
  /** A low disk or memory row: starts a chat on that computer with the fix message typed in. */
  fixComputer: 'Fix it',
  markDone: 'Mark as Done',
  markRead: 'Mark as Read',
  markUnread: 'Mark as Unread',
  clear: 'Clear',
  cancel: 'Cancel',
  close: 'Close',
  actionFailed: 'The computer didn’t take that change. Try again in a moment.',
  /** The sheet an ended session's row opens. */
  ended: {
    title: 'Session ended',
    text: 'This session is no longer running.',
    restore: 'Restore',
    remove: 'Remove',
    restoringTitle: 'Restoring session…',
    restoringText: 'Waiting for the computer…',
    failedTitle: 'Couldn’t restore session',
    failedText: 'The computer did not return a restored session. Your ended session is kept.',
    tryAgain: 'Try Again',
    removeTitle: 'Remove from this list?',
    removeText: 'The session and the bell on your computer stay as they are.',
  },
  /** Settings > Notifications; the page was "Sounds". */
  settings: {
    pageDescription: 'When agents alert this phone, and with which sound.',
    sectionAgents: 'Agent notifications',
    master: 'Notifications',
    limit:
      'Ghostex can notify you only while it is running: open, or briefly in the background. Once iOS pauses it, for example a while after you lock the phone, nothing arrives until you open Ghostex again. The bell on the Sessions screen then shows what needs you, what finished and what failed.',
    /** Instead of `limit` while an enabled computer accepted this phone's push registration, or that is not read yet. */
    limitWithPush:
      'Ghostex notifies you while it is running. A computer that accepted this iPhone for push can also notify you while Ghostex is closed or paused: iOS decides when a push arrives, and one can come late or not at all. Finished, Waiting for you and Ended with an error also apply to pushes. A computer that Ghostex cannot reach when you change one keeps the earlier choice until it next accepts this iPhone, for example when you open Ghostex again. The bell on the Sessions screen shows what needs you, what finished and what failed.',
    finished: 'Finished',
    finishedDetail: 'An agent finished its turn.',
    waiting: 'Waiting for you',
    waitingDetail: 'Also when an agent has a question.',
    error: 'Ended with an error',
    errorDetail:
      'When an agent’s run ends with an error, such as an API error. Stopping an agent yourself doesn’t notify.',
    rules:
      'Only main sessions notify, not their subagents. Starting, ending or working never notifies. At most one notification per session every 20 seconds, and 8 per minute.',
    sectionSound: 'Sound',
    ongoingNotification: 'Ongoing notification',
    fullList: 'Full list',
    alertsFor: 'Alert me for',
    alertsForAll: 'All',
    alertsForNeedsYou: 'Needs you only',
    alertsForDetail:
      'A coordinator’s threads finishing, and a coordinator that only finished, stay quiet under both choices, and a red dot (an approval, a stuck or blocked session) always alerts. All plays the sound and shows a notification whenever any other agent finishes; Needs you only does that only when it asks you something, waits for approval, or ends with Blocked or Needs you.',
    sound: 'Attention notification sound',
    soundDetail: 'Plays a sound when a session on your computer finishes or needs your attention.',
    blockedTitle: 'Blocked in iOS Settings',
    blockedText:
      'iOS doesn’t allow Ghostex to notify you, so the switches below have no effect. Turn on Allow Notifications in iOS Settings › Apps › Ghostex › Notifications.',
    openSettings: 'Open iOS Settings',
    hideProjectNamesToggle: 'Hide project names',
    hideProjectNamesCaption:
      'Leaves project and folder names out of notifications and the Live Activity. They show only the agent or session name.',
    quietWhileAtComputerToggle: "Quiet the phone while I'm at a computer",
    quietWhileAtComputerCaption:
      'Pauses phone push notifications while you are typing, clicking or focusing Ghostex on a connected computer. Pushes resume after 2 minutes away. Approval requests, alerts to check an action was you, and the Lock Screen Live Activity still go through.',
  },
} as const);

/** Settings › Notifications › Agent finished sound and Agent needs you sound (src/notifications/sounds.ts). */
export const NotificationSoundsCopy = {
  finished: 'Agent finished sound',
  needsYou: 'Agent needs you sound',
  sameAsFinished: 'Same as finished',
  standard: 'Standard',
  sectionSounds: 'Sounds',
  caption:
    'Plays when a session on your computer finishes or needs you, and on notifications set to Sound. Needs you is a question, an approval or an agent waiting for you.',
  captionWithoutNotifications:
    'Plays when a session on your computer finishes or needs you. Needs you is a question, an approval or an agent waiting for you.',
  pickerCaption: 'Tap a sound to hear it.',
  finishedDescription: 'The sound when an agent finishes.',
  needsYouDescription: 'The sound when an agent asks a question, waits for approval or waits for you.',
} as const;

/**
 * Settings › Notifications, the choice for each kind of notice (CDXC:Notifications 2026-11-27 in
 * src/notifications/settings.ts): Sound, Silent or Off.
 */
export const NotificationChoicesCopy = localized({
  sectionKinds: 'What notifies you',
  choiceSound: 'Sound',
  choiceSilent: 'Silent',
  choiceOff: 'Off',
  approvals: 'Approvals',
  approvalsDetail:
    'An agent needs your permission to run a command or edit a file. Approvals also stay visible in widgets and Live Activity.',
  questions: 'Questions',
  questionsDetail: 'An agent asked you a question.',
  workerQuestions: 'Include worker questions',
  workerQuestionsDetail:
    'Also notify right away when a coordinator’s worker asks its built-in question tool, before the 1-minute handoff to your coordinator’s Inbox.',
  waiting: 'Waiting',
  waitingDetail: 'An agent is waiting for your reply (not an approval or a question).',
  finished: 'Finished',
  finishedDetail:
    'A session you talk to finished its turn. A coordinator notifies once none of its workers is still working.',
  errors: 'Errors',
  errorsDetail: 'A session stopped on an error, is stuck, or is out of usage on every account.',
  threadReports: 'Workers',
  threadReportsDetail:
    'A coordinator’s worker finished, asked its coordinator a question, stopped moving or hit an error. Its coordinator is told first, so this is Off unless you want them too. Approvals use Approvals; any worker question sent to your coordinator’s Inbox (including one still waiting after a minute) uses Questions.',
  kindsCaption:
    'Turned-off kinds stay quiet even when an agent waits; check widgets, Live Activity, or the bell. Silent shows a notice without sound. Security notices never turn off and follow Approvals’ sound; an older Ghostex on a computer can still play a sound for them. Nothing notifies for a session open on screen, or for an agent starting or working.',
  pushCaption:
    'A computer that accepted this iPhone for push follows these choices too, also while Ghostex is closed. An older Ghostex on a computer can still push a kind set to Silent or Off, with sound. iOS decides when a push arrives, and one can come late or not at all.',
  quietHours:
    'For quiet hours, use an iOS Focus (iOS Settings › Focus): it holds Ghostex’s notifications until it ends.',
  olderComputerTitle: (names: readonly string[]) =>
    names.length === 1
      ? `${names[0]} needs a Ghostex update`
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} need a Ghostex update`,
  olderComputerDetail: (names: readonly string[], effective: string) =>
    names.length === 1
      ? `Until Ghostex on ${names[0]} is updated, it bundles Approvals, Questions, and Waiting under one choice (currently ${effective}).`
      : `Until Ghostex on ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} is updated, they bundle Approvals, Questions, and Waiting under one choice (currently ${effective}).`,
  test: 'Send a test notification',
  testWithSound: 'With sound',
  testSilent: 'Silent',
  testSent: 'Sent. Leave Ghostex or lock the phone: it shows in 5 seconds.',
  testFailedTitle: 'Test notification not sent',
  testFailed: 'iOS did not take the test notification. Check iOS Settings › Apps › Ghostex › Notifications.',
  testTitle: 'Ghostex',
  testBody: 'Test notification',
} as const);

/**
 * Settings › Live Activity (approved mockup). The activity's own words (working,
 * waiting, has a question, finished, "+N more", "Updated <time>") are drawn by the widget extension
 * (modules/ghostex-live-activity/ios/Extension); the preview here repeats them.
 */
export const LiveActivityCopy = localized({
  /** The page's row on the Settings home and its title (`src/screens/settings/pages.ts`). */
  pageTitle: 'Live Activity',
  pageDescription: 'Agents on the Lock Screen and in the Dynamic Island.',
  toggle: 'Show Live Activity',
  onCaption:
    'Shows working and waiting agents on the Lock Screen and in the Dynamic Island. It starts when an agent starts working and ends 15 minutes after the last one stops.',
  // The design also says "or briefly in the background": that needs silent pushes, which this build
  // does not have, so it claims only what it does (updates while the app is open).
  freshnessCaption: 'Ghostex updates it while the app is open. Later it can show an older state and then says so.',
  lockedUpdatesToggle: 'Keep it updated while locked',
  lockedUpdatesCaption:
    'New. While your phone is locked, one of your computers keeps this Live Activity up to date through Ghostex’s push service, for itself and the computers connected to it. Off, it updates only while Ghostex is open, as before.',
  offCaption: 'Off. Ghostex ends the current Live Activity and starts no new one.',
  sessionNamesToggle: 'Show session names',
  sessionNamesCaption:
    'Rows show the session’s name, as in the Sessions list, instead of the agent’s; the icon still tells which agent it is. This also applies to the Home Screen widgets. Anyone who sees your Lock Screen can read the names.',
  /**
   * The Live Activity starts only when every computer with agents sends their start times and whether
   * they finished or wait. One update card per computer that is too old for it.
   */
  needsUpdate: (name: string) =>
    `Ghostex on ${name} is too old for the Live Activity, so none starts until it is updated.`,
  previewTitle: 'Preview',
  previewLabel:
    'Preview of the Live Activity: 1 working, 2 waiting, one more agent. Claude Code in ghostex-mobile has a question, Codex in homeserver is waiting, Codex in ghostex-mobile is working, omp in Ghostex finished.',
  /** The same preview while "Show session names" is on: each row's session, and the agent its mark shows. */
  previewLabelWithSessionNames:
    'Preview of the Live Activity: 1 working, 2 waiting, one more agent. Widget refresh, Claude Code, in ghostex-mobile has a question. Backup script, Codex, in homeserver is waiting. Release notes, Codex, in ghostex-mobile is working. Sidebar search, omp, in Ghostex finished.',
  more: (count: number) => `+${count} more`,
  /**
   * Sample rows of the preview: agent, its artwork, session name, project, state and time, as the design's Lock
   * Screen. A row leads with `session` and the agent's mark while "Show session names" is on, else with `agent`.
   */
  previewRows: [
    {
      agent: 'Claude Code',
      icon: 'claude',
      session: 'Widget refresh',
      project: 'ghostex-mobile',
      state: 'question',
      time: '4m',
    },
    { agent: 'Codex', icon: 'codex', session: 'Backup script', project: 'homeserver', state: 'waiting', time: '1m' },
    {
      agent: 'Codex',
      icon: 'codex',
      session: 'Release notes',
      project: 'ghostex-mobile',
      state: 'working',
      time: '12m',
    },
    { agent: 'omp', icon: 'omp', session: 'Sidebar search', project: 'Ghostex', state: 'finished', time: '18m' },
  ],
} as const);

/** Settings › Licences: the third-party notices bundled with the app (THIRD_PARTY_NOTICES.md). */
export const LicencesCopy = localized({
  pageTitle: 'Licences',
  pageDescription: 'Open-source software in this app.',
  searchPlaceholder: 'Search licences',
  clearSearch: 'Clear search',
  componentCount: (count: number) => (count === 1 ? '1 component' : `${count} components`),
  noMatches: 'No component matches that search.',
  loading: 'Reading the licence notices…',
  loadFailed: "Couldn't open the licences",
  loadFailedDetail: 'They come with the app. Try again, or restart Ghostex.',
  details: 'Details',
  retry: 'Try again',
  missingEntry: 'This component is not in the licence notices of this version.',
  entryLine: (version: string, licence: string | undefined) =>
    licence === undefined ? version : `${version} · ${licence}`,
} as const);

/**
 * Approvals (GitHub #495): what an agent asked a computer to do that only its owner may allow,
 * approved here with Face ID, the fingerprint or the screen lock.
 */
/**
 * GitHub #495, 11.1.0: pairing this phone with a computer it signs in to over SSH (Tailscale, the
 * local network), with a PIN both show (`machines/sshPairing.ts`).
 */
/*
CDXC:RemotePairing 2026-11-09 WHY:
User (Android, 11.2.1, two tall "Pair this phone with madda@100.77.81.4" / "Pair this phone with W"
cards): "i don't understand as a user what the heck I need to do here". The card now says it
plainly: this phone isn't approved on that computer yet; Ghostex on the computer (named as the
person named it, or as the computer names itself, not by its address) shows "Is this your phone?"
with the same words, and Approve is the step; reading works meanwhile and replying, Stop and typing
wait. Several computers share one compact card. The computer's notice carries the same title
(apps/desktop/src/app/owner_security/ui.rs `approval_title`).
*/
export const SshPairingCopy = localized({
  theComputer: 'the computer',
  approveTitle: (computer: string) => `Approve this phone on ${computer}`,
  approveTitleMany: (count: number) => `Approve this phone on ${plural(count, 'computer', 'computers')}`,
  pendingSteps: (computer: string) =>
    `This phone isn't approved on ${computer} yet. Ghostex on ${computer} shows “Is this your phone?” with this PIN. If it matches, choose Approve there.`,
  pendingStepsEasyConnect: (computer: string) =>
    `Ghostex on ${computer} shows “Is this your phone?” with this PIN. If it matches, choose Approve there, and this phone also reaches ${computer} through Easy Connect when Tailscale can't.`,
  pendingStepsMany:
    "This phone isn't approved on these computers yet. Ghostex on each one shows “Is this your phone?” with the PIN next to its name. If it matches, choose Approve there.",
  lapsedSteps: (computer: string) =>
    `This phone isn't approved on ${computer} yet, and nobody approved its last request in time. Tap Ask again, then approve it in Ghostex on ${computer}.`,
  lapsedRow: 'Not approved in time',
  meanwhile: 'Until then you can read everything here. Replying, Stop and typing wait for approval on the computer.',
  hideHint: (computer: string) => `Hide puts this away. To see it again, open Devices and tap ${computer}.`,
  hideHintMany: 'Hide puts this away. To see it again, open Devices and tap the computer.',
  pairedTitle: (computer: string) => `Paired with ${computer}`,
  pairedRow: 'Paired',
  pairedBody: 'Replying, Stop and typing from this phone go through now.',
  deniedTitle: (computer: string) => `${computer} didn't approve this phone`,
  deniedRow: 'Not approved',
  deniedBody: 'Replying, Stop and typing from this phone still wait for approval there each time.',
  failedTitle: "Couldn't ask to pair this phone",
  askAgain: 'Ask again',
  hide: 'Hide',
  mismatch: 'The computer showed a different PIN from this phone, so pairing stopped. Try again.',
  actionDenied: (computer: string) => `You denied this on ${computer}.`,
  actionLapsed: (computer: string) =>
    `This wasn't approved on ${computer} in time. Approve this phone on ${computer} once and it won't have to be.`,
  /** The computer's page under Devices, while this phone isn't approved there. */
  rowLabel: 'Approve this phone',
  rowDetail: (computer: string) =>
    `Not approved on ${computer} yet. Replying, Stop and typing wait for approval there.`,
  rowShow: 'Show',
} as const);

/** Import from computer (src/screens/ImportChatsScreen.tsx): the computer's Import Chats, run from the phone. */
export const ImportChatsCopy = localized({
  menuLabel: 'Import from computer',
  title: 'Import from computer',
  chatsOn: (computer: string) => `Chats on ${computer}`,
  chats: (count: number) => (count === 1 ? '1 chat' : `${count} chats`),
  defaults: 'From the last 30 days, in folders that still exist. Chats already in Ghostex are left out.',
  importButton: (count: number) => (count === 1 ? 'Import 1 chat' : `Import ${count} chats`),
  cloudNote: "Claude desktop cloud sessions live only on Anthropic's servers, so only local Code sessions are listed.",
  looking: 'Looking for chats...',
  nothingNew: 'No new chats from the last 30 days to import.',
  importing: (done: number, total: number) => `Importing ${done} of ${total}...`,
  keepsGoing: (computer: string) => `You can leave this screen; the import keeps going on ${computer}.`,
  done: (count: number) => `Done: ${count} imported`,
  failed: (count: number) => (count === 1 ? "1 couldn't be imported" : `${count} couldn't be imported`),
  doneBody: "They're in your sessions list, under their projects.",
  showSessions: 'Show sessions',
  tooOldTitle: (computer: string) => `Update Ghostex on ${computer}`,
  tooOldBody: 'Its Ghostex is too old to import chats from here.',
  nothingNewTitle: 'Nothing new to import',
  offTitle: 'Read chats from outside Ghostex is off',
  off: "So Ghostex doesn't read Claude Code, the Claude desktop app or T3 Code. Turn it on to import their chats.",
  turnOn: 'Turn it on',
  turnOnFailed: (reason: string) => `It couldn't be turned on: ${reason}`,
  offThere: (computer: string) =>
    `So Ghostex doesn't read Claude Code, the Claude desktop app or T3 Code. Turn it on in Settings > Accounts on ${computer} to import their chats.`,
  errorTitle: "Couldn't list the chats",
  startErrorTitle: "Couldn't import the chats",
  stoppedTitle: "The import didn't finish",
  stoppedBody: (count: number) =>
    count === 1 ? `1 chat was imported before it stopped.` : `${count} chats were imported before it stopped.`,
  noAnswer: 'The computer sent back nothing to read.',
  noComputer: 'This computer is no longer in your list.',
  tryAgain: 'Try again',
} as const);

export const ApprovalsCopy = localized({
  title: (computer: string) => `Approvals on ${computer}`,
  open: 'Approvals',
  emptyTitle: 'Nothing to approve',
  emptyDetail: 'Nothing is waiting for your approval.',
  refresh: 'Refresh',
  tryAgain: 'Try again',
  askedBy: (label: string) => `Asked by ${label}`,
  approve: 'Approve',
  deny: 'Deny',
  waitingForComputer: (computer: string) =>
    `First approve "Add this phone to ${computer}?" in Ghostex on ${computer}, then try again.`,
  loadFailed: 'Could not read the requests',
  notApproved: 'Not approved',
  couldNotDeny: 'Could not deny it',
  updateAppTitle: 'Update the Ghostex app',
  updateAppDetail: 'This version of the app can’t approve requests. Update it, then come back.',
  checkForAppUpdates: 'Check for app updates',
  /** The computer's "Require … to approve" switch (its Settings > Permissions), on a computer that approves plainly. */
  requirePresence: (ios: boolean) => (ios ? 'Require Face ID to approve' : 'Require your fingerprint to approve'),
  requirePresenceFailed: 'Could not change it',
} as const);

/** The live card for a computer's approval request (`components/security/ApprovalAlerts.tsx`). */
export const ApprovalAlertCopy = localized({
  title: (computer: string) => `${computer} asks for your approval`,
  aComputer: 'A computer',
  more: (count: number) => (count === 1 ? 'One more is waiting.' : `${count} more are waiting.`),
  hide: 'Hide',
  open: 'Open',
} as const);

/** Connect two of this phone's computers to each other (`machines/linkComputers.ts`). */
export const LinkComputersCopy = localized({
  sectionLabel: 'Connect to another computer',
  /** The list page with no other computer left on this phone (one was removed while it was open). */
  empty: 'No other computer yet',
  emptyDetail: (name: string) => `Add another computer to this phone to connect ${name} to it.`,
  addComputer: 'Add a computer',
  confirmTitle: (first: string, second: string) => `Connect ${first} and ${second}?`,
  confirmBody: (first: string, second: string) =>
    `Each will be able to open the other's chats and terminals. You may be asked to approve on this phone. Remove either one any time in Settings > Devices on ${first} or ${second}.`,
  confirmLabel: 'Connect both ways',
  connectOneWay: 'Connect one way',
  returnOnlyLabel: 'Add return only',
  starting: 'Starting…',
  asking: (added: string, to: string) => `Asking ${to} to add ${added}…`,
  approving: (_added: string, to: string) =>
    `Letting ${to} in from this phone. If it asks for your fingerprint, confirm it here.`,
  waitingThere: (added: string) => `Waiting for your approval on ${added}. Open Ghostex there and press Approve.`,
  adding: (added: string, to: string) => `Approved. ${to} is adding ${added}…`,
  reaching: (added: string) => `Reconnecting this phone to ${added}…`,
  stop: 'Stop',
  tryAgain: 'Try again',
  busyElsewhere: (first: string, second: string) => `You can connect this one once ${first} and ${second} are finished.`,
  oneWay: (opener: string, opened: string) => `${opener} can open ${opened}, but not the other way round.`,
  finish: (opener: string, opened: string) => `Let ${opener} open ${opened} too`,
  done: 'Connected both ways.',
  doneAsked: (name: string, on: string) =>
    t('Connected both ways. To let all your computers use {name}, press Approve in Ghostex on {on}.')
      .replace('{name}', () => name)
      .replace('{on}', () => on),
  isItself: (other: string, computer: string) => `${other} is ${computer} itself, saved twice on this phone.`,
  isDouble: (other: string) => `The same computer as ${other}, saved twice on this phone.`,
  undo: 'Undo',
  undoTitle: (opener: string, opened: string) => `Stop ${opener} opening ${opened}?`,
  undoBody: (opener: string, opened: string) => `${opened} will no longer let ${opener} in.`,
  undone: (off: string, on: string) => `${off} no longer lets ${on} in. Remove ${off} from Settings > Devices on ${on} too.`,
});

/** Automations screen (GitHub #708): viewing, pausing/resuming and running scheduled automations. */
export const AutomationsCopy = localized({
  title: 'Automations',
  menuLabel: 'Automations',
  refresh: 'Refresh automations',
  tabsLabel: 'Automation views',
  tabAutomations: 'Automations',
  tabRuns: 'Runs',
  tabTriage: 'Triage',
  tabReminders: 'Reminders',
  emptyRemindersTitle: 'No reminders',
  emptyRemindersBody: 'Agents set reminders for themselves; each one shows here until it fires.',
  reminderCancel: 'Cancel',
  reminderCancelFailed: "Couldn't cancel the reminder.",
  reminderCancelFor: (message: string) => t('Cancel reminder: {message}').replace('{message}', () => message),
  reminderSetBy: (chat: string) =>
    chat.length > 0 ? t('Set by {chat}').replace('{chat}', () => chat) : t('Set by an agent'),
  reminderStatus: (status: string, when: string) => {
    switch (status) {
      case 'pending':
        return t('Fires {when}').replace('{when}', () => when);
      case 'sent':
        return t('Sent {when}').replace('{when}', () => when);
      case 'cancelled':
        return t('Cancelled {when}').replace('{when}', () => when);
      default:
        return t("Didn't arrive: that chat could not be reached");
    }
  },
  allProjects: 'All projects',
  pickComputer: 'Choose a computer',
  pickComputerSubtitle: 'Each computer runs its own scheduled automations.',
  pickProject: 'Choose a project',
  noComputer: 'No computer',
  noComputerBody: 'Connect a computer to view its scheduled automations.',
  loading: (computer: string) => `Loading automations from ${computer}…`,
  unreachableTitle: (computer: string) => `Can't reach ${computer}`,
  loadFailedTitle: 'Could not load automations',
  tryAgain: 'Try again',
  refreshList: 'Refresh',
  switchComputer: 'Switch computer',
  active: 'Active',
  paused: 'Paused',
  pause: 'Pause',
  resume: 'Resume',
  runNow: 'Run now',
  pauseLabel: (name: string) => `Pause ${name}`,
  resumeLabel: (name: string) => `Resume ${name}`,
  unread: 'Unread',
  unreadCount: (count: number) => `${count} unread`,
  viewUnreadFor: (count: number, name: string) => `View ${plural(count, 'unread run', 'unread runs')} for ${name}`,
  unreadRunsFilter: (name: string) => `Unread · ${name}`,
  showAllRuns: 'Show all',
  emptyFilteredUnreadTitle: 'All caught up',
  emptyFilteredUnreadBody: (name: string) => `No unread runs left for ${name}.`,
  markAllRead: 'Mark all read',
  nextLabel: (next: string) => `Next: ${next}`,
  noRunsYetShort: 'No runs yet',
  automationCount: (count: number) => (count === 1 ? '1 automation' : `${count} automations`),
  emptyAutomationsTitle: 'No automations yet',
  emptyAutomationsBody: (scope: string) =>
    scope === 'All projects'
      ? 'An automation runs an agent on a schedule, or when something happens.'
      : `No scheduled automations in ${scope}.`,
  emptyRunsTitle: 'No runs yet',
  emptyRunsBody: 'Runs appear here when automations run on their schedule or when you tap Run now.',
  emptyTriageTitle: 'Nothing needs triage',
  emptyTriageBody: 'When a run reports findings or needs attention, it appears here for review.',
  promptLabel: 'Prompt',
  detailsLabel: 'Details',
  resultLabel: 'Result',
  recentRunsLabel: 'Recent runs',
  noRunsForAutomation: 'No runs yet.',
  projectLabel: 'Project',
  scheduleLabel: 'Schedule',
  nextRunLabel: 'Next run',
  triggerLabel: 'Trigger',
  statusLabel: 'Status',
  listening: 'Listening',
  agentLabel: 'Agent',
  modelLabel: 'Model',
  modeLabel: 'Mode',
  reportToLabel: 'Report to',
  setupLabel: 'Setup',
  threadLabel: 'Thread',
  startedLabel: 'Started',
  completedLabel: 'Completed',
  stillRunning: 'Still running',
  sessionLabel: 'Session',
  branchLabel: 'Branch',
  worktreeLabel: 'Worktree',
  openSession: 'Open session',
  openSessionShort: 'Open',
  openSessionFor: (name: string) => `Open ${name} run`,
  markRead: 'Mark read',
  archive: 'Archive',
  copyValue: (label: string) => `Copy ${label}`,
  updateFailed: 'Could not update automation.',
  runNowFailed: 'Could not run automation.',
  markReadFailed: 'Could not mark run read.',
  archiveFailed: 'Could not archive run.',
  settingsSearchBreadcrumb: 'Menu › More › Automations',
  settingsSearchDescription: 'Create, edit, pause and run each computer’s scheduled automations, and see their runs and triage.',
} as const);

/**
 * What a computer says when its screen could not be shown (the main repo's packages/gx-protocol/src/
 * remote_screen_words.rs, the same sentences). It sends them in English; they are listed here so they are translated,
 * and remoteScreen/problemReport.ts looks the arriving sentence up.
 */
export const RemoteScreenProblemWords: readonly string[] = [
  'Picture format not supported',
  "That computer's desktop hands over its screen in a picture format Ghostex can't read. Copy the report to send it to us, or give it to your agent.",
  "The screen didn't open",
  'Screen sharing on that computer failed to start. Try again, or copy the report to send it to us or give it to your agent.',
  'The screen stopped',
  'Screen sharing on that computer ended unexpectedly. Open the screen again, or copy the report to send it to us or give it to your agent.',
  'No desktop to share',
  "Ghostex can't find a signed-in desktop on that computer. Sign in to its desktop, quit Ghostex there and open it again, then try again.",
  'PipeWire is missing',
  'Screen sharing on Linux needs PipeWire and the desktop portal. Install pipewire and xdg-desktop-portal with the portal for its desktop on that computer, sign out and back in, then try again.',
  "Screen sharing wasn't allowed",
  'The desktop on that computer refused or closed its screen sharing dialog. Someone there needs to allow it when it appears. If no dialog appears, install the desktop portal for its desktop, sign out and back in, then try again.',
  'You can watch but not control',
  'Ghostex could not take over the mouse and keyboard on that computer. Copy the fix steps and give them to your agent.',
  "Screen sharing isn't included",
  'The Ghostex on that computer has no screen sharing. Update Ghostex there and try again.',
];

/** The remote screen viewer (CDXC:RemoteScreen 2026-11-26 in remoteScreen/api.ts). */
export const RemoteScreenCopy = localized({
  close: 'Close',
  opening: 'Opening…',
  /** The monitor button in a chat's pill strip, read out (it shows no words). */
  controlScreen: (computer: string) => `Control ${computer} screen`,
  starting: (computer: string) => (computer === '' ? 'Opening the screen…' : `Opening ${computer}'s screen…`),
  /** While the computer's ask-once prompt holds the start (`/api/remoteScreenStart` waits up to 60 s). */
  waitingTitle: 'Waiting for approval',
  waitingBody: (computer: string) =>
    computer === ''
      ? 'Allow this phone on the computer to see its screen.'
      : `Allow this phone on ${computer} to see its screen.`,
  declinedTitle: 'Remote screen declined',
  declinedBody: (computer: string) => `${computer === '' ? 'The computer' : computer} said no.`,
  timeoutTitle: (computer: string) => (computer === '' ? 'No answer from the computer' : `No answer from ${computer}`),
  timeoutBody: 'Nobody allowed it in time.',
  failedTitle: (computer: string) =>
    computer === '' ? "Couldn't open the screen" : `Couldn't open ${computer}'s screen`,
  failedBody: (code: string, message: string, computer: string) => {
    const there = computer === '' ? 'the computer' : computer;
    switch (code) {
      case 'remoteScreenOff':
        return `Remote screen is off on ${there}.`;
      case 'remoteScreenDisplayUnavailable':
        return message !== '' ? message : `The display on ${there} is asleep. Wake it or open the lid, then try again.`;
      case 'remoteScreenHelperMissing':
        return `Ghostex on ${there} has no screen helper yet.`;
      case 'forbidden':
        return `This phone isn't allowed to open ${there}'s screen.`;
      case 'unreachable':
        return `Can't reach ${there} right now.`;
      case 'pageFailed':
        return 'The screen stopped loading. The connection to the computer may have dropped.';
      default:
        return message === '' ? 'Something went wrong starting the screen.' : message;
    }
  },
  tryAgain: 'Try again',
  /** Copies the computer's fix steps and details, for an agent on that computer or a bug report. */
  copyFixSteps: 'Copy fix steps',
  /** On the card of a screen that failed or stopped: the computer's report, for a bug report or an agent. */
  copyReport: 'Copy report',
  /** Under Open screen while that Mac hasn't allowed GhostexScreen yet. */
  permissionHint: (computer: string, missing: string, canSee: boolean) =>
    `${computer} still needs ${missing} turned on for GhostexScreen, in System Settings > Privacy & Security on ${computer}. Until then ${canSee ? 'you can see it but not control it' : "you can't see its screen"}.`,
  copied: 'Copied',
  /** Hides the "watch but not control" notice over an open screen. */
  hide: 'Hide',
  /** Over the viewer while the computer's lock screen is up; it goes by itself on unlock. */
  lockedTitle: 'This computer is locked',
  lockedBody: 'Unlock it to keep viewing. The screen comes back on its own.',
  /** The top bar's display picker, only with two or more displays. */
  displays: 'Displays',
  displayLabel: (name: string, index: number) => (name.trim() === '' ? `Display ${index + 1}` : name),
  displaySwitchFailed: "Couldn't switch displays. Try again.",
  /** Brief Android toast on the first bare Back press while a stream is live. */
  pressBackAgainToClose: 'Press Back again to close',
  /** Fallback label when a computer has no name. */
  computerFallback: 'computer',
  computerFallbackTitle: 'Computer',
  /** Viewer chrome: header, bottom bar, rails and status readouts. */
  back: 'Back',
  cancel: 'Cancel',
  done: 'Done',
  gotIt: 'Got it',
  fit: 'Fit',
  soundOn: 'Turn sound on',
  soundOff: 'Turn sound off',
  notConnected: 'Not connected',
  delayMs: (ms: number) => `${ms} ms`,
  percent: (value: number) => `${value}%`,
  releasedMouseButton: 'Let go of the mouse button',
  releasedHeldKeys: 'Let go of the held keys',
  bar: {
    trackpad: 'Trackpad',
    touch: 'Touch',
    keyboard: 'Keyboard',
    voice: 'Voice',
    controls: 'Controls',
  },
  trackpad: {
    hintMove: 'Slide to move the pointer',
    hintClick: 'Tap to click',
    dragHeldTitle: 'The mouse button is held',
    dragHeldHint: 'Slide to drag, then tap Release',
    rightClick: 'Right-click',
    rightShort: 'Right',
    drag: 'Drag',
    release: 'Release',
    scrollStripLabel: 'Scroll strip',
  },
  touch: {
    hintTop: 'Tap to click · Hold for right-click',
    hintBottom: 'Pinch to zoom',
  },
  /** The computer shows its screen but takes no clicks or keys (`hello.readOnly`): a Mac without the permission. */
  cannotControl: {
    short: "Can't control",
    title: (computer: string) => `Can't control ${computer === '' ? 'this computer' : computer}`,
    body: (computer: string) =>
      `You can see its screen, but not click or type. On ${computer === '' ? 'the computer' : computer}, open Settings › Devices › Remote screen and finish the setup.`,
  },
  guide: {
    title: 'How to move around',
    note: 'Only a pinch zooms. The keyboard has its own button.',
    trackpadRows: [
      { icon: 'hand-move', what: 'Move the pointer', how: 'Slide' },
      { icon: 'hand-click', what: 'Click', how: 'Tap' },
      { icon: 'hand-two-fingers', what: 'Right-click', how: 'Hold, or tap two fingers' },
      { icon: 'arrows-move-vertical', what: 'Scroll', how: 'Slide two fingers' },
      { icon: 'hand-grab', what: 'Drag', how: 'Double-tap and slide' },
      { icon: 'zoom-in', what: 'Zoom the picture', how: 'Pinch' },
    ],
    touchRows: [
      { icon: 'hand-click', what: 'Click', how: 'Tap the spot' },
      { icon: 'hand-two-fingers', what: 'Right-click', how: 'Hold, or tap two fingers' },
      { icon: 'hand-grab', what: 'Drag', how: 'Slide' },
      { icon: 'arrows-move-vertical', what: 'Scroll', how: 'Slide two fingers' },
      { icon: 'zoom-in', what: 'Zoom the picture', how: 'Pinch' },
      { icon: 'arrows-move', what: 'Move a zoomed picture', how: 'Slide two fingers' },
    ],
  },
  controls: {
    title: 'Controls',
    switchApp: 'Switch app',
    switchWindow: 'Switch window',
    spotlight: 'Spotlight',
    startMenu: 'Start menu',
    superKey: 'Super',
    missionControl: 'Mission Control',
    showDesktop: 'Show desktop',
    screenshot: 'Screenshot',
    files: 'Files',
    clipboard: 'Clipboard',
    closeQuitOrLock: 'Close, quit or lock',
    quitOrLockShort: 'Quit or lock',
    sessionSettings: 'Screen settings',
    settingsShort: 'Settings',
    gestures: 'Gestures',
  },
  actions: {
    title: 'Close, quit or lock',
    closeWindowRow: 'Close the window…',
    quitAppRow: (app: string) => (app === '' ? 'Quit the app…' : `Quit ${app}…`),
    forceQuitRow: 'Force quit…',
    taskManagerRow: 'Task Manager',
    lockComputerRow: (computer: string) => `Lock ${computer === '' ? 'the computer' : computer}…`,
    lockAndEndRow: 'Lock and end…',
    footerNote: 'Close, quit and lock ask first.',
  },
  screenshot: {
    title: 'Screenshot',
    dimensions: (w: number, h: number) => `${w} × ${h}`,
    saveToPhotos: 'Save to Photos',
    savedToPhotos: 'Saved to Photos',
    share: 'Share',
    copy: 'Copy',
    copied: 'Copied',
    failed: "Couldn't take the screenshot. Try again.",
    copyFailed: "Couldn't copy the screenshot.",
  },
  settings: {
    title: 'Screen settings',
    qualityHeading: 'Picture while things move',
    sharp: 'Sharp',
    balanced: 'Balanced',
    smooth: 'Smooth',
    qualityDetail: (quality: 'sharp' | 'balanced' | 'smooth') => {
      switch (quality) {
        case 'sharp':
          return 'Readable text, up to 15 frames a second.';
        case 'smooth':
          return 'Up to 60 frames a second, text can blur.';
        default:
          return 'Up to 60 frames a second, 30 on a slow connection.';
      }
    },
    qualityLive: (fps: number | null, delayMs: number | null) => {
      if (fps !== null && delayMs !== null) return ` Now: ${fps} frames, ${delayMs} ms.`;
      if (fps !== null) return ` Now: ${fps} frames.`;
      if (delayMs !== null) return ` Now: ${delayMs} ms.`;
      return '';
    },
    qualityChangeFailed: "Couldn't change the picture on this computer.",
    saveDataTitle: 'Save data',
    saveDataDetail: 'A smaller picture, for mobile internet',
    pointerHeading: 'Pointer',
    speedLabel: 'Speed',
    followPointerLabel: 'Follow the pointer when zoomed',
    reverseMouseTitle: 'Reverse mouse scrolling',
    reverseMouseDetail: 'Flips the wheel of a mouse connected to this phone.',
    reverseTrackpadTitle: 'Reverse trackpad scrolling',
    reverseTrackpadDetail: 'Flips scrolling on a trackpad connected to this phone. Two fingers on the screen stay as they are.',
    whenEndHeading: 'When I close the screen',
    lockComputerLabel: (computer: string) => `Lock ${computer === '' ? 'the computer' : computer}`,
    lockSetOnComputer: (computer: string) => `Set on ${computer === '' ? 'the computer' : computer}`,
    allowedHeading: (computer: string) => `Allowed on ${computer === '' ? 'this computer' : computer}`,
    allowedClipboard: 'Clipboard',
    allowedMic: 'Phone microphone',
    statusOn: 'On',
    statusOff: 'Off',
    statusReady: 'Ready',
    statusNotSetUp: 'Not set up',
    allowedFootnote: 'Change these there: Settings › Devices › Remote screen.',
  },
  /** Files sheet (`src/remoteScreen/FilesSheet.tsx`). */
  filesHome: 'Home',
  filesBack: 'Back',
  filesSendFiles: 'Send files',
  filesOpening: 'Opening…',
  filesEmpty: 'This folder is empty.',
  filesDownloadAsZip: 'Download as a zip',
  filesDownloadAsZipBody: 'Download this folder as a zip file to this phone.',
  filesSendTo: (folder: string) => `Send to ${folder}`,
  filesSendSubtitle: (computer: string) =>
    `On ${computer === '' ? 'the computer' : computer}. You can pick several at once.`,
  filesSourcePhotos: 'Photos and videos',
  filesSourceCamera: 'Camera',
  filesSourceFiles: 'Files',
  filesTransferSent: 'Sent',
  filesTransferOpen: 'Open',
  filesTransferStop: 'Stop',
  filesTransferRetry: 'Try again',
  filesCameraDeniedTitle: 'Camera is off',
  filesCameraDeniedBody: 'Allow camera access for Ghostex in Settings to take a photo or video.',
  filesOpenFailedTitle: "Couldn't open this file",
  filesCancel: 'Cancel',
  filesPictureSaveToPhotos: 'Save to Photos',
  filesPictureSaved: 'Saved',
  filesPictureShare: 'Share',
  filesPictureCopy: 'Copy',
  filesPictureCopied: 'Copied',
  filesPictureClose: 'Close',
  /** Two-way Clipboard sheet (`src/remoteScreen/ClipboardSheet.tsx`). */
  clipboardTitle: 'Clipboard',
  clipboardDirectionLabel: 'Clipboard direction',
  clipboardTabSend: 'Send',
  clipboardTabCopy: 'Copy',
  clipboardOnThisPhone: 'On this phone',
  clipboardOnComputer: (computer: string) => `On ${computer === '' ? 'the computer' : computer}`,
  clipboardSendCaption: (count: number) =>
    `${plural(count, 'character', 'characters')}. It stays on the phone until you send it.`,
  clipboardCopyCaption: (count: number) =>
    `${plural(count, 'character', 'characters')}. This phone keeps it once you tap Copy.`,
  clipboardSendButton: (computer: string) => `Send to ${computer === '' ? 'the computer' : computer}`,
  clipboardSending: 'Sending…',
  clipboardCopyButton: 'Copy to this phone',
  clipboardSentTitle: (computer: string) => `On ${computer === '' ? "the computer's" : `${computer}'s`} clipboard`,
  clipboardCopiedTitle: "On this phone's clipboard",
  clipboardReceiptDetail: (count: number) => `${plural(count, 'character', 'characters')}, just now`,
  clipboardPasteNow: 'Paste there now',
  clipboardDone: 'Done',
  clipboardOffTitle: (computer: string) => `Clipboard is off on ${computer === '' ? 'the computer' : computer}`,
  clipboardOffBody:
    'Turn on Clipboard there, in\nSettings › Devices › Remote screen.\nThis page opens by itself once it is on.',
  clipboardEmptyTitle: 'Nothing to send',
  clipboardEmptyBody: 'Copy some text on this phone first.',
  /** iOS asks before an app reads what was copied elsewhere, so the text shows only after a tap. */
  clipboardUnreadTitle: 'Text on this phone',
  clipboardUnreadBody: 'Your phone may ask before Ghostex can read it.',
  clipboardShowText: 'Show it',
  clipboardDeniedTitle: "Couldn't read the text",
  clipboardDeniedBody: 'Your phone did not let Ghostex paste. Try again and allow it.',
  clipboardNonTextTitle: 'Only text can be sent',
  clipboardNonTextBody: 'Use Files for pictures and files.',
  clipboardSendFailedTitle: "Couldn't send it",
  clipboardSendFailedBody: (computer: string) =>
    `${computer === '' ? 'The computer' : computer} didn't answer. Try again.`,
  clipboardSendStaleBody: (computer: string) =>
    `The picture from ${computer === '' ? 'the computer' : computer} is paused. Wait for a fresh picture, then try again.`,
  clipboardSendDisconnectedBody: (computer: string) =>
    `Not connected to ${computer === '' ? 'the computer' : computer}. Try again once the picture is back.`,
  clipboardLockedTitle: (computer: string) => `${computer === '' ? 'The computer' : computer} is locked`,
  clipboardLockedBody: 'Unlock it there to use the clipboard.',
  clipboardRemoteEmptyTitle: 'Nothing to copy',
  clipboardRemoteEmptyBody: (computer: string) =>
    `Copy some text on ${computer === '' ? 'the computer' : computer} first.`,
  clipboardRemoteNonTextTitle: 'Only text can be copied',
  clipboardRemoteFailedTitle: "Couldn't read it",
  clipboardChecking: (computer: string) => `Checking ${computer === '' ? 'the computer' : computer}…`,
  clipboardCheckAgain: 'Check again',
  clipboardOpenFiles: 'Open Files',
  /** Devices card action buttons. */
  openScreen: 'Open screen',
  setUpScreen: 'Set up screen',
  /** Computer page Setup card. */
  screenSectionLabel: 'Screen',
  setupCardTitle: (remaining: number, computer: string) => {
    const target = computer === '' ? 'this computer' : computer;
    switch (remaining) {
      case 1:
        return `One thing left on ${target}`;
      case 2:
        return `Two things left on ${target}`;
      case 3:
        return `Three things left on ${target}`;
      case 4:
        return `Four things left on ${target}`;
      default:
        return `${remaining} things left on ${target}`;
    }
  },
  setupCardSubtitle: (canSee: boolean, canControl: boolean) => {
    if (!canSee) return "Until then you can't see or control its screen.";
    if (!canControl) return 'Until then you can see it, but not click or type.';
    return 'Allow this phone the first time you open its screen.';
  },
  setupStepRemoteOn: 'Remote screen is on',
  setupStepRemoteOnDetail: 'Settings › Devices',
  setupStepScreenRecording: 'Screen & System Audio Recording (Screen Recording before macOS 15)',
  setupStepScreenRecordingDetail: 'System Settings › Privacy & Security',
  setupStepAccessibility: 'Accessibility (Device Control and Data Access on macOS 27)',
  setupStepAccessibilityDetail: 'Needed to click and type',
  setupStepPortal: 'Screen sharing allowed',
  setupStepPortalDetail: 'Asked the first time',
  setupStepPhoneAllowed: 'This phone is allowed',
  setupStepPhoneAllowedDetail: 'Asked the first time',
  copyTheSteps: 'Copy the steps',
  setupCardFooter: (total: number) =>
    total === 4
      ? 'This card goes away by itself when all four are done.'
      : total === 3
        ? 'This card goes away by itself when all three are done.'
        : 'This card goes away by itself when both are done.',
  /** Waiting for approval screen with live countdown and desktop ask-card replica. */
  waitingForComputer: (computer: string) => (computer === '' ? 'Waiting for the computer' : `Waiting for ${computer}`),
  waitingSecondsRemaining: (seconds: number) => `${seconds} seconds remaining`,
  /** Far from the computer nobody can press it, so it says who must and how to avoid it next time. */
  waitingPromptHint: (computer: string) =>
    computer === ''
      ? 'Someone at the computer has to press Allow once or Always allow on its screen. Always allow lets this phone open it from anywhere later.'
      : `Someone at ${computer} has to press Allow once or Always allow on its screen. Always allow lets this phone open ${computer} from anywhere later.`,
  /** The computer's own words (apps/desktop remote_screen_state.rs in the main repo). */
  askCardTitle: 'Allow screen control?',
  askCardBody: (phoneName: string) =>
    `${phoneName} wants to view and control this computer's screen. You can stop sharing at any time.`,
  askCardDecline: 'Decline',
  askCardAllowOnce: 'Allow once',
  askCardAlwaysAllow: 'Always allow',
  askAgain: 'Ask again',
  /** Stale picture and weak-link deck/header states. */
  pictureOld: (seconds: number) => `Picture is ${Math.max(1, Math.round(seconds))} s old`,
  staleAgeShort: (seconds: number) => `${Math.max(1, Math.round(seconds))} s old`,
  /** Only while a weak link costs the person frames and sharpness (`linkSimplifiesPicture`). */
  pictureSimplified: 'Slow link · picture simplified',
  pictureSimplifiedShort: 'Picture simplified',
  reconnecting: 'Reconnecting',
  staleWaitingTitle: 'Waiting for a fresh picture',
  staleWaitingBody: 'Taps and keys are paused, so nothing lands in the wrong place.',
  useSmallerPicture: 'Use a smaller picture',
  /** Screens 5, 8–10, 11, 12, 13–14, 16 & 18 localized copy (defined in `src/copy/remoteScreen.ts`). */
  keyboard: RemoteScreenKeyboardCopy,
  security: RemoteScreenSecurityCopy,
  snapshot: RemoteScreenSnapshotCopy,
  filesErrors: RemoteScreenFilesErrorCopy,
} as const);
