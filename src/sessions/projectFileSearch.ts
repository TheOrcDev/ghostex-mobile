/**
 * The Files group of the sessions search: the files of every project on the computers the search covers whose names
 * match what was typed. Each computer's gxserver lists and ranks its own projects' files (`searchProjectFiles`, the
 * request behind Quick Access's Files tab on the desktop); this only asks, keeps each project's best few and puts
 * them in one list. A computer that cannot answer (its Ghostex is too old, or it is out of reach) has no files here,
 * and the search shows its sessions as before.
 *
 * CDXC:AppModal 2026-12-24 SEE-ALSO: packages/gx-core/src/quick_access/files.rs in the main repo (the desktop's Files
 * tab and the user's decision, with the phone's part of it).
 */

import { sessionChatRpc } from '../chat/rust/transport';
import { isHiddenProject } from '../contract/gbotsFilter';
import type { GhostexProject } from '../contract/mobileSummary';
import { isRecord } from '../docs/entries';
import { baseName, joinRemotePath } from '../docs/paths';
import type { MachineConnectionTarget } from '../machines/credentials';

/** Files asked for per project; only the best {@link ROWS_PER_PROJECT} are listed, as in the desktop's other projects. */
const ROWS_PER_PROJECT = 8;
/** The whole group's size: past this a longer word finds the file sooner than scrolling. */
const MAX_ROWS = 30;
/** gxserver searches this many projects per request (server/src/project_file_search.rs). */
const PROJECTS_PER_REQUEST = 64;
const SEARCH_TIMEOUT_MS = 20_000;

export type ProjectFileHit = {
  kind: 'file';
  key: string;
  machineId: string;
  projectId: string;
  projectName: string;
  /** The project's main folder on the computer. */
  projectPath: string;
  name: string;
  /** The folder it is in, seen from the project; '' at its top. */
  folder: string;
  /** Its full path on the computer. */
  path: string;
  /** Its path in the project's main folder; null in one of the project's extra folders. */
  entryPath: string | null;
};

/** The projects of `projects` whose files are searched: the ones the phone lists, but never the home folder. */
function searchedProjects(projects: readonly GhostexProject[]): GhostexProject[] {
  return projects.filter(
    (project) => !isHiddenProject(project) && project.isHome !== true && project.isNoProject !== true,
  );
}

/** `machine`'s files whose names match `query`, best first within each project; none when it cannot answer. */
export async function searchFilesOfProjects(
  machine: MachineConnectionTarget,
  projects: readonly GhostexProject[],
  query: string,
): Promise<ProjectFileHit[]> {
  const searched = searchedProjects(projects).slice(0, PROJECTS_PER_REQUEST);
  if (searched.length === 0) return [];
  const answer = await sessionChatRpc(
    machine,
    'searchProjectFiles',
    { query, limit: ROWS_PER_PROJECT, projectIds: searched.map((project) => project.projectId) },
    SEARCH_TIMEOUT_MS,
  );
  if (answer.error !== null || !isRecord(answer.result) || !Array.isArray(answer.result.projects)) return [];
  const byId = new Map(searched.map((project) => [project.projectId, project]));
  const hits: ProjectFileHit[] = [];
  for (const found of answer.result.projects) {
    if (!isRecord(found) || typeof found.projectId !== 'string' || typeof found.rootPath !== 'string') continue;
    const project = byId.get(found.projectId);
    if (project === undefined || !Array.isArray(found.files)) continue;
    const root = found.rootPath;
    const extraFolder = found.extraFolder === true;
    for (const file of found.files) {
      if (typeof file !== 'string') continue;
      const inside = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
      hits.push({
        kind: 'file',
        key: `file:${machine.id}\u0000${project.projectId}\u0000${root}\u0000${file}`,
        machineId: machine.id,
        projectId: project.projectId,
        projectName: project.name ?? baseName(project.path ?? root),
        projectPath: project.path ?? root,
        name: baseName(file),
        folder: extraFolder ? [baseName(root), inside].filter((part) => part.length > 0).join('/') : inside,
        path: joinRemotePath(root, file),
        entryPath: extraFolder ? null : file,
      });
    }
  }
  return hits;
}

/**
 * Every computer's files as one list: a file whose name is what was typed first, then names that start with it, then
 * names that hold it, then the rest, each in the order its computer ranked them. One file reached through two
 * projects (a project inside another's folder) is listed once.
 */
export function rankFileHits(hits: readonly ProjectFileHit[], query: string): ProjectFileHit[] {
  const term = query.trim().toLowerCase();
  const place = (hit: ProjectFileHit): number => {
    const name = hit.name.toLowerCase();
    if (name === term) return 0;
    if (name.startsWith(term)) return 1;
    return name.includes(term) ? 2 : 3;
  };
  const seen = new Set<string>();
  return hits
    .filter((hit) => {
      const file = `${hit.machineId}\u0000${hit.path}`;
      if (seen.has(file)) return false;
      seen.add(file);
      return true;
    })
    .map((hit, index) => ({ hit, index, place: place(hit) }))
    .sort((left, right) => left.place - right.place || left.index - right.index)
    .slice(0, MAX_ROWS)
    .map(({ hit }) => hit);
}
