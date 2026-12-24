/**
 * Android's words where the iPhone's name iOS, the Live Activity or its widgets (Settings › Notifications), and the
 * names Android's own settings show for Ghostex's notification channels (`src/notifications/androidChannels.ts`).
 */

import { localized } from '../i18n';

export const AndroidNotificationsCopy = localized({
  limit:
    'Ghostex can notify you only while it is running. If you exit it or Android stops it, nothing arrives until you open Ghostex again. The bell on the Sessions screen then shows what needs you, what finished and what failed.',
  pushCaption:
    'A computer that accepted this phone also notifies you while Ghostex is closed, and follows these choices. An older Ghostex on a computer can still send a kind set to Silent or Off, with sound. Android decides when a notification arrives, and one can come late or not at all, for example while battery saving limits Ghostex.',
  blockedTitle: 'Blocked in Android Settings',
  blockedText:
    'Android doesn’t allow Ghostex to notify you, so the choices below have no effect. Turn on notifications for Ghostex in Android Settings.',
  openSettings: 'Open Android Settings',
  approvalsDetail: 'An agent needs your permission to run a command or edit a file.',
  kindsCaption:
    'Turned-off kinds stay quiet even when an agent waits; check the ongoing notification or the bell. Silent shows a notice without sound. Security notices never turn off and follow Approvals’ sound; an older Ghostex on a computer can still play a sound for them. Nothing notifies for a session open on screen, or for an agent starting or working.',
  quietHours: 'For quiet hours, use Do Not Disturb in Android Settings: it keeps Ghostex’s alerts quiet until it ends.',
  testFailed: 'Android did not take the test notification. Check the notifications of Ghostex in Android Settings.',
  sessionNamesToggle: 'Show session names',
  sessionNamesCaption:
    'Alerts lead with the session’s name, as in the Sessions list, instead of the agent’s. Anyone who sees your lock screen can read the names.',
  hideProjectNamesCaption:
    'Omits folder and project names from alerts. Turning this on shows only the agent or session name.',
  quietWhileAtComputerCaption:
    'Pauses alerts from your computers while you are typing, clicking or focusing Ghostex on a connected computer. They resume after 2 minutes away. Approval requests and alerts to check an action was you still go through.',
} as const);

export const AndroidChannelsCopy = localized({
  finished: 'Agent finished',
  needsYou: 'Agent needs you',
  silent: 'Silent alerts',
  unnamed: 'Alerts from an older Ghostex',
} as const);
