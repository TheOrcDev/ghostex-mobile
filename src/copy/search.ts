/**
 * The search over everything (src/search/, components/sessions/SessionSearchSheet.tsx), worded as the desktop's. Kept
 * apart from src/copy.ts so that file stays under the size limit; the same rules apply (no em dashes).
 */

import { localized, t } from '../i18n';

export const SearchCopy = localized({
  placeholders: {
    all: 'Search chats, messages, files, settings…',
    chats: 'Search chats and messages…',
    projects: 'Search projects…',
    files: 'Search files…',
    inbox: 'Search the Inbox and Live pages…',
    settings: 'Search settings…',
    prompts: 'Search saved prompts…',
  },
  kindsLabel: 'What to search',
  kinds: {
    all: 'All',
    chats: 'Chats',
    projects: 'Projects',
    files: 'Files',
    inbox: 'Inbox',
    settings: 'Settings',
    prompts: 'Prompts',
  },
  groups: {
    chats: 'Chats',
    messages: 'In messages',
    projects: 'Projects',
    inbox: 'Inbox and Live pages',
    settings: 'Settings',
    files: 'Files',
    bots: 'GBots and automations',
    prompts: 'Saved prompts',
  },
  more: (count: number) => t('{count} more').replace('{count}', String(count)),
  moreLabel: (count: number, group: string) =>
    t('Show {count} more in {group}')
      .replace('{count}', String(count))
      .replace('{group}', () => group),
  closed: 'Closed',
  outside: 'From outside Ghostex',
  waiting: 'Waiting for you',
  livePage: 'Live page',
  gbot: 'GBot',
  automation: 'Automation',
  off: 'Off',
  you: 'You',
  agent: 'Agent',
  searching: 'Searching…',
  filesHint: 'Type a file name to search the files of every project.',
  emptyKind: 'Nothing here yet.',
  notSearchedTitle: 'Some messages were not searched',
  notSearched: (computers: string) => t('No answer from {computers}.').replace('{computers}', () => computers),
  building: (checked: number, total: number) =>
    t('Still reading older chats ({checked} of {total}). Some messages are not found yet.')
      .replace('{checked}', String(checked))
      .replace('{total}', String(total)),
  previewHint: 'Touch and hold to see its messages',
  preview: 'Show preview',
  open: 'Open',
  earlier: 'Earlier messages are in the chat',
  later: 'The chat goes on',
  noMessages: 'No messages to show yet.',
  previewFailed: "This chat's messages could not be read. You can still open it.",
  previewOld: 'The computer needs a newer Ghostex to show messages here. You can still open the chat.',
} as const);
