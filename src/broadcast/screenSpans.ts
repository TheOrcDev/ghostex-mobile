/**
 * The desktop's Broadcast mode detector (`screen_mask::screen_spans` with its `secret_like` token rules, maddada/Ghostex
 * `packages/gx-chat-core/src/screen_mask/`), ported rule for rule so the phone's plain text (labels, previews, and the
 * chat box with the follow-up chat box PR) hides exactly what the desktop's hides, synchronously.
 * Offsets are UTF-16 indexes; every rule tests ASCII or whole code points, so a span never splits a surrogate pair.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY:
 * The phone's own `mask.ts` rules missed partial emails while typing, IPs before sentence punctuation, saved usernames
 * without `@`, JSON passwords and URL credentials, and ran a `ghp_` key into a following emoji.
 * The composer uses this exact port; keep it in step with `detect.rs`, `secret_like.rs`, `span.rs` and `render.rs`.
 */
import { useMemo } from 'react';
import { useMachinesStore } from '../machines/store';
import { collectPhoneKnownValues, type WasmKnownValue } from './wasmMask';
import { CODE_CLOSE, CODE_OPEN } from './drawnRegistry';
import { escapedChar, Shell, type ShellPart } from './shell';
import { apostrophe, shellBody, shellWords, substitutionEnd } from './shellWords';

/**
 * `reference${group}` is `MaskKind::Reference(group)`: a reference link's label or identifier, or its definition's
 * label, holding a mask. Every label of one identifier draws the same, and each identifier (`group`) differently.
 */
export type ScreenMaskKind =
  | 'key'
  | 'email'
  | 'target'
  | 'ipv4'
  | 'ipv6'
  | 'jwt'
  | 'homeFolder'
  | 'known'
  | 'value'
  | 'privateKey'
  | `reference${number}`;

export type ScreenMaskSpan = { start: number; end: number; keep: number; kind: ScreenMaskKind };

export type ScreenKnownValue = { readonly text: string; readonly kind: 'value' | 'homeFolder' };

const MIN_KNOWN_CHARS = 3;
const FIXED = '••••••••';

/** `known::set_known_values`: trimmed, at least three characters, longest first, case-insensitive duplicates dropped. */
export function screenKnownValues(values: readonly WasmKnownValue[]): ScreenKnownValue[] {
  const list = values
    .map((value) => ({ text: value.text.trim(), kind: value.kind ?? 'value' }))
    .filter((value) => codePoints(value.text) >= MIN_KNOWN_CHARS)
    .sort((a, b) => utf8Length(b.text) - utf8Length(a.text) || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
  const out: ScreenKnownValue[] = [];
  for (const value of list) {
    const last = out[out.length - 1];
    if (last && asciiLower(last.text) === asciiLower(value.text) && last.kind === value.kind) continue;
    out.push(value);
  }
  return out;
}

/** The saved computers' hosts and usernames, the same list the phone hands the WASM detector. */
export function useScreenKnownValues(): ScreenKnownValue[] {
  const machines = useMachinesStore((state) => state.machines);
  return useMemo(() => screenKnownValues(collectPhoneKnownValues()), [machines]);
}

/**
 * `detect::screen_spans_with`: what to mask in plain text (a terminal line, a label, the chat box's draft), each mask
 * held to one word as prose reads it (`markup::plain_spans`, src/broadcast/shellWords.ts), as every other masking path
 * is.
 */
export function screenSpans(text: string, known: readonly ScreenKnownValue[]): ScreenMaskSpan[] {
  if (text.length === 0) return [];
  return shellWords(text, [], spansWith(text, known, true, []), (piece, runnable) =>
    spansWith(piece, known, true, runnable),
  );
}

/**
 * `detect::reading_spans`: what to mask in a reading of Markdown or of drawn text, unmerged and unclipped, so each mask
 * is clipped on its own before they are joined (src/broadcast/shellWords.ts): with `values`, `name=value` secrets too,
 * and `runnable` (ranges of `text`, in order) holding text a shell runs (shell fences, inline code, a shell card's
 * command), where shell-only rules apply (`API_KEY= curl …` assigns nothing).
 */
export function readingSpans(
  text: string,
  known: readonly ScreenKnownValue[],
  values: boolean,
  runnable: readonly Range[],
): ScreenMaskSpan[] {
  if (text.length === 0) return [];
  return spansWith(text, known, values, runnable);
}

type Range = { readonly start: number; readonly end: number };

/**
 * `detect::token_spans`: what to mask in `text` that is a token on its own (keys, emails, IPs, links' secrets, known
 * values), without reading any `name=value`: for text whose runs were joined across Markdown structure, where a value
 * must not be read over a code span's end (src/broadcast/markup.ts).
 */
export function tokenSpans(text: string, known: readonly ScreenKnownValue[]): ScreenMaskSpan[] {
  if (text.length === 0) return [];
  return mergeScreenSpans(spansWith(text, known, false, []));
}

function spansWith(
  text: string,
  known: readonly ScreenKnownValue[],
  values: boolean,
  runnable: readonly Range[],
): ScreenMaskSpan[] {
  const spans: ScreenMaskSpan[] = [];
  privateKeyBlocks(text, spans);
  knownValues(text, known, spans);
  // Runnable text as bash reads it, for every reader of it.
  const shells = runnable.map((range) => new Shell(text, range));
  if (values) {
    bearerTokens(text, spans);
    secretAssignments(text, runnable, shells, spans);
  }
  for (const shell of shells) shellLinkValues(text, shell, spans);
  let covered = 0;
  for (const [start, chunk, quoted] of chunks(text)) {
    chunkSpans(start, chunk, quoted, spans);
    if (start >= covered) covered = queryValueTail(text, start, chunk, quoted, spans) ?? covered;
  }
  return spans;
}

/**
 * `detect::link_spans`: what to mask in `url`, read whole as one link's address (an explicit `<https://…>` link, which
 * runs to its `>` whatever it holds).
 */
export function linkSpans(url: string): ScreenMaskSpan[] {
  const spans: ScreenMaskSpan[] = [];
  if (isUrl(url)) urlSpans(0, url, spans);
  return mergeScreenSpans(spans);
}

/** `render::push_fixed`: the text drawn in place of one span. */
export function fixedMask(body: string, span: ScreenMaskSpan): string {
  switch (span.kind) {
    case 'email': {
      const at = body.indexOf('@');
      if (at <= 0) return FIXED;
      const local = Array.from(body.slice(0, at));
      return `${local[0]}•••${local.length > 1 ? local[local.length - 1] : ''}@•••••.•••`;
    }
    case 'target':
      return '•••@•••';
    case 'ipv4':
      return '•••.•••.•••.•••';
    case 'ipv6':
      return '••••:••••::••••';
    case 'homeFolder':
      return '~';
    case 'privateKey':
      return FIXED;
    default: {
      // The group's number after the mask, so the labels of different groups never read alike and each reference still
      // finds its own definition (`markup.ts`).
      //
      // CDXC:ScreenshotMode 2026-12-19 WHY: one more bullet per group made every label longer than the one before, so
      // 10,000 email reference links (a 494 KB reply) drew 287 MB in 1.7 s (17 Dec review of maddada/Ghostex#1771). A
      // number keeps them apart in at most ten characters.
      if (span.kind.startsWith('reference')) {
        const group = Number(span.kind.slice('reference'.length));
        return group > 0 ? FIXED + String(group) : FIXED;
      }
      return body.slice(0, clampKeep(body, span.keep)) + FIXED;
    }
  }
}

/** `render::apply_spans` with `MaskStyle::Fixed`: `text` with each span drawn as its fixed mask. */
export function applyScreenSpans(text: string, spans: readonly ScreenMaskSpan[]): string {
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += text.slice(cursor, span.start) + fixedMask(text.slice(span.start, span.end), span);
    cursor = span.end;
  }
  return out + text.slice(cursor);
}

/**
 * A pill label with its private values masked, or null when it has none. Every kind of space counts as a space, so a
 * label the parser joined with no-break spaces (`password:\u00a0abc123`) reads as typed.
 */
export function fixedMaskLabel(label: string, known: readonly ScreenKnownValue[]): string | null {
  let spaced = '';
  for (let i = 0; i < label.length; i++) spaced += isWhitespace(label[i]) ? ' ' : label[i];
  const spans = screenSpans(spaced, known);
  if (spans.length === 0) return null;
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += label.slice(cursor, span.start) + fixedMask(label.slice(span.start, span.end), span);
    cursor = span.end;
  }
  return out + label.slice(cursor);
}

/**
 * `words`, selected from `source`, masked as they read in `source` (`spans`, found on all of `source`): a value only
 * recognisable with its context (the `abc123` of `password: abc123`) is masked too. '' when `words` is not found exactly
 * once in `source`.
 */
export function fixedMaskWithin(source: string, words: string, spans: readonly ScreenMaskSpan[]): string {
  const at = source.indexOf(words);
  if (words.length === 0 || at < 0 || source.indexOf(words, at + 1) >= 0) return '';
  const end = at + words.length;
  let out = '';
  let cursor = at;
  for (const span of spans) {
    if (span.end <= at || span.start >= end) continue;
    const inside = span.start >= at && span.end <= end;
    out +=
      source.slice(cursor, Math.max(span.start, at)) +
      (inside ? fixedMask(source.slice(span.start, span.end), span) : '••••••••');
    cursor = Math.min(span.end, end);
  }
  return out + source.slice(cursor, end);
}

// ---- span.rs -------------------------------------------------------------------------------------------------------

function span(start: number, end: number, keep: number, kind: ScreenMaskKind): ScreenMaskSpan {
  return { start, end, keep, kind };
}

/** `span::merge`: in order, overlapping spans joined (a different kind makes a plain value). */
export function mergeScreenSpans(input: ScreenMaskSpan[]): ScreenMaskSpan[] {
  const spans = input
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || b.end - a.end || Number(a.kind === 'value') - Number(b.kind === 'value'));
  const out: ScreenMaskSpan[] = [];
  for (const next of spans) {
    const last = out[out.length - 1];
    if (last && next.start < last.end) {
      if (next.end > last.end) {
        last.end = next.end;
        if (last.kind !== next.kind) {
          last.kind = 'value';
          last.keep = 0;
        }
      }
    } else {
      out.push({ ...next });
    }
  }
  return out;
}

function clampKeep(body: string, keep: number): number {
  let at = Math.min(keep, body.length);
  if (at > 0 && at < body.length && isLowSurrogate(body.charCodeAt(at))) at -= 1;
  return at;
}

// ---- detect.rs -----------------------------------------------------------------------------------------------------

/**
 * `markdown_links::ends_bare_link`: punctuation that ends a bare address in the chat: CJK and full-width punctuation,
 * curly quotes and the ellipsis (`?token=abc123…`).
 */
function endsBareLink(c: string | undefined): boolean {
  if (c === undefined) return false;
  const code = c.charCodeAt(0);
  return (
    (code >= 0x2018 && code <= 0x201f) ||
    code === 0x2026 ||
    (code >= 0x3000 && code <= 0x3004) ||
    (code >= 0x3008 && code <= 0x3020) ||
    (code >= 0x302a && code <= 0x3030) ||
    (code >= 0x3036 && code <= 0x3037) ||
    (code >= 0x303d && code <= 0x303f) ||
    (code >= 0xfe10 && code <= 0xfe1f) ||
    (code >= 0xfe30 && code <= 0xfe6b) ||
    (code >= 0xff01 && code <= 0xff0f) ||
    (code >= 0xff1a && code <= 0xff20) ||
    (code >= 0xff3b && code <= 0xff40) ||
    (code >= 0xff5b && code <= 0xff65)
  );
}

function chunkSep(c: string): boolean {
  return isWhitespace(c) || endsBareLink(c) || '\u{feff}\u0002\u0003"\'`<>()[]{},;|•'.includes(c);
}

/**
 * `detect::chunks`: the chunks of `text` with their offsets, trailing sentence punctuation dropped, and whether each is a
 * link that opens right after an ASCII quote (then wide punctuation is part of it, as in a quoted command argument).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: wide punctuation (`…`, `，`) ends a chunk as it ends the chat's bare links, but
 * cutting a link's sign-in there drew its password (`https://alice:orchid，lavender@example.org/`) and cutting a quoted
 * link drew the rest of its token (`curl 'https://example.org/?token=orchid，lavender'`), both hidden on main (17 Dec
 * review of maddada/Ghostex#1771). Neither is cut now.
 */
function chunks(text: string): [number, string, boolean][] {
  const out: [number, string, boolean][] = [];
  let start: number | null = null;
  // Inside a link's bracketed IPv6 host (`https://[2001:db8::1]/?code=…`), which a bracket would otherwise cut from its
  // link.
  let host = false;
  // The open chunk: a link a quote opened, where its authority starts while the chunk is still in it, and the sign-in
  // part read ahead from a wide punctuation mark (where it stops, its last `@`).
  let quoted = false;
  let authority: number | null = null;
  let ahead: [number, number | null] | null = null;
  for (let index = 0; index < text.length; index++) {
    const c = text[index]!;
    if (host && !isWhitespace(c)) {
      host = c !== ']';
      continue;
    }
    host = false;
    if (c === '[' && start !== null && text.slice(0, index).endsWith('://')) {
      host = true;
      continue;
    }
    if (authority !== null && index >= authority && (c === '/' || c === '?' || c === '#')) authority = null;
    // Every link in the chunk has its sign-in, a link given to a name or a parameter too (`URL=https://…`,
    // `?next=https://…`).
    if (c === ':' && start !== null && text.startsWith('://', index)) authority = index + 3;
    if (chunkSep(c)) {
      const wide = !isWhitespace(c) && endsBareLink(c);
      // Wide punctuation with a letter or digit right after it is inside the word.
      if (start !== null && wide && !wideCut(text, index)) continue;
      if (start !== null && wide) {
        if (quoted) continue;
        if (authority !== null) {
          if (ahead === null || index >= ahead[0]) ahead = signInAt(text, index);
          if (ahead[1] !== null && ahead[1] > index) continue;
        }
      }
      if (start !== null) out.push([start, text.slice(start, index), quoted]);
      start = null;
    } else if (start === null) {
      start = index;
      authority = null;
      quoted =
        index > 0 && (text[index - 1] === '"' || text[index - 1] === "'") && authorityStart(text, index) !== null;
      ahead = null;
    }
  }
  if (start !== null) out.push([start, text.slice(start), quoted]);
  return out
    .map(([begin, chunk, link]): [number, string, boolean] => [begin, trimEnd(chunk, '.:!?*_~'), link])
    .filter(([, chunk]) => chunk.length > 0);
}

/**
 * `detect::query_value_tail`: the query of a link that a chunk separator (`;`, `,`, `(`) cut: the cut value runs on to
 * the next `&` or `#`, and every later secret parameter up to the link's end is masked too. Returns where the link
 * ends, so a chunk inside it is not scanned for this again.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: chunks end at `;` and `,`, so `?token=abc;d123`, `?token=abc.,d123`, the `&sig=`
 * or `&code=` after such a cut and `/callback;v=1?code=…` were drawn (phone and desktop reviews). The desktop's rule
 * (maddada/Ghostex#1771), ported as it is so the two detectors agree.
 */
function queryValueTail(
  text: string,
  chunkStart: number,
  linkChunk: string,
  quoted: boolean,
  spans: ScreenMaskSpan[],
): number | null {
  // A link given to a name or option is read from its scheme, so its code after the cut is still found
  // (`URL=https://example.org/callback;v=1?code=abc123`).
  const scheme = embeddedUrlStart(linkChunk);
  const start = scheme === null ? chunkStart : chunkStart + scheme;
  const chunk = scheme === null ? linkChunk : linkChunk.slice(scheme);
  if (urlPrefixLenAt(chunk, 0, !quoted) !== chunk.length) return null;
  // The chunk dropped its trailing sentence punctuation: the cut comes after it.
  let end = start + chunk.length;
  while (end < text.length && '.:!?*_'.includes(text[end]!)) end += 1;
  if (!(text[end] === ';' || text[end] === ',' || text[end] === '(')) return null;
  let depth = 0;
  let linkEnd = end;
  for (; linkEnd < text.length; linkEnd++) {
    const c = text[linkEnd]!;
    // An unmatched `)` or `]` ends the link, as `urlPrefixLenAt` reads it.
    if (
      isWhitespace(c) ||
      '"\'`<>{}|\u0002\u0003'.includes(c) ||
      (!quoted && wideCut(text, linkEnd)) ||
      ((c === ')' || c === ']') && depth === 0)
    ) {
      break;
    }
    if (c === '(' || c === '[') depth += 1;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
  }
  // Only what follows the cut is trimmed: when that is all sentence punctuation (`https://a.org/x.; next`), the separator
  // ended the sentence, not a link, so nothing was cut.
  const afterCut = trimEnd(text.slice(end, linkEnd), '.,:;!?*_~');
  if (afterCut.length === 0) return null;
  linkEnd = end + afterCut.length;
  // Every pair from the chunk's last one (or the link's first after the cut) to the link's end. The chunk's last pair:
  // after its last `?`, `&` or `#`, also a query nested in a parameter (`?redirect=/login?token=abc123;def456`).
  let offset: number;
  const query = findAny(chunk, '?#', 0);
  if (query !== null) {
    const lastPair = Math.max(chunk.lastIndexOf('?'), chunk.lastIndexOf('&'), chunk.lastIndexOf('#'));
    offset = start + lastPair + 1;
  } else {
    const later = findAny(text.slice(end, linkEnd), '?#', 0);
    if (later === null) return linkEnd;
    offset = end + later + 1;
  }
  for (const pair of text.slice(offset, linkEnd).split(/[&#?]/)) {
    secretPairs(pair, offset, spans);
    offset += pair.length + 1;
  }
  return linkEnd;
}

/**
 * `detect::secret_pairs`: masks the value of the query `pair` starting at `at` when its name is secret. A secret value
 * keeps its `;` (`token=abc123;def456`); a pair whose name is not secret may hold the next pair after a `;`
 * (`mode=login;code=abc123`), which is read the same way.
 */
function secretPairs(pair: string, from: number, spans: ScreenMaskSpan[]): void {
  let at = from;
  let rest = pair;
  for (;;) {
    const equals = rest.indexOf('=');
    if (equals < 0) return;
    // A `;` before the `=` starts the pair: its name is after the last one.
    const name = rest.slice(rest.lastIndexOf(';', equals) + 1, equals);
    const value = rest.slice(equals + 1);
    if (value.length > 0 && secretParameter(name)) {
      spans.push(span(at + equals + 1, at + rest.length, 0, 'value'));
      return;
    }
    const next = value.indexOf(';');
    if (next < 0) return;
    const skip = equals + 1 + next + 1;
    at += skip;
    rest = rest.slice(skip);
  }
}

function chunkSpans(start: number, chunk: string, quoted: boolean, spans: ScreenMaskSpan[]): void {
  if (urlPrefixLenAt(chunk, 0, !quoted) === chunk.length) {
    urlSpans(start, chunk, spans);
    return;
  }
  // A link given to a name or option (`URL=https://…`, `--url=https://…`) is read as a link from its scheme: its query
  // is the link's, not a `name=value` of the text around it.
  const scheme = embeddedUrlStart(chunk);
  if (scheme !== null && urlPrefixLenAt(chunk, scheme) === chunk.length - scheme) {
    urlSpans(start + scheme, chunk.slice(scheme), spans);
    return;
  }
  for (const at of indexesOf(chunk, '@')) addressSpans(start, chunk, at, spans);
  ipSpans(start, chunk, spans);
  jwtSpans(start, chunk, spans);
  keySpans(start, chunk, spans);
}

const isSchemeChar = (c: string | undefined) => isAsciiAlnum(c) || c === '+' || c === '-' || c === '.';

/** `detect::embedded_url_start`: where a link starts after `=` or `:` inside a chunk (`URL=https://…`), or null. */
function embeddedUrlStart(chunk: string): number | null {
  const marker = chunk.indexOf('://');
  if (marker < 0) return null;
  let scheme = marker;
  while (scheme > 0 && isSchemeChar(chunk[scheme - 1])) scheme -= 1;
  return scheme > 0 && scheme < marker && (chunk[scheme - 1] === '=' || chunk[scheme - 1] === ':') ? scheme : null;
}

function urlSpans(start: number, url: string, spans: ScreenMaskSpan[]): void {
  const authorityEnd = authoritySpans(start, url, spans);
  // An email, a JWT or a key with a known prefix in the path (`/users/alice@example.com`), also in a link inside a
  // parameter. Other ids in a path stay, so the link still reads as the link it is.
  const path = url.slice(authorityEnd);
  for (const index of indexesOf(path, '@')) addressSpans(start + authorityEnd, path, index, spans);
  jwtSpans(start + authorityEnd, path, spans);
  let pieceStart = 0;
  for (const piece of splitAny(path, '/?&=#;')) {
    const keep = knownPrefixLen(piece);
    if (keep !== null) {
      const end = pieceStart + keep + bodyRun(piece.slice(keep), true).length;
      spans.push(span(start + authorityEnd + pieceStart, start + authorityEnd + end, keep, 'key'));
    }
    pieceStart += piece.length + 1;
  }
  const query = findAny(url, '?#', 0);
  if (query === null) return;
  // An address in the query (`&ip=10.20.30.40`).
  ipSpans(start + query + 1, url.slice(query + 1), spans);
  // The query's pairs, in one pass: `?`, `&`, `#` and `;` each start one, so a query nested in a parameter is read too
  // (`?redirect=/login?token=…`, `?redirect=https://b.org/?token=…`), and a link inside a parameter gives its sign-in and
  // host. A secret value runs to its `&`, `#` or `;`.
  //
  // CDXC:ScreenshotMode 2026-12-17 WHY: reading a nested link again for each parameter that held one overflowed the
  // stack on `?a=` ten thousand times over and took seconds on long chains (desktop twelfth review), so nothing here
  // recurses or rereads: every character of the query is read once.
  let at = query + 1;
  while (at < url.length) {
    const pairEnd = findAny(url, '?&#;', at) ?? url.length;
    const eq = url.indexOf('=', at);
    if (eq < 0 || eq >= pairEnd) {
      at = pairEnd + 1;
      continue;
    }
    const name = url.slice(at, eq);
    const from = eq + 1;
    if (secretParameter(name)) {
      const to = findAny(url, '&#;', from) ?? url.length;
      if (to > from) spans.push(span(start + from, start + to, 0, 'value'));
      at = to + 1;
      continue;
    }
    if (url.slice(from, pairEnd).includes('://')) authoritySpans(start + from, url.slice(from, pairEnd), spans);
    at = pairEnd + 1;
  }
}

/** `detect::authority_spans`: a link's sign-in (`user:password@`, both masked) and IP host; where its authority ends. */
function authoritySpans(start: number, url: string, spans: ScreenMaskSpan[]): number {
  const scheme = url.indexOf('://');
  const afterScheme = scheme >= 0 ? scheme + 3 : 0;
  const authorityEnd = findAny(url, '/?#', afterScheme) ?? url.length;
  const authority = url.slice(afterScheme, authorityEnd);
  const at = authority.lastIndexOf('@');
  let hostStart = afterScheme;
  if (at >= 0) {
    spans.push(span(start + afterScheme, start + afterScheme + at, 0, 'value'));
    hostStart = afterScheme + at + 1;
  }
  ipSpans(start + hostStart, url.slice(hostStart, authorityEnd), spans);
  return authorityEnd;
}

const SECRET_PARAMETERS = new Set([
  'sk',
  'key',
  'code',
  'sig',
  'signature',
  'auth',
  'pass',
  'pwd',
  'otp',
  'ticket',
  'x-amz-signature',
  'x-amz-credential',
  'x-amz-security-token',
]);

function secretParameter(raw: string): boolean {
  const name = asciiLower(raw);
  return SECRET_PARAMETERS.has(name) || nameParts(name).some(secretPart);
}

function addressSpans(start: number, chunk: string, at: number, spans: ScreenMaskSpan[]): void {
  const localOk = (c: string) => isAsciiAlnum(c) || '._%+-'.includes(c);
  let localStart = at;
  while (localStart > 0 && localOk(chunk[localStart - 1])) localStart -= 1;
  const local = chunk.slice(localStart, at);
  if (local.length === 0 || local === 'git' || local.startsWith('.')) return;
  let domainEnd = at + 1;
  while (domainEnd < chunk.length && (isAsciiAlnum(chunk[domainEnd]) || '.-'.includes(chunk[domainEnd])))
    domainEnd += 1;
  const domain = trimEnd(chunk.slice(at + 1, domainEnd), '.-');
  if (domain.length === 0 || !isAsciiAlnum(domain[0])) return;
  const dots = domain.split('.').length - 1;
  const numeric = /^[0-9.]*$/.test(domain);
  if (numeric && dots !== 3) return;
  const kind: ScreenMaskKind = dots > 0 && !numeric ? 'email' : 'target';
  spans.push(span(start + localStart, start + at + 1 + domain.length, 0, kind));
}

function ipSpans(start: number, chunk: string, spans: ScreenMaskSpan[]): void {
  let index = 0;
  while (index < chunk.length) {
    if (!isAsciiDigit(chunk[index]) || (index > 0 && (isAsciiAlnum(chunk[index - 1]) || chunk[index - 1] === '.'))) {
      index += 1;
      continue;
    }
    const len = ipv4Len(chunk, index);
    if (len !== null) {
      const address = chunk.slice(index, index + len);
      if (!address.startsWith('127.') && address !== '0.0.0.0') {
        spans.push(span(start + index, start + index + len, 0, 'ipv4'));
      }
      index += len;
      continue;
    }
    index += 1;
  }
  ipv6Spans(start, chunk, spans);
}

/** `ipv4_len` of the text from `from`. */
function ipv4Len(rest: string, from = 0): number | null {
  let index = from;
  for (let part = 0; part < 4; part++) {
    let digits = 0;
    while (digits <= 3 && isAsciiDigit(rest[index + digits])) digits += 1;
    if (digits < 1 || digits > 3) return null;
    if (Number(rest.slice(index, index + digits)) > 255) return null;
    index += digits;
    if (part < 3) {
      if (rest[index] !== '.') return null;
      index += 1;
    }
  }
  const next = rest[index];
  const continues = isAsciiAlnum(next) || (next === '.' && isAsciiDigit(rest[index + 1]));
  return continues ? null : index - from;
}

function ipv6Spans(start: number, chunk: string, spans: ScreenMaskSpan[]): void {
  const ipv6Char = (c: string | undefined) => isAsciiHex(c) || c === ':';
  let index = 0;
  while (index < chunk.length) {
    let begin = index;
    while (begin < chunk.length && !ipv6Char(chunk[begin])) begin += 1;
    if (begin >= chunk.length) break;
    let len = 0;
    while (begin + len < chunk.length && (ipv6Char(chunk[begin + len]) || chunk[begin + len] === '.')) len += 1;
    const run = trimEnd(chunk.slice(begin, begin + len), ':.');
    index = begin + Math.max(len, 1);
    const beforeOk = begin === 0 || !(isAsciiAlnum(chunk[begin - 1]) || chunk[begin - 1] === '_');
    if (!beforeOk || run.length < 6) continue;
    const groups = run.split(':');
    const filled = groups.filter((group) => group.length > 0).length;
    const double = run.includes('::');
    const shaped = groups.every(
      (group) =>
        (group.length <= 4 && [...group].every((c) => isAsciiHex(c))) ||
        (group.includes('.') && ipv4Len(group) === group.length),
    );
    const enough = (groups.length === 8 && filled === 8) || (double && filled >= 3);
    const digit = /[0-9]/.test(run);
    if (shaped && enough && digit && !run.includes(':::')) {
      spans.push(span(start + begin, start + begin + run.length, 0, 'ipv6'));
    }
  }
}

function jwtSpans(start: number, chunk: string, spans: ScreenMaskSpan[]): void {
  let search = 0;
  for (;;) {
    const begin = chunk.indexOf('eyJ', search);
    if (begin < 0) return;
    search = begin + 3;
    if (begin > 0 && !'=:/'.includes(chunk[begin - 1])) continue;
    let len = 0;
    while (begin + len < chunk.length && (isAsciiAlnum(chunk[begin + len]) || '-_.'.includes(chunk[begin + len]))) {
      len += 1;
    }
    // A sentence's full stop after the signature is not part of it.
    while (len > 0 && chunk[begin + len - 1] === '.') len -= 1;
    const parts = chunk.slice(begin, begin + len).split('.');
    if (parts.length === 3 && parts[0].length >= 10 && parts[1].length >= 4) {
      spans.push(span(start + begin, start + begin + len, 3, 'jwt'));
    }
  }
}

function keySpans(start: number, chunk: string, spans: ScreenMaskSpan[]): void {
  for (const [tokenStart, token] of tokens(chunk)) {
    let pieceStart = 0;
    let found = false;
    for (const piece of splitAny(token, '/?&@')) {
      const keep = knownPrefixLen(piece);
      if (keep !== null) {
        const end = pieceStart + keep + bodyRun(piece.slice(keep), true).length;
        spans.push(span(start + tokenStart + pieceStart, start + tokenStart + end, keep, 'key'));
        found = true;
      } else if (awsKeyId(piece)) {
        spans.push(span(start + tokenStart + pieceStart, start + tokenStart + pieceStart + piece.length, 4, 'key'));
        found = true;
      }
      pieceStart += piece.length + 1;
    }
    if (!found && randomToken(token)) {
      spans.push(span(start + tokenStart, start + tokenStart + token.length, 0, 'key'));
    }
  }
}

function knownPrefixLen(piece: string): number | null {
  if (!knownPrefix(piece)) return null;
  let longest: number | null = null;
  for (const known of PREFIXES) {
    if (piece.startsWith(known.prefix)) longest = Math.max(longest ?? 0, known.prefix.length);
  }
  return longest;
}

function privateKeyBlocks(text: string, spans: ScreenMaskSpan[]): void {
  const marker = 'PRIVATE KEY-----';
  let search = 0;
  for (;;) {
    const found = text.indexOf(marker, search);
    if (found < 0) return;
    const headerEnd = found + marker.length;
    // A block's own `-----END … PRIVATE KEY-----` line starts nothing: read as a header, it hid all the text after the
    // block.
    const dashes = found >= 5 ? text.lastIndexOf('-----', found - 5) : -1;
    if (text.startsWith('END', dashes < 0 ? 0 : dashes + 5) && (dashes < 0 ? 0 : dashes + 5) + 3 <= found) {
      search = headerEnd;
      continue;
    }
    const close = text.indexOf('-----END', headerEnd);
    const end = close >= 0 ? close : text.length;
    spans.push(span(headerEnd, end, 0, 'privateKey'));
    search = Math.max(end, headerEnd);
    if (search >= text.length) return;
    search += 1;
    if (isLowSurrogate(text.charCodeAt(search))) search += 1;
  }
}

function knownValues(text: string, known: readonly ScreenKnownValue[], spans: ScreenMaskSpan[]): void {
  if (known.length === 0) return;
  const lower = asciiLower(text);
  const word = (c: string | undefined) => c !== undefined && (c === '_' || isAlphanumeric(c));
  for (const value of known) {
    const needle = asciiLower(value.text);
    for (let index = lower.indexOf(needle); index >= 0; index = lower.indexOf(needle, index + needle.length)) {
      const end = index + needle.length;
      const before = codePointBefore(text, index);
      const after = codePointAt(text, end);
      if (value.kind === 'value') {
        const edgeWord = (edge: string | undefined, inner: string | undefined) => word(edge) && word(inner);
        if (edgeWord(before, codePointAt(needle, 0)) || edgeWord(after, codePointBefore(needle, needle.length))) {
          continue;
        }
        spans.push(span(index, end, 0, 'known'));
      } else {
        if (word(after) || after === '-' || after === '.') continue;
        const trimmed = trimEnd(value.text, '/\\');
        const keep = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
        spans.push(span(index, end, keep >= 0 ? keep + 1 : 0, 'homeFolder'));
      }
    }
  }
}

/**
 * CDXC:ScreenshotMode 2026-12-17 WHY: a token needed a digit, and only one space could follow the scheme, so
 * `Authorization: Bearer abcdefghijklmnop`, `Bearer  abc123456789xyz`, `Bearer abc123456789~xyz` and short tokens showed
 * (desktop and phone reviews): a token needed twelve characters and a digit, one space, no `~`, and a sentence's full stop
 * joined it. On an `Authorization` header line any token of three characters is the credential; elsewhere
 * `Bearer`/`Basic` need a digit and six characters and `token` twelve, so prose (`Bearer authentication`, `token 5`)
 * stays readable.
 */
function bearerTokens(text: string, spans: ScreenMaskSpan[]): void {
  const lower = asciiLower(text);
  const headers: number[] = [];
  for (let at = lower.indexOf('authorization'); at >= 0; at = lower.indexOf('authorization', at + 13)) headers.push(at);
  const lines: number[] = [];
  for (let at = lower.indexOf('\n'); at >= 0; at = lower.indexOf('\n', at + 1)) lines.push(at);
  /** The last entry of sorted `list` below `index`, or -1. */
  const lastBelow = (list: readonly number[], index: number) => {
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle]! < index) low = middle + 1;
      else high = middle;
    }
    return low > 0 ? list[low - 1]! : -1;
  };
  for (const scheme of ['bearer ', 'basic ', 'token ']) {
    for (let index = lower.indexOf(scheme); index >= 0; index = lower.indexOf(scheme, index + scheme.length)) {
      const before = codePointBefore(text, index);
      if (index > 0 && before !== undefined && isAlphanumeric(before)) continue;
      // A token may follow more spaces, and sit in a code span or quotes (`Bearer `abc123…``).
      let from = index + scheme.length;
      while (text[from] === ' ' || text[from] === '\t') from += 1;
      if (text[from] === CODE_OPEN || text[from] === '"' || text[from] === "'") from += 1;
      let len = 0;
      while (
        from + len < text.length &&
        !(isWhitespace(text[from + len]) || '"\'`,;\u0002\u0003'.includes(text[from + len]))
      ) {
        len += 1;
      }
      // A sentence's full stop is not part of it (`Bearer abcdefghijklmnop. Then retry.`).
      while (len > 0 && '.,:!?'.includes(text[from + len - 1]!)) len -= 1;
      const token = text.slice(from, from + len);
      const lineStart = lastBelow(lines, index) + 1;
      const header = scheme !== 'token ' && lastBelow(headers, index) >= lineStart;
      // On an `Authorization` line any token after the scheme is the credential; elsewhere it needs a digit, and after
      // `token` twelve characters (`token 5` is prose).
      const long = scheme === 'token ' ? 12 : 6;
      const tokenish =
        token.length >= (header ? 3 : long) && /^[A-Za-z0-9\-_.~/+=]*$/.test(token) && (header || /[0-9]/.test(token));
      if (tokenish) spans.push(span(from, from + len, 0, 'value'));
    }
  }
}

function secretAssignments(
  text: string,
  runnable: readonly Range[],
  shells: readonly Shell[],
  spans: ScreenMaskSpan[],
): void {
  const ident = (c: string | undefined) => c !== undefined && (isAsciiAlnum(c) || '_-.'.includes(c));
  /*
   * CDXC:ScreenshotMode 2026-12-17 WHY: a name had to start after a non-name character, and `-` is one, so the `--flag`
   * branches below never ran and `--password=abc123` / `--password abc123` stayed readable (Astra sixteenth check). A
   * name may also start right after a `--` that itself starts a word. The desktop's `detect.rs` has the same gap.
   */
  const flagStart = (at: number) =>
    at >= 2 && text[at - 1] === '-' && text[at - 2] === '-' && (at === 2 || !ident(text[at - 3]));
  let index = 0;
  // Kept up to date as names are found left to right: whether the name sits inside a code span or block (between
  // `CODE_OPEN` and `CODE_CLOSE`), and which quotes are open on its line.
  let scanned = 0;
  const context = newContext();
  let queryWord: QueryWord | null = null;
  while (index < text.length) {
    if (
      !(isAsciiAlpha(text[index]) || text[index] === '_') ||
      (index > 0 && ident(text[index - 1]) && !flagStart(index))
    ) {
      index += 1;
      continue;
    }
    const nameStart = index;
    readContext(context, text, scanned, nameStart);
    scanned = nameStart;
    while (index < text.length && ident(text[index])) index += 1;
    // A name ends in a letter, digit or `_`: `Use --token. Then retry.` ends a sentence.
    while (index > nameStart && (text[index - 1] === '.' || text[index - 1] === '-')) index -= 1;
    const name = text.slice(nameStart, index);
    const flag = nameStart >= 2 && text.slice(nameStart - 2, nameStart) === '--';
    if (name.length > 64 || !(flag ? secretFlag(name) : secretName(name))) continue;
    // A link's query parameter is read by the link's rules (`urlSpans`: each value to its `&` or `#`), so
    // `?token=abc123&force#confirm` keeps `&force#confirm`. Only after a query's `?` or `&` (never `&&`, which starts the
    // next command: `https://a.org/&&API_KEY=abc123`).
    const queryMark =
      nameStart > 0 &&
      (text[nameStart - 1] === '?' || (text[nameStart - 1] === '&' && (nameStart < 2 || text[nameStart - 2] !== '&')));
    if (queryMark) {
      // The word read so far is kept, so a link with many parameters is read once instead of back to its start for
      // each one.
      const boundary = (c: string) => isAsciiWhitespace(c) || '"\'<(\u0002'.includes(c);
      let word = queryWord;
      if (word !== null) {
        for (let at = word.read; at < nameStart; at++) {
          if (boundary(text[at]!)) {
            word = null;
            break;
          }
        }
      }
      if (word === null) {
        let wordStart = nameStart;
        while (wordStart > 0 && !boundary(text[wordStart - 1]!)) wordStart -= 1;
        word = { start: wordStart, read: wordStart, scheme: null, query: false };
      }
      queryWord = readQueryWord(word, text, nameStart);
      if (queryWord.query) continue;
    }
    let first = 0;
    while (first < runnable.length && runnable[first]!.end <= nameStart) first += 1;
    const runnableHere = first < runnable.length && runnable[first]!.start <= nameStart;
    // In an unquoted shell word, the value is the word's literal text after the separator.
    if (runnableHere && shellAssignment(text, shells[first]!, nameStart, index, flag, name, spans)) continue;
    let cursor = index;
    const afterSpaces = (from: number) => {
      let at = from;
      while (text[at] === ' ' || text[at] === '\t') at += 1;
      return at;
    };
    // The quote or code span closing a quoted name (`"password":`, `` `API_KEY` = ``). A flag's value never comes from
    // another code span (`` `--password` `echo ok` `` are two commands, `` `--token` instead `` is prose), unless `=` joins
    // them into one word as drawn (`` `--token`=`abc123` ``).
    const closer = text[cursor] === '"' || text[cursor] === "'" || text[cursor] === '`' || text[cursor] === CODE_CLOSE;
    if (closer && (!flag || (text[cursor] === CODE_CLOSE && text[cursor + 1] === '='))) {
      cursor += 1;
    }
    cursor = afterSpaces(cursor);
    // A line continuation between the name and its `=` joins them, as the shell does (`export API_KEY\↵=abc123`). Chat
    // Markdown draws that backslash as a line break, so in prose a line break right before the `=` joins them too.
    if (!flag) {
      const breaks = context.inCode ? ['\\\n', '\\\r\n'] : ['\\\n', '\\\r\n', '\n', '\r\n'];
      const joined = breaks.find((line) => text.startsWith(line, cursor) && text[cursor + line.length] === '=');
      if (joined !== undefined) cursor += joined.length;
    }
    const at = text[cursor];
    const colon = at === ':';
    let spaced: boolean;
    if (at === '=' && text[cursor + 1] !== '=') spaced = false;
    else if (at === ':' && text[cursor + 1] !== ':') spaced = false;
    else if ((at === ' ' || at === '\t') && flag)
      spaced = true; // `--token value`
    else if (flag && cursor > index)
      spaced = true; // `--token"value`
    else continue;
    if (!spaced) {
      // In text a shell runs, an empty assignment (`API_KEY= curl …`, `API_KEY=` at a line's end, also in a shell body:
      // `sh -c 'API_KEY= ./deploy'`) has no value: the next word is the command it runs. Elsewhere (`password= secret123`
      // in a config file or a sentence, or quoted data: `echo 'password= secret123' > .env`) the value follows.
      if (
        runnableHere &&
        (enclosingQuote(context) === null || context.body) &&
        text[cursor] === '=' &&
        text[cursor - 1] !== ' ' &&
        text[cursor - 1] !== '\t' &&
        (cursor + 1 >= text.length || isAsciiWhitespace(text[cursor + 1]!))
      ) {
        continue;
      }
      cursor += 1;
    }
    // In code a line continuation right after `=` joins the next line's word to the value (`export API_KEY=\↵abc123`);
    // with a space after it, the assignment is empty.
    if (!spaced && context.inCode && text.startsWith('\\\n', cursor)) {
      if (cursor + 2 < text.length && !isAsciiWhitespace(text[cursor + 2]!)) cursor += 2;
      else continue;
    }
    // The value after a code span that holds the name: right after it (`` `API_KEY=`abc123 ``) or, after a label's `:`,
    // past a space (`` `Password:` abc123 ``). An assignment's code span followed by a space ends it (`` `export
    // API_KEY=` to clear the key ``).
    if (text[cursor] === CODE_CLOSE && (colon || (cursor + 1 < text.length && !isAsciiWhitespace(text[cursor + 1]!)))) {
      cursor += 1;
    }
    cursor = afterSpaces(cursor);
    // A flag's value continued on the next line (`--password \↵  abc123`).
    while (spaced && text.startsWith('\\\n', cursor)) cursor = afterSpaces(cursor + 2);
    // A flag's value is the argument after it, never the next flag (`--password --token abc123`); `-abc123` is a value.
    if (spaced && text.startsWith('--', cursor)) continue;
    const quotes = copyContext(context);
    readContext(quotes, text, nameStart, cursor);
    const inCode = context.inCode;
    // The shell's word rules hold in code; prose quotes and punctuates around a value, also a flag's (`"… --password
    // abc123","next":…` on a quote's second line).
    const shell = text[cursor] === CODE_OPEN || inCode;
    const c = text[cursor];
    const quote = c === '"' || c === "'" || c === '`' || c === CODE_OPEN ? c : null;
    const word: Word = { flag, shell, enclosing: enclosingQuote(quotes), multiline: inCode };
    // The quote the name sits inside, closing right after the separator, ends an empty assignment (`sh -c "export
    // API_KEY=" && pwd`, `title="API_KEY="`).
    if (word.enclosing !== null && c === word.enclosing) continue;
    // A backtick starting a value in code is a command substitution (`API_KEY=`cat key``).
    if (inCode && c === '`') continue;
    // An empty value (`API_KEY=""`), a quote that closes something before the name (`…API_KEY=","next":…`), or a code
    // span holding a command rather than a value (`` API_KEY=` && pwd` ``): no value, and nothing after it is masked.
    if (cursor + 1 < text.length) {
      const second = text[cursor + 1]!;
      const quoted = c === '"' || c === "'";
      // A quoted part with no letter or digit (of any script) in it before such punctuation closes something earlier
      // (`","`); `';abc123'` and `";日本語"` are values.
      let closesEarlier = false;
      if (quoted && ',;})]'.includes(second)) {
        const close = quoteEnd(text, cursor + 1, c, inCode);
        closesEarlier = close === null || !/[\p{Alphabetic}\p{N}]/u.test(text.slice(cursor + 1, close));
      }
      if (
        (quoted && second === c) ||
        closesEarlier ||
        (c === CODE_OPEN && (isAsciiWhitespace(second) || ';|&,)]}'.includes(second)))
      ) {
        continue;
      }
    }
    const [valueStart, valueEnd, end] = shellValue(text, cursor, word);
    const value = text.slice(valueStart, valueEnd);
    const readable = flag && quote === null && readableArgument(name, value, spaced && !inCode, text.slice(end));
    // A number is a secret after a name that ends in a secret word (`PIN`-like `password: 12345`), not after one that
    // only holds one (`token_count: 500`).
    const number = /^[0-9]+$/.test(value);
    if (!readable && !(number && !secretFlag(name)) && secretValue(value, flag || quote !== null, quote)) {
      // In prose a command substitution the value starts with stays drawn, as in code, and the literal after it is the
      // mask (`API_KEY=$(cat k)••••••••`): a mask holds one word.
      let maskStart = valueStart;
      while (!inCode && maskStart + 2 <= valueEnd && text.startsWith('$(', maskStart)) {
        const closed = proseSubstitutionEnd(text, maskStart);
        if (closed === null || closed >= valueEnd) break;
        maskStart = closed;
      }
      spans.push(span(maskStart, valueEnd, 0, 'value'));
      // CDXC:ScreenshotMode 2026-12-17 WHY: rule 0 cuts every substitution out of a mask, so names inside one are read
      // on their own; skipping past the value hid nothing of `export TOKEN="$(API_KEY="abc123" ./deploy)"` (desktop
      // random run).
      index = inCode && (value.includes('$(') || value.includes('`')) ? valueStart : end;
    }
  }
}

/**
 * `detect::QueryWord`: the word before a query's `?` or `&` name, read so far (to `read`): whether it is a link already
 * in its query, whose parameters the link's rules read (`urlSpans`). `scheme`: where its first `://` starts; `query`:
 * whether a `?` or `#` follows that `://`.
 */
type QueryWord = { readonly start: number; read: number; scheme: number | null; query: boolean };

/** `QueryWord::read_to`: `word` read on to `end`. */
function readQueryWord(word: QueryWord, text: string, end: number): QueryWord {
  let { scheme, query } = word;
  if (scheme === null) {
    // A `://` may straddle what was read before.
    const from = Math.max(word.read - 2, word.start);
    const found = text.slice(from, end).indexOf('://');
    scheme = found < 0 ? null : from + found;
  }
  // Characters before `read` were looked at already (and a `://` found now straddling it holds no `?` or `#`).
  if (scheme !== null && !query) {
    for (let at = Math.max(scheme, word.read); at < end; at++) {
      if (text[at] === '?' || text[at] === '#') {
        query = true;
        break;
      }
    }
  }
  return { start: word.start, read: end, scheme, query };
}

/**
 * `detect::shell_assignment`: a secret's value in an unquoted shell word of runnable text, read with the shell tokenizer
 * (src/broadcast/shell.ts): after `NAME=` or `--name=`, the rest of that word; after `--name` or `NAME:` ending a word,
 * the next word of its command. The value is every literal part of that word (unquoted, quoted, escaped, a parameter),
 * never a command substitution, which runs. Returns whether the name was such a word's (whether a mask was found or
 * not); a name inside quotes is quoted data, read as before.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the value reader found a value's end with rules of its own and kept disagreeing
 * with bash: a quoted `)` inside `$(…)` ended it early and hid `--force` while showing `xyz456` (`"abc123$(./deploy
 * --format '%s)' --force)xyz456"`), and literal parts after a substitution showed (`"$(cat "my key")xyz456"`,
 * `` `cat key`xyz456 ``, `$(cat key)"xyz456"`) (desktop thirteenth review). Reading the word the tokenizer gives makes
 * every part agree with bash. A value that is only substitutions and parameters, or one followed by a path (`$HOME/t`,
 * `$(cat t)/x`), is a placeholder; a word right before `(` is a call (`TOKEN=getToken()`).
 */
function shellAssignment(
  text: string,
  shell: Shell,
  nameStart: number,
  nameEnd: number,
  flag: boolean,
  name: string,
  spans: ScreenMaskSpan[],
): boolean {
  const word = shell.wordAt(nameStart);
  if (word === null) return false;
  const part = shell
    .partsOf(word)
    .find((candidate) => candidate.range.start <= nameStart && nameStart < candidate.range.end);
  if (part === undefined || part.kind !== 'plain' || nameEnd > part.range.end) return false;
  // A value that would start past the code span the name is in (`` `API_KEY=`abc123 ``, `` `--token`=`abc123` ``,
  // `` `Password:` abc123 ``) is read as before, across the span's end.
  const pastCode = (at: number) => at >= text.length || text[at] === CODE_CLOSE;
  let valueWord = word;
  let from: number;
  const separator = text[nameEnd];
  if (separator === '=' && text[nameEnd + 1] !== '=' && nameEnd < part.range.end) {
    if (pastCode(nameEnd + 1)) return false;
    from = nameEnd + 1;
  } else if (separator === ':' && !flag && nameEnd < part.range.end) {
    if (nameEnd + 1 < word.range.end) {
      from = nameEnd + 1;
    } else {
      const next = shell.nextWord(word);
      if (next === null) return !pastCode(nameEnd + 1);
      valueWord = next;
      from = next.range.start;
    }
  } else if (flag && nameEnd === word.range.end) {
    const next = shell.nextWord(word);
    if (next === null) return !pastCode(nameEnd);
    valueWord = next;
    from = next.range.start;
  } else {
    return false;
  }
  const parts: ShellPart[] = shell
    .partsOf(valueWord)
    .filter((candidate) => candidate.range.end > from)
    .map((candidate) => ({
      range: { start: Math.max(candidate.range.start, from), end: candidate.range.end },
      kind: candidate.kind,
      sub: candidate.sub,
    }));
  // An empty assignment: the next word is the command it runs (`API_KEY= ./deploy`).
  if (parts.length === 0) return true;
  // A quote that never closes is no shell word bash would read (a syntax error): the value is read as before, which
  // stops at that quote.
  if (parts.some((candidate) => candidate.kind === 'mark' && shell.unclosed.includes(candidate.range.start)))
    return false;
  const literalKind = (kind: ShellPart['kind']) =>
    kind === 'plain' || kind === 'single' || kind === 'double' || kind === 'escape';
  const firstText = parts.findIndex((candidate) => literalKind(candidate.kind));
  // Only variables and what commands print: a placeholder.
  if (firstText < 0) return true;
  // A flag's value is never the next flag (`--password --token abc123`).
  if (from === valueWord.range.start && text.startsWith('--', from)) return true;
  // A variable followed by a path or punctuation (`$HOME/t`, `$(cat t)/x`, `${T}.`). A `.`, `:` or `,` with a letter or
  // digit right after it starts literal text of the value (`$(cat k).abc123`, `placeholderEnd`).
  const first = parts.findIndex((candidate) => candidate.kind !== 'mark');
  if (
    first >= 0 &&
    first < firstText &&
    (parts[first]!.kind === 'sub' || parts[first]!.kind === 'param') &&
    placeholderEnd(text, parts[firstText]!.range.start)
  ) {
    return true;
  }
  // A call (`TOKEN=getToken()`).
  if (!flag && text[valueWord.range.end] === '(') return true;
  let literal = '';
  for (const candidate of parts) {
    if (literalKind(candidate.kind) || candidate.kind === 'param') {
      literal += text.slice(candidate.range.start, candidate.range.end);
    }
  }
  const firstKind = parts[firstText]!.kind;
  const quote = firstKind === 'single' ? "'" : firstKind === 'double' ? '"' : null;
  const readable = flag && quote === null && readableArgument(name, literal, false, text.slice(valueWord.range.end));
  const number = /^[0-9]+$/.test(literal);
  if (readable || (number && !secretFlag(name)) || !secretValue(literal, flag || quote !== null, quote)) return true;
  for (const piece of valuePieces(text, parts)) spans.push(span(piece.start, piece.end, 0, 'value'));
  return true;
}

const isShellOperator = (c: string | undefined) =>
  c === ';' || c === '&' || c === '|' || c === '<' || c === '>' || c === '\n' || c === '\r';

/**
 * `detect::value_pieces`: the masks of a value made of `parts` of one shell word: the whole value (the inside of one
 * quoted string), or, when a substitution, a line continuation or a hard boundary (`;`, `&`, `|`, `<`, `>`, a line end,
 * also quoted or escaped) cuts it, every literal piece between them, its quote marks left drawn
 * (`"••••••••$(date)••••••••"`, `'••••••••↵••••••••'`).
 */
function valuePieces(text: string, parts: readonly ShellPart[]): Range[] {
  const blankOrEscape = (range: Range) => /[ \t\n\f\r\\]/.test(text.slice(range.start, range.end));
  // A curly quote is text to a shell, but it closes the prose around a command, so it ends a value
  // (`“API_KEY=abc123”`), unless it is an apostrophe inside a word.
  const isCurly = (at: number) => curlyQuoteAt(text, at);
  const anyIn = (range: Range, test: (at: number) => boolean) => {
    for (let at = range.start; at < range.end; at++) if (test(at)) return true;
    return false;
  };
  const split = parts.some((part) => {
    switch (part.kind) {
      case 'sub':
      case 'continuation':
        return true;
      case 'param':
        return blankOrEscape(part.range);
      case 'plain':
        return anyIn(part.range, isCurly);
      case 'single':
      case 'double':
        return anyIn(part.range, (at) => isShellOperator(text[at]) || isCurly(at));
      case 'escape':
        return isShellOperator(text[escapedChar(text, part.range).start]);
      default:
        return false;
    }
  });
  if (!split) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (first === undefined || last === undefined) return [];
    const oneQuote =
      parts.length >= 3 &&
      first.kind === 'mark' &&
      last.kind === 'mark' &&
      first.range.end - first.range.start === 1 &&
      last.range.end - last.range.start === 1 &&
      text[first.range.start] === text[last.range.start] &&
      parts.slice(1, parts.length - 1).every((part) => part.kind !== 'mark');
    if (oneQuote) return [{ start: first.range.end, end: last.range.start }];
    const start = first.range.start;
    let end = last.range.end;
    // A sentence's punctuation after an unquoted value (`--token abc123.`).
    if (last.kind === 'plain') while (end > start + 1 && '.,:!?'.includes(text[end - 1]!)) end -= 1;
    return [{ start, end }];
  }
  const pieces: Range[] = [];
  let current: Range | null = null;
  const flush = () => {
    if (current === null) return;
    let start = current.start;
    let end = current.end;
    while (start < end && isAsciiWhitespace(text[start]!)) start += 1;
    while (end > start && isAsciiWhitespace(text[end - 1]!)) end -= 1;
    if (start < end) pieces.push({ start, end });
    current = null;
  };
  const extend = (range: Range) => {
    if (current !== null && current.end === range.start) current = { start: current.start, end: range.end };
    else {
      flush();
      current = { start: range.start, end: range.end };
    }
  };
  for (const part of parts) {
    if (part.kind === 'plain' || part.kind === 'single' || part.kind === 'double') {
      for (let at = part.range.start; at < part.range.end; at++) {
        if (isCurly(at) || isShellOperator(text[at])) flush();
        else extend({ start: at, end: at + 1 });
      }
    } else if (part.kind === 'escape') {
      if (isShellOperator(text[escapedChar(text, part.range).start])) flush();
      else extend(part.range);
    } else if (part.kind === 'param' && !blankOrEscape(part.range)) {
      // A parameter holding a blank or a line end (`$[1 + 2]`, `$abc\↵def`) is cut like a substitution.
      extend(part.range);
    } else {
      flush();
    }
  }
  flush();
  return pieces;
}

/**
 * `detect::shell_link_values`: a secret query parameter's value in a link inside one shell word of runnable text, read
 * with the shell tokenizer: from `=` to the next literal `&` or `#` in the word, through quotes and substitutions, so a
 * quoted `;` belongs to the value (`"https://a.org/?token=abc123;def456&…"`) and a literal after a substitution is the
 * value's (`?token=$(cat key)xyz456`). The masks are its literal pieces (`valuePieces`).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the link reader cut a quoted link at `;` and at a substitution, so
 * `?token=abc123;def456&force=true` and `?token=$(cat key)xyz456` in a quoted `curl` link showed their second piece
 * (desktop thirteenth review).
 */
function shellLinkValues(text: string, shell: Shell, spans: ScreenMaskSpan[]): void {
  type Item = { range: Range; char: string | null; cut: boolean };
  for (const word of shell.words) {
    if (
      shell.levels[word.level]!.data ||
      !text.slice(word.range.start, word.range.end).includes('://') ||
      shell.handed(word)
    ) {
      continue;
    }
    const items: Item[] = [];
    for (const part of shell.partsOf(word)) {
      switch (part.kind) {
        case 'plain':
        case 'single':
        case 'double':
          // One item per character, so a piece never ends inside one.
          for (let at = part.range.start; at < part.range.end;) {
            let end = at + 1;
            if (end < part.range.end && isLowSurrogate(text.charCodeAt(end))) end += 1;
            items.push({ range: { start: at, end }, char: text[at]!, cut: false });
            at = end;
          }
          break;
        case 'escape':
          items.push({ range: part.range, char: text[escapedChar(text, part.range).start]!, cut: false });
          break;
        case 'param':
          if (/[ \t\n\f\r\\]/.test(text.slice(part.range.start, part.range.end)))
            items.push({ range: part.range, char: null, cut: true });
          else items.push({ range: part.range, char: null, cut: false });
          break;
        case 'mark':
          break;
        default:
          items.push({ range: part.range, char: null, cut: true });
      }
    }
    const byte = (at: number) => items[at]?.char ?? null;
    let scheme = -1;
    for (let at = 0; at < items.length; at++) {
      if (byte(at) === ':' && byte(at + 1) === '/' && byte(at + 2) === '/') {
        scheme = at;
        break;
      }
    }
    if (scheme < 0) continue;
    let query = -1;
    for (let at = scheme; at < items.length; at++) {
      const c = byte(at);
      if (c === '?' || c === '#') {
        query = at;
        break;
      }
    }
    if (query < 0) continue;
    let at = query + 1;
    while (at < items.length) {
      const nameStart = at;
      while (/^[A-Za-z0-9_.-]$/.test(byte(at) ?? '')) at += 1;
      let name = '';
      for (let index = nameStart; index < at; index++) name += byte(index) ?? '';
      if (at > nameStart && byte(at) === '=') {
        at += 1;
        const valueStart = at;
        const secret = secretParameter(name);
        // A link holds no blank, also inside quotes: it ends there. A secret value keeps its `;`
        // (`token=abc123;def456`); after another pair, a `;` may start the next one (`mode=login;code=abc123`), as
        // `secretPairs` reads it.
        const stops = secret ? '&# \t\n\r<>' : '?&#; \t\n\r<>';
        while (at < items.length && !stops.includes(byte(at) ?? '\u0000')) at += 1;
        // Past a blank, `<` or `>` the link has ended: no pair after it is its own.
        const after = byte(at);
        const ended = after !== null && (isAsciiWhitespace(after) || after === '<' || after === '>');
        if (secret) {
          const value = items.slice(valueStart, at);
          const textAt = value.findIndex((item) => item.char !== null);
          const path = textAt > 0 && value[textAt]!.char === '/';
          if (textAt >= 0 && !path) {
            const parts: ShellPart[] = value.map((item) =>
              item.cut
                ? { range: { start: 0, end: 0 }, kind: 'continuation' as const, sub: -1 }
                : { range: item.range, kind: 'plain' as const, sub: -1 },
            );
            // Always cut: a piece per run of literal text.
            parts.push({ range: { start: 0, end: 0 }, kind: 'continuation', sub: -1 });
            for (const piece of valuePieces(text, parts)) spans.push(span(piece.start, piece.end, 0, 'value'));
          }
        }
        if (ended) break;
      } else {
        while (at < items.length && !'?&#'.includes(byte(at) ?? '\u0000')) at += 1;
      }
      at += 1;
    }
  }
}

const isAsciiWhitespace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';

/**
 * `detect::Context`: where a name sits: inside code or not, and the quotes open on its line before it. `comment`: in a
 * `#` comment in code, to its line's end, where quotes open nothing. `body`: the open quote holds a command an inner
 * shell runs (`sh -c '…'`, `shellBody`); `inner`: the inner shell's quote open inside such a body (`sh -c 'bash -c
 * "…"'`). `mayRun`: the open single quote is a word holding a space, which another program may run (`ssh host '…'`, as
 * `shellWords` reads it): its substitutions run, though its own text is data. Inside a command substitution: `parens`
 * open in it, whether a backtick opened it (`tick`), where its `$(` was (`opener`), and the quote state around it
 * (`levels`, `depth` deep), restored when it ends.
 */
type Context = {
  inCode: boolean;
  double: boolean;
  single: boolean;
  escaped: boolean;
  comment: boolean;
  body: boolean;
  inner: string | null;
  mayRun: boolean;
  parens: number;
  tick: boolean;
  opener: number;
  depth: number;
  levels: Level[];
};

/** `detect::SUBSTITUTION_LEVELS`: how deep the quote state follows command substitutions inside each other. */
const SUBSTITUTION_LEVELS = 8;

/** `detect::Level`: the quote state around a command substitution. */
type Level = {
  readonly double: boolean;
  readonly single: boolean;
  readonly body: boolean;
  readonly mayRun: boolean;
  readonly inner: string | null;
  readonly parens: number;
  readonly tick: boolean;
};

function newContext(): Context {
  return {
    inCode: false,
    double: false,
    single: false,
    escaped: false,
    comment: false,
    body: false,
    inner: null,
    mayRun: false,
    parens: 0,
    tick: false,
    opener: 0,
    depth: 0,
    levels: [],
  };
}

/** A copy of `context` that reads on without changing it (Rust's `Context` is `Copy`). */
function copyContext(context: Context): Context {
  return { ...context, levels: context.levels.slice() };
}

/**
 * `Context::open_substitution`: a command substitution starts: its command has quotes of its own, and an empty
 * assignment in it runs the next word (`echo "$(API_KEY= ./deploy)"`, ``echo "`API_KEY= ./deploy`"``).
 */
function openSubstitution(context: Context, tick: boolean): void {
  if (context.depth === SUBSTITUTION_LEVELS) return;
  const { double, single, body, mayRun, inner, parens } = context;
  context.levels[context.depth] = { double, single, body, mayRun, inner, parens, tick: context.tick };
  context.depth += 1;
  context.double = false;
  context.single = false;
  context.inner = null;
  context.body = true;
  context.mayRun = false;
  context.parens = 0;
  context.tick = tick;
}

/** `Context::close_substitution`: a command substitution ends: the quote state around it comes back. */
function closeSubstitution(context: Context): void {
  context.depth -= 1;
  const level = context.levels[context.depth]!;
  context.double = level.double;
  context.single = level.single;
  context.body = level.body;
  context.mayRun = level.mayRun;
  context.inner = level.inner;
  context.parens = level.parens;
  context.tick = level.tick;
}

/**
 * `Context::read`: steps over `text[from..to]`. A code span's end, or a line end outside code, closes every quote (in
 * code a shell quote crosses lines); an apostrophe inside a word (`don't`) is no quote.
 */
function readContext(context: Context, text: string, from: number, to: number): void {
  for (let at = from; at < to; at++) {
    const c = text[at]!;
    if (context.escaped) {
      context.escaped = false;
      continue;
    }
    if (context.comment) {
      if (c === '\n' || c === CODE_CLOSE) context.comment = false;
      else continue;
    }
    if (
      c === '#' &&
      context.inCode &&
      !context.double &&
      !context.single &&
      (at === 0 || isAsciiWhitespace(text[at - 1]!) || '\u0002;|&'.includes(text[at - 1]!))
    ) {
      context.comment = true;
      continue;
    }
    if (c === '\n' && context.inCode) continue;
    if (c === CODE_OPEN || c === CODE_CLOSE || c === '\n') {
      if (c === CODE_OPEN) context.inCode = true;
      else if (c === CODE_CLOSE) context.inCode = false;
      context.double = false;
      context.single = false;
      context.inner = null;
      context.body = false;
      context.mayRun = false;
      context.parens = 0;
      context.tick = false;
      context.depth = 0;
    } else if (c === '\\') context.escaped = true;
    // A command substitution, unquoted, in double quotes or in a shell body. Also in prose, to its line's end: a command
    // quoted in a sentence keeps its quotes (`Run echo "$(API_KEY="abc123" ./deploy)" now.`).
    else if (
      c === '$' &&
      (!context.single || (context.inCode && (context.body || context.mayRun))) &&
      text[at + 1] === '('
    ) {
      openSubstitution(context, false);
      context.opener = at + 1;
    } else if (c === '(' && context.depth > 0 && !context.double && !context.single) {
      if (at !== context.opener) context.parens += 1;
    } else if (c === ')' && context.depth > 0 && !context.double && !context.single) {
      if (context.parens > 0) context.parens -= 1;
      else if (!context.tick) closeSubstitution(context);
    } else if (c === '`' && context.inCode && (!context.single || context.body || context.mayRun)) {
      if (context.depth > 0 && context.tick && !context.double && !context.single) closeSubstitution(context);
      else openSubstitution(context, true);
    } else if (c === '"' && !context.single) {
      context.double = !context.double;
      context.inner = null;
      context.body = context.double && context.inCode && shellBody(text, at);
    } else if (c === "'" && !context.double) {
      if (context.single || !apostrophe(text, at, 0)) {
        context.single = !context.single;
        context.inner = null;
        context.body = context.single && context.inCode && shellBody(text, at);
        let spaced = false;
        if (context.single && context.inCode) {
          for (let inside = at + 1; inside < text.length && text[inside] !== "'"; inside++) {
            if (isAsciiWhitespace(text[inside]!)) {
              spaced = true;
              break;
            }
          }
        }
        context.mayRun =
          context.single &&
          context.inCode &&
          (at === 0 || isAsciiWhitespace(text[at - 1]!) || '\u0002;|&('.includes(text[at - 1]!)) &&
          spaced;
      }
    }
    // Inside a shell body the other quote is the inner shell's.
    else if ((c === '"' || c === "'") && context.body) {
      if (context.inner === c) context.inner = null;
      else if (context.inner === null) context.inner = c;
    }
  }
}

/** `Context::enclosing`: the quote a value read here sits inside, which ends it. */
function enclosingQuote(context: Context): string | null {
  return context.inner ?? (context.double ? '"' : context.single ? "'" : null);
}

/**
 * `detect::Word`: how a value's shell word is read: for a flag, with a shell's rules (`shell`: in code and for flags),
 * inside an `enclosing` quote that ends it, and across line ends (`multiline`: in code).
 */
type Word = { flag: boolean; shell: boolean; enclosing: string | null; multiline: boolean };

const GENERIC_METAVARIABLE_WORDS = new Set([
  'value',
  'string',
  'str',
  'text',
  'secret',
  'pass',
  'pw',
  'pwd',
  'key',
  'file',
  'path',
  'name',
  'id',
  'arg',
]);

/**
 * `detect::readable_argument`: a flag's unquoted argument that is not a secret: a help text's metavariable, upper-case
 * words from the flag's own name or a generic one (`--token TOKEN`, `[--api-key API_KEY]`, `--password VALUE`), or, in
 * prose (`prose`: a separate word outside code), a plain lower-case word the sentence goes on after (`Pass --token
 * instead of --password.`, `Use --token unless you are signed in.`) or that joins two options (`Use --token with
 * --user.`). `after` is the text after the value.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: reading every flag's next word as its secret hid `instead` in `Pass --token instead
 * of --password.`, the `TOKEN` of `--token TOKEN  The access token` and `usage: tool [--token TOKEN] [--password
 * PASSWORD]`; a long word list of prose let `unless` through, keeping every word readable showed `--password swordfish`,
 * and treating a word before another option as a value hid `with` in `Use --token with --user.` while one before a host
 * showed `--password swordfish registry.example.com` (desktop reviews). So a metavariable is named after its flag (or, in
 * lower case, is a generic word: `[--password arg]`), and in prose a plain word is read as prose only when the next word
 * is a plain lower-case word too (the sentence goes on), or when it is a word that joins or conditions a clause (`and`,
 * `with`, `without`, `for`, `instead`, `unless`, `if`, `when` …), whatever follows (`Use --token with SSO.`, `Use --token
 * unless API_KEY is set.`). An all-caps argument in help's brackets (`[--token JWT]`), or in prose before more of the
 * sentence (`Use --token ONLY over HTTPS.`), is readable too (desktop thirteenth review). Before an argument
 * (`registry.example.com`, a quote, a path) or at the end it is the value (`docker login --password SUNSHINE`). In code
 * every word after a flag is its value, unless a metavariable in brackets.
 */
function readableArgument(name: string, value: string, prose: boolean, after: string): boolean {
  const bare = trimMatches(value, '[]<>()');
  const words = nameParts(bare);
  const flagWords = nameParts(name);
  const metavariable =
    words.length > 0 &&
    /^[A-Z_-]*$/.test(bare) &&
    words.some(
      (word) =>
        flagWords.includes(word) || secretPart(word) || word === 'passwd' || GENERIC_METAVARIABLE_WORDS.has(word),
    );
  // A help text's lower-case placeholder (`login [--password arg]`): a generic word only, never the flag's own
  // (`--password password` may be the password).
  const placeholder = words.length > 0 && /^[a-z_-]*$/.test(bare) && words.every((word) => PLACEHOLDER_WORDS.has(word));
  if (metavariable || placeholder) return true;
  // A word the sentence goes on after: the next word is plain lower-case prose.
  const goesOn = () => {
    const lineEnd = after.indexOf('\n');
    const rest = trimAsciiStart(lineEnd < 0 ? after : after.slice(0, lineEnd));
    let next = rest.split(/[ \t\n\f\r]/)[0] ?? '';
    while (next.length > 0 && '.,;:!?'.includes(next[next.length - 1]!)) next = next.slice(0, -1);
    return isAsciiLower(rest[0]) && /^[a-z]+$/.test(next);
  };
  // An upper-case word in help's brackets (`[--token JWT]`), or in prose before more of the sentence (`Use --token ONLY
  // over HTTPS.`). At a sentence's end it is the value (`docker login --password SUNSHINE`).
  const capitals = /[A-Z]/.test(bare) && /^[A-Z0-9_-]*$/.test(bare);
  const bracketed = bare.length !== value.length || after[0] === ']' || after[0] === '>';
  if (capitals && (bracketed || (prose && goesOn()))) return true;
  if (!prose || !/^[a-z]+$/.test(value)) return false;
  // A word that joins or conditions the sentence opens a clause whatever follows (`Use --token unless API_KEY is set.`,
  // `Use --token with SSO.`, `Use --token for CI.`).
  if (CLAUSE_WORDS.has(value)) return true;
  return goesOn();
}

/** A help text's generic lower-case placeholders (`[--password arg]`). */
const PLACEHOLDER_WORDS = new Set([
  'arg',
  'args',
  'argument',
  'value',
  'val',
  'string',
  'str',
  'text',
  'file',
  'path',
  'name',
  'id',
  'data',
]);

/** Words that join or condition a clause in prose, whatever follows (`Use --token with SSO.`, `Use --token unless …`). */
const CLAUSE_WORDS = new Set([
  'and',
  'or',
  'nor',
  'with',
  'without',
  'plus',
  'not',
  'but',
  'then',
  'vs',
  'instead',
  'too',
  'also',
  'so',
  'for',
  'from',
  'via',
  'over',
  'through',
  'across',
  'into',
  'onto',
  'than',
  'per',
  'under',
  'inside',
  'outside',
  'within',
  'about',
  'against',
  'between',
  'during',
  'except',
  'like',
  'since',
  'toward',
  'towards',
  'upon',
  'the',
  'unless',
  'if',
  'when',
  'whenever',
  'where',
  'while',
  'until',
  'once',
  'before',
  'after',
  'because',
]);

/** `<[u8]>::trim_ascii_start`. */
function trimAsciiStart(text: string): string {
  let start = 0;
  while (start < text.length && ' \t\n\f\r'.includes(text[start]!)) start += 1;
  return text.slice(start);
}

/** `str::trim_matches` with a set of single characters. */
function trimMatches(text: string, set: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && set.includes(text[start]!)) start += 1;
  while (end > start && set.includes(text[end - 1]!)) end -= 1;
  return text.slice(start, end);
}

const isAsciiPunctuation = (c: string | undefined) => c !== undefined && /^[!-/:-@[-`{-~]$/.test(c);

/** The curly quotes around a value in prose, opening and closing (one UTF-16 unit each). */
const CURLY_PAIRS = [
  ['\u201c', '\u201d'],
  ['\u2018', '\u2019'],
] as const;

/**
 * `detect::shell_value`: a value read as one shell word from `at`: where the mask starts and ends, and where the word
 * ends.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the desktop's rule (maddada/Ghostex#1771), ported as it is so the two detectors
 * agree. Chat Markdown's structure is resolved before it (`markup.ts`), which marks each code span's ends (`CODE_OPEN`,
 * `CODE_CLOSE`), and nothing crosses those: a value starting at a code span's open is the whole code span, and a code
 * span's close never starts one (`` `export API_KEY=` to clear the key ``). Quoted parts and backslash escapes join the
 * word (`'abc'\''xyz'`, `abc\ xyz`, `"abc\"123"`, `"red blue"`), and so do plain characters after a closing quote unless
 * they start with punctuation (`"abc123"xyz456`, but not `'abc'.trim()`); single quotes have no escapes. A flag's
 * unquoted part runs to whitespace or a shell operator (`; & | < > ( )`); any other value keeps its earlier ends
 * (`, ; } ) ] " '`, backtick, pipe). Trailing sentence punctuation is not part of the word (`?token=abc123.`). The mask
 * is the inside of a word that is one quoted string, otherwise the whole word, so a word joined from parts never shows
 * one.
 */
function shellValue(text: string, start: number, word: Word): [number, number, number] {
  const { flag, shell, enclosing, multiline } = word;
  // Curly quotes around a value in prose. An opening quote that never closes on its line is stepped over; the line and
  // each kind's closing quote are looked for once, so a run of them costs one pass.
  let at = start;
  let line: number | null = null;
  const unclosed = [false, false];
  quotes: for (;;) {
    for (const [kind, [open, close]] of CURLY_PAIRS.entries()) {
      if (!text.startsWith(open, at)) continue;
      const from = at + open.length;
      if (line === null) {
        line = from;
        while (line < text.length && !'\n\u0002\u0003'.includes(text[line]!)) line += 1;
      }
      if (!unclosed[kind]) {
        // An apostrophe inside the value (`‘abc’def’`) does not close it.
        for (let found = from; found < line; found++) {
          if (text[found] === close && curlyQuoteAt(text, found)) return [from, found, found + 1];
        }
        unclosed[kind] = true;
      }
      at = from;
      continue quotes;
    }
    break;
  }
  const plainEnd = (c: string) =>
    isAsciiWhitespace(c) ||
    '|;\u0002\u0003'.includes(c) ||
    (flag
      ? '&<>()]'.includes(c) || (!shell && '"\'`'.includes(c))
      : shell
        ? ',})]&<'.includes(c)
        : ',})]"\'`'.includes(c)) ||
    // The `>` closing `<API_KEY=abc123>`, or a redirect; `<value>` stays whole.
    (c === '>' && text[at] !== '<');
  // The next parameter of a query (`?token=abc123&mode=delete`): `&` and a name and `=`.
  const parameterAt = (from: number) => {
    if (text[from] !== '&') return false;
    let name = 0;
    while (
      from + 1 + name < text.length &&
      (isAsciiAlnum(text[from + 1 + name]) || '_-.'.includes(text[from + 1 + name]!))
    )
      name += 1;
    return name > 0 && text[from + 1 + name] === '=';
  };
  // Escaped quotes, inside the quote the word sits in (`sh -c "… --password \"red blue\""`, also on that quote's second
  // line in prose, where the enclosing quote is not known).
  if (text.startsWith('\\"', at)) {
    let cursor = at + 2;
    while (cursor + 1 < text.length && !'"\u0002\u0003'.includes(text[cursor]!)) {
      if (text[cursor] === '\\') {
        if (text[cursor + 1] === '"') return [at + 2, cursor, cursor + 2];
        cursor += 1;
      }
      cursor += 1;
    }
  }
  const isQuote = (c: string | undefined) => c === '"' || c === "'" || c === '`' || c === CODE_OPEN;
  const opened = isQuote(text[at]);
  let cursor = at;
  let firstClose: number | null = null;
  let lastClose: number | null = null;
  let quoteSeen = false;
  let justClosed = false;
  let lastQuote: string | null = null;
  while (cursor < text.length) {
    const c = text[cursor]!;
    if (isQuote(c) && (cursor === at || (c !== CODE_OPEN && (shell || quoteSeen)))) {
      // The quote this word sits inside ends it; in prose only a part in the same quote joins a quoted part
      // (`'abc'\''xyz'`, not `'abc 123'","next"`).
      if (cursor > at && (enclosing === c || (!shell && lastQuote !== null && lastQuote !== c))) break;
      lastQuote = c;
      const close = quoteEnd(text, cursor + 1, c, multiline);
      // A quote after the word's start that never closes is not part of it.
      if (close === null && cursor > at) break;
      if (close === null) {
        const stop = unclosedEnd(text, cursor + 1);
        return [opened ? at + 1 : at, stop, stop];
      }
      if (firstClose === null) firstClose = close;
      lastClose = close;
      quoteSeen = true;
      justClosed = true;
      cursor = close + 1;
      if (c === CODE_OPEN) break;
    } else if (
      shell &&
      multiline &&
      c === '$' &&
      text[cursor + 1] === '(' &&
      substitutionEnd(text, cursor, text.length) !== null
    ) {
      // In code a command substitution is part of the word (`abc123$(date)xyz456`); rule 0 cuts the mask around it.
      justClosed = false;
      cursor = substitutionEnd(text, cursor, text.length) ?? cursor + 2;
    } else if (!multiline && c === '$' && text[cursor + 1] === '(' && proseSubstitutionEnd(text, cursor) !== null) {
      // In prose (a terminal line, a sentence) a command substitution closed on its line is part of the word too, its
      // spaces included, so the literal after it is read (`API_KEY=$(cat k).abc123`, which ended at the space and read
      // as a placeholder).
      justClosed = false;
      cursor = proseSubstitutionEnd(text, cursor) ?? cursor + 2;
    } else if (
      c === '\\' &&
      shell &&
      multiline &&
      cursor > at &&
      text[cursor + 1] === '\n' &&
      cursor + 2 < text.length &&
      !isAsciiWhitespace(text[cursor + 2]!) &&
      text[cursor + 2] !== CODE_OPEN &&
      text[cursor + 2] !== CODE_CLOSE
    ) {
      // In code a line continuation inside a word joins the next line's text to it, as a shell does
      // (`API_KEY=abc123\↵xyz456`).
      justClosed = false;
      cursor += 2;
    } else if (
      c === '\\' &&
      enclosing === '"' &&
      text[cursor + 1] === '"' &&
      /[A-Za-z0-9]/.test(text.slice(at, cursor))
    ) {
      // Inside a double quote an escaped `"` is the inner shell's quote, which ends the word (`sh -c "echo
      // \"--token=abc123\""`).
      break;
    } else if (c === '\\' && cursor + 1 < text.length && !'\n\u0002\u0003'.includes(text[cursor + 1]!)) {
      // A code span's end is never escaped (`` `abc\` ``).
      justClosed = false;
      cursor += 2;
      // The escaped character may be a surrogate pair.
      if (cursor < text.length && isLowSurrogate(text.charCodeAt(cursor))) cursor += 1;
    } else if (
      !plainEnd(c) &&
      !parameterAt(cursor) &&
      !(justClosed && !shell && isAsciiPunctuation(c)) &&
      !(!shell && widePunctuationAt(text, cursor)) &&
      // A curly quote never belongs to a shell word: it closes the prose around it.
      !curlyQuoteAt(text, cursor)
    ) {
      justClosed = false;
      cursor += 1;
    } else break;
  }
  // Trailing sentence punctuation after the last quote, unless escaped, ends the sentence.
  let end = cursor;
  while (
    end > at &&
    (lastClose === null || end - 1 > lastClose) &&
    '.,:!?'.includes(text[end - 1]!) &&
    !(end >= 2 && text[end - 2] === '\\')
  ) {
    end -= 1;
  }
  if (opened && end > at && firstClose === end - 1) return [at + 1, end - 1, cursor];
  return [at, end, cursor];
}

/**
 * `detect::prose_substitution_end`: where the command substitution starting at `at` (`$(`) ends when it closes on its
 * line and outside any code span (`substitutionEnd`), past its `)`.
 */
function proseSubstitutionEnd(text: string, at: number): number | null {
  let line = at;
  while (line < text.length && !'\n\r\u0002\u0003'.includes(text[line]!)) line += 1;
  return substitutionEnd(text, at, line);
}

/**
 * `detect::wide_punctuation_at`: whether the character at `at` is wide punctuation that ends a bare address in the chat
 * (`…`, `，`) that does not keep the value going (`wideCut`): in prose it ends a value too.
 */
function widePunctuationAt(text: string, at: number): boolean {
  return wideCut(text, at);
}

/**
 * `detect::quote_end`: the closing `quote` from `from`: the code span's close for a code span, none in single quotes is
 * escaped, and a backslash escapes in double quotes. A quote steps over a whole code span inside it. `null` at a line
 * end, a code span's close (the quote started inside it), or the end.
 */
function quoteEnd(text: string, from: number, quote: string, multiline: boolean): number | null {
  let at = from;
  while (at < text.length) {
    const c = text[at];
    if (quote === CODE_OPEN) {
      if (c === CODE_CLOSE) return at;
      if (c === CODE_OPEN) return null;
      at += 1;
    } else if (c === CODE_OPEN) {
      let close = at + 1;
      while (close < text.length && text[close] !== CODE_OPEN && text[close] !== CODE_CLOSE && text[close] !== '\n') {
        close += 1;
      }
      if (close >= text.length || text[close] !== CODE_CLOSE) return null;
      at = close + 1;
    } else if (c === CODE_CLOSE || (c === '\n' && !multiline)) return null;
    else if (c === quote) return at;
    else if (c === '\\' && quote === '"' && !'\u0002\u0003'.includes(text[at + 1] ?? 'x')) at += 2;
    else at += 1;
  }
  return null;
}

/**
 * `detect::unclosed_end`: where an unclosed quoted value stops: at whitespace, a code span's end, a shell operator,
 * closing punctuation or another quote, or the end.
 */
function unclosedEnd(text: string, from: number): number {
  for (let at = Math.min(from, text.length); at < text.length; at++) {
    const c = text[at]!;
    if (isAsciiWhitespace(c) || '\u0002\u0003;|&,)]}"\'`'.includes(c)) return at;
  }
  return text.length;
}

const KEY_OWNERS = new Set([
  'api',
  'access',
  'private',
  'secret',
  'client',
  'signing',
  'encryption',
  'master',
  'license',
  'openai',
  'anthropic',
]);

function keyPair(before: string, last: string): boolean {
  return (last === 'key' || last === 'keys') && KEY_OWNERS.has(before);
}

/**
 * `detect::after_secret_flag`: whether the quote at `at` opens the argument of a secret flag (`--password '…'`, also
 * past a line continuation): that quoted word is the secret, data to this command, so a `$(` inside a single quote there
 * is literal text, not a command another program runs (`ssh host '…'`).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: a single-quoted word holding a space was always read as a command another program
 * may run, so `--password 'orchid $(lavender) meadow'` drew `$(lavender)`, which is part of the password (17 Dec review
 * of maddada/Ghostex#1771).
 */
export function afterSecretFlag(text: string, at: number): boolean {
  let end = at;
  for (;;) {
    while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end -= 1;
    if (end >= 2 && text[end - 2] === '\\' && text[end - 1] === '\n') {
      end -= 2;
      continue;
    }
    break;
  }
  if (end === at) return false;
  const ident = (c: string | undefined) => c !== undefined && (isAsciiAlnum(c) || c === '_' || c === '-' || c === '.');
  let start = end;
  while (start > 0 && ident(text[start - 1])) start -= 1;
  const word = text.slice(start, end);
  if (!word.startsWith('--')) return false;
  const name = word.slice(2);
  return (start === 0 || !ident(text[start - 1])) && !name.startsWith('-') && secretFlag(name);
}

/**
 * `detect::secret_flag`: a flag that takes a secret: its name ends in the secret word (`--password`, `--api-key`,
 * `--github-token`). `--password-stdin` and `--token-file` leave the next word alone.
 */
function secretFlag(name: string): boolean {
  const upper = !/[a-z]/.test(name);
  const parts = nameParts(name);
  const last = parts[parts.length - 1];
  if (last === undefined) return false;
  const before = parts[parts.length - 2];
  return (before !== undefined && keyPair(before, last)) || secretPart(last) || secretSuffix(last, upper);
}

function secretName(name: string): boolean {
  const upper = !/[a-z]/.test(name);
  const parts = nameParts(name);
  if (parts.some((part) => secretPart(part) || secretSuffix(part, upper))) return true;
  for (let i = 1; i < parts.length; i++) {
    if (keyPair(parts[i - 1]!, parts[i]!)) return true;
  }
  return false;
}

const SECRET_PARTS = new Set([
  'password',
  'passwd',
  'pwd',
  'passphrase',
  'secret',
  'token',
  'apikey',
  'credential',
  'credentials',
  'auth',
  'dsn',
  'cookie',
  'pat',
  'accesstoken',
  'refreshtoken',
]);

/**
 * `detect::secret_suffix`: a name part ending in a secret word (`PGPASSWORD`, `GHTOKEN`, `clientsecret`), and, in an
 * upper-case name, in `KEY` (`APIKEY`, `MYKEY`; `monkey` and `hotkey` stay names).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: only whole parts counted, so none of 312 `PGPASSWORD=` inputs in the phone's sweep
 * were masked; an environment name often glues its prefix to the secret word.
 */
function secretSuffix(part: string, upper: boolean): boolean {
  return (
    ['password', 'passwd', 'passphrase', 'secret', 'token'].some(
      (word) => part.length > word.length && part.endsWith(word),
    ) ||
    (upper && part.length > 3 && part.endsWith('key'))
  );
}

function secretPart(part: string): boolean {
  return SECRET_PARTS.has(part);
}

function nameParts(name: string): string[] {
  const parts: string[] = [];
  let current = '';
  let previousLower = false;
  for (const c of name) {
    if (c === '_' || c === '-' || c === '.') {
      if (current.length > 0) parts.push(current);
      current = '';
      previousLower = false;
      continue;
    }
    if (isAsciiUpper(c) && previousLower && current.length > 0) {
      parts.push(current);
      current = '';
    }
    previousLower = isAsciiLower(c) || isAsciiDigit(c);
    current += asciiLower(c);
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

const PLACEHOLDER_VALUES = new Set([
  'true',
  'false',
  'null',
  'nil',
  'none',
  'undefined',
  'string',
  'str',
  'number',
  'boolean',
  'bool',
  'int',
  'required',
  'optional',
  'hidden',
  'redacted',
  'xxx',
  'xxxx',
  'changeme',
]);

/**
 * `detect::placeholder_end`: whether the character at `at`, right after a variable or a command substitution, ends it as
 * a placeholder: a path (`$HOME/t`), a closing bracket or quote, or sentence punctuation (`${T}.`). A `.`, `:` or `,` with
 * a letter or digit right after it starts literal text instead (`API_KEY=$(cat k).abc123`).
 */
function placeholderEnd(text: string, at: number): boolean {
  const c = text[at];
  if (c === undefined) return false;
  if ('/])"\'`'.includes(c)) return true;
  if (c === ':' || c === '.' || c === ',') return !isAsciiAlnum(text[at + 1]);
  return false;
}

/**
 * `detect::secret_value`: whether `raw` reads as a secret rather than code, a variable, a placeholder or a boolean. A `whole` value
 * (a shell flag's argument or a quoted string) is not read as code: only placeholders and variables stay.
 */
function secretValue(raw: string, whole: boolean, quote: string | null): boolean {
  const value = trimWhitespace(raw);
  if (codePoints(value) < 3) return false;
  const first = codePointAt(value, 0) ?? ' ';
  // A `(` that opens a command substitution inside the value (`abc123"$(cat suffix)"`) does not make it code: the literal
  // around it is the value, and the substitution stays drawn.
  const code = !whole && ('*[(&|!'.includes(first) || /(^|[^$])\(/.test(value));
  // A placeholder, also inside help's brackets (`[<value>]`): a variable, `<name>`, `{{name}}`, `%NAME%` or `%s`.
  // `%abc123` and `_$abc123` are values. (Chat Markdown's emphasis is taken out first, src/broadcast/markup.ts.)
  const inner = value.replace(/^[[(]+/, '');
  // In single quotes `$` is a character, not a variable (`'$ecret!23'`). `$` starts a variable only as one (`$TOKEN`,
  // `${TOKEN}`, `$(cat t)`, `$HOME/t`): `$ecret!23` is a value. `$(…)` and `${…}` are a variable only when nothing
  // literal follows them (`$(cat t)/x` is a path, `$(date)xyz456` a value whose literal part is masked around the
  // substitution).
  let variable = false;
  if (inner.startsWith('$')) {
    const rest = inner.slice(1);
    let name = 0;
    const open = rest[0];
    if (open === '(' || open === '{') {
      const close = open === '(' ? ')' : '}';
      let depth = 0;
      name = rest.length;
      for (let at = 0; at < rest.length; at++) {
        if (rest[at] === open) depth += 1;
        else if (rest[at] === close) {
          depth = Math.max(0, depth - 1);
          if (depth === 0) {
            name = at + 1;
            break;
          }
        }
      }
    } else {
      while (name < rest.length && (isAsciiAlnum(rest[name]) || rest[name] === '_')) name += 1;
    }
    variable = name > 0 && (name === rest.length || placeholderEnd(rest, name));
  }
  const placeholder =
    (variable && quote !== "'") ||
    (inner.length > 0 && '<{•'.includes(inner[0]!)) ||
    (inner.startsWith('%') && (utf8Length(inner) <= 3 || inner.endsWith('%')));
  if (
    placeholder ||
    code ||
    value.startsWith('process.env') ||
    value.startsWith('os.environ') ||
    value.startsWith('env.') ||
    value.startsWith('self.') ||
    value.startsWith('this.')
  ) {
    return false;
  }
  const lower = asciiLower(value);
  return !(PLACEHOLDER_VALUES.has(lower) || lower.startsWith('option<') || lower.startsWith('string,'));
}

// ---- secret_like.rs ------------------------------------------------------------------------------------------------

type Prefix = { prefix: string; body: number; separators: boolean; words: boolean };

const prefix = (text: string, body: number, separators: boolean, words: boolean): Prefix => ({
  prefix: text,
  body,
  separators,
  words,
});

const PREFIXES: readonly Prefix[] = [
  prefix('sk-ant-', 20, true, false),
  prefix('sk-proj-', 20, true, false),
  prefix('sk-', 20, true, true),
  prefix('sk_live_', 16, true, false),
  prefix('sk_test_', 16, true, false),
  prefix('rk_live_', 16, true, false),
  prefix('lin_api_', 20, true, false),
  prefix('lin_oauth_', 20, true, false),
  prefix('ghp_', 20, true, false),
  prefix('gho_', 20, true, false),
  prefix('ghu_', 20, true, false),
  prefix('ghs_', 20, true, false),
  prefix('ghr_', 20, true, false),
  prefix('github_pat_', 20, true, false),
  prefix('glpat-', 16, true, false),
  prefix('xoxb-', 10, true, false),
  prefix('xoxp-', 10, true, false),
  prefix('xoxa-', 10, true, false),
  prefix('xoxr-', 10, true, false),
  prefix('xoxs-', 10, true, false),
  prefix('xapp-', 10, true, false),
  prefix('npm_', 30, false, true),
  prefix('hf_', 30, false, false),
  prefix('AIza', 30, true, false),
  prefix('gxs_', 20, true, false),
  prefix('gxo_', 20, true, false),
  prefix('gxd_', 20, true, false),
];

function isSep(c: string): boolean {
  return isWhitespace(c) || '\u{feff}\u{85}"\'`=:,;()[]{}<>'.includes(c);
}

/** `secret_like::tokens`, with each token's offset in `text`. */
function tokens(text: string): [number, string][] {
  const out: [number, string][] = [];
  let i = 0;
  while (i < text.length) {
    if (isSep(text[i])) {
      i += 1;
      continue;
    }
    const url = urlPrefixLenAt(text, i);
    if (url !== null) {
      i += url;
      continue;
    }
    let end = i;
    while (end < text.length && !isSep(text[end])) end += 1;
    out.push([i, text.slice(i, end)]);
    i = end;
  }
  return out;
}

/**
 * `secret_like::url_prefix_len` for the text from `i`.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: Rust finds the URL's end (`url_end`) before it asks whether the text is a URL,
 * so every token start scans to the next space; a 30 KB colon-separated hex dump took a second per keystroke here
 * (Astra tenth check). Whether it is a URL is decided first, from what can only be its scheme, host and port, with
 * the same answers; only a URL's end is scanned, and the tokens skip past it.
 */
function urlPrefixLenAt(text: string, i: number, wideCuts = true): number | null {
  if (!isUrlAt(text, i, wideCuts)) return null;
  const end = urlEnd(text, i, wideCuts);
  return end > 0 ? end : null;
}

/**
 * `secret_like::wide_cut`: whether the character at `at` of `text` is wide punctuation (`…`, `，`) that ends a link, a
 * link's secret or, in prose, a value: one the chat's bare links end at (`endsBareLink`), unless what follows keeps the
 * value going (`continuesValue`). `from` is where the text it is read in starts (Rust reads a slice of it).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: cutting at every wide mark drew `lavender` in `?token=orchid，lavender`,
 * `PASSWORD=orchid…lavender` and `?token=abc123，étoile`, which main hid (17 Dec review of maddada/Ghostex#1771 and
 * CodeRabbit). A Chinese, Japanese or Korean sentence after a link (`?token=abc123，然后`) or a closing `…` still ends it,
 * so the sentence stays readable.
 */
function wideCut(text: string, at: number, from = 0): boolean {
  const c = text[at];
  return (
    endsBareLink(c) && !continuesValue(codePointAt(text, at + 1)) && (c !== '\u2019' || curlyQuoteAt(text, at, from))
  );
}

/**
 * `secret_like::curly_quote_at`: whether a curly quote (`“`, `”`, `‘`, `’` and the rest of U+2018 to U+201F) starts at
 * `at`. An apostrophe between letters or digits, of any script (`orchid’spring`, `orchid’été`), is part of the word.
 * `from` is where the text it is read in starts (nothing before it is looked at).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: every curly quote ended a value, so `PASSWORD=orchid’spring` drew `’spring`, which
 * main hid (CodeRabbit reviews of maddada/Ghostex#1771).
 */
export function curlyQuoteAt(text: string, at: number, from = 0): boolean {
  const c = text[at];
  if (c === '\u2019') {
    const before = at > from ? codePointBefore(text, at) : undefined;
    const after = codePointAt(text, at + 1);
    return !(before !== undefined && isAlphanumeric(before) && after !== undefined && isAlphanumeric(after));
  }
  return c !== undefined && c >= '\u2018' && c <= '\u201f';
}

/**
 * `secret_like::continues_value`: whether the character after wide punctuation keeps a value going: a letter or digit,
 * unless it starts a sentence in Chinese, Japanese or Korean, which use that punctuation (`，然后`).
 */
function continuesValue(next: string | undefined): boolean {
  if (next === undefined || !isAlphanumeric(next)) return false;
  const code = next.codePointAt(0)!;
  return !(
    (code >= 0x1100 && code <= 0x11ff) ||
    (code >= 0x2e80 && code <= 0x2fdf) ||
    (code >= 0x3000 && code <= 0x31ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7ff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff66 && code <= 0xff9f) ||
    (code >= 0x20000 && code <= 0x3ffff)
  );
}

/**
 * `secret_like::authority_start`: where the authority of the link `text` holds from `at` begins, just past its
 * `scheme://`, read from the front only (no search through the rest of the text); null when it is no link.
 */
function authorityStart(text: string, at: number): number | null {
  let scheme = at;
  while (scheme < text.length && isSchemeChar(text[scheme])) scheme += 1;
  return scheme > at && isAsciiAlpha(text[at]) && text.startsWith('://', scheme) ? scheme + 3 : null;
}

/**
 * `secret_like::sign_in_at`: the last `@` of the sign-in part that starts at `from` of `text` (still inside a link's
 * authority), with where that part stops: at whitespace, a quote, a bracket, `<`, `>`, or the `/`, `?` or `#` that ends
 * the authority. Wide punctuation does not stop it.
 */
function signInAt(text: string, from: number): [number, number | null] {
  let last: number | null = null;
  for (let index = from; index < text.length; index++) {
    const c = text[index]!;
    if (isWhitespace(c) || '\u{feff}\u{85}\u0002\u0003"\'`<>()[]{}|/?#'.includes(c)) return [index, last];
    if (c === '@') last = index;
  }
  return [text.length, last];
}

/**
 * `url_end`: where a URL from `i` stops, as a length. With `wideCuts` false wide punctuation never ends it (a link that
 * opens right after a quote, which runs to its closing quote as a command argument does).
 *
 * CDXC:ScreenshotMode 2026-12-19 WHY: the chat ends a bare address at wide punctuation (`…`, `，`, `wideCut`), so a
 * link's secret ends there too (`?token=abc123…`), except in its sign-in before the `@`
 * (`https://alice:orchid，lavender@example.org/` drew `alice:orchid`, 17 Dec review of maddada/Ghostex#1771) and, with
 * `wideCuts` off, in a link a quote opened.
 */
function urlEnd(text: string, i: number, wideCuts: boolean): number {
  let parens = 0;
  let brackets = 0;
  // Past a `scheme://` and before the next `/`, `?` or `#`: an authority (the link's own, or one given to a parameter,
  // `?next=https://…`).
  let authority: number | null = null;
  // The sign-in part read ahead from a wide punctuation mark: where it stops, its last `@`.
  let ahead: [number, number | null] | null = null;
  for (let idx = i; idx < text.length; idx++) {
    const c = text[idx];
    if (authority !== null && idx >= authority && (c === '/' || c === '?' || c === '#')) authority = null;
    if (c === ':' && text.startsWith('://', idx)) authority = idx + 3;
    if (wideCuts && wideCut(text, idx, i)) {
      let beforeAt = false;
      if (authority !== null) {
        if (ahead === null || idx >= ahead[0]) ahead = signInAt(text, idx);
        beforeAt = ahead[1] !== null && ahead[1] > idx;
      }
      if (!beforeAt) return idx - i;
    }
    if (isWhitespace(c) || '\u{feff}\u{85}"\'`<>{}\u0002\u0003'.includes(c)) return idx - i;
    if (c === '(') parens += 1;
    else if (c === ')') {
      if (parens === 0) return idx - i;
      parens -= 1;
    } else if (c === '[') brackets += 1;
    else if (c === ']') {
      if (brackets === 0) return idx - i;
      brackets -= 1;
    }
  }
  return text.length - i;
}

/**
 * Whether the URL candidate from `i` ends at `at`: where `urlEnd` stops when nothing before is a bracket. `authority`:
 * `at` is inside the candidate's authority (just past its `scheme://`), where wide punctuation before a sign-in's `@`
 * does not end it.
 */
function urlStopsAt(text: string, at: number, i: number, wideCuts: boolean, authority = false): boolean {
  const c = text[at];
  if (c === undefined || isWhitespace(c) || '\u{feff}\u{85}"\'`<>{})]\u0002\u0003'.includes(c)) return true;
  if (!wideCuts || !wideCut(text, at, i)) return false;
  if (!authority) return true;
  const last = signInAt(text, at)[1];
  return !(last !== null && last > at);
}

/** `secret_like::is_url`: a link with a scheme, or a scheme-less one (`is_bare_url`). */
function isUrl(candidate: string): boolean {
  const split = candidate.indexOf('://');
  if (split >= 0) {
    const scheme = candidate.slice(0, split);
    if (/^[A-Za-z][A-Za-z0-9+\-.]{1,19}$/.test(scheme) && split + 3 < candidate.length) return true;
  }
  let hostEnd = 0;
  while (hostEnd < candidate.length && !'/?#:'.includes(candidate[hostEnd]!)) hostEnd += 1;
  const host = candidate.slice(0, hostEnd);
  let tail = candidate.slice(hostEnd);
  const www = asciiLower(host.slice(0, 4)) === 'www.';
  if (!(www ? isDomain(asciiLower(host)) : host === 'localhost' || isDomain(host))) return false;
  if (tail.startsWith(':')) {
    let digits = 0;
    while (isAsciiDigit(tail[1 + digits])) digits += 1;
    if (digits < 1 || digits > 5) return false;
    tail = tail.slice(1 + digits);
  }
  return tail.startsWith('/') || tail.startsWith('?') || (www && (tail.length === 0 || tail.startsWith('#')));
}

/** `is_url(&rest[..url_end(rest, wide_cuts)])` for the text from `i`, reading only its scheme, host and port. */
function isUrlAt(text: string, i: number, wideCuts: boolean): boolean {
  if (urlStopsAt(text, i, i, wideCuts)) return false;
  // `scheme://…`: the scheme's characters hold no `:`, so the first `://` follows them.
  let j = i;
  while (j < text.length && j - i <= 20 && /[A-Za-z0-9+\-.]/.test(text[j])) j += 1;
  if (
    j - i >= 2 &&
    j - i <= 20 &&
    isAsciiAlpha(text[i]) &&
    text.startsWith('://', j) &&
    !urlStopsAt(text, j + 3, i, wideCuts, true)
  ) {
    return true;
  }
  // A bare host: up to the first `/`, `?`, `#` or `:`, every character a domain's.
  let h = i;
  while (h < text.length && (isAsciiAlnum(text[h]) || text[h] === '.' || text[h] === '-')) h += 1;
  if (!urlStopsAt(text, h, i, wideCuts) && !'/?#:'.includes(text[h])) return false;
  const host = text.slice(i, h);
  const www = asciiLower(host.slice(0, 4)) === 'www.';
  const validHost = www ? isDomain(asciiLower(host)) : host === 'localhost' || isDomain(host);
  if (!validHost) return false;
  let tail = h;
  if (text[tail] === ':') {
    let digits = 0;
    while (digits <= 5 && isAsciiDigit(text[tail + 1 + digits])) digits += 1;
    if (digits < 1 || digits > 5) return false;
    tail += 1 + digits;
  }
  return (
    text[tail] === '/' || text[tail] === '?' || (www && (urlStopsAt(text, tail, i, wideCuts) || text[tail] === '#'))
  );
}

function isDomain(host: string): boolean {
  const labels = host.split('.');
  const validLabel = (label: string) => /^[a-z0-9-]+$/.test(label) && !label.startsWith('-') && !label.endsWith('-');
  if (!labels.every(validLabel) || labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  return tld.length >= 2 && tld.length <= 24 && /^[a-z]+$/.test(tld);
}

function knownPrefix(token: string): boolean {
  return PREFIXES.some((known) => {
    if (!token.startsWith(known.prefix)) return false;
    const run = bodyRun(token.slice(known.prefix.length), known.separators);
    return run.length >= known.body && mixed(run) && !(known.words && wordShaped(run));
  });
}

function bodyRun(rest: string, separators: boolean): string {
  let len = 0;
  while (len < rest.length && (isAsciiAlnum(rest[len]) || (separators && (rest[len] === '_' || rest[len] === '-')))) {
    len += 1;
  }
  return rest.slice(0, len);
}

function mixed(run: string): boolean {
  return /[0-9]/.test(run) || (/[A-Z]/.test(run) && /[a-z]/.test(run));
}

function awsKeyId(token: string): boolean {
  return ['AKIA', 'ASIA'].some((p) => token.startsWith(p) && /^[A-Z0-9]{16}/.test(token.slice(p.length)));
}

function randomToken(raw: string): boolean {
  const token = trimEnd(raw, '.!?');
  if (
    codePoints(token) < 32 ||
    token.includes('//') ||
    token.startsWith('/') ||
    token.startsWith('~') ||
    !/^[A-Za-z0-9_\-+/.]*$/.test(token)
  ) {
    return false;
  }
  const upper = (token.match(/[A-Z]/g) ?? []).length;
  const lower = (token.match(/[a-z]/g) ?? []).length;
  const digits = (token.match(/[0-9]/g) ?? []).length;
  return (
    upper >= 2 &&
    lower >= 2 &&
    digits >= 1 &&
    longestRandomRun(token) >= 24 &&
    entropy(token) >= 4.0 &&
    !wordShaped(token)
  );
}

function longestRandomRun(token: string): number {
  const path = token.split('/').some(wordShaped);
  let longest = 0;
  for (const run of token.split(path ? /[./]/ : /\./)) {
    if (/[A-Z]/.test(run) && /[a-z]/.test(run)) longest = Math.max(longest, run.length);
  }
  return longest;
}

function wordShaped(token: string): boolean {
  return wordShapedFrom(token, 4);
}

function wordShapedFrom(token: string, shortest: number): boolean {
  const alphanumeric = (token.match(/[A-Za-z0-9]/g) ?? []).length;
  if (alphanumeric === 0) return false;
  let inWords = 0;
  for (const run of token.split(/[^A-Za-z]/)) {
    for (const word of camelWords(run)) {
      if (word.length >= shortest && wordCased(word)) inWords += word.length;
    }
  }
  return inWords * 2 >= alphanumeric;
}

function camelWords(run: string): string[] {
  const words: string[] = [];
  let start = 0;
  for (let i = 1; i < run.length; i++) {
    const before = run[i - 1];
    const at = run[i];
    const after = run[i + 1];
    const lowerToUpper = isAsciiLower(before) && isAsciiUpper(at);
    const acronymEnd = isAsciiUpper(before) && isAsciiUpper(at) && isAsciiLower(after);
    if (lowerToUpper || acronymEnd) {
      words.push(run.slice(start, i));
      start = i;
    }
  }
  if (start < run.length) words.push(run.slice(start));
  return words;
}

function wordCased(word: string): boolean {
  if (!isAsciiAlpha(word[0]) || !/^[a-z]*$/.test(word.slice(1))) return false;
  const vowel = (c: string) => 'aeiouy'.includes(c.toLowerCase());
  let consonants = 0;
  for (const c of word) {
    consonants = vowel(c) ? 0 : consonants + 1;
    if (consonants >= 4) return false;
  }
  return [...word].some(vowel);
}

function entropy(token: string): number {
  const counts = new Map<string, number>();
  const chars = Array.from(token);
  for (const c of chars) counts.set(c, (counts.get(c) ?? 0) + 1);
  let sum = 0;
  for (const count of counts.values()) {
    const p = count / chars.length;
    sum -= p * Math.log2(p);
  }
  return sum;
}

// ---- character helpers (Rust `char` semantics) ---------------------------------------------------------------------

/** Rust `char::is_whitespace`: the Unicode White_Space property (JS `\s` adds U+FEFF and drops U+0085). */
const WHITESPACE = /^[\t\n\v\f\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/;

export function isWhitespace(c: string | undefined): boolean {
  return c !== undefined && WHITESPACE.test(c);
}

/** Rust `char::is_alphanumeric`: Alphabetic or Numeric. */
function isAlphanumeric(c: string): boolean {
  return /^[\p{Alphabetic}\p{N}]$/u.test(c);
}

function isAsciiDigit(c: string | undefined): boolean {
  return c !== undefined && c >= '0' && c <= '9';
}

function isAsciiUpper(c: string | undefined): boolean {
  return c !== undefined && c >= 'A' && c <= 'Z';
}

function isAsciiLower(c: string | undefined): boolean {
  return c !== undefined && c >= 'a' && c <= 'z';
}

function isAsciiAlpha(c: string | undefined): boolean {
  return isAsciiUpper(c) || isAsciiLower(c);
}

function isAsciiAlnum(c: string | undefined): boolean {
  return isAsciiAlpha(c) || isAsciiDigit(c);
}

function isAsciiHex(c: string | undefined): boolean {
  return isAsciiDigit(c) || (c !== undefined && ((c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')));
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/** `str::to_ascii_lowercase`: only A-Z change, so offsets stay put. */
function asciiLower(text: string): string {
  return text.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

function codePointAt(text: string, index: number): string | undefined {
  const code = text.codePointAt(index);
  return code === undefined ? undefined : String.fromCodePoint(code);
}

function codePointBefore(text: string, index: number): string | undefined {
  if (index <= 0) return undefined;
  const start = index >= 2 && isLowSurrogate(text.charCodeAt(index - 1)) ? index - 2 : index - 1;
  return codePointAt(text, start);
}

function codePoints(text: string): number {
  return Array.from(text).length;
}

function utf8Length(text: string): number {
  let bytes = 0;
  for (const c of text) {
    const code = c.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function trimEnd(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isWhitespace(text[start])) start += 1;
  while (end > start && isWhitespace(text[end - 1])) end -= 1;
  return text.slice(start, end);
}

function indexesOf(text: string, needle: string): number[] {
  const out: number[] = [];
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) out.push(at);
  return out;
}

function findAny(text: string, chars: string, from: number): number | null {
  for (let i = from; i < text.length; i++) if (chars.includes(text[i])) return i;
  return null;
}

function splitAny(text: string, chars: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (chars.includes(text[i])) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out;
}
