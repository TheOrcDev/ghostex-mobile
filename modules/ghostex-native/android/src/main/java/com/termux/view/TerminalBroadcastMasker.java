package com.termux.view;

import com.termux.terminal.TerminalBuffer;
import com.termux.terminal.TerminalRow;

import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Display-only, cell-preserving terminal line masker for Broadcast mode on Android.
 *
 * Joins wrapped visible rows (`screen.getLineWrap(row)`) before scanning so a key split across
 * rows is still caught, then writes `'•'` into a copy of each affected row's `char[]` buffer
 * without mutating `TerminalBuffer`. Keeping exact character counts keeps cursor position, text
 * selection, and TUI boxes aligned, and copying selected text copies the original unmasked value.
 *
 * CDXC:ScreenshotMode 2026-12-16 DECISION:
 * User (Q24-Q33): display only; terminal masks keep every character cell; wrapped lines are
 * joined before checking; turning Broadcast mode on redraws every terminal at once.
 */
public final class TerminalBroadcastMasker {
    private static volatile boolean sEnabled = false;
    private static volatile String[] sKnownHosts = new String[0];
    private static volatile String[] sKnownUsernames = new String[0];

    private static final String[] KEY_PREFIXES = new String[] {
        "sk-ant-", "sk-proj-", "sk-", "sk_live_", "sk_test_", "rk_live_",
        "lin_api_", "lin_oauth_", "ghp_", "gho_", "ghu_", "ghs_", "ghr_",
        "github_pat_", "glpat-", "xoxb-", "xoxp-", "xoxa-", "xoxr-", "xoxs-",
        "xapp-", "npm_", "hf_", "AIza", "gxs_", "gxo_", "gxd_"
    };

    private static final Pattern JWT_PATTERN =
        Pattern.compile("\\beyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\b");
    private static final Pattern BEARER_PATTERN =
        Pattern.compile("(?i)\\b(Bearer\\s+)([A-Za-z0-9._~+/=-]{12,})");
    private static final Pattern SECRET_QUERY_PATTERN =
        Pattern.compile("(?i)([?&](?:token|access_token|id_token|refresh_token|api[_-]?key|key|secret|client_secret|passcode|password|pwd|auth|code|sig|signature|session|jwt|bearer)=)([^&#\\s]+)");
    private static final Pattern ENV_SECRET_PATTERN =
        Pattern.compile("(?i)\\b([A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|AUTH_KEY|CLIENT_SECRET|WEBHOOK_URL|DATABASE_URL|DSN)\\s*[:=]\\s*[\"']?)([^\\s\"'`,;)}\\]]{6,})");
    private static final Pattern EMAIL_PATTERN =
        Pattern.compile("\\b([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]{1,253}\\.[A-Za-z]{2,24})\\b");
    private static final Pattern IPV4_PATTERN =
        Pattern.compile("(?<![A-Za-z0-9._-])(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})(?![A-Za-z0-9._-])");
    private static final Pattern IPV6_PATTERN =
        Pattern.compile("(?<![A-Fa-f0-9:])((?:[A-Fa-f0-9]{1,4}:){3,7}[A-Fa-f0-9]{1,4})(?![A-Fa-f0-9:])");
    private static final Pattern HOME_PATH_PATTERN =
        Pattern.compile("(?:(/Users/|/home/)([^/\\s\"'`)}\\]>]+))|(?:([A-Za-z]:\\\\Users\\\\)([^\\\\\\s\"'`)}\\]>]+))");
    private static final Pattern AWS_KEY_PATTERN =
        Pattern.compile("\\b(AKIA|ASIA)[A-Z0-9]{16}\\b");

    private TerminalBroadcastMasker() {}

    public static void configure(boolean enabled, List<String> knownHosts, List<String> knownUsernames) {
        sEnabled = enabled;
        sKnownHosts = knownHosts == null ? new String[0] : knownHosts.toArray(new String[0]);
        sKnownUsernames = knownUsernames == null ? new String[0] : knownUsernames.toArray(new String[0]);
    }

    public static boolean isEnabled() {
        return sEnabled;
    }

    /**
     * Masks all visible rows `[topRow, endRow)` in one pass, joining wrapped rows before scanning.
     * Returns an array of length `endRow - topRow` where each entry is either null (row unchanged)
     * or a `char[]` copy with secret cells replaced by `'•'`.
     */
    static char[][] maskVisibleRows(TerminalBuffer screen, int topRow, int endRow) {
        if (!sEnabled || endRow <= topRow) return null;
        final int count = endRow - topRow;
        final char[][] overrides = new char[count][];
        final TerminalRow[] rows = new TerminalRow[count];
        final int[] lengths = new int[count];

        for (int i = 0; i < count; i++) {
            TerminalRow rowObj = screen.allocateFullLineIfNecessary(screen.externalToInternalRow(topRow + i));
            rows[i] = rowObj;
            lengths[i] = rowObj.getSpaceUsed();
        }

        int i = 0;
        while (i < count) {
            int groupStart = i;
            int totalChars = lengths[i];
            while (i + 1 < count && screen.getLineWrap(topRow + i)) {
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
            boolean[] mask = new boolean[totalChars];
            if (!markSensitiveCells(text, mask)) continue;

            int offset = 0;
            for (int r = groupStart; r <= groupEnd; r++) {
                int len = lengths[r];
                boolean rowDirty = false;
                for (int c = 0; c < len; c++) {
                    if (mask[offset + c]) {
                        rowDirty = true;
                        break;
                    }
                }
                if (rowDirty) {
                    char[] copy = Arrays.copyOf(rows[r].mText, rows[r].mText.length);
                    for (int c = 0; c < len; c++) {
                        if (mask[offset + c] && !Character.isHighSurrogate(copy[c]) && !Character.isLowSurrogate(copy[c])) {
                            copy[c] = '\u2022';
                        }
                    }
                    overrides[r] = copy;
                }
                offset += len;
            }
        }
        return overrides;
    }

    private static boolean markSensitiveCells(String text, boolean[] mask) {
        boolean any = false;
        any |= markPattern(JWT_PATTERN, text, mask, 3, -1);
        any |= markGroup(BEARER_PATTERN, text, mask, 2, 0);
        any |= markGroup(SECRET_QUERY_PATTERN, text, mask, 2, 0);
        any |= markGroup(ENV_SECRET_PATTERN, text, mask, 2, 0);
        any |= markPattern(AWS_KEY_PATTERN, text, mask, 4, -1);
        any |= markKnownPrefixes(text, mask);
        any |= markEmails(text, mask);
        any |= markIpv4(text, mask);
        any |= markPattern(IPV6_PATTERN, text, mask, 0, -1);
        any |= markHomePaths(text, mask);
        any |= markKnownValues(text, mask);
        return any;
    }

    private static boolean markPattern(Pattern pattern, String text, boolean[] mask, int keepPrefix, int keepSuffix) {
        boolean any = false;
        Matcher m = pattern.matcher(text);
        while (m.find()) {
            int start = m.start() + Math.max(0, keepPrefix);
            int end = keepSuffix > 0 ? Math.max(start, m.end() - keepSuffix) : m.end();
            for (int idx = start; idx < end; idx++) {
                mask[idx] = true;
                any = true;
            }
        }
        return any;
    }

    private static boolean markGroup(Pattern pattern, String text, boolean[] mask, int group, int keepPrefix) {
        boolean any = false;
        Matcher m = pattern.matcher(text);
        while (m.find()) {
            int start = m.start(group) + Math.max(0, keepPrefix);
            int end = m.end(group);
            for (int idx = start; idx < end; idx++) {
                mask[idx] = true;
                any = true;
            }
        }
        return any;
    }

    private static boolean markKnownPrefixes(String text, boolean[] mask) {
        boolean any = false;
        int len = text.length();
        for (String prefix : KEY_PREFIXES) {
            int pLen = prefix.length();
            int pos = text.indexOf(prefix);
            while (pos >= 0) {
                int bodyStart = pos + pLen;
                int bodyEnd = bodyStart;
                while (bodyEnd < len) {
                    char c = text.charAt(bodyEnd);
                    if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-') {
                        bodyEnd++;
                    } else {
                        break;
                    }
                }
                int bodyLen = bodyEnd - bodyStart;
                int minBody = prefix.startsWith("xox") ? 10 : (prefix.equals("npm_") || prefix.equals("hf_") || prefix.equals("AIza") ? 24 : 16);
                if (bodyLen >= minBody) {
                    for (int idx = bodyStart; idx < bodyEnd; idx++) {
                        mask[idx] = true;
                        any = true;
                    }
                }
                pos = text.indexOf(prefix, bodyEnd > pos ? bodyEnd : pos + 1);
            }
        }
        return any;
    }

    private static boolean markEmails(String text, boolean[] mask) {
        boolean any = false;
        Matcher m = EMAIL_PATTERN.matcher(text);
        while (m.find()) {
            int localStart = m.start(1);
            int localEnd = m.end(1);
            int domainStart = m.start(2);
            int domainEnd = m.end(2);
            // Keep first and last char of local part, mask interior + domain (matching `m•••3@•••••.•••`).
            int maskLocalStart = localStart + 1;
            int maskLocalEnd = localEnd - localStart > 1 ? localEnd - 1 : localEnd;
            for (int idx = maskLocalStart; idx < maskLocalEnd; idx++) {
                mask[idx] = true;
                any = true;
            }
            for (int idx = domainStart; idx < domainEnd; idx++) {
                if (text.charAt(idx) != '.') {
                    mask[idx] = true;
                    any = true;
                }
            }
        }
        return any;
    }

    private static boolean markIpv4(String text, boolean[] mask) {
        boolean any = false;
        Matcher m = IPV4_PATTERN.matcher(text);
        while (m.find()) {
            String ip = m.group(1);
            if (ip == null || !isNonLoopbackIpv4(ip)) continue;
            int start = m.start(1);
            int end = m.end(1);
            for (int idx = start; idx < end; idx++) {
                if (text.charAt(idx) != '.') {
                    mask[idx] = true;
                    any = true;
                }
            }
        }
        return any;
    }

    private static boolean isNonLoopbackIpv4(String ip) {
        String[] parts = ip.split("\\.");
        if (parts.length != 4) return false;
        if ("127".equals(parts[0]) || "0.0.0.0".equals(ip)) return false;
        for (String p : parts) {
            if (p.isEmpty() || (p.length() > 1 && p.charAt(0) == '0')) return false;
            try {
                int v = Integer.parseInt(p);
                if (v < 0 || v > 255) return false;
            } catch (NumberFormatException e) {
                return false;
            }
        }
        return true;
    }

    private static boolean markHomePaths(String text, boolean[] mask) {
        boolean any = false;
        Matcher m = HOME_PATH_PATTERN.matcher(text);
        while (m.find()) {
            int group = m.group(2) != null ? 2 : 4;
            int start = m.start(group);
            int end = m.end(group);
            for (int idx = start; idx < end; idx++) {
                mask[idx] = true;
                any = true;
            }
        }
        return any;
    }

    private static boolean markKnownValues(String text, boolean[] mask) {
        boolean any = false;
        String lower = text.toLowerCase();
        for (String host : sKnownHosts) {
            if (host == null) continue;
            String needle = host.trim().toLowerCase();
            if (needle.length() < 4 || needle.startsWith("tailcat-") || "localhost".equals(needle) || "127.0.0.1".equals(needle)) {
                continue;
            }
            int pos = lower.indexOf(needle);
            while (pos >= 0) {
                int end = pos + needle.length();
                if (isTokenBoundary(lower, pos - 1) && isTokenBoundary(lower, end)) {
                    for (int idx = pos; idx < end; idx++) {
                        if (text.charAt(idx) != '.') {
                            mask[idx] = true;
                            any = true;
                        }
                    }
                }
                pos = lower.indexOf(needle, end);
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
                if (end < text.length() && text.charAt(end) == '@' && isTokenBoundary(text, pos - 1)) {
                    for (int idx = pos; idx < end; idx++) {
                        mask[idx] = true;
                        any = true;
                    }
                }
                pos = text.indexOf(needle, end);
            }
        }
        return any;
    }

    private static boolean isTokenBoundary(String text, int index) {
        if (index < 0 || index >= text.length()) return true;
        char c = text.charAt(index);
        return !((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.');
    }
}
