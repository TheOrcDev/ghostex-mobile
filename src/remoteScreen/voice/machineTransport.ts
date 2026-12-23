/**
 * Production transport adapter connecting `FreefallTransport` to `chatMachineLink(machine)`.
 * Kept in its own file so `freefallApi.ts` and `freefallStore.ts` stay runnable under `bun test`
 * without importing React Native runtime modules.
 */

import { chatMachineLink } from '../../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { machineNameById } from '../../machines/store';
import type { FreefallTransport } from './freefallApi';

/** Wraps a paired computer's warm `chatMachineLink` as a `FreefallTransport`. */
export function createMachineFreefallTransport(
  machine: MachineConnectionTarget,
  label = machineNameById(machine.id),
): FreefallTransport {
  const link = chatMachineLink(machine);
  return {
    id: machine.id,
    label,
    gxserverLink: (options) => link.gxserverLink(options),
    rpc: (method, params, timeoutMs) => link.rpc(method, params, timeoutMs),
  };
}
