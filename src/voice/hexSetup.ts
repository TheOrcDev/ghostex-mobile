/**
 * Setting up Hex on a computer from the phone: opens the sheet (`components/machines/HexSetupSheet.tsx`), starts the
 * setup through that computer's gxserver and follows it. The setup runs on the computer, so hiding the sheet or
 * closing the app does not stop it.
 * SEE-ALSO: the desktop's apps/desktop/src/app/hex_setup.rs and gxserver's server/src/managed_tools/hex_setup/.
 */

import { create } from 'zustand';

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import { showToast } from '../components/common/appToast';
import { isDemoMachine } from '../demo/identity';
import type { MachineConnectionTarget } from '../machines/credentials';
import { machineNameById } from '../machines/store';
import { loadDictate } from './dictateSettings';
import { hexSetupPercent, type HexSetupView } from './hexSetupModel';

const ASK_TIMEOUT_MS = 20_000;
const FOLLOW_MS = 1_000;
/** A running setup is followed this long, a slow download included. */
const FOLLOW_LIMIT_MS = 60 * 60_000;

type Action = 'setupState' | 'setup' | 'setupCancel' | 'setupForget';

type HexSetupState = {
  machine: MachineConnectionTarget | null;
  visible: boolean;
  view: HexSetupView | null;
  /** Why the computer couldn't be asked. */
  error: string | null;
};

export const useHexSetupStore = create<HexSetupState>(() => ({
  machine: null,
  visible: false,
  view: null,
  error: null,
}));

/** Goes up with every new request that follows the setup: an older follower stops. */
let follower = 0;

async function ask(
  machine: MachineConnectionTarget,
  action: Action,
  addParts = false,
): Promise<{ view: HexSetupView } | { error: string; outdated: boolean }> {
  try {
    const answer = await chatMachineLink(machine).rpc(
      'managedTools',
      { action, tool: 'hex', ...(addParts ? { addParts } : {}) },
      ASK_TIMEOUT_MS,
    );
    if (answer.error === null) return { view: answer.result as HexSetupView };
    // A computer whose Ghostex predates the setup.
    return { error: answer.error.message, outdated: /unknown tool action/i.test(answer.error.message) };
  } catch {
    return { error: unreachableMessage(machineNameById(machine.id)), outdated: false };
  }
}

const isShown = (machine: MachineConnectionTarget) => useHexSetupStore.getState().machine?.id === machine.id;

function take(machine: MachineConnectionTarget, view: HexSetupView): void {
  const before = useHexSetupStore.getState();
  if (!isShown(machine)) return;
  useHexSetupStore.setState({ view, error: null });
  if (before.view?.running !== true || view.running) return;
  void loadDictate(machine, true);
  if (before.visible) return;
  const computer = machineNameById(machine.id);
  if (view.ready)
    showToast(`Press the microphone in a chat on ${computer}, and talk.`, { title: 'Dictation is ready' });
  // A cancelled setup needs no notice: whoever pressed Cancel knows.
  else if (view.phase === 'failed')
    showToast('Open Settings › Computer › Dictation to see why.', {
      title: `Dictation isn't set up on ${computer}`,
      error: true,
    });
}

/** Sends `first`, then reads the setup until it no longer runs. */
async function follow(machine: MachineConnectionTarget, first: Action, addParts = false): Promise<void> {
  const mine = ++follower;
  const started = Date.now();
  let action = first;
  while (mine === follower && Date.now() - started < FOLLOW_LIMIT_MS) {
    const answer = await ask(machine, action, addParts && action === 'setup');
    if (mine !== follower) return;
    if ('view' in answer) {
      take(machine, answer.view);
      if (!answer.view.running) return;
    } else if (useHexSetupStore.getState().view?.running !== true || action !== 'setupState') {
      useHexSetupStore.setState({ error: answer.error });
      return;
    }
    action = 'setupState';
    await new Promise((resolve) => setTimeout(resolve, FOLLOW_MS));
  }
}

/**
 * Opens the sheet for `machine` where its setup is now. False when that computer's Ghostex is too old for it: the
 * caller does what it did before there was a sheet.
 */
export async function openHexSetup(machine: MachineConnectionTarget): Promise<boolean> {
  if (isDemoMachine(machine)) return false;
  if (!isShown(machine)) useHexSetupStore.setState({ machine, view: null });
  const mine = ++follower;
  const answer = await ask(machine, 'setupState');
  if ('error' in answer && answer.outdated) return false;
  if (mine !== follower) return true;
  useHexSetupStore.setState(
    'view' in answer
      ? { machine, visible: true, view: answer.view, error: null }
      : { machine, visible: true, view: null, error: answer.error },
  );
  if ('view' in answer && answer.view.running) void follow(machine, 'setupState');
  return true;
}

/** Hides the sheet; a running setup carries on and says when it is done. */
export function hideHexSetup(): void {
  useHexSetupStore.setState({ visible: false });
}

/** Install, Continue or Try again; `addParts` lets the computer ask for its password for the missing parts. */
export function startHexSetup(addParts = false): void {
  const { machine } = useHexSetupStore.getState();
  if (machine === null) return;
  useHexSetupStore.setState({ error: null });
  void follow(machine, 'setup', addParts);
}

/** Cancel (keeps what was downloaded) or Remove what's saved. */
export function endHexSetup(action: 'setupCancel' | 'setupForget'): void {
  const { machine } = useHexSetupStore.getState();
  useHexSetupStore.setState({ visible: false, view: null, error: null });
  if (machine !== null) void follow(machine, action).then(() => loadDictate(machine, true));
}

/** How far the setup the phone follows on `machineId` is, 0 to 99; null while none runs. */
export function useHexSetupPercent(machineId: string): number | null {
  return useHexSetupStore((state) =>
    state.machine?.id === machineId && state.view !== null ? hexSetupPercent(state.view) : null,
  );
}
