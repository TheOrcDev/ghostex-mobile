import { isMachineEnabled, type MachineRecord } from '../machines/store';
import { useInventoryStore } from './store';

/** Whether `machine` answered its last status read, so a call to it can be expected to arrive. */
export function useComputerReachable(machine: MachineRecord | null): boolean {
  return useInventoryStore((state) => {
    if (machine === null || !isMachineEnabled(machine)) return false;
    const inventory = state.inventoriesByMachineId[machine.id];
    return (
      inventory !== undefined &&
      inventory.hasLoaded &&
      !inventory.fromCache &&
      inventory.lastError === null &&
      inventory.summary !== null
    );
  });
}
