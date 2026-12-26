/**
 * The Settings pages, and the two lists of the Settings home: the pages that change this phone, and the ones that change
 * a computer. Names follow the desktop Settings where one exists (Themes, Chat, Terminal, Notifications: the desktop
 * files its sounds under Notifications).
 *
 * CDXC:Settings 2026-12-24 DECISION: User (phone Settings pages, Q2450) picked "This phone and your computer": "A switch at the top splits everything in two: what changes this phone, and what changes the computer." Rows are an icon, a name and what it is set to, in cards of related pages, with no description line. A page never mixes the two, so the computer's half of Chat is Agents, and Dictation and Voice Agent are on both lists.
 *
 * CDXC:Settings 2026-12-24 DECISION: User (phone Settings page 2, "Just do your most recommended here for all of this ... I trust your recommendations here. Please go ahead and implement"): what stays, moves, merges or leaves the phone. Each moved row's file says where it went; the ones that are now only on the computer are in search/computerOnlySettings.ts, and "A setting that becomes computer only keeps working the way it is set now."
 */

import { localized } from '../../i18n';
import { ANDROID_SELF_UPDATE_ENABLED } from '../../config/featureFlags';
import { DemoCopy } from '../../demo/copy';
import {
  LicencesCopy,
  NotificationSoundsCopy,
  NotificationsCopy,
} from '../../copy';
import { CrashReportsSettingsCopy } from '../../copy/crashReports';
import { MacPermissionsCopy } from '../../copy/macPermissions';
import { PastRecordingsCopy } from '../../copy/pastRecordings';
import { CRASH_REPORTS_IN_SETTINGS } from '../../feedback/crashReports';
import { OTA_ENABLED } from '../../updates/overTheAir';
import { VOICE_SUPPORTED } from '../../voice/conversation';
import { NATIVE_MODE_AGENTS, type NativeModeFamily } from '../../settings/nativeModeAgents';
import type { SettingsIconName } from './settingsIcons';

/** The page of one agent, opened from Settings › Agents. */
export type AgentPageId = `agent-${NativeModeFamily}`;

export type SettingsPageId =
  | 'updates'
  | 'experience'
  | 'theme'
  | 'sessionsList'
  | 'chat'
  | 'agents'
  | AgentPageId
  | 'dictation'
  | 'voiceAgent'
  | 'phoneDictation'
  | 'phoneVoiceAgent'
  | 'terminal'
  | 'keyboard'
  | 'macPermissions'
  | 'notifications'
  | 'broadcast'
  | 'devices'
  | 'sync'
  | 'mediaGen'
  | 'coordinators'
  | 'permissions'
  | 'autopilot'
  | 'agentsHub'
  | 'connectors'
  | 'collab'
  | 'advanced'
  | 'about'
  | 'demo'
  | 'experienceParts'
  | 'markedHandovers'
  | 'terminalButtons'
  | 'waitingMusicSong'
  | 'readAloudVoice'
  | 'dictateLanguage'
  | 'pastRecordings'
  | 'allowedFolders'
  | 'finishedSound'
  | 'needsYouSound'
  | 'terminalPaletteDark'
  | 'terminalPaletteLight'
  | 'licences'
  | 'crashReports';

// Opened from Settings › Agents, not listed on the Settings home.
const AGENT_PAGES = Object.fromEntries(
  NATIVE_MODE_AGENTS.map(({ family, label }) => [
    `agent-${family}`,
    { title: label, description: 'How it runs, and when its long chats are compacted.' },
  ]),
) as Record<AgentPageId, { title: string; description: string }>;

/**
 * `badge`: a product-state label drawn beside the page's title in the list and on its page ("Beta").
 *
 * CDXC:Connectors 2026-12-11 DECISION: the user asked to mark the Connectors page and the Connectors Hub as Beta for now: a Beta badge beside its title in Settings, its Settings search row and the phone's Connectors screen.
 */
export const SETTINGS_PAGES: Readonly<Record<SettingsPageId, { title: string; description: string; badge?: string }>> =
  localized({
    updates: { title: 'Updates', description: 'The app, the update it runs, and what is waiting.' },
    experience: {
      title: 'Experience',
      description: 'Pick how much the chat box, chat and sidebar show.',
    },
    theme: { title: 'Themes', description: 'Looks, subtle colours, fine-tune roles, and copying from a computer.' },
    sessionsList: {
      title: 'Sessions',
      description: 'How the sessions list is organized.',
    },
    chat: { title: 'Chat', description: 'How chats look and read on this phone.' },
    agents: { title: 'Agents', description: 'Which agent new chats start with, and how each one runs.' },
    ...AGENT_PAGES,
    dictation: { title: 'Dictation', description: 'How your computer turns what you say into text.' },
    voiceAgent: { title: 'Voice Agent', description: 'The agent you talk to in calls, and what it reads aloud.' },
    phoneDictation: { title: 'Dictation', description: 'What this phone does when you dictate.' },
    phoneVoiceAgent: { title: 'Voice Agent', description: 'The music in calls on this phone.' },
    terminal: { title: 'Terminal', description: 'Font size, screen, tabs and buttons.' },
    keyboard: { title: 'Keyboard', description: 'Command pad, its keys, agent hotkeys and a keyboard you plug in.' },
    notifications: { title: NotificationsCopy.title, description: NotificationsCopy.settings.pageDescription },
    broadcast: { title: 'Broadcast mode', description: 'Hides private things while you stream or record.' },
    devices: {
      title: 'Devices',
      description: CRASH_REPORTS_IN_SETTINGS
        ? CrashReportsSettingsCopy.connectionIntro
        : 'Your computers, their routes, reconnecting and logs.',
    },
    sync: { title: 'Sync', description: 'Carrying Spaces and settings between your computers.' },
    mediaGen: {
      title: 'Media Gen',
      description: 'The gallery, and how much pictures and videos may cost.',
    },
    coordinators: {
      title: 'Coordinators',
      description: 'What threads start on, where they run, and when usage runs low.',
    },
    permissions: { title: 'Agent Permissions', description: 'How agents ask before acting on each computer.' },
    // Listed only while a connected computer is a Mac that sends its list (settings/macPermissions.ts).
    macPermissions: { title: MacPermissionsCopy.title, description: MacPermissionsCopy.pageDetail },
    autopilot: { title: 'Autopilot', description: 'Keep sessions going while you are away, and what it did.' },
    // Settings › Agents Hub (AgentsHubPage.tsx); the chat's Manage skills opens it too.
    agentsHub: {
      title: 'Agents Hub',
      description: 'Skills and instructions for every agent. Ghostex keeps them all in step.',
    },
    // Listed only while a computer has Connectors on (settings/connectors.ts `useConnectorsListed`).
    connectors: {
      title: 'Connectors',
      description: 'What each agent reaches, and connecting apps once for all of them.',
      badge: 'Beta',
    },
    collab: {
      title: 'Shared Chats',
      description: 'An extension: share a chat through a link that opens it in a browser.',
    },
    advanced: { title: 'Advanced', description: 'Older settings most people never change.' },
    about: { title: 'About', description: 'Usage analytics, starring Ghostex, and licences.' },
    demo: { title: DemoCopy.settingsTitle, description: DemoCopy.settingsDescription },
    licences: { title: LicencesCopy.pageTitle, description: LicencesCopy.pageDescription },
    // Opened from Settings › Experience, Chat, Terminal and Voice Agent, not listed on the Settings home.
    experienceParts: { title: 'Change one part', description: 'Each part follows Experience until you change it here.' },
    markedHandovers: { title: 'Marked handovers', description: 'How the chat draws the sections an agent marks.' },
    terminalButtons: {
      title: 'Buttons in the terminal',
      description: "The buttons beside the terminal's text field.",
    },
    waitingMusicSong: {
      title: 'Song',
      description: 'From OpenGameArt, given to the public domain by their authors (CC0).',
    },
    // Opened from Settings › Chat's Read aloud rows, not listed on the Settings home.
    readAloudVoice: { title: 'Read aloud voice', description: "Which of this phone's voices reads replies aloud." },
    // Opened from Settings › Dictation, for the computer picked there; not listed on the Settings home.
    dictateLanguage: { title: 'Language', description: 'The language Dictate listens for.' },
    // The same: the recordings of the computer picked there.
    pastRecordings: { title: PastRecordingsCopy.title, description: PastRecordingsCopy.description },
    // Opened from Settings › Permissions, for the computer picked there; not listed on the Settings home.
    allowedFolders: {
      title: 'Allowed folders',
      description: 'Folders outside the project where Autopilot may change and delete files.',
    },
    // Opened from Settings › Notifications' Sound rows, not listed on the Settings home.
    finishedSound: { title: NotificationSoundsCopy.finished, description: NotificationSoundsCopy.finishedDescription },
    needsYouSound: { title: NotificationSoundsCopy.needsYou, description: NotificationSoundsCopy.needsYouDescription },
    // Opened from Settings › Themes' Terminal palettes rows, not listed on the Settings home.
    terminalPaletteDark: { title: 'Terminal palette in dark mode', description: 'The terminal colours in dark mode.' },
    terminalPaletteLight: {
      title: 'Terminal palette in light mode',
      description: 'The terminal colours in light mode.',
    },
    // Opened from Settings › Devices' Troubleshooting rows (iOS), not listed on the Settings home.
    crashReports: { title: CrashReportsSettingsCopy.title, description: CrashReportsSettingsCopy.pageIntro },
  });

const AGENT_PAGE_IDS = NATIVE_MODE_AGENTS.map(({ family }): AgentPageId => `agent-${family}`);

/** The agent an agent's page is about; null for every other page. */
export function agentPageFamily(page: SettingsPageId): NativeModeFamily | null {
  return NATIVE_MODE_AGENTS.find(({ family }) => page === `agent-${family}`)?.family ?? null;
}

/** What a Settings page changes: this phone, or a computer. */
export type SettingsSide = 'phone' | 'computer';

/** The Settings home's lists: one card per group of pages. */
export const SETTINGS_PAGE_GROUPS: Readonly<Record<SettingsSide, readonly (readonly SettingsPageId[])[]>> = {
  phone: [
    ['experience', 'theme', 'sessionsList', 'chat'],
    ['terminal', 'keyboard', ...(VOICE_SUPPORTED ? (['phoneDictation', 'phoneVoiceAgent'] as const) : [])],
    ['notifications', 'broadcast'],
    [
      'devices',
      ...(ANDROID_SELF_UPDATE_ENABLED || OTA_ENABLED ? (['updates'] as const) : []),
      'demo',
      'advanced',
      'about',
    ],
  ],
  computer: [
    ['agents', 'agentsHub', 'coordinators', 'mediaGen', 'connectors'],
    ['permissions', 'macPermissions', 'autopilot'],
    ...(VOICE_SUPPORTED ? [['dictation', 'voiceAgent'] as const] : []),
    ['collab', 'sync'],
  ],
};

/** Every listed page in the home's order; `demo`, `connectors` and `macPermissions` are listed only while their feature is there. */
export const SETTINGS_PAGE_ORDER: readonly SettingsPageId[] = [
  ...SETTINGS_PAGE_GROUPS.phone,
  ...SETTINGS_PAGE_GROUPS.computer,
].flat();

const COMPUTER_PAGES: ReadonlySet<SettingsPageId> = new Set([
  ...SETTINGS_PAGE_GROUPS.computer.flat(),
  'dictateLanguage',
  'pastRecordings',
  'allowedFolders',
  ...AGENT_PAGE_IDS,
]);

export function settingsPageSide(page: SettingsPageId): SettingsSide {
  return COMPUTER_PAGES.has(page) ? 'computer' : 'phone';
}

/**
 * Whether a page saves on the computer picked at its top (`SettingsComputerButton`). Sync is about all of them at once,
 * and usage analytics is one switch for this phone and that computer.
 */
export function settingsPageUsesComputer(page: SettingsPageId): boolean {
  return page === 'about' || (page !== 'sync' && COMPUTER_PAGES.has(page));
}

export const SETTINGS_PAGE_ICONS: Readonly<Partial<Record<SettingsPageId, SettingsIconName>>> = {
  experience: 'sparkles',
  theme: 'palette',
  sessionsList: 'layout-sidebar',
  chat: 'message-circle',
  terminal: 'terminal-2',
  keyboard: 'keyboard',
  phoneDictation: 'microphone',
  phoneVoiceAgent: 'headset',
  notifications: 'bell',
  broadcast: 'broadcast',
  devices: 'devices',
  updates: 'circle-arrow-up',
  advanced: 'adjustments-horizontal',
  demo: 'test-pipe',
  about: 'info-circle',
  agents: 'code-dots',
  agentsHub: 'book',
  coordinators: 'coordinator-crown-points',
  mediaGen: 'photo',
  connectors: 'plug-connected',
  permissions: 'barrier-block',
  macPermissions: 'brand-apple',
  autopilot: 'plane',
  dictation: 'microphone',
  voiceAgent: 'headset',
  collab: 'users-group',
  sync: 'refresh',
};
