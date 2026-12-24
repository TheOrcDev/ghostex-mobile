/**
 * Whether a computer's coordinators can start work on "Any free computer" (`auto` in a thread rule, since 23 December
 * 2026). It came with `/api/listComputerStates`, so a computer that knows the one knows the other; an older one has no
 * such choice, and a rule set to it there would have no computer.
 */
import { useEffect, useState } from 'react';

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from './credentials';

const TIMEOUT_MS = 10_000;

/** Computers that answered, for this run of the app. */
const answered = new Map<string, boolean>();

export function useKnowsAnyFreeComputer(machine: MachineConnectionTarget, active: boolean): boolean {
  const [knows, setKnows] = useState(() => answered.get(machine.id) === true);
  useEffect(() => {
    if (!active || answered.get(machine.id) === true) return undefined;
    let live = true;
    void chatMachineLink(machine)
      .rpc('listComputerStates', { cached: true }, TIMEOUT_MS)
      .then((answer) => {
        if (answer.error !== null) return;
        answered.set(machine.id, true);
        if (live) setKnows(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // The record's identity changes with every list refresh; its id names the computer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id, active]);
  return knows;
}
