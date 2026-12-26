/**
 * What opening a chat's link says. Kept apart from src/copy.ts so that file stays under the size limit; the same rules
 * apply (no em dashes). The chat's and the computer's name stand on a line of their own above the sentence, so the
 * sentences translate whole.
 * SEE-ALSO: packages/gx-core/src/session_deep_link.rs in the Ghostex repo (the desktop's words for the same outcomes).
 */

import { localized } from '../i18n';

export const ChatLinkCopy = localized({
  brokenTitle: 'This link is broken',
  broken: 'Ask for a new link. Nothing was opened.',
  notConnectedTitle: "Computer isn't connected",
  notConnected: "This chat's computer isn't connected. Connect to it, then open the link again.",
  elsewhereTitle: 'Link is for another computer',
  elsewhere: "That chat isn't on a computer this phone is connected to. Nothing was opened.",
  elsewhereMaybe: "That chat isn't on a connected computer. It may be on one of these, which aren't connected:",
  goneTitle: 'This chat no longer exists',
  gone: "It isn't open on its computer, and it isn't among the closed chats there.",
  unansweredTitle: "Couldn't look up this chat",
  unanswered: "Its computer didn't answer. Nothing was opened; try the link again.",
  startTitle: 'Start this chat?',
  start: "This chat isn't running. Opening it starts its agent.",
  open: 'Open',
  restoreTitle: 'Restore this chat?',
  restore: 'This chat is closed. Restoring it starts its agent again.',
  restoreButton: 'Restore',
  cannotRestoreTitle: "This chat can't be restored",
  cannotRestore: 'It is closed, and its computer has nothing left to bring it back from.',
  restoreFailedTitle: "Couldn't restore this chat",
  restoreFailed: 'Search for it in the chat list to try again.',
  cancel: 'Cancel',
} as const);
