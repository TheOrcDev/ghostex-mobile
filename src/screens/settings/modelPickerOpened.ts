/**
 * A Settings model sheet opened, or moved to another agent's tab: the computer reads that agent's model list from its
 * CLI again in the background (`/api/agentModelPickerOpened`), then the sheet asks for its rows again. The sheet shows
 * the list it has meanwhile. The computer keeps the minimum gap between reads; a Ghostex without the call changes
 * nothing. The chat's own sheet does this in the chat core.
 *
 * SEE-ALSO: server/src/agent_model_reads.rs (the user's decision),
 * packages/gx-chat-core/src/menus/picker/refresh.rs (`opened`).
 */
import type { MachineRecord } from '../../machines/store';
import { chatMachineLink } from '../../chat/rust/machine-link';

/** Reading Claude's list opens its own picker in a hidden terminal on the computer. */
const READ_TIMEOUT_MS = 120_000;

/**
 * `told` holds the tab the computer was last told is open; the caller clears it when the sheet opens and closes, so an
 * answer for a sheet that has closed or moved on is dropped.
 */
export function modelPickerOpened(
  machine: MachineRecord,
  menu: Record<string, unknown>,
  told: { current: string | null },
  readAgain: () => void,
): void {
  const tab = menu.tab;
  if (typeof tab !== 'string' || told.current === tab) return;
  told.current = tab;
  const refresh = menu.refresh as { available?: unknown } | null | undefined;
  if (refresh?.available !== true) return;
  void chatMachineLink(machine)
    .rpc('agentModelPickerOpened', { agent: tab, wait: true }, READ_TIMEOUT_MS)
    .then((answer) => {
      const result = answer.error === null ? (answer.result as { reading?: unknown } | null) : null;
      if (result?.reading === true && told.current === tab) readAgain();
    })
    .catch(() => undefined);
}
