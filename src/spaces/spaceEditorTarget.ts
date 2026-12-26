/** Which computer the Space form works on, for the list's Edit Space and New Space rows. */

import type { GhostexMobileSummary } from '../contract/mobileSummary';
import { isDemoMachineId } from '../demo/identity';
import type { RootStackParamList } from '../navigation/types';
import { syncedSidebarValues } from '../settingsSync/sidebarOrganization';
import { useSyncedEntriesStore } from '../settingsSync/syncedEntries';
import { useWorkspacesStore } from '../workspaces/store';
import { resolveWorkspaceId } from '../workspaces/workspaceFilter';

/**
 * The form's params, or null when no connected computer can take the change (the demo keeps nothing). The list can
 * show every computer's Spaces as one row (contract/mergedComputers.ts), so a Space is changed on the computer the
 * list stands on when that one has it, else on the first that does.
 */
export function spaceEditorTarget(
  spaceId: string | null,
  listMachineId: string,
  selectedWorkspaceId: string | null,
  summaryOf: (machineId: string) => GhostexMobileSummary | null,
  machineIds: readonly string[],
): RootStackParamList['SpaceEditor'] | null {
  const has = (machineId: string): boolean => {
    if (isDemoMachineId(machineId)) return false;
    const summary = summaryOf(machineId);
    return summary !== null && (spaceId === null || summary.sidebarSpaces.spaces[spaceId] !== undefined);
  };
  const machineId = spaceId === null || has(listMachineId) ? listMachineId : machineIds.find(has);
  if (machineId === undefined || !has(machineId)) return null;
  const summary = summaryOf(machineId);
  const workspaces = summary?.workspaces ?? null;
  const workspaceId =
    workspaces === null
      ? null
      : spaceId === null
        ? resolveWorkspaceId(workspaces, selectedWorkspaceId ?? undefined)
        : resolveWorkspaceId(workspaces, summary?.sidebarSpaces.spaces[spaceId]?.workspaceId);
  return { machineId, listMachineId, spaceId, workspaceId };
}

/**
 * The form for a computer's first Space, which has no tile to hold for New Space yet: the Menu's More offers it. Null
 * unless Spaces is known to be on, because a computer with Spaces off sends none either and would not show the new one.
 */
export function firstSpaceTarget(
  machineId: string,
  summary: GhostexMobileSummary | null,
): RootStackParamList['SpaceEditor'] | null {
  if (summary === null || summary.sidebarSpaces.order.length > 0) return null;
  if (syncedSidebarValues(useSyncedEntriesStore.getState().values).sidebarSpacesEnabled !== true) return null;
  const workspaceId = useWorkspacesStore.getState().selectedWorkspaceIdByMachine[machineId] ?? null;
  return spaceEditorTarget(null, machineId, workspaceId, () => summary, []);
}
