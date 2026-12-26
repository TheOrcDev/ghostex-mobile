/** The Settings pages this phone lists: Demo, Connectors and the Mac permissions only while they are there. */

import { useMemo } from 'react';

import { isDemoMachine } from '../../demo/identity';
import { useMachinesStore } from '../../machines/store';
import { useConnectorsListed } from '../../settings/connectors';
import { useMacPermissionsListed } from '../../settings/macPermissions';
import { SETTINGS_PAGE_GROUPS, type SettingsPageId, type SettingsSide } from './pages';

export type ListedPageGroups = Readonly<Record<SettingsSide, readonly (readonly SettingsPageId[])[]>>;

/** The lists of the Settings home, and every page of them in one list. */
export function useListedSettingsPages(): { groups: ListedPageGroups; pages: readonly SettingsPageId[] } {
  const demoOn = useMachinesStore((state) => state.machines.some((machine) => isDemoMachine(machine)));
  const connectorsOn = useConnectorsListed();
  const macListed = useMacPermissionsListed();
  return useMemo(() => {
    const listed = (page: SettingsPageId) =>
      page === 'connectors' ? connectorsOn : page === 'macPermissions' ? macListed : page === 'demo' ? demoOn : true;
    const of = (side: SettingsSide) => SETTINGS_PAGE_GROUPS[side].map((group) => group.filter(listed));
    const groups = { phone: of('phone'), computer: of('computer') };
    return { groups, pages: [...groups.phone, ...groups.computer].flat() };
  }, [demoOn, connectorsOn, macListed]);
}
