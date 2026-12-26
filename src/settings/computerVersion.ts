/**
 * Whether a computer's Ghostex is new enough to have a setting. Its settings file keeps only what was changed, so a
 * missing key is either the default or a Ghostex that predates the setting; the version its gxserver answers
 * `GET /api/health` with tells the two apart.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineRecord } from '../machines/store';
import { connectionTrace, readGxserverVersion } from '../remote/connectionTrace';

function parts(version: string): number[] {
  return (version.split(/[-+ ]/u)[0] ?? '').split('.').map((part) => Number.parseInt(part, 10) || 0);
}

function atLeast(version: string, wanted: string): boolean {
  const have = parts(version);
  const need = parts(wanted);
  for (let index = 0; index < need.length; index += 1) {
    const difference = (have[index] ?? 0) - (need[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return true;
}

/** The computer's Ghostex version, asked for when this connection has not noted it yet; null when it doesn't say. */
async function computerVersion(machine: MachineRecord): Promise<string | null> {
  const noted = connectionTrace(machine.id)?.gxserverVersion ?? null;
  if (noted !== null) return noted;
  const link = await chatMachineLink(machine).gxserverLink();
  if (link !== null) await readGxserverVersion(machine.id, link.localPort);
  return connectionTrace(machine.id)?.gxserverVersion ?? null;
}

/** Tells whether the computer has the setting `key`: it is saved there, or its Ghostex is `since` or newer. */
export async function settingsKnownBy(
  machine: MachineRecord,
  saved: Record<string, unknown>,
): Promise<(key: string, since: string) => boolean> {
  const version = await computerVersion(machine).catch(() => null);
  return (key, since) => key in saved || (version !== null && atLeast(version, since));
}
