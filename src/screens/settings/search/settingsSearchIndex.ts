/**
 * What Settings search finds on the phone: every Settings page, and the rows of each page with the words they show,
 * the place they land on (`SettingsSearchFocus`), and, where the desktop has the same setting, its desktop key
 * (`catalog`). A row with a desktop key is also found by the desktop's title, subtitle, choices and hidden search
 * words for it (desktopSettingsWords.generated.ts, from packages/settings-catalog), and both apps match words the same
 * way (fuzzyMatch.ts), so the two searches find the same things by the same words. Rows the desktop does not have are
 * found by the phone's own words.
 *
 * Run `node scripts/generate-settings-search-words.mjs` after adding or changing a `catalog` key here.
 *
 * Kept free of React Native components: the lists below are plain data.
 */

import { Platform } from 'react-native';

import {
  AutomationsCopy,
  CommandPadCopy,
  LicencesCopy,
  LiveActivityCopy,
  NotificationChoicesCopy,
  NotificationSoundsCopy,
  NotificationsCopy,
  SessionGroupsCopy,
} from '../../../copy';
import { CrashReportsSettingsCopy } from '../../../copy/crashReports';
import { ComputerPageCopy } from '../../../copy/machines';
import { MacPermissionsCopy } from '../../../copy/macPermissions';
import { CRASH_REPORTS_IN_SETTINGS } from '../../../feedback/crashReports';
import { SUGGESTED_PROMPTS_ON_PHONE } from '../../../chat/native/cards/suggestedPromptsOnPhone';
import { LIVE_ACTIVITY_SUPPORTED } from '../../../notifications/liveActivity';
import { LIVE_ACTIVITY_PUSH_SUPPORTED } from '../../../notifications/liveActivityPushStore';
import { AndroidNotificationsCopy } from '../../../copy/androidNotifications';
import { NOTIFICATIONS_SUPPORTED } from '../../../notifications/notificationCentre';
import { BUNDLED_SOUNDS } from '../../../notifications/sounds';
import { ANALYTICS_PURPOSE_COPY, ANALYTICS_TOGGLE_TITLE } from '../../../copy/privacy';
import type { SidebarOrganization } from '../../../settingsSync/sidebarOrganization';
import { WAITING_MUSIC_PIECES } from '../../../voice/waitingMusic';
import { NATIVE_MODE_AGENTS } from '../../../settings/nativeModeAgents';
import { SETTINGS_PAGES, type SettingsPageId } from '../pages';
import { TERMINAL_BUTTONS } from '../terminalButtons';
import { DESKTOP_SETTINGS_WORDS } from './desktopSettingsWords.generated';
import { anyMatches, SearchPattern, searchTrim } from './fuzzyMatch';
import type { SettingsSearchFocus, SettingsSearchTarget } from './settingsSearchFocus';

export type SettingsSearchEntry = {
  readonly page: SettingsPageId;
  /** The `SettingsSection` the row sits in; '' on a page without sections. */
  readonly section: string;
  /** The group the row shows under (its section header), for the result's breadcrumb. */
  readonly group?: string;
  /** The group's name before it was renamed: the row is still found by it. */
  readonly formerGroup?: string;
  /** The row's name in the result. */
  readonly title: string;
  readonly description?: string;
  /** What the page lands on: the row named `title` unless set; null lands on the top of `section`. */
  readonly anchor?: SettingsSearchTarget | null;
  /** The desktop's settings key for the same setting. */
  readonly catalog?: string;
  /** Other words the row is found by, as the desktop's `search_keywords`. */
  readonly keywords?: readonly string[];
  /** The row's choices, found like its title. */
  readonly options?: readonly string[];
  /**
   * A row the page shows only with the Unified sidebar. While the Project sidebar is chosen, the result says
   * `projectDescription` and the page lands on `standIn`, where the sidebar is chosen, then on the row once it shows.
   */
  readonly unifiedOnly?: { readonly projectDescription: string; readonly standIn: SettingsSearchTarget };
};

const header = (label: string): SettingsSearchTarget => ({ kind: 'header', label });
const row = (label: string): SettingsSearchTarget => ({ kind: 'row', label });

/** Settings › Advanced › Terminal's switches (AdvancedPage's `LEGACY_TERMINAL_TOGGLES`, by their labels). */
const ADVANCED_TERMINAL_SWITCHES: readonly string[] = [
  'Auto scroll',
  'Soft keyboard',
  'Hide keyboard on startup',
];

/** Notifications › Live Activity's rows. */
const LIVE_ACTIVITY_ENTRIES: readonly SettingsSearchEntry[] = [
  {
    page: 'notifications',
    section: '',
    group: LiveActivityCopy.pageTitle,
    title: LiveActivityCopy.toggle,
    description: 'Working and waiting agents on the Lock Screen and in the Dynamic Island.',
    keywords: ['lock screen', 'dynamic island'],
  },
  ...(LIVE_ACTIVITY_PUSH_SUPPORTED
    ? [
        {
          page: 'notifications',
          section: '',
          group: LiveActivityCopy.pageTitle,
          title: LiveActivityCopy.lockedUpdatesToggle,
          description: 'One of your computers keeps the Live Activity up to date while the phone is locked.',
        } as const,
      ]
    : []),
  {
    page: 'notifications',
    section: '',
    group: LiveActivityCopy.pageTitle,
    title: LiveActivityCopy.sessionNamesToggle,
    description: 'Rows show the session’s name instead of the agent’s, also in the Home Screen widgets.',
    keywords: ['widgets'],
  },
];

/** Every searchable row, by page in the Settings list's order. */
export const SETTINGS_SEARCH_ENTRIES: readonly SettingsSearchEntry[] = [
  // Themes (formerly Interface)
  {
    page: 'theme',
    section: 'settings:theme:ai',
    title: 'Design any theme with AI',
    description: 'Ghostex AI on your computer paints the artwork and sets the colours for a look you describe.',
    keywords: ['ai', 'design a theme', 'make a theme', 'new theme', 'generate theme', 'codex', 'gemini', 'ghostex ai'],
  },
  {
    page: 'theme',
    section: 'settings:theme:copy-computer',
    title: "Use a computer's look",
    description: "One tap copies your computer's colours to this phone; fonts and text size stay. Other computer… picks another.",
    keywords: ['interface', 'sync theme', 'copy theme', 'pc theme', 'mac theme', 'copy from a computer', 'match computer', 'same colours'],
  },
  {
    page: 'theme',
    section: 'settings:theme:gallery',
    title: 'Themes',
    description: 'Default, Moonwater, Polar, Glasshouse, Red Earth, Deep Current, Night Garden, Nocturne Canyon, Firefly Forest, Ember Forge, Synthwave, Inkstone, and Orchid Dusk.',
    keywords: ['interface', 'art', 'polar', 'polar night', 'moonwater', 'glasshouse', 'synthwave', 'firefly', 'ember', 'inkstone', 'orchid', 'looks', 'your themes', 'saved themes', 'save this look', 'community themes'],
  },
  {
    page: 'theme',
    section: 'settings:theme:artwork',
    title: 'Artwork',
    description: 'None or any of the 32 still theme artworks painted softly behind the sessions list and chat.',
    keywords: ['windowArt', 'artwork', 'art', 'backdrop', 'wallpaper', 'background', 'dimming', 'polar'],
  },
  {
    page: 'theme',
    section: 'settings:theme:artwork',
    title: 'Show artwork behind screens',
    description: 'Shows the active still artwork dimmed behind the sessions list and chat on this phone.',
    keywords: ['backdrop', 'art', 'wallpaper', 'header', 'show dimmed artwork'],
  },
  {
    page: 'theme',
    section: 'settings:theme:artwork',
    title: 'Artwork dimming',
    description: 'How dark the artwork is drawn behind the sessions list and chat.',
    catalog: 'windowArtDim',
  },
  {
    page: 'theme',
    section: 'settings:theme:appearance',
    title: 'Ghostex uses',
    description: 'Dark, Light, or Auto, which follows your phone’s light or dark mode.',
    catalog: 'sidebarTheme',
    options: ['Dark', 'Light', 'Auto'],
    keywords: ['appearance', 'dark mode', 'light mode', 'system', 'interface', 'dark setup', 'light setup'],
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Dark mode colour',
    description: 'The colour of the app in dark mode (the Dark setup).',
    anchor: header('Colours'),
    catalog: 'darkThemePreset',
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Light mode colour',
    description: 'The colour of the app in light mode (the Light setup).',
    anchor: header('Colours'),
    catalog: 'lightThemePreset',
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Custom tint',
    description: 'Any uncapped colour for the app, typed as hex, after picking the + square.',
    catalog: 'customSidebarTitlebarBackgroundTintColor',
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Colourfulness',
    description: 'How much of the colour shows in the sidebar and work area.',
    keywords: ['contrast', 'colorfulness'],
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Set the sidebar and work area separately',
    description: 'Off: one Colourfulness for both.',
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Sidebar colourfulness',
    anchor: row('Set the sidebar and work area separately'),
    catalog: 'themeSidebarContrast',
  },
  {
    page: 'theme',
    section: 'settings:theme:colours',
    group: 'Colours',
    title: 'Work area colourfulness',
    anchor: row('Set the sidebar and work area separately'),
    catalog: 'themeWorkAreaContrast',
  },
  {
    page: 'theme',
    section: 'settings:theme:fine-tune',
    title: 'Fine-tune colours',
    description: 'Accent, chat bubbles, cards, borders, text, links, and code block overrides.',
    keywords: ['themeRoles', 'accent', 'userMessage', 'chatBox', 'bubble', 'borders'],
  },
  {
    page: 'theme',
    section: 'settings:theme:chat-terminal',
    title: 'Chat theme',
    anchor: header('Chat theme'),
    description: 'Follow the app theme, or choose a separate appearance for chat.',
    catalog: 'sessionChatTheme',
  },
  {
    page: 'theme',
    section: 'settings:theme:chat-terminal',
    title: 'Terminal theme',
    anchor: header('Terminal theme'),
    description: 'Follow the app theme, or choose a separate appearance for terminals.',
    catalog: 'terminalColorScheme',
  },
  {
    page: 'theme',
    section: 'settings:theme:chat-terminal',
    group: 'Terminal colours',
    title: 'Terminal palette in dark mode',
    catalog: 'terminalGhosttyTheme',
  },
  {
    page: 'theme',
    section: 'settings:theme:chat-terminal',
    group: 'Terminal colours',
    title: 'Terminal palette in light mode',
    catalog: 'terminalGhosttyLightTheme',
  },

  {
    page: 'theme',
    section: 'settings:theme:chat-terminal',
    group: 'Terminal colours',
    title: 'Terminal background',
    description: 'Black / white, Follow theme or a colour of your own. Only changes the terminal.',
    catalog: 'terminalBackgroundMode',
  },
  {
    page: 'theme',
    section: 'settings:theme:chat-terminal',
    group: 'Terminal colours',
    title: 'Terminal background colour',
    description: 'Painted behind terminal text in dark and light mode.',
    catalog: 'workspaceBackgroundColor',
  },
  {
    page: 'terminalPaletteDark',
    section: 'settings:terminal-palette:dark',
    title: 'Import Ghostty theme',
    description: 'Adds a terminal palette from a Ghostty theme file on this phone.',
    keywords: ['palette', 'ghostty'],
  },

  // Sessions (formerly Sidebar & Sessions)
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Sidebar',
    description: 'Project sidebar or Unified sidebar.',
    catalog: 'sidebarView',
    options: ['Project sidebar', 'Unified sidebar'],
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Computers',
    description: 'One list, or A tab each: one computer at a time, each with its own tab, project list and Spaces.',
    catalog: 'sidebarSeparateByMachine',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Merge copies of the same repository',
    description: 'Two folders of one computer that are copies of one repository show as one project.',
    catalog: 'sidebarMergeRepositoryCopies',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: "Hide sessions and projects from computers that aren't connected",
    description: 'They come back when the computer reconnects.',
    catalog: 'sidebarHideDisconnectedMachines',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Group sessions by tags',
    description: 'Group Unified by the Session Tags order. Change the order in Session Tags.',
    catalog: 'groupSessionsByTags',
    unifiedOnly: { projectDescription: SessionGroupsCopy.searchInProjectSidebar, standIn: row('Sidebar') },
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Moving section',
    description: 'Sessions that are working fold into a Moving section at the bottom until they need you.',
    catalog: 'unifiedWorkingSection',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Group by project',
    description: "Every computer's sessions of one repository under one header.",
    catalog: 'unifiedGroupByProject',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Session order',
    description: 'Recent activity, alphabetical by title, or newest first.',
    catalog: 'unifiedSessionOrder',
    options: ['Recent', 'A to Z', 'Created'],
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'One-line cards',
    description: 'Each session on one line: its agent icon, title and status.',
    catalog: 'unifiedOneLineCards',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Hide projects without sessions',
    description: 'A Show all projects row at the end brings them back.',
    catalog: 'sidebarHideProjectsWithoutSessions',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Session order',
    description:
      'Project sidebar: the order you dragged them into on a computer (new sessions go to the top when you send their first message), recent activity, alphabetical by title, or newest first.',
    catalog: 'projectSessionOrder',
    options: ['Manual', 'Recent', 'A to Z', 'Created'],
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Worktree sessions',
    description: "In their repository (under the repository's project, with the worktree's branch on the row), or Own project.",
    catalog: 'worktreeSessionsInProject',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Group working sessions',
    description: 'Working sessions move into a folded Working section under their project.',
    catalog: 'groupWorkingSessions',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Pinned order',
    description: 'The order you arranged them in, or the one that came back to you last first.',
    catalog: 'pinnedSessionOrder',
    options: ['Manual', 'Most recently updated'],
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:sidebar',
    group: 'Layout',
    formerGroup: 'Sidebar',
    title: 'Enable session parking',
    description: 'Deferred sessions move into a folded Parked section.',
    catalog: 'enableSessionParking',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:spaces',
    group: 'Spaces',
    title: 'Spaces',
    description: 'Group projects into Spaces and switch between them from the chips.',
    catalog: 'sidebarSpacesEnabled',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:spaces',
    group: 'Spaces',
    title: 'Active projects',
    description: 'A star before your Spaces lists the projects you are working on from every Space.',
    catalog: 'sidebarActiveProjects',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:spaces',
    group: 'Spaces',
    title: 'Show Ghostex AI on all Spaces',
    description: 'Ghostex AI stays at the top of every Space.',
    catalog: 'chiefShowOnAllSpaces',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:session-tags',
    title: 'Session Tags',
    anchor: header('Session Tags'),
    description: 'The tags the Tag As menu and the tag filter offer, and the order Group sessions by tags follows.',
    catalog: 'sidebarSessionTagListItems',
  },

  {
    page: 'sessionsList',
    section: 'settings:sessions-list:looks',
    group: 'On this phone',
    title: 'Bold coordinator title',
    description: "Draws each coordinator's title in bold in the Sessions list.",
    catalog: 'sessionsBoldCoordinatorTitle',
  },
  {
    page: 'sessionsList',
    section: 'settings:sessions-list:looks',
    group: 'On this phone',
    title: 'Sidebar groups opacity',
    description: 'Changes only group backgrounds and borders.',
    keywords: ['transparency', 'see-through'],
  },

  // Chat
  {
    page: 'chat',
    section: 'settings:chat:text',
    group: 'Text',
    title: 'Text size',
    description: "How big the chat's messages and code are on this phone. The phone's own text size applies on top.",
    keywords: ['font size', 'zoom', 'bigger text', 'smaller text', 'chat font', 'larger'],
  },
  {
    page: 'chat',
    section: 'settings:chat:default-agent-view',
    title: 'Default agent view',
    anchor: row('Default agent view'),
    description: 'Agent sessions that support chat open in this view.',
    catalog: 'preferredAgentInterface',
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Show file edit previews',
    description: 'Show the first seven code lines instead of only the path and change counts.',
    catalog: 'sessionChatFileEditPreviews',
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Grey thinking',
    description: "Show the agent's thinking in grey, so it reads apart from the agent's replies.",
    catalog: 'sessionChatMutedThinking',
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Tool call lines (experimental)',
    description: "Draw each run of an agent's tool calls as one quiet line that says what it is doing or did.",
    catalog: 'chatToolCallLines',
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Unsend',
    catalog: 'chatUnsend',
    description: 'Every message you send waits a few seconds, so you can unsend it.',
    keywords: ['undo', 'undo send', 'take back', 'recall', 'delay'],
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Unsend for',
    catalog: 'chatUnsendSeconds',
    description: 'How many seconds a message waits before the agent gets it, from 1 to 60.',
    keywords: ['undo send', 'seconds', 'delay'],
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'New chats open in',
    description: 'Normal view, or Detailed view, with the work under each agent reply shown.',
    catalog: 'sessionChatDetailedView',
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Queue while working',
    description: 'Queue follow-ups for the next turn. Hold the clock and choose Send now to send right away.',
    catalog: 'chatQueueWhileWorking',
  },
  {
    page: 'chat',
    section: 'settings:chat:messages',
    group: 'Messages',
    title: 'Marked handovers',
    description: 'How the chat draws the sections an agent marks.',
    catalog: 'markedHandovers',
  },
  {
    page: 'markedHandovers',
    section: 'settings:marked-handovers',
    title: 'Marked sections',
    anchor: row('Style'),
    description: 'How the chat colours the sections an agent marks with ❓ Needs you, ✅ Done and the other markers.',
    catalog: 'markedHandoversStyle',
    keywords: ['marked handovers'],
  },
  {
    page: 'markedHandovers',
    section: 'settings:marked-handovers',
    title: 'Show marker emojis',
    description: 'Puts the marker emoji in front of each coloured section.',
    catalog: 'markedHandoversEmoji',
    keywords: ['marked handovers'],
  },
  {
    page: 'chat',
    section: 'settings:chat:read-aloud',
    group: 'Read aloud',
    title: 'Read aloud voice',
    anchor: row('Voice'),
    description: "The voice this phone reads agents' replies with.",
    catalog: 'readAloudVoice',
  },
  {
    page: 'chat',
    section: 'settings:chat:read-aloud',
    group: 'Read aloud',
    title: 'Read aloud speed',
    anchor: header('Read aloud'),
    description: "The speed this phone reads agents' replies at.",
    catalog: 'readAloudRate',
  },

  // Agents, and a page for each one
  {
    page: 'agents',
    section: 'settings:agents:start',
    title: 'Default agent',
    description: "New chats start with this agent, in every project where you haven't picked another one.",
    catalog: 'defaultAgentId',
    keywords: ['new chats', 'start with'],
  },
  {
    page: 'agents',
    section: 'settings:agents:start',
    title: 'Accounts',
    description: 'The accounts your agents use, and how much of each is left.',
    keywords: ['usage', 'limit', 'login', 'sign in', 'switch account'],
  },
  {
    page: 'agents',
    section: 'settings:agents:every-agent',
    group: 'For every agent',
    title: 'Compact chats above',
    description: 'The size at which a chat counts as long, for every agent: idle chats are compacted, and a session is compacted before Ghostex carries it on.',
    catalog: 'claudeIdleCompactAbove',
  },
  {
    page: 'agents',
    section: 'settings:agents:every-agent',
    group: 'For every agent',
    title: 'Offer to compact before sending',
    description: 'Sending to a big chat after a long break offers to compact it first. Automatic goes by the size each agent compacts at by itself.',
    catalog: 'compactBeforeSendingAbove',
  },
  {
    page: 'agents',
    section: 'settings:agents:read-aloud',
    title: 'Read aloud',
    description: "Adds Read aloud to replies, and Auto-read to a chat's menu.",
    keywords: ['voice', 'speak', 'tts', 'auto-read', 'listen'],
  },
  ...NATIVE_MODE_AGENTS.flatMap(({ family, label }): SettingsSearchEntry[] => [
    {
      page: `agent-${family}`,
      section: 'settings:agent:new-chats',
      title: label,
      anchor: null,
      description: 'How it runs, and when its long chats are compacted.',
    },
    {
      page: `agent-${family}`,
      section: 'settings:agent:new-chats',
      title: `Session mode for ${label}`,
      anchor: row('Session mode'),
      description: 'Native, or Terminal-based.',
      keywords: ['native', 'terminal-based', 'terminal', 'agentSessionMode'],
    },
  ]),
  {
    page: 'agent-claude',
    section: 'settings:agent:long-chats',
    title: 'Compact idle Claude chats automatically',
    description: 'Claude Code compacts a long idle chat just before its 1-hour prompt cache expires; Auto Sleep waits for it.',
    anchor: row('Compact idle chats automatically'),
    catalog: 'claudeIdleCompaction',
  },
  {
    page: 'agent-claude',
    section: 'settings:agent:long-chats',
    title: 'Compact Claude Code chats above',
    description: 'Its own size for compacting an idle chat; until you pick one it follows Compact chats above for every agent.',
    anchor: row('Compact chats above'),
    catalog: 'claudeCodeIdleCompactAbove',
  },
  {
    page: 'agent-antigravity',
    section: 'settings:agent:long-chats',
    title: 'Compact idle Antigravity chats automatically',
    description: 'Ghostex compacts a long Antigravity chat that has been idle for 25 minutes.',
    anchor: row('Compact idle chats automatically'),
    catalog: 'antigravityIdleCompaction',
  },
  {
    page: 'agent-antigravity',
    section: 'settings:agent:long-chats',
    title: 'Compact Antigravity chats above',
    description: 'Its own size for compacting an idle chat; until you pick one it follows Compact chats above for every agent.',
    anchor: row('Compact chats above'),
    catalog: 'antigravityIdleCompactAbove',
  },
  {
    page: 'agent-opencode',
    section: 'settings:agent:long-chats',
    title: 'Compact idle OpenCode chats automatically',
    description: 'Ghostex compacts a long OpenCode chat that has been idle for 25 minutes.',
    anchor: row('Compact idle chats automatically'),
    catalog: 'opencodeIdleCompaction',
  },
  {
    page: 'agent-opencode',
    section: 'settings:agent:long-chats',
    title: 'Compact OpenCode chats above',
    description: 'Its own size for compacting an idle chat; until you pick one it follows Compact chats above for every agent.',
    anchor: row('Compact chats above'),
    catalog: 'opencodeIdleCompactAbove',
  },
  {
    page: 'agent-grok',
    section: 'settings:agent:long-chats',
    title: 'Compact idle Grok Build chats automatically',
    description: 'Ghostex compacts a long Grok Build chat that has been idle for 25 minutes.',
    anchor: row('Compact idle chats automatically'),
    catalog: 'grokIdleCompaction',
  },
  {
    page: 'agent-grok',
    section: 'settings:agent:long-chats',
    title: 'Compact Grok Build chats above',
    description: 'Its own size for compacting an idle chat; until you pick one it follows Compact chats above for every agent.',
    anchor: row('Compact chats above'),
    catalog: 'grokIdleCompactAbove',
  },
  {
    page: 'agent-claude',
    section: 'settings:agent:long-chats',
    title: 'Compact workers before giving them more work',
    description:
      'Compacts a big worker that has been idle for a while before its coordinator sends it something new, to save usage.',
    catalog: 'compactWorkersBeforeReturn',
  },
  {
    page: 'agent-claude',
    section: 'settings:agent:long-chats',
    title: 'Use a 1-hour prompt cache',
    description: "Ask for Claude's 1-hour prompt cache on an API key, Bedrock, Vertex or Foundry.",
    catalog: 'claudeOneHourPromptCache',
  },
  {
    page: 'agent-claude',
    section: 'settings:agent:suggestions',
    title: 'Suggested prompts',
    description: SUGGESTED_PROMPTS_ON_PHONE
      ? "Claude's guess at your next message, as a pill above the chat box after each reply."
      : "Claude's guess at your next message, in chats on your computer and in the browser.",
    catalog: 'claudePromptSuggestions',
  },

  // Dictation and Voice Agent, the computer's half and the phone's
  {
    page: 'dictation',
    section: 'settings:dictation',
    title: 'Dictate engine',
    description: 'Hex on your computer, or your OpenAI or xAI key.',
    catalog: 'dictateEngine',
    keywords: ['dictation', 'speech to text'],
  },
  {
    page: 'dictation',
    section: 'settings:dictation',
    title: 'Language',
    description: 'The language Dictate listens for.',
    catalog: 'dictateLanguage',
  },
  {
    page: 'dictation',
    section: 'settings:dictation',
    title: 'Past recordings',
    description: 'Listen to what you dictated, copy it, or have it transcribed again.',
    keywords: ['dictation history', 'recording', 'play', 'transcribe again', 'copy', 'old dictations'],
  },
  // VoiceKeyBlock.tsx: its rows' titles change with the provider and the saved key, so the result lands on the
  // section's top.
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    title: 'Voice agent provider and API key',
    anchor: null,
    description: 'The provider calls use and its key (or your ChatGPT sign-in), kept on the computer.',
    keywords: ['api key', 'openai', 'xai', 'grok', 'chatgpt', 'sign-in', 'provider', 'key'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    title: 'Call mode',
    anchor: null,
    description: 'Regular (hands-free) or Push-to-talk.',
    catalog: 'voiceAgentCallMode',
    options: ['Regular', 'Push-to-talk'],
  },
  // Shown only for a computer whose voice agent has a language setting; on an older one the result lands on the
  // section's top.
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    title: 'Language',
    description: 'The language the voice agent speaks in calls.',
    catalog: 'voiceAgentLanguage',
  },
  // Shown for Regular calls while "Answer when I say …" is on; otherwise the result lands on the section's top.
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    title: 'Turn words',
    description: 'The words that end your turn, per language.',
    catalog: 'voiceAgentTurnWords',
  },
  // Shown only for a computer whose voice agent has read-out settings; on an older one the result lands on the
  // section's top.
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    group: 'What it reads aloud',
    title: 'Questions and options',
    description: 'How much of a question and its options the voice agent reads out.',
    catalog: 'voiceAgentReadQuestions',
    options: ['Whole', 'Summarize', 'Omit'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    group: 'What it reads aloud',
    title: 'Diffs',
    description: 'Summarize or leave out what an approval would change.',
    catalog: 'voiceAgentReadDiffs',
    options: ['Summarize', 'Omit'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    group: 'What it reads aloud',
    title: 'Commands',
    description: "Summarize or leave out an approval's command.",
    catalog: 'voiceAgentReadCommands',
    options: ['Summarize', 'Omit'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    group: 'What it reads aloud',
    title: 'Code',
    description: 'Summarize code or only say there is some.',
    catalog: 'voiceAgentReadCode',
    options: ['Summarize', 'Omit'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    group: 'What it reads aloud',
    title: 'File paths',
    description: 'Summarize file paths or leave them out.',
    catalog: 'voiceAgentReadPaths',
    options: ['Summarize', 'Omit'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    group: 'What it reads aloud',
    title: 'Long answers',
    description: 'Retell long messages or only say they are long.',
    catalog: 'voiceAgentReadLongAnswers',
    options: ['Summarize', 'Omit'],
  },
  {
    page: 'phoneVoiceAgent',
    section: 'settings:phone-voice-agent',
    title: 'Waiting music',
    description: 'Quiet music in a voice agent call while the agent thinks or runs a tool.',
    keywords: ['music', 'hold music', 'waiting', 'thinking', 'call', 'loop'],
  },
  {
    page: 'phoneVoiceAgent',
    section: 'settings:phone-voice-agent',
    title: 'Waiting music volume',
    description: "How loud the waiting music plays, apart from the agent's voice.",
    keywords: ['music volume', 'loudness', 'quiet'],
  },
  {
    page: 'phoneVoiceAgent',
    section: 'settings:phone-voice-agent',
    title: 'Waiting music song',
    anchor: row('Song'),
    description: 'The piece the waiting music plays, each with a short preview.',
    options: WAITING_MUSIC_PIECES.map((piece) => piece.title),
    keywords: ['preview', 'song', 'track', 'tune'],
  },
  {
    page: 'phoneDictation',
    section: 'settings:phone-dictation',
    title: 'Dictate on this phone',
    anchor: row('Dictate on this phone'),
    description: "The phone's own recognizer types what you dictate: faster but less accurate than your computer.",
    keywords: ['dictation', 'speech', 'offline', 'on device', 'transcribe', 'recognizer'],
  },
  {
    page: 'phoneDictation',
    section: 'settings:phone-dictation',
    title: 'Microphone',
    description: "The phone's microphone, or a headset while one is connected.",
    catalog: 'dictateMicrophone',
  },
  {
    page: 'dictation',
    section: 'settings:dictation',
    title: 'Hex model',
    description: 'The model Hex turns your words into text with.',
    keywords: ['parakeet', 'whisper', 'speech to text'],
  },
  {
    page: 'dictation',
    section: 'settings:dictation',
    title: 'Check Hex again',
    description: 'Looks again whether Hex is ready on the computer.',
  },
  {
    page: 'phoneDictation',
    section: 'settings:phone-dictation',
    title: 'Show words while you talk',
    description: 'Shows your words as you say them, once the phone has the language.',
    keywords: ['live words', 'language download', 'captions'],
  },
  {
    page: 'voiceAgent',
    section: 'settings:voice-agent',
    title: 'What it reads aloud',
    description: 'Questions, diffs, commands, code, file paths and long answers: whole, short, or left out.',
    keywords: ['read-out', 'read out'],
  },

  // Terminal
  {
    page: 'terminal',
    section: 'settings:terminal:font-size',
    title: 'Font size',
    description: 'Applies immediately to terminals without a pinch-zoom size of their own.',
    catalog: 'terminalFontSize',
  },
  {
    page: 'terminal',
    section: 'settings:terminal:behavior',
    title: 'Keep screen on',
    description: 'Keeps the screen awake while a terminal is open.',
  },
  {
    page: 'terminal',
    section: 'settings:terminal:behavior',
    title: 'Confirm before closing tabs',
    catalog: 'terminalConfirmCloseSurface',
  },

  {
    page: 'terminal',
    section: 'settings:terminal:behavior',
    title: 'Open URLs on tap',
    description: 'A tap on a link in the terminal opens it.',
    keywords: ['links'],
  },
  ...TERMINAL_BUTTONS.map(({ label }): SettingsSearchEntry => ({
    page: 'terminalButtons',
    section: 'settings:terminal-buttons',
    title: label,
  })),

  // Keyboard
  {
    page: 'keyboard',
    section: 'settings:keyboard:command-pad',
    group: CommandPadCopy.settingsSection,
    title: CommandPadCopy.toggle,
    description: CommandPadCopy.settingsCaption,
    keywords: ['extra keys', 'key bar'],
  },
  {
    page: 'keyboard',
    section: 'settings:keyboard:command-pad',
    group: CommandPadCopy.settingsSection,
    title: CommandPadCopy.vibration,
    keywords: ['haptics'],
  },
  {
    page: 'keyboard',
    section: 'settings:keyboard:command-pad',
    group: CommandPadCopy.settingsSection,
    title: CommandPadCopy.padKeys,
    description: CommandPadCopy.padKeysDescription,
  },
  {
    page: 'keyboard',
    section: 'settings:keyboard:command-pad',
    group: CommandPadCopy.layersSection,
    title: CommandPadCopy.extraKeysLayout,
    description: CommandPadCopy.extraKeysLayoutDescription,
  },
  {
    page: 'keyboard',
    section: 'settings:keyboard:command-pad',
    group: CommandPadCopy.layersSection,
    title: CommandPadCopy.agentHotkeys,
    description: CommandPadCopy.agentHotkeysDescription,
    keywords: ['hotkeys', 'shortcuts'],
  },

  {
    page: 'keyboard',
    section: 'settings:keyboard:hardware',
    group: 'Hardware keyboard',
    title: 'Send with',
    description: 'With a hardware keyboard in the chat box, choose whether Return sends and Shift+Return adds a line, or Cmd+Return / Ctrl+Return sends and Return adds a line.',
    catalog: 'chatEnterSends',
    options: ['Return', 'Cmd+Return', 'Ctrl+Return'],
    keywords: ['enter sends', 'return sends', 'hardware keyboard', 'shift+return', 'cmd+return', 'ctrl+return'],
  },

  // Notifications
  ...(Platform.OS === 'android'
    ? [
        {
          page: 'notifications',
          section: '',
          title: NotificationsCopy.settings.ongoingNotification,
          options: [NotificationsCopy.settings.fullList, NotificationsCopy.settings.alertsForNeedsYou],
        } as const,
      ]
    : []),
  ...(NOTIFICATIONS_SUPPORTED && Platform.OS === 'android'
    ? [
        {
          page: 'notifications',
          section: '',
          group: NotificationsCopy.settings.sectionAgents,
          title: AndroidNotificationsCopy.sessionNamesToggle,
          description: AndroidNotificationsCopy.sessionNamesCaption,
          keywords: ['session names', 'title', 'lock screen', 'privacy', 'push'],
        } as const,
      ]
    : []),
  ...(NOTIFICATIONS_SUPPORTED
    ? [
        {
          page: 'notifications',
          section: '',
          group: NotificationsCopy.settings.sectionAgents,
          title: NotificationsCopy.settings.master,
          description: 'Notifications from your agents on this phone.',
          catalog: 'showMacOSAttentionNotifications',
        } as const,
        ...(
          [
            [
              NotificationChoicesCopy.approvals,
              (Platform.OS === 'android' ? AndroidNotificationsCopy : NotificationChoicesCopy).approvalsDetail,
            ],
            [NotificationChoicesCopy.questions, NotificationChoicesCopy.questionsDetail],
            [NotificationChoicesCopy.waiting, NotificationChoicesCopy.waitingDetail],
            [NotificationChoicesCopy.finished, NotificationChoicesCopy.finishedDetail],
            [NotificationChoicesCopy.errors, NotificationChoicesCopy.errorsDetail],
            [NotificationChoicesCopy.threadReports, NotificationChoicesCopy.threadReportsDetail],
          ] as const
        ).map(([title, description]): SettingsSearchEntry => ({
          page: 'notifications',
          section: '',
          group: NotificationChoicesCopy.sectionKinds,
          title,
          description,
          options: [
            NotificationChoicesCopy.choiceSound,
            NotificationChoicesCopy.choiceSilent,
            NotificationChoicesCopy.choiceOff,
          ],
        })),
        {
          page: 'notifications',
          section: '',
          group: NotificationChoicesCopy.sectionKinds,
          title: NotificationChoicesCopy.workerQuestions,
          description: NotificationChoicesCopy.workerQuestionsDetail,
          keywords: ['worker', 'questions', 'coordinator', 'thread'],
        } as const,
        {
          page: 'notifications',
          section: '',
          group: NotificationChoicesCopy.sectionKinds,
          title: NotificationChoicesCopy.test,
          anchor: row(NotificationChoicesCopy.test),
          description: 'A notice in 5 seconds, to check sound and banners.',
          catalog: 'attentionNotificationActions',
        } as const,
        {
          page: 'notifications',
          section: '',
          group: NotificationsCopy.settings.sectionAgents,
          title: NotificationsCopy.settings.quietWhileAtComputerToggle,
          description: (Platform.OS === 'android' ? AndroidNotificationsCopy : NotificationsCopy.settings)
            .quietWhileAtComputerCaption,
          catalog: 'quietPhoneWhileActive',
          keywords: ['quiet', 'pause', 'mute', 'computer', 'desktop', 'active', 'away', 'push'],
        } as const,
        {
          page: 'notifications',
          section: '',
          group: NotificationsCopy.settings.sectionAgents,
          title: NotificationsCopy.settings.hideProjectNamesToggle,
          description: (Platform.OS === 'android' ? AndroidNotificationsCopy : NotificationsCopy.settings)
            .hideProjectNamesCaption,
          keywords: [
            'project names',
            'hide project',
            'folder',
            'privacy',
            'push',
            ...(Platform.OS === 'android' ? [] : ['live activity']),
          ],
        } as const,
      ]
    : []),
  {
    page: 'notifications',
    section: '',
    group: NotificationsCopy.settings.sectionSound,
    title: NotificationsCopy.settings.sound,
    description: NotificationsCopy.settings.soundDetail,
    keywords: ['attention sound', 'done sound', 'chime'],
  },
  {
    page: 'notifications',
    section: '',
    group: NotificationsCopy.settings.sectionSound,
    title: NotificationSoundsCopy.finished,
    description: NotificationSoundsCopy.finishedDescription,
    catalog: 'completionSound',
    options: [NotificationSoundsCopy.standard, ...BUNDLED_SOUNDS.map((sound) => sound.label)],
  },
  {
    page: 'notifications',
    section: '',
    group: NotificationsCopy.settings.sectionSound,
    title: NotificationSoundsCopy.needsYou,
    description: NotificationSoundsCopy.needsYouDescription,
    keywords: ['needs you sound', 'question sound', 'approval sound', 'waiting sound', 'attention sound'],
    options: [
      NotificationSoundsCopy.sameAsFinished,
      NotificationSoundsCopy.standard,
      ...BUNDLED_SOUNDS.map((sound) => sound.label),
    ],
  },
  {
    page: 'notifications',
    section: '',
    title: NotificationsCopy.settings.alertsFor,
    description: 'All, or Needs you only.',
    catalog: 'attentionAlertsFor',
  },

  // Notifications › Live Activity, on an iPhone
  ...(LIVE_ACTIVITY_SUPPORTED ? LIVE_ACTIVITY_ENTRIES : []),

  // Devices (formerly Connection)
  {
    page: 'devices',
    section: '',
    title: 'Check connections',
    anchor: null,
    description: 'Which of your computers and phones reach each other, and pairing the ones that do not.',
    keywords: ['recheck all', 'pair', 'connect both ways', 'mesh'],
  },
  {
    page: 'devices',
    section: '',
    title: 'Auto-reconnect on disconnect',
    description: 'Reconnects when the connection to your computer drops, and reopens interrupted agent terminals.',
  },
  {
    page: 'devices',
    section: '',
    title: 'Computers',
    anchor: null,
    description: 'Every computer with its live route (Tailscale, Private Relay, Global Relay, Direct) and status.',
    keywords: ['devices', 'tailscale', 'easy connect', 'relay', 'route', 'vpn', 'slow'],
  },
  {
    page: 'devices',
    section: '',
    title: 'Remote screen',
    anchor: null,
    description: 'Open or check Remote screen on your computers (permissions, control, microphone, clipboard, lock on end).',
    catalog: 'remoteScreenEnabled',
    keywords: ['open screen', 'phone microphone', 'clipboard', 'lock on end', 'idle timeout', 'waiting window'],
  },
  {
    page: 'devices',
    section: '',
    title: 'Logs',
    description: 'Recent connection and status events on this phone. Copy them, or send them to the developer.',
    keywords: ['log', 'debug', 'send logs'],
  },
  // Devices › Crash reports (iOS): the row under Logs opens the page; the switch is found by its own name.
  ...(CRASH_REPORTS_IN_SETTINGS
    ? [
        {
          page: 'crashReports',
          section: '',
          title: CrashReportsSettingsCopy.title,
          description: CrashReportsSettingsCopy.rowDescription,
          anchor: null,
          keywords: CrashReportsSettingsCopy.searchWords,
        } as const,
        {
          page: 'crashReports',
          section: '',
          title: CrashReportsSettingsCopy.keep,
          description: CrashReportsSettingsCopy.keepCaption,
          keywords: CrashReportsSettingsCopy.searchWords,
        } as const,
      ]
    : []),

  // Sync
  {
    page: 'sync',
    section: '',
    title: 'Carry settings between computers',
    description: 'This phone keeps a copy of Spaces and synced settings and passes changes on to each computer.',
    keywords: ['sync settings'],
  },
  {
    page: 'sync',
    section: '',
    group: 'Main computer',
    title: 'Main computer',
    description: 'The computer your GBots live and run on, and whose settings this phone and your other computers use.',
    keywords: ['main computer', 'primary computer', 'settings from', 'gbots'],
  },

  // Media Gen
  {
    page: 'mediaGen',
    section: 'settings:mediaGen:gallery',
    title: 'Open gallery',
    description: 'The pictures and videos made on the computer.',
    keywords: ['media', 'images', 'pictures', 'videos'],
  },
  {
    page: 'mediaGen',
    section: 'settings:mediaGen:spending',
    group: 'Spending limits',
    title: 'Daily spending cap',
    description: 'What paid models may cost in one day.',
    catalog: 'mediaGenDailyCap',
    keywords: ['spend cap', 'spending limit', 'budget'],
  },
  {
    page: 'mediaGen',
    section: 'settings:mediaGen:spending',
    group: 'Spending limits',
    title: 'Confirm single paid call above',
    description: 'A picture or video that costs more than this asks first.',
    catalog: 'mediaGenConfirmAbove',
    keywords: ['spend cap', 'spending limit', 'budget'],
  },

  // Connectors, listed only while a computer has it on
  {
    page: 'connectors',
    section: 'settings:connectors:hub',
    title: 'Connect app',
    anchor: null,
    description: 'Connect an app once for every agent, or for one of them.',
    keywords: ['composio', 'mcp', 'gmail', 'slack', 'linear', 'github', 'share with all agents'],
  },

  // Coordinators
  {
    page: 'coordinators',
    section: 'settings:coordinators:models',
    group: 'Thread models',
    title: 'Large and complex work',
    description: 'The agent, model and effort a coordinator starts a thread on for large work.',
    catalog: 'coordinatorWork-large',
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:models',
    group: 'Thread models',
    title: 'Hard, focused work',
    description: 'The agent, model and effort a coordinator starts a thread on for hard, focused work.',
    catalog: 'coordinatorWork-focused',
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:models',
    group: 'Thread models',
    title: 'Simple work',
    description: 'The agent, model and effort a coordinator starts a thread on for simple work.',
    catalog: 'coordinatorWork-simple',
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:low-usage',
    group: 'When usage runs low',
    title: 'When an agent runs low',
    description: 'Switch agent, Ask me, or Wait for reset.',
    catalog: 'coordinatorLowUsage',
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:low-usage',
    group: 'When usage runs low',
    title: 'Switch to',
    description: "Each kind of work moves to this agent's model and effort for that kind.",
    catalog: 'coordinatorLowUsageAgent',
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:computers',
    title: 'Where threads run',
    anchor: header('Where threads run'),
    description: 'Computers a coordinator may start threads on.',
    catalog: 'coordinatorComputers',
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:threads',
    title: 'Use Coordinator v2',
    description: 'New coordinators start on Coordinator v2; off, on v1. Coordinators you have keep their version.',
    catalog: 'coordinatorUseV2',
    keywords: ['v2', 'v1', 'version', 'upgrade', 'coordinator version'],
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:threads',
    title: 'Continue worker threads after Ghostex closes',
    description: 'Worker threads cut off when Ghostex closed continue by themselves; off, their coordinator asks first.',
    catalog: 'coordinatorContinueWorkersAfterRestart',
    keywords: ['restart', 'resume', 'carry on', 'continue', 'workers', 'threads', 'closed'],
  },
  {
    page: 'coordinators',
    section: 'settings:coordinators:threads',
    title: 'Close finished workers',
    description: 'Worker chats close two hours after they finish; open questions go to your Inbox first.',
    catalog: 'closeFinishedWorkers',
    keywords: ['close', 'finished', 'done', 'workers', 'threads', 'tidy', 'two hours', 'automatically'],
  },

  // macOS Permissions
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.screen,
    title: MacPermissionsCopy.rows.screenshots.title,
    description: MacPermissionsCopy.rows.screenshots.detail,
    catalog: 'macPermissionScreenshots',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.screen,
    title: MacPermissionsCopy.rows.remoteScreen.title,
    description: MacPermissionsCopy.rows.remoteScreen.detail,
    catalog: 'macPermissionRemoteScreen',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.screen,
    title: MacPermissionsCopy.rows.computerUse.title,
    description: MacPermissionsCopy.rows.computerUse.detail,
    catalog: 'macPermissionComputerUse',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.screen,
    title: MacPermissionsCopy.rows.spaceo.title,
    description: MacPermissionsCopy.rows.spaceo.detail,
    catalog: 'macPermissionSpaceo',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.screen,
    title: MacPermissionsCopy.rows.freefall.title,
    description: MacPermissionsCopy.rows.freefall.detail,
    catalog: 'macPermissionFreefall',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.voice,
    title: MacPermissionsCopy.rows.microphone.title,
    description: MacPermissionsCopy.rows.microphone.detail,
    catalog: 'macPermissionMicrophone',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.voice,
    title: MacPermissionsCopy.rows.notifications.title,
    description: MacPermissionsCopy.rows.notifications.detail,
    catalog: 'macPermissionNotifications',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.files,
    title: MacPermissionsCopy.rows.folders.title,
    description: MacPermissionsCopy.rows.folders.detail,
    catalog: 'macPermissionFolders',
  },
  {
    page: 'macPermissions',
    section: 'settings:macPermissions:list',
    group: MacPermissionsCopy.groups.files,
    title: MacPermissionsCopy.rows.startWithMac.title,
    description: MacPermissionsCopy.rows.startWithMac.detail,
    catalog: 'macPermissionStartWithMac',
  },

  // Agent Permissions
  {
    page: 'permissions',
    section: 'settings:permissions:level',
    title: 'Permission level',
    description: 'Ask for everything, Ask for risky things, or Skip permissions: how agents ask before acting.',
    catalog: 'agentPermissionLevel',
    keywords: ['approvals', 'full permissions', 'skip permissions', 'yolo', 'agent approvals'],
  },
  {
    page: 'permissions',
    section: 'settings:permissions:allowed-folders',
    title: 'Allowed folders',
    description: 'Folders outside the project where Autopilot may change and delete files.',
    keywords: ['autopilot', 'outside the project', 'delete', 'clean up', 'cache', 'temporary folders'],
  },

  // Autopilot
  {
    page: 'autopilot',
    section: 'settings:autopilot:switch',
    group: 'Mode',
    formerGroup: 'Autopilot',
    title: 'Autopilot',
    description:
      'On or off. Carries on stopped sessions, interrupts hung commands, reloads frozen ones, switches account at a limit.',
    catalog: 'autopilotEnabled',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:switch',
    group: 'Choices',
    formerGroup: 'Autopilot',
    title: 'Which sessions',
    description: 'Every session, projects you pick, or sessions you pick, and what is left out.',
    catalog: 'autopilotScope',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:questions',
    title: 'When it asks a question',
    description: "Wait for me, or pick each question's recommended choice after 5, 10 or 15 minutes.",
    catalog: 'autopilotAnswerQuestions',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:permission',
    title: 'When it asks permission',
    description: 'Permission prompts, Connectors cards and folder trust: Wait for me, Safe steps or All but limits.',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:flagged',
    title: 'Removals Claude flags as dangerous',
    description: 'Leave for me, or Approve dangerous commands after checking with supervisor model.',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:limits',
    title: 'Hard limits it may cross',
    catalog: 'autopilotHardLimits',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:permission',
    title: 'Use a limit reset when an account hits its limit',
    description: "One of the account's limit resets, the one that expires soonest, when no other account has room.",
    catalog: 'autopilotUseLimitResets',
    keywords: ['limit reset', 'usage limit', 'reset'],
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:gh-commands',
    title: 'GitHub commands',
    description: 'Allow all, Check them with the supervisor, or Hold the risky ones.',
    catalog: 'autopilotGhCommands',
    keywords: ['gh', 'github', 'supervisor'],
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:advanced',
    group: 'Choices',
    title: 'Supervisor model',
    anchor: row('Supervisor and sweep'),
    description: 'The model that wakes for judgment calls.',
    catalog: 'autopilotSupervisor',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:advanced',
    group: 'Choices',
    title: "When it's at its limit",
    anchor: row('Supervisor and sweep'),
    description: 'The model that stands in for the supervisor.',
    catalog: 'autopilotSupervisorFallback',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:advanced',
    group: 'Choices',
    title: 'Supervisor check-up',
    anchor: row('Supervisor and sweep'),
    description: 'How often it looks after a session it is watching.',
    catalog: 'autopilotCheckup',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:advanced',
    group: 'Choices',
    title: 'Look at every session every',
    anchor: row('Supervisor and sweep'),
    catalog: 'autopilotSweep',
  },
  {
    page: 'autopilot',
    section: 'settings:autopilot:log',
    title: 'Log',
    description: 'What Autopilot did, newest first.',
    catalog: 'autopilotLog',
  },

  {
    page: 'autopilot',
    section: 'settings:autopilot:permission',
    title: 'Let read-only threads leave plan mode',
    description: 'Threads that only read can start without asking you to leave plan mode.',
    catalog: 'autopilotReadOnlyLeavePlan',
  },

  // Shared Chats (formerly Collab)
  {
    page: 'collab',
    section: 'settings:collab:switch',
    title: 'Your name',
    description: 'The name guests see on your shared chats.',
    catalog: 'collabOwnerName',
  },
  {
    page: 'collab',
    section: 'settings:collab:uninstall',
    title: 'Uninstall Shared Chats',
    description: 'Ends every share at once and removes it from the computer.',
    keywords: ['ghostex collab', 'uninstall collab'],
    catalog: 'collabEnabled',
  },
  {
    page: 'collab',
    section: 'settings:collab:newShares',
    group: 'New shares start with',
    title: 'Guest messages',
    catalog: 'collabMode',
  },
  {
    page: 'collab',
    section: 'settings:collab:newShares',
    group: 'New shares start with',
    title: 'Link ends after',
    catalog: 'collabExpiry',
  },
  {
    page: 'collab',
    section: 'settings:collab:shared',
    title: 'Shared now',
    anchor: header('Shared now'),
    description: 'The chats shared right now; stop one or all.',
    catalog: 'collabShares',
  },
  {
    page: 'collab',
    section: 'settings:collab:log',
    title: 'Guest messages log',
    anchor: row('Guest messages log'),
    description: 'Every guest message and what you did with it.',
    catalog: 'collabLog',
  },

  // Experience
  {
    page: 'experience',
    section: 'settings:experience:language',
    title: 'Language',
    description: "The language of Ghostex's own menus and settings.",
    catalog: 'language',
    options: ['English', 'Bahasa Indonesia', 'Русский', '简体中文', '日本語', 'Français', 'Deutsch', 'Português (Brasil)', 'Español', 'Polski', 'Türkçe'],
  },
  {
    page: 'experience',
    section: 'settings:experience:preset',
    title: 'Experience',
    anchor: null,
    description: 'Pick how much the chat box, chat and sidebar show.',
    catalog: 'experiencePreset',
    options: ['Chill', 'Regular', 'Advanced', 'Custom'],
  },
  {
    page: 'experience',
    section: 'settings:experience:preset',
    title: 'Change one part',
    description: 'The chat box, the chat or the sessions list on its own.',
    keywords: ['custom'],
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:areas',
    title: 'Chat box',
    anchor: null,
    description: 'Chill, Regular or Advanced for the chat box.',
    catalog: 'experienceChatBox',
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:areas',
    title: 'Chat',
    anchor: null,
    description: 'Chill, Regular or Advanced for the chat.',
    catalog: 'experienceChat',
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:areas',
    title: 'Sessions list',
    anchor: null,
    description: 'Chill, Regular or Advanced for the sessions list.',
    catalog: 'experienceSessionsList',
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:switches',
    group: 'Switches',
    title: 'Terminal button in the chat box',
    catalog: 'chatComposerTerminalButton',
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:switches',
    group: 'Switches',
    title: 'Context ring in the chat box',
    catalog: 'chatComposerContextRing',
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:switches',
    group: 'Switches',
    title: 'Calm Quiet View',
    catalog: 'chatQuietViewCalm',
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:switches',
    group: 'Switches',
    title: 'Project icons',
    description: "Each project's icon in the sessions list.",
    catalog: 'showProjectIcons',
    keywords: ['icons'],
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:switches',
    group: 'Switches',
    title: 'Agent icons',
    description: "Each session's agent icon in the sessions list.",
    catalog: 'hideSessionAgentIconUntilHover',
    keywords: ['icons'],
  },
  {
    page: 'experienceParts',
    section: 'settings:experience-parts:switches',
    group: 'Switches',
    title: 'Last active times',
    description: 'When each session was last active, in the sessions list.',
    catalog: 'hideLastActiveTimeOnSessionCards',
  },

  // Updates
  {
    page: 'updates',
    section: 'settings:updates:app',
    title: 'App version',
    anchor: null,
    description: 'The version of the app and where it was installed from.',
    keywords: ['version', 'installed from'],
  },
  {
    page: 'updates',
    section: 'settings:updates:check',
    title: 'Over-the-air update',
    anchor: null,
    description: 'The Ghostex version the app runs, and the update waiting for a restart.',
  },
  {
    page: 'updates',
    section: 'settings:updates:check',
    title: 'Check for updates',
    description: 'Looks for a new app and a new over-the-air update.',
    catalog: 'updatesCheckNow',
  },
  {
    page: 'updates',
    section: 'settings:updates:releases',
    title: 'Release notes on GitHub',
    description: 'What changed in each version of Ghostex, on GitHub.',
    keywords: ['changelog', 'releases', "what's new"],
  },

  // Advanced
  ...ADVANCED_TERMINAL_SWITCHES.map((title): SettingsSearchEntry => ({
    page: 'advanced',
    section: 'settings:advanced:terminal',
    group: 'Terminal',
    title,
  })),
  {
    page: 'advanced',
    section: 'settings:advanced:cursor',
    title: 'Cursor',
    anchor: header('Cursor'),
    description: 'Block, Underline or Bar.',
    catalog: 'terminalCursorStyle',
    options: ['Block', 'Underline', 'Bar'],
  },
  {
    page: 'advanced',
    section: 'settings:advanced:cursor',
    group: 'Cursor',
    title: 'Cursor blink',
    anchor: row('Blink'),
    catalog: 'terminalCursorStyleBlink',
  },
  {
    page: 'advanced',
    section: 'settings:advanced:scrollback',
    group: 'Scrollback',
    title: 'Scrollback',
    description: 'How many rows a terminal keeps. Applies to newly opened terminals.',
    catalog: 'terminalScrollbackLimitMb',
  },
  {
    page: 'advanced',
    section: 'settings:advanced:terminal-bell',
    title: 'Terminal bell',
    anchor: row('When the bell rings'),
    description: 'Vibrate, Beep or Ignore bell.',
    options: ['Vibrate', 'Beep', 'Ignore bell'],
  },
  {
    page: 'advanced',
    section: 'settings:advanced:chat-transcript',
    group: 'Chat transcript',
    title: 'Custom Transcript Width',
    description: 'Lets the transcript use a different width from the prompt composer.',
    catalog: 'sessionChatCustomTranscriptWidthEnabled',
  },
  {
    page: 'advanced',
    section: 'settings:advanced:chat-transcript',
    group: 'Chat transcript',
    title: 'Transcript width',
    description: 'Adjusts messages only. The prompt composer keeps its current width.',
    catalog: 'sessionChatTranscriptWidthPercent',
  },
  {
    page: 'advanced',
    section: 'settings:advanced:ssh-connection',
    group: 'SSH connection',
    title: 'Send keep-alive packets',
  },
  {
    page: 'advanced',
    section: 'settings:advanced:ssh-connection',
    group: 'SSH connection',
    title: 'Keep-alive interval',
    description: 'Applies the next time a computer connects.',
  },

  // Broadcast mode, and About (formerly Privacy & Analytics)
  {
    page: 'broadcast',
    section: 'settings:broadcast',
    title: 'Broadcast mode',
    description:
      'Hide account emails and names, computer hosts and user names, keys, IPs, pairing codes, Find results, terminals, and non-local web previews while streaming or recording.',
    catalog: 'screenshotMode',
    keywords: ['broadcast', 'screenshot', 'screenshotMode', 'stream', 'record', 'recording', 'mirror', 'mask', 'hide', 'privacy'],
  },
  {
    page: 'broadcast',
    section: 'settings:broadcast',
    title: 'Turn on Broadcast mode automatically',
    description:
      "Broadcast mode turns on while this phone records or mirrors its screen, or Ghostex shares a computer's screen. It turns off again when that stops.",
    catalog: 'broadcastAutoOn',
    keywords: ['broadcast', 'automatic', 'auto', 'record', 'recording', 'mirror', 'remote screen', 'privacy'],
  },
  {
    page: 'about',
    section: 'settings:about:analytics',
    group: 'Usage analytics',
    title: ANALYTICS_TOGGLE_TITLE,
    description: `${ANALYTICS_PURPOSE_COPY}. One switch for this phone and your computer.`,
    catalog: 'analyticsEnabled',
    keywords: ['anonymous', 'opt out', 'analyticsEnabled'],
  },
  {
    page: 'about',
    section: 'settings:about:preview',
    group: "What's sent",
    title: "View what's sent",
    description: 'Exactly what your computer sends, and the same in plain words.',
    keywords: ['telemetry', 'preview', 'payload', 'json', 'never sent', 'analytics'],
  },
  {
    page: 'about',
    section: 'settings:about:preview',
    group: "What's sent",
    title: 'Read the full list on GitHub',
    description: 'Everything Ghostex can send, and what it never sends.',
    keywords: ['analytics.md', 'github', 'open source', 'mit', 'privacy'],
  },
  {
    page: 'about',
    section: 'settings:about:never-sent',
    title: 'Never sent',
    description: 'What Ghostex never sends, whatever you choose.',
    anchor: null,
    keywords: ['privacy', 'telemetry', 'prompts', 'code'],
  },
  {
    page: 'about',
    section: 'settings:about:ghostex',
    group: 'Ghostex',
    title: 'Star Ghostex on GitHub',
    description: 'Stars help other people find it.',
    anchor: header('Ghostex'),
    keywords: ['star', 'github', 'review'],
  },
  {
    page: 'about',
    section: 'settings:about:ghostex',
    group: 'Ghostex',
    title: LicencesCopy.pageTitle,
    description: LicencesCopy.pageDescription,
    keywords: ['open source', 'legal', 'license', 'licenses'],
  },
];

/** A page opened from another page's row, shown in a result's breadcrumb after that page. */
const SUB_PAGE_PARENT: Partial<Record<SettingsPageId, SettingsPageId>> = {
  ...Object.fromEntries(NATIVE_MODE_AGENTS.map(({ family }) => [`agent-${family}`, 'agents'])),
  experienceParts: 'experience',
  markedHandovers: 'chat',
  readAloudVoice: 'chat',
  terminalButtons: 'terminal',
  waitingMusicSong: 'phoneVoiceAgent',
  dictateLanguage: 'dictation',
  pastRecordings: 'dictation',
  terminalPaletteDark: 'theme',
  terminalPaletteLight: 'theme',
  crashReports: 'devices',
};

/** A screen outside Settings a result opens: Automations, or the page of the computer Settings shows. */
export type SettingsSearchRoute = 'Automations' | 'ComputerPage';

export type SettingsSearchResult = {
  /** Unique within one search. */
  readonly key: string;
  readonly title: string;
  /** Where it is: the page, then the group, as "Chat › Messages"; "Settings" for a page. */
  readonly breadcrumb: string;
  readonly description: string;
  /** Opens a Settings page when `route` is absent. */
  readonly page?: SettingsPageId;
  /** Opens a top-level phone screen directly (e.g. Automations from Settings search). */
  readonly route?: SettingsSearchRoute;
  /** Undefined for a page result: the page opens at its top. */
  readonly focus?: Omit<SettingsSearchFocus, 'at'>;
};

type SettingsSearchScreenEntry = {
  readonly key: string;
  readonly route: SettingsSearchRoute;
  readonly title: string;
  readonly breadcrumb: string;
  readonly description: string;
  readonly keywords: readonly string[];
  /** The desktop's settings key for the same setting. */
  readonly catalog?: string;
};

const COMPUTER_PAGE_TRAIL = `Your computer › ${ComputerPageCopy.power.label}`;

/** Non-settings screens discoverable from Settings search so searching "automation" finds Automations. */
const SETTINGS_SEARCH_SCREENS: readonly SettingsSearchScreenEntry[] = [
  {
    key: 'screen:automations',
    route: 'Automations',
    title: AutomationsCopy.title,
    breadcrumb: AutomationsCopy.settingsSearchBreadcrumb,
    description: AutomationsCopy.settingsSearchDescription,
    keywords: ['automation', 'automations', 'automate', 'schedule', 'scheduled', 'cron', 'runs', 'triage', 'pause', 'resume', 'run now'],
  },
  // The computer's own page › Power and memory (machine-form/ComputerPowerSection.tsx).
  {
    key: 'screen:keepAwakeAlways',
    route: 'ComputerPage',
    title: ComputerPageCopy.power.keepAwakeAlways.label,
    breadcrumb: COMPUTER_PAGE_TRAIL,
    description: "Your phone can always reach it; the screen still turns off.",
    keywords: ['sleep', 'awake', 'stay on'],
    catalog: 'keepAwakeAlways',
  },
  {
    key: 'screen:memoryGuardEnabled',
    route: 'ComputerPage',
    title: ComputerPageCopy.power.memoryGuardEnabled.label,
    breadcrumb: COMPUTER_PAGE_TRAIL,
    description: 'Before memory runs out, Ghostex stops what an agent started that uses the most.',
    keywords: ['memory guard', 'out of memory', 'ram', 'oom'],
    catalog: 'memoryGuardEnabled',
  },
  {
    key: 'screen:memoryGuardNotify',
    route: 'ComputerPage',
    title: ComputerPageCopy.power.memoryGuardNotify.label,
    breadcrumb: COMPUTER_PAGE_TRAIL,
    description: 'A notification whenever Ghostex stops something to free memory. Shown while that is on.',
    keywords: ['memory guard', 'out of memory'],
    catalog: 'memoryGuardNotify',
  },
];

function pageTrail(page: SettingsPageId): string {
  const parent = SUB_PAGE_PARENT[page];
  return parent === undefined
    ? SETTINGS_PAGES[page].title
    : `${SETTINGS_PAGES[parent].title} › ${SETTINGS_PAGES[page].title}`;
}

/** Every word a row is found by: the phone's, and the desktop's for the same setting. */
function entryTexts(entry: SettingsSearchEntry): { titles: string[]; names: string[]; prose: string[] } {
  const desktop = entry.catalog === undefined ? undefined : DESKTOP_SETTINGS_WORDS[entry.catalog];
  return {
    titles: [entry.title, ...(desktop === undefined ? [] : [desktop.title])],
    names: [
      entry.group ?? '',
      entry.formerGroup ?? '',
      ...(entry.options ?? []),
      ...(entry.keywords ?? []),
      ...(desktop === undefined ? [] : [...desktop.options, ...desktop.keywords]),
    ],
    prose: [entry.description ?? '', ...(desktop === undefined ? [] : [desktop.subtitle])],
  };
}

/**
 * How well `texts` match, best first, or null: a title starting with the words (or one of its words starting with
 * them), a title the words find (fuzzyMatch.ts), then any other word of the row. A title only holding the words
 * inside a word ("Workspaces" for "spaces") no longer counts (CDXC:Settings 2026-11-15 in fuzzyMatch.ts).
 */
function rank(
  query: string,
  pattern: SearchPattern,
  titles: readonly string[],
  names: readonly string[],
  prose: readonly string[],
): number | null {
  const lower = query.toLowerCase();
  const lowered = titles.map((title) => title.toLowerCase());
  if (lowered.some((title) => title.startsWith(lower) || title.includes(` ${lower}`))) return 0;
  if (anyMatches(pattern, titles)) return 2;
  if (anyMatches(pattern, names) || anyMatches(pattern, prose, true)) return 3;
  return null;
}

/** Former page names and search aliases so renamed pages (e.g. Interface -> Themes) still appear as page cards. */
const PAGE_SEARCH_ALIASES: Partial<Record<SettingsPageId, readonly string[]>> = {
  theme: ['Interface', 'Appearance'],
  broadcast: ['Screenshot mode', 'Stream', 'Privacy'],
  about: ['Privacy & Analytics', 'Analytics', 'Telemetry', 'Anonymous', 'Do Not Track', 'Licences', 'Version'],
  devices: ['Connection', 'Computers'],
  dictation: ['Voice', 'Dictate'],
  voiceAgent: ['Voice', 'Calls'],
  phoneDictation: ['Voice', 'Dictate'],
  phoneVoiceAgent: ['Voice', 'Calls', 'Waiting music'],
  notifications: ['Live Activity', 'Alerts', 'Sounds'],
  coordinators: ['Orchestrators', 'Threads'],
  collab: ['Collab'],
  agentsHub: ['Skills', 'AGENTS.md', 'CLAUDE.md', 'Instructions', 'Rules', 'Hooks', 'Subagents'],
};

/**
 * The Settings pages and rows `query` finds, best first, among `pages` (the pages this phone lists, in its order:
 * another page's rows are left out). A blank query finds nothing. `sidebarView` is the sidebar chosen in Sidebar &
 * Sessions, which decides where a Unified-only row's result leads.
 */
export function searchSettings(
  query: string,
  pages: readonly SettingsPageId[],
  sidebarView: SidebarOrganization['sidebarView'],
  advanced = false,
  terminalView = false,
): SettingsSearchResult[] {
  const trimmed = searchTrim(query);
  if (trimmed === '') return [];
  const pattern = new SearchPattern(trimmed);
  const order = new Map(pages.map((page, index) => [page, index]));
  const ranked: { result: SettingsSearchResult; rank: number; order: number }[] = [];

  pages.forEach((page, index) => {
    const meta = SETTINGS_PAGES[page];
    const score = rank(trimmed, pattern, [meta.title], PAGE_SEARCH_ALIASES[page] ?? [], []);
    if (score === null) return;
    ranked.push({
      result: { key: `page:${page}`, title: meta.title, breadcrumb: 'Settings', description: meta.description, page },
      rank: score,
      order: index * 1000 - 1,
    });
  });

  SETTINGS_SEARCH_ENTRIES.forEach((entry, index) => {
    if (!advanced && entry.catalog === 'chatQueueWhileWorking') return;
    // Only on the Chat page while a saved Terminal choice stands (CDXC:SessionChat 2026-11-24 in ChatPage.tsx).
    if (!terminalView && entry.catalog === 'preferredAgentInterface') return;
    const pageOrder = order.get(SUB_PAGE_PARENT[entry.page] ?? entry.page);
    if (pageOrder === undefined) return;
    const { titles, names, prose } = entryTexts(entry);
    const score = rank(trimmed, pattern, titles, names, prose);
    if (score === null) return;
    const desktop = entry.catalog === undefined ? undefined : DESKTOP_SETTINGS_WORDS[entry.catalog];
    const trail = pageTrail(entry.page);
    const group = entry.group;
    const elsewhere = sidebarView === 'project' ? entry.unifiedOnly : undefined;
    const target = entry.anchor === undefined ? row(entry.title) : entry.anchor;
    ranked.push({
      result: {
        key: `row:${index}`,
        title: entry.title,
        breadcrumb: group === undefined || group === entry.title ? trail : `${trail} › ${group}`,
        description: elsewhere?.projectDescription ?? entry.description ?? desktop?.subtitle ?? '',
        page: entry.page,
        focus:
          elsewhere === undefined
            ? { section: entry.section, target }
            : { section: entry.section, target, standIn: elsewhere.standIn },
      },
      rank: score,
      order: pageOrder * 1000 + index,
    });
  });

  SETTINGS_SEARCH_SCREENS.forEach((screen, index) => {
    const desktop = screen.catalog === undefined ? undefined : DESKTOP_SETTINGS_WORDS[screen.catalog];
    const score = rank(
      trimmed,
      pattern,
      desktop === undefined ? [screen.title] : [screen.title, desktop.title],
      [...screen.keywords, ...(desktop?.keywords ?? [])],
      [screen.description],
    );
    if (score === null) return;
    ranked.push({
      result: {
        key: screen.key,
        title: screen.title,
        breadcrumb: screen.breadcrumb,
        description: screen.description,
        route: screen.route,
      },
      rank: score,
      order: -1000 + index,
    });
  });

  return ranked.sort((a, b) => a.rank - b.rank || a.order - b.order).map((entry) => entry.result);
}
