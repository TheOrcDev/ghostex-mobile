/** What the Space form offers to put in a Space: the computer's project groups and its projects without a group. */

import type { GhostexMobileSummary, GhostexProject } from '../contract/mobileSummary';
import { isAutopilotProject, withoutGbots } from '../contract/gbotsFilter';
import { projectDisplayName } from '../contract/grouping';
import { filterSummaryForWorkspace, projectWorkspaceIdOf } from '../workspaces/workspaceFilter';
import type { SpaceMemberKey } from './spaceDocument';
import { orderedSpaces } from './spaceFilter';

export type SpaceChoice = {
  readonly key: SpaceMemberKey;
  readonly name: string;
  /** A group's projects, by name. */
  readonly projectNames: readonly string[];
  /** The project itself, for its icon; absent for a group. */
  readonly project?: GhostexProject;
  /** The Space it is in now. */
  readonly spaceId?: string;
  readonly spaceName?: string;
};

/**
 * CDXC:Spaces 2026-12-25 SEE-ALSO: packages/gx-core/src/sidebar_view/home_space.rs. Main Hub, chats without a project,
 * GBots and Autopilot's own folder belong to no Space a person makes, a worktree follows its project, and a project in
 * a group follows the group. A Space only takes projects of its own workspace.
 */
export function spaceChoices(whole: GhostexMobileSummary, workspaceId: string | null): SpaceChoice[] {
  const all = withoutGbots(whole);
  const summary = workspaceId === null ? all : filterSummaryForWorkspace(all, workspaceId);
  const spaces = orderedSpaces(all.sidebarSpaces);
  const known = new Set(all.projects.map((project) => project.projectId));
  const projects = summary.projects.filter(
    (project) =>
      project.isHome !== true &&
      project.isNoProject !== true &&
      !isAutopilotProject(project) &&
      !known.has(project.worktreeParentProjectId) &&
      // Another workspace's project shown here through its Space stays with that workspace.
      (workspaceId === null || projectWorkspaceIdOf(all, project.projectId) === workspaceId),
  );
  // The list's own order: the one set by hand first.
  const order = summary.workspaceGroups?.projectOrder ?? [];
  const place = (project: GhostexProject): number => {
    const index = order.indexOf(project.projectId);
    return index < 0 ? order.length : index;
  };
  projects.sort((a, b) => place(a) - place(b));
  const byId = new Map(projects.map((project) => [project.projectId, project]));
  const grouped = new Set<string>();
  const choices: SpaceChoice[] = [];
  for (const collection of all.projectCollections) {
    for (const projectId of collection.projectIds) grouped.add(projectId);
    const members = collection.projectIds.flatMap((projectId) => byId.get(projectId) ?? []);
    if (members.length === 0) continue;
    const space = spaces.find((entry) => entry.memberCollectionIds.includes(collection.collectionId));
    choices.push({
      key: { kind: 'collection', id: collection.collectionId },
      name: collection.title,
      projectNames: members.map(projectDisplayName),
      ...(space === undefined ? {} : { spaceId: space.spaceId, spaceName: space.name }),
    });
  }
  for (const project of projects) {
    if (grouped.has(project.projectId)) continue;
    const space = spaces.find((entry) => entry.memberProjectIds.includes(project.projectId));
    choices.push({
      key: { kind: 'project', id: project.projectId },
      name: projectDisplayName(project),
      projectNames: [],
      project,
      ...(space === undefined ? {} : { spaceId: space.spaceId, spaceName: space.name }),
    });
  }
  return choices;
}
