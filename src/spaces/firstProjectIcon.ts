/**
 * The first project's icon of a Space whose tile follows it (`iconSource`), in the order this phone's list draws that
 * Space's projects.
 *
 * CDXC:Spaces 2026-12-22 SEE-ALSO: the DECISION at `SpaceIconChoice` in packages/gx-protocol/src/space_icon.rs, and
 * packages/gx-core/src/sidebar_view/space_project_icon.rs, the desktop's half: Main Hub, No project, GBots and
 * Autopilot never count, a project without sessions does, and a first project without an icon leaves the Space its own
 * look. The order is this list's own (`buildDrawerItems`, groups of projects first), which is what the user sees here.
 */

import type { GhostexMobileSummary, GhostexProjectIcon } from '../contract/mobileSummary';
import { buildDrawerItems, type ProjectHeaderItem } from '../contract/grouping';
import { filterSummaryForSpace } from './spaceFilter';

const NONE: ReadonlySet<string> = new Set();

/** The first project's header as the Space's list draws it, or null in a Space with no project of the user's. */
export function firstProjectOfSpace(summary: GhostexMobileSummary, spaceId: string): ProjectHeaderItem | null {
  // Sessions do not decide the order, so they are left out rather than sorted for every tile.
  const inSpace = filterSummaryForSpace({ ...summary, sessions: [], chiefShowOnAllSpaces: false }, spaceId);
  const items = buildDrawerItems({
    machineId: '',
    summary: inSpace,
    expandedProjectKeys: NONE,
    expandedCollectionIds: new Set(inSpace.projectCollections.map((collection) => collection.collectionId)),
    expandedGroupKeys: NONE,
    collapsedSessionKindKeys: NONE,
  });
  for (const item of items) {
    if (item.type === 'PROJECT_HEADER' && item.isHome !== true && item.isNoProject !== true) return item;
  }
  return null;
}

/** Its picture; null when it has none, so the tile draws the Space's own look. */
export function firstProjectIcon(summary: GhostexMobileSummary, spaceId: string): GhostexProjectIcon | null {
  const project = firstProjectOfSpace(summary, spaceId);
  if (project === null) return null;
  const { icon } = project;
  const pictured = [icon.imageDataUrl, icon.chosenIconRef, icon.discoveredIconDataUrl, icon.discoveredIconRef].some(
    (picture) => picture.length > 0,
  );
  if (!pictured) return null;
  // The tile has no project's name beside it to take a chosen letter from.
  return icon.letter && icon.letterOf === undefined ? { ...icon, letterOf: project.title } : icon;
}

/** Whether a Space's tile follows its first project, so its list draws no project icons. */
export function followsFirstProject(summary: GhostexMobileSummary | null, spaceId: string): boolean {
  return summary?.sidebarSpaces.spaces[spaceId]?.iconSource === 'firstProject';
}

/** The project each Space that follows its first project draws, for the list saved for a cold start. */
export function firstProjectIds(summary: GhostexMobileSummary): ReadonlySet<string> {
  return new Set(
    summary.sidebarSpaces.order
      .filter((spaceId) => followsFirstProject(summary, spaceId))
      .flatMap((spaceId) => firstProjectOfSpace(summary, spaceId)?.projectId ?? []),
  );
}

/** The pictures of every Space that follows its first project, by Space id. */
export function firstProjectIcons(summary: GhostexMobileSummary | null): Record<string, GhostexProjectIcon> {
  const icons: Record<string, GhostexProjectIcon> = {};
  if (summary === null) return icons;
  for (const spaceId of summary.sidebarSpaces.order) {
    const icon = followsFirstProject(summary, spaceId) ? firstProjectIcon(summary, spaceId) : null;
    if (icon !== null) icons[spaceId] = icon;
  }
  return icons;
}
