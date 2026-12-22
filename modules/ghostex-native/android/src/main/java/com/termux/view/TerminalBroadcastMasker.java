package com.termux.view;

import com.termux.terminal.TerminalBuffer;
import com.termux.terminal.TerminalRow;
import com.termux.terminal.WcWidth;

import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Display-only, cell-preserving terminal line masker for Broadcast mode on Android.
 *
 * Joins wrapped visible rows (`screen.getLineWrap(row)`) before scanning so a key split across
 * rows is still caught, then writes cell-width-preserving mask characters into a copy of each
 * affected row's `char[]` buffer without mutating `TerminalBuffer`. Keeping exact character cell
 * widths (including CJK wide chars, combining marks, and surrogate pairs) keeps cursor position,
 * text selection, and TUI boxes aligned, and copying selected text copies the unmasked value.
 *
 * Uses a hand-written zero-regex scanner and a bounded per-logical-line LRU cache keyed by
 * `(generation, lineText)` so static rows and cursor blinks take O(1) without rescanning.
 *
 * CDXC:ScreenshotMode SEE-ALSO: src/broadcast/mask.ts (kept aligned rule-for-rule for prefixes,
 * minimum lengths, private-key blocks, random tokens, JWTs, Bearer, env secrets, URL query params,
 * emails, IPv4, full/compressed IPv6, home paths, and known hosts/usernames/emails).
 */
public final class TerminalBroadcastMasker {
    private static volatile boolean sEnabled = false;
    private static volatile String[] sKnownHosts = new String[0];
    private static volatile String[] sKnownUsernames = new String[0];
    private static volatile String[] sKnownEmails = new String[0];
    private static volatile int sGeneration = 0;

    private static final int MAX_CACHE_ENTRIES = 256;
    private static final boolean[] NO_MASK = new boolean[0];

    /** UI-thread LRU cache mapping logical line text to its mask bitmap (or NO_MASK). */
    private static int sCacheGeneration = -1;
    private static final LinkedHashMap<String, boolean[]> sLineCache =
        new LinkedHashMap<String, boolean[]>(MAX_CACHE_ENTRIES + 1, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, boolean[]> eldest) {
                return size() > MAX_CACHE_ENTRIES;
            }
        };

    /** Width-1 bullet, width-2 CJK middle dot (WcWidth == 2), and width-0 space (WcWidth == 0). */
    private static final char BULLET_W1 = '\u2022';
    private static final char BULLET_W2 = '\u30FB';
    private static final char ZERO_WIDTH = '\u200B';

    private static final class KeyPrefix {
        final String prefix;
        final int minBody;
        final boolean allowSeparators;
        final boolean rejectWords;

        KeyPrefix(String prefix, int minBody, boolean allowSeparators, boolean rejectWords) {
            this.prefix = prefix;
            this.minBody = minBody;
            this.allowSeparators = allowSeparators;
            this.rejectWords = rejectWords;
        }
    }

    /** Exact same prefix table and minimum lengths as `src/broadcast/mask.ts` and `secretLike.ts`. */
    private static final KeyPrefix[] KEY_PREFIXES = new KeyPrefix[] {
        new KeyPrefix("sk-ant-", 20, true, false),
        new KeyPrefix("sk-proj-", 20, true, false),
        new KeyPrefix("sk-", 20, true, true),
        new KeyPrefix("sk_live_", 16, true, false),
        new KeyPrefix("sk_test_", 16, true, false),
        new KeyPrefix("rk_live_", 16, true, false),
        new KeyPrefix("lin_api_", 20, true, false),
        new KeyPrefix("lin_oauth_", 20, true, false),
        new KeyPrefix("ghp_", 20, true, false),
        new KeyPrefix("gho_", 20, true, false),
        new KeyPrefix("ghu_", 20, true, false),
        new KeyPrefix("ghs_", 20, true, false),
        new KeyPrefix("ghr_", 20, true, false),
        new KeyPrefix("github_pat_", 20, true, false),
        new KeyPrefix("glpat-", 16, true, false),
        new KeyPrefix("xoxb-", 10, true, false),
        new KeyPrefix("xoxp-", 10, true, false),
        new KeyPrefix("xoxa-", 10, true, false),
        new KeyPrefix("xoxr-", 10, true, false),
        new KeyPrefix("xoxs-", 10, true, false),
        new KeyPrefix("xapp-", 10, true, false),
        new KeyPrefix("npm_", 30, false, true),
        new KeyPrefix("hf_", 30, false, false),
        new KeyPrefix("AIza", 30, true, false),
        new KeyPrefix("gxs_", 20, true, false),
        new KeyPrefix("gxo_", 20, true, false),
        new KeyPrefix("gxd_", 20, true, false),
    };

    private static final String[] ENV_SECRET_SUFFIXES = new String[] {
        "API_KEY", "SECRET", "TOKEN", "PASSWORD", "PASSWD", "PRIVATE_KEY",
        "ACCESS_KEY", "AUTH_KEY", "CLIENT_SECRET", "WEBHOOK_URL", "DATABASE_URL", "DSN"
    };

    private static final String[] SECRET_QUERY_NAMES = new String[] {
        "token", "access_token", "id_token", "refresh_token", "api_key", "api-key",
        "apikey", "key", "secret", "client_secret", "passcode", "password", "pwd",
        "auth", "code", "sig", "signature", "session", "jwt", "bearer"
    };

    private TerminalBroadcastMasker() {}

    public static void configure(
        boolean enabled,
        List<String> knownHosts,
        List<String> knownUsernames,
        List<String> knownEmails
    ) {
        // The values before the switch, so a draw that sees Broadcast mode on also sees what it hides.
        sKnownHosts = knownHosts == null ? new String[0] : knownHosts.toArray(new String[0]);
        sKnownUsernames = knownUsernames == null ? new String[0] : knownUsernames.toArray(new String[0]);
        sKnownEmails = knownEmails == null ? new String[0] : knownEmails.toArray(new String[0]);
        sGeneration++;
        sEnabled = enabled;
    }

    public static boolean isEnabled() {
        return sEnabled;
    }

    /** How far a wrapped line is followed past the visible rows, each way, to read it whole. */
    private static final int MAX_WRAP_ROWS = 64;
    /** How far above the visible rows a private key block's header is looked for. */
    private static final int KEY_LOOKBACK_ROWS = 400;

    /**
     * Masks all visible rows `[topRow, endRow)` in one pass, joining wrapped rows before scanning.
     * Returns an array of length `endRow - topRow` where each entry is either null (row unchanged)
     * or a `char[]` copy with secret cells replaced while preserving exact cell widths.
     *
     * CDXC:ScreenshotMode 2026-12-19 WHY: only the visible rows were read, so a key whose prefix had scrolled above
     * the top (`sk-ant-` on the row above, its body still visible) and a private key's body once its BEGIN line had
     * scrolled away were drawn as they are (CodeRabbit review). A wrapped line is read whole, also the rows of it off
     * screen, and a block is known open when its BEGIN line is above the visible rows with no END after it; only the
     * visible rows are drawn masked.
     */
    static char[][] maskVisibleRows(TerminalBuffer screen, int topRow, int endRow) {
        if (!sEnabled || endRow <= topRow) return null;
        final int gen = sGeneration;
        if (sCacheGeneration != gen) {
            sLineCache.clear();
            sCacheGeneration = gen;
        }

        final int firstRow = -screen.getActiveTranscriptRows();
        final int screenRows = screen.getActiveRows() - screen.getActiveTranscriptRows();
        int scanTop = topRow;
        while (scanTop > firstRow && topRow - scanTop < MAX_WRAP_ROWS && screen.getLineWrap(scanTop - 1)) scanTop--;
        int scanEnd = endRow;
        while (scanEnd < screenRows && scanEnd - endRow < MAX_WRAP_ROWS && screen.getLineWrap(scanEnd - 1)) scanEnd++;

        final int visible = endRow - topRow;
        final int count = scanEnd - scanTop;
        final char[][] overrides = new char[visible][];
        final TerminalRow[] rows = new TerminalRow[count];
        final int[] lengths = new int[count];

        for (int i = 0; i < count; i++) {
            TerminalRow rowObj = screen.allocateFullLineIfNecessary(screen.externalToInternalRow(scanTop + i));
            rows[i] = rowObj;
            lengths[i] = rowObj.getSpaceUsed();
        }

        boolean inPrivateKeyBlock = privateKeyBlockOpenAbove(screen, scanTop, firstRow);
        int i = 0;
        while (i < count) {
            int groupStart = i;
            int totalChars = lengths[i];
            while (i + 1 < count && screen.getLineWrap(scanTop + i)) {
                i++;
                totalChars += lengths[i];
            }
            int groupEnd = i;
            i++;

            if (totalChars == 0) continue;

            StringBuilder joined = new StringBuilder(totalChars);
            for (int r = groupStart; r <= groupEnd; r++) {
                joined.append(rows[r].mText, 0, lengths[r]);
            }
            String text = joined.toString();

            boolean hasBeginKey = text.contains("-----BEGIN ") && text.contains("PRIVATE KEY-----");
            boolean hasEndKey = text.contains("-----END ") && text.contains("PRIVATE KEY-----");
            boolean[] mask;
            if (hasBeginKey || inPrivateKeyBlock) {
                mask = new boolean[totalChars];
                Arrays.fill(mask, true);
                inPrivateKeyBlock = !hasEndKey;
            } else {
                mask = getOrComputeMask(text);
            }

            if (mask == NO_MASK) continue;

            int offset = 0;
            for (int r = groupStart; r <= groupEnd; r++) {
                int len = lengths[r];
                int shown = scanTop + r - topRow;
                if (shown >= 0 && shown < visible) {
                    boolean rowDirty = false;
                    for (int c = 0; c < len; c++) {
                        if (mask[offset + c]) {
                            rowDirty = true;
                            break;
                        }
                    }
                    if (rowDirty) {
                        overrides[shown] = applyCellPreservingMask(rows[r].mText, len, mask, offset);
                    }
                }
                offset += len;
            }
        }
        return overrides;
    }

    /**
     * Whether a private key block is open at `row`: the nearest BEGIN or END PRIVATE KEY line above it (within
     * {@link #KEY_LOOKBACK_ROWS}) is a BEGIN line.
     */
    private static boolean privateKeyBlockOpenAbove(TerminalBuffer screen, int row, int firstRow) {
        int stop = Math.max(firstRow, row - KEY_LOOKBACK_ROWS);
        for (int r = row - 1; r >= stop; r--) {
            TerminalRow line = screen.allocateFullLineIfNecessary(screen.externalToInternalRow(r));
            int len = line.getSpaceUsed();
            if (len < 16) continue;
            String text = new String(line.mText, 0, len);
            if (!text.contains("PRIVATE KEY-----")) continue;
            if (text.contains("-----END ")) return false;
            if (text.contains("-----BEGIN ")) return true;
        }
        return false;
    }

    private static boolean[] getOrComputeMask(String text) {
        boolean[] cached = sLineCache.get(text);
        if (cached != null) return cached;
        boolean[] mask = new boolean[text.length()];
        boolean any = markSensitiveCells(text, mask);
        boolean[] result = any ? mask : NO_MASK;
        sLineCache.put(text, result);
        return result;
    }

    /**
     * Replaces masked characters in a copy of `source` while preserving both the UTF-16 `char`
     * count (`len`) and the terminal display cell width (`WcWidth`) for ASCII, wide CJK glyphs,
     * zero-width combining marks, and supplementary-plane surrogate pairs.
     */
    private static char[] applyCellPreservingMask(char[] source, int len, boolean[] mask, int offset) {
        char[] copy = Arrays.copyOf(source, source.length);
        int c = 0;
        while (c < len) {
            if (!mask[offset + c]) {
                c++;
                continue;
            }
            char ch = copy[c];
            if (Character.isHighSurrogate(ch) && c + 1 < len && Character.isLowSurrogate(copy[c + 1])) {
                int w = WcWidth.width(copy, c);
                if (w >= 2) {
                    copy[c] = BULLET_W1;
                    copy[c + 1] = BULLET_W1;
                } else if (w == 1) {
                    copy[c] = BULLET_W1;
                    copy[c + 1] = ZERO_WIDTH;
                } else {
                    copy[c] = ZERO_WIDTH;
                    copy[c + 1] = ZERO_WIDTH;
                }
                c += 2;
                continue;
            }
            if (Character.isLowSurrogate(ch)) {
                copy[c] = ZERO_WIDTH;
                c++;
                continue;
            }
            int w = WcWidth.width(ch);
            if (w <= 0) {
                copy[c] = ZERO_WIDTH;
            } else if (w >= 2) {
                copy[c] = BULLET_W2;
            } else {
                copy[c] = BULLET_W1;
            }
            c++;
        }
        return copy;
    }

    private static boolean markSensitiveCells(String text, boolean[] mask) {
        boolean any = false;
        any |= markTokensAndStructured(text, mask);
        any |= markBearerTokens(text, mask);
        any |= markSecretQueryParams(text, mask);
        any |= markEnvSecrets(text, mask);
        any |= markHomePaths(text, mask);
        any |= markKnownValues(text, mask);
        any |= TerminalPrivateText.mark(text, mask, sKnownHosts, sKnownUsernames);
        return any;
    }

    private static boolean markTokensAndStructured(String text, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        int i = 0;
        while (i < len) {
            if (isTokenSep(text.charAt(i))) {
                i++;
                continue;
            }
            int start = i;
            while (i < len && !isTokenSep(text.charAt(i))) i++;
            int end = i;
            String token = text.substring(start, end);

            // Skip full URLs in token checks so URL query params are masked selectively.
            if (hasUrlScheme(token)) continue;

            // 1. JWT (`eyJ….eyJ….…`).
            if (isJwt(token)) {
                markRange(mask, start + 3, end);
                any = true;
                continue;
            }

            // 2. Known-prefix keys & AWS key IDs.
            int keepPrefix = matchKeyPrefixLength(token);
            if (keepPrefix > 0) {
                markRange(mask, start + keepPrefix, end);
                any = true;
                continue;
            }

            // 3. Email address (`local@domain.tld`).
            if (markEmailToken(token, start, mask)) {
                any = true;
                continue;
            }

            // 4. Non-loopback IPv4.
            if (isNonLoopbackIpv4(token)) {
                for (int idx = start; idx < end; idx++) {
                    if (text.charAt(idx) != '.') mask[idx] = true;
                }
                any = true;
                continue;
            }

            // 5. High-entropy random token (same rules as `mask.ts` / `secretLike.ts`).
            if (looksLikeRandomSecret(token)) {
                markRange(mask, start, end);
                any = true;
            }
        }

        // Scan IPv6 candidates separately because `:` is a token separator above.
        any |= markIpv6Addresses(text, mask);
        return any;
    }

    private static boolean markIpv6Addresses(String text, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        int i = 0;
        while (i < len) {
            if (!isIpv6Char(text.charAt(i))) {
                i++;
                continue;
            }
            int start = i;
            boolean hasColon = false;
            while (i < len && isIpv6Char(text.charAt(i))) {
                if (text.charAt(i) == ':') hasColon = true;
                i++;
            }
            // Optional `%zone` suffix (e.g. `fe80::1%en0`).
            int end = i;
            if (end < len && text.charAt(end) == '%') {
                int z = end + 1;
                while (z < len && isZoneChar(text.charAt(z))) z++;
                if (z > end + 1) end = z;
            }
            if (!hasColon || end - start < 3) continue;
            // Trim leading/trailing dots that are sentence punctuation, not IPv6.
            int s = start;
            int e = end;
            while (s < e && text.charAt(s) == '.') s++;
            while (e > s && text.charAt(e - 1) == '.') e--;
            if (e - s < 3) continue;
            if (isNonLoopbackIpv6(text, s, e)) {
                for (int idx = s; idx < e; idx++) {
                    char ch = text.charAt(idx);
                    if (ch != ':' && ch != '.') mask[idx] = true;
                }
                any = true;
            }
        }
        return any;
    }

    private static boolean isNonLoopbackIpv6(String text, int start, int end) {
        int zone = -1;
        for (int i = start; i < end; i++) {
            if (text.charAt(i) == '%') {
                zone = i;
                break;
            }
        }
        int addrEnd = zone >= 0 ? zone : end;
        if (addrEnd - start < 3) return false;
        String sub = text.substring(start, addrEnd);
        if (sub.equals("::") || sub.equals("::1")
            || sub.equalsIgnoreCase("::ffff:127.0.0.1")
            || sub.equalsIgnoreCase("::ffff:7f00:1")) {
            return false;
        }

        int dc = sub.indexOf("::");
        boolean compressed = dc >= 0;
        if (compressed && sub.indexOf("::", dc + 2) >= 0) return false;

        String left = compressed ? sub.substring(0, dc) : sub;
        String right = compressed ? sub.substring(dc + 2) : "";
        String[] leftParts = left.isEmpty() ? new String[0] : left.split(":", -1);
        String[] rightParts = right.isEmpty() ? new String[0] : right.split(":", -1);

        int leftCount = leftParts.length;
        int rightCount = rightParts.length;
        boolean ipv4Tail = false;
        if (compressed && rightCount > 0 && rightParts[rightCount - 1].indexOf('.') >= 0) {
            if (!isIpv4Syntax(rightParts[rightCount - 1])) return false;
            ipv4Tail = true;
            rightCount--;
        } else if (!compressed && leftCount > 0 && leftParts[leftCount - 1].indexOf('.') >= 0) {
            if (!isIpv4Syntax(leftParts[leftCount - 1])) return false;
            ipv4Tail = true;
            leftCount--;
        }

        int hexGroups = leftCount + rightCount;
        if (hexGroups == 0 && !ipv4Tail) return false;
        boolean allZero = true;
        boolean allZeroExceptLastOne = true;
        int idx = 0;
        for (int p = 0; p < leftCount; p++, idx++) {
            if (!isHexGroup(leftParts[p])) return false;
            boolean z = isAllZeroHex(leftParts[p]);
            if (!z) allZero = false;
            if (idx < hexGroups - 1 && !z) allZeroExceptLastOne = false;
            if (idx == hexGroups - 1 && !isOneHex(leftParts[p])) allZeroExceptLastOne = false;
        }
        for (int p = 0; p < rightCount; p++, idx++) {
            if (!isHexGroup(rightParts[p])) return false;
            boolean z = isAllZeroHex(rightParts[p]);
            if (!z) allZero = false;
            if (idx < hexGroups - 1 && !z) allZeroExceptLastOne = false;
            if (idx == hexGroups - 1 && !isOneHex(rightParts[p])) allZeroExceptLastOne = false;
        }

        int totalGroups = hexGroups + (ipv4Tail ? 2 : 0);
        if (compressed) {
            if (totalGroups > 7) return false;
        } else if (totalGroups != 8) {
            return false;
        }
        if (!ipv4Tail && allZero) return false;
        if (!ipv4Tail && totalGroups == 8 && allZeroExceptLastOne) return false;
        return true;
    }

    private static boolean markBearerTokens(String text, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        int pos = indexOfIgnoreCase(text, "Bearer", 0);
        while (pos >= 0) {
            if (isWordStart(text, pos)) {
                int p = pos + 6;
                int ws = p;
                while (p < len && Character.isWhitespace(text.charAt(p))) p++;
                if (p > ws) {
                    int tokStart = p;
                    while (p < len && isBearerChar(text.charAt(p))) p++;
                    if (p - tokStart >= 12) {
                        markRange(mask, tokStart, p);
                        any = true;
                    }
                }
            }
            pos = indexOfIgnoreCase(text, "Bearer", pos + 6);
        }
        return any;
    }

    private static boolean markSecretQueryParams(String text, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        for (int i = 0; i < len; i++) {
            char c = text.charAt(i);
            if (c != '?' && c != '&') continue;
            int nameStart = i + 1;
            int eq = nameStart;
            while (eq < len && text.charAt(eq) != '=' && text.charAt(eq) != '&' && !Character.isWhitespace(text.charAt(eq))) {
                eq++;
            }
            if (eq >= len || text.charAt(eq) != '=') continue;
            if (!matchesAnyIgnoreCase(text, nameStart, eq - nameStart, SECRET_QUERY_NAMES)) continue;
            int valStart = eq + 1;
            int valEnd = valStart;
            while (valEnd < len) {
                char vc = text.charAt(valEnd);
                if (vc == '&' || vc == '#' || Character.isWhitespace(vc) || vc == '"' || vc == '\'' || vc == ')' || vc == '>') {
                    break;
                }
                valEnd++;
            }
            if (valEnd > valStart) {
                markRange(mask, valStart, valEnd);
                any = true;
            }
        }
        return any;
    }

    private static boolean markEnvSecrets(String text, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        for (int i = 0; i < len; i++) {
            char c = text.charAt(i);
            if (c != '=' && c != ':') continue;
            int keyEnd = i;
            while (keyEnd > 0 && (text.charAt(keyEnd - 1) == ' ' || text.charAt(keyEnd - 1) == '\t')) keyEnd--;
            int keyStart = keyEnd;
            while (keyStart > 0 && isEnvKeyChar(text.charAt(keyStart - 1))) keyStart--;
            if (keyEnd - keyStart < 3) continue;
            if (!endsWithAnyIgnoreCase(text, keyStart, keyEnd, ENV_SECRET_SUFFIXES)) continue;
            int p = i + 1;
            while (p < len && (text.charAt(p) == ' ' || text.charAt(p) == '\t')) p++;
            // A quoted value runs to its closing quote, spaces included (`PASSWORD="ab cd ef"` showed whole when its
            // first word was too short: CodeRabbit review); an unquoted one to the first space or stop.
            char quote = p < len && (text.charAt(p) == '"' || text.charAt(p) == '\'') ? text.charAt(p) : 0;
            int close = quote != 0 ? text.indexOf(quote, p + 1) : -1;
            if (quote != 0) p++;
            int valStart = p;
            int valEnd;
            if (close > valStart) {
                valEnd = close;
            } else {
                while (p < len && !isEnvValueStop(text.charAt(p))) p++;
                valEnd = p;
                if (valEnd - valStart < 6) continue;
            }
            String val = text.substring(valStart, valEnd);
            if (isAllMaskChars(val)) continue;
            int keepPrefix = matchKeyPrefixLength(val);
            markRange(mask, valStart + keepPrefix, valEnd);
            any = true;
        }
        return any;
    }

    private static boolean markHomePaths(String text, boolean[] mask) {
        boolean any = false;
        any |= markHomePrefix(text, "/Users/", '/', mask);
        any |= markHomePrefix(text, "/home/", '/', mask);
        final int len = text.length();
        for (int i = 0; i + 9 < len; i++) {
            char drive = text.charAt(i);
            if (!((drive >= 'A' && drive <= 'Z') || (drive >= 'a' && drive <= 'z'))) continue;
            if (text.regionMatches(true, i + 1, ":\\Users\\", 0, 8)) {
                int userStart = i + 9;
                int userEnd = userStart;
                while (userEnd < len && !isPathStop(text.charAt(userEnd), '\\')) userEnd++;
                if (userEnd > userStart) {
                    markRange(mask, userStart, userEnd);
                    any = true;
                }
            }
        }
        return any;
    }

    private static boolean markHomePrefix(String text, String prefix, char slash, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        final int pLen = prefix.length();
        int pos = text.indexOf(prefix);
        while (pos >= 0) {
            int userStart = pos + pLen;
            int userEnd = userStart;
            while (userEnd < len && !isPathStop(text.charAt(userEnd), slash)) userEnd++;
            if (userEnd > userStart) {
                markRange(mask, userStart, userEnd);
                any = true;
            }
            pos = text.indexOf(prefix, userEnd > pos ? userEnd : pos + 1);
        }
        return any;
    }

    private static boolean markKnownValues(String text, boolean[] mask) {
        boolean any = false;
        final int len = text.length();
        for (String host : sKnownHosts) {
            if (host == null) continue;
            String needle = host.trim();
            if (needle.length() < 4 || needle.regionMatches(true, 0, "tailcat-", 0, 8)
                || needle.equalsIgnoreCase("localhost") || needle.equals("127.0.0.1")) {
                continue;
            }
            int pos = indexOfIgnoreCase(text, needle, 0);
            while (pos >= 0) {
                int end = pos + needle.length();
                if (isKnownBoundary(text, pos - 1) && isKnownBoundary(text, end)) {
                    for (int idx = pos; idx < end; idx++) {
                        if (text.charAt(idx) != '.') {
                            mask[idx] = true;
                            any = true;
                        }
                    }
                }
                pos = indexOfIgnoreCase(text, needle, end);
            }
        }
        for (String email : sKnownEmails) {
            if (email == null) continue;
            String needle = email.trim();
            if (needle.length() < 4 || needle.indexOf('@') < 1) continue;
            int pos = indexOfIgnoreCase(text, needle, 0);
            while (pos >= 0) {
                int end = pos + needle.length();
                int at = needle.indexOf('@');
                int localEnd = pos + at;
                int maskLocalStart = pos + 1;
                int maskLocalEnd = at > 1 ? localEnd - 1 : localEnd;
                markRange(mask, maskLocalStart, maskLocalEnd);
                for (int idx = localEnd + 1; idx < end; idx++) {
                    if (text.charAt(idx) != '.') mask[idx] = true;
                }
                any = true;
                pos = indexOfIgnoreCase(text, needle, end);
            }
        }
        for (String user : sKnownUsernames) {
            if (user == null) continue;
            String needle = user.trim();
            if (needle.length() < 2) continue;
            int pos = text.indexOf(needle);
            while (pos >= 0) {
                int end = pos + needle.length();
                // Mask known username right before `@` (shell prompts like `user@host`).
                if (end < len && text.charAt(end) == '@' && isKnownBoundary(text, pos - 1)) {
                    markRange(mask, pos, end);
                    any = true;
                }
                pos = text.indexOf(needle, end);
            }
        }
        return any;
    }

    /** Unicode-safe case-insensitive substring search without changing string lengths (`İ` safe). */
    private static int indexOfIgnoreCase(String haystack, String needle, int fromIndex) {
        int nLen = needle.length();
        int max = haystack.length() - nLen;
        for (int i = Math.max(0, fromIndex); i <= max; i++) {
            if (haystack.regionMatches(true, i, needle, 0, nLen)) return i;
        }
        return -1;
    }

    static int matchKeyPrefixLength(String token) {
        for (KeyPrefix kp : KEY_PREFIXES) {
            if (!token.startsWith(kp.prefix)) continue;
            int pLen = kp.prefix.length();
            int end = pLen;
            while (end < token.length()) {
                char c = token.charAt(end);
                boolean ok = isAsciiAlphaNum(c) || (kp.allowSeparators && (c == '_' || c == '-'));
                if (!ok) break;
                end++;
            }
            if (end - pLen >= kp.minBody) {
                String run = token.substring(pLen, end);
                if (hasMixedChars(run) && !(kp.rejectWords && isWordShaped(run))) {
                    return pLen;
                }
            }
        }
        if (token.length() >= 20 && (token.startsWith("AKIA") || token.startsWith("ASIA"))) {
            boolean ok = true;
            for (int i = 4; i < 20; i++) {
                char c = token.charAt(i);
                if (!((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9'))) {
                    ok = false;
                    break;
                }
            }
            if (ok) return 4;
        }
        return 0;
    }

    private static boolean looksLikeRandomSecret(String raw) {
        int end = raw.length();
        while (end > 0 && (raw.charAt(end - 1) == '.' || raw.charAt(end - 1) == '!' || raw.charAt(end - 1) == '?')) {
            end--;
        }
        String token = raw.substring(0, end);
        if (token.length() < 32 || token.contains("//") || token.charAt(0) == '/' || token.charAt(0) == '~') {
            return false;
        }
        int upper = 0;
        int lower = 0;
        int digits = 0;
        for (int i = 0; i < token.length(); i++) {
            char c = token.charAt(i);
            if (c >= 'A' && c <= 'Z') upper++;
            else if (c >= 'a' && c <= 'z') lower++;
            else if (c >= '0' && c <= '9') digits++;
            else if (c != '_' && c != '+' && c != '/' && c != '.' && c != '-') return false;
        }
        if (upper < 2 || lower < 2 || digits < 1) return false;

        boolean isPath = false;
        int segStart = 0;
        for (int i = 0; i <= token.length(); i++) {
            if (i == token.length() || token.charAt(i) == '/') {
                if (i > segStart && isWordShaped(token.substring(segStart, i))) {
                    isPath = true;
                    break;
                }
                segStart = i + 1;
            }
        }

        int longestRun = 0;
        int pStart = 0;
        for (int i = 0; i <= token.length(); i++) {
            boolean split = i == token.length() || token.charAt(i) == '.' || (isPath && token.charAt(i) == '/');
            if (split) {
                if (i > pStart) {
                    boolean hasU = false;
                    boolean hasL = false;
                    for (int k = pStart; k < i; k++) {
                        char c = token.charAt(k);
                        if (c >= 'A' && c <= 'Z') hasU = true;
                        else if (c >= 'a' && c <= 'z') hasL = true;
                    }
                    if (hasU && hasL && i - pStart > longestRun) longestRun = i - pStart;
                }
                pStart = i + 1;
            }
        }
        return longestRun >= 24 && shannonEntropy(token) >= 4.0 && !isWordShaped(token);
    }

    private static boolean isWordShaped(String token) {
        int alnum = 0;
        for (int i = 0; i < token.length(); i++) {
            if (isAsciiAlphaNum(token.charAt(i))) alnum++;
        }
        if (alnum == 0) return false;
        int inWords = 0;
        int i = 0;
        while (i < token.length()) {
            if (!isAsciiLetter(token.charAt(i))) {
                i++;
                continue;
            }
            int runStart = i;
            while (i < token.length() && isAsciiLetter(token.charAt(i))) i++;
            int wStart = runStart;
            for (int k = runStart + 1; k <= i; k++) {
                boolean split = k == i
                    || (isAsciiLower(token.charAt(k - 1)) && isAsciiUpper(token.charAt(k)))
                    || (k < i && isAsciiUpper(token.charAt(k - 1)) && isAsciiUpper(token.charAt(k))
                        && k + 1 < i && isAsciiLower(token.charAt(k + 1)));
                if (split) {
                    int wLen = k - wStart;
                    if (wLen >= 4 && isWordCased(token, wStart, k)) inWords += wLen;
                    wStart = k;
                }
            }
        }
        return inWords * 2 >= alnum;
    }

    private static boolean isWordCased(String s, int start, int end) {
        if (end <= start || !isAsciiLetter(s.charAt(start))) return false;
        boolean hasVowel = isVowel(s.charAt(start));
        int consonants = hasVowel ? 0 : 1;
        for (int i = start + 1; i < end; i++) {
            char c = s.charAt(i);
            if (!isAsciiLower(c)) return false;
            if (isVowel(c)) {
                hasVowel = true;
                consonants = 0;
            } else {
                consonants++;
                if (consonants >= 4) return false;
            }
        }
        return hasVowel;
    }

    private static double shannonEntropy(String token) {
        HashMap<Character, Integer> counts = new HashMap<>();
        int len = token.length();
        for (int i = 0; i < len; i++) {
            char c = token.charAt(i);
            Integer prev = counts.get(c);
            counts.put(c, prev == null ? 1 : prev + 1);
        }
        double bits = 0.0;
        double invLog2 = 1.0 / Math.log(2.0);
        for (int n : counts.values()) {
            double p = (double) n / len;
            bits -= p * Math.log(p) * invLog2;
        }
        return bits;
    }

    private static boolean isJwt(String token) {
        if (!token.startsWith("eyJ")) return false;
        int d1 = token.indexOf('.');
        if (d1 < 11) return false;
        int d2 = token.indexOf('.', d1 + 1);
        if (d2 < d1 + 12 || token.length() - d2 - 1 < 8) return false;
        if (token.indexOf('.', d2 + 1) >= 0) return false;
        if (!token.regionMatches(d1 + 1, "eyJ", 0, 3)) return false;
        for (int i = 0; i < token.length(); i++) {
            if (i == d1 || i == d2) continue;
            char c = token.charAt(i);
            if (!(isAsciiAlphaNum(c) || c == '_' || c == '-')) return false;
        }
        return true;
    }

    private static boolean markEmailToken(String token, int start, boolean[] mask) {
        int at = token.indexOf('@');
        if (at < 1 || at > 64 || at >= token.length() - 3) return false;
        if (token.indexOf('@', at + 1) >= 0) return false;
        for (int i = 0; i < at; i++) {
            char c = token.charAt(i);
            if (!(isAsciiAlphaNum(c) || c == '.' || c == '_' || c == '%' || c == '+' || c == '-')) return false;
        }
        int domStart = at + 1;
        int domLen = token.length() - domStart;
        if (domLen > 253) return false;
        int lastDot = token.lastIndexOf('.');
        if (lastDot <= domStart || token.length() - lastDot - 1 < 2 || token.length() - lastDot - 1 > 24) return false;
        for (int i = domStart; i < token.length(); i++) {
            char c = token.charAt(i);
            if (i > lastDot) {
                if (!isAsciiLetter(c)) return false;
            } else if (!(isAsciiAlphaNum(c) || c == '.' || c == '-')) {
                return false;
            }
        }
        // Keep first and last char of local part, mask interior + domain (matching `m•••3@•••••.•••`).
        int maskLocalStart = start + 1;
        int maskLocalEnd = at > 1 ? start + at - 1 : start + at;
        markRange(mask, maskLocalStart, maskLocalEnd);
        for (int i = start + domStart; i < start + token.length(); i++) {
            if (token.charAt(i - start) != '.') mask[i] = true;
        }
        return true;
    }

    private static boolean isNonLoopbackIpv4(String ip) {
        if (!isIpv4Syntax(ip)) return false;
        return !ip.startsWith("127.") && !ip.equals("0.0.0.0");
    }

    private static boolean isIpv4Syntax(String ip) {
        int dots = 0;
        int segStart = 0;
        int len = ip.length();
        for (int i = 0; i <= len; i++) {
            if (i == len || ip.charAt(i) == '.') {
                int segLen = i - segStart;
                if (segLen < 1 || segLen > 3) return false;
                if (segLen > 1 && ip.charAt(segStart) == '0') return false;
                int val = 0;
                for (int k = segStart; k < i; k++) {
                    char c = ip.charAt(k);
                    if (c < '0' || c > '9') return false;
                    val = val * 10 + (c - '0');
                }
                if (val > 255) return false;
                if (i < len) dots++;
                segStart = i + 1;
            }
        }
        return dots == 3;
    }

    private static void markRange(boolean[] mask, int start, int end) {
        int s = Math.max(0, start);
        int e = Math.min(mask.length, end);
        for (int i = s; i < e; i++) mask[i] = true;
    }

    private static boolean hasUrlScheme(String token) {
        int sep = token.indexOf("://");
        if (sep < 2 || sep > 20 || !isAsciiLetter(token.charAt(0))) return false;
        for (int i = 1; i < sep; i++) {
            char c = token.charAt(i);
            if (!(isAsciiAlphaNum(c) || c == '+' || c == '-' || c == '.')) return false;
        }
        return true;
    }

    private static boolean hasMixedChars(String run) {
        boolean hasDigit = false;
        boolean hasUpper = false;
        boolean hasLower = false;
        for (int i = 0; i < run.length(); i++) {
            char c = run.charAt(i);
            if (c >= '0' && c <= '9') hasDigit = true;
            else if (c >= 'A' && c <= 'Z') hasUpper = true;
            else if (c >= 'a' && c <= 'z') hasLower = true;
        }
        return hasDigit || (hasUpper && hasLower);
    }

    private static boolean matchesAnyIgnoreCase(String text, int start, int len, String[] options) {
        for (String opt : options) {
            if (opt.length() == len && text.regionMatches(true, start, opt, 0, len)) return true;
        }
        return false;
    }

    private static boolean endsWithAnyIgnoreCase(String text, int start, int end, String[] suffixes) {
        int len = end - start;
        for (String suffix : suffixes) {
            int sLen = suffix.length();
            if (len >= sLen && text.regionMatches(true, end - sLen, suffix, 0, sLen)) return true;
        }
        return false;
    }

    private static boolean isAllMaskChars(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != BULLET_W1 && c != '*') return false;
        }
        return true;
    }

    private static boolean isWordStart(String text, int index) {
        return index <= 0 || !isAsciiAlphaNum(text.charAt(index - 1));
    }

    private static boolean isKnownBoundary(String text, int index) {
        if (index < 0 || index >= text.length()) return true;
        char c = text.charAt(index);
        return !(isAsciiAlphaNum(c) || c == '_' || c == '-' || c == '.');
    }

    private static boolean isTokenSep(char c) {
        return Character.isWhitespace(c) || c == '\u0085' || c == '\ufeff'
            || c == '"' || c == '\'' || c == '`' || c == '=' || c == ':'
            || c == ',' || c == ';' || c == '(' || c == ')' || c == '['
            || c == ']' || c == '{' || c == '}' || c == '<' || c == '>'
            // A panel's border right beside a value (`│sk-ant-…│`).
            || c == '|' || TerminalPrivateText.isBoxDrawing(c);
    }

    private static boolean isBearerChar(char c) {
        return isAsciiAlphaNum(c) || c == '.' || c == '_' || c == '~' || c == '+' || c == '/' || c == '=' || c == '-';
    }

    private static boolean isEnvKeyChar(char c) {
        return isAsciiAlphaNum(c) || c == '_';
    }

    private static boolean isEnvValueStop(char c) {
        return Character.isWhitespace(c) || c == '"' || c == '\'' || c == '`'
            || c == ',' || c == ';' || c == ')' || c == '}' || c == ']';
    }

    private static boolean isPathStop(char c, char slash) {
        return c == slash || Character.isWhitespace(c) || c == '"' || c == '\'' || c == '`'
            || c == ')' || c == '}' || c == ']' || c == '>';
    }

    private static boolean isIpv6Char(char c) {
        return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F') || c == ':' || c == '.';
    }

    private static boolean isZoneChar(char c) {
        return isAsciiAlphaNum(c) || c == '_' || c == '-' || c == '.';
    }

    private static boolean isHexGroup(String g) {
        if (g.isEmpty() || g.length() > 4) return false;
        for (int i = 0; i < g.length(); i++) {
            char c = g.charAt(i);
            boolean hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
            if (!hex) return false;
        }
        return true;
    }

    private static boolean isAllZeroHex(String g) {
        for (int i = 0; i < g.length(); i++) if (g.charAt(i) != '0') return false;
        return true;
    }

    private static boolean isOneHex(String g) {
        int len = g.length();
        if (len == 0 || g.charAt(len - 1) != '1') return false;
        for (int i = 0; i < len - 1; i++) if (g.charAt(i) != '0') return false;
        return true;
    }

    private static boolean isAsciiAlphaNum(char c) {
        return isAsciiLetter(c) || (c >= '0' && c <= '9');
    }

    private static boolean isAsciiLetter(char c) {
        return isAsciiLower(c) || isAsciiUpper(c);
    }

    private static boolean isAsciiLower(char c) {
        return c >= 'a' && c <= 'z';
    }

    private static boolean isAsciiUpper(char c) {
        return c >= 'A' && c <= 'Z';
    }

    private static boolean isVowel(char c) {
        char l = c >= 'A' && c <= 'Z' ? (char) (c + 32) : c;
        return l == 'a' || l == 'e' || l == 'i' || l == 'o' || l == 'u' || l == 'y';
    }
}
