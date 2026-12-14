/**
 * The computer the Themes page asks for what only a computer has (community themes, Design a theme): the first
 * connected one by name, leaving out turned-off and demo computers.
 */

import { useMemo } from 'react';

import { isDemoMachine } from '../../demo/identity';
import { useInventoryStore } from '../../inventory/store';
import { machineDisplayLabel, useMachinesStore, type MachineRecord } from '../../machines/store';

function isMachineOnline(
  inventory: { summary: unknown; lastError: string | null; hasLoaded?: boolean; fromCache?: boolean } | undefined,
): boolean {
  return (
    inventory !== undefined &&
    inventory.hasLoaded !== false &&
    inventory.fromCache !== true &&
    inventory.summary !== null &&
    inventory.lastError === null
  );
}

export function useThemeComputer(): MachineRecord | null {
  const machines = useMachinesStore((store) => store.machines);
  const inventories = useInventoryStore((store) => store.inventoriesByMachineId);
  return useMemo<MachineRecord | null>(() => {
    const online = machines
      .filter((item) => item.disabled !== true && !isDemoMachine(item) && isMachineOnline(inventories[item.id]))
      .sort((a, b) => machineDisplayLabel(a).localeCompare(machineDisplayLabel(b)));
    return online[0] ?? null;
  }, [machines, inventories]);
}
