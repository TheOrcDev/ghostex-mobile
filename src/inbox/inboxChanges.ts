/**
 * A computer said its Inbox changed, or its live channel opened (`notifications/feedStore.ts`): the Inbox reads it
 * again (`store.ts`). On its own so the two stores do not import each other.
 */

const listeners = new Set<(machineId: string) => void>();

export function onInboxChanged(listener: (machineId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function inboxChanged(machineId: string): void {
  for (const listener of listeners) listener(machineId);
}
