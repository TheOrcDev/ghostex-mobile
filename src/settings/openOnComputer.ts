/** Opens a setting only the computer has in Ghostex there: Settings search's button, and No project's Configure. */

import { chatMachineLink } from '../chat/rust/machine-link';
import { showToast } from '../components/common/appToast';
import { SettingsSearchCopy } from '../copy';
import { machineName, type MachineRecord } from '../machines/store';
import { COMPUTER_ONLY_SETTINGS, type ComputerOnlySetting } from '../screens/settings/search/computerOnlySettings.generated';

/** Over the 15 seconds the computer gives its window to answer. */
const CALL_TIMEOUT_MS = 20_000;

/** What became of it; the words are `SettingsSearchCopy.computerOpened`. */
export type OpenedOnComputer = 'opened' | 'unreached' | 'old' | 'closed';

export async function openOnComputer(machine: MachineRecord, setting: ComputerOnlySetting): Promise<OpenedOnComputer> {
  const answer = await chatMachineLink(machine)
    .rpc(
      'dispatchRendererCommand',
      {
        action: 'openSettings',
        // Its page, narrowed to the row by the row's name; a page's own entry opens the whole page.
        payload: setting.key.startsWith('page:')
          ? { tab: setting.tab }
          : { tab: setting.tab, searchQuery: setting.title },
      },
      CALL_TIMEOUT_MS,
    )
    .catch(() => null);
  if (answer === null || answer.error?.code === 'unreachable') return 'unreached';
  // The window's own refusal comes inside an answered call: `{ ok: false, error }`.
  const result = (answer.result ?? {}) as { ok?: boolean; error?: string };
  const refusal = answer.error?.message ?? (result.ok === false ? (result.error ?? '') : null);
  if (refusal === null) return 'opened';
  return /^(unsupported|invalid)/iu.test(refusal) ? 'old' : 'closed';
}

/** No project's Configure: the folder its chats start in, which this phone can't change. */
export async function openNoProjectFolder(machine: MachineRecord): Promise<void> {
  const setting = COMPUTER_ONLY_SETTINGS.find((entry) => entry.key === 'noProjectChatsFolder');
  if (setting === undefined) return;
  const say = (state: 'opening' | OpenedOnComputer) =>
    showToast(SettingsSearchCopy.computerOpened[state](machineName(machine)), {
      title: SettingsSearchCopy.computerPlace(setting.page, setting.system),
      error: state !== 'opening' && state !== 'opened',
    });
  say('opening');
  say(await openOnComputer(machine, setting));
}
