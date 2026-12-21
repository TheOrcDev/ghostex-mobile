/**
 * What script extensions add to the chat (the Extensions pill's actions, the HTML slots above the chat box) on the
 * chat's computer, handed to the core as `chatExtensionsChanged` (gx-chat-core `extras/chat_extensions.rs`). The
 * phone reads it from the computer's sessions list (`chatExtensions`, optional: an older computer sends none and the
 * chat shows nothing new). The origin is empty: the phone never loads a slot from its address, it asks for the page
 * over the chat link (`native/extensions/ChatExtensionSlots.tsx`).
 */

import { useInventoryStore } from '../../inventory/store';

/** The computer's `chatExtensions`, `{}` while it has none. */
export function machineChatExtensions(machineId: string): Record<string, unknown> {
  return useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary?.chatExtensions ?? {};
}

/** Calls `listener` whenever the computer's `chatExtensions` change. */
export function subscribeChatExtensions(
  machineId: string,
  listener: (extensions: Record<string, unknown>) => void,
): () => void {
  let last = JSON.stringify(machineChatExtensions(machineId));
  return useInventoryStore.subscribe((state, previous) => {
    const nextInv = state.inventoriesByMachineId[machineId];
    const prevInv = previous.inventoriesByMachineId[machineId];
    if (nextInv === prevInv) return;
    if (nextInv?.summary?.chatExtensions === prevInv?.summary?.chatExtensions) return;
    const next = machineChatExtensions(machineId);
    const key = JSON.stringify(next);
    if (key === last) return;
    last = key;
    listener(next);
  });
}
