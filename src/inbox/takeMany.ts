/**
 * Takes many items out of the Inbox of every project at once, behind one Undo: what `dismissAll.ts` and `clearAll.ts`
 * share. They leave the list now, and what each of them does on its computer is sent once the Undo is over.
 *
 * CDXC:Inbox 2026-12-25 WHY: unlike one answer, whose wait its computer keeps (`store.ts`), this waits here and nothing
 * is sent before its Undo is over: closing the app inside it changes nothing. It then goes out as single answers with
 * no wait, which every Ghostex with an Inbox takes.
 */

import { clearToast, showToast } from '../components/common/appToast';
import { InboxCopy } from '../copy';
import { inboxItemKey, itemsOf, type InboxEntry, type InboxItem, type InboxProject } from './list';
import { ALREADY_ANSWERED, comesBack, keepChanging, leaves, refreshInbox, UNDO_MS, useInboxStore, wasTaken } from './store';

export type TakeMany = {
  /** What an item's computer is told for it; null for one that stays. */
  command: (item: InboxItem) => unknown;
  /** The notice with the Undo. */
  words: string;
  /** Over why some of them are back. */
  failed: (count: number) => string;
  /** Sends one computer's items in one go instead of one after the other. */
  together?: (machineId: string, items: readonly InboxItem[]) => Promise<{ ok: boolean; message: string }>;
};

type Copy = { project: InboxProject; key: string };

const keyOf = ({ project, item }: InboxEntry): string => inboxItemKey(project.machineId, item);

export function takeMany(going: readonly InboxEntry[], many: TakeMany): void {
  if (going.length === 0) return;
  // A row folded into an item is one of its own once that item is gone, and leaves with it.
  const copies: Copy[] = going.flatMap(({ project, item }) =>
    item.copyIds.map((id) => ({ project, key: inboxItemKey(project.machineId, { sessionId: item.sessionId, id }) })),
  );
  for (const { project, item } of going) {
    const { sessionId, offer, refused } = item;
    leaves(keyOf({ project, item }), {
      machineId: project.machineId,
      sessionId,
      asked: { offer, refused },
      taken: null,
      inChat: false,
    });
  }
  for (const { project, key } of copies) {
    leaves(key, { machineId: project.machineId, sessionId: '', asked: null, taken: null, inChat: false });
  }
  const timer = setTimeout(() => {
    for (const machineId of new Set(going.map(({ project }) => project.machineId))) {
      const here = ({ project }: { project: InboxProject }): boolean => project.machineId === machineId;
      if (many.together !== undefined) void sendTogether(machineId, going.filter(here), many);
      else void sendEach(machineId, going.filter(here), copies.filter(here), many);
    }
  }, UNDO_MS);
  const toast = showToast(many.words, {
    durationMs: UNDO_MS,
    action: {
      label: InboxCopy.undo,
      onPress: () => {
        clearTimeout(timer);
        clearToast(toast);
        for (const entry of going) comesBack(keyOf(entry));
        for (const { key } of copies) comesBack(key);
      },
    },
  });
}

/** The item `key` as its computer lists it now, also while it is gone from the list here. */
function listed(machineId: string, key: string): InboxEntry | null {
  for (const project of useInboxStore.getState().projects[machineId] ?? []) {
    const item = itemsOf(project).find((one) => inboxItemKey(machineId, one) === key);
    if (item !== undefined) return { project, item };
  }
  return null;
}

/**
 * Sends the items to their computer, one after the other. One answered or changed meanwhile is refused there and is
 * simply what the list says it is now; only one that is still there as it was did not go.
 */
async function sendEach(
  machineId: string,
  going: readonly InboxEntry[],
  copies: readonly Copy[],
  many: TakeMany,
): Promise<void> {
  const queue = [...going];
  const folded = new Set(copies.map(({ key }) => key));
  const refused: InboxEntry[] = [];
  let why = '';
  for (;;) {
    let entry = queue.shift();
    if (entry === undefined) {
      const key = [...folded].find((copy) => listed(machineId, copy) !== null);
      const row = key === undefined ? null : listed(machineId, key);
      if (key === undefined || row === null || many.command(row.item) === null) break;
      folded.delete(key);
      entry = row;
    }
    const { project, item } = entry;
    const answer = await keepChanging(
      machineId,
      {
        op: 'answer',
        projectId: project.projectId,
        sessionId: item.sessionId,
        item: item.id,
        offer: item.offer,
        command: many.command(item),
        unlessAnswered: item.id,
        answerId: '',
        waitMs: 0,
      },
      () => true,
    );
    if (answer.ok || answer.message === ALREADY_ANSWERED) {
      wasTaken(keyOf(entry));
      continue;
    }
    if (answer.code === 'answeredElsewhere') {
      // The user's answer from another device waits out its Undo (server/src/server/held_answers.rs).
      comesBack(keyOf(entry));
      continue;
    }
    refused.push(entry);
    why = answer.message || InboxCopy.notReached;
    if (answer.code === 'unreachable') {
      why = InboxCopy.notReached;
      refused.push(...queue.splice(0));
      break;
    }
  }
  for (const key of folded) comesBack(key);
  await sayRefused(machineId, refused, why, many);
}

async function sendTogether(machineId: string, going: readonly InboxEntry[], many: TakeMany): Promise<void> {
  const answer = await many.together?.(machineId, going.map(({ item }) => item));
  if (answer === undefined) return;
  if (answer.ok) for (const entry of going) wasTaken(keyOf(entry));
  else await sayRefused(machineId, going, answer.message || InboxCopy.notReached, many);
}

async function sayRefused(
  machineId: string,
  refused: readonly InboxEntry[],
  why: string,
  many: TakeMany,
): Promise<void> {
  if (refused.length === 0) return;
  for (const entry of refused) comesBack(keyOf(entry));
  await refreshInbox(machineId, true);
  const left = refused.filter((entry) => listed(machineId, keyOf(entry))?.item.offer === entry.item.offer);
  if (left.length > 0) showToast(why, { error: true, title: many.failed(left.length) });
}
