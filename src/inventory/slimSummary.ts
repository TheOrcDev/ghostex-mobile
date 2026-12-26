/**
 * Slim normalized summary codec for instant cold-launch display.
 *
 * Strips heavy or connection-scoped fields (inline base64 project/space/bot images,
 * Global Actions, extension panels, chat extensions, quick actions, recent projects,
 * agent launchers, session links, and notes) while keeping every field the Project and
 * Unified session lists need to paint immediately on boot before live SSH/WS connects.
 *
 * Kept free of React Native and Expo imports so it is directly benchmarkable under `bun`.
 */

import {
  NO_PROJECT_ICON,
  type GhostexMobileSummary,
  type GhostexProject,
  type GhostexSession,
  type GhostexSidebarSpaces,
} from '../contract/mobileSummary';

export const INVENTORY_CACHE_VERSION = 1;
/** Skip persisting an abnormally huge slim summary rather than blocking flash I/O. */
export const MAX_SLIM_SUMMARY_BYTES = 512 * 1024;
/** Ignore cached summaries older than 7 days (same bound as retained chat snapshots). */
export const INVENTORY_CACHE_MAX_AGE_MS = 7 * 86_400_000;

export type CachedMachineSummary = {
  v: typeof INVENTORY_CACHE_VERSION;
  machineId: string;
  savedAt: number;
  summary: GhostexMobileSummary;
};

function slimProject(project: GhostexProject, keepIcon: boolean): GhostexProject {
  const icon =
    keepIcon
      ? project.icon
      : project.icon.imageDataUrl.length > 0 || project.icon.discoveredIconDataUrl.length > 0
      ? { ...project.icon, imageDataUrl: '', discoveredIconDataUrl: '' }
      : project.icon;
  const gbotsBot =
    project.gbotsBot !== undefined && project.gbotsBot.picture !== undefined
      ? { ...project.gbotsBot, picture: undefined }
      : project.gbotsBot;
  if (icon === project.icon && gbotsBot === project.gbotsBot) return project;
  return { ...project, icon, ...(gbotsBot !== undefined ? { gbotsBot } : {}) };
}

function slimSpaces(sidebarSpaces: GhostexSidebarSpaces): GhostexSidebarSpaces {
  let changed = false;
  const nextSpaces: GhostexSidebarSpaces['spaces'] = {};
  for (const [id, space] of Object.entries(sidebarSpaces.spaces)) {
    if (space.logo !== undefined && space.logo.length > 0) {
      changed = true;
      const { logo: _dropped, ...rest } = space;
      nextSpaces[id] = rest;
    } else {
      nextSpaces[id] = space;
    }
  }
  return changed ? { ...sidebarSpaces, spaces: nextSpaces } : sidebarSpaces;
}

function slimSession(session: GhostexSession): GhostexSession {
  const hasLinks = session.links !== undefined;
  const hasNote = session.sessionNote.length > 0;
  const hasTooltip = session.displayTitleTooltip.length > 0;
  const hasProgramLine = session.programStatusLine.length > 0;
  if (!hasLinks && !hasNote && !hasTooltip && !hasProgramLine) return session;
  const { links: _links, ...rest } = session;
  return {
    ...rest,
    sessionNote: '',
    displayTitleTooltip: '',
    programStatusLine: '',
  };
}

/**
 * Produces a slim `GhostexMobileSummary` safe to persist on disk and hydrate on cold launch.
 * Never retains Global Quick Actions (those require a live connection).
 * `tileProjectIds` are the projects whose icon a Space's tile draws (spaces/firstProjectIcon.ts): they keep it.
 */
export function slimSummaryForCache(
  summary: GhostexMobileSummary,
  tileProjectIds: ReadonlySet<string> = new Set(),
): GhostexMobileSummary {
  return {
    ...summary,
    sessions: summary.sessions.map(slimSession),
    projects: summary.projects.map((project) => slimProject(project, tileProjectIds.has(project.projectId))),
    recentProjects: [],
    agents: [],
    quickActionsByProject: {},
    globalQuickActions: [],
    globalQuickActionsSupported: false,
    projectCollectionsState: null,
    sidebarSpaces: slimSpaces(summary.sidebarSpaces),
    extensionPanels: null,
    chatExtensions: null,
  };
}

/**
 * Encodes one machine's slim summary for disk, or returns null when it exceeds `MAX_SLIM_SUMMARY_BYTES`.
 */
export function encodeCachedSummary(
  machineId: string,
  summary: GhostexMobileSummary,
  savedAt: number,
  tileProjectIds?: ReadonlySet<string>,
): string | null {
  const record: CachedMachineSummary = {
    v: INVENTORY_CACHE_VERSION,
    machineId,
    savedAt,
    summary: slimSummaryForCache(summary, tileProjectIds),
  };
  const json = JSON.stringify(record);
  if (json.length > MAX_SLIM_SUMMARY_BYTES) return null;
  return json;
}

/**
 * Decodes and validates a cached summary JSON string; returns null on version mismatch, corruption, or expiry.
 */
export function decodeCachedSummary(raw: string, nowMs: number): CachedMachineSummary | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Partial<CachedMachineSummary>;
    if (record.v !== INVENTORY_CACHE_VERSION) return null;
    if (typeof record.machineId !== 'string' || record.machineId.length === 0) return null;
    if (typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) return null;
    if (nowMs - record.savedAt > INVENTORY_CACHE_MAX_AGE_MS) return null;
    const summary = record.summary;
    if (
      typeof summary !== 'object' ||
      summary === null ||
      !Array.isArray(summary.sessions) ||
      !Array.isArray(summary.projects)
    ) {
      return null;
    }
    return {
      v: INVENTORY_CACHE_VERSION,
      machineId: record.machineId,
      savedAt: record.savedAt,
      summary: {
        ...summary,
        // The app version that saved it may not have had every icon field, and a row reads them all as it draws.
        projects: summary.projects.map((project) => ({ ...project, icon: { ...NO_PROJECT_ICON, ...project.icon } })),
        globalQuickActions: [],
        globalQuickActionsSupported: false,
      },
    };
  } catch {
    return null;
  }
}
