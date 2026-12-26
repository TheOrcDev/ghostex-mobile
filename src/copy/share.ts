/**
 * The share picker's New chat row. Kept apart from src/copy.ts so that file stays under the size limit; the same rules
 * apply (no em dashes).
 */

import { localized } from '../i18n';

export const ShareNewChatCopy = localized({
  noChats: 'No chats yet.',
  row: 'New chat in…',
  rowDetail: 'Pick a project. Nothing is sent until you send it.',
  pickProject: 'Choose a project',
  starting: 'Starting the new chat…',
  noChatAgent: 'This computer has no agent with a chat. Pick another project or a chat below.',
  notInstalled: "The project's agent isn't installed on that computer. Pick another project or a chat below.",
  failed: "Couldn't start the new chat. Try again, or pick a chat below.",
} as const);
