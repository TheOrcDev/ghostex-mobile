/**
 * A new chat in a picked project, started from a screen the Sessions screen does not draw: "New chat in…" on the
 * share picker (`ShareToChatScreen`). The Sessions screen is the stack's root and owns the flow that creates a chat,
 * so it registers this on mount, as it does its New session (`newSessionOpener.ts`).
 */

/** The project on its computer, as the project list names it. */
export type NewChatPlace = { machineId: string; projectId: string; connected: boolean; label: string };

export type NewChatRequest = {
  /** False once the asking screen went away or moved on: a chat created after that is not opened. */
  stillWanted: () => boolean;
  /** The chat exists and opens next; its session id. */
  onCreated: (sessionId: string) => void;
};

/** Answers null when the chat opened (or nobody waits for it any more), else the sentence saying why it did not. */
export type NewChatOpener = (place: NewChatPlace, request: NewChatRequest) => Promise<string | null>;

let opener: NewChatOpener | null = null;

/** Registers the Sessions screen's opener; the returned function unregisters it. */
export function setNewChatOpener(next: NewChatOpener): () => void {
  opener = next;
  return () => {
    if (opener === next) opener = null;
  };
}

/** The registered opener, or null while no Sessions screen is mounted. */
export function newChatOpener(): NewChatOpener | null {
  return opener;
}
