/**
 * Runnable text read as bash reads it (`screen_mask/shell.rs`, maddada/Ghostex#1771): shell words made of parts
 * (unquoted, quoted, escaped, command substitutions, parameters), the commands they belong to, and the substitutions,
 * quotes and shell bodies (`sh -c '…'`, `eval '…'`, `ssh host '…'`) inside them. Offsets are UTF-16 indexes.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: twelve desktop review rounds kept finding a place where one reader found the end
 * of a substitution, a quote or a shell word differently from bash (a `)` inside quotes within `$(…)` closing it,
 * backticks in double quotes spanning a line, a remote command after `ssh host`, a literal after a substitution), and
 * each fix to one reader opened the next case in another (thirteenth review). So every reader of runnable text (the
 * value reader, rule 0's clip and cut, the link reader) takes its words, quotes and substitutions from this one
 * tokenizer, which follows bash: `$(…)` ends at its matching `)` with quotes, escapes and comments inside read, a
 * backtick ends at the next unescaped backtick whatever lies between (also across lines), a word is the whole run of
 * quoted, unquoted and substitution parts up to an unquoted blank or operator. Nothing here recurses on input length:
 * substitutions are an explicit stack, and only shell bodies, a bounded few levels deep, are read again.
 * SEE-ALSO: src/broadcast/shellWords.ts (`shellCodeWords`, rule 0), src/broadcast/screenSpans.ts (`shellAssignment`,
 * `shellLinkValues`).
 */
import { afterSecretFlag } from './screenSpans';

type Range = { start: number; end: number };

/** `shell::Kind`: what a part of a shell word is (`sub` parts carry their substitution's index). */
export type ShellKind = 'plain' | 'single' | 'double' | 'escape' | 'mark' | 'sub' | 'param' | 'continuation';

export type ShellPart = { range: Range; kind: ShellKind; sub: number };

export type ShellWord = {
  readonly range: Range;
  /** Its parts: `parts.slice(start, end)` of the shell. */
  readonly parts: Range;
  readonly level: number;
  /** The simple command it belongs to (counted across the whole reading). */
  readonly command: number;
  /** A redirection's target (`> file`) or file descriptor (`2>`): no argument of its command. */
  readonly redirect: boolean;
};

export type ShellSub = { readonly open: Range; close: Range | null };

/**
 * `shell::Level`: `data` when read again from a quoted word that may hold a command (a double quote with escaped
 * substitutions, a single-quoted word holding a space): its substitutions run, its own words are data.
 */
export type ShellLevel = { readonly data: boolean };

export type ShellQuote = {
  readonly open: number;
  readonly inside: number;
  readonly closing: number;
  readonly level: number;
};

/** How many times a shell body is read again inside another. */
const BODY_DEPTH = 4;
/** How many substitutions and quotes may be open inside each other; deeper marks are text. */
const STACK_DEPTH = 256;

type Building = { parts: ShellPart[]; redirect: boolean; command: number };

type Frame =
  | {
      type: 'cmd';
      level: number;
      sub: number | null;
      /** A backtick substitution's closing backtick, found first as bash finds it. */
      tick: number | null;
      parens: number;
      word: Building | null;
      redirectNext: boolean;
      command: number;
      /** Where its `$(` is in the characters read, for a substitution. */
      opened: number;
    }
  | { type: 'double'; open: number }
  | { type: 'brace'; start: number; depth: number };

/** Characters read with where each came from in the text (`map[i]` for character `i`, one past the end for the end). */
type Source = { readonly bytes: string; readonly map: readonly number[]; readonly text: string };

function sourceRange(source: Source, range: Range): Range {
  if (range.start >= range.end) {
    const at = source.map[Math.min(range.start, source.map.length - 1)]!;
    return { start: at, end: at };
  }
  return { start: source.map[range.start]!, end: source.map[range.end - 1]! + 1 };
}

const isAsciiWhitespace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
const isAsciiAlpha = (c: string | undefined) => c !== undefined && /^[A-Za-z]$/.test(c);
const isNameChar = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9_]$/.test(c);
const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/** The first index of `bytes` in `at..limit` holding one of `stops`, or `limit`. */
function literalEnd(bytes: string, at: number, limit: number, stops: string): number {
  for (let index = at; index < limit; index++) if (stops.includes(bytes[index]!)) return index;
  return limit;
}

/**
 * `shell::escaped`: the character an escape part escapes: its last character (read again from a body, the part also
 * spans the backslashes the outer reading removed).
 */
export function escapedChar(text: string, range: Range): Range {
  let start = Math.min(Math.max(range.end - 1, range.start + 1), range.end);
  while (start > range.start + 1 && isLowSurrogate(text.charCodeAt(start))) start -= 1;
  return { start, end: range.end };
}

/** `shell::Shell`: a reading of runnable text. Every range is in the text that was read. */
export class Shell {
  /** Every word at every level, in order of start. */
  words: ShellWord[] = [];
  parts: ShellPart[] = [];
  /** Every command substitution, in order of its opening mark. */
  subs: ShellSub[] = [];
  /** Every closed quote, in order of its opening mark. */
  quotes: ShellQuote[] = [];
  /** Every quote mark that never closes. */
  unclosed: number[] = [];
  levels: ShellLevel[] = [];
  /** Each word's closest enclosing word (`words` index). */
  private parents: (number | null)[] = [];
  /** Each shell body's quote marks (`sh -c '…'`): what the inner shell reads is between them. */
  bodies: Range[] = [];
  /** What each shell body was read from: its words, first to last. */
  bodyRegions: Range[] = [];
  /** Each word handed to a shell body (read again inside it), as (range, level). */
  handedWords: [Range, number][] = [];
  /** Each `#` comment to its line's end, with its level. */
  comments: [Range, number][] = [];
  private commands = 0;
  /** How many readings again the one in progress is inside. */
  private depth = 0;

  /** `range` of `text` read as bash reads a script. */
  constructor(text: string, range: Range) {
    const map: number[] = [];
    for (let at = range.start; at <= range.end; at++) map.push(at);
    this.read({ bytes: text.slice(range.start, range.end), map, text }, { data: false }, 0);
    this.words.sort((a, b) => a.range.start - b.range.start || b.range.end - a.range.end);
    const open: number[] = [];
    this.parents = [];
    for (let index = 0; index < this.words.length; index++) {
      const start = this.words[index]!.range.start;
      while (open.length > 0 && this.words[open[open.length - 1]!]!.range.end <= start) open.pop();
      this.parents.push(open.length > 0 ? open[open.length - 1]! : null);
      open.push(index);
    }
    this.subs.sort((a, b) => a.open.start - b.open.start);
    this.quotes.sort((a, b) => a.open - b.open);
    this.unclosed.sort((a, b) => a - b);
    this.bodies.sort((a, b) => a.start - b.start);
    this.bodyRegions.sort((a, b) => a.start - b.start);
    this.handedWords.sort((a, b) => a[0].start - b[0].start);
  }

  /** The deepest word (not a data reading's own) holding `at`. */
  wordAt(at: number): ShellWord | null {
    let low = 0;
    let high = this.words.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.words[middle]!.range.start <= at) low = middle + 1;
      else high = middle;
    }
    let index: number | null = low - 1 >= 0 ? low - 1 : null;
    while (index !== null) {
      const word = this.words[index]!;
      if (at < word.range.end && !this.levels[word.level]!.data) return word;
      index = this.parents[index]!;
    }
    return null;
  }

  /** Whether `word` was handed to a shell body, which reads it again as words of its own. */
  handed(word: ShellWord): boolean {
    let low = 0;
    let high = this.handedWords.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.handedWords[middle]![0].start < word.range.start) low = middle + 1;
      else high = middle;
    }
    for (let index = low; index < this.handedWords.length; index++) {
      const [range, level] = this.handedWords[index]!;
      if (range.start !== word.range.start) break;
      if (range.end === word.range.end && level === word.level) return true;
    }
    return false;
  }

  partsOf(word: ShellWord): ShellPart[] {
    return this.parts.slice(word.parts.start, word.parts.end);
  }

  /** The next word of `word`'s command (redirections' targets left out). */
  nextWord(word: ShellWord): ShellWord | null {
    let low = 0;
    let high = this.words.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.words[middle]!.range.start < word.range.end) low = middle + 1;
      else high = middle;
    }
    let taken = 0;
    for (let index = low; index < this.words.length && taken < 64; index++) {
      const other = this.words[index]!;
      if (other.level !== word.level) continue;
      taken += 1;
      if (!other.redirect) return other.command === word.command ? other : null;
    }
    return null;
  }

  private read(source: Source, level: ShellLevel, depth: number): void {
    const outerDepth = this.depth;
    this.depth = depth;
    const firstLevel = this.levels.length;
    const firstWord = this.words.length;
    this.levels.push(level);
    // A double quote or `$(` that never closes is text, as an unclosed single quote is (bash rejects all of them):
    // found at the end, it is read again as text, a few times at most.
    const lengths = this.lengths();
    let text: number[] = [];
    for (let attempt = 0; attempt <= 8; attempt++) {
      const open = this.scan(source, firstLevel, text);
      if (open.length === 0 || attempt === 8) break;
      this.truncate(lengths);
      // The innermost first (`"$(…` keeps its double quote when only `$(` is unclosed); after a few rounds, all of them.
      if (attempt < 5) text.push(open[0]!);
      else text.push(...open);
      text = [...new Set(text)].sort((a, b) => a - b);
    }
    const lastLevel = this.levels.length;
    if (depth < BODY_DEPTH) this.bodiesOf(source, firstWord, { start: firstLevel, end: lastLevel }, depth);
    this.depth = outerDepth;
  }

  private lengths(): number[] {
    return [
      this.words.length,
      this.parts.length,
      this.subs.length,
      this.quotes.length,
      this.unclosed.length,
      this.levels.length,
      this.comments.length,
      this.bodies.length,
      this.bodyRegions.length,
      this.handedWords.length,
    ];
  }

  private truncate(lengths: number[]): void {
    this.words.length = lengths[0]!;
    this.parts.length = lengths[1]!;
    this.subs.length = lengths[2]!;
    this.quotes.length = lengths[3]!;
    this.unclosed.length = lengths[4]!;
    this.levels.length = lengths[5]!;
    this.comments.length = lengths[6]!;
    this.bodies.length = lengths[7]!;
    this.bodyRegions.length = lengths[8]!;
    this.handedWords.length = lengths[9]!;
  }

  /** One pass over a reading, with the characters at `text` (sorted) read as text; where a `"` or `$(` never closed. */
  private scan(source: Source, firstLevel: number, text: readonly number[]): number[] {
    const bytes = source.bytes;
    const n = bytes.length;
    const stack: Frame[] = [
      {
        type: 'cmd',
        level: firstLevel,
        sub: null,
        tick: null,
        parens: 0,
        word: null,
        redirectNext: false,
        command: this.freshCommand(),
        opened: Number.MAX_SAFE_INTEGER,
      },
    ];
    const isText = new Set(text);
    // The closing backtick of every open backtick substitution, innermost last.
    const ticks: number[] = [];
    let at = 0;
    while (at < n) {
      if (ticks.length > 0 && ticks[ticks.length - 1] === at) {
        // The backtick closing the innermost one: everything opened inside it ends here.
        ticks.pop();
        for (;;) {
          const frame = stack.pop();
          if (frame === undefined) break;
          if (frame.type === 'cmd' && frame.sub !== null && frame.tick !== null) {
            this.endWord(frame.word, frame.level);
            this.subs[frame.sub]!.close = sourceRange(source, { start: at, end: at + 1 });
            break;
          }
          this.abandon(source, frame);
        }
        at += 1;
        continue;
      }
      const limit = ticks.length > 0 ? ticks[ticks.length - 1]! : n;
      const byte = bytes[at]!;
      const next = at + 1 < limit ? bytes[at + 1] : undefined;
      // A mark that never closed, read as text.
      if (isText.has(at)) {
        const len = Math.min(byte === '$' ? 2 : 1, limit - at);
        const top = stack[stack.length - 1];
        this.unclosed.push(source.map[at]!);
        this.pushPart(source, stack, { start: at, end: at + len }, top?.type === 'double' ? 'double' : 'plain');
        at += len;
        continue;
      }
      // Inside backticks bash removes the backslash before `$` first, then reads the command.
      if (byte === '\\' && next === '$' && ticks.length > 0) {
        at += 1;
        continue;
      }
      const top = stack[stack.length - 1];
      if (top?.type === 'double') {
        const open = top.open;
        if (byte === '"') {
          stack.pop();
          this.quotes.push({
            open: source.map[open]!,
            inside: source.map[open + 1]!,
            closing: source.map[at]!,
            level: innermostLevel(stack),
          });
          this.pushPart(source, stack, { start: at, end: at + 1 }, 'mark');
          at += 1;
        } else if (byte === '\\') {
          if (next === '$' || next === '`' || next === '"' || next === '\\') {
            this.pushPart(source, stack, { start: at, end: at + 2 }, 'escape');
            at += 2;
          } else if (next === '\n') {
            this.pushPart(source, stack, { start: at, end: at + 2 }, 'continuation');
            at += 2;
          } else {
            this.pushPart(source, stack, { start: at, end: at + 1 }, 'double');
            at += 1;
          }
        } else if (byte === '$' || byte === '`') {
          at = this.dollar(source, stack, ticks, at, limit, true);
        } else {
          const end = literalEnd(bytes, at, limit, '"\\$`');
          this.pushPart(source, stack, { start: at, end }, 'double');
          at = end;
        }
        continue;
      }
      if (top?.type === 'brace') {
        const start = top.start;
        if (byte === '}' && top.depth === 0) {
          stack.pop();
          // Attached to the command around it, unless another `${` holds it.
          this.pushPart(source, stack, { start, end: at + 1 }, 'param');
          at += 1;
        } else if (byte === '}') {
          top.depth -= 1;
          at += 1;
        } else if (byte === '{') {
          top.depth += 1;
          at += 1;
        } else if (byte === '\\') {
          at = Math.min(at + 2, limit);
        } else if (byte === "'") {
          const close = bytes.indexOf("'", at + 1);
          at = close !== -1 && close < limit ? close + 1 : limit;
        } else if (byte === '"' && stack.length < STACK_DEPTH) {
          stack.push({ type: 'double', open: at });
          at += 1;
        } else if (byte === '$' || byte === '`') {
          at = this.dollar(source, stack, ticks, at, limit, false);
        } else {
          at += 1;
        }
        continue;
      }
      // A command.
      if (top === undefined || top.type !== 'cmd') break;
      const level = top.level;
      if (byte === ' ' || byte === '\t') {
        const word = top.word;
        top.word = null;
        this.endWord(word, level);
        at += 1;
      } else if (byte === '\n' || byte === '\r' || byte === ';' || byte === '&' || byte === '|') {
        const word = top.word;
        top.word = null;
        top.redirectNext = false;
        this.endWord(word, level);
        this.nextCommand(stack);
        at += 1;
      } else if (byte === '<' || byte === '>') {
        // A file descriptor glued to it (`2>`) is the redirection's.
        const word = top.word;
        top.word = null;
        if (word !== null) {
          const only = word.parts.length === 1 ? word.parts[0]! : null;
          if (
            only !== null &&
            only.kind === 'plain' &&
            /^[0-9]*$/.test(source.text.slice(only.range.start, only.range.end))
          ) {
            word.redirect = true;
          }
        }
        this.endWord(word, level);
        if (next === '(' && stack.length < STACK_DEPTH) {
          // Process substitution (`<(…)`): a command of its own.
          at = this.openSub(source, stack, at, at + 2, null);
          continue;
        }
        const now = stack[stack.length - 1];
        if (now?.type === 'cmd') now.redirectNext = true;
        at += 1;
        while (at < limit && (bytes[at] === '<' || bytes[at] === '>' || bytes[at] === '&')) at += 1;
      } else if (byte === '(') {
        const word = top.word;
        top.word = null;
        this.endWord(word, level);
        top.parens += 1;
        this.nextCommand(stack);
        at += 1;
      } else if (byte === ')') {
        const taken = top.word;
        top.word = null;
        if (top.parens > 0) {
          top.parens -= 1;
          this.endWord(taken, level);
          this.nextCommand(stack);
          at += 1;
        } else if (top.sub !== null && top.tick === null) {
          const sub = top.sub;
          stack.pop();
          this.endWord(taken, level);
          this.subs[sub]!.close = sourceRange(source, { start: at, end: at + 1 });
          at += 1;
        } else {
          this.endWord(taken, level);
          this.nextCommand(stack);
          at += 1;
        }
      } else if (byte === '#' && top.word === null) {
        let end = at;
        while (end < limit && bytes[end] !== '\n' && bytes[end] !== '\r') end += 1;
        this.comments.push([sourceRange(source, { start: at, end }), level]);
        at = end;
      } else if (byte === '\\') {
        if (next === '\n') {
          if (top.word !== null) this.pushPart(source, stack, { start: at, end: at + 2 }, 'continuation');
          at += 2;
        } else if (next === '\r' && bytes[at + 2] === '\n' && at + 2 < limit) {
          if (top.word !== null) this.pushPart(source, stack, { start: at, end: at + 3 }, 'continuation');
          at += 3;
        } else if (next !== undefined) {
          let end = at + 2;
          if (end < limit && isLowSurrogate(bytes.charCodeAt(end))) end += 1;
          this.pushPart(source, stack, { start: at, end }, 'escape');
          at = end;
        } else {
          this.pushPart(source, stack, { start: at, end: at + 1 }, 'plain');
          at += 1;
        }
      } else if (byte === "'") {
        this.pushPart(source, stack, { start: at, end: at + 1 }, 'mark');
        const closing = bytes.indexOf("'", at + 1);
        if (closing !== -1 && closing < limit) {
          this.pushPart(source, stack, { start: at + 1, end: closing }, 'single');
          this.pushPart(source, stack, { start: closing, end: closing + 1 }, 'mark');
          this.quotes.push({
            open: source.map[at]!,
            inside: source.map[at + 1]!,
            closing: source.map[closing]!,
            level,
          });
          at = closing + 1;
        } else {
          // A quote that never closes is text (bash rejects it): reading goes on.
          this.unclosed.push(source.map[at]!);
          at += 1;
        }
      } else if (byte === '"') {
        this.pushPart(source, stack, { start: at, end: at + 1 }, 'mark');
        if (stack.length < STACK_DEPTH) stack.push({ type: 'double', open: at });
        at += 1;
      } else if (byte === '$' || byte === '`') {
        at = this.dollar(source, stack, ticks, at, limit, false);
      } else if (byte === '[' && top.word !== null && this.arrayName(source, top.word)) {
        // A name and `[` (a possible array assignment, `name[key]=…`) where a command's assignments go: blanks up to
        // the matching `]` stay in the word.
        let depth = 0;
        let end = at;
        while (end < limit) {
          const c = bytes[end]!;
          if (c === '[') depth += 1;
          else if (c === ']') {
            depth -= 1;
            if (depth === 0) {
              end += 1;
              break;
            }
          } else if ('\n\r;&|<>()\'"`$\\'.includes(c)) {
            end = at + 1;
            break;
          }
          end += 1;
        }
        if (depth !== 0) end = at + 1;
        this.pushPart(source, stack, { start: at, end: Math.min(end, limit) }, 'plain');
        at = Math.min(end, limit);
      } else {
        const end = Math.max(literalEnd(bytes, at, limit, ' \t\n\r;&|<>()#\\\'"$`['), at + 1);
        this.pushPart(source, stack, { start: at, end }, 'plain');
        at = end;
      }
    }
    const open: number[] = [];
    for (let frame = stack.pop(); frame !== undefined; frame = stack.pop()) {
      if (frame.type === 'double') {
        // A `$"…"` quote is read from its `$`.
        open.push(frame.open > 0 && bytes[frame.open - 1] === '$' ? frame.open - 1 : frame.open);
      } else if (frame.type === 'cmd' && frame.sub !== null && frame.tick === null) {
        open.push(frame.opened);
      }
      this.abandon(source, frame);
    }
    return open;
  }

  /** The `[` arm's guard: the word is a name where a command's assignments go. */
  private arrayName(source: Source, building: Building): boolean {
    if (!this.assignmentPosition(source, building.command)) return false;
    const name = building.parts.filter((part) => part.kind !== 'continuation');
    if (!name.every((part) => part.kind === 'plain')) return false;
    const first = name[0];
    if (first === undefined) return false;
    const firstChar = source.text[first.range.start];
    if (!(isAsciiAlpha(firstChar) || firstChar === '_')) return false;
    return building.parts.every(
      (part) =>
        part.kind === 'continuation' || /^[A-Za-z0-9_]*$/.test(source.text.slice(part.range.start, part.range.end)),
    );
  }

  /** A frame left open at the end of its text, or inside a backtick substitution that ended. */
  private abandon(source: Source, frame: Frame): void {
    if (frame.type === 'cmd') this.endWord(frame.word, frame.level);
    else if (frame.type === 'double') this.unclosed.push(source.map[frame.open]!);
  }

  /** `$` or a backtick at `at`: a substitution, a parameter, a `$'…'` quote, or a plain `$`. */
  private dollar(source: Source, stack: Frame[], ticks: number[], at: number, limit: number, quoted: boolean): number {
    const bytes = source.bytes;
    const literal: ShellKind = quoted ? 'double' : 'plain';
    if (bytes[at] === '`') {
      // Its end is the next unescaped backtick, whatever lies between (bash).
      let cursor = at + 1;
      let close: number | null = null;
      while (cursor < limit) {
        if (bytes[cursor] === '\\') cursor += 2;
        else if (bytes[cursor] === '`') {
          close = cursor;
          break;
        } else cursor += 1;
      }
      if (stack.length >= STACK_DEPTH) {
        this.pushPart(source, stack, { start: at, end: at + 1 }, literal);
        return at + 1;
      }
      // An escaped backtick inside is a backtick substitution nested in it: bash removes the backslashes first, then
      // reads the command, so it is read again that way.
      if (close !== null && bytes.slice(at + 1, close).includes('\\`') && this.depth < BODY_DEPTH) {
        const index = this.subs.length;
        this.subs.push({
          open: sourceRange(source, { start: at, end: at + 1 }),
          close: sourceRange(source, { start: close, end: close + 1 }),
        });
        this.pushPart(source, stack, { start: at, end: at + 1 }, 'sub', index);
        const inner: string[] = [];
        const map: number[] = [];
        for (let inside = at + 1; inside < close; inside++) {
          if (
            bytes[inside] === '\\' &&
            (bytes[inside + 1] === '$' || bytes[inside + 1] === '`' || bytes[inside + 1] === '\\')
          ) {
            inside += 1;
          }
          inner.push(bytes[inside]!);
          map.push(source.map[inside]!);
        }
        map.push(source.map[close]!);
        this.read({ bytes: inner.join(''), map, text: source.text }, { data: false }, this.depth + 1);
        return close + 1;
      }
      if (close === null) {
        // Never closed: text, as bash rejects it.
        this.unclosed.push(source.map[at]!);
        this.pushPart(source, stack, { start: at, end: at + 1 }, 'mark');
        return at + 1;
      }
      const next = this.openSub(source, stack, at, at + 1, close);
      ticks.push(close);
      return next;
    }
    const next = at + 1 < limit ? bytes[at + 1] : undefined;
    if (next === '(' && stack.length < STACK_DEPTH) return this.openSub(source, stack, at, at + 2, null);
    if (next === '{' && stack.length < STACK_DEPTH) {
      stack.push({ type: 'brace', start: at, depth: 0 });
      return at + 2;
    }
    if (next === "'" && !quoted) {
      // `$'…'`: backslash escapes inside.
      let cursor = at + 2;
      while (cursor < limit && bytes[cursor] !== "'") cursor += bytes[cursor] === '\\' ? 2 : 1;
      this.pushPart(source, stack, { start: at, end: at + 2 }, 'mark');
      if (cursor < limit) {
        this.pushPart(source, stack, { start: at + 2, end: cursor }, 'single');
        this.pushPart(source, stack, { start: cursor, end: cursor + 1 }, 'mark');
        this.quotes.push({
          open: source.map[at + 1]!,
          inside: source.map[at + 2]!,
          closing: source.map[cursor]!,
          level: innermostLevel(stack),
        });
        return cursor + 1;
      }
      this.unclosed.push(source.map[at + 1]!);
      return at + 2;
    }
    if (next === '"' && !quoted && stack.length < STACK_DEPTH) {
      this.pushPart(source, stack, { start: at, end: at + 2 }, 'mark');
      stack.push({ type: 'double', open: at + 1 });
      return at + 2;
    }
    if (isAsciiAlpha(next) || next === '_') {
      // A line continuation inside the name joins it (`$abc\↵def` is `$abcdef`).
      let end = at + 1;
      while (end < limit) {
        if (isNameChar(bytes[end])) end += 1;
        else if (bytes[end] === '\\' && bytes[end + 1] === '\n' && end + 2 < limit && isNameChar(bytes[end + 2]))
          end += 2;
        else break;
      }
      this.pushPart(source, stack, { start: at, end }, 'param');
      return end;
    }
    if (next === '[') {
      // `$[…]`, the old arithmetic expansion.
      const close = bytes.indexOf(']', at + 2);
      const end = close !== -1 && close < limit ? close + 1 : limit;
      this.pushPart(source, stack, { start: at, end }, 'param');
      return end;
    }
    if (next !== undefined && '0123456789@*#?$!-'.includes(next)) {
      this.pushPart(source, stack, { start: at, end: at + 2 }, 'param');
      return at + 2;
    }
    this.pushPart(source, stack, { start: at, end: at + 1 }, literal);
    return at + 1;
  }

  /** A command substitution whose opening mark is `at..inside`: a part of the word around it, and a new command. */
  private openSub(source: Source, stack: Frame[], at: number, inside: number, tick: number | null): number {
    const index = this.subs.length;
    const level = this.levels.length;
    this.levels.push({ data: false });
    this.subs.push({ open: sourceRange(source, { start: at, end: inside }), close: null });
    this.pushPart(source, stack, { start: at, end: inside }, 'sub', index);
    stack.push({
      type: 'cmd',
      level,
      sub: index,
      tick,
      parens: 0,
      word: null,
      redirectNext: false,
      command: this.freshCommand(),
      opened: at,
    });
    return inside;
  }

  /** Whether every word of `command` read so far is an assignment (`NAME=…`). */
  private assignmentPosition(source: Source, command: number): boolean {
    let taken = 0;
    for (let index = this.words.length - 1; index >= 0 && taken < 64; index--) {
      const word = this.words[index]!;
      if (word.command !== command) break;
      taken += 1;
      const first = this.parts[word.parts.start];
      if (word.parts.start >= word.parts.end || first === undefined || first.kind !== 'plain') return false;
      const text = source.text.slice(first.range.start, first.range.end);
      const eq = text.indexOf('=');
      if (!(eq > 0 && !/^[0-9]/.test(text) && /^[A-Za-z0-9_]*$/.test(text.slice(0, eq)))) return false;
    }
    return true;
  }

  private freshCommand(): number {
    this.commands += 1;
    return this.commands;
  }

  /** The innermost command ends: what follows belongs to a new one. */
  private nextCommand(stack: Frame[]): void {
    const fresh = this.freshCommand();
    const top = stack[stack.length - 1];
    if (top?.type === 'cmd') top.command = fresh;
  }

  /** Adds a part to the word the innermost command is building. */
  private pushPart(source: Source, stack: Frame[], range: Range, kind: ShellKind, sub = -1): void {
    if (range.start >= range.end) return;
    // Inside `${…}` the parameter part covers everything.
    let frame: Frame | undefined;
    for (let index = stack.length - 1; index >= 0; index--) {
      const candidate = stack[index]!;
      if (candidate.type === 'cmd' || candidate.type === 'brace') {
        frame = candidate;
        break;
      }
    }
    if (frame === undefined || frame.type !== 'cmd') return;
    if (frame.word === null) {
      frame.word = { parts: [], redirect: frame.redirectNext, command: frame.command };
      frame.redirectNext = false;
    }
    const building = frame.word;
    // Literal text read from a body may come from places apart in the text (its quote marks were removed): one part
    // per run that is together there.
    const runs: Range[] = [];
    if (kind === 'plain' || kind === 'double' || kind === 'single') {
      let start = range.start;
      for (let at = range.start + 1; at < range.end; at++) {
        if (source.map[at] !== source.map[at - 1]! + 1) {
          runs.push({ start, end: at });
          start = at;
        }
      }
      runs.push({ start, end: range.end });
    } else {
      runs.push(range);
    }
    for (const run of runs) {
      const mapped = sourceRange(source, run);
      const last = building.parts[building.parts.length - 1];
      if (
        last !== undefined &&
        last.kind === kind &&
        (kind === 'plain' || kind === 'double' || kind === 'single') &&
        last.range.end === mapped.start
      ) {
        last.range = { start: last.range.start, end: mapped.end };
        continue;
      }
      building.parts.push({ range: mapped, kind, sub });
    }
  }

  private endWord(word: Building | null, level: number): void {
    if (word === null || word.parts.length === 0) return;
    const start = word.parts[0]!.range.start;
    let end = word.parts[word.parts.length - 1]!.range.end;
    // A substitution part's range is only its opening mark while it is open: the word runs to its close.
    for (const part of word.parts) {
      if (part.kind === 'sub') end = Math.max(end, this.subs[part.sub]!.close?.end ?? part.range.end);
    }
    const first = this.parts.length;
    this.parts.push(...word.parts);
    this.words.push({
      range: { start, end },
      parts: { start: first, end: this.parts.length },
      level,
      command: word.command,
      redirect: word.redirect,
    });
  }

  /** Reads again what each command of `levels` hands another shell, and the quoted words that may hold a command. */
  private bodiesOf(source: Source, firstWord: number, levels: Range, depth: number): void {
    // The words this reading added (readings again come after it).
    const words: number[] = [];
    for (let index = firstWord; index < this.words.length; index++) {
      const level = this.words[index]!.level;
      if (level >= levels.start && level < levels.end) words.push(index);
    }
    words.sort((a, b) => this.words[a]!.range.start - this.words[b]!.range.start);
    const byCommand: [number, number, number[]][] = [];
    for (const index of words) {
      const word = this.words[index]!;
      if (word.redirect) continue;
      let found: number[] | null = null;
      for (let back = byCommand.length - 1, seen = 0; back >= 0 && seen < 4; back--, seen++) {
        const [level, command, list] = byCommand[back]!;
        if (level === word.level && command === word.command) {
          found = list;
          break;
        }
      }
      if (found !== null) found.push(index);
      else byCommand.push([word.level, word.command, [index]]);
    }
    const bodies: [number[], boolean][] = [];
    const data: number[] = [];
    for (const [level, , command] of byCommand) {
      // Quoted data hands nothing to a shell, but an escaped substitution in it may be one.
      if (this.levels[level]!.data) {
        data.push(...command);
        continue;
      }
      const [offsets, evaluated] = this.commandBodies(source, command);
      command.forEach((index, offset) => {
        if (!offsets.includes(offset)) data.push(index);
      });
      const handed = offsets.filter((offset) => offset < command.length).map((offset) => command[offset]!);
      if (handed.length > 0) bodies.push([handed, evaluated]);
    }
    for (const [handed, evaluated] of bodies) this.readBody(source, handed, evaluated, depth);
    for (const index of data) this.readData(source, index, depth);
  }

  /** Which words of a command (offsets into `command`) are shell bodies, and whether `eval` runs them. */
  private commandBodies(source: Source, command: readonly number[]): [number[], boolean] {
    const texts = command.map((index) => this.literal(source, this.words[index]!));
    const range = (from: number) => {
      const out: number[] = [];
      for (let at = from; at < command.length; at++) out.push(at);
      return out;
    };
    let at = 0;
    // Assignments and wrappers before the program (`API_KEY=… sudo -E sh -c '…'`).
    for (;;) {
      const text = texts[at];
      if (text === undefined || text === null) return [[], false];
      const name = text.slice(text.lastIndexOf('/') + 1);
      const eq = text.indexOf('=');
      if (eq > 0 && /^[A-Za-z0-9_]*$/.test(text.slice(0, eq))) {
        at += 1;
        continue;
      }
      switch (name) {
        // Keywords and wrappers that run the command after them.
        case '!':
        case 'if':
        case 'then':
        case 'else':
        case 'elif':
        case 'do':
        case 'while':
        case 'until':
        case '{':
          at += 1;
          break;
        case 'sudo':
        case 'env':
        case 'nohup':
        case 'time':
        case 'exec':
        case 'command':
        case 'doas':
          at += 1;
          for (;;) {
            const option = texts[at];
            if (option === undefined || option === null || !(option.startsWith('-') || option.includes('='))) break;
            at += 1;
          }
          break;
        case 'eval':
          return [range(at + 1), true];
        case 'ssh': {
          at += 1;
          for (;;) {
            const option = texts[at];
            if (option === undefined || option === null || !option.startsWith('-')) break;
            const takes = option.length === 2 && 'bcDEeFIiJLlmOoPpQRSWw'.includes(option[1]!);
            at += takes ? 2 : 1;
          }
          // The host, then the remote command.
          return [range(at + 1), false];
        }
        case 'sh':
        case 'bash':
        case 'zsh':
        case 'dash':
        case 'ksh':
        case 'ash':
        case 'mksh':
        case 'fish': {
          const option = texts
            .slice(at + 1)
            .findIndex((text) => text !== null && text !== undefined && /^-[a-z]{0,4}c$/.test(text));
          return [option < 0 ? [] : [at + 1 + option + 1], false];
        }
        default:
          return [[], false];
      }
    }
  }

  /** The literal text of a word with no substitution or parameter in it. */
  private literal(source: Source, word: ShellWord): string | null {
    let text = '';
    for (const part of this.partsOf(word)) {
      switch (part.kind) {
        case 'plain':
        case 'single':
        case 'double':
          text += source.text.slice(part.range.start, part.range.end);
          break;
        case 'escape': {
          const char = escapedChar(source.text, part.range);
          text += source.text.slice(char.start, char.end);
          break;
        }
        case 'mark':
        case 'continuation':
          break;
        default:
          return null;
      }
    }
    return text;
  }

  /**
   * What `words` hand another shell (`sh -c '…'`, `eval …`, `ssh host …`), read as that shell reads it: their literal
   * text joined by spaces, each quote and escape removed as this shell removes it, a substitution or parameter kept as
   * written.
   */
  private readBody(source: Source, words: readonly number[], evaluated: boolean, depth: number): void {
    void evaluated;
    const text = source.text;
    const bytes: string[] = [];
    const map: number[] = [];
    words.forEach((index, n) => {
      const word = this.words[index]!;
      this.handedWords.push([word.range, word.level]);
      if (n > 0) {
        bytes.push(' ');
        map.push(word.range.start);
      }
      for (const part of this.parts.slice(word.parts.start, word.parts.end)) {
        let range: Range;
        if (part.kind === 'mark') {
          this.bodies.push(part.range);
          continue;
        }
        if (part.kind === 'continuation') continue;
        if (part.kind === 'escape') range = escapedChar(text, part.range);
        else if (part.kind === 'sub') {
          const sub = this.subs[part.sub]!;
          range = { start: sub.open.start, end: sub.close?.end ?? word.range.end };
        } else range = part.range;
        for (let at = range.start; at < range.end; at++) {
          bytes.push(text[at]!);
          map.push(at);
        }
      }
    });
    const end = words.length > 0 ? this.words[words[words.length - 1]!]!.range.end : 0;
    map.push(end);
    if (words.length > 0) this.bodyRegions.push({ start: this.words[words[0]!]!.range.start, end });
    this.read({ bytes: bytes.join(''), map, text }, { data: false }, depth + 1);
  }

  /**
   * Word `index` read again for the substitutions it may hand another shell: a single-quoted word holding a space
   * (`ssh host '…'` style), or a double quote or unquoted run with an escaped substitution (`"… \$(…)"`, which an inner
   * shell reads as `$(…)`). Its own words are data.
   */
  private readData(source: Source, index: number, depth: number): void {
    const word = this.words[index]!;
    const parts = this.partsOf(word);
    const text = source.text;
    const first = parts[0];
    const last = parts[parts.length - 1];
    const quoted =
      parts.length >= 2 &&
      first!.kind === 'mark' &&
      last!.kind === 'mark' &&
      first!.range.end - first!.range.start === 1;
    const single =
      quoted &&
      text[first!.range.start] === "'" &&
      parts.length <= 3 &&
      parts.slice(1, parts.length - 1).every((part) => part.kind === 'single');
    const double = quoted && text[first!.range.start] === '"';
    const inside = { start: first?.range.end ?? 0, end: last?.range.start ?? 0 };
    const data: ShellLevel = { data: true };
    const spaced = (range: Range) => {
      for (let at = range.start; at < range.end; at++) if (isAsciiWhitespace(text[at])) return true;
      return false;
    };
    // Its own words are data, so it is read with escapes removed too: an escaped substitution (`\$(…)`) is one an
    // inner shell reads.
    if (single && spaced(inside)) {
      // A secret flag's argument (`--password '…'`) is the secret, no command (`afterSecretFlag`).
      if (!afterSecretFlag(text, first!.range.start)) this.readText(text, inside, true, data, depth + 1);
      return;
    }
    // A single-quoted part holding a space inside a longer word, not a value after `=`.
    parts.forEach((part, at) => {
      if (
        part.kind === 'single' &&
        at > 0 &&
        parts[at - 1]!.kind === 'mark' &&
        spaced(part.range) &&
        !(parts[at - 1]!.range.start > 0 && text[parts[at - 1]!.range.start - 1] === '=')
      ) {
        this.readText(text, part.range, true, { data: true }, depth + 1);
      }
    });
    if (
      parts.some((part) => {
        if (part.kind !== 'escape') return false;
        const c = text[escapedChar(text, part.range).start];
        return c === '$' || c === '`';
      })
    ) {
      this.readText(text, double ? inside : word.range, true, data, depth + 1);
    }
  }

  /** `range` of the text read as a script of its own, with its escapes removed first when `unescape`. */
  private readText(text: string, range: Range, unescape: boolean, level: ShellLevel, depth: number): void {
    const bytes: string[] = [];
    const map: number[] = [];
    let at = range.start;
    while (at < range.end) {
      if (unescape && text[at] === '\\' && at + 1 < range.end) {
        const next = text[at + 1];
        if (next === '$' || next === '`' || next === '"' || next === '\\') {
          bytes.push(next);
          map.push(at + 1);
          at += 2;
          continue;
        }
        if (next === '\n') {
          at += 2;
          continue;
        }
      }
      bytes.push(text[at]!);
      map.push(at);
      at += 1;
    }
    map.push(range.end);
    this.read({ bytes: bytes.join(''), map, text }, level, depth);
  }
}

/** The level of the innermost command on `stack`. */
function innermostLevel(stack: readonly Frame[]): number {
  for (let index = stack.length - 1; index >= 0; index--) {
    const frame = stack[index]!;
    if (frame.type === 'cmd') return frame.level;
  }
  return 0;
}
