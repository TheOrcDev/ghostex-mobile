/**
 * Whether chat box text looks like it holds a key or token, so Send asks once more before it goes into the chat.
 * Passwords are not recognised: they look like ordinary words. A line-for-line copy of the chat core's rule
 * (`packages/gx-chat-core/src/composer/secret_like.rs`, where the CDXC:Secrets 2026-11-19 and 2026-12-07 DECISIONs
 * live); change both together. Both are checked against `packages/gx-chat-core/tests/fixtures/secret_like.json`
 * (`packages/gx-chat-core/tests/secret_like_phone_copy.test.ts` runs this copy).
 *
 * CDXC:Secrets 2026-11-19 WHY:
 * Send decides at once, before the field empties (`ComposerModel.submit`), and the phone reaches the core only through
 * its hidden page, a moment later; asking it there would let a key pasted and sent at once slip past the warning.
 *
 * CDXC:Secrets 2026-12-07 DECISION:
 * User: "also in this case it wasn't a secret it was a link so we should detect if it's a link and not hold it".
 * URLs (including their query parameters, paths and fragments) are skipped whole before splitting on `:` and `=`, so a
 * link never holds Send; keys pasted on their own (outside a link) are still caught.
 */

/**
 * Known key and token prefixes: the shortest body, whether it may hold `-` and `_` (`npm_` and `hf_` bodies are letters
 * and digits only, so `npm_package_…` variables are not keys), and whether ordinary words can follow the prefix
 * (`sk-learn-…`), so a body made of words is not a key. A prefix only keys carry skips that test: a random body
 * sometimes looks word-shaped, and about one key in ten was missed with it. `gxs_`, `gxo_` and `gxd_` are Ghostex's own
 * tokens (32 random bytes in URL-safe base64).
 */
const PREFIXES: ReadonlyArray<readonly [prefix: string, body: number, separators: boolean, words: boolean]> = [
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

export function privatePaste(text: string): boolean {
  const token = text.trim();
  return (
    (token.startsWith('-----BEGIN ') && token.includes('PRIVATE KEY-----')) ||
    (/^[a-zA-Z0-9_-]+$/.test(token) && (knownPrefix(token) || awsKeyId(token)))
  );
}

/** Whether the words of a reply to a secret request look like they hold the key it asks for (`reply_holds_key`). */
export function replyHoldsKey(words: string): boolean {
  return privatePaste(words) || looksLikeSecret(words);
}

export function looksLikeSecret(text: string): boolean {
  if (text.includes('PRIVATE KEY-----')) return true;
  return tokens(text).some((token) => knownKey(token) || randomToken(token));
}

/**
 * A known prefix's key or an AWS key id at the start of `token` or of one of its pieces split at `/`, `?`, `&` and `@`,
 * where a key sits inside a local path (`~/notes/<key>`) or after `@`. URLs are already skipped by `tokens`
 * (CDXC:Secrets 2026-12-07).
 */
function knownKey(token: string): boolean {
  return token.split(/[/?&@]/).some((piece) => knownPrefix(piece) || awsKeyId(piece));
}

const SEP = /[\s\u0085\ufeff"'`=:,;()[\]{}<>]/;
const URL_STOP = /[\s\u0085\ufeff"'`<>{}]/;

/**
 * The words of `text` outside URLs, split at whitespace (U+FEFF and U+0085 included, as the core's copy splits),
 * quotes, brackets and the `=`/`:` of `KEY=value`. URLs are skipped whole before splitting on `:` and `=`, so a link
 * and its query parameters (`?sk=…`, `?token=…`) never count as a key (CDXC:Secrets 2026-12-07).
 */
function tokens(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (SEP.test(text[i])) {
      i += 1;
      continue;
    }
    const urlLen = urlPrefixLen(text, i);
    if (urlLen > 0) {
      i += urlLen;
      continue;
    }
    let end = i;
    while (end < text.length && !SEP.test(text[end])) end += 1;
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

/** If `text` at `start` begins with a URL, its length; otherwise 0. */
function urlPrefixLen(text: string, start: number): number {
  const end = urlEnd(text, start);
  return end > start && isUrl(text.slice(start, end)) ? end - start : 0;
}

/**
 * End offset of the URL-shaped run starting at `start`: stops at whitespace, quotes, `<`/`>`, `{`/`}`, and an
 * unmatched `)` or `]` (so `[label](https://…)` and `[https://…]` end before their closing bracket while balanced
 * parens or an IPv6 `[::1]` stay inside the URL).
 */
function urlEnd(text: string, start: number): number {
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = start; i < text.length; i += 1) {
    const c = text[i];
    if (URL_STOP.test(c)) return i;
    if (c === '(') {
      parenDepth += 1;
    } else if (c === ')') {
      if (parenDepth === 0) return i;
      parenDepth -= 1;
    } else if (c === '[') {
      bracketDepth += 1;
    } else if (c === ']') {
      if (bracketDepth === 0) return i;
      bracketDepth -= 1;
    }
  }
  return text.length;
}

/**
 * Whether `candidate` is a URL: a `scheme://…` link, a `www.<domain>` link, or a bare lowercase
 * `domain[:port]/…`, `domain[:port]?…`, `localhost[:port]/…` or `localhost[:port]?…` link.
 */
function isUrl(candidate: string): boolean {
  const sep = candidate.indexOf('://');
  if (sep > 0) {
    const scheme = candidate.slice(0, sep);
    const after = candidate.slice(sep + 3);
    if (isUrlScheme(scheme) && after.length > 0) return true;
  }
  return isBareUrl(candidate);
}

/**
 * An RFC 3986 scheme (`https`, `http`, `ws`, `vscode-insiders`, …): 2 to 20 ASCII characters starting with a letter,
 * holding only letters, digits, `+`, `-` and `.`.
 */
function isUrlScheme(scheme: string): boolean {
  return scheme.length >= 2 && scheme.length <= 20 && /^[A-Za-z][A-Za-z0-9+.-]*$/.test(scheme);
}

/**
 * A scheme-less link: `www.<domain>` (even bare, or with `/`, `?`, `#`, `:port`), or a lowercase `<domain>` /
 * `localhost` followed by an optional `:port` and `/` or `?`.
 */
function isBareUrl(candidate: string): boolean {
  const match = /[/?#:]/.exec(candidate);
  const hostEnd = match === null ? candidate.length : match.index;
  const host = candidate.slice(0, hostEnd);
  let tail = candidate.slice(hostEnd);
  const www = host.length >= 4 && host.slice(0, 4).toLowerCase() === 'www.';
  const validHost = www ? isDomain(host.toLowerCase()) : host === 'localhost' || isDomain(host);
  if (!validHost) return false;
  if (tail.startsWith(':')) {
    const port = /^:([0-9]{1,5})(?![0-9])/.exec(tail);
    if (port === null) return false;
    tail = tail.slice(port[0].length);
  }
  return tail.startsWith('/') || tail.startsWith('?') || (www && (tail.length === 0 || tail.startsWith('#')));
}

/** A lowercase dotted domain name whose TLD is 2 to 24 ASCII letters (`claude.ai`, `www.example.com`). */
function isDomain(host: string): boolean {
  const labels = host.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (label.length === 0 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return false;
  }
  const tld = labels[labels.length - 1];
  return tld.length >= 2 && tld.length <= 24 && /^[a-z]+$/.test(tld);
}

function knownPrefix(token: string): boolean {
  return PREFIXES.some(([prefix, body, separators, words]) => {
    if (!token.startsWith(prefix)) return false;
    const rest = token.slice(prefix.length);
    const run = (separators ? /^[A-Za-z0-9_-]*/ : /^[A-Za-z0-9]*/).exec(rest)?.[0] ?? '';
    return run.length >= body && mixed(run) && !(words && wordShaped(run));
  });
}

/** Digits, or both upper and lower case: what a random body has and a word does not. */
function mixed(run: string): boolean {
  return /[0-9]/.test(run) || (/[A-Z]/.test(run) && /[a-z]/.test(run));
}

/** An AWS access key id: `AKIA` or `ASIA` and 16 upper-case letters or digits. */
function awsKeyId(token: string): boolean {
  return /^(AKIA|ASIA)[A-Z0-9]{16}/.test(token);
}

/**
 * A long run of letters, digits and `_-+/.` with upper case, lower case and digits mixed, little repetition, and not
 * made of words. Hex (commit ids, hashes, UUIDs) has one case only, even inside a path, and paths have a `/` between
 * words, so neither counts: the long run between `/` and `.` must have both upper and lower case. A `/` splits the run
 * only in a word with a word-shaped piece between its `/`, as a path's folder is: standard base64 has `/` among its
 * characters.
 */
function randomToken(raw: string): boolean {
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

/**
 * Whether at least half of `token`'s letters and digits sit in words: runs of four or more letters written as a word
 * is (`some`, `Branch`), split where camelCase starts a new word.
 */
function wordShaped(token: string): boolean {
  const alphanumeric = (token.match(/[A-Za-z0-9]/g) ?? []).length;
  if (alphanumeric === 0) return false;
  let inWords = 0;
  for (const run of token.split(/[^A-Za-z]/)) {
    for (const word of camelWords(run)) if (word.length >= 4 && wordCased(word)) inWords += word.length;
  }
  return inWords * 2 >= alphanumeric;
}

/**
 * Written as a word is: all lower case, or one capital and then lower case; and pronounceable, with a vowel and no four
 * consonants in a row, which a run of random letters often is not.
 */
function wordCased(word: string): boolean {
  return /^[A-Za-z][a-z]*$/.test(word) && /[aeiouy]/i.test(word) && !/[^aeiouy]{4}/i.test(word);
}

/**
 * A run of letters split where a new camelCase word starts: before an upper-case letter that follows a lower-case one,
 * and before the last of several upper-case letters when a lower-case one follows it (`HTTPServer` is `HTTP`, `Server`).
 */
function camelWords(run: string): string[] {
  const isLower = (c: string | undefined) => c !== undefined && c >= 'a' && c <= 'z';
  const isUpper = (c: string | undefined) => c !== undefined && c >= 'A' && c <= 'Z';
  const words: string[] = [];
  let start = 0;
  for (let i = 1; i < run.length; i++) {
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

/** Shannon entropy of `token`'s characters, in bits per character. */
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
