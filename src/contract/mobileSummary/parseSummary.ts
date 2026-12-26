/**
 * Parsing and normalizing the summary root: projects, launchers, workspaces, Spaces and tags.
 * Part of the mobile summary contract (`./index.ts`).
 */

import { sessionNotesOnIn } from '../../sessions/sessionNotesSwitch';
import { sessionTagsOnIn } from '../../sessions/sessionTagsSwitch';
import { parseExtensionPanels } from '../extensionPanels';
import { parsePathProblem } from '../folderProblem';
import { boolValue, firstNonEmpty, isObject, trimmedValue, type JsonObject } from './json';
import { scanJsonObjects } from './jsonScan';
import { isChosenIcon } from './model';
import type {
  GhostexAgentLauncher,
  GhostexCustomSessionTag,
  GhostexCustomSessionTags,
  GhostexGbotsBot,
  GhostexGbotsComputer,
  GhostexProject,
  GhostexProjectCollection,
  GhostexProjectIcon,
  GhostexQuickAction,
  GhostexRecentProject,
  GhostexSidebarSpace,
  GhostexSidebarSpaces,
  GhostexWorkspace,
  GhostexWorkspaceGroups,
  GhostexWorkspaces,
} from './model';
import { parseSession } from './parseSession';
import type { GhostexMobileSummary, GhostexSession, GhostexSummaryCapabilities } from './session';

const parsedSessionCache = new WeakMap<JsonObject, GhostexSession | null>();
const parsedProjectsCache = new WeakMap<readonly unknown[], GhostexProject[]>();

function parseProjects(value: unknown): GhostexProject[] {
  if (!Array.isArray(value)) return [];
  const cached = parsedProjectsCache.get(value);
  if (cached !== undefined) return cached;
  const projects: GhostexProject[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const projectId = trimmedValue(entry, 'projectId');
    if (projectId.length === 0) continue;
    const path = trimmedValue(entry, 'path');
    projects.push({
      projectId,
      name: trimmedValue(entry, 'name'),
      path,
      isHome: entry.isHome === true,
      isNoProject: entry.isNoProject === true ? true : undefined,
      gbotsProject: entry.gbotsProject === true || isObject(entry.gbotsBot) ? true : undefined,
      gbotsBot: parseGbotsBot(entry.gbotsBot),
      autopilotSupervisorProject: entry.autopilotSupervisorProject === true ? true : undefined,
      icon: parseProjectIcon(entry),
      themeColor: normalizedHexColor(trimmedValue(entry, 'themeColor')),
      worktreeParentProjectId: isObject(entry.worktree) ? trimmedValue(entry.worktree, 'parentProjectId') : '',
      workMode: entry.workMode === true,
      workLinear: entry.workLinear === true,
      workGithubOff: entry.workGithubOff === true,
      workTracker: entry.workTracker === 'github' || entry.workTracker === 'linear' ? entry.workTracker : undefined,
      worktree: isObject(entry.worktree)
        ? { name: trimmedValue(entry.worktree, 'name'), branch: trimmedValue(entry.worktree, 'branch') }
        : undefined,
      repos: parseRepoNames(entry.repos),
      workspaceId: trimmedValue(entry, 'workspaceId') || undefined,
      everyWorkspace: entry.everyWorkspace === true ? true : undefined,
      gitRemoteOriginUrl: trimmedValue(entry, 'gitRemoteOriginUrl') || undefined,
      gitProvider: trimmedValue(entry, 'gitProvider') || undefined,
      gitWorkTree: 'gitRemoteOriginUrl' in entry,
      gitRepositoryRootPath: trimmedValue(entry, 'gitRepositoryRootPath') || undefined,
      pathState: trimmedValue(entry, 'pathState') || undefined,
      pathProblem: parsePathProblem(entry.pathProblem),
      extraFolders: parseExtraFolders(entry.extraFolders),
    });
  }
  showChosenIconsOnWorktrees(projects);
  parsedProjectsCache.set(value, projects);
  return projects;
}

/**
 * A worktree shows the icon chosen for its project, whatever logo was found in the folder: it has no Edit Project of its
 * own. The desktop's half is `for_worktree_of` in packages/gx-core/src/sidebar_view/projects.rs.
 */
function showChosenIconsOnWorktrees(projects: GhostexProject[]): void {
  const byId = new Map(projects.map((project) => [project.projectId, project]));
  for (const project of projects) {
    const parent = byId.get(project.worktreeParentProjectId);
    if (parent === undefined || !isChosenIcon(parent.icon)) continue;
    const { imageDataUrl, chosenIconRef, letter, glyph, glyphColor } = parent.icon;
    project.icon = { ...project.icon, imageDataUrl, chosenIconRef, letter, letterOf: parent.name, glyph, glyphColor };
  }
}

/** `extraFolders: [path, …]`, the non-empty strings kept, or undefined when there are none. */
function parseExtraFolders(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const folders = value.flatMap((folder) =>
    typeof folder === 'string' && folder.trim().length > 0 ? [folder.trim()] : [],
  );
  return folders.length > 0 ? folders : undefined;
}

/** `repos: [{name, rel, kind}]` to the repos' names, or undefined when the project has one repo. */
function parseRepoNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names = value.flatMap((repo) => (isObject(repo) && typeof repo.name === 'string' ? [repo.name] : []));
  return names.length > 1 ? names : undefined;
}

function parseGbotsBot(value: unknown): GhostexGbotsBot | undefined {
  if (!isObject(value)) return undefined;
  const id = trimmedValue(value, 'id');
  if (id.length === 0) return undefined;
  const departmentId = trimmedValue(value, 'departmentId');
  return {
    id,
    name: trimmedValue(value, 'name') || id,
    title: trimmedValue(value, 'title'),
    icon: trimmedValue(value, 'icon'),
    color: trimmedValue(value, 'color'),
    colorHex: normalizedHexColor(trimmedValue(value, 'colorHex')),
    agentId: trimmedValue(value, 'agentId'),
    departmentId: departmentId.length > 0 ? departmentId : undefined,
    departmentName: departmentId.length > 0 ? trimmedValue(value, 'departmentName') || undefined : undefined,
    departmentIcon: departmentId.length > 0 ? trimmedValue(value, 'departmentIcon') || undefined : undefined,
    departmentOrder:
      departmentId.length > 0 && typeof value.departmentOrder === 'number' ? value.departmentOrder : undefined,
    isLead: value.isLead === true ? true : undefined,
    paused: value.paused === true ? true : undefined,
    computer: parseGbotsComputer(value.computer),
    face: trimmedValue(value, 'face') || undefined,
    picture: /^data:image\/(png|jpeg|webp);base64,/.test(trimmedValue(value, 'picture'))
      ? trimmedValue(value, 'picture')
      : undefined,
    pinned: value.pinned === true ? true : undefined,
    nextRun: parseGbotsNextRun(value.nextRun),
  };
}

function parseGbotsNextRun(value: unknown): GhostexGbotsBot['nextRun'] {
  if (!isObject(value)) return undefined;
  const at = trimmedValue(value, 'at');
  if (at.length === 0 || Number.isNaN(Date.parse(at))) return undefined;
  return { at, name: trimmedValue(value, 'name'), schedule: trimmedValue(value, 'schedule') };
}

function parseGbotsComputer(value: unknown): GhostexGbotsComputer | undefined {
  if (!isObject(value)) return undefined;
  const kind = trimmedValue(value, 'kind');
  return {
    kind: kind === 'computer' || kind === 'cloudBox' ? kind : 'this',
    name: trimmedValue(value, 'name'),
    computerUse: value.computerUse === true,
  };
}

/**
 * `identityIcon.icon` on the wire is either { kind: "image", dataUrl } or
 * { kind: "tabler", icon, color? } (packages/shared/workspace-project-appearance.ts).
 * The legacy flat `iconDataUrl` is the same user-attached image from older
 * daemons, so it feeds the same slot.
 */
function parseProjectIcon(entry: Record<string, unknown>): GhostexProjectIcon {
  const icon = isObject(entry.icon) ? entry.icon : null;
  const kind = icon === null ? '' : trimmedValue(icon, 'kind');
  const worktree = entry.worktree;
  return {
    imageDataUrl: firstNonEmpty(
      kind === 'image' && icon !== null ? trimmedValue(icon, 'dataUrl') : '',
      trimmedValue(entry, 'iconDataUrl'),
    ),
    chosenIconRef: trimmedValue(entry, 'iconRef'),
    discoveredIconDataUrl: trimmedValue(entry, 'discoveredIconDataUrl'),
    discoveredIconRef: trimmedValue(entry, 'discoveredIconRef'),
    letter: kind === 'letter',
    glyph: kind === 'tabler' && icon !== null ? trimmedValue(icon, 'icon') : '',
    glyphColor: (kind === 'tabler' || kind === 'letter') && icon !== null ? normalizedHexColor(trimmedValue(icon, 'color')) : '',
    isWorktree:
      isObject(worktree) || (typeof worktree === 'string' && worktree.trim().length > 0 && worktree.trim() !== 'null'),
  };
}

/** "#rgb"/"#rrggbb" only; anything else becomes "" so it can never reach a style. */
function normalizedHexColor(value: string): string {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) ? value : '';
}

export function parseRecentProjects(value: unknown): GhostexRecentProject[] {
  if (!Array.isArray(value)) return [];
  const projects: GhostexRecentProject[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const projectId = trimmedValue(entry, 'projectId');
    if (projectId.length === 0) continue;
    const rawCount = entry.sessionCount;
    projects.push({
      projectId,
      title: trimmedValue(entry, 'title'),
      path: trimmedValue(entry, 'path'),
      sessionCount: typeof rawCount === 'number' && Number.isFinite(rawCount) ? Math.max(0, rawCount) : 0,
    });
  }
  return projects;
}

function parseAgents(value: unknown): GhostexAgentLauncher[] {
  if (!Array.isArray(value)) return [];
  const agents: GhostexAgentLauncher[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const agentId = trimmedValue(entry, 'agentId');
    if (agentId.length === 0) continue;
    const defaultModel = trimmedValue(entry, 'defaultModel');
    const defaultModelLabel = trimmedValue(entry, 'defaultModelLabel');
    const defaultEffort = trimmedValue(entry, 'defaultEffort');
    const defaultEffortLabel = trimmedValue(entry, 'defaultEffortLabel');
    const nonCliMode = entry.nonCliMode === true;
    agents.push({
      agentId,
      icon: trimmedValue(entry, 'icon'),
      name: trimmedValue(entry, 'name'),
      ...(defaultModel.length > 0 ? { defaultModel } : {}),
      ...(defaultModelLabel.length > 0 ? { defaultModelLabel } : {}),
      ...(defaultEffort.length > 0 ? { defaultEffort } : {}),
      ...(defaultEffortLabel.length > 0 ? { defaultEffortLabel } : {}),
      ...(nonCliMode ? { nonCliMode: true } : {}),
    });
  }
  return agents;
}

/** One action list, project or global: the runnable types only, with the fields the computer sends. */
function parseQuickActions(value: unknown): GhostexQuickAction[] {
  if (!Array.isArray(value)) return [];
  const actions: GhostexQuickAction[] = [];
  for (const entry of value) {
    if (!isObject(entry)) continue;
    const actionType = trimmedValue(entry, 'actionType').toLowerCase();
    if (actionType !== 'browser' && actionType !== 'terminal') continue;
    actions.push({
      actionType,
      commandId: trimmedValue(entry, 'commandId'),
      url: trimmedValue(entry, 'url'),
      icon: trimmedValue(entry, 'icon'),
      name: trimmedValue(entry, 'name'),
    });
  }
  return actions;
}

function parseQuickActionsByProject(value: unknown): Record<string, GhostexQuickAction[]> {
  if (!isObject(value)) return {};
  const byProject: Record<string, GhostexQuickAction[]> = {};
  for (const rawProjectId of Object.keys(value)) {
    const projectId = rawProjectId.trim();
    if (projectId.length === 0) continue;
    const actions = parseQuickActions(value[rawProjectId]);
    if (actions.length > 0) byProject[projectId] = actions;
  }
  return byProject;
}

/**
 * The summary without Global Actions: what the phone keeps of a computer whose connection failed or is being
 * re-established, so a Global Action is only ever shown or run from a summary read over the current connection.
 */
export function withoutGlobalQuickActions(summary: GhostexMobileSummary): GhostexMobileSummary {
  return { ...summary, globalQuickActions: [], globalQuickActionsSupported: false };
}

function parseWorkspaceGroups(value: unknown): GhostexWorkspaceGroups | null {
  if (!isObject(value)) return null;
  const projectOrder: string[] = [];
  if (Array.isArray(value.projectOrder)) {
    for (const entry of value.projectOrder) {
      if (entry === null || entry === undefined) continue;
      const projectId = String(entry).trim();
      if (projectId.length > 0 && !projectOrder.includes(projectId)) projectOrder.push(projectId);
    }
  }
  const projects: NonNullable<GhostexWorkspaceGroups['projects']> = {};
  if (isObject(value.projects)) {
    for (const rawProjectId of Object.keys(value.projects)) {
      const projectId = rawProjectId.trim();
      if (projectId.length === 0) continue;
      const projectValue = (value.projects as JsonObject)[rawProjectId];
      if (!isObject(projectValue) || !Array.isArray(projectValue.groups)) continue;
      const groups: { groupId: string; title?: string; sessionIds?: string[] }[] = [];
      for (const groupValue of projectValue.groups) {
        if (!isObject(groupValue)) continue;
        const groupId = trimmedValue(groupValue, 'groupId');
        if (groupId.length === 0) continue;
        const sessionIds: string[] = [];
        if (Array.isArray(groupValue.sessionIds)) {
          for (const idValue of groupValue.sessionIds) {
            if (idValue === null || idValue === undefined) continue;
            const sessionId = String(idValue).trim();
            if (sessionId.length > 0) sessionIds.push(sessionId);
          }
        }
        groups.push({ groupId, title: trimmedValue(groupValue, 'title'), sessionIds });
      }
      if (groups.length > 0) projects[projectId] = { groups };
    }
  }
  return { projectOrder, projects };
}

/**
 * Parse the server-normalized `{order, collections}` project-collection wire
 * shape into an ordered array (order first, then leftover collection ids),
 * mirroring the desktop's parseSidebarProjectCollectionsFromGxserver.
 */
export function parseProjectCollections(value: unknown): GhostexProjectCollection[] {
  if (!isObject(value) || !isObject(value.collections)) return [];
  const byId = value.collections as JsonObject;
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(value.order)) {
    for (const entry of value.order) {
      if (typeof entry !== 'string') continue;
      const collectionId = entry.trim();
      if (collectionId.length === 0 || seen.has(collectionId) || !(collectionId in byId)) continue;
      seen.add(collectionId);
      orderedIds.push(collectionId);
    }
  }
  for (const collectionId of Object.keys(byId)) {
    if (!seen.has(collectionId)) {
      seen.add(collectionId);
      orderedIds.push(collectionId);
    }
  }
  const collections: GhostexProjectCollection[] = [];
  for (const collectionId of orderedIds) {
    const entry = byId[collectionId];
    if (!isObject(entry)) continue;
    const projectIds: string[] = [];
    if (Array.isArray(entry.projectIds)) {
      for (const idValue of entry.projectIds) {
        if (typeof idValue !== 'string') continue;
        const projectId = idValue.trim();
        if (projectId.length > 0 && !projectIds.includes(projectId)) projectIds.push(projectId);
      }
    }
    if (projectIds.length === 0) continue;
    const rawColor = trimmedValue(entry, 'color');
    collections.push({
      collectionId,
      title: firstNonEmpty(trimmedValue(entry, 'title')) || collectionId,
      color: rawColor !== 'transparent' && /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : '#4f5663',
      projectIds,
    });
  }
  return collections;
}

/** A Space's logo or its ref (gxserver `to_mobile_sidebar_spaces`); an older gxserver sends neither. */
function spaceLogo(entry: JsonObject): { logo?: string; logoRef?: string } {
  const logo = trimmedValue(entry, 'logo');
  if (logo.startsWith('data:image/png;base64,')) return { logo };
  const logoRef = trimmedValue(entry, 'logoRef');
  return /^[0-9a-f]{16}$/.test(logoRef) ? { logoRef } : {};
}

/**
 * Parse the `sidebarSpaces` wire key ({order, spaces}) emitted by
 * `to_mobile_sidebar_spaces` in server/src/ghostex_cli/sessions.rs. The server
 * already normalizes names, icons, colors, and the order array; this re-narrows
 * the shape at the parse boundary and appends any Space the order array missed
 * so a Space can never become invisible.
 */
export function parseSidebarSpaces(value: unknown): GhostexSidebarSpaces {
  if (!isObject(value) || !isObject(value.spaces)) return { order: [], spaces: {} };
  const bySpaceId = value.spaces as JsonObject;
  const spaces: Record<string, GhostexSidebarSpace> = {};
  const stringArray = (entry: JsonObject, key: string): string[] => {
    const raw = entry[key];
    if (!Array.isArray(raw)) return [];
    const ids: string[] = [];
    for (const idValue of raw) {
      if (typeof idValue !== 'string') continue;
      const id = idValue.trim();
      if (id.length > 0 && !ids.includes(id)) ids.push(id);
    }
    return ids;
  };
  for (const spaceId of Object.keys(bySpaceId)) {
    const entry = bySpaceId[spaceId];
    if (spaceId.trim().length === 0 || !isObject(entry)) continue;
    const rawColor = trimmedValue(entry, 'color');
    spaces[spaceId] = {
      spaceId,
      name: firstNonEmpty(trimmedValue(entry, 'name')) || spaceId,
      icon: firstNonEmpty(trimmedValue(entry, 'icon')) || 'stack',
      color: /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : '#4f5663',
      memberCollectionIds: stringArray(entry, 'memberCollectionIds'),
      memberProjectIds: stringArray(entry, 'memberProjectIds'),
      workspaceId: trimmedValue(entry, 'workspaceId') || undefined,
      ...(entry.hidden === true ? { hidden: true } : {}),
      ...spaceLogo(entry),
      ...(trimmedValue(entry, 'iconSource') === 'firstProject' ? { iconSource: 'firstProject' as const } : {}),
    };
  }
  const order: string[] = [];
  if (Array.isArray(value.order)) {
    for (const entry of value.order) {
      if (typeof entry !== 'string') continue;
      const spaceId = entry.trim();
      if (spaceId in spaces && !order.includes(spaceId)) order.push(spaceId);
    }
  }
  for (const spaceId of Object.keys(spaces)) {
    if (!order.includes(spaceId)) order.push(spaceId);
  }
  // CDXC:Spaces 2026-09-07 SEE-ALSO: Match packages/core-ui/spaces.ts and gxserver: each member keeps its first Space in sidebar order.
  const assignedCollections = new Set<string>();
  const assignedProjects = new Set<string>();
  for (const spaceId of order) {
    const space = spaces[spaceId];
    space.memberCollectionIds = space.memberCollectionIds.filter((id) => {
      if (assignedCollections.has(id)) return false;
      assignedCollections.add(id);
      return true;
    });
    space.memberProjectIds = space.memberProjectIds.filter((id) => {
      if (assignedProjects.has(id)) return false;
      assignedProjects.add(id);
      return true;
    });
  }
  return { order, spaces };
}

/**
 * Parse the `customSessionTags` wire key ({order, tags}) the mobile summary
 * emits from the daemon's custom tag catalog. Like `parseSidebarSpaces` it only
 * re-narrows the server-normalized shape and appends any tag the order array
 * missed, so a tag a session already carries can never become unresolvable.
 */
export function parseCustomSessionTags(value: unknown): GhostexCustomSessionTags {
  if (!isObject(value) || !isObject(value.tags)) return { order: [], tags: {} };
  const byTagId = value.tags as JsonObject;
  const tags: Record<string, GhostexCustomSessionTag> = {};
  for (const tagId of Object.keys(byTagId)) {
    const entry = byTagId[tagId];
    if (!tagId.startsWith('custom-') || !isObject(entry)) continue;
    const rawColor = trimmedValue(entry, 'color');
    tags[tagId] = {
      tagId,
      name: firstNonEmpty(trimmedValue(entry, 'name')) || 'Tag',
      icon: firstNonEmpty(trimmedValue(entry, 'icon')) || 'sparkles',
      color: /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : '#9AA8B6',
    };
  }
  const order: string[] = [];
  if (Array.isArray(value.order)) {
    for (const entry of value.order) {
      if (typeof entry !== 'string') continue;
      const tagId = entry.trim();
      if (tagId in tags && !order.includes(tagId)) order.push(tagId);
    }
  }
  for (const tagId of Object.keys(tags)) {
    if (!order.includes(tagId)) order.push(tagId);
  }
  return { order, tags };
}

/**
 * The workspace icons a workspace can wear, mirroring gx-protocol `WORKSPACE_ICONS` (the phone draws
 * them from `WORKSPACE_ICONS` in assets/tablerIcons.generated.tsx).
 */
const WORKSPACE_ICON_IDS: readonly string[] = [
  'home',
  'briefcase',
  'building',
  'user',
  'users',
  'coffee',
  'camera',
  'music',
  'palette',
  'plane',
  'leaf',
  'moon',
];

/**
 * A workspace's icon as gx-protocol `SidebarWorkspace::icon_id` resolves it: the picked one while
 * it is a workspace icon, else `briefcase` for a work workspace and `user` for any other, which
 * is also what an older desktop that sends no `icon` gets.
 */
export function workspaceIconId(icon: string, kind: string): string {
  if (WORKSPACE_ICON_IDS.includes(icon)) return icon;
  return kind === 'work' ? 'briefcase' : 'user';
}

/** The non-empty strings of an optional id list, each once; anything else reads as none. */
function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim().length > 0 && !ids.includes(entry)) ids.push(entry);
  }
  return ids;
}

/**
 * Parse the `sidebarWorkspaces` wire key (gx-protocol `SidebarWorkspacesState`). Null when the
 * daemon has no workspaces, which is also what leaves the phone's list unfiltered. The default
 * workspace is `personal` when the document names none, as `SidebarWorkspacesState::default_id`.
 */
export function parseWorkspaces(value: unknown): GhostexWorkspaces | null {
  if (!isObject(value) || !isObject(value.workspaces)) return null;
  const byId = value.workspaces as JsonObject;
  const workspaces: Record<string, GhostexWorkspace> = {};
  for (const workspaceId of Object.keys(byId)) {
    const entry = byId[workspaceId];
    if (workspaceId.trim().length === 0 || !isObject(entry)) continue;
    const name = firstNonEmpty(trimmedValue(entry, 'name')) || workspaceId;
    const rawColor = trimmedValue(entry, 'color');
    workspaces[workspaceId] = {
      workspaceId,
      name,
      color: /^#[0-9a-f]{6}$/i.test(rawColor) ? rawColor : '#4f5663',
      letter: firstNonEmpty(trimmedValue(entry, 'letter')) || name.slice(0, 1).toUpperCase(),
      icon: workspaceIconId(trimmedValue(entry, 'icon'), trimmedValue(entry, 'kind')),
      kind: trimmedValue(entry, 'kind'),
      showSpacesFrom: stringIds(entry.showSpacesFrom),
      hiddenSpaceIds: stringIds(entry.hiddenSpaceIds),
    };
  }
  if (Object.keys(workspaces).length === 0) return null;
  // Ids missing from `order` are appended so a workspace can never become unreachable here.
  const order: string[] = [];
  if (Array.isArray(value.order)) {
    for (const entry of value.order) {
      if (typeof entry === 'string' && entry in workspaces && !order.includes(entry)) order.push(entry);
    }
  }
  for (const workspaceId of Object.keys(workspaces)) {
    if (!order.includes(workspaceId)) order.push(workspaceId);
  }
  return {
    defaultWorkspaceId: trimmedValue(value, 'defaultWorkspaceId') || 'personal',
    order,
    workspaces,
  };
}

function normalizeRoot(root: JsonObject): GhostexMobileSummary {
  const rawSessions = Array.isArray(root.sessions) ? root.sessions : [];
  const sessions: GhostexSession[] = [];
  let anySortOrder = false;
  const builtInFeaturesOff = Array.isArray(root.builtInFeaturesOff)
    ? root.builtInFeaturesOff.filter((id): id is string => typeof id === 'string')
    : undefined;
  // While Session notes is off on the computer a row draws no note dot; the note stays saved there.
  const sessionNotesOn = sessionNotesOnIn({ builtInFeaturesOff });
  // While Session Tags is off a row shows no tag but Favorite; the tag stays saved there.
  const sessionTagsOn = sessionTagsOnIn({ builtInFeaturesOff });
  for (const entry of rawSessions) {
    if (isObject(entry) && typeof entry.sortOrder === 'number' && Number.isFinite(entry.sortOrder)) {
      anySortOrder = true;
    }
    let session: GhostexSession | null;
    if (isObject(entry)) {
      const cached = parsedSessionCache.get(entry);
      if (cached !== undefined) {
        session = cached;
      } else {
        session = parseSession(entry);
        parsedSessionCache.set(entry, session);
      }
    } else {
      session = parseSession(entry);
    }
    if (session !== null && session.provider === 'zmx') {
      const stripNote = !sessionNotesOn && session.sessionNote.length > 0;
      const stripTag = !sessionTagsOn && session.sessionTag.length > 0 && session.sessionTag !== 'favorite';
      // Apply the computer's flag after the raw-session cache so changing it takes effect
      // even when a delta reuses every session. Chat (including split panes) reads links here.
      const hideLinks = session.isCoordinator && root.showCoordinatorLinks !== true;
      if (stripNote || stripTag || hideLinks) {
        sessions.push({
          ...session,
          // Copy and cleanup read work independently of links. Keep the checkout branch.
          ...(hideLinks
            ? {
                gitBranch: session.work?.branch || session.gitBranch,
                work: undefined,
                links: undefined,
                linksHidden: true,
              }
            : {}),
          ...(stripNote ? { sessionNote: '' } : {}),
          ...(stripTag ? { sessionTag: '' } : {}),
        });
      } else {
        sessions.push(session);
      }
    }
  }
  const workspaceGroups = parseWorkspaceGroups(root.workspaceGroups);
  const globalQuickActionsSupported = isObject(root.capabilities) && root.capabilities.globalQuickActions === true;
  return {
    sessions,
    projects: parseProjects(root.projects),
    recentProjects: parseRecentProjects(root.recentProjects),
    ...(root.moreRecentProjects === true ? { moreRecentProjects: true } : {}),
    agents: parseAgents(root.agents),
    quickActionsByProject: parseQuickActionsByProject(root.quickActionsByProject),
    globalQuickActions: globalQuickActionsSupported ? parseQuickActions(root.globalQuickActions) : [],
    globalQuickActionsSupported,
    pinnedSidebarOrderSupported: isObject(root.capabilities) && root.capabilities.pinnedSidebarOrder === true,
    workspaceGroups,
    projectCollections: parseProjectCollections(root.sidebarProjectCollections),
    projectCollectionsState: isObject(root.sidebarProjectCollections) ? root.sidebarProjectCollections : null,
    sidebarSpaces: parseSidebarSpaces(root.sidebarSpaces),
    customSessionTags: parseCustomSessionTags(root.customSessionTags),
    workspaces: parseWorkspaces(root.sidebarWorkspaces),
    extensionPanels: parseExtensionPanels(root.extensionPanels),
    chatExtensions: isObject(root.chatExtensions) ? root.chatExtensions : null,
    preserveSessionOrder: workspaceGroups !== null || anySortOrder,
    builtInFeatures: Array.isArray(root.builtInFeatures)
      ? root.builtInFeatures.filter((id): id is string => typeof id === 'string')
      : [],
    builtInFeaturesOff,
    sessionLinkOpenTarget: root.sessionLinkOpenTarget === 'external' ? 'external' : 'embedded',
    sidebarSessionLinks: typeof root.sidebarSessionLinks === 'string' ? root.sidebarSessionLinks : 'badge',
    dimSleepingSessions: root.dimSleepingSessions === true,
    changesHideTestFiles: root.changesHideTestFiles === true,
    newSessionAgentScope:
      root.newSessionAgentScope === 'space' || root.newSessionAgentScope === 'everywhere'
        ? root.newSessionAgentScope
        : undefined,
    defaultAgentId:
      typeof root.defaultAgentId === 'string' && root.defaultAgentId.trim().length > 0
        ? root.defaultAgentId.trim()
        : undefined,
    sidebarView: root.sidebarView === 'unified' ? 'unified' : 'project',
    unifiedWorkingSection: root.unifiedWorkingSection !== false,
    unifiedGroupByProject: root.unifiedGroupByProject === true,
    groupSessionsByTags: root.groupSessionsByTags === true,
    unifiedProjectOrder: Array.isArray(root.unifiedProjectOrder)
      ? root.unifiedProjectOrder.filter((key): key is string => typeof key === 'string')
      : [],
    unifiedSessionCardHoverButtons: Array.isArray(root.unifiedSessionCardHoverButtons)
      ? root.unifiedSessionCardHoverButtons
      : undefined,
    sidebarHideProjectsWithoutSessions: root.sidebarHideProjectsWithoutSessions === true,
    chiefShowOnAllSpaces: root.chiefShowOnAllSpaces === true,
    chiefConfirmNewChat: root.chiefConfirmNewChat !== false,
    enableSessionParking: root.enableSessionParking !== false,
    sidebarActiveProjects: root.sidebarActiveProjects !== false,
    worktreeSessionsInProject: root.worktreeSessionsInProject !== false,
    mergeRepositoryCopies: root.sidebarMergeRepositoryCopies !== false,
    separateByMachine: root.sidebarSeparateByMachine === true,
    hideDisconnectedMachines: root.sidebarHideDisconnectedMachines === true,
    pinnedSessionOrder: root.pinnedSessionOrder === 'recent' ? 'recent' : 'manual',
    unifiedSessionOrder:
      root.unifiedSessionOrder === 'alphabetical' || root.unifiedSessionOrder === 'created'
        ? root.unifiedSessionOrder
        : 'recent',
    projectSessionOrder:
      root.projectSessionOrder === 'alphabetical' ||
      root.projectSessionOrder === 'created' ||
      root.projectSessionOrder === 'manual'
        ? root.projectSessionOrder
        : 'recent',
    capabilities: parseCapabilities(root.capabilities),
  };
}

/** The capability flags the phone uses; other keys are ignored, and only a boolean `true` sets a flag. */
function parseCapabilities(value: unknown): GhostexSummaryCapabilities {
  const flags: JsonObject = isObject(value) ? value : {};
  return {
    awaitingAnswer: boolValue(flags, 'awaitingAnswer', false),
    attentionNotificationId: boolValue(flags, 'attentionNotificationId', false),
    projectSessionOrder: boolValue(flags, 'projectSessionOrder', false),
  };
}

/**
 * Normalize an already-parsed summary root object (e.g. from `sessionsListStream` after
 * `foldListFrame`) without serializing back to JSON and re-parsing. Returns null when `root`
 * is not an object containing a `sessions` array.
 */
export function normalizeMobileSummary(root: unknown): GhostexMobileSummary | null {
  if (!isObject(root) || !Array.isArray(root.sessions)) return null;
  return normalizeRoot(root);
}

/**
 * Scan stdout for the first complete JSON object containing a `sessions` array
 * (fast-pathing clean JSON stdout without char-by-char brace scanning, falling
 * back to a brace-matching scan tolerant of shell banners before/after) and
 * return both the normalized summary and its matched JSON text fingerprint in
 * a single pass. Returns null when no such object exists.
 */
export function parseMobileSummaryWithFingerprint(
  stdout: string,
): { summary: GhostexMobileSummary; fingerprint: string } | null {
  const trimmed = stdout.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isObject(parsed) && Array.isArray(parsed.sessions)) {
        return { summary: normalizeRoot(parsed), fingerprint: trimmed };
      }
    } catch {
      // Multiple JSON objects or shell banner around braces; fall through to brace scan.
    }
  }
  return scanJsonObjects<{ summary: GhostexMobileSummary; fingerprint: string }>(stdout, (text, start) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { done: false, nextIndex: start + 1 };
    }
    if (isObject(parsed) && Array.isArray(parsed.sessions)) {
      return { done: true, result: { summary: normalizeRoot(parsed), fingerprint: text } };
    }
    return { done: false, nextIndex: start + text.length };
  });
}

/**
 * Scan stdout for the first complete JSON object containing a `sessions` array
 * (brace-matching scan tolerant of shell banners before/after) and normalize
 * it. Returns null when no such object exists.
 */
export function parseMobileSummary(stdout: string): GhostexMobileSummary | null {
  return parseMobileSummaryWithFingerprint(stdout)?.summary ?? null;
}
