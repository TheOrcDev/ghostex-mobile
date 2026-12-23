/**
 * Where the links of a Live page go, for whoever holds its sheet (`PageSheet.tsx` `onOpenLink`): the chat, and the
 * waiting card over the Sessions screen (`screens/triage/WaitingPage.tsx`).
 */

import { useCallback } from 'react';
import { Linking } from 'react-native';

import type { MachineConnectionTarget } from '../../../machines/credentials';
import { sessionOfLinkText } from '../../../screens/sessions-screen/sessionMention';
import { machineTargetFor } from '../../../screens/terminal-screen/session-lookups';
import { classifyMachineLink, visualPageAddress, type ComputerAddress } from '../../../webPreview/machineLinks';
import { useOpenMachineLink } from '../../../webPreview/useOpenMachineLink';
import { machineIdOfGlobalRef } from '../../rust/sessionDirectory';
import { openForkBranch } from '../sessionShell';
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
      const thread = sessionOfLinkText(url);
      if (thread !== null) {
        setPage(null);
        openNamedSession(machine, thread, show);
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
