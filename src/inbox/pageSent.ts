/**
 * A Live page's answers, or its request for a change, went on their way (`chat/native/cards/pageAnswers.ts`), or did
 * not go through after all, or were the same as before (`unchanged`, after `taken`): Catch up goes on to the next item
 * on the tap (`runStore.ts`), then its item leaves the
 * Inbox (`store.ts` `notePage`). Catch up hears of it first, or the item would read as one answered somewhere else. On
 * its own so the two do not import each other.
 */

export type PageSend = { machineId: string; pageId: string; state: 'onItsWay' | 'taken' | 'notSent' | 'unchanged' };

const listeners = new Set<(send: PageSend) => void>();

export function onPageSent(listener: (send: PageSend) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function pageSent(send: PageSend): void {
  for (const listener of listeners) listener(send);
}
