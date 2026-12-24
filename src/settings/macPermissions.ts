/**
 * What macOS lets Ghostex do on a Mac, read from the phone (`/api/macPermissions`, op `status`): the list of the
 * Mac's Settings > macOS Permissions, to look at only.
 *
 * CDXC:MacPermissions 2026-12-24 DECISION: The user picked the page's design on the design page (Q2563 to Q2567), which
 * said "the phone shows the same list for each Mac, read-only": macOS takes a permission only at the Mac itself.
 * CDXC:MacPermissions 2026-12-24 WHY: Only a Mac whose Ghostex sends the `macPermissions` capability is asked. Windows,
 * Linux and older computers stay off the page quietly, and with none left Settings does not list it.
 * SEE-ALSO: server/src/mac_permissions.rs and packages/gx-protocol/src/mac_permissions.rs in the Ghostex repo.
 */

import { useEffect, useMemo } from 'react';
import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MacPermissionGroup, MacPermissionId } from '../copy/macPermissions';
import { isDemoMachine } from '../demo/identity';
import type { MachineConnectionTarget } from '../machines/credentials';
import { isMachineEnabled, machineNameById, useMachinesStore, type MachineRecord } from '../machines/store';
import {
  parseMacPermissions,
  type MacPermissionRow,
  type MacPermissionState,
} from './macPermissionRows';

export type { MacPermissionGroup, MacPermissionId, MacPermissionRow, MacPermissionState };

const READ_TIMEOUT_MS = 12_000;
/** How long a computer's answer to the probe is trusted before Settings asks again. */
const PROBE_FRESH_MS = 2 * 60_000;
const CAPABILITY = 'macPermissions';

export type MacPermissionsReading =
  | { kind: 'rows'; rows: MacPermissionRow[] }
  /** The Mac's app has not read them yet. */
  | { kind: 'notRead' }
  /** Not a Mac, or its Ghostex predates the list. */
  | { kind: 'none' }
  | { kind: 'failed'; message: string };

export async function readMacPermissions(machine: MachineConnectionTarget): Promise<MacPermissionsReading> {
  const unreachable = `Couldn't reach Ghostex on ${machineNameById(machine.id)}. Try again in a moment.`;
  try {
    const link = chatMachineLink(machine);
    const route = await link.routeOrRepair();
    if (route === 'legacy') return { kind: 'none' };
    if (route !== 'socket') return { kind: 'failed', message: unreachable };
    if (link.capabilities()?.includes(CAPABILITY) !== true) return { kind: 'none' };
    const answer = await link.rpc('macPermissions', { op: 'status' }, READ_TIMEOUT_MS);
    if (answer.error !== null) return { kind: 'failed', message: answer.error.message };
    return parseMacPermissions(answer.result);
  } catch {
    return { kind: 'failed', message: unreachable };
  }
}

type ProbeState = {
  /** Per computer: whether it is a Mac with a list, and when it was asked. */
  probes: Record<string, { isMac: boolean; at: number }>;
  pickedId: string | null;
  pick: (machineId: string) => void;
};

const useMacProbe = create<ProbeState>((set) => ({
  probes: {},
  pickedId: null,
  pick: (machineId) => set({ pickedId: machineId }),
}));

const probing = new Set<string>();

function usableMachines(all: MachineRecord[]): MachineRecord[] {
  return all.filter((entry) => isMachineEnabled(entry) && !isDemoMachine(entry));
}

/** A computer that can't be reached keeps its last answer. */
export function noteMacPermissionsReading(machineId: string, reading: MacPermissionsReading): void {
  if (reading.kind === 'failed') return;
  useMacProbe.setState((state) => ({
    probes: { ...state.probes, [machineId]: { isMac: reading.kind !== 'none', at: Date.now() } },
  }));
}

function probeMacs(machines: MachineRecord[]): void {
  const now = Date.now();
  for (const machine of usableMachines(machines)) {
    const known = useMacProbe.getState().probes[machine.id];
    if (probing.has(machine.id) || (known !== undefined && now - known.at < PROBE_FRESH_MS)) continue;
    probing.add(machine.id);
    void readMacPermissions(machine)
      .then((reading) => noteMacPermissionsReading(machine.id, reading))
      .finally(() => probing.delete(machine.id));
  }
}

/** Whether Settings lists macOS Permissions: some connected computer is a Mac with a list. */
export function useMacPermissionsListed(): boolean {
  const all = useMachinesStore((state) => state.machines);
  const probes = useMacProbe((state) => state.probes);
  useEffect(() => {
    probeMacs(all);
  }, [all]);
  return usableMachines(all).some((machine) => probes[machine.id]?.isMac === true);
}

/** The Macs the page offers, and the one it shows: the picked one, else the selected computer, else the first. */
export function useMacPermissionsComputer(): {
  machine: MachineRecord | null;
  machines: MachineRecord[];
  pick: (machineId: string) => void;
} {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const probes = useMacProbe((state) => state.probes);
  const pickedId = useMacProbe((state) => state.pickedId);
  const pick = useMacProbe((state) => state.pick);
  useEffect(() => {
    probeMacs(all);
  }, [all]);
  return useMemo(() => {
    const machines = usableMachines(all).filter((entry) => probes[entry.id]?.isMac === true);
    const machine =
      machines.find((entry) => entry.id === pickedId) ??
      machines.find((entry) => entry.id === selectedId) ??
      machines[0] ??
      null;
    return { machine, machines, pick };
  }, [all, probes, pickedId, selectedId, pick]);
}
