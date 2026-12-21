/**
 * Placing a file on the computer that a chat file link or a terminal `file://` hyperlink names;
 * `openComputerFile.ts` opens it.
 */

import { isAbsoluteRemotePath } from '../addProject/paths';
import { joinRemotePath, normalizeRemotePath, resolveRemoteReference } from './paths';

/**
 * The computer-side path a `file://` URL names, whatever the file is. The host part is ignored: a
 * terminal on the computer writes its own hostname there.
 */
export function remotePathFromFileUrl(url: string): { path: string; fragment?: string } | null {
  const match = /^file:\/\/[^/]*(\/[^?#]*)(?:\?[^#]*)?(?:#(.*))?$/iu.exec(url.trim());
  if (match === null) return null;
  let path: string;
  try {
    path = decodeURIComponent(match[1] ?? '');
  } catch {
    return null;
  }
  // `file:///C:/Users/…` names a Windows drive.
  if (/^\/[a-z]:\//iu.test(path)) path = path.slice(1);
  const fragment = match[2];
  return fragment !== undefined && fragment.length > 0 ? { path, fragment } : { path };
}

/**
 * A chat file reference as an absolute path on the computer (forward slashes on Windows too):
 * absolute as written, or relative to the session's project folder. Null when it cannot be placed
 * (a `~` path, or a relative one without a project folder).
 *
 * CDXC:SessionChat 2026-12-11 WHY: GitHub #1562. A `../sibling/page.html` link was joined to the
 * project as `<project>/../sibling/page.html`; its `..` is now taken off here, the way the desktop
 * resolves it. A shortened `.../docs/page.html` link stays `<project>/.../docs/page.html`, which the
 * computer reads as the one file under the project ending in `docs/page.html` (a computer from
 * before 13.1.0 still says it is not there). The rules are in the main repo,
 * packages/paths/src/chat_link.rs.
 */
export function remotePathForChatFile(path: string, projectPath: string): string | null {
  let trimmed = path.trim();
  // The core reads `file:///C:/Users/…` as `/C:/Users/…`.
  if (/^\/[a-z]:[\\/]/iu.test(trimmed)) trimmed = trimmed.slice(1);
  if (trimmed.length === 0) return null;
  if (isAbsoluteRemotePath(trimmed)) return normalizeRemotePath(trimmed);
  if (trimmed.startsWith('~') || projectPath.length === 0) return null;
  const root = normalizeRemotePath(projectPath).replace(/\/+$/u, '');
  // A Windows project's links may use `\` between names.
  const relative = /^[a-z]:\//iu.test(root) || root.startsWith('//') ? trimmed.replace(/\\/gu, '/') : trimmed;
  return resolveRemoteReference(joinRemotePath(root, '_'), relative);
}
