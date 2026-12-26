/** The settings some words find, for the Settings list's search and for the search over everything. */

import { useMemo } from 'react';

import { useInventoryStore } from '../../../inventory/store';
import { useMachinesStore } from '../../../machines/store';
import { overallPreset } from '../../../settings/experience';
import { useSettingsStore } from '../../../settings/store';
import { useSidebarOrganization } from '../../../settingsSync/sidebarOrganization';
import type { SettingsPageId } from '../pages';
import { searchSettings, type SettingsSearchResult } from './settingsSearchIndex';

export function useSettingsResults(query: string, pages: readonly SettingsPageId[]): SettingsSearchResult[] {
  // The sidebar chosen in Sessions, read as that page reads it: a Unified-only row leads elsewhere without it.
  const selectedSummary = useInventoryStore((state) => {
    const machineId = useMachinesStore.getState().selectedMachineId;
    return machineId === null ? null : (state.inventoriesByMachineId[machineId]?.serverSummary ?? null);
  });
  const sidebarView = useSidebarOrganization(selectedSummary).sidebarView;
  const advanced = useSettingsStore((store) => overallPreset(store.settings) === 'advanced');
  const terminalView = useSettingsStore((store) => store.settings.preferredAgentInterface === 'terminal');
  return useMemo(
    () => searchSettings(query, pages, sidebarView, advanced, terminalView),
    [query, pages, sidebarView, advanced, terminalView],
  );
}
