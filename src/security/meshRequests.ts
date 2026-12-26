/**
 * The mesh of a computer's owner, seen from this phone, and the one change it can ask for
 * (`/api/meshChangeRequests`).
 *
 * CDXC:RemotePairing 2026-12-25 DECISION: User, asked what a phone may do with the mesh: "The phone asks, a computer
 * approves". What they were promised: "You flip the switch on the phone. The change waits until you press Approve in
 * Ghostex on one of your computers. The phone never gets the power itself, but you need to be at a computer." So this
 * phone never offers Approve for such a request, not for its own and not for another phone's (`MESH_CHANGE` in
 * approvalPayload.ts).
 * SEE-ALSO: server/src/connected_computers/mesh/requests.rs in the Ghostex repo.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import { isAskValue } from '../machines/phoneAsk';

const RPC_TIMEOUT_MS = 15_000;

export type MeshComputer = {
  id: string;
  name: string;
  /** The computer this phone asked. */
  here: boolean;
  /** Its Agent access. */
  on: boolean;
  online: boolean;
  /** It turned its own Agent access off, so only it can turn it on. */
  offByItself: boolean;
  /** The main computer. Never said by a computer whose Ghostex is older than this. */
  main: boolean;
};

export type MeshRequest = {
  id: string;
  /** Anything this phone doesn't know reads as `expired`: over, and nothing was changed. */
  status: 'waiting' | 'approved' | 'declined' | 'cancelled' | 'changed' | 'expired';
  /** `phone`: this phone wants to use all of the computers itself. */
  change: 'access' | 'remove' | 'add' | 'easy' | 'phone';
  name: string;
  /** The changed computer's id in the mesh; null for one that isn't in it yet. */
  computer: string | null;
  serverId: string;
  on: boolean | null;
  expiresAtMs: number;
  /** For `phone`: the value of the app that shows the PIN, and the name of the computer it runs on. */
  check: { random: string; app: string } | null;
};

export type MeshView = {
  /** Which mesh this is, sent back with an ask; null when the computer is in none. */
  meshVersion: string | null;
  computers: MeshComputer[];
  canAdd: { serverId: string; name: string }[];
  /** Fall back to Easy Connect, one switch for all of them. Null from a computer whose Ghostex is older than it. */
  easy: boolean | null;
  request: MeshRequest | null;
};

export type MeshAsk =
  | { change: 'access'; computer: string; on: boolean }
  | { change: 'remove'; computer: string }
  | { change: 'add'; serverId: string; easy?: boolean; easyWas?: boolean }
  /** `easyWas` is how the switch was shown: the computer refuses the ask when it isn't that any more. */
  | { change: 'easy'; on: boolean; easyWas: boolean }
  /** With the card it showed the computer before, and the hash its PIN begins with (src/machines/phoneAsk.ts). */
  | { change: 'phone'; commit: string };

/** `code` is `notFound` from a computer whose Ghostex is older than this. */
export class MeshRequestError extends Error {
  constructor(
    message: string,
    readonly code: string | null | undefined,
  ) {
    super(message);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A name another computer sent: one short line, nothing hidden in it. */
const oneLine = (name: string): string =>
  name
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .trim()
    .slice(0, 64);

const STATUSES = ['waiting', 'approved', 'declined', 'cancelled', 'changed'] as const;

function readRequest(value: unknown): MeshRequest | null {
  if (!isRecord(value) || text(value.id) === '') return null;
  const change = value.change;
  if (change !== 'access' && change !== 'remove' && change !== 'add' && change !== 'easy' && change !== 'phone') {
    return null;
  }
  return {
    id: text(value.id),
    status: STATUSES.find((status) => status === value.status) ?? 'expired',
    change,
    name: text(value.name),
    computer: typeof value.computer === 'string' ? value.computer : null,
    serverId: text(value.serverId),
    on: typeof value.on === 'boolean' ? value.on : null,
    expiresAtMs: typeof value.expiresAtMs === 'number' ? value.expiresAtMs : 0,
    check:
      isRecord(value.check) && isAskValue(value.check.random)
        ? { random: value.check.random, app: oneLine(text(value.check.app)) }
        : null,
  };
}

export function readMeshView(result: unknown): MeshView | null {
  if (!isRecord(result) || result.version !== 1) return null;
  return {
    meshVersion: typeof result.meshVersion === 'string' ? result.meshVersion : null,
    computers: records(result.computers)
      .filter((computer) => text(computer.id) !== '')
      .map((computer) => ({
        id: text(computer.id),
        name: text(computer.name),
        here: computer.here === true,
        on: computer.on === true,
        online: computer.online === true,
        offByItself: computer.offByItself === true,
        main: computer.main === true,
      })),
    canAdd: records(result.canAdd)
      .filter((computer) => text(computer.serverId) !== '')
      .map((computer) => ({ serverId: text(computer.serverId), name: text(computer.name) })),
    easy: typeof result.easy === 'boolean' ? result.easy : null,
    request: readRequest(result.request),
  };
}

async function call(machine: MachineConnectionTarget, params: Record<string, unknown>): Promise<MeshView> {
  const link = chatMachineLink(machine);
  await link.route();
  const answer = await link.rpc('meshChangeRequests', { version: 1, ...params }, RPC_TIMEOUT_MS);
  if (answer.error !== null) throw new MeshRequestError(answer.error.message, answer.error.code);
  const view = readMeshView(answer.result);
  if (view === null) throw new MeshRequestError('', undefined);
  return view;
}

export const readMesh = (machine: MachineConnectionTarget): Promise<MeshView> => call(machine, { action: 'read' });

/** Asks for `ask` on the mesh `meshVersion` names: the computer refuses it when the mesh is another one by now. */
export const askMeshChange = (machine: MachineConnectionTarget, meshVersion: string, ask: MeshAsk): Promise<MeshView> =>
  call(machine, { action: 'ask', meshVersion, ...ask });

/** Says this phone's own value for the PIN of the ask `id`, after an app gave one. */
export const revealToMesh = (machine: MachineConnectionTarget, id: string, random: string): Promise<MeshView> =>
  call(machine, { action: 'reveal', id, random });

export const cancelMeshChange = (machine: MachineConnectionTarget, id: string): Promise<MeshView> =>
  call(machine, { action: 'cancel', id });
