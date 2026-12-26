/**
 * After this phone connected two computers to each other: asks for the one that isn't with the person's other
 * computers yet to be brought in, so every one of them can use it.
 *
 * CDXC:RemotePairing 2026-12-25 DECISION: User: "all my machines being connected to that main machine can connect and
 * access each other please", so connecting two computers from the phone counts too. The phone only asks, and one Approve
 * in Ghostex on a computer does it (CDXC:RemotePairing 2026-12-25 DECISION in security/meshRequests.ts).
 */

import { askMeshChange, readMesh, type MeshView } from '../security/meshRequests';
import { identifyComputer, type LinkComputer } from './linkComputers';

/** `name` waits for an Approve on `on`. */
export type BringIn = { name: string; on: string };

/** Fall back to Easy Connect as the person turned it, and how the phone showed it before that. */
export type EasyTurn = { on: boolean; was: boolean };

const TRIES = 12;
const TRY_AGAIN_MS = 5_000;

/**
 * Fall back to Easy Connect as it is for the computers one of the two is with, when connecting them brings the other
 * one in; null when it doesn't, or can't be said.
 */
export function easyForBoth(first: MeshView | null | undefined, second: MeshView | null | undefined): boolean | null {
  const groups = [first, second].flatMap((view) => (view?.meshVersion ? [view] : []));
  const [one, other] = groups;
  const its = other?.computers.find((computer) => computer.here)?.id;
  if (one !== undefined && its !== undefined && one.computers.some((computer) => computer.id === its)) return null;
  return groups.sort((a, b) => b.computers.length - a.computers.length)[0]?.easy ?? null;
}

/**
 * Resolves to what was asked for; null when there is nothing to ask. `easy` is null when the person left Fall back to
 * Easy Connect as it was. The computer refuses the ask when it isn't as the phone showed it any more.
 */
export async function askToBringIn(
  first: LinkComputer,
  second: LinkComputer,
  easy: EasyTurn | null,
): Promise<BringIn | null> {
  const [firstId, secondId] = (await Promise.all([first, second].map(identifyComputer))).map((it) => it.serverId);
  const ways = [
    { host: first, other: second, otherId: secondId },
    { host: second, other: first, otherId: firstId },
  ];
  // A computer lists a new one a moment after its app connected to it.
  for (let tries = 0; tries < TRIES; tries += 1) {
    const read = await Promise.all(
      ways.map(async (way) => ({ ...way, view: await readMesh(way.host).catch(() => null) })),
    );
    const groups = read.flatMap(({ view, ...way }) => (view?.meshVersion ? [{ ...way, view, version: view.meshVersion }] : []));
    // In none: Ghostex on the computer offers to pick the main computer.
    if (groups.length === 0) return null;
    // The smaller group comes over to the bigger one.
    groups.sort((a, b) => b.view.computers.length - a.view.computers.length);
    const open = groups.find(({ view, otherId }) => view.canAdd.some((computer) => computer.serverId === otherId));
    if (open !== undefined) {
      if (open.view.request?.status === 'waiting') return null;
      await askMeshChange(open.host, open.version, {
        change: 'add',
        serverId: open.otherId ?? '',
        ...(easy !== null && open.view.easy !== null ? { easy: easy.on, easyWas: easy.was } : {}),
      });
      return { name: open.other.name, on: open.host.name };
    }
    await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_MS));
  }
  return null;
}
