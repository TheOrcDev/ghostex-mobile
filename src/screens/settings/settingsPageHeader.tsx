import type { FunctionComponent, ReactElement } from 'react';

import { useConnectorsComputer } from '../../settings/connectors';
import { useMacPermissionsComputer } from '../../settings/macPermissions';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { AgentsHubHeaderButton, useAgentsHubSaving } from './agentsHub/EditorView';
import { settingsPageUsesComputer, type SettingsPageId } from './pages';
import { ConnectorsComputerButton, MacPermissionsComputerButton, SharedComputerButton } from './SettingsComputerButton';
import { ThemeResetHeaderButton } from './ThemePage';

/**
 * What stands beside a Settings page's title: Themes' Reset, the Agents Hub editor's Save, or the computer the page
 * changes. Undefined when there is nothing, never an empty element: iOS draws a header button's bubble around one.
 */
export function useSettingsPageHeader(page: SettingsPageId): ReactElement<object, FunctionComponent> | undefined {
  const editing = useAgentsHubSaving();
  const shared = useSettingsComputer().machines.length;
  const connectors = useConnectorsComputer(page === 'connectors').machines.length;
  const macs = useMacPermissionsComputer(page === 'macPermissions').machines.length;
  if (page === 'theme') return <ThemeResetHeaderButton />;
  if (page === 'agentsHub' && editing) return <AgentsHubHeaderButton />;
  if (page === 'connectors') return connectors > 1 ? <ConnectorsComputerButton /> : undefined;
  if (page === 'macPermissions') return macs > 1 ? <MacPermissionsComputerButton /> : undefined;
  return settingsPageUsesComputer(page) && shared > 1 ? <SharedComputerButton /> : undefined;
}
