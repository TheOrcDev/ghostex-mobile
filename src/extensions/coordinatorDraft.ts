/**
 * A sidebar extension's `messageCoordinator` tap: the text goes after what the coordinator's chat box holds, unsent,
 * once the chat the tap opened is ready (gx-chat-core `appendToDraft`, the transcript menu's Add to Chat).
 *
 * CDXC:Extensions 2026-12-18 SEE-ALSO: packages/gx-protocol/src/extension_panel.rs `MessageCoordinatorAction` (the
 * rule), apps/desktop/src/app/native_sidebar/extension_panel/actions.rs (the desktop holds the text the same way).
 */

import { openRustChatHost } from '../chat/rust/host';

const CHECK_EVERY_MS = 250;
/** A sleeping coordinator wakes before its chat box is ready. */
const GIVE_UP_AFTER_MS = 20_000;

export function addToChatDraftWhenReady(
  machineId: string,
  projectId: string,
  sessionId: string,
  text: string,
  onGiveUp: () => void,
): void {
  const started = Date.now();
  const attempt = (): void => {
    const host = openRustChatHost(machineId, projectId, sessionId);
    const composer = host?.getState().composer;
    if (host !== null && composer?.ready === true) {
      host.dispatch({ type: 'appendToDraft', text, draft: composer.text });
      return;
    }
    if (Date.now() - started >= GIVE_UP_AFTER_MS) {
      onGiveUp();
      return;
    }
    setTimeout(attempt, CHECK_EVERY_MS);
  };
  attempt();
}
