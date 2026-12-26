/** What Try again runs for a chat that could not be made, by its id in `startingChats.ts`. */

const retries = new Map<string, () => void>();

export function onStartingChatRetry(id: string, run: () => void): void {
  retries.set(id, run);
}

export function forgetStartingChatRetry(id: string): void {
  retries.delete(id);
}

export function retryStartingChat(id: string): void {
  retries.get(id)?.();
}
