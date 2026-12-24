/**
 * Settings › Permissions and the level sheet after pairing: the same three levels and notice as the
 * computer's Settings > Permissions and its onboarding step (apps/desktop/src/app/window/onboarding/permissions_step.rs
 * in the Ghostex repo), in the phone's words.
 */

import { localized } from '../i18n';
import type { PermissionLevel } from '../settings/permissionLevel';

export const PermissionsCopy = localized({
  title: 'Agent Permissions',
  pageDetail: 'How agents ask before acting on each computer',
  computerLabel: 'Computer',
  levelSection: 'Level',
  levelCaption: (computer: string) => `How every agent on ${computer} asks before acting.`,
  recommended: 'Recommended',
  custom: 'Custom',
  customNote: (computer: string) =>
    `Some switches on ${computer} no longer match this level. Pick a level to set them all again.`,
  footer:
    'Pairing and Collab approvals always ask. Delete checks, folder trust and project levels are on the computer, in Settings › Agent Permissions.',
  noComputers: 'Pair a computer to set how its agents ask.',
  saving: 'Saving…',
  failed: 'Level not changed',
  savedTitle: 'Permission level set',
  levels: {
    'ask-everything': {
      label: 'Ask for everything',
      detail: 'Asks before edits, file copies, shell commands, trusting a new folder, and leaving plan mode.',
    },
    'ask-risky': {
      label: 'Ask for risky things',
      detail:
        'Allows reads, edits, builds, and tests inside your project. Asks before risky commands, deletes, or changing files outside your project.',
    },
    'skip-permissions': {
      label: 'Skip permissions',
      detail:
        'Allows edits, commands, file copies, folder trust, and plan-to-edit switches automatically. Delete commands are checked by the supervisor model first.',
    },
  } satisfies Record<PermissionLevel, { label: string; detail: string }>,
  notice: {
    title: 'Turn on Skip permissions?',
    body: 'Agents will edit and copy files, trust your project folders, leave plan mode, and run commands without asking you first.',
    responsibilityLabel: 'Your responsibility',
    responsibility: 'Back up your data and run agents in a sandbox or Cloud Box when working with untrusted code.',
    checkedLabel: 'Still checked',
    checked:
      'Delete commands go to the supervisor model first. Removing your home, system, or project folder is always blocked.',
    asksLabel: 'Still asks you',
    asks: 'Pairing a phone or computer, Easy Connect, Collab shares, private secret cards, and an agent changing which model threads use, turning on a feature or waking a computer.',
    presence: (ios: boolean) => `Turning this on asks for ${ios ? 'Face ID' : 'your fingerprint'} first.`,
    cancel: 'Cancel',
    confirm: 'Use Skip permissions',
    reason: 'Turn on Skip permissions',
  },
  agentChanges: {
    title: 'Changes by agents',
    intro: 'What agents changed in Ghostex on this computer.',
    empty: 'Nothing yet. When an agent changes a setting, a feature, a model or a project, it shows here.',
    by: (who: string) => `By ${who}`,
    undoneBy: (who: string) => `Undone by ${who}`,
    undo: 'Undo',
    undoing: 'Undoing…',
    more: (count: number) => `Show ${count} more`,
    fewer: 'Show fewer',
    failed: 'Not undone',
  },
  allowedFolders: {
    title: 'Allowed folders',
    row: (count: number) =>
      count === 0
        ? 'Folders outside the project where Autopilot may change and delete files.'
        : `${count === 1 ? '1 folder' : `${count} folders`} outside the project where Autopilot may change and delete files.`,
    intro: (computer: string) =>
      `Autopilot may change and delete files in these folders on ${computer}, as if they were inside the project.`,
    empty: 'No folders yet. Add one, and Autopilot may clean it up.',
    add: 'Add folder',
    entry: 'New folder',
    placeholder: '~/Library/Caches/my-build-tool',
    remove: (folder: string) => `Remove ${folder}`,
    footer: (computer: string) =>
      `Type a folder's path on ${computer}; ~ is its home folder. Keys, logins and settings files stay protected inside these folders. Only you can add a folder; agents can't.`,
    refused: "Your home folder and the top folder of the disk can't be allowed. Pick a folder inside them.",
    failed: 'Folders not changed',
  },
  sheet: {
    title: (computer: string) => `How should agents on ${computer} ask?`,
    body: 'Pick a level. You can change it anytime in Settings › Agent Permissions.',
    continue: 'Continue',
  },
});
