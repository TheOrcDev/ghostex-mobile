/**
 * What a Machines card says (docs/2026-09-03/mobile-setup/mobile-07-machines.html):
 * which computer (name + status badge), how it is reached, and what is wrong,
 * all on one line each. Pure functions so the card component only renders.
 */

import { maskUserAtHost, maskUsername } from '../../broadcast/mask';
import { MachinesCopy } from '../../copy/machines';
import { DemoCopy } from '../../demo/copy';
import { isDemoMachine } from '../../demo/identity';
import type { MachineInventory } from '../../inventory/store';
import { isMachineEnabled, machineDisplayLabel, machineTransportLabel, type MachineRecord } from '../../machines/store';
import { SetupPalette } from '../../theme/palette';

export type MachineCardStatus = 'connected' | 'failed' | 'hidden' | 'notConnected';

/**
 * Hidden wins over everything (a hidden machine is never connected to, so its
 * inventory is stale at best); then the inventory decides.
 */
export function machineCardStatus(machine: MachineRecord, inventory: MachineInventory | undefined): MachineCardStatus {
  if (!isMachineEnabled(machine)) return 'hidden';
  if (inventory === undefined || !inventory.hasLoaded) return 'notConnected';
  if (inventory.lastError !== null) return 'failed';
  if (inventory.fromCache) return 'notConnected';
  if (inventory.summary !== null) return 'connected';
  return 'notConnected';
}

export const MACHINE_STATUS_BADGE_LABEL: Record<MachineCardStatus, string> = {
  connected: MachinesCopy.badge.connected,
  failed: MachinesCopy.badge.failed,
  hidden: MachinesCopy.badge.hidden,
  notConnected: MachinesCopy.badge.notConnected,
};

/** Badge and icon tint per status (`.badge.ok/.err` and `.mi.ok/.err/.dim`). */
export const MACHINE_STATUS_COLOR: Record<MachineCardStatus, string> = {
  connected: SetupPalette.OK,
  failed: SetupPalette.ERROR,
  hidden: SetupPalette.DIM,
  notConnected: SetupPalette.DIM,
};

/** "Sep 3" in the phone's locale; the year only once it differs from today's. */
export function formatPairedDate(iso: string, now: Date): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** The card's name: the saved name, or the transport-tagged label when unnamed. */
export function machineCardTitle(machine: MachineRecord): string {
  return machine.name.length > 0 ? machine.name : machineDisplayLabel(machine);
}

/**
 * "Easy Connect · madda · paired Sep 3" or "Tailscale · madda@100.101.4.20 ·
 * no route to host". The trailing part is the sanitized failure reason when
 * the connection failed; a healthy or hidden machine has none. `maskError` is the screen's
 * Broadcast-mode mask for that reason (the WASM detector, `useWasmMaskedTexts`).
 */
export function machineCardDetail(
  machine: MachineRecord,
  status: MachineCardStatus,
  inventory: MachineInventory | undefined,
  now: Date,
  broadcastMode = false,
  maskError: (text: string) => string = (text) => text,
): string {
  const parts: string[] = [machineTransportLabel(machine)];
  if (isDemoMachine(machine)) {
    parts.push(DemoCopy.cardDetail);
  } else if (machine.transport === 'tailcat') {
    parts.push(broadcastMode ? maskUsername(machine.username) : machine.username);
    if (machine.pairedAt !== undefined) {
      parts.push(MachinesCopy.detail.paired(formatPairedDate(machine.pairedAt, now)));
    }
  } else if (broadcastMode) {
    parts.push(maskUserAtHost(machine.username, machine.host, machine.port));
  } else {
    const portSuffix = machine.port === 22 ? '' : `:${machine.port}`;
    parts.push(`${machine.username}@${machine.host}${portSuffix}`);
  }
  // A hidden computer says so in its badge only.
  if (status === 'failed' && inventory?.lastError) {
    const reason = broadcastMode ? maskError(inventory.lastError) : inventory.lastError;
    if (reason.length > 0) parts.push(reason);
  }
  return parts.join(' · ');
}
