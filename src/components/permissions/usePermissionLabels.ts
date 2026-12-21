import { useComputerIconsStore } from '../../machines/computerIcons';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { useSyncedEntriesStore } from '../../settingsSync/syncedEntries';

/**
 * CDXC:Permissions 2026-12-12 WHY:
 * Windows and a separate WSL server can share a hostname. Use the same distinguishing detail in
 * the picker and the Skip notice, including when the notice opens right after pairing.
 */
export function usePermissionLabels() {
  const machines = useMachinesStore((state) => state.machines);
  const facts = useComputerIconsStore((state) => state.facts);
  const serverIds = useSyncedEntriesStore((state) => state.serverIdByMachine);
  return (machine: MachineRecord, picker = false, checkedId?: string, compact = false) => {
    const name = machineName(machine);
    const label = machineDisplayLabel(machine);
    const duplicate = machines.some(
      (other) =>
        other.id !== machine.id &&
        isMachineEnabled(other) &&
        (machineName(other) === name || machineDisplayLabel(other) === label),
    );
    if (!duplicate) return picker ? label : name;
    // gxserver reports WSL as Linux with a Windows system logo. A user-picked icon
    // tells us nothing about the OS. Only the ID read with the level goes on the write.
    const system = facts[machine.id];
    const platform =
      system?.platform === 'windows'
        ? 'Windows'
        : system?.platform === 'linux' && system.logo === 'windows'
          ? 'WSL'
          : null;
    // Remote uses the same system facts without exposing the address or server ID on a node.
    if (compact) return platform ? name + ' · ' + platform : name;
    const address =
      machine.transport === 'tailcat' ? machine.id : `${machine.username}@${machine.host}:${machine.port}`;
    const id = checkedId || serverIds[machine.id];
    if (platform) return [platform, name, id || address].join(' · ');
    return `${label} · ${id || address}`;
  };
}
