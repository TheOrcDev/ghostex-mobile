/** Reads a Mac's answer about its macOS permissions: only the rows and states this phone has words for. */

import type { MacPermissionGroup, MacPermissionId } from '../copy/macPermissions';

export type MacPermissionState = 'allowed' | 'notAllowed' | 'outOfDate' | 'needsRestart' | 'unknown';

export type MacPermissionRow = { id: MacPermissionId; state: MacPermissionState };

const GROUPS: Readonly<Record<MacPermissionId, MacPermissionGroup>> = {
  screenshots: 'screen',
  remoteScreen: 'screen',
  computerUse: 'screen',
  spaceo: 'screen',
  freefall: 'screen',
  microphone: 'voice',
  notifications: 'voice',
  folders: 'files',
  startWithMac: 'files',
};

export const MAC_PERMISSION_GROUPS: readonly MacPermissionGroup[] = ['screen', 'voice', 'files'];

const STATES: readonly MacPermissionState[] = ['allowed', 'notAllowed', 'outOfDate', 'needsRestart'];

export function macPermissionGroup(id: MacPermissionId): MacPermissionGroup {
  return GROUPS[id];
}

/** The word a row shows: a missing permission nobody needs reads Optional, as on the Mac. */
export function macPermissionWord(row: MacPermissionRow): MacPermissionState | 'optional' {
  return row.id === 'folders' && row.state === 'notAllowed' ? 'optional' : row.state;
}

export function parseMacPermissions(
  answer: unknown,
): { kind: 'rows'; rows: MacPermissionRow[] } | { kind: 'notRead' } | { kind: 'none' } {
  const result = (answer ?? {}) as { isMac?: unknown; permissions?: { rows?: unknown } | null };
  if (result.isMac !== true) return { kind: 'none' };
  const sent = result.permissions?.rows;
  if (!Array.isArray(sent)) return { kind: 'notRead' };
  const rows = sent.flatMap((entry: unknown): MacPermissionRow[] => {
    const { id, state } = (entry ?? {}) as { id?: unknown; state?: unknown };
    if (typeof id !== 'string' || !Object.hasOwn(GROUPS, id)) return [];
    return [{ id: id as MacPermissionId, state: STATES.find((known) => known === state) ?? 'unknown' }];
  });
  return rows.length === 0 ? { kind: 'notRead' } : { kind: 'rows', rows };
}
