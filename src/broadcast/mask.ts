/**
 * Display-only masking for Broadcast mode across phone screens.
 *
 * CDXC:ScreenshotMode 2026-12-16 DECISION:
 * User (Q29, Q33): display only (prompts reach agents unchanged, Copy copies the real text, files
 * and logs are untouched). No reveal on hover or tap: to see a value, turn Broadcast mode off.
 * Hide user names and home folders (`~/…`); computer names stay. Keep the kind and hide the body
 * (`sk-ant-••••••••`, `m•••3@•••••.•••`, `•••.•••.•••.•••`), fixed width in labels and chat, and
 * cell-width preserving in terminal lines.
 *
 * CDXC:ScreenshotMode 2026-12-16 WHY:
 * The Session Wall on an older chat-core page (`unknownOp`) cannot use the hidden-WebView WASM bridge
 * (`src/broadcast/wasmMask.ts`), and Android's native `TerminalRenderer.onDraw` runs on the UI
 * thread in Java. Keep this file and
 * `modules/ghostex-native/android/src/main/java/com/termux/view/TerminalBroadcastMasker.java`
 * aligned rule-for-rule (prefixes, min lengths, private-key blocks, random tokens, JWTs, Bearer,
 * env secrets, URL query params, emails, IPv4, full/compressed IPv6, home paths, known values).
 */

import { useMemo } from 'react';

import { useMachinesStore } from '../machines/store';
import { isLoopbackHost, parseHttpUrl } from '../webPreview/urls';

export const MASK_DOTS = '••••••••';
export const MASK_SHORT_DOTS = '••••';
export const MASK_IPV4 = '•••.•••.•••.•••';
export const MASK_IPV6 = '••••:••••:••••';
export const MASK_HOST = '•••••.•••';
/** Rust's `MaskKind::Target` look (`screen_mask/render.rs`). */
export const MASK_TARGET = '•••@•••';

export type KnownMaskValues = {
  readonly hosts?: readonly string[];
  readonly usernames?: readonly string[];
  readonly emails?: readonly string[];
};

export type ScreenSecretKind =
  | 'privateKey'
  | 'key'
  | 'jwt'
  | 'envSecret'
  | 'bearer'
  | 'urlParam'
  | 'email'
  | 'target'
  | 'ip'
  | 'homePath'
  | 'known';

export type ScreenSecretSpan = {
  /** UTF-16 start offset in the source text. */
  readonly start: number;
  /** UTF-16 end offset in the source text. */
  readonly end: number;
  readonly kind: ScreenSecretKind;
  /** Fixed-width display replacement for labels and chat. */
  readonly replacement: string;
  /** Visible prefix kept before bullets when preserving terminal cell width. */
  readonly prefixLength: number;
};

/**
 * Known key and token prefixes (kept aligned with `src/chat/rust/secretLike.ts`,
 * `packages/gx-chat-core/src/composer/secret_like.rs`, and `TerminalBroadcastMasker.java`).
 */
const KEY_PREFIXES: ReadonlyArray<readonly [prefix: string, body: number, separators: boolean, words: boolean]> = [
  ['sk-ant-', 20, true, false],
  ['sk-proj-', 20, true, false],
  ['sk-', 20, true, true],
  ['sk_live_', 16, true, false],
  ['sk_test_', 16, true, false],
  ['rk_live_', 16, true, false],
  ['lin_api_', 20, true, false],
  ['lin_oauth_', 20, true, false],
  ['ghp_', 20, true, false],
  ['gho_', 20, true, false],
  ['ghu_', 20, true, false],
  ['ghs_', 20, true, false],
  ['ghr_', 20, true, false],
  ['github_pat_', 20, true, false],
  ['glpat-', 16, true, false],
  ['xoxb-', 10, true, false],
  ['xoxp-', 10, true, false],
  ['xoxa-', 10, true, false],
  ['xoxr-', 10, true, false],
  ['xoxs-', 10, true, false],
  ['xapp-', 10, true, false],
  ['npm_', 30, false, true],
  ['hf_', 30, false, false],
  ['AIza', 30, true, false],
  ['gxs_', 20, true, false],
  ['gxo_', 20, true, false],
  ['gxd_', 20, true, false],
];

/** Matches desktop's `account_display_text` email format: `m•••3@•••••.•••`. */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return MASK_DOTS;
  const local = Array.from(trimmed.slice(0, at));
  const first = local[0] ?? '';
  const last = local.length > 1 ? (local[local.length - 1] ?? '') : '';
  return `${first}•••${last}@•••••.•••`;
}

/** Slot-based account name (`"Account 1"`, `"Account 2"`), matching desktop's titlebar/Settings. */
export function maskAccountSlot(index: number): string {
  return `Account ${index + 1}`;
}

/** Masks a username (`••••`). */
export function maskUsername(username: string): string {
  return username.trim().length === 0 ? '' : MASK_SHORT_DOTS;
}

/** Masks an IP address or hostname while keeping localhost/loopback readable. */
export function maskHost(host: string): string {
  const trimmed = host.trim();
  if (trimmed.length === 0) return '';
  const bare = trimmed.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isLoopbackHost(bare) || bare === '::1' || bare === '::') return trimmed;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(bare)) return MASK_IPV4;
  if (bare.includes(':')) return MASK_IPV6;
  return MASK_HOST;
}

/** Masks `user@host` (with optional `:port`). */
export function maskUserAtHost(username: string, host: string, port?: number): string {
  const userPart = username.trim().length > 0 ? `${MASK_SHORT_DOTS}@` : '';
  const hostPart = maskHost(host);
  const portPart = port !== undefined && port !== 22 ? `:${port}` : '';
  return `${userPart}${hostPart}${portPart}`;
}

/** Fixed-width mask for pairing codes, share passcodes, tokens, and 6-digit sign-in codes. */
export function maskCode(code: string): string {
  return code.trim().length === 0 ? '' : MASK_DOTS;
}

/**
 * A share link as Broadcast mode lets the screen show it: anyone holding the link can open what it shares, so only its
 * site stays readable (`https://share.example/••••••••`), as the desktop's `broadcast_link`
 * (apps/desktop/src/app/window/share_popover_view.rs). Copy still copies the whole link.
 */
export function maskShareLink(url: string): string {
  const scheme = url.indexOf('://');
  const afterScheme = scheme >= 0 ? scheme + 3 : 0;
  const end = url.slice(afterScheme).search(/[/?#]/);
  return `${url.slice(0, end < 0 ? url.length : afterScheme + end)}/${MASK_DOTS}`;
}

/** A share passcode or join code in Broadcast mode, as the desktop's `broadcast_code`. */
export const MASK_SHARE_CODE = '••••••';

/**
 * Replaces home directory prefixes (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`) with `~`,
 * hiding the OS user name and home folder while leaving the project path readable.
 */
export function maskHomePath(path: string, knownUsernames?: readonly string[]): string {
  if (path.length === 0) return path;
  let result = '';
  let cursor = 0;
  for (const home of homePathSpans(path)) {
    result += path.slice(cursor, home.start) + '~';
    cursor = home.end;
  }
  result += path.slice(cursor);
  if (knownUsernames && knownUsernames.length > 0) {
    for (const rawUser of knownUsernames) {
      const user = rawUser.trim();
      if (user.length < 2) continue;
      const escaped = escapeRegExp(user);
      result = result.replace(new RegExp(`(^|[/\\\\@])${escaped}(?=[/\\\\:@]|$)`, 'g'), `$1${MASK_SHORT_DOTS}`);
    }
  }
  return result;
}

/*
 * A home folder (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`), after the start or a space, quote, `(`, `=` or
 * `:`. The name runs to the next path separator over any character a name may hold, apostrophes included
 * (`O'Connor`); a Windows name also over spaces (`C:\Users\Alice Smith\repo`). With no separator after it, a Windows
 * name runs to the end of the text or a closing quote or bracket, else to the first space; a Unix name to the first
 * space. A name never ends in an apostrophe, so a closing quote stays.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the name stopped at a space, then at an apostrophe, so
 * `C:\Users\Alice Smith\repo` showed as `~ Smith\repo` and `C:\Users\O'Connor\repo` as `~'Connor\repo` (Astra
 * fifteenth and sixteenth checks).
 */
const HOME_AFTER = String.raw`(?=$|[\s"'\x60)}\]>])`;
const UNIX_HOME = new RegExp(
  String.raw`(^|[\s"'\x60(=:])((?:\/Users|\/home)\/[^/\s"\x60<>|)}\]]*[^/\s"'\x60<>|)}\]](?=\/|$|[\s"'\x60)}\]>]))`,
  'g',
);
const WINDOWS_HOME = new RegExp(
  String.raw`(^|[\s"'\x60(=:])([A-Za-z]:\\Users\\(?:[^\\/:*?"<>|\r\n]+(?=\\)|[^\\/:*?"<>|\r\n]*[^\\/:*?"'<>|\s](?=$|["'\x60)}\]>])|[^\\\s"\x60)}\]>]*[^\\\s"'\x60)}\]>]${HOME_AFTER}))`,
  'gi',
);

/** Where `text` names a home folder (the part `maskHomePath` draws as `~`), in order, never overlapping. */
export function homePathSpans(text: string): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  for (const pattern of [UNIX_HOME, WINDOWS_HOME]) {
    for (const match of text.matchAll(pattern)) {
      const start = (match.index ?? 0) + (match[1]?.length ?? 0);
      found.push({ start, end: start + (match[2]?.length ?? 0) });
    }
  }
  found.sort((a, b) => a.start - b.start);
  const spans: { start: number; end: number }[] = [];
  for (const span of found) {
    const last = spans[spans.length - 1];
    if (last === undefined || span.start >= last.end) spans.push(span);
  }
  return spans;
}

/**
 * An address with every query and fragment value, and its user and password, as dots: the site and path stay
 * (`http://localhost:3000/?token=••••••••`). For a Web Preview address bar that is not being edited.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a localhost preview's bar kept `?token=abc123` whole; only non-local addresses
 * were cut to their site (Astra sixteenth check). Each value runs to the next `&` or `#`, since `?token=abc;d123`
 * showed `;d123` when `;` ended it too (seventeenth check).
 */
export function maskUrlSecrets(url: string): string {
  return url
    .replace(/^((?:[a-z][a-z0-9+.-]*:\/\/)?)[^/?#@\s]+@/i, `$1${MASK_SHORT_DOTS}@`)
    .replace(/([?&#][^=&#]*=)([^&#]+)/g, `$1${MASK_DOTS}`);
}

const isAsciiWordChar = (c: string | undefined) => c !== undefined && /^[A-Za-z0-9]$/.test(c);

/**
 * A chat message's Markdown as it is drawn, for its spoken label: `markup::drawn_text` of the desktop's chat core
 * (maddada/Ghostex#1771), ported as it is so both read the same text. Emphasis markers (`*`, `~`, and `_` not inside a
 * word) and an escape's backslash are taken out, a link's `[` is taken out and its `](…)` or `][…]` reads as a word
 * break; backticks and pipes stay, so code spans and table cells still end a value. The phone's one difference: a run
 * of backticks reads as one (Astra nineteenth check).
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a label read from the Markdown source kept values the markup split
 * (`**Password:** \`abc123\``, Astra seventeenth check), and the first stripper's backtracking regexes took 285 ms on
 * 32,000 `[` (eighteenth check). One pass; a bracket whose search hit the end of its line is not searched again.
 */
export function plainMarkdownForMask(markdown: string): string {
  const unclosed = [0, 0];
  const closing = (open: number): number | null => {
    const opener = markdown[open];
    const [close, slot] = opener === '(' ? [')', 0] : [']', 1];
    if (open < unclosed[slot]!) return null;
    let depth = 0;
    for (let at = open; at < markdown.length; at++) {
      const c = markdown[at];
      if (c === '\n') {
        unclosed[slot] = at;
        return null;
      }
      if (c === opener) depth += 1;
      else if (c === close) {
        depth -= 1;
        if (depth === 0) return at + 1;
      }
    }
    unclosed[slot] = markdown.length;
    return null;
  };
  const drawn: string[] = [];
  let kept = 0;
  const cut = (from: number, to: number, put = '') => {
    drawn.push(markdown.slice(kept, from), put);
    kept = to;
  };
  let at = 0;
  while (at < markdown.length) {
    const c = markdown[at]!;
    if (c === '*' || c === '~' || c === '_') {
      let runEnd = at;
      while (markdown[runEnd] === c) runEnd += 1;
      // `snake_case` keeps its underscores: inside a word `_` is not emphasis.
      if (!(c === '_' && isAsciiWordChar(markdown[at - 1]) && isAsciiWordChar(markdown[runEnd]))) cut(at, runEnd);
      at = runEnd;
    } else if (c === '\\' && /^[!-/:-@[-`{-~]$/.test(markdown[at + 1] ?? '')) {
      cut(at, at + 1);
      at += 2;
    } else if (c === '`' && markdown[at + 1] === '`') {
      // A code span opened by several backticks reads as one opened by one, as the masked `Text` reads every code span
      // (src/broadcast/drawnRegistry.ts `CODE_SPAN`), so ``` ``xyz789`` ``` is a quoted value as `` `xyz789` `` is.
      let runEnd = at;
      while (markdown[runEnd] === '`') runEnd += 1;
      cut(at, runEnd, '`');
      at = runEnd;
    } else if (c === '[') {
      cut(at, at + 1);
      at += 1;
    } else if (c === ']') {
      const next = markdown[at + 1];
      const end = next === '(' || next === '[' ? closing(at + 1) : null;
      if (end !== null) {
        cut(at, end, ' ');
        at = end;
      } else {
        cut(at, at + 1);
        at += 1;
      }
    } else {
      at += 1;
    }
  }
  drawn.push(markdown.slice(kept));
  return drawn.join('');
}

/** A message's text as its spoken label reads: in Broadcast mode without its markup, so the masked label finds values. */
export function spokenMessageText(markdown: string, broadcastMode: boolean): string {
  return (broadcastMode ? plainMarkdownForMask(markdown) : markdown).slice(0, 2000);
}

const SECRET_QUERY_PARAMS =
  /([?&](?:token|access_token|id_token|refresh_token|api[_-]?key|key|secret|client_secret|passcode|password|pwd|auth|code|sig|signature|session|jwt|bearer)=)([^&#\s]+)/gi;

/**
 * Masks URLs for display in Broadcast mode:
 * - Localhost / loopback URLs remain readable (secret query parameters are still masked).
 * - When `siteOnly` is true for non-localhost URLs, returns only the site host (or masked IP)
 *   without path or query parameters.
 * - Otherwise masks secret query params and IP hosts while preserving the host name.
 */
export function maskUrlForDisplay(url: string, options?: { siteOnly?: boolean; hideHost?: boolean }): string {
  const trimmed = url.trim();
  if (trimmed.length === 0) return trimmed;
  const parsed = parseHttpUrl(trimmed);
  if (parsed === null) {
    return trimmed.replace(SECRET_QUERY_PARAMS, `$1${MASK_DOTS}`);
  }
  if (isLoopbackHost(parsed.host)) {
    return trimmed.replace(SECRET_QUERY_PARAMS, `$1${MASK_DOTS}`);
  }
  const maskedHost = options?.hideHost ? MASK_HOST : isIpLiteral(parsed.host) ? maskHost(parsed.host) : parsed.host;
  if (options?.siteOnly) {
    return maskedHost;
  }
  const portPart =
    (parsed.scheme === 'http' && parsed.port === 80) || (parsed.scheme === 'https' && parsed.port === 443)
      ? ''
      : `:${parsed.port}`;
  const maskedPathAndQuery = parsed.pathAndQuery.replace(SECRET_QUERY_PARAMS, `$1${MASK_DOTS}`);
  return `${parsed.scheme}://${maskedHost}${portPart}${maskedPathAndQuery}`;
}

function isIpLiteral(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '');
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(bare) || isNonLoopbackIpv6(bare);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mixed(run: string): boolean {
  return /[0-9]/.test(run) || (/[A-Z]/.test(run) && /[a-z]/.test(run));
}

function wordCased(word: string): boolean {
  return /^[A-Za-z][a-z]*$/.test(word) && /[aeiouy]/i.test(word) && !/[^aeiouy]{4}/i.test(word);
}

function camelWords(run: string): string[] {
  const isLower = (c: string | undefined) => c !== undefined && c >= 'a' && c <= 'z';
  const isUpper = (c: string | undefined) => c !== undefined && c >= 'A' && c <= 'Z';
  const words: string[] = [];
  let start = 0;
  for (let i = 1; i < run.length; i += 1) {
    const lowerToUpper = isLower(run[i - 1]) && isUpper(run[i]);
    const acronymEnd = isUpper(run[i - 1]) && isUpper(run[i]) && isLower(run[i + 1]);
    if (lowerToUpper || acronymEnd) {
      words.push(run.slice(start, i));
      start = i;
    }
  }
  if (start < run.length) words.push(run.slice(start));
  return words;
}

function wordShaped(token: string): boolean {
  const alphanumeric = (token.match(/[A-Za-z0-9]/g) ?? []).length;
  if (alphanumeric === 0) return false;
  let inWords = 0;
  for (const run of token.split(/[^A-Za-z]/)) {
    for (const word of camelWords(run)) {
      if (word.length >= 4 && wordCased(word)) inWords += word.length;
    }
  }
  return inWords * 2 >= alphanumeric;
}

function entropy(token: string): number {
  const counts = new Map<string, number>();
  for (const c of token) counts.set(c, (counts.get(c) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / token.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

function matchKeyPrefix(token: string): string | null {
  for (const [prefix, body, separators, words] of KEY_PREFIXES) {
    if (!token.startsWith(prefix)) continue;
    const rest = token.slice(prefix.length);
    const run = (separators ? /^[A-Za-z0-9_-]*/ : /^[A-Za-z0-9]*/).exec(rest)?.[0] ?? '';
    if (run.length >= body && mixed(run) && !(words && wordShaped(run))) {
      return prefix;
    }
  }
  if (/^(AKIA|ASIA)[A-Z0-9]{16}/.test(token)) {
    return token.slice(0, 4);
  }
  return null;
}

function looksLikeRandomSecret(raw: string): boolean {
  const token = raw.replace(/[.!?]+$/, '');
  if (
    token.length < 32 ||
    token.includes('//') ||
    token.startsWith('/') ||
    token.startsWith('~') ||
    !/^[A-Za-z0-9_+/.-]+$/.test(token)
  ) {
    return false;
  }
  const count = (pattern: RegExp) => (token.match(pattern) ?? []).length;
  const path = token.split('/').some(wordShaped);
  const longestRun = Math.max(
    0,
    ...token
      .split(path ? /[/.]/ : /\./)
      .filter((part) => /[A-Z]/.test(part) && /[a-z]/.test(part))
      .map((part) => part.length),
  );
  return (
    count(/[A-Z]/g) >= 2 &&
    count(/[a-z]/g) >= 2 &&
    count(/[0-9]/g) >= 1 &&
    longestRun >= 24 &&
    entropy(token) >= 4.0 &&
    !wordShaped(token)
  );
}

function isValidIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (part.length === 0 || (part.length > 1 && part.startsWith('0'))) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
  }
  // Keep loopback / unspecified addresses visible (dev servers & local addresses).
  if (parts[0] === '127' || ip === '0.0.0.0') return false;
  return true;
}

function isIpv4Syntax(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (part.length === 0 || (part.length > 1 && part.startsWith('0'))) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
  }
  return true;
}

/**
 * Validates full and compressed IPv6 literals (including Tailscale `fd7a:115c:a1e0::1`,
 * `fe80::1%en0`, and IPv4-mapped `::ffff:10.0.0.1`) while excluding loopback (`::1`,
 * `::ffff:127.0.0.1`), unspecified (`::`), and timestamps (`12:34:56`).
 */
export function isNonLoopbackIpv6(raw: string): boolean {
  let s = raw.trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  if (s.length < 3 || !s.includes(':')) return false;
  const lower = s.toLowerCase();
  if (lower === '::' || lower === '::1' || lower === '::ffff:127.0.0.1' || lower === '::ffff:7f00:1') return false;

  const doubleColon = lower.indexOf('::');
  const hasCompression = doubleColon >= 0;
  if (hasCompression && lower.indexOf('::', doubleColon + 2) >= 0) return false;

  const left = hasCompression ? lower.slice(0, doubleColon) : lower;
  const right = hasCompression ? lower.slice(doubleColon + 2) : '';
  const leftGroups = left.length === 0 ? [] : left.split(':');
  const rightGroups = right.length === 0 ? [] : right.split(':');

  // Check optional embedded IPv4 tail (e.g. `::ffff:192.0.2.1`).
  let ipv4Tail = false;
  const tailList = hasCompression ? rightGroups : leftGroups;
  if (tailList.length > 0 && tailList[tailList.length - 1].includes('.')) {
    const last = tailList[tailList.length - 1];
    if (!isIpv4Syntax(last)) return false;
    ipv4Tail = true;
    tailList.pop();
  }

  const allGroups = [...leftGroups, ...rightGroups];
  if (allGroups.length === 0 && !ipv4Tail) return false;
  for (const g of allGroups) {
    if (g.length < 1 || g.length > 4 || !/^[0-9a-f]+$/.test(g)) return false;
  }
  const groupCount = allGroups.length + (ipv4Tail ? 2 : 0);
  if (hasCompression) {
    if (groupCount > 7) return false;
  } else if (groupCount !== 8) {
    return false;
  }

  // Exclude expanded loopback `0:0:0:0:0:0:0:1` and unspecified `0:0:0:0:0:0:0:0`.
  if (!ipv4Tail && allGroups.every((g) => /^0+$/.test(g))) return false;
  if (
    !ipv4Tail &&
    groupCount === 8 &&
    allGroups.slice(0, 7).every((g) => /^0+$/.test(g)) &&
    /^0*1$/.test(allGroups[7] ?? '')
  ) {
    return false;
  }
  return true;
}

const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_PATTERN = /\b(Bearer\s+)([A-Za-z0-9._~+/=-]{12,})/gi;
const ENV_SECRET_PATTERN =
  /\b([A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|AUTH_KEY|CLIENT_SECRET|WEBHOOK_URL|DATABASE_URL|DSN)\s*[:=]\s*["']?)([^\s"'`,;)}\]]{6,})/gi;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}\b/g;
const IPV4_PATTERN = /(?<![A-Za-z0-9._-])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?![A-Za-z0-9._-])/g;
const IPV6_CANDIDATE_PATTERN = /(?<![A-Fa-f0-9:])([A-Fa-f0-9:]{2,}(?::[A-Fa-f0-9:.]+|:)(?:%[A-Za-z0-9_.-]+)?)(?![A-Fa-f0-9:])/g;
const HOME_PATH_PATTERN = /(?:\/Users|\/home)\/[^/\s"'`)}\]>]+|[A-Za-z]:\\Users\\[^\\\s"'`)}\]>]+/g;
const TOKEN_PATTERN = /[^\s\u0085\ufeff"'`=:,;()[\]{}<>]+/g;
/** Rust's chunks (`screen_mask/detect.rs` `chunk_sep`): runs between whitespace, quotes, brackets, `,;|` and `•`. */
const ADDRESS_CHUNK_PATTERN = /[^\s\ufeff"'`<>()[\]{},;|•]+/g;
const URL_CHUNK_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;

/**
 * `user@host` SSH targets with no dot in the host (`deploy@buildbox`) or an IPv4 host (`root@10.0.0.4`), as Rust's
 * `address_spans` (`packages/gx-chat-core/src/screen_mask/detect.rs`) finds them; emails are `EMAIL_PATTERN`'s.
 * `git@…` and a version (`pkg@1.2.3`) are not targets, and a link's `user:pass@host` is left to the link rules.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the chat box masks with this synchronous detector, and it lacked Rust's Target
 * kind, so a typed `deploy@buildbox` showed where the desktop's chat box hides it.
 */
function targetSpans(text: string, out: ScreenSecretSpan[]): void {
  for (const match of text.matchAll(ADDRESS_CHUNK_PATTERN)) {
    const chunk = match[0].replace(/[.:!?*_]+$/u, '');
    if (chunk.length === 0 || URL_CHUNK_PATTERN.test(chunk)) continue;
    const chunkStart = match.index ?? 0;
    for (let at = chunk.indexOf('@'); at >= 0; at = chunk.indexOf('@', at + 1)) {
      let localStart = at;
      while (localStart > 0 && /[A-Za-z0-9._%+-]/.test(chunk[localStart - 1]!)) localStart -= 1;
      const local = chunk.slice(localStart, at);
      if (local.length === 0 || local === 'git' || local.startsWith('.')) continue;
      const rest = chunk.slice(at + 1);
      const domain = (/^[A-Za-z0-9.-]*/.exec(rest)?.[0] ?? '').replace(/[.-]+$/u, '');
      if (domain.length === 0 || !/^[A-Za-z0-9]/.test(domain)) continue;
      const dots = domain.split('.').length - 1;
      const numeric = /^[0-9.]+$/.test(domain);
      if (numeric && dots !== 3) continue;
      if (dots > 0 && !numeric) continue;
      out.push({
        start: chunkStart + localStart,
        end: chunkStart + at + 1 + domain.length,
        kind: 'target',
        replacement: MASK_TARGET,
        prefixLength: 0,
      });
    }
  }
}

/**
 * Finds all screen-mask spans in `text`, sorted by start offset and merged without overlap.
 * Covers keys/tokens, JWTs, private key blocks, `NAME=value` secrets, secret URL query params,
 * emails, non-loopback IPv4 and full/compressed IPv6 addresses, home directory paths, and known
 * hosts/usernames/emails.
 */
function findScreenSecretSpans(text: string, known?: KnownMaskValues): ScreenSecretSpan[] {
  if (text.length === 0) return [];
  const raw: ScreenSecretSpan[] = [];

  // 1. Private key blocks.
  for (const match of text.matchAll(PRIVATE_KEY_BLOCK)) {
    const start = match.index ?? 0;
    raw.push({
      start,
      end: start + match[0].length,
      kind: 'privateKey',
      replacement: `PRIVATE KEY ${MASK_DOTS}`,
      prefixLength: 0,
    });
  }

  // 2. JWTs.
  for (const match of text.matchAll(JWT_PATTERN)) {
    const start = match.index ?? 0;
    raw.push({
      start,
      end: start + match[0].length,
      kind: 'jwt',
      replacement: `eyJ${MASK_DOTS}`,
      prefixLength: 3,
    });
  }

  // 3. Bearer tokens.
  for (const match of text.matchAll(BEARER_PATTERN)) {
    const start = (match.index ?? 0) + match[1].length;
    raw.push({
      start,
      end: start + match[2].length,
      kind: 'bearer',
      replacement: MASK_DOTS,
      prefixLength: 0,
    });
  }

  // 4. Secret query parameters inside URLs (`?token=…`, `&api_key=…`).
  for (const match of text.matchAll(SECRET_QUERY_PARAMS)) {
    const start = (match.index ?? 0) + match[1].length;
    raw.push({
      start,
      end: start + match[2].length,
      kind: 'urlParam',
      replacement: MASK_DOTS,
      prefixLength: 0,
    });
  }

  // 5. `NAME=value` secrets.
  for (const match of text.matchAll(ENV_SECRET_PATTERN)) {
    const value = match[2];
    if (/^[•*]+$/.test(value)) continue;
    const start = (match.index ?? 0) + match[1].length;
    const prefix = matchKeyPrefix(value);
    raw.push({
      start,
      end: start + value.length,
      kind: 'envSecret',
      replacement: prefix !== null ? `${prefix}${MASK_DOTS}` : MASK_DOTS,
      prefixLength: prefix !== null ? prefix.length : 0,
    });
  }

  // 6. Known-prefix keys and high-entropy random tokens.
  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const token = match[0];
    const start = match.index ?? 0;
    // Skip URLs here so URL query params are handled cleanly by rule 4 without masking the whole URL.
    if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(token)) continue;
    const prefix = matchKeyPrefix(token);
    if (prefix !== null) {
      raw.push({
        start,
        end: start + token.length,
        kind: 'key',
        replacement: `${prefix}${MASK_DOTS}`,
        prefixLength: prefix.length,
      });
      continue;
    }
    if (looksLikeRandomSecret(token)) {
      raw.push({
        start,
        end: start + token.length,
        kind: 'key',
        replacement: MASK_DOTS,
        prefixLength: 0,
      });
    }
  }

  // 7. Email addresses.
  for (const match of text.matchAll(EMAIL_PATTERN)) {
    const start = match.index ?? 0;
    raw.push({
      start,
      end: start + match[0].length,
      kind: 'email',
      replacement: maskEmail(match[0]),
      prefixLength: 1,
    });
  }

  // 7b. `user@host` SSH targets (Rust's `MaskKind::Target`).
  targetSpans(text, raw);

  // 8. IPv4 and full/compressed IPv6 addresses (excluding loopback).
  for (const match of text.matchAll(IPV4_PATTERN)) {
    const ip = match[1];
    if (!isValidIpv4(ip)) continue;
    const start = match.index ?? 0;
    raw.push({
      start,
      end: start + ip.length,
      kind: 'ip',
      replacement: MASK_IPV4,
      prefixLength: 0,
    });
  }
  for (const match of text.matchAll(IPV6_CANDIDATE_PATTERN)) {
    const ip = match[1];
    if (!isNonLoopbackIpv6(ip)) continue;
    const start = match.index ?? 0;
    raw.push({
      start,
      end: start + ip.length,
      kind: 'ip',
      replacement: MASK_IPV6,
      prefixLength: 0,
    });
  }

  // 9. Home directory paths (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`).
  for (const match of text.matchAll(HOME_PATH_PATTERN)) {
    const start = match.index ?? 0;
    raw.push({
      start,
      end: start + match[0].length,
      kind: 'homePath',
      replacement: '~',
      prefixLength: 0,
    });
  }

  // 10. Known runtime values (saved computer hosts, SSH usernames, account emails).
  if (known !== undefined) {
    for (const rawHost of known.hosts ?? []) {
      const host = rawHost.trim();
      if (host.length < 4 || host.startsWith('tailcat-') || isLoopbackHost(host.toLowerCase())) continue;
      const re = new RegExp(`(?<![A-Za-z0-9._-])${escapeRegExp(host)}(?![A-Za-z0-9._-])`, 'gi');
      for (const match of text.matchAll(re)) {
        const start = match.index ?? 0;
        raw.push({
          start,
          end: start + match[0].length,
          kind: 'known',
          replacement: maskHost(match[0]),
          prefixLength: 0,
        });
      }
    }
    for (const rawEmail of known.emails ?? []) {
      const email = rawEmail.trim();
      if (email.length < 4 || !email.includes('@')) continue;
      const re = new RegExp(escapeRegExp(email), 'gi');
      for (const match of text.matchAll(re)) {
        const start = match.index ?? 0;
        raw.push({
          start,
          end: start + match[0].length,
          kind: 'email',
          replacement: maskEmail(match[0]),
          prefixLength: 1,
        });
      }
    }
    for (const rawUser of known.usernames ?? []) {
      const user = rawUser.trim();
      if (user.length < 2) continue;
      // Match username when it appears in `user@` so ordinary English words aren't over-masked.
      const re = new RegExp(`(?<![A-Za-z0-9._-])(${escapeRegExp(user)})(?=@)`, 'g');
      for (const match of text.matchAll(re)) {
        const start = match.index ?? 0;
        raw.push({
          start,
          end: start + match[1].length,
          kind: 'known',
          replacement: MASK_SHORT_DOTS,
          prefixLength: 0,
        });
      }
    }
  }

  if (raw.length === 0) return [];
  raw.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: ScreenSecretSpan[] = [];
  for (const span of raw) {
    const prev = merged[merged.length - 1];
    if (prev !== undefined && span.start < prev.end) continue;
    merged.push(span);
  }
  return merged;
}

/** Replaces every detected secret/PII span in `text` with its fixed-width masked form. */
export function maskScreenText(text: string, known?: KnownMaskValues): string {
  if (text.length === 0) return text;
  const spans = findScreenSecretSpans(text, known);
  if (spans.length === 0) return text;
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += text.slice(cursor, span.start) + span.replacement;
    cursor = span.end;
  }
  return out + text.slice(cursor);
}

/**
 * Masks a terminal line while keeping the exact character count of every masked span so terminal
 * columns, cursors, and drawn boxes never shift.
 */
export function maskTerminalLinePreserveCells(line: string, known?: KnownMaskValues): string {
  if (line.length === 0) return line;
  const spans = findScreenSecretSpans(line, known);
  if (spans.length === 0) return line;
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += line.slice(cursor, span.start);
    const slice = line.slice(span.start, span.end);
    const keep = Math.min(span.prefixLength, slice.length);
    out += slice.slice(0, keep) + '•'.repeat(slice.length - keep);
    cursor = span.end;
  }
  return out + line.slice(cursor);
}

/** Non-hook snapshot of known computer hosts and SSH usernames from saved computers. */
export function getKnownMaskValues(): KnownMaskValues {
  const machines = useMachinesStore.getState().machines;
  const hosts: string[] = [];
  const usernames: string[] = [];
  for (const machine of machines) {
    if (machine.transport !== 'tailcat' && machine.host.trim().length > 0) {
      hosts.push(machine.host.trim());
    }
    if (machine.username.trim().length > 0) {
      usernames.push(machine.username.trim());
    }
  }
  return { hosts, usernames };
}

/** Reactive known hosts and SSH usernames from saved computers for screen masking. */
export function useKnownMaskValues(): KnownMaskValues {
  const machines = useMachinesStore((state) => state.machines);
  return useMemo(() => {
    const hosts: string[] = [];
    const usernames: string[] = [];
    for (const machine of machines) {
      if (machine.transport !== 'tailcat' && machine.host.trim().length > 0) {
        hosts.push(machine.host.trim());
      }
      if (machine.username.trim().length > 0) {
        usernames.push(machine.username.trim());
      }
    }
    return { hosts, usernames };
  }, [machines]);
}
