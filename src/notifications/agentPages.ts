/**
 * The pages an agent asks to show with `ghostex open-page <page>` that the phone has, opened from the toast's Open.
 * SEE-ALSO: `APP_PAGES` in packages/gx-core/src/renderer_commands/verbs.rs in the Ghostex repo.
 */

import { navigationRef } from '../app/deepLinks';

/** Opens `page` of `machineId`. False when the phone has no such page: the toast then opens the chat or Sessions. */
export function openAgentPage(machineId: string, page: string | undefined): boolean {
  if (!navigationRef.isReady()) return false;
  switch (page) {
    case 'usage':
      navigationRef.navigate('Usage', { machineId });
      return true;
    case 'notifications':
      navigationRef.navigate('AttentionList');
      return true;
    case 'inbox':
      navigationRef.navigate('Inbox');
      return true;
    case 'automations':
      navigationRef.navigate('Automations', { machineId });
      return true;
    case 'media':
      navigationRef.navigate('MediaGen', { machineId });
      return true;
    case 'devices':
      navigationRef.navigate('Machines');
      return true;
    case 'agents-hub':
      navigationRef.navigate('SettingsPage', { page: 'agentsHub' });
      return true;
    case 'theme':
      navigationRef.navigate('SettingsPage', { page: 'theme' });
      return true;
    default:
      return false;
  }
}
