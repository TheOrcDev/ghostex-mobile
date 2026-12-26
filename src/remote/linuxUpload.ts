/**
 * Android's uploads to a Linux computer: the file's bytes go as base64 on the stdin of a shell command, a piece at a
 * time, as they do to Windows (windowsUpload.ts).
 *
 * CDXC:RemoteMachines 2026-12-24 DECISION:
 * User (issue #1694, Q2572 "Linux: send Android files the checked way"). Android's native upload to Linux is SFTP,
 * which the computer starts through the account's login shell: any text a login file prints (`.bashrc`, `.zshenv`,
 * fish's config) lands before SFTP's first packet and the upload fails, for every file (measured with sshj 0.40 and
 * OpenSSH, 2026-12-24). This route reads only what follows its marker, checks the length after each piece, and needs
 * no native code, so it ships over the air. macOS keeps the native upload, which checks the length too
 * but still fails when that computer's login prints text. The iPhone sends its large files to both in
 * pieces of its own (posixUpload.ts), and the others natively.
 */

import { shellQuote } from '../commands/ghostexCli';
import { UPLOADED_MARKER } from './pieceUpload';

/** Runs under `sh`, whatever the account's login shell is; one line without backslashes, so fish and csh pass it on. */
function shCommand(script: string, path: string): string {
  return `sh -c ${shellQuote(script)} sh ${shellQuote(path)}`;
}

/** The command that writes one piece: the first creates (or empties) the file, private to the user; the others append. */
export function linuxUploadPieceCommand(path: string, first: boolean): string {
  const write = first ? 'umask 077; base64 -d > "$1" && chmod 600 "$1" || exit 1' : 'base64 -d >> "$1" || exit 1';
  return shCommand(`${write}; echo "${UPLOADED_MARKER}$(wc -c < "$1" | tr -d " ")"`, path);
}

/** Removes what a failed upload left behind. */
export function linuxUploadCleanupCommand(path: string): string {
  return shCommand('rm -f -- "$1"', path);
}
