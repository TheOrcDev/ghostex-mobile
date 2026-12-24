/**
 * Whether each connected computer is free for agents or in use, as its own gxserver says
 * (`/api/listComputerStates`, `server/src/free_computers/`): "Free, away since 14:46", for the Devices list. The
 * words are the computer's, the same ones its own Devices page and `ghostex computers` show. Read over the warm link
 * only, every 15 seconds while Devices is on screen and the app is in front; a computer whose Ghostex predates the
 * endpoint is not asked again until the app restarts, and its card stays as it was.
 *
 * CDXC:FreeComputers 2026-12-23 DECISION:
 * User, answering "Knowing which computers are free for agents": the phone's Devices list shows the same line as the
 * computer's.
 *
 * The computer's own page shows the line too, with its readings (`facts`: processor, memory, storage, graphics card,
 * power, what runs now), as the computer's Devices page lists them.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { lookupMachineTarget } from '../analytics/recordEvent';
import { chatMachineLink } from '../chat/rust/machine-link';

export const COMPUTER_STATES_METHOD = 'listComputerStates';
const POLL_MS = 15_000;
const READ_TIMEOUT_MS = 10_000;

const unsupported = new Set<string>();

export type ComputerReading = { label: string; value: string };
export type ComputerUse = { line: string; facts: readonly ComputerReading[] };

/** What the computer says about itself in its answer, or null when it can't say. */
export function ownUse(value: unknown): ComputerUse | null {
  const computers = (value as { computers?: unknown } | null)?.computers;
  if (!Array.isArray(computers)) return null;
  const own = computers.find((row) => row?.local === true);
  if (typeof own?.state !== 'string' || typeof own.line !== 'string' || own.line.length === 0) return null;
  const facts = (Array.isArray(own.facts) ? own.facts : []).filter(
    (fact: Partial<ComputerReading> | null) => typeof fact?.label === 'string' && typeof fact.value === 'string',
  );
  return { line: own.line, facts };
}

/** Null when the computer said nothing now. */
async function readUse(machineId: string): Promise<ComputerUse | null> {
  const target = lookupMachineTarget(machineId);
  if (target === null || unsupported.has(machineId)) return null;
  const link = chatMachineLink(target);
  if ((await link.route()) !== 'socket') return null;
  // What it knows about the other computers isn't needed here, so it need not ask them.
  const answer = await link.rpc(COMPUTER_STATES_METHOD, { cached: true }, READ_TIMEOUT_MS);
  if (answer.error?.code === 'notFound') unsupported.add(machineId);
  return answer.error == null ? ownUse(answer.result) : null;
}

/** What each connected computer says while `active` (its screen focused), by machine id. */
export function useComputerUse(machineIds: readonly string[], active: boolean): Record<string, ComputerUse> {
  const [uses, setUses] = useState<Record<string, ComputerUse>>({});
  const key = machineIds.join('\n');
  useEffect(() => {
    if (!active || key.length === 0) return undefined;
    let stopped = false;
    let inFront = AppState.currentState === 'active';
    const tick = (): void => {
      if (!inFront) return;
      for (const machineId of key.split('\n')) {
        void readUse(machineId)
          .catch(() => null)
          .then((use) => {
            if (stopped) return;
            setUses((before) => {
              if (JSON.stringify(before[machineId] ?? null) === JSON.stringify(use)) return before;
              const next = { ...before };
              if (use === null) delete next[machineId];
              else next[machineId] = use;
              return next;
            });
          });
      }
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      inFront = state === 'active';
      tick();
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [active, key]);
  return uses;
}
