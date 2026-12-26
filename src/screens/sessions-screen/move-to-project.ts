/**
 * Move to Project on the phone: a chat in No project moves into one of the computer's projects from its long-press
 * menu (chat/native/chatMove.ts, server/src/no_project/move_chat.rs), then opens where it went.
 *
 * CDXC:Projects 2026-12-25 DECISION:
 * User (Q2817, Q2824): "Make it harder to do by accident", and for a chat in No project "Keep the row in the main menu,
 * but ask once". So it asks, about a working agent when there is one, and offers Undo. Supersedes the move at once with
 * no confirm (Q5262 B).
 *
 * CDXC:Projects 2026-11-27 DECISION:
 * User (Q5262 B, Q5263 A, Q5284 A): the phone lists, starts and moves chats without a project like the desktop. The
 * chat stays the same chat under a new ref (2026-12-23: also for an agent that can't
 * resume its conversation in another folder, which starts there and is given the conversation; it used to start a second
 * chat). Its files stay where they are. The phone's project sheet stands in for the desktop's project submenu, listing only that
 * computer's own projects, since the chat moves on its own computer.
 * SEE-ALSO: apps/desktop/src/app/native_sidebar/move_to_project.rs, packages/gx-core/src/sidebar_menu/menus.rs
 * (`no_project_moves`, the same targets).
 */

import { homeProjectIdIn, noProjectIdIn } from '../../contract/chief';
import { isAutopilotProject } from '../../contract/gbotsFilter';
import type { UnifiedProjectChoice } from '../../contract/unified/choices';
import type { ChatMoveRequest, MoveQuestion } from '../../chat/native/chatMove';
import { useInventoryStore } from '../../inventory/store';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { machineNameById } from '../../machines/store';
import { projectChoicesNow } from './new-session-place';

/** The projects a chat in No project on `machineId` can move to: that computer's own, without No project or home. */
export function moveToProjectChoicesNow(machineId: string): UnifiedProjectChoice[] {
  const summary = useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary ?? null;
  if (summary === null) return [];
  const left = new Set<string>(
    [noProjectIdIn(summary), homeProjectIdIn(summary)].filter((id): id is string => id !== null),
  );
  for (const project of summary.projects) {
    if (isAutopilotProject(project) || project.worktreeParentProjectId.length > 0) left.add(project.projectId);
  }
  return projectChoicesNow(machineId).flatMap((choice) => {
    const here = choice.machines.find((machine) => machine.machineId === machineId);
    if (here === undefined || left.has(here.projectId)) return [];
    return [{ ...choice, machines: [here], selected: 0 }];
  });
}

/** The move of a No project chat to one of its computer's projects, asked about already. */
export function projectMoveRequest(
  machine: MachineConnectionTarget,
  targetProjectId: string,
  question: MoveQuestion,
): ChatMoveRequest {
  return {
    machineId: machine.id,
    projectId: targetProjectId,
    project: '',
    computer: '',
    fromComputer: machineNameById(machine.id),
    stopWorking: question.stopsWork,
    branchesSeen: true,
    askFirst: false,
  };
}
