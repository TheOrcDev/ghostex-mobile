/**
 * The computer Settings changes: one for every page that saves on a computer. The button at the top of those pages
 * picks it (screens/settings/SettingsComputerButton.tsx), and a chat that sends someone to a page picks its own
 * (Dictation settings, Manage skills). It lasts until the app closes; until one is picked it is the computer selected in
 * Sessions, else the first.
 *
 * CDXC:Settings 2026-12-24 DECISION: User (phone Settings pages, Q2452), of "One small button beside the page title. Pick once and every other page follows. Pages that only change the phone don't show it.": picked "At the top of the pages that need it". It supersedes a computer picker of its own on 11 pages and three on Chat, and the 2026-11-05 card at the top of Settings › Voice (Q1275). With one computer nothing shows.
 */

import { useMemo } from 'react';
import { create } from 'zustand';

import { isDemoMachine } from '../demo/identity';
import { isMachineEnabled, useMachinesStore, type MachineRecord } from '../machines/store';

type SettingsComputerState = {
  machineId: string | null;
  /** A page has a change in flight that must end on this computer (Voice Agent): no other can be picked. */
  locked: boolean;
};

const useSettingsComputerStore = create<SettingsComputerState>(() => ({ machineId: null, locked: false }));

/** Every Settings page changes `machineId` from now on. */
export function pickSettingsComputer(machineId: string): void {
  useSettingsComputerStore.setState({ machineId });
}

/** Locks the button while a page waits for this computer to confirm a change. */
export function lockSettingsComputer(locked: boolean): void {
  useSettingsComputerStore.setState({ locked });
}

export function useSettingsComputerLocked(): boolean {
  return useSettingsComputerStore((state) => state.locked);
}

/** The picked computer's id; null before the first pick. */
export function useSettingsComputerPick(): string | null {
  return useSettingsComputerStore((state) => state.machineId);
}

/** Of `machines`: the picked one, else the one selected in Sessions, else the first. */
export function settingsComputerAmong(
  machines: readonly MachineRecord[],
  pickedId: string | null,
  selectedId: string | null,
): MachineRecord | null {
  return (
    machines.find((entry) => entry.id === pickedId) ??
    machines.find((entry) => entry.id === selectedId) ??
    machines[0] ??
    null
  );
}

/**
 * The computer Settings changes and the ones that can be picked. The demo computer has no settings of its own, so it
 * is left out; a page that explains itself in the demo (`demo`) gets it while it is the only one.
 */
export function useSettingsComputer(demo = false): { machine: MachineRecord | null; machines: MachineRecord[] } {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  const pickedId = useSettingsComputerPick();
  return useMemo(() => {
    const enabled = all.filter(isMachineEnabled);
    const real = enabled.filter((entry) => !isDemoMachine(entry));
    const machines = real.length === 0 && demo ? enabled : real;
    return { machine: settingsComputerAmong(machines, pickedId, selectedId), machines };
  }, [all, pickedId, selectedId, demo]);
}
