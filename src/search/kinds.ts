/**
 * The kinds the search's chips pick from: the desktop's kinds in its order, without Commands, whose rows are the
 * desktop's own. What is typed stays while the kind changes.
 */

import { SearchCopy } from '../copy/search';

export type SearchKind = 'all' | 'chats' | 'projects' | 'files' | 'inbox' | 'settings' | 'prompts';

export const SEARCH_KINDS: readonly SearchKind[] = [
  'all',
  'chats',
  'projects',
  'files',
  'inbox',
  'settings',
  'prompts',
];

export function kindLabel(kind: SearchKind): string {
  return SearchCopy.kinds[kind];
}
