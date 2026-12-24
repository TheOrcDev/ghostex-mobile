/**
 * What an upload sent in pieces shares, whatever the computer runs: each piece goes as base64 on the stdin of one
 * command, which prints the file's length afterwards. SEE-ALSO: windowsUpload.ts and linuxUpload.ts (the commands),
 * commands.ts `uploadInPieces` (the loop).
 */

import { afterMarker } from './loginText';

/** Raw bytes per command: 4 MiB, about 5.6 MB of base64 on its stdin. */
export const UPLOAD_PIECE_BYTES = 4 * 1024 * 1024;

/** Printed right before the file's length. */
export const UPLOADED_MARKER = '__GHOSTEX_UPLOADED__';

/** The file length a piece's command reported, or null when its output has none. */
export function uploadedLength(stdout: string): number | null {
  const length = afterMarker(stdout, UPLOADED_MARKER)?.trim() ?? '';
  return /^\d+$/u.test(length) ? Number(length) : null;
}

/** `bytes` as base64, in slices so no call gets millions of arguments. */
export function base64Bytes(bytes: Uint8Array): string {
  let binary = '';
  const slice = 0x8000;
  for (let index = 0; index < bytes.length; index += slice) {
    binary += String.fromCharCode(...bytes.subarray(index, index + slice));
  }
  return btoa(binary);
}

/** How long one piece may take: a minute, plus its base64 at 32 KB/s. */
export function pieceTimeoutMs(pieceBytes: number): number {
  return 60_000 + Math.ceil((pieceBytes * 4) / 3 / 32);
}
