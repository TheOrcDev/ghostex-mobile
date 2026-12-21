/**
 * Fix it, for a computer short of disk or memory: a new chat on that computer in its No project folder, on the
 * computer's default agent, with the computer's fix message typed in and never sent, then opened. The one entry for
 * the Sessions list's notice, the Notifications list's row and the computer's push (`ghostex://computer-load`).
 *
 * CDXC:Resources 2026-12-16 DECISION: see src/machines/computerLoad.ts. The message (`fixDraft`, written by the
 * computer) has the agent do the clearly safe cleanups itself and put what it is unsure about on a Live page; the phone
 * only types it in, as the desktop does.
 * SEE-ALSO: server/src/computer_load.rs (`fixDraft`), apps/desktop/src/app/computer_load_warning.rs.
 */

import { create } from 'zustand';

import { agentDefaultsFor, refreshAgentDefaults } from '../agents/agentDefaults';
import { fallbackAgent } from '../agents/agentFallback';
import { lookupMachineTarget } from '../analytics/recordEvent';
import { logAppEvent } from '../app/appLog';
import type * as DeepLinksModule from '../app/deepLinks';
import { sessionDeepLink } from '../app/deepLinkHandler';
import { createAgentWithFirstInputDraft, machineAgents, openSessionTab } from '../chat/native/sessionShell';
import { showToast } from '../components/common/appToast';
import { machineShortName } from '../components/sessions/machineNotice';
import { noProjectIdIn } from '../contract/chief';
import { ComputerLoadCopy } from '../copy';
import { useInventoryStore } from '../inventory/store';
import { noteNewSessionIn } from '../screens/sessions-screen/new-session-place';
import { machineRecordFor } from '../screens/terminal-screen/session-lookups';
import {
  computerIsShort,
  noteFixSession,
  readComputerLoad,
  useComputerLoadStore,
  type ComputerLoad,
} from './computerLoad';
import { openComputerResourcesSheet } from './computerResources';
import type { MachineConnectionTarget } from './credentials';

/** The computers whose fix chat is being started now (the notice's button shows a spinner). */
export const useComputerLoadFixStore = create<{ starting: Record<string, true> }>(() => ({ starting: {} }));

function setStarting(machineId: string, on: boolean): void {
  useComputerLoadFixStore.setState((state) => {
    const starting = { ...state.starting };
    if (on) starting[machineId] = true;
    else delete starting[machineId];
    return { starting };
  });
}

/**
 * The computer's reading for Fix it: one read now, so a fix chat started from another device is known, else the kept
 * one (a link that is down, or a computer that predates the endpoint).
 */
async function loadForFix(machineId: string): Promise<ComputerLoad | null> {
  const target = lookupMachineTarget(machineId);
  const fresh = target === null ? null : await readComputerLoad(target).catch(() => null);
  return fresh ?? useComputerLoadStore.getState().byMachineId[machineId]?.load ?? null;
}

/** Opens a session on `machineId`'s session screen, as a tap on its row does. */
async function openFixSession(target: MachineConnectionTarget, sessionId: string, projectId: string): Promise<void> {
  await openSessionTab(target, sessionId, projectId);
  // Required here: the link module requires this one.
  const { openDeepLink } = require('../app/deepLinks') as typeof DeepLinksModule;
  openDeepLink(sessionDeepLink({ machineId: target.id, sessionId }));
}

/**
 * Tap handler for a low-room notice, notification row, or push (`ghostex://computer-load`):
 * - Memory-only low on a computer supporting `/api/readResources` -> opens the live Resources sheet (`Q1778`).
 * - Disk low, combined disk+memory, or older computers -> starts/opens the No project fix chat.
 */
export async function activateComputerLoad(machineId: string): Promise<void> {
  const record = machineRecordFor(machineId);
  if (record === null) return;
  const name = machineShortName(record);
  const load = await loadForFix(machineId);
  if (load?.lowMemory === true && load.lowDisk === false && load.memoryAction === 'resources') {
    openComputerResourcesSheet(machineId, name || load.computerName || 'Resources');
    return;
  }
  await startComputerLoadFix(machineId);
}

/**
 * Starts and opens the fix chat on `machineId`, or opens the one already started while the computer is short
 * (`fixSession`). Says why in a toast when it cannot; never throws. One at a time per computer: a second tap while one
 * runs does nothing.
 *
 * CDXC:Resources 2026-12-16 WHY: whether there is something to fix is `fixDraft`, not `lowDisk`/`lowMemory`, because
 * the computer reports a low the user hid as not low while its fix message stays set.
 */
export async function startComputerLoadFix(machineId: string): Promise<void> {
  const record = machineRecordFor(machineId);
  const target = lookupMachineTarget(machineId);
  if (record === null || target === null) return;
  if (useComputerLoadFixStore.getState().starting[machineId] === true) return;
  const name = machineShortName(record);
  setStarting(machineId, true);
  try {
    const load = await loadForFix(machineId);
    if (load?.fixSession != null) {
      await openFixSession(target, load.fixSession.sessionId, load.fixSession.projectId);
      return;
    }
    const draft = load?.fixDraft ?? null;
    if (draft === null) {
      // Room again (the notice and the row go away by themselves), or a computer that sends no fix message.
      if (load === null) showToast(ComputerLoadCopy.fixFailed(name), { error: true });
      else if (computerIsShort(load)) showToast(ComputerLoadCopy.fixUnavailable(name));
      else showToast(ComputerLoadCopy.roomAgain(name));
      return;
    }
    const inventory = useInventoryStore.getState();
    if (inventory.inventoriesByMachineId[machineId]?.summary == null) await inventory.refreshMachine(record);
    const projectId = noProjectIdIn(useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary);
    await refreshAgentDefaults(target);
    const agent = fallbackAgent(machineAgents(machineId), agentDefaultsFor(machineId));
    if (projectId === null || agent === null) {
      showToast(ComputerLoadCopy.fixFailed(name), { error: true });
      return;
    }
    const sessionId = await createAgentWithFirstInputDraft(target, { projectId, agent, draft });
    noteFixSession(machineId, { projectId, sessionId });
    // As every start notes it (draftProjectChoices.ts), so a Unified filter narrowed by computer or Space shows it.
    noteNewSessionIn(machineId, projectId);
    await openFixSession(target, sessionId, projectId);
    // So the computer's own `fixSession` is kept, and the next Fix it opens this chat.
    void readComputerLoad(target).catch(() => null);
  } catch {
    logAppEvent(`${name}: the low disk or memory fix chat did not start`);
    showToast(ComputerLoadCopy.fixFailed(name), { error: true });
  } finally {
    setStarting(machineId, false);
  }
}
