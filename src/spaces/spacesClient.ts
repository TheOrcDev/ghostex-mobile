/**
 * Reads and saves a computer's Spaces: its warm HTTP link when there is one, else the `ghostex` CLI over SSH, as the
 * Automations do (src/automations/client.ts). Every change is made to the document the computer has at that moment.
 */

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import { isCloudBoxMachineId } from '../cloudBoxes/types';
import { readSidebarSpacesCommand, updateSidebarSpacesCommand } from '../commands/ghostexCli';
import { runGhostexCli } from '../components/sessions/cli';
import { SpaceEditorCopy } from '../copy/spaceEditor';
import type { MachineConnectionTarget } from '../machines/credentials';
import { machineNameById } from '../machines/store';
import {
  spacesDocumentOf,
  spacesDocumentToSend,
  withEditedSpace,
  withNewSpace,
  withoutSpace,
  type SpaceEdit,
  type SpacesDocument,
} from './spaceDocument';

const READ_TIMEOUT_MS = 25_000;
const WRITE_TIMEOUT_MS = 45_000;

async function callSpaces(
  machine: MachineConnectionTarget,
  method: 'readSidebarSpaces' | 'updateSidebarSpaces',
  params: Record<string, unknown>,
  command: string,
  timeoutMs: number,
): Promise<SpacesDocument> {
  const documentIn = (answer: unknown): SpacesDocument => {
    const document = spacesDocumentOf((answer as { sidebarSpaces?: unknown } | null | undefined)?.sidebarSpaces);
    if (document === null) throw new Error(SpaceEditorCopy.noAnswer);
    return document;
  };
  const link = chatMachineLink(machine);
  if ((await link.route()) === 'socket') {
    const sent = await link.request(method, params, timeoutMs);
    if (sent.kind === 'answered') {
      if (sent.answer.error !== null) throw new Error(sent.answer.error.message);
      return documentIn(sent.answer.result);
    }
  }
  if (isCloudBoxMachineId(machine.id)) throw new Error(unreachableMessage(machineNameById(machine.id)));
  const reply = await runGhostexCli(machine, command, { timeoutMs });
  const json = reply.json as { sidebarSpaces?: unknown; result?: unknown } | null | undefined;
  return documentIn(json?.sidebarSpaces === undefined ? json?.result : json);
}

const readSpaces = (machine: MachineConnectionTarget): Promise<SpacesDocument> =>
  callSpaces(machine, 'readSidebarSpaces', {}, readSidebarSpacesCommand(), READ_TIMEOUT_MS);

function writeSpaces(machine: MachineConnectionTarget, document: SpacesDocument): Promise<SpacesDocument> {
  const state = spacesDocumentToSend(document);
  return callSpaces(machine, 'updateSidebarSpaces', { state }, updateSidebarSpacesCommand(state), WRITE_TIMEOUT_MS);
}

/** Makes the Space and answers its id. */
export async function createSpace(
  machine: MachineConnectionTarget,
  edit: SpaceEdit,
  workspaceId: string | null,
): Promise<string> {
  const { spaceId, document } = withNewSpace(await readSpaces(machine), edit, workspaceId, Date.now());
  await writeSpaces(machine, document);
  return spaceId;
}

export async function editSpace(machine: MachineConnectionTarget, spaceId: string, edit: SpaceEdit): Promise<void> {
  const next = withEditedSpace(await readSpaces(machine), spaceId, edit);
  if (next === null) throw new Error(SpaceEditorCopy.gone);
  await writeSpaces(machine, next);
}

export async function deleteSpace(machine: MachineConnectionTarget, spaceId: string): Promise<void> {
  const document = await readSpaces(machine);
  // Already gone, deleted on the computer meanwhile.
  if (document.spaces[spaceId] === undefined) return;
  await writeSpaces(machine, withoutSpace(document, spaceId));
}
