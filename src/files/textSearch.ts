/**
 * The project file browser's search inside files (the Text side of its Names / Text switch): gxserver searches the
 * whole project's text (`searchContent` in the project scope) with the engine and the skip rules of the desktop's
 * Search view, and answers every file that has the words with its matching lines. Letter case never matters, as in
 * a new search there. A tap on a line opens the file as source at that line, which is what the desktop shows too.
 *
 * CDXC:Docs SEE-ALSO: packages/project-docs/src/content_search.rs (the engine and its answer) and
 * apps/desktop/src/app/native_docs/project_search.rs (the desktop's Search view).
 */

import { DocsCopy } from '../copy';
import { isRecord } from '../docs/entries';
import { baseName } from '../docs/paths';
import type { BrowserFile } from './list';
import { projectScopeAction, type DocsRpc } from './request';
import { TYPE_FILTERS, type TypeFilter } from './search';

/** Whether the search looks at the files' names or at the text in them. */
export type SearchIn = 'names' | 'text';

/** The matches asked for: enough to scroll through on a phone, and a small answer over a slow connection. */
export const TEXT_MATCH_LIMIT = 300;

/** One match: its line (1-based) and the words around it. */
export type TextMatch = { line: number; before: string; matched: string; after: string };

export type TextMatchFile = { file: BrowserFile; matches: TextMatch[] };

export type TextSearchAnswer = {
  files: TextMatchFile[];
  matchCount: number;
  /** The search stopped at {@link TEXT_MATCH_LIMIT}. */
  capped: boolean;
};

/** A match as gxserver sends it: `[line (0-based), start, end, before, matched, after]`. */
function parseMatch(value: unknown): TextMatch | null {
  if (!Array.isArray(value)) return null;
  const [line, , , before, matched, after] = value as unknown[];
  if (typeof line !== 'number' || typeof matched !== 'string') return null;
  return {
    line: line + 1,
    before: typeof before === 'string' ? before.trimStart() : '',
    matched,
    after: typeof after === 'string' ? after : '',
  };
}

function parseFile(value: unknown): TextMatchFile | null {
  if (!isRecord(value) || typeof value.path !== 'string' || !Array.isArray(value.matches)) return null;
  const { path } = value;
  const matches = value.matches.map(parseMatch).filter((match) => match !== null);
  if (matches.length === 0) return null;
  return { file: { path, name: baseName(path), displayPath: path, size: null, modifiedAt: null }, matches };
}

/** Searches the project's text for `query`, only in files of the picked `types` when there are any. */
export async function searchProjectText(
  rpc: DocsRpc,
  projectId: string,
  query: string,
  types: readonly TypeFilter[],
): Promise<TextSearchAnswer> {
  const extensions = TYPE_FILTERS.filter((filter) => types.includes(filter.id)).flatMap((filter) => filter.extensions);
  let result: Record<string, unknown>;
  try {
    result = await projectScopeAction(rpc, projectId, 'searchContent', {
      query,
      include: extensions.map((extension) => `*.${extension}`).join(','),
      maxMatches: TEXT_MATCH_LIMIT,
    });
  } catch (failure) {
    // A Ghostex from before the search answers that it has no such action.
    if (/unsupported files action/iu.test(failure instanceof Error ? failure.message : '')) {
      throw new Error(DocsCopy.textSearchOld);
    }
    throw failure;
  }
  const files = (Array.isArray(result.files) ? result.files : []).map(parseFile).filter((file) => file !== null);
  return {
    files,
    matchCount: files.reduce((count, { matches }) => count + matches.length, 0),
    capped: result.capped === true,
  };
}
