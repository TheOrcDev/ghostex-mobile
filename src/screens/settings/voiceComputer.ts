import type { MachineRecord } from '../../machines/store';

/** A computer's short name for the section titles: "MacBook Pro". */
export function computerName(machine: MachineRecord): string {
  return machine.computerName ?? (machine.name.length > 0 ? machine.name : machine.host);
}
