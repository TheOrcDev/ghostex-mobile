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
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { lookupMachineTarget } from '../analytics/recordEvent';
import { chatMachineLink } from '../chat/rust/machine-link';

export const COMPUTER_STATES_METHOD = 'listComputerStates';
const POLL_MS = 15_000;
const READ_TIMEOUT_MS = 10_000;

const unsupported = new Set<string>();

/** The computer's line about itself in its answer, or null when it can't say. */
export function ownUseLine(value: unknown): string | null {
  const computers = (value as { computers?: unknown } | null)?.computers;
  if (!Array.isArray(computers)) return null;
  const own = computers.find((row) => row?.local === true);
  return typeof own?.state === 'string' && typeof own.line === 'string' && own.line.length > 0 ? own.line : null;
}

/** Null when the computer gave no line now. */
async function readUseLine(machineId: string): Promise<string | null> {
  const target = lookupMachineTarget(machineId);
  if (target === null || unsupported.has(machineId)) return null;
  const link = chatMachineLink(target);
  if ((await link.route()) !== 'socket') return null;
  // What it knows about the other computers isn't needed here, so it need not ask them.
  const answer = await link.rpc(COMPUTER_STATES_METHOD, { cached: true }, READ_TIMEOUT_MS);
  if (answer.error?.code === 'notFound') unsupported.add(machineId);
  return answer.error == null ? ownUseLine(answer.result) : null;
}

/** Each connected computer's line while `active` (Devices focused), by machine id. */
export function useComputerUseLines(machineIds: readonly string[], active: boolean): Record<string, string> {
  const [lines, setLines] = useState<Record<string, string>>({});
  const key = machineIds.join('\n');
  useEffect(() => {
    if (!active || key.length === 0) return undefined;
    let stopped = false;
    let inFront = AppState.currentState === 'active';
    const tick = (): void => {
      if (!inFront) return;
      for (const machineId of key.split('\n')) {
        void readUseLine(machineId)
          .catch(() => null)
          .then((line) => {
            if (stopped) return;
            setLines((before) => {
              if ((before[machineId] ?? null) === line) return before;
              const next = { ...before };
              if (line === null) delete next[machineId];
              else next[machineId] = line;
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
  return lines;
}
