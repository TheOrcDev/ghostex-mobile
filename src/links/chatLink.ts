/**
 * A chat's copied link (`https://ghostex.dev/open/session#<Global Ref>`) tapped inside Ghostex opens that chat here,
 * instead of the website's page. Links from other apps still open the website.
 *
 * CDXC:OsIntegration 2026-12-24 WHY:
 * The desktop's rule for these links (user, GitHub issue #373) holds here too: a link "must only focus or offer to
 * restore, and never type, run, start an agent, or restore without the prompt". So a sleeping chat that opens in its
 * terminal, whose opening starts its agent, asks first, and a closed one offers to restore; a chat that opens in Chat
 * View starts nothing by being shown.
 * SEE-ALSO: packages/gx-core/src/session_deep_link.rs in the Ghostex repo (the desktop's rule and words),
 * src/screens/sessions-screen/sessionMention.ts (Copy Link and the link's grammar).
 */

import { openDeepLink } from '../app/deepLinks';
import { sessionDeepLink } from '../app/deepLinkHandler';
import { machineIdOfGlobalRef } from '../chat/rust/sessionDirectory';
import { serverOfRef } from '../chat/native/transcript/mentionedSession';
import { showAlert } from '../components/common/dialog/alert';
import type { GhostexSession } from '../contract/mobileSummary/session';
import { ChatLinkCopy } from '../copy/chatLink';
import { useInventoryStore } from '../inventory/store';
import { machineDisplayLabel, useMachinesStore, type MachineRecord } from '../machines/store';
import { isSessionLinkText, sessionOfLinkText } from '../screens/sessions-screen/sessionMention';
import { machineRecordFor, sessionOpensInChatView } from '../screens/terminal-screen/session-lookups';
import { fetchClosedSessions, restoreClosedSession } from '../sessions/closedSessions';
import type { ClosedSession } from '../sessions/sessionSearch';
import { useSyncedEntriesStore } from '../settingsSync/syncedEntries';
import { attachSessionKey } from '../terminal/sessions';

type LinkedChat = { serverId: string; projectId: string; sessionId: string };

/** The link being looked up: a second tap on it meanwhile asks nothing twice. */
let looking: string | null = null;

/** Opens the chat `url` links to and answers true, or answers false when `url` is no chat link. */
export function openChatLink(url: string): boolean {
  if (!isSessionLinkText(url)) return false;
  const chat = sessionOfLinkText(url);
  if (chat === null) {
    showAlert(ChatLinkCopy.brokenTitle, ChatLinkCopy.broken);
    return true;
  }
  if (looking === url) return true;
  looking = url;
  void openLinkedChat(chat)
    .catch(() => showAlert(ChatLinkCopy.unansweredTitle, ChatLinkCopy.unanswered))
    .finally(() => {
      looking = null;
    });
  return true;
}

async function openLinkedChat(chat: LinkedChat): Promise<void> {
  if (openListedChat(chat)) return;
  const machine = machineOfServer(chat.serverId);
  if (machine === null) {
    // A computer that never answered this phone cannot be ruled out, so it is named.
    const unknown = useMachinesStore
      .getState()
      .machines.filter((entry) => entry.disabled !== true && !isConnected(entry.id))
      .map(machineDisplayLabel);
    showAlert(
      ChatLinkCopy.elsewhereTitle,
      unknown.length === 0 ? ChatLinkCopy.elsewhere : `${ChatLinkCopy.elsewhereMaybe}\n${unknown.join('\n')}`,
    );
    return;
  }
  // The chat may be newer than the list this phone holds.
  if (machine.disabled !== true) await useInventoryStore.getState().refreshMachineFresh(machine);
  if (openListedChat(chat)) return;
  if (!isConnected(machine.id)) {
    showAlert(ChatLinkCopy.notConnectedTitle, `${machineDisplayLabel(machine)}\n${ChatLinkCopy.notConnected}`);
    return;
  }
  const closed = (await fetchClosedSessions(machine, chat.sessionId, Date.now(), chat.projectId)).find(
    (entry) => entry.projectId === chat.projectId && entry.sessionId === chat.sessionId,
  );
  if (closed === undefined) showAlert(ChatLinkCopy.goneTitle, ChatLinkCopy.gone);
  else offerRestore(machine, closed);
}

/** Opens the chat when a computer's list holds it (asking first when that starts its agent); false when none does. */
function openListedChat(chat: LinkedChat): boolean {
  const globalRef = `${chat.serverId}:${chat.projectId}:${chat.sessionId}`;
  const machineId = machineIdOfGlobalRef(globalRef);
  const session =
    machineId === null
      ? undefined
      : useInventoryStore
          .getState()
          .inventoriesByMachineId[machineId]?.summary?.sessions.find((entry) => entry.globalRef === globalRef);
  if (machineId === null || session === undefined) return false;
  const title = session.displayTitle || session.title;
  const open = (): void => openDeepLink(sessionDeepLink({ machineId, sessionId: session.sessionId, title }));
  if (openingStartsAgent(machineId, session)) {
    showAlert(ChatLinkCopy.startTitle, named(title, machineId, ChatLinkCopy.start), [
      { text: ChatLinkCopy.cancel, style: 'cancel' },
      { text: ChatLinkCopy.open, onPress: open },
    ]);
  } else open();
  return true;
}

function openingStartsAgent(machineId: string, session: GhostexSession): boolean {
  const asleep = session.nonCliMode !== true && (session.isSleeping || session.status === 'sleeping');
  return asleep && !sessionOpensInChatView(attachSessionKey(machineId, session.sessionId), session);
}

function offerRestore(machine: MachineRecord, closed: ClosedSession): void {
  const title =
    [closed.displayTitle, closed.primaryTitle, closed.terminalTitle, closed.title].find((value) => value.length > 0) ??
    '';
  if (!closed.isRestorable) {
    showAlert(ChatLinkCopy.cannotRestoreTitle, named(title, machine.id, ChatLinkCopy.cannotRestore));
    return;
  }
  const restore = async (): Promise<void> => {
    const restored = await restoreClosedSession(machine, closed);
    openDeepLink(sessionDeepLink({ machineId: machine.id, sessionId: restored.sessionId, title }));
  };
  showAlert(ChatLinkCopy.restoreTitle, named(title, machine.id, ChatLinkCopy.restore), [
    { text: ChatLinkCopy.cancel, style: 'cancel' },
    {
      text: ChatLinkCopy.restoreButton,
      onPress: () => void restore().catch(() => showAlert(ChatLinkCopy.restoreFailedTitle, ChatLinkCopy.restoreFailed)),
    },
  ]);
}

/** The chat's and its computer's name over the sentence. */
function named(title: string, machineId: string, sentence: string): string {
  const machine = machineRecordFor(machineId);
  const line = [title.trim(), machine === null ? '' : machineDisplayLabel(machine)]
    .filter((part) => part.length > 0)
    .join(' · ');
  return line.length > 0 ? `${line}\n${sentence}` : sentence;
}

/** The saved computer whose gxserver is `serverId`: by the chats it lists, else by its last settings exchange. */
function machineOfServer(serverId: string): MachineRecord | null {
  for (const [machineId, inventory] of Object.entries(useInventoryStore.getState().inventoriesByMachineId)) {
    if ((inventory.summary?.sessions ?? []).some((session) => serverOfRef(session.globalRef) === serverId)) {
      return machineRecordFor(machineId);
    }
  }
  const synced = Object.entries(useSyncedEntriesStore.getState().serverIdByMachine).find(([, id]) => id === serverId);
  return synced === undefined ? null : machineRecordFor(synced[0]);
}

function isConnected(machineId: string): boolean {
  const inventory = useInventoryStore.getState().inventoriesByMachineId[machineId];
  return inventory !== undefined && inventory.hasLoaded && inventory.lastError === null;
}
