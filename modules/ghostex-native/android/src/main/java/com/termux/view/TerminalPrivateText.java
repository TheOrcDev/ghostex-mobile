package com.termux.view;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * The terminal rules {@link TerminalBroadcastMasker} adds to its token checks: private values that sit inside a longer
 * run of text, or that only their name gives away.
 *
 * CDXC:ScreenshotMode 2026-12-22 WHY: the masker compared whole tokens only, so with Broadcast mode on an Android
 * terminal still drew `https://ghp_…@github.com`, `postgres://app:password@db`, `{"password": "…"}`, `--password …`,
 * `deploy@10.0.0.5`, `10.0.0.5/24`, `http://10.0.0.5/` and a key inside a box border. The desktop's detector hides them
 * all, and native code cannot be corrected over the air. Rules follow src/broadcast/screenSpans.ts (the desktop's
 * `detect.rs`); where a terminal line is ambiguous this one hides more, never less.
 * SEE-ALSO: src/broadcast/screenSpans.ts.
 */
final class TerminalPrivateText {
    private TerminalPrivateText() {}

    private static final Set<String> SECRET_PARTS = new HashSet<>(Arrays.asList(
        "password", "passwd", "pwd", "passphrase", "secret", "token", "apikey", "credential", "credentials", "auth",
        "dsn", "cookie", "pat", "accesstoken", "refreshtoken"));
    private static final String[] SECRET_SUFFIXES = {"password", "passwd", "passphrase", "secret", "token"};
    private static final Set<String> KEY_OWNERS = new HashSet<>(Arrays.asList(
        "api", "access", "private", "secret", "client", "signing", "encryption", "master", "license", "openai",
        "anthropic"));
    /** Values that say nothing: types, booleans and stand-ins. */
    private static final Set<String> PLACEHOLDERS = new HashSet<>(Arrays.asList(
        "true", "false", "null", "nil", "none", "undefined", "string", "str", "number", "boolean", "bool", "int",
        "required", "optional", "hidden", "redacted", "xxx", "xxxx", "changeme"));
    /** Words after a flag in help text and sentences (`--token VALUE`, `use --token with SSO`), not its value. */
    private static final Set<String> FLAG_WORDS = new HashSet<>(Arrays.asList(
        "arg", "args", "argument", "value", "val", "string", "str", "text", "file", "path", "name", "id", "data",
        "and", "or", "nor", "with", "without", "plus", "not", "but", "then", "instead", "too", "also", "so", "for",
        "from", "via", "over", "is", "the", "unless", "if", "when", "where", "while", "until", "once", "before",
        "after", "because"));

    static boolean mark(String text, boolean[] mask, String[] hosts, String[] usernames) {
        boolean any = markSignIns(text, mask);
        any |= markAddresses(text, mask);
        any |= markIpv4(text, mask);
        any |= markKeys(text, mask);
        any |= markSchemes(text, mask);
        any |= markNamedValues(text, mask);
        for (String host : hosts) any |= markWord(text, host, mask);
        for (String username : usernames) any |= markWord(text, username, mask);
        return any;
    }

    /** A link's sign-in: everything between `://` and the last `@` before the path. */
    private static boolean markSignIns(String text, boolean[] mask) {
        boolean any = false;
        for (int at = text.indexOf("://"); at >= 0; at = text.indexOf("://", at + 3)) {
            if (at == 0 || !isAlnum(text.charAt(at - 1))) continue;
            int from = at + 3;
            int sign = -1;
            for (int i = from; i < text.length(); i++) {
                char c = text.charAt(i);
                if (Character.isWhitespace(c) || "/?#\"'`<>|".indexOf(c) >= 0 || isBoxDrawing(c)) break;
                if (c == '@') sign = i;
            }
            if (sign > from) any |= fill(mask, from, sign);
        }
        return any;
    }

    /** `name@host`, `name@10.0.0.5`, `name@mail.example`, wherever it starts. `git@…` and `package@1.2.3` stay. */
    private static boolean markAddresses(String text, boolean[] mask) {
        boolean any = false;
        for (int at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
            // A link's sign-in is hidden already; its host stays readable.
            if (at > 0 && mask[at - 1]) continue;
            int start = at;
            while (start > 0 && (isAlnum(text.charAt(start - 1)) || "._%+-".indexOf(text.charAt(start - 1)) >= 0)) start--;
            if (start == at || text.charAt(start) == '.' || text.substring(start, at).equals("git")) continue;
            int end = at + 1;
            while (end < text.length() && (isAlnum(text.charAt(end)) || ".-".indexOf(text.charAt(end)) >= 0)) end++;
            while (end > at + 1 && ".-".indexOf(text.charAt(end - 1)) >= 0) end--;
            if (end == at + 1 || !isAlnum(text.charAt(at + 1))) continue;
            int dots = 0;
            boolean numeric = true;
            for (int i = at + 1; i < end; i++) {
                char c = text.charAt(i);
                if (c == '.') dots++;
                else if (!isDigit(c)) numeric = false;
            }
            if (numeric && dots != 3) continue;
            any |= fill(mask, start, end);
        }
        return any;
    }

    /** An IPv4 address anywhere, also before a port, a prefix length or a path; loopback stays. */
    private static boolean markIpv4(String text, boolean[] mask) {
        boolean any = false;
        int i = 0;
        while (i < text.length()) {
            if (!isDigit(text.charAt(i)) || (i > 0 && (isAlnum(text.charAt(i - 1)) || text.charAt(i - 1) == '.'))) {
                i++;
                continue;
            }
            int end = ipv4End(text, i);
            if (end < 0) {
                i++;
                continue;
            }
            String address = text.substring(i, end);
            if (!address.startsWith("127.") && !address.equals("0.0.0.0")) any |= fill(mask, i, end);
            i = end;
        }
        return any;
    }

    private static int ipv4End(String text, int from) {
        int at = from;
        for (int part = 0; part < 4; part++) {
            int value = 0;
            int digits = 0;
            while (at < text.length() && isDigit(text.charAt(at)) && digits < 4) {
                value = value * 10 + text.charAt(at) - '0';
                digits++;
                at++;
            }
            if (digits < 1 || digits > 3 || value > 255) return -1;
            if (part < 3) {
                if (at >= text.length() || text.charAt(at) != '.') return -1;
                at++;
            }
        }
        if (at < text.length() && isAlnum(text.charAt(at))) return -1;
        boolean more = at + 1 < text.length() && text.charAt(at) == '.' && isDigit(text.charAt(at + 1));
        return more ? -1 : at;
    }

    /** A key with a known prefix, a JWT or a random token at any word start, whatever punctuation is around it. */
    private static boolean markKeys(String text, boolean[] mask) {
        boolean any = false;
        int i = 0;
        while (i < text.length()) {
            if (!isAlnum(text.charAt(i))) {
                i++;
                continue;
            }
            int end = i;
            while (end < text.length() && (isAlnum(text.charAt(end)) || "_-".indexOf(text.charAt(end)) >= 0)) end++;
            String run = text.substring(i, end);
            int keep = TerminalBroadcastMasker.matchKeyPrefixLength(run);
            if (keep > 0) {
                any |= fill(mask, i + keep, end);
            } else if (run.startsWith("eyJ") && run.length() >= 10) {
                int jwtEnd = end;
                int dots = 0;
                while (jwtEnd < text.length()
                    && (isAlnum(text.charAt(jwtEnd)) || "_-.".indexOf(text.charAt(jwtEnd)) >= 0)) {
                    if (text.charAt(jwtEnd) == '.') dots++;
                    jwtEnd++;
                }
                if (dots >= 2) {
                    any |= fill(mask, i + 3, jwtEnd);
                    end = jwtEnd;
                }
            }
            i = end;
        }
        return any;
    }

    /** `Authorization: <scheme> <credential>`, and `Bearer`/`Basic`/`token` before something that reads as one. */
    private static boolean markSchemes(String text, boolean[] mask) {
        String lower = text.toLowerCase(Locale.ROOT);
        // A few letters change length in lower case, which would move every offset after them.
        if (lower.length() != text.length()) lower = text;
        boolean any = false;
        int header = lower.indexOf("authorization");
        for (String scheme : new String[] {"bearer", "basic", "token"}) {
            for (int at = lower.indexOf(scheme); at >= 0; at = lower.indexOf(scheme, at + scheme.length())) {
                if (at > 0 && isAlnum(text.charAt(at - 1))) continue;
                int from = at + scheme.length();
                int spaces = from;
                while (from < text.length() && " \t".indexOf(text.charAt(from)) >= 0) from++;
                if (from == spaces) continue;
                if (from < text.length() && "\"'".indexOf(text.charAt(from)) >= 0) from++;
                int end = from;
                boolean digit = false;
                while (end < text.length() && (isAlnum(text.charAt(end)) || "-_.~/+=".indexOf(text.charAt(end)) >= 0)) {
                    digit |= isDigit(text.charAt(end));
                    end++;
                }
                while (end > from && text.charAt(end - 1) == '.') end--;
                boolean inHeader = header >= 0 && header < at;
                int least = inHeader ? 3 : scheme.equals("token") ? 12 : 6;
                if (end - from >= least && (inHeader || digit)) any |= fill(mask, from, end);
            }
        }
        return any;
    }

    /** `name=value`, `"name": "value"`, `--name value` and `--name=value` whose name says the value is a secret. */
    private static boolean markNamedValues(String text, boolean[] mask) {
        boolean any = false;
        final int length = text.length();
        int i = 0;
        while (i < length) {
            char c = text.charAt(i);
            if (!(isAlpha(c) || c == '_') || (i > 0 && (isAlnum(text.charAt(i - 1)) || text.charAt(i - 1) == '_'))) {
                i++;
                continue;
            }
            int start = i;
            while (i < length && (isAlnum(text.charAt(i)) || "_-.".indexOf(text.charAt(i)) >= 0)) i++;
            int nameEnd = i;
            while (nameEnd > start && ".-".indexOf(text.charAt(nameEnd - 1)) >= 0) nameEnd--;
            if (nameEnd == start || nameEnd - start > 64) continue;
            boolean flag = start >= 2 && text.startsWith("--", start - 2);
            List<String> parts = nameParts(text, start, nameEnd);
            boolean endsSecret = secretEnd(parts, text, start, nameEnd);
            if (flag ? !endsSecret : !secretAnywhere(parts, text, start, nameEnd)) continue;

            int at = nameEnd;
            if (at < length && "\"'`".indexOf(text.charAt(at)) >= 0) at++;
            int afterName = at;
            at = skipSpaces(text, at);
            boolean spaced = false;
            if (at < length && (text.charAt(at) == '=' || text.charAt(at) == ':')) {
                // `==` compares and `::` is a path in code.
                if (at + 1 < length && text.charAt(at + 1) == text.charAt(at)) continue;
                at = skipSpaces(text, at + 1);
            } else if (flag && at > afterName) {
                spaced = true;
                if (text.startsWith("--", at)) continue;
            } else {
                continue;
            }
            if (at >= length) continue;

            char quote = "\"'`".indexOf(text.charAt(at)) >= 0 ? text.charAt(at) : 0;
            int from = quote != 0 ? at + 1 : at;
            int end = quote != 0 ? closingQuote(text, from, quote) : -1;
            boolean whole = end >= 0;
            if (!whole) {
                end = from;
                while (end < length && !endsValue(text.charAt(end), flag)) end++;
                while (end > from && ".,:!?".indexOf(text.charAt(end - 1)) >= 0) end--;
            }
            String value = text.substring(from, end);
            if (!isSecretValue(value, whole || flag)) continue;
            boolean number = isAllDigits(value);
            if (number && !endsSecret) continue;
            if (spaced && quote == 0 && isFlagWord(value, parts)) continue;
            any |= fill(mask, from, end);
            i = Math.max(i, end);
        }
        return any;
    }

    private static int closingQuote(String text, int from, char quote) {
        for (int i = from; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '\\' && quote == '"') i++;
            else if (c == quote) return i;
        }
        return -1;
    }

    private static boolean endsValue(char c, boolean flag) {
        if (Character.isWhitespace(c) || c == '|' || c == ';' || isBoxDrawing(c)) return true;
        return flag ? "&<>()]".indexOf(c) >= 0 : ",})]\"'`>".indexOf(c) >= 0;
    }

    private static boolean isSecretValue(String value, boolean whole) {
        String text = value.trim();
        if (text.length() < 3) return false;
        char first = text.charAt(0);
        if (first == '<' || first == '{' || first == '\u2022' || first == '$' && isVariable(text)) return false;
        if (first == '%' && text.endsWith("%")) return false;
        // Code, not a value: `token: getToken(…)`, `(password: string)`.
        if (!whole && ("*[(&|!".indexOf(first) >= 0 || text.indexOf('(') > 0)) return false;
        if (text.startsWith("process.env") || text.startsWith("os.environ") || text.startsWith("env.")
            || text.startsWith("self.") || text.startsWith("this.")) {
            return false;
        }
        boolean onlyStars = true;
        for (int i = 0; i < text.length(); i++) if (text.charAt(i) != '*' && text.charAt(i) != '\u2022') onlyStars = false;
        return !onlyStars && !PLACEHOLDERS.contains(text.toLowerCase(Locale.ROOT));
    }

    /** `$NAME`, `${NAME}`, `$(command)` and a path after one. `$ecret!23` is a value. */
    private static boolean isVariable(String text) {
        if (text.length() > 1 && (text.charAt(1) == '(' || text.charAt(1) == '{')) return true;
        int end = 1;
        while (end < text.length() && (isAlnum(text.charAt(end)) || text.charAt(end) == '_')) end++;
        return end > 1 && (end == text.length() || text.charAt(end) == '/');
    }

    /** What a flag's next word is in help text (`--token TOKEN`, `--password arg`) or a sentence (`--token with …`). */
    private static boolean isFlagWord(String value, List<String> flagParts) {
        String bare = value;
        while (!bare.isEmpty() && "[]<>()".indexOf(bare.charAt(0)) >= 0) bare = bare.substring(1);
        if (FLAG_WORDS.contains(bare)) return true;
        for (int i = 0; i < bare.length(); i++) {
            char c = bare.charAt(i);
            if (!(c >= 'A' && c <= 'Z') && c != '_' && c != '-') return false;
        }
        for (String part : nameParts(bare, 0, bare.length())) {
            if (flagParts.contains(part) || SECRET_PARTS.contains(part) || FLAG_WORDS.contains(part) || part.equals("key")) {
                return true;
            }
        }
        return false;
    }

    private static boolean secretEnd(List<String> parts, String text, int start, int end) {
        if (parts.isEmpty()) return false;
        String last = parts.get(parts.size() - 1);
        if (parts.size() > 1 && isKeyPair(parts.get(parts.size() - 2), last)) return true;
        return isSecretPart(last, isUpper(text, start, end));
    }

    private static boolean secretAnywhere(List<String> parts, String text, int start, int end) {
        boolean upper = isUpper(text, start, end);
        for (int i = 0; i < parts.size(); i++) {
            if (isSecretPart(parts.get(i), upper) || (i > 0 && isKeyPair(parts.get(i - 1), parts.get(i)))) return true;
        }
        return false;
    }

    private static boolean isSecretPart(String part, boolean upper) {
        if (SECRET_PARTS.contains(part)) return true;
        for (String suffix : SECRET_SUFFIXES) if (part.length() > suffix.length() && part.endsWith(suffix)) return true;
        return upper && part.length() > 3 && part.endsWith("key");
    }

    private static boolean isKeyPair(String before, String last) {
        return (last.equals("key") || last.equals("keys")) && KEY_OWNERS.contains(before);
    }

    private static boolean isUpper(String text, int start, int end) {
        for (int i = start; i < end; i++) if (text.charAt(i) >= 'a' && text.charAt(i) <= 'z') return false;
        return true;
    }

    /** `dbPassword`, `DB_PASSWORD` and `db-password` are all `db`, `password`. */
    private static List<String> nameParts(String text, int start, int end) {
        List<String> parts = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean previousLower = false;
        for (int i = start; i < end; i++) {
            char c = text.charAt(i);
            boolean separator = c == '_' || c == '-' || c == '.';
            boolean upper = c >= 'A' && c <= 'Z';
            if ((separator || (upper && previousLower)) && current.length() > 0) {
                parts.add(current.toString());
                current.setLength(0);
            }
            previousLower = !separator && !upper;
            if (!separator) current.append(upper ? (char) (c + 32) : c);
        }
        if (current.length() > 0) parts.add(current.toString());
        return parts;
    }

    /** A saved host or user name wherever it stands as a word of its own, not only in `user@host`. */
    private static boolean markWord(String text, String value, boolean[] mask) {
        String needle = value == null ? "" : value.trim();
        if (needle.length() < 3 || needle.regionMatches(true, 0, "tailcat-", 0, 8)
            || needle.equalsIgnoreCase("localhost") || needle.equals("127.0.0.1")) {
            return false;
        }
        boolean any = false;
        for (int at = 0; at + needle.length() <= text.length(); at++) {
            if (!text.regionMatches(true, at, needle, 0, needle.length())) continue;
            int end = at + needle.length();
            if ((at > 0 && isWord(text.charAt(at - 1))) || (end < text.length() && isWord(text.charAt(end)))) continue;
            any |= fill(mask, at, end);
        }
        return any;
    }

    private static int skipSpaces(String text, int at) {
        while (at < text.length() && (text.charAt(at) == ' ' || text.charAt(at) == '\t')) at++;
        return at;
    }

    private static boolean isAllDigits(String text) {
        for (int i = 0; i < text.length(); i++) if (!isDigit(text.charAt(i))) return false;
        return true;
    }

    private static boolean fill(boolean[] mask, int start, int end) {
        if (end <= start) return false;
        Arrays.fill(mask, start, end, true);
        return true;
    }

    static boolean isBoxDrawing(char c) {
        return c >= '\u2500' && c <= '\u259f';
    }

    private static boolean isWord(char c) {
        return c == '_' || Character.isLetterOrDigit(c);
    }

    private static boolean isDigit(char c) {
        return c >= '0' && c <= '9';
    }

    private static boolean isAlpha(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
    }

    private static boolean isAlnum(char c) {
        return isAlpha(c) || isDigit(c);
    }
}
