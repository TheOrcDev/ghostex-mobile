/**
 * The Undo toast a chat extension's answer asks for (gx-chat-core `chatExtensionUndo`): raised once per `id`, for the
 * time the core says is left, and its Undo sends the core's command, as the desktop's toast does
 * (`native_chat/chat_extensions.rs` `sync_chat_extension_undo_toast`).
 */

import { useEffect, useRef } from 'react';

import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';

/** How long the toast shows when the core gives no time left (desktop `UNDO_TOAST_MS`). */
const UNDO_TOAST_MS = 8_000;

export function useChatExtensionUndo(
  chat: RustChat,
  undo: ChatDocument['chatExtensionUndo'] | null,
  showUndo: (message: string, durationMs: number, undo: () => void) => void,
): void {
  const raised = useRef<number | null>(null);
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const id = undo?.id ?? null;
  useEffect(() => {
    if (undo === null || undo === undefined || raised.current === undo.id) return;
    raised.current = undo.id;
    const command = undo.command;
    showUndo(undo.text, undo.remainingMs > 0 ? undo.remainingMs : UNDO_TOAST_MS, () =>
      chatRef.current.dispatch(command),
    );
    // Raised once per id: the toast keeps its own clock while `remainingMs` counts down.
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
}
