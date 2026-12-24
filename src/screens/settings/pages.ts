/**
 * The Settings pages listed on the Settings home, in order. Names follow the
 * desktop Settings where one exists (Themes, Chat, Terminal, Notifications:
 * the desktop files its sounds under Notifications).
 */

import { localized } from '../../i18n';
import { ANDROID_SELF_UPDATE_ENABLED } from '../../config/featureFlags';
import { DemoCopy } from '../../demo/copy';
import {
  LicencesCopy,
  LiveActivityCopy,
  NotificationSoundsCopy,
  NotificationsCopy,
} from '../../copy';
import { CrashReportsSettingsCopy } from '../../copy/crashReports';
import { MacPermissionsCopy } from '../../copy/macPermissions';
import { CRASH_REPORTS_IN_SETTINGS } from '../../feedback/crashReports';
import { OTA_ENABLED } from '../../updates/overTheAir';
import { LIVE_ACTIVITY_SUPPORTED } from '../../notifications/liveActivity';
import { VOICE_SUPPORTED } from '../../voice/conversation';

export type SettingsPageId =
  | 'updates'
  | 'experience'
  | 'theme'
  | 'sessionsList'
  | 'chat'
  | 'voice'
  | 'terminal'
  | 'keyboard'
  | 'macPermissions'
  | 'notifications'
  | 'liveActivity'
  | 'connection'
  | 'sync'
  | 'backgroundModel'
  | 'mediaGen'
  | 'coordinators'
  | 'permissions'
  | 'autopilot'
  | 'agentsHub'
  | 'connectors'
  | 'collab'
  | 'advanced'
  | 'privacy'
  | 'demo'
  | 'readAloudVoice'
  | 'dictateLanguage'
  | 'allowedFolders'
  | 'finishedSound'
  | 'needsYouSound'
  | 'terminalPaletteDark'
  | 'terminalPaletteLight'
  | 'licences'
  | 'crashReports';

/**
 * `badge`: a product-state label drawn beside the page's title in the list and on its page ("Beta").
 *
 * CDXC:Connectors 2026-12-11 DECISION: the user asked to mark the Connectors page and the Connectors Hub as Beta for now: a Beta badge beside its title in Settings, its Settings search row and the phone's Connectors screen.
 */
export const SETTINGS_PAGES: Readonly<
  Record<SettingsPageId, { title: string; description: string; badge?: string }>
> = localized({
  updates: { title: 'Updates', description: 'The app, the update it runs, and what is waiting.' },
  experience: {
    title: 'Experience',
    description: 'Pick how much the chat box, chat and sidebar show.',
  },
  theme: { title: 'Themes', description: 'Looks, subtle colours, fine-tune roles, and copying from a computer.' },
  sessionsList: {
    title: 'Sessions',
    description: 'How the sessions list is organized, synced with your computers.',
  },
  chat: { title: 'Chat', description: 'Default agent view and chat detail.' },
  voice: { title: 'Voice', description: 'Dictation with Hex or your key, and the voice agent, on each computer.' },
  terminal: { title: 'Terminal', description: 'Font size, background, screen and tab behavior.' },
  keyboard: { title: 'Keyboard', description: 'Command pad, its keys and agent hotkeys.' },
  // Listed only while a connected computer is a Mac that sends its list (settings/macPermissions.ts).
  macPermissions: { title: MacPermissionsCopy.title, description: MacPermissionsCopy.pageDetail },
  notifications: { title: NotificationsCopy.title, description: NotificationsCopy.settings.pageDescription },
  liveActivity: { title: LiveActivityCopy.pageTitle, description: LiveActivityCopy.pageDescription },
  connection: {
    title: 'Connection',
    description: CRASH_REPORTS_IN_SETTINGS
      ? CrashReportsSettingsCopy.connectionIntro
      : 'Your computers, their routes, reconnecting, memory and logs.',
  },
  sync: { title: 'Sync', description: 'Carrying Spaces and settings between your computers.' },
  backgroundModel: {
    title: 'Background model',
    description: "Small, fast model for Ghostex's automatic and on-demand jobs.",
  },
  mediaGen: {
    title: 'Media Gen',
    description: 'Image, image-edit, and video models, API keys, spending caps, and main computer gallery.',
  },
  coordinators: {
    title: 'Coordinators',
    description: 'What threads start on, when usage runs low, and the playbook.',
  },
  permissions: { title: 'Agent Permissions', description: 'How agents ask before acting on each computer.' },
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
  collab: { title: 'Shared Chats', description: 'An extension: share a chat through a link that opens it in a browser.' },
  advanced: { title: 'Advanced', description: 'Older settings most people never change.' },
  privacy: {
    title: 'Privacy & Analytics',
    description: 'Broadcast mode, anonymous usage analytics, and what Ghostex sends.',
  },
  demo: { title: DemoCopy.settingsTitle, description: DemoCopy.settingsDescription },
  licences: { title: LicencesCopy.pageTitle, description: LicencesCopy.pageDescription },
  // Opened from Settings › Chat's Read aloud rows, not listed on the Settings home.
  readAloudVoice: { title: 'Read aloud voice', description: "Which of this phone's voices reads replies aloud." },
  // Opened from Settings › Voice, for the computer picked there; not listed on the Settings home.
  dictateLanguage: { title: 'Language', description: 'The language Dictate listens for.' },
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
  terminalPaletteLight: { title: 'Terminal palette in light mode', description: 'The terminal colours in light mode.' },
  // Opened from Settings › Connection's Troubleshooting rows (iOS), not listed on the Settings home.
  crashReports: { title: CrashReportsSettingsCopy.title, description: CrashReportsSettingsCopy.pageIntro },
});

export const SETTINGS_PAGE_ORDER: readonly SettingsPageId[] = [
  ...(ANDROID_SELF_UPDATE_ENABLED || OTA_ENABLED ? (['updates'] as const) : []),
  'experience',
  'theme',
  'sessionsList',
  'chat',
  ...(VOICE_SUPPORTED ? (['voice'] as const) : []),
  'terminal',
  'keyboard',
  'macPermissions',
  'notifications',
  ...(LIVE_ACTIVITY_SUPPORTED ? (['liveActivity'] as const) : []),
  'connection',
  'sync',
  'backgroundModel',
  'mediaGen',
  'coordinators',
  'permissions',
  'autopilot',
  'agentsHub',
  'connectors',
  'collab',
  'advanced',
  'privacy',
  'licences',
];
