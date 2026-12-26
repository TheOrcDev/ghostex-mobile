/**
 * Where the links of a Live page go, for whoever holds its sheet (`PageSheet.tsx` `onOpenLink`): the chat, and the
 * Catch up through the Inbox (`screens/triage/WaitingPage.tsx`).
 */

import { useCallback } from 'react';
import { Linking } from 'react-native';

import type { MachineConnectionTarget } from '../../../machines/credentials';
import { openChatLink } from '../../../links/chatLink';
import { machineTargetFor } from '../../../screens/terminal-screen/session-lookups';
import { classifyMachineLink, visualPageAddress, type ComputerAddress } from '../../../webPreview/machineLinks';
import { useOpenMachineLink } from '../../../webPreview/useOpenMachineLink';
import { useCollapseStore } from '../../../components/sessions/collapseStore';
import { useInventoryStore } from '../../../inventory/store';
import { machineIdOfServer } from '../../../machines/computerIcons';
import { useMachinesStore } from '../../../machines/store';
import { chatMachineLink } from '../../rust/machine-link';
import { machineIdOfGlobalRef } from '../../rust/sessionDirectory';
import { openForkBranch } from '../sessionShell';

const RESTORE_TIMEOUT_MS = 15_000;

/**
 * Opens a session as its tab: the one an agent message card or a mention names, or a page's thread link. One on
 * another computer (`serverId`) opens on that computer when the phone polls it too.
 */
export function openNamedSession(
  machine: MachineConnectionTarget,
  params: unknown,
  show: (message: string, failed: boolean, title: string) => void,
): void {
  const fields = (params ?? {}) as { serverId?: unknown; projectId?: unknown; sessionId?: unknown };
  let target = machine;
  if (typeof fields.serverId === 'string' && fields.serverId.length > 0) {
    const otherId = machineIdOfGlobalRef(`${fields.serverId}:${String(fields.projectId)}:${String(fields.sessionId)}`);
    const other = otherId !== null ? machineTargetFor(otherId) : null;
    if (other === null) {
      show("It's on a computer this phone isn't connected to.", false, "Couldn't open that chat");
      return;
    }
    target = other;
  }
  void openForkBranch(target, params).catch(() =>
    show('Open it from your chat list.', true, "Couldn't open that chat"),
  );
}

/**
 * A project the chat links (`openProject`): unfolded in the sessions list of the computer it is on, opened again first
 * when it is closed there. False when this phone doesn't have that computer.
 */
export function showNamedProject(params: unknown): boolean {
  const { serverId, projectId } = (params ?? {}) as { serverId?: unknown; projectId?: unknown };
  const machineId = typeof serverId === 'string' ? machineIdOfServer(serverId) : '';
  const { machines, selectMachine } = useMachinesStore.getState();
  const machine = machines.find((candidate) => candidate.id === machineId);
  if (machine === undefined) return false;
  void chatMachineLink(machine)
    .request('restoreRecentProject', { projectId }, RESTORE_TIMEOUT_MS)
    .then(() => useInventoryStore.getState().refreshMachineFresh(machine))
    .catch(() => undefined);
  if (typeof projectId === 'string') {
    const { expandedProjectsByMachine, toggleProject } = useCollapseStore.getState();
    // As `projectKeyForSession` names it (contract/grouping.ts).
    const key = `id:${projectId}`;
    if (!expandedProjectsByMachine[machineId]?.includes(key)) toggleProject(machineId, key);
  }
  selectMachine(machineId);
  return true;
}

/**
 * A link the page followed: another page replaces it, a web address goes to the phone's browser
 * with the page left open, and a thread, or an address or file on the computer, closes the sheet and
 * opens where the chat would open it (the desktop's page window does the same).
 */
export function usePageLinks(
  machine: MachineConnectionTarget,
  projectId: string,
  setPage: (page: ComputerAddress | null) => void,
  show: (message: string, error: boolean, title?: string) => void,
): (url: string) => void {
  const openMachineLink = useOpenMachineLink();
  return useCallback(
    (url: string) => {
      const next = visualPageAddress(url);
      if (next !== null) {
        setPage(next);
        return;
      }
      // The thread that works on a card the reader sent on its own: its chat opens here, not through the website.
      if (openChatLink(url)) {
        setPage(null);
        return;
      }
      if (classifyMachineLink(url).kind === 'web') {
        void Linking.openURL(url).catch(() => undefined);
        return;
      }
      setPage(null);
      openMachineLink(machine.id, url, { projectId, notify: show });
    },
    [machine, openMachineLink, projectId, setPage, show],
  );
}
