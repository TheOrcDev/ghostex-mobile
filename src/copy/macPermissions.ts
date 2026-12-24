/**
 * Settings › macOS Permissions: the rows, states and names of the computer's Settings > macOS Permissions
 * (packages/gx-protocol/src/mac_permissions.rs in the Ghostex repo), which this list only shows.
 */

import { localized } from '../i18n';

export type MacPermissionId =
  | 'screenshots'
  | 'remoteScreen'
  | 'computerUse'
  | 'spaceo'
  | 'freefall'
  | 'microphone'
  | 'notifications'
  | 'folders'
  | 'startWithMac';

export type MacPermissionGroup = 'screen' | 'voice' | 'files';

export const MacPermissionsCopy = localized({
  title: 'macOS Permissions',
  pageDetail: 'What macOS lets Ghostex do on each Mac',
  computerLabel: 'Mac',
  groups: {
    screen: 'Screen and apps',
    voice: 'Voice and alerts',
    files: 'Files and startup',
  } satisfies Record<MacPermissionGroup, string>,
  rows: {
    screenshots: { title: 'Screenshots', detail: 'Capture, and agents that look at this screen' },
    remoteScreen: { title: 'Remote screen', detail: 'See and use this Mac from your other devices' },
    computerUse: { title: 'Computer Use', detail: 'Agents see, click and type in your apps' },
    spaceo: { title: 'SpaceO', detail: 'Agents use apps on a screen of their own' },
    freefall: { title: 'Freefall', detail: 'Sees your screen, clicks and types when you ask it to' },
    microphone: { title: 'Microphone', detail: 'Dictation and Voice Agent' },
    notifications: { title: 'Notifications', detail: 'Know when an agent finishes or needs you' },
    folders: {
      title: 'All your folders',
      detail: 'Agents open any folder without macOS asking. Includes Mail and Messages.',
    },
    startWithMac: { title: 'Start with this Mac', detail: 'Agents come back by themselves after a restart' },
  } satisfies Record<MacPermissionId, { title: string; detail: string }>,
  states: {
    allowed: 'Allowed',
    notAllowed: 'Not allowed',
    optional: 'Optional',
    outOfDate: 'Out of date',
    needsRestart: 'Needs restart',
    unknown: "Can't check",
  },
  allowThere: (name: string) => `To allow one, open Settings > macOS Permissions in Ghostex on ${name}.`,
  noMac: { title: 'No Mac connected', detail: 'Connect a Mac to see what macOS lets Ghostex do there.' },
  notRead: {
    title: 'Nothing to show yet',
    detail: (name: string) => `Open Ghostex on ${name} once, so it can check what macOS allows.`,
  },
  failed: "Couldn't read the list",
  retry: 'Try again',
});
