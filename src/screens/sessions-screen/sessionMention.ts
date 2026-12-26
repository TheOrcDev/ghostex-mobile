/**
 * The text the session menu's Copy rows put on the clipboard that must match the desktop's
 * byte for byte (gx-core `clipboard.rs`, gx-protocol `session_ref.rs`).
 */

/** gx-core `MORE_DETAILS_LINE`, Copy Details' last line. */
export const MORE_DETAILS_LINE =
  'More details: run `ghostex agents` to see how to message other agents and check their status';

/**
 * gx-protocol `session_mention`, what Copy Reference copies: `[<session title>](<Global Ref>)`, the title
 * on one line with Markdown's brackets and backslashes escaped.
 */
export function sessionMentionText(title: string, globalRef: string): string {
  const label = title.split(/\s+/).filter((part) => part.length > 0).join(' ') || 'Session';
  return `[${label.replace(/[\\[\]]/g, (character) => `\\${character}`)}](${globalRef})`;
}

const SESSION_LINK_PAGE = 'https://ghostex.dev/open/session#';

/**
 * gx-protocol `session_page_url`, what Copy Link copies: the https page that opens this session in
 * Ghostex from anywhere a link can be pasted.
 */
export function sessionLinkText(globalRef: string): string {
  return `${SESSION_LINK_PAGE}${globalRef}`;
}

/** Whether `url` is a chat's link, a broken one too (`openChatLink` in src/links/chatLink.ts says so). */
export function isSessionLinkText(url: string): boolean {
  return url.startsWith(SESSION_LINK_PAGE);
}

const GLOBAL_REF = /^(S\d[a-z0-9]*):(P\d[a-z0-9]*):(G\d[a-z0-9]*)$/u;

/** The session {@link sessionLinkText}'s page opens (gx-protocol `session_link_of_page`), or null for any other address. */
export function sessionOfLinkText(url: string): { serverId: string; projectId: string; sessionId: string } | null {
  const parts = url.startsWith(SESSION_LINK_PAGE) ? GLOBAL_REF.exec(url.slice(SESSION_LINK_PAGE.length)) : null;
  return parts === null ? null : { serverId: parts[1]!, projectId: parts[2]!, sessionId: parts[3]! };
}
