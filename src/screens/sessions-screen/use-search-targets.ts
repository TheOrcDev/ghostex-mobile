/**
 * What a tap on a row of the search opens when it is no chat (components/sessions/SessionSearchSheet.tsx): each the way
 * its own list on the phone does. A project goes to its computer and workspace and opens its menu; a saved prompt goes
 * to the chat picker of a share, which puts it in the box of the chat picked, unsent.
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useRef } from 'react';
import { Platform } from 'react-native';

import type { Notice } from '../../components/common/NoticeToast';
import { projectHeaderOf } from '../../contract/grouping';
import { DocsCopy } from '../../copy';
import { openComputerFile } from '../../docs/openComputerFile';
import { openProjectFile } from '../../files/openProjectFile';
import { failureMessage } from '../../files/request';
import { openInboxItem } from '../../inbox/open';
import { useInventoryStore } from '../../inventory/store';
import type { MachineRecord } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import type { OtherTarget } from '../../search/rows';
import type { ProjectFileHit } from '../../sessions/projectFileSearch';
import { useSettingsComputer } from '../../settings/settingsComputer';
import { receiveShared } from '../../share/shareInbox';
import { useOpenMachineLink } from '../../webPreview/useOpenMachineLink';
import { projectWorkspaceIdOf } from '../../workspaces/workspaceFilter';
import type * as SettingsPagesModule from '../settings/pages';
import type { SettingsSearchResult } from '../settings/search/settingsSearchIndex';
import type * as SettingsHomeModule from '../settings/settingsHome';
import type { Overlay } from './session-actions';

export type SearchTargetsDeps = {
  navigation: NativeStackScreenProps<RootStackParamList, 'Sessions'>['navigation'];
  machineById: (machineId: string) => MachineRecord | null;
  /** The computer whose list shows. */
  shownMachineId: string | null;
  selectMachine: (machineId: string) => void;
  selectWorkspace: (machineId: string, workspaceId: string) => void;
  setOverlay: (overlay: Overlay) => void;
  restoreRecentProject: (target: MachineRecord, projectId: string, title: string) => Promise<void>;
  openBot: (machineId: string, bot: { botId: string; name: string }) => void;
  showNotice: (notice: Omit<Notice, 'id'>) => void;
  clearLastingNotice: () => void;
  closeSearch: () => void;
};

export function useSearchTargets({
  navigation,
  machineById,
  shownMachineId,
  selectMachine,
  selectWorkspace,
  setOverlay,
  restoreRecentProject,
  openBot,
  showNotice,
  clearLastingNotice,
  closeSearch,
}: SearchTargetsDeps): { openTarget: (target: OtherTarget) => void; onSearchDismissed: () => void } {
  const openMachineLink = useOpenMachineLink();
  const { machine: settingsMachine } = useSettingsComputer();
  /** iOS: what presents a modal of its own waits until the search has gone. */
  const afterSearch = useRef<(() => void) | null>(null);
  const onSearchDismissed = useCallback(() => {
    const work = afterSearch.current;
    afterSearch.current = null;
    work?.();
  }, []);
  const whenGone = (work: () => void): void => {
    if (Platform.OS === 'ios') afterSearch.current = work;
    else work();
  };

  const openProject = ({ machineId, projectId, title, closed }: Extract<OtherTarget, { kind: 'project' }>): void => {
    const target = machineById(machineId);
    if (target === null) return;
    if (shownMachineId !== machineId) selectMachine(machineId);
    if (closed) {
      void restoreRecentProject(target, projectId, title);
      return;
    }
    const summary = useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary;
    if (summary == null) return;
    const workspaceId = projectWorkspaceIdOf(summary, projectId);
    if (workspaceId !== null) selectWorkspace(machineId, workspaceId);
    const header = projectHeaderOf(machineId, summary, projectId, { throughCollections: true });
    if (header === null) return;
    whenGone(() => setOverlay({ kind: 'projectMenu', ctx: { machine: target, header }, menuPath: [] }));
  };

  const openFile = (file: ProjectFileHit): void => {
    if (file.entryPath === null) {
      // In one of the project's extra folders, which Files does not list: opened as a chat link to it is.
      openComputerFile(navigation, file.machineId, file.path, {
        projectId: file.projectId,
        notify: (message, error, title) => showNotice({ message, error, ...(title !== undefined ? { title } : {}) }),
      });
      return;
    }
    // Its size and its page link come from the computer first, so the tap is answered meanwhile.
    showNotice({ message: DocsCopy.opening, error: false, lasting: true });
    void openProjectFile(navigation, { ...file, entryPath: file.entryPath, size: null }).then(
      clearLastingNotice,
      (error: unknown) => showNotice({ title: DocsCopy.openFailed, message: failureMessage(error), error: true }),
    );
  };

  const openSetting = ({ route, page, focus }: SettingsSearchResult): void => {
    if (route === 'Automations') navigation.navigate('Automations');
    else if (route === 'ComputerPage' && settingsMachine !== null) {
      navigation.navigate('MachineForm', { machineId: settingsMachine.id, at: 'power' });
    } else {
      const opened = page ?? 'devices';
      // Settings' own modules load on the first setting opened here: the Sessions screen starts without them. Back
      // from the page shows the list it is in.
      const { settingsPageSide } = require('../settings/pages') as typeof SettingsPagesModule;
      const { showSettingsSide } = require('../settings/settingsHome') as typeof SettingsHomeModule;
      showSettingsSide(settingsPageSide(opened));
      navigation.navigate('SettingsPage', {
        page: opened,
        ...(focus === undefined ? {} : { focus: { ...focus, at: Date.now() } }),
      });
    }
  };

  const openTarget = (target: OtherTarget): void => {
    closeSearch();
    switch (target.kind) {
      case 'project':
        return openProject(target);
      case 'inbox':
        return openInboxItem({ machineId: target.machineId }, target.item);
      case 'page':
        return openMachineLink(target.machineId, target.url);
      case 'setting':
        return openSetting(target.result);
      case 'file':
        return openFile(target.file);
      case 'bot':
        return whenGone(() => openBot(target.machineId, { botId: target.botId, name: target.name }));
      case 'automation': {
        const { machineId, projectId, projectName } = target;
        return navigation.navigate('Automations', { machineId, projectId, projectName });
      }
      case 'prompt':
        receiveShared([{ kind: 'text', text: target.content }]);
        return navigation.navigate('ShareToChat');
    }
  };
  return { openTarget, onSearchDismissed };
}
