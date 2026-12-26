/**
 * Saves what Edit Project (screens/ProjectEditorScreen.tsx) asks for, after the page has closed: the new name shows at
 * once (CDXC:Projects 2026-12-24 in the desktop's gx_store/create/projects.rs), and what could not be saved is kept for
 * the next try.
 */

import { maskScreenTextsAsync } from '../broadcast/wasmMask';
import { projectIconCommand, renameProjectCommand, type ProjectIconChoice } from '../commands/ghostexCli';
import { GhostexCliFailure, runGhostexCli } from '../components/sessions/cli';
import { showToast } from '../components/common/appToast';
import { ProjectEditorCopy } from '../copy/projectEditor';
import { useInventoryStore } from '../inventory/store';
import type { MachineRecord } from '../machines/store';

export type ProjectEdit = {
  name: string;
  /** Null when it was left as it is. */
  icon: ProjectIconChoice | null;
};

/** What a computer could not save, by [`projectEditKey`]: the next Edit Project opens with it. */
const refused = new Map<string, ProjectEdit>();

const projectEditKey = (machineId: string, projectId: string): string => `${machineId}:${projectId}`;

export function takeRefusedEdit(machineId: string, projectId: string): ProjectEdit | null {
  const key = projectEditKey(machineId, projectId);
  const edit = refused.get(key) ?? null;
  refused.delete(key);
  return edit;
}

/** `retry` opens the page again, for the notice of a save that failed. */
export async function saveProjectEdit(
  machine: MachineRecord,
  projectId: string,
  savedName: string,
  edit: ProjectEdit,
  retry: () => void,
): Promise<void> {
  const inventory = useInventoryStore.getState();
  const renamed = edit.name !== savedName;
  const mutationIds = renamed
    ? inventory
        .beginOptimisticMutations(machine.id, [{ kind: 'projectRename', projectId, name: edit.name }])
        .filter((id) => id !== null)
    : [];
  let nameSaved = false;
  try {
    // The name first: the computer draws a chosen letter from it.
    if (renamed) await runGhostexCli(machine, renameProjectCommand(projectId, edit.name));
    inventory.commitOptimisticMutations(machine.id, mutationIds);
    nameSaved = true;
    if (edit.icon !== null) await runGhostexCli(machine, projectIconCommand(projectId, edit.icon));
  } catch (error) {
    if (!nameSaved) inventory.rollbackOptimisticMutations(machine.id, mutationIds);
    refused.set(projectEditKey(machine.id, projectId), edit);
    const reason = error instanceof Error ? error.message : String(error);
    const [masked = ''] = (await maskScreenTextsAsync([reason])) ?? [];
    showToast(isTooOld(error) ? ProjectEditorCopy.tooOld : masked, {
      error: true,
      title: ProjectEditorCopy.notSaved,
      action: { label: ProjectEditorCopy.tryAgain, onPress: retry },
    });
  }
  // After an error too: it may have been saved with its answer lost.
  await useInventoryStore.getState().refreshMachineFresh(machine);
}

/** A Ghostex from before a command answers that it does not know it. */
function isTooOld(error: unknown): boolean {
  const raw = error instanceof GhostexCliFailure ? error.raw : String(error);
  return /Unknown command: (rename-project|project-icon)/u.test(raw);
}

/** The logo the computer finds in the project's folder. */
export type FoundLogo = { kind: 'looking' | 'builtIn' | 'none' | 'unknown' } | { kind: 'file'; file: string };

export async function findProjectLogo(
  machine: MachineRecord,
  projectId: string,
): Promise<{ found: FoundLogo; picture: string }> {
  try {
    const { json } = await runGhostexCli(machine, projectIconCommand(projectId, null));
    const source = typeof json?.source === 'string' ? json.source : '';
    const picture = typeof json?.discoveredIconDataUrl === 'string' ? json.discoveredIconDataUrl : '';
    if (source.length === 0) return { found: { kind: 'none' }, picture };
    return { found: source.startsWith('builtin:') ? { kind: 'builtIn' } : { kind: 'file', file: source }, picture };
  } catch {
    return { found: { kind: 'unknown' }, picture: '' };
  }
}
