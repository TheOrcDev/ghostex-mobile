/**
 * Whether Autopilot covers a project, for the project menu's More › Autopilot row: read from the project's own computer
 * (`/api/autopilot`, server/src/server/autopilot_http.rs) when a project menu opens, and switched there (`setProject`).
 * The desktop gets the same yes or no with each project; the phone's session list doesn't carry it, so it is asked for.
 *
 * CDXC:Autopilot 2026-12-24 SEE-ALSO: packages/gx-core/src/sidebar_menu/project.rs in the main repo (the user's decision
 * and the desktop's row): shown only while Autopilot is on and goes by project, never for a worktree, which follows its
 * main project. An older computer answers nothing here, so its projects have no row.
 */
import { create } from 'zustand';

import { chatMachineLink, unreachableMessage } from '../chat/rust/machine-link';
import { showToast } from '../components/common/appToast';
import { ProjectAutopilotCopy } from '../copy';
import { machineName, type MachineRecord } from './store';

const METHOD = 'autopilot';
const TIMEOUT_MS = 15_000;

/** Each computer's projects by id, true while Autopilot covers it; no entry while it has no row to show. */
type ProjectsIn = Readonly<Record<string, boolean>>;

export const useProjectAutopilotStore = create<{ byMachineId: Record<string, ProjectsIn | undefined> }>(() => ({
  byMachineId: {},
}));

/** The projects in `read`'s answer, or undefined while Autopilot is off or goes by session. */
export function projectsInAutopilot(answer: unknown): ProjectsIn | undefined {
  const view = answer as { config?: { enabled?: unknown; scope?: unknown }; projects?: unknown } | null;
  if (view?.config?.enabled !== true || view.config.scope === 'sessions' || !Array.isArray(view.projects)) {
    return undefined;
  }
  const projects: Record<string, boolean> = {};
  for (const project of view.projects) {
    if (typeof project?.projectId === 'string' && typeof project.in === 'boolean') {
      projects[project.projectId] = project.in;
    }
  }
  return projects;
}

function keep(machineId: string, projects: ProjectsIn | undefined): void {
  useProjectAutopilotStore.setState((state) => ({ byMachineId: { ...state.byMachineId, [machineId]: projects } }));
}

/** Reads the computer's projects; keeps what is known when it doesn't answer. */
export async function refreshProjectAutopilot(machine: MachineRecord): Promise<void> {
  const link = chatMachineLink(machine);
  if ((await link.route()) !== 'socket') return;
  const answer = await link.rpc(METHOD, { op: 'read', limit: 1 }, TIMEOUT_MS);
  if (answer.error === null) keep(machine.id, projectsInAutopilot(answer.result));
}

/** Takes the project (and its worktrees) out of Autopilot, or puts it back. */
export async function setProjectAutopilot(
  machine: MachineRecord,
  projectId: string,
  on: boolean,
): Promise<void> {
  const answer = await chatMachineLink(machine)
    .rpc(METHOD, { op: 'setProject', projectId, on }, TIMEOUT_MS)
    .catch(() => null);
  if (answer === null || answer.error !== null) {
    showToast(
      answer === null || answer.error?.code === 'unreachable'
        ? unreachableMessage(machineName(machine))
        : ProjectAutopilotCopy.failed,
      { error: true, title: ProjectAutopilotCopy.failedTitle },
    );
    return;
  }
  keep(machine.id, projectsInAutopilot(answer.result));
  showToast(on ? ProjectAutopilotCopy.on : ProjectAutopilotCopy.off);
}
