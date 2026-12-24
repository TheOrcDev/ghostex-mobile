/**
 * Reads the Inbox of every project from each computer and sends what a tap does to it (`list.ts` joins them). A
 * computer says when its Inbox changed on the live channel the notifications already keep open
 * (`notifications/feedStream.ts`), and it is read again then and whenever that channel opens, so nothing here polls.
 *
 * An answer waits out its Undo on the computer, not here, so leaving the app never loses it.
 */

import { useMemo } from 'react';
import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import { randomUuid } from '../chat/rust/host-records';
import { clearToast, showToast } from '../components/common/appToast';
import { InboxCopy } from '../copy';
import { useInventoryStore } from '../inventory/store';
import { enabledMachines, machineDisplayLabel, useMachinesStore } from '../machines/store';
import { useAttentionFeedStore } from '../notifications/feedStore';
import { onInboxChanged } from './inboxChanges';
import {
  inboxItemKey,
  joinedInbox,
  parseInbox,
  type InboxItem,
  type InboxList,
  type InboxProject,
  type InboxSnoozed,
} from './list';

const READ_TIMEOUT_MS = 15_000;
/** How long an answer can be taken back, as in Catch up (gx-chat-core `inbox_catch_up`) and on the desktop. */
const UNDO_MS = 5_000;

type InboxState = {
  /** Per computer, its last answer. A computer that cannot be reached keeps it; one without an Inbox has none. */
  projects: Record<string, readonly InboxProject[]>;
  /** The items a tap just answered, gone from the list until their computer has answered. */
  leaving: ReadonlySet<string>;
  /**
   * The Live pages whose reader just asked for a change, whose rows leave on the tap: null while the request is on its
   * way, then the number of the newest call when gxserver took it. A list read after that is right by itself.
   */
  asked: Readonly<Record<string, number | null>>;
  /** The item an Undo just brought back. */
  returned: string | null;
};

export const useInboxStore = create<InboxState>()(() => ({ projects: {}, leaving: new Set(), asked: {}, returned: null }));

/** Answers come back out of order: only one asked for after the last one kept is kept. */
let calls = 0;
const kept = new Map<string, number>();

function keep(machineId: string, call: number, projects: readonly InboxProject[] | null): void {
  if ((kept.get(machineId) ?? 0) > call) return;
  kept.set(machineId, call);
  useInboxStore.setState((state) => {
    const { [machineId]: _, ...others } = state.projects;
    return { projects: projects === null ? others : { ...others, [machineId]: projects } };
  });
}

type Outcome = { ok: true; result: unknown } | { ok: false; code: string; message: string };

async function ask(machineId: string, method: 'readInbox' | 'updateInbox', params: unknown): Promise<Outcome> {
  const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === machineId);
  const unreachable: Outcome = { ok: false, code: 'unreachable', message: InboxCopy.unreachable };
  if (machine === undefined) return unreachable;
  const link = chatMachineLink(machine);
  const route = await link.route();
  if (route === 'legacy') return { ok: false, code: 'notFound', message: '' };
  if (route !== 'socket') return unreachable;
  const answer = await link.rpc(method, params, READ_TIMEOUT_MS);
  if (answer.error === null || answer.error === undefined) return { ok: true, result: answer.result };
  if (answer.error.code === 'unreachable') return unreachable;
  return { ok: false, code: answer.error.code ?? '', message: answer.error.message };
}

/** Reads one computer's Inbox again. */
export async function refreshInbox(machineId: string): Promise<void> {
  const call = ++calls;
  try {
    const answer = await ask(machineId, 'readInbox', {});
    if (answer.ok) keep(machineId, call, parseInbox(machineId, answer.result));
    // Any other refusal is a Ghostex without an Inbox, or one that gives this phone none.
    else if (answer.code !== 'unreachable') keep(machineId, call, null);
  } catch {
    // Out of reach: its last list stays, and is read again when its live channel opens.
  }
}

export async function refreshEveryInbox(): Promise<void> {
  await Promise.all(enabledMachines(useMachinesStore.getState()).map((machine) => refreshInbox(machine.id)));
}

onInboxChanged((machineId) => void refreshInbox(machineId));

async function update(machineId: string, params: unknown, failed: string): Promise<boolean> {
  const call = ++calls;
  let words: string = InboxCopy.unreachable;
  try {
    const answer = await ask(machineId, 'updateInbox', params);
    if (answer.ok) {
      keep(machineId, call, parseInbox(machineId, answer.result));
      return true;
    }
    words = answer.message || words;
  } catch {
    // Said below.
  }
  // The row may have changed under the tap: what it is now.
  void refreshInbox(machineId);
  showToast(words, { error: true, title: failed });
  return false;
}

export function muteInboxProject(project: InboxProject, muted: boolean): void {
  void update(project.machineId, { op: 'mute', projectId: project.projectId, muted }, InboxCopy.choiceNotSaved);
}

/** A project ticked or unticked in the Projects menu. */
export function leaveOutInboxProject(project: InboxProject, leftOut: boolean): void {
  void update(
    project.machineId,
    { op: 'projects', leftOut: { [project.projectId]: leftOut } },
    InboxCopy.choiceNotSaved,
  );
}

function setLeaving(key: string, leaves: boolean): void {
  useInboxStore.setState((state) => {
    const leaving = new Set(state.leaving);
    if (leaves) leaving.add(key);
    else leaving.delete(key);
    return { leaving };
  });
}

/** A Live page's reader asked for a change (`chat/native/cards/pageAnswers.ts`): on its way, taken, or not sent. */
export function noteAskedPage(pageId: string, ask: 'onItsWay' | 'taken' | 'notSent'): void {
  useInboxStore.setState((state) => {
    const { [pageId]: _, ...others } = state.asked;
    if (ask === 'notSent') return { asked: others };
    return { asked: { ...others, [pageId]: ask === 'taken' ? calls : null } };
  });
  if (ask === 'onItsWay') return;
  for (const machineId of Object.keys(useInboxStore.getState().projects)) void refreshInbox(machineId);
}

/** Runs an item's own command; with `undo` words the answer can be taken back for a moment. */
export async function answerInboxItem(
  project: InboxProject,
  item: InboxItem | InboxSnoozed,
  command: unknown,
  undo: string | null,
): Promise<void> {
  const { machineId, projectId } = project;
  const key = inboxItemKey(machineId, item);
  if (useInboxStore.getState().leaving.has(key)) return;
  const answerId = randomUuid();
  useInboxStore.setState({ returned: null });
  setLeaving(key, true);
  let undone = false;
  const toast =
    undo === null
      ? 0
      : showToast(undo, {
          durationMs: UNDO_MS,
          action: {
            label: InboxCopy.undo,
            onPress: () => {
              undone = true;
              useInboxStore.setState({ returned: key });
              clearToast(toast);
              setLeaving(key, false);
              void update(machineId, { op: 'undo', answerId }, InboxCopy.tooLate);
            },
          },
        });
  const taken = await update(
    machineId,
    {
      op: 'answer',
      projectId,
      sessionId: item.sessionId,
      item: item.id,
      offer: item.offer,
      command,
      answerId,
      waitMs: undo === null ? 0 : UNDO_MS,
    },
    InboxCopy.answerNotSent,
  );
  if (!undone) setLeaving(key, false);
  if (!taken) clearToast(toast);
}

/** Every computer's Inbox as one list, in the Sessions list's project order. */
function joinedNow(
  { projects, leaving, asked }: InboxState,
  machines: ReturnType<typeof useMachinesStore.getState>['machines'],
  inventories: ReturnType<typeof useInventoryStore.getState>['inventoriesByMachineId'],
  feeds: ReturnType<typeof useAttentionFeedStore.getState>['feeds'],
): InboxList {
  return joinedInbox(
    enabledMachines({ machines }).map((machine) => {
      const summary = inventories[machine.id]?.summary;
      return {
        machineId: machine.id,
        name: machineDisplayLabel(machine),
        online: feeds[machine.id]?.status !== 'unreachable',
        projects: projects[machine.id],
        order:
          summary === null || summary === undefined
            ? undefined
            : [
                ...(summary.workspaceGroups?.projectOrder ?? []),
                ...summary.projects.map((project) => project.projectId),
              ],
      };
    }),
    leaving,
    (machineId, pageId) => {
      const taken = asked[pageId];
      return taken !== undefined && (taken === null || (kept.get(machineId) ?? 0) <= taken);
    },
  );
}

/** The list as it is now, outside React. */
export function currentInbox(): InboxList {
  return joinedNow(
    useInboxStore.getState(),
    useMachinesStore.getState().machines,
    useInventoryStore.getState().inventoriesByMachineId,
    useAttentionFeedStore.getState().feeds,
  );
}

export function useInbox(): InboxList {
  const inbox = useInboxStore();
  const machines = useMachinesStore((state) => state.machines);
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  const feeds = useAttentionFeedStore((state) => state.feeds);
  return useMemo(() => joinedNow(inbox, machines, inventories, feeds), [inbox, machines, inventories, feeds]);
}
