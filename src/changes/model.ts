/**
 * The phone's Changes screen data: gxserver's `changesDiff` patch split into files, hunks and lines
 * with their file line numbers, the word-level span that changed inside a replaced line, the syntax
 * tokens of a line, and the flat rows the screen's list draws.
 *
 * CDXC:Changes 2026-10-25 WHY:
 * The parse, the word-level marks and the tokenizer are line-for-line ports of the desktop Changes
 * tab's (`native_changes/model.rs` `parse_patch`, `mark_word_changes`, and `tokens.rs`), so a
 * diff reads the same on both. They stay in TypeScript rather than a shared Rust core because the
 * phone has no Changes core through UniFFI and the desktop's lives in the app crate; positions here
 * are UTF-16 indices (JavaScript strings) where the desktop's are byte ranges.
 * SEE-ALSO: apps/desktop/src/app/native_changes/model.rs, apps/desktop/src/app/native_changes/tokens.rs
 */

/**
 * `branch` compares with `ChangesCompare.branch` and `commit` shows `ChangesCompare.commit` alone
 * (gxserver `ChangesScope::Branch` and `Commit`).
 *
 * CDXC:Changes 2026-12-03 DECISION:
 * User (28 Nov chat features page, Q5407 "Diff against a chosen branch or one commit", Build now;
 * 3 Dec Q5914 "In the scope menu", Q5915 "Same on the phone now"). The scope menu adds Against a
 * branch and One commit, each opening a filterable list, as the desktop's
 * (apps/desktop/src/app/native_changes/render.rs).
 */
export type ChangesScope = 'main' | 'uncommitted' | 'branch' | 'commit';

/** One commit the One commit list offers (`changesRefs`). */
export type ChangesRefCommit = { sha: string; short: string; subject: string; author: string; date: string };

/** What Against a branch and One commit pick from (gxserver `changesRefs`). */
export type ChangesRefs = {
  branches: { name: string; remote: boolean }[];
  commits: ChangesRefCommit[];
};

/** The branch or commit a `branch` or `commit` scope reads. */
export type ChangesCompare = { branch: string | null; commit: ChangesRefCommit | null };

export function changesRefsFrom(answer: unknown): ChangesRefs {
  const record = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  const objects = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value)
      ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      : [];
  const text = (item: Record<string, unknown>, key: string): string =>
    typeof item[key] === 'string' ? (item[key] as string) : '';
  return {
    branches: objects(record.branches)
      .map((item) => ({ name: text(item, 'name'), remote: item.remote === true }))
      .filter((branch) => branch.name.length > 0),
    commits: objects(record.commits)
      .map((item) => ({
        sha: text(item, 'sha'),
        short: text(item, 'short'),
        subject: text(item, 'subject'),
        author: text(item, 'author'),
        date: text(item, 'date'),
      }))
      .filter((commit) => commit.sha.length > 0),
  };
}
export type FileStatus = 'added' | 'deleted' | 'modified';
export type LineKind = 'context' | 'added' | 'removed';

export type HunkLine = {
  kind: LineKind;
  old: number | null;
  new: number | null;
  /** The line without its `+`, `-` or space marker. */
  text: string;
  /** The part of `text` that differs from the line it replaced (or was replaced by), as [start, end). */
  changed: [number, number] | null;
};

export type Hunk = {
  /** The `@@ … @@` line. */
  header: string;
  /** The function git names after the header, when it names one. */
  context: string;
  oldStart: number;
  oldCount: number;
  lines: HunkLine[];
};

export type ChangedFile = {
  path: string;
  status: FileStatus;
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: Hunk[];
  /** Large branch summaries keep the patch instead of one JS object per line. */
  deferredPatch?: string;
  /** Left out of the patch because it is too large (`tooLargePaths`). */
  tooLarge: boolean;
};

/** One repo of a project that spans several (`changesDiff`'s `repos`), drawn as a header over its files. */
export type RepoGroup = {
  name: string;
  /** Its place in the project, the front of its files' paths (`api`, `../lib`, empty for the project folder's own repo). */
  rel: string;
  branch: string | null;
};

export type ChangesData = {
  /** Large patches start with the file list and expand one file at a time. */
  paged: boolean;
  files: ChangedFile[];
  /** The repos of a project that spans several, in the project's order; empty for one repo. */
  repos: RepoGroup[];
  /** The files with uncommitted work (`uncommittedPaths`), what a Commit takes. */
  uncommittedPaths: string[];
  baseLabel: string;
  branch: string | null;
  onDefaultBranch: boolean;
  truncated: boolean;
  additions: number;
  deletions: number;
  /**
   * The files gxserver names as tests (`testPaths`, gx-core's `is_test_file`), or null from a
   * computer too old to send them, which leaves the Hide test files button off the toolbar.
   */
  testPaths: ReadonlySet<string> | null;
  /** How many test files `withoutTestFiles` left out. */
  hiddenTests: number;
};

/**
 * What `changesDiff` answered: a repository's changes, or the project is not a Git repository
 * (`gitMissing`: its computer has no Git at all, so nobody can tell).
 */
export type ChangesAnswer = { kind: 'repo'; data: ChangesData } | { kind: 'notRepo'; gitMissing: boolean };

export function fileName(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? path : path.slice(slash + 1);
}

export function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash + 1);
}

/**
 * The repo a project path is in: the one with the longest place in front of it. A path that IS a
 * repo's place (a submodule's pointer) belongs to the repo holding it.
 */
export function repoIndexOf(repos: readonly RepoGroup[], path: string): number {
  let best = -1;
  repos.forEach((repo, index) => {
    const inside = repo.rel.length === 0 || path.startsWith(`${repo.rel}/`);
    if (inside && (best < 0 || repo.rel.length > repos[best].rel.length)) best = index;
  });
  return best;
}

/** How many repos the given paths touch. */
export function repoCount(repos: readonly RepoGroup[], paths: readonly string[]): number {
  return new Set(paths.map((path) => repoIndexOf(repos, path)).filter((index) => index >= 0)).size;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function changesAnswerFrom(answer: unknown): ChangesAnswer {
  const record = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  if (record.isRepo === false) return { kind: 'notRepo', gitMissing: record.gitMissing === true };
  const text = (key: string): string | null => (typeof record[key] === 'string' ? (record[key] as string) : null);
  const patch = text('patch') ?? '';
  const large = patch.length > 128 * 1024 || hasManyLines(patch);
  const files = large ? summarizePatch(patch) : parsePatch(patch);
  for (const path of stringList(record.tooLargePaths)) {
    files.push({ path, status: 'added', binary: true, additions: 0, deletions: 0, hunks: [], tooLarge: true });
  }
  const repos: RepoGroup[] =
    record.multiRepo === true && Array.isArray(record.repos)
      ? record.repos.map((repo) => {
          const item = typeof repo === 'object' && repo !== null ? (repo as Record<string, unknown>) : {};
          return {
            name: typeof item.name === 'string' ? item.name : '',
            rel: typeof item.rel === 'string' ? item.rel : '',
            branch: typeof item.branch === 'string' ? item.branch : null,
          };
        })
      : [];
  if (repos.length > 0) {
    // Each repo's files together, in the project's order of repos (a stable sort keeps git's order inside).
    const order = (path: string): number => {
      const index = repoIndexOf(repos, path);
      return index < 0 ? repos.length : index;
    };
    files.sort((a, b) => order(a.path) - order(b.path));
  }
  return {
    kind: 'repo',
    data: {
      files,
      paged: large || files.length > 40,
      repos,
      uncommittedPaths: stringList(record.uncommittedPaths),
      baseLabel: text('baseLabel') ?? 'HEAD',
      branch: text('branch'),
      onDefaultBranch: record.onDefaultBranch === true,
      truncated: record.truncated === true,
      additions: files.reduce((sum, file) => sum + file.additions, 0),
      deletions: files.reduce((sum, file) => sum + file.deletions, 0),
      testPaths: Array.isArray(record.testPaths) ? new Set(stringList(record.testPaths)) : null,
      hiddenTests: 0,
    },
  };
}

/**
 * The diff without its test files, with the counts of what is left (the desktop's Hide test files,
 * apps/desktop/src/app/native_changes/test_files.rs).
 */
export function withoutTestFiles(data: ChangesData): ChangesData {
  const tests = data.testPaths;
  if (tests === null || tests.size === 0) return data;
  const files = data.files.filter((file) => !tests.has(file.path));
  if (files.length === data.files.length) return data;
  return {
    ...data,
    files,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
    hiddenTests: data.files.length - files.length,
  };
}

/** `@@ -a,b +c,d @@ context`: the old start and count, and the context after the second `@@`. */
function hunkHeader(header: string): { oldStart: number; oldCount: number; context: string } {
  const match = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@ ?(.*)$/u.exec(header);
  if (match === null) return { oldStart: 0, oldCount: 0, context: '' };
  return {
    oldStart: Number(match[1]),
    oldCount: match[2] === undefined ? 1 : Number(match[2]),
    context: (match[3] ?? '').trim(),
  };
}

function newStart(header: string): number {
  const match = /^@@ -\d+(?:,\d+)? \+(\d+)/u.exec(header);
  return match === null ? 0 : Number(match[1]);
}

/** `diff --git a/x b/x`: the path after ` b/`. */
function pathFromDiffLine(line: string): string {
  const rest = line.startsWith('diff --git ') ? line.slice('diff --git '.length) : line;
  const index = rest.indexOf(' b/');
  return index >= 0 ? rest.slice(index + 3) : rest.replace(/^a\//u, '');
}

function hasManyLines(patch: string): boolean {
  let offset = 0;
  for (let count = 0; count < 1500; count += 1) {
    const end = patch.indexOf('\n', offset);
    if (end < 0) return false;
    offset = end + 1;
  }
  return true;
}

/** Read headers with the normal parser. After the first @@ only the line markers
 * matter for the file list, including in later hunks. Avoid splitting a whole
 * branch into strings and allocating every hunk before the first frame. */
function summarizePatch(patch: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  for (let start = 0; start < patch.length;) {
    const end = patch.indexOf('\ndiff --git ', start);
    const part = end < 0 ? patch.slice(start) : patch.slice(start, end);
    start = end < 0 ? patch.length : end + 1;
    const body = part.indexOf('\n@@');
    const [file] = parsePatch(body < 0 ? part : part.slice(0, body));
    if (!file) continue;
    if (body >= 0) {
      file.deferredPatch = part;
      for (let i = body; i >= 0; i = part.indexOf('\n', i + 1)) {
        if (part[i + 1] === '+') file.additions += 1;
        if (part[i + 1] === '-') file.deletions += 1;
      }
    }
    files.push(file);
  }
  return files;
}

export function expandFile(data: ChangesData, path: string): ChangesData {
  const index = data.files.findIndex((file) => file.path === path);
  const patch = data.files[index]?.deferredPatch;
  if (!patch) return data;
  const files = data.files.slice();
  files[index] = parsePatch(patch)[0];
  return { ...data, files };
}

export function parsePatch(patch: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  let oldLine = 0;
  let newLine = 0;
  const lines = patch.split('\n');
  // A trailing newline leaves one empty string that is not a line.
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  for (const raw of lines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('diff --git ')) {
      files.push({
        path: pathFromDiffLine(line),
        status: 'modified',
        binary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
        tooLarge: false,
      });
      continue;
    }
    const file = files[files.length - 1];
    if (file === undefined) continue;
    if (line.startsWith('@@')) {
      const header = hunkHeader(line);
      oldLine = header.oldStart;
      newLine = newStart(line);
      file.hunks.push({ header: line, ...header, lines: [] });
      continue;
    }
    const hunk = file.hunks[file.hunks.length - 1];
    if (hunk === undefined) {
      if (line.startsWith('new file mode')) file.status = 'added';
      else if (line.startsWith('deleted file mode')) file.status = 'deleted';
      else if (line.startsWith('Binary files') || line.startsWith('GIT binary patch')) file.binary = true;
      else if (line.startsWith('+++ b/')) file.path = line.slice('+++ b/'.length);
      continue;
    }
    const marker = line.charAt(0);
    // `\ No newline at end of file` and stray lines carry no file line.
    if (marker !== '+' && marker !== '-' && marker !== ' ') continue;
    const text = line.slice(1);
    if (marker === ' ') {
      hunk.lines.push({ kind: 'context', old: oldLine, new: newLine, text, changed: null });
      oldLine += 1;
      newLine += 1;
    } else if (marker === '+') {
      hunk.lines.push({ kind: 'added', old: null, new: newLine, text, changed: null });
      newLine += 1;
      file.additions += 1;
    } else {
      hunk.lines.push({ kind: 'removed', old: oldLine, new: null, text, changed: null });
      oldLine += 1;
      file.deletions += 1;
    }
  }
  for (const file of files) for (const hunk of file.hunks) markWordChanges(hunk.lines);
  return files;
}

/**
 * Pairs each run of removed lines with the added lines after it and marks, in each pair, the
 * middle part that differs (the common start and end stay plain). A line with nothing in common
 * with its partner is left unmarked: the whole row's tint already says it changed.
 */
function markWordChanges(lines: HunkLine[]): void {
  let index = 0;
  while (index < lines.length) {
    if (lines[index].kind !== 'removed') {
      index += 1;
      continue;
    }
    const removedStart = index;
    while (index < lines.length && lines[index].kind === 'removed') index += 1;
    const addedStart = index;
    while (index < lines.length && lines[index].kind === 'added') index += 1;
    const pairs = Math.min(addedStart - removedStart, index - addedStart);
    for (let offset = 0; offset < pairs; offset += 1) {
      const oldLine = lines[removedStart + offset];
      const newLine = lines[addedStart + offset];
      const [oldRange, newRange] = differingMiddle(oldLine.text, newLine.text);
      const keepsSomething =
        oldRange[1] - oldRange[0] < oldLine.text.length || newRange[1] - newRange[0] < newLine.text.length;
      if (!keepsSomething) continue;
      if (oldRange[1] > oldRange[0]) oldLine.changed = oldRange;
      if (newRange[1] > newRange[0]) newLine.changed = newRange;
    }
  }
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function differingMiddle(oldText: string, newText: string): [[number, number], [number, number]] {
  const shorter = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < shorter && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) prefix += 1;
  // Never split a surrogate pair.
  if (prefix > 0 && isHighSurrogate(oldText.charCodeAt(prefix - 1))) prefix -= 1;
  let suffix = 0;
  const room = shorter - prefix;
  while (
    suffix < room &&
    oldText.charCodeAt(oldText.length - 1 - suffix) === newText.charCodeAt(newText.length - 1 - suffix)
  ) {
    suffix += 1;
  }
  if (suffix > 0 && isHighSurrogate(oldText.charCodeAt(oldText.length - suffix - 1))) suffix -= 1;
  return [
    [prefix, oldText.length - suffix],
    [prefix, newText.length - suffix],
  ];
}

// ---------------------------------------------------------------------------
// Syntax tokens (desktop `tokens.rs`).
// ---------------------------------------------------------------------------

export type TokenKind =
  'attribute' | 'comment' | 'function' | 'keyword' | 'literal' | 'number' | 'operator' | 'plain' | 'string' | 'type';

const KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'defer',
  'do',
  'else',
  'enum',
  'export',
  'extension',
  'final',
  'for',
  'from',
  'func',
  'function',
  'guard',
  'if',
  'implements',
  'import',
  'in',
  'interface',
  'let',
  'mut',
  'new',
  'override',
  'package',
  'private',
  'protected',
  'protocol',
  'public',
  'return',
  'static',
  'struct',
  'super',
  'switch',
  'throws',
  'throw',
  'try',
  'type',
  'var',
  'where',
  'while',
]);

const LITERALS = new Set(['false', 'nil', 'null', 'None', 'self', 'Self', 'this', 'true', 'undefined']);

const PRIMITIVE_TYPES = new Set([
  'Array',
  'Bool',
  'Boolean',
  'Date',
  'Dictionary',
  'Double',
  'Float',
  'Int',
  'Map',
  'Number',
  'Object',
  'Set',
  'String',
  'Void',
]);

const isSpace = (ch: string | undefined): boolean => ch === ' ' || ch === '\t';
const isIdentifierStart = (ch: string | undefined): boolean => ch !== undefined && /[A-Za-z_$]/u.test(ch);
const isIdentifierPart = (ch: string | undefined): boolean => ch !== undefined && /[A-Za-z0-9_$]/u.test(ch);
const isOperator = (ch: string | undefined): boolean => ch !== undefined && '{}[]().,:;?<>+=*/%!&|^~-'.includes(ch);
const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= '0' && ch <= '9';
const isNumberPart = (ch: string | undefined): boolean => ch !== undefined && /[0-9A-Fa-f._xXoObB]/u.test(ch);

export type Token = { start: number; end: number; kind: TokenKind };

/** The code's tokens as [start, end) ranges of `text`; they never overlap and cover it in order. */
export function tokenizeLine(text: string): Token[] {
  const tokens: Token[] = [];
  const end = text.length;
  let index = 0;
  const push = (start: number, stop: number, kind: TokenKind) => tokens.push({ start, end: stop, kind });
  while (index < end) {
    const ch = text[index];
    const start = index;
    if (isSpace(ch)) {
      while (isSpace(text[index])) index += 1;
      push(start, index, 'plain');
      continue;
    }
    if (ch === '/' && text[index + 1] === '/') {
      push(start, end, 'comment');
      break;
    }
    if (ch === '/' && text[index + 1] === '*') {
      let cursor = index + 2;
      while (cursor < end && !(text[cursor] === '*' && text[cursor + 1] === '/')) cursor += 1;
      cursor = Math.min(cursor + 2, end);
      push(start, cursor, 'comment');
      index = cursor;
      continue;
    }
    if (ch === '#' && (index === 0 || isSpace(text[index - 1]))) {
      push(start, end, 'comment');
      break;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      let cursor = index + 1;
      let escaped = false;
      while (cursor < end) {
        const next = text[cursor];
        if (escaped) escaped = false;
        else if (next === '\\') escaped = true;
        else if (next === ch) {
          cursor += 1;
          break;
        }
        cursor += 1;
      }
      push(start, cursor, 'string');
      index = cursor;
      continue;
    }
    if (ch === '@' && isIdentifierStart(text[index + 1])) {
      let cursor = index + 1;
      while (isIdentifierPart(text[cursor])) cursor += 1;
      push(start, cursor, 'attribute');
      index = cursor;
      continue;
    }
    if (isDigit(ch)) {
      while (isNumberPart(text[index])) index += 1;
      push(start, index, 'number');
      continue;
    }
    if (isIdentifierStart(ch)) {
      let cursor = index;
      while (isIdentifierPart(text[cursor])) cursor += 1;
      const word = text.slice(start, cursor);
      let look = cursor;
      while (isSpace(text[look])) look += 1;
      const kind: TokenKind = KEYWORDS.has(word)
        ? 'keyword'
        : LITERALS.has(word)
          ? 'literal'
          : PRIMITIVE_TYPES.has(word) || /^[A-Z]/u.test(word)
            ? 'type'
            : text[look] === '('
              ? 'function'
              : 'plain';
      push(start, cursor, kind);
      index = cursor;
      continue;
    }
    if (isOperator(ch)) {
      while (isOperator(text[index])) index += 1;
      push(start, index, 'operator');
      continue;
    }
    // One whole code point, so a surrogate pair stays together.
    const step = isHighSurrogate(text.charCodeAt(index)) ? 2 : 1;
    push(start, Math.min(index + step, end), 'plain');
    index += step;
  }
  return tokens;
}

/** One drawn run of a line: its text, its syntax kind, and whether it is in the changed span. */
export type LineSegment = { text: string; kind: TokenKind; changed: boolean };

/** Splits a line into runs at every token edge and at the changed span's two edges. */
export function lineSegments(line: HunkLine): LineSegment[] {
  const text = displayText(line.text);
  // Tokenizing a minified line can cost more than the rest of the file combined.
  if (text.length > 4096) return [{ text, kind: 'plain', changed: false }];
  // Tabs became two spaces, so the changed span shifts with them.
  const shift = (position: number): number => {
    let tabs = 0;
    for (let index = 0; index < position && index < line.text.length; index += 1) {
      if (line.text.charCodeAt(index) === 9) tabs += 1;
    }
    return position + tabs;
  };
  const changed = line.changed === null ? null : ([shift(line.changed[0]), shift(line.changed[1])] as const);
  const segments: LineSegment[] = [];
  for (const token of tokenizeLine(text)) {
    const cuts = [token.start];
    if (changed !== null) {
      for (const edge of changed) if (edge > token.start && edge < token.end) cuts.push(edge);
    }
    cuts.push(token.end);
    for (let index = 0; index + 1 < cuts.length; index += 1) {
      const start = cuts[index];
      const stop = cuts[index + 1];
      const inChange = changed !== null && start >= changed[0] && stop <= changed[1];
      const previous = segments[segments.length - 1];
      if (previous !== undefined && previous.kind === token.kind && previous.changed === inChange) {
        previous.text += text.slice(start, stop);
      } else {
        segments.push({ text: text.slice(start, stop), kind: token.kind, changed: inChange });
      }
    }
  }
  return segments;
}

/** The runs of `segments` between display columns `start` and `end` (one wrapped row of a line). */
export function sliceSegments(segments: readonly LineSegment[], start: number, end: number): LineSegment[] {
  const out: LineSegment[] = [];
  let position = 0;
  for (const segment of segments) {
    const from = position;
    const to = position + segment.text.length;
    position = to;
    if (to <= start || from >= end) continue;
    out.push({
      ...segment,
      text: segment.text.slice(Math.max(0, start - from), Math.min(segment.text.length, end - from)),
    });
  }
  return out;
}

/** A line's width in columns once its tabs became two spaces (`lineSegments`). */
function displayText(text: string): string {
  return text.includes('\t') ? text.replace(/\t/gu, '  ') : text;
}

// ---------------------------------------------------------------------------
// The list's rows.
// ---------------------------------------------------------------------------

export type ChangesRow =
  /** The "N files changed" heading over the file list; tapping it folds the list. */
  | { kind: 'listHeading'; key: string; open: boolean }
  /** A repo's header over its files, in a project that spans several repos. */
  | { kind: 'repo'; key: string; repoIndex: number }
  | { kind: 'listItem'; key: string; fileIndex: number }
  /** A file's header in the stream, pinned while its lines scroll; tapping it folds the file. */
  | { kind: 'file'; key: string; fileIndex: number; folded: boolean }
  /** The unchanged lines before a hunk that the patch leaves out, and the function git names there. */
  | { kind: 'gap'; key: string; count: number; context: string }
  /**
   * One screen row of a diff line: a line longer than the screen is wrapped into several, `part`
   * counting them, each showing display columns [start, end).
   */
  | {
      kind: 'line';
      key: string;
      fileIndex: number;
      hunkIndex: number;
      lineIndex: number;
      part: number;
      start: number;
      end: number;
    }
  | { kind: 'page'; key: string; fileIndex: number; page: number; forward: boolean }
  | { kind: 'note'; key: string; text: string };

/**
 * Every row's height. Each kind draws exactly one text line (a long diff line is wrapped into
 * rows of its own by `buildRows`), so the list knows every row's offset before drawing it.
 *
 * CDXC:Changes 2026-10-25 WHY:
 * The list wraps long lines itself, at the column count that fits the screen in the monospace font,
 * instead of letting each Text wrap: with free wrapping every row had its own unknown height and
 * tapping a file in the list could not scroll to a file far below (FlatList's `scrollToIndex`
 * lands only on rows it has measured, and its retry hops raced each other back to the top). Fixed
 * heights give `getItemLayout`, which makes the jump exact and keeps a diff of thousands of lines
 * cheap to scroll.
 */
export const ROW_HEIGHTS: Record<ChangesRow['kind'], number> = {
  listHeading: 40,
  repo: 40,
  listItem: 34,
  file: 52,
  gap: 24,
  line: 19,
  note: 38,
  page: 44,
};

/** Each row's offset from the top of the list, plus the total height as the last entry. */
export function rowOffsets(rows: readonly ChangesRow[]): number[] {
  const offsets = new Array<number>(rows.length + 1);
  let offset = 0;
  rows.forEach((row, index) => {
    offsets[index] = offset;
    offset += ROW_HEIGHTS[row.kind];
  });
  offsets[rows.length] = offset;
  return offsets;
}

/** What a file with no hunks says instead of lines (desktop `rows.rs` `Row::Binary`). */
function emptyFileNote(file: ChangedFile): string {
  if (file.tooLarge) return 'Large file, not shown.';
  if (!file.binary) return 'No changes to show (mode or permission change).';
  return file.status === 'added' ? 'Binary or large file, not shown.' : 'Binary file, not shown.';
}

/**
 * The rows for the whole screen: the file list (when open), then each file's header and, unless it
 * is folded, its hunks. Each hunk starts with how many unchanged lines come before it (since the
 * file's start, or since the previous hunk's end) in place of the raw `@@` line.
 */
export function buildRows(
  data: ChangesData,
  listOpen: boolean,
  folded: ReadonlySet<string>,
  columns: number,
  selected: { path: string; page: number; columns: number } | null = null,
): ChangesRow[] {
  const width = Math.max(8, Math.floor(columns));
  const rows: ChangesRow[] = [{ kind: 'listHeading', key: 'list', open: listOpen }];
  // A repo's header goes before its first file, in the list and in the stream.
  const repoBefore = (fileIndex: number, where: string): void => {
    if (data.repos.length === 0) return;
    const repo = repoIndexOf(data.repos, data.files[fileIndex].path);
    const previous = fileIndex === 0 ? -2 : repoIndexOf(data.repos, data.files[fileIndex - 1].path);
    if (repo >= 0 && repo !== previous) {
      rows.push({ kind: 'repo', key: `${where}:${data.repos[repo].rel}`, repoIndex: repo });
    }
  };
  if (listOpen && !data.paged) {
    data.files.forEach((file, fileIndex) => {
      repoBefore(fileIndex, 'repo-list');
      rows.push({ kind: 'listItem', key: `item:${file.path}`, fileIndex });
    });
  }
  if (data.paged && !listOpen) return rows;
  data.files.forEach((file, fileIndex) => {
    repoBefore(fileIndex, 'repo');
    const isFolded = data.paged ? selected?.path !== file.path : folded.has(file.path);
    rows.push({ kind: 'file', key: `file:${file.path}`, fileIndex, folded: isFolded });
    if (isFolded) return;
    if (file.binary || file.hunks.length === 0) {
      rows.push({ kind: 'note', key: `note:${file.path}`, text: emptyFileNote(file) });
      return;
    }
    // CDXC:Changes 2026-12-21 WHY: FlatList virtualizes mounted views, but the row
    // keys, offsets and sticky headers for a whole branch still live on the JS heap (#1972).
    // Count wrapped rows, not source lines, so one minified line cannot defeat the limit.
    const page = data.paged && selected?.columns === columns ? selected.page : 0;
    const pageSize = 500;
    let skip = page * pageSize;
    const pageRow = (forward: boolean): void => {
      rows.push({
        kind: 'page',
        key: `page:${file.path}:${forward}`,
        fileIndex,
        page: page + (forward ? 1 : -1),
        forward,
      });
    };
    if (page > 0) pageRow(false);
    const limit = data.paged ? rows.length + pageSize : Infinity;
    let previousEnd = 1;
    for (const [hunkIndex, hunk] of file.hunks.entries()) {
      // A new file's hunk starts at old line 0, with nothing before it.
      const count = hunk.oldStart === 0 ? 0 : Math.max(0, hunk.oldStart - previousEnd);
      if (count > 0 || hunk.context.length > 0 || hunkIndex > 0) {
        if (rows.length >= limit) return pageRow(true);
        if (skip > 0) skip -= 1;
        else rows.push({ kind: 'gap', key: `gap:${file.path}:${hunkIndex}`, count, context: hunk.context });
      }
      previousEnd = hunk.oldStart + hunk.oldCount;
      for (const [lineIndex, line] of hunk.lines.entries()) {
        const text = displayText(line.text);
        let start = 0;
        let part = 0;
        do {
          if (rows.length >= limit) return pageRow(true);
          let end = Math.min(text.length, start + width);
          // Never split a surrogate pair across two rows.
          if (end < text.length && end > start + 1 && isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
          if (skip > 0) skip -= 1;
          else rows.push({
            kind: 'line',
            key: `line:${file.path}:${hunkIndex}:${lineIndex}:${part}`,
            fileIndex,
            hunkIndex,
            lineIndex,
            part,
            start,
            end,
          });
          start = end;
          part += 1;
        } while (start < text.length);
      }
    }
  });
  return rows;
}
