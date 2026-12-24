/**
 * Update all on a computer's page: every update that computer's Ghostex can run by itself (its agents, tools,
 * extensions and Ghostex, `/api/updates`, server/src/updates/), run together and followed to the end. The per-item
 * buttons stay on the pages behind Ghostex updates and Agents, skills and tools.
 *
 * CDXC:Updates 2026-12-24 SEE-ALSO: apps/desktop/src/app/window/settings_modal/tabs/updates/mod.rs in the main repo:
 * Update all runs exactly the updates shown, so the ids the row named are sent, never `all`. Ghostex itself goes last
 * and restarts there, which drops this phone's connection for a moment: a read that fails only waits for the next one.
 * An update that asks for a password on the computer isn't in the row.
 */
import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import { isDemoMachine } from '../demo/identity';
import type { MachineConnectionTarget } from './credentials';

const METHOD = 'updates';
const TIMEOUT_MS = 60_000;
const FOLLOW_POLL_MS = 3_000;
/** The computer waits up to half an hour for its agents to go idle before an update that ends them. */
const FOLLOW_LIMIT_MS = 45 * 60_000;

type UpdateItem = { id: string; name: string; state: string; canUpdate: boolean };

export type ComputerUpdates = {
  items: readonly UpdateItem[];
  /** The ids the last Update all sent, until the page is opened again after it ended. */
  sent: readonly string[];
  following: boolean;
  /** The computer didn't take the last Update all. */
  notStarted: boolean;
};

/** `app`: Ghostex itself is one of them. */
export type UpdateAllView = { app: boolean } & (
  | { kind: 'ready'; ids: string[]; names: string[]; notStarted: boolean }
  | { kind: 'running'; names: string[] }
  /** `ids`: the ones that can be tried again. */
  | { kind: 'ended'; ids: string[]; updated: string[]; notUpdated: string[] }
);

const EMPTY: ComputerUpdates = { items: [], sent: [], following: false, notStarted: false };

export const useComputerUpdatesStore = create<{ byMachineId: Record<string, ComputerUpdates | undefined> }>(() => ({
  byMachineId: {},
}));

function current(machineId: string): ComputerUpdates {
  return useComputerUpdatesStore.getState().byMachineId[machineId] ?? EMPTY;
}

function patch(machineId: string, change: Partial<ComputerUpdates>): void {
  useComputerUpdatesStore.setState((state) => ({
    byMachineId: { ...state.byMachineId, [machineId]: { ...(state.byMachineId[machineId] ?? EMPTY), ...change } },
  }));
}

/** The items of the computer's answer; null when it can't be read. */
export function updateItems(answer: unknown): UpdateItem[] | null {
  const items = (answer as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  return items.flatMap((item) =>
    typeof item?.id === 'string' && typeof item.name === 'string' && typeof item.state === 'string'
      ? [
          {
            id: item.id,
            name: item.name,
            state: item.state,
            canUpdate: item.canUpdate === true && item.passwordUpdate !== true,
          },
        ]
      : [],
  );
}

function canRun(item: UpdateItem): boolean {
  return item.canUpdate && (item.state === 'available' || item.state === 'failed');
}

/** What the row shows; null while there is nothing to update. */
export function updateAllView(updates: ComputerUpdates | undefined): UpdateAllView | null {
  if (updates === undefined) return null;
  const names = (items: readonly UpdateItem[]) => items.map((item) => item.name);
  if (updates.sent.length > 0) {
    const sent = updates.items.filter((item) => updates.sent.includes(item.id));
    const app = updates.sent.includes('app');
    if (updates.following) {
      const left = sent.filter((item) => item.state === 'updating');
      return { app, kind: 'running', names: names(left.length > 0 ? left : sent) };
    }
    const notUpdated = sent.filter((item) => ['available', 'failed', 'needsYou'].includes(item.state));
    const updated = sent.filter((item) => item.state !== 'updating' && !notUpdated.includes(item));
    if (notUpdated.length === 0 && updated.length === 0) return null;
    return {
      app,
      kind: 'ended',
      ids: notUpdated.filter(canRun).map((item) => item.id),
      updated: names(updated),
      notUpdated: names(notUpdated),
    };
  }
  const ready = updates.items.filter(canRun);
  return ready.length === 0
    ? null
    : {
        app: ready.some((item) => item.id === 'app'),
        kind: 'ready',
        ids: ready.map((item) => item.id),
        names: names(ready),
        notStarted: updates.notStarted,
      };
}

async function ask(machine: MachineConnectionTarget, params: unknown): Promise<UpdateItem[] | null> {
  const link = chatMachineLink(machine);
  if ((await link.routeOrRepair()) !== 'socket') return null;
  const answer = await link.rpc(METHOD, params, TIMEOUT_MS);
  // An older computer doesn't know the question, and its page has no row.
  return answer.error === null ? updateItems(answer.result) : null;
}

/** Reads what can be updated there; the last Update all's ending goes away with it. */
export async function refreshComputerUpdates(machine: MachineConnectionTarget): Promise<void> {
  if (isDemoMachine(machine) || current(machine.id).following) return;
  const items = await ask(machine, { action: 'list' }).catch(() => null);
  if (items === null || current(machine.id).following) return;
  patch(machine.id, { items, sent: [], notStarted: false });
}

/** Runs the updates `ids` name and follows them. */
export async function updateAll(machine: MachineConnectionTarget, ids: readonly string[]): Promise<void> {
  if (isDemoMachine(machine) || ids.length === 0 || current(machine.id).following) return;
  patch(machine.id, { sent: ids, following: true, notStarted: false });
  const items = await ask(machine, { action: 'install', ids }).catch(() => null);
  if (items === null) {
    patch(machine.id, { sent: [], following: false, notStarted: true });
    return;
  }
  patch(machine.id, { items });
  const started = Date.now();
  try {
    while (
      Date.now() - started < FOLLOW_LIMIT_MS &&
      current(machine.id).items.some((item) => ids.includes(item.id) && item.state === 'updating')
    ) {
      await new Promise((resolve) => setTimeout(resolve, FOLLOW_POLL_MS));
      const read = await ask(machine, { action: 'list' }).catch(() => null);
      if (read !== null) patch(machine.id, { items: read });
    }
  } finally {
    patch(machine.id, { following: false });
  }
}
