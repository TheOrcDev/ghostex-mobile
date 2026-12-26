/**
 * Ask an agent in Add Project: a chat on the picked computer that gets the project the user describes
 * (`/api/startProjectChat`, server/src/project_chat/ in the Ghostex repository, where the user's decision lives).
 *
 * The chat moves into the project by itself when its turn ends, and stays on its computer.
 */
import { useEffect, useState } from 'react';

import { chatMachineLink } from '../chat/rust/machine-link';
import { AddProjectCopy } from '../copy';
import { useInventoryStore } from '../inventory/store';
import type { MachineConnectionTarget } from '../machines/credentials';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';

/** What a computer lists when its gxserver starts these chats. */
const PROJECT_CHAT_CAPABILITY = 'projectChat';
const START_TIMEOUT_MS = 30_000;

/** Whether `machine` starts these chats; false until it said so. */
export function useCanAskAgent(machine: MachineConnectionTarget | null): boolean {
  const [can, setCan] = useState(false);
  const machineId = machine?.id ?? null;
  useEffect(() => {
    setCan(false);
    if (machine === null) return;
    let left = false;
    const link = chatMachineLink(machine);
    void link
      .route()
      .then(() => {
        if (!left) setCan(link.capabilities()?.includes(PROJECT_CHAT_CAPABILITY) === true);
      })
      .catch(() => undefined);
    return () => {
      left = true;
    };
    // The machine record is looked up per render; its id is the stable key.
  }, [machineId]); // eslint-disable-line react-hooks/exhaustive-deps
  return can;
}

/** The user's other computers by the names they know, since the picked one doesn't know one that is off. */
function computersBeside(machineId: string): { name: string; connected: boolean }[] {
  const { inventoriesByMachineId } = useInventoryStore.getState();
  return useMachinesStore
    .getState()
    .machines.filter((machine) => machine.id !== machineId)
    .map((machine) => {
      const inventory = inventoriesByMachineId[machine.id];
      return {
        name: machineDisplayLabel(machine),
        connected: inventory !== undefined && inventory.hasLoaded && inventory.lastError === null,
      };
    });
}

/**
 * Starts the chat and answers which one it is. Throws with the reason in the user's words. Asked again with the same
 * `requestId` because no answer came, it answers the chat the first try started.
 */
export async function startProjectChat(
  machine: MachineConnectionTarget,
  text: string,
  requestId: string,
): Promise<{ projectId: string; sessionId: string }> {
  const sent = await chatMachineLink(machine).request(
    'startProjectChat',
    { text, requestId, computers: computersBeside(machine.id) },
    START_TIMEOUT_MS,
  );
  if (sent.kind !== 'answered') throw new Error(AddProjectCopy.askNoAnswer);
  if (sent.answer.error !== null) throw new Error(sent.answer.error.message);
  const { projectId, sessionId } = (sent.answer.result ?? {}) as { projectId?: unknown; sessionId?: unknown };
  if (typeof projectId !== 'string' || typeof sessionId !== 'string') throw new Error(AddProjectCopy.askNoAnswer);
  return { projectId, sessionId };
}
