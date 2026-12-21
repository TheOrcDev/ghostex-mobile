/**
 * The folder new No project chats start in on a computer (`noProjectChatsFolder` in its shared settings), read and
 * changed from the phone.
 *
 * CDXC:Projects 2026-12-15 SEE-ALSO: server/src/no_project/project.rs `place_home_cwd` in the Ghostex repo, where the
 * decision is (GitHub #1610). The desktop shows the same field under Settings › Projects › Global settings; the phone
 * shows it on Settings › Chat for the computer picked there, only on a computer whose Ghostex sends the
 * `noProjectChatsFolder` capability. The phone has no folder picker for the computer's disk, so the folder is typed
 * (`~` is that computer's home folder).
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import { machineNameById } from '../machines/store';

const CALL_TIMEOUT_MS = 12_000;

export const NO_PROJECT_CHATS_FOLDER_SETTING = 'noProjectChatsFolder';
const CAPABILITY = 'noProjectChatsFolder';

export type NoProjectChatsFolderReading =
  | { kind: 'value'; folder: string }
  /** The computer's Ghostex predates the setting: the phone offers an update instead. */
  | { kind: 'unsupported' }
  | { kind: 'failed'; message: string };

export async function readNoProjectChatsFolder(machine: MachineConnectionTarget): Promise<NoProjectChatsFolderReading> {
  const computer = machineNameById(machine.id);
  const link = chatMachineLink(machine);
  const route = await link.routeOrRepair();
  if (route === 'legacy') return { kind: 'unsupported' };
  if (route !== 'socket') {
    return { kind: 'failed', message: `Couldn't reach Ghostex on ${computer}; try again in a moment.` };
  }
  const caps = link.capabilities();
  if (caps === null || !caps.includes(CAPABILITY)) return { kind: 'unsupported' };
  const answer = await link.rpc('readSharedSettings', {}, CALL_TIMEOUT_MS);
  if (answer.error !== null) return { kind: 'failed', message: answer.error.message };
  const settings = (answer.result as { settings?: Record<string, unknown> } | null | undefined)?.settings;
  const value = settings?.[NO_PROJECT_CHATS_FOLDER_SETTING];
  return { kind: 'value', folder: typeof value === 'string' ? value : '' };
}

/** Saves `folder` (blank: the home folder) and returns why it failed, or null. */
export async function saveNoProjectChatsFolder(
  machine: MachineConnectionTarget,
  folder: string,
): Promise<string | null> {
  const answer = await chatMachineLink(machine).rpc(
    'dispatchRendererCommand',
    {
      action: 'updateSettingsPatch',
      payload: {
        patch: { [NO_PROJECT_CHATS_FOLDER_SETTING]: folder.trim() },
        source: 'mobile:noProjectChatsFolder',
      },
    },
    CALL_TIMEOUT_MS,
  );
  return answer.error === null ? null : answer.error.message;
}
