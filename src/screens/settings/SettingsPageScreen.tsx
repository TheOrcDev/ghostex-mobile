import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect } from 'react';

import { useTwoColumns } from '../../components/common/verticalBar/VerticalBarArea';
import type { RootStackParamList } from '../../navigation/types';
import DemoSettingsPage from '../../demo/DemoSettingsPage';
import AdvancedPage from './AdvancedPage';
import AgentsHubPage from './AgentsHubPage';
import AgentPage from './AgentPage';
import AgentsPage from './AgentsPage';
import AllowedFoldersPage from './AllowedFoldersPage';
import AutopilotPage from './AutopilotPage';
import MediaGenPage from './MediaGenPage';
import PastRecordingsPage from './PastRecordingsPage';
import PermissionsPage from './PermissionsPage';
import CollabPage from './CollabPage';
import ChatPage from './ChatPage';
import CrashReportsPage from './CrashReportsPage';
import DevicesPage from './DevicesPage';
import ConnectorsPage from './ConnectorsPage';
import CoordinatorsPage from './CoordinatorsPage';
import DictateLanguagePage from './DictateLanguagePage';
import SoundPickerPage from './SoundPickerPage';
import KeyboardPage from './KeyboardPage';
import NotificationsPage from './NotificationsPage';
import MacPermissionsPage from './MacPermissionsPage';
import LicencesPage from './LicencesPage';
import AboutPage from './AboutPage';
import BroadcastPage from './BroadcastPage';
import ExperiencePartsPage from './ExperiencePartsPage';
import MarkedHandoversPage from './MarkedHandoversPage';
import TerminalButtonsPage from './TerminalButtonsPage';
import WaitingMusicSongPage from './WaitingMusicSongPage';
import { agentPageFamily, SETTINGS_PAGES, type SettingsPageId } from './pages';
import ReadAloudVoicePage from './ReadAloudVoicePage';
import { SettingsColumnsFrame } from './SettingsColumns';
import { useSettingsPageHeader } from './settingsPageHeader';
import { SettingsPageBadge, SettingsPageIntro } from './SettingsControls';
import SessionsListPage from './SessionsListPage';
import SyncPage from './SyncPage';
import TerminalPage from './TerminalPage';
import { SettingsPageBoundary } from './SectionBoundary';
import TerminalPalettePage from './TerminalPalettePage';
import ThemePage from './ThemePage';
import ExperiencePage from './ExperiencePage';
import UpdatesPage from './UpdatesPage';
import DictationPage from './DictationPage';
import PhoneDictationPage from './PhoneDictationPage';
import PhoneVoiceAgentPage from './PhoneVoiceAgentPage';
import VoiceAgentPage from './VoiceAgentPage';
import { SettingsSearchFocusProvider } from './search/SettingsSearchAnchor';
import type { SettingsSearchFocus } from './search/settingsSearchFocus';

/** One Settings page, chosen by the `SettingsPage` route's `page` param; beside the list in two columns. */
export default function SettingsPageScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParamList, 'SettingsPage'>) {
  const { page, focus } = route.params;
  const trailing = useSettingsPageHeader(page);
  const twoColumns = useTwoColumns();
  const button = trailing === undefined || twoColumns ? null : trailing.type;
  // One column: the stack header carries the page's button. Two columns draw it in the page's title row.
  useLayoutEffect(() => {
    const Button = button;
    navigation.setOptions({ headerRight: Button === null ? undefined : () => <Button /> });
  }, [navigation, button]);
  return (
    <SettingsColumnsFrame title={SETTINGS_PAGES[page].title} trailing={trailing}>
      <SettingsPageContent page={page} focus={focus} />
    </SettingsColumnsFrame>
  );
}

/**
 * A Settings page's content; a page that throws leaves the rest of Settings usable (the boundary resets per page).
 * `focus`: the row a Settings search result opened it at.
 */
export function SettingsPageContent({ page, focus }: { page: SettingsPageId; focus?: SettingsSearchFocus }) {
  return (
    <SettingsPageBoundary key={page} name={`settings:${page}`}>
      <SettingsPageIntro.Provider value={SETTINGS_PAGES[page].description}>
        <SettingsPageBadge.Provider value={SETTINGS_PAGES[page].badge}>
          <SettingsSearchFocusProvider focus={focus}>
            <SettingsPageBody page={page} />
          </SettingsSearchFocusProvider>
        </SettingsPageBadge.Provider>
      </SettingsPageIntro.Provider>
    </SettingsPageBoundary>
  );
}

function SettingsPageBody({ page }: { page: SettingsPageId }) {
  const agent = agentPageFamily(page);
  if (agent !== null) return <AgentPage family={agent} />;
  switch (page) {
    case 'updates':
      return <UpdatesPage />;
    case 'experience':
      return <ExperiencePage />;
    case 'theme':
      return <ThemePage />;
    case 'sessionsList':
      return <SessionsListPage />;
    case 'chat':
      return <ChatPage />;
    case 'agents':
      return <AgentsPage />;
    case 'dictation':
      return <DictationPage />;
    case 'voiceAgent':
      return <VoiceAgentPage />;
    case 'phoneDictation':
      return <PhoneDictationPage />;
    case 'phoneVoiceAgent':
      return <PhoneVoiceAgentPage />;
    case 'terminal':
      return <TerminalPage />;
    case 'keyboard':
      return <KeyboardPage />;
    case 'notifications':
      return <NotificationsPage />;
    case 'devices':
      return <DevicesPage />;
    case 'sync':
      return <SyncPage />;
    case 'mediaGen':
      return <MediaGenPage />;
    case 'coordinators':
      return <CoordinatorsPage />;
    case 'permissions':
      return <PermissionsPage />;
    case 'macPermissions':
      return <MacPermissionsPage />;
    case 'autopilot':
      return <AutopilotPage />;
    case 'agentsHub':
      return <AgentsHubPage />;
    case 'connectors':
      return <ConnectorsPage />;
    case 'collab':
      return <CollabPage />;
    case 'advanced':
      return <AdvancedPage />;
    case 'about':
      return <AboutPage />;
    case 'broadcast':
      return <BroadcastPage />;
    case 'experienceParts':
      return <ExperiencePartsPage />;
    case 'markedHandovers':
      return <MarkedHandoversPage />;
    case 'terminalButtons':
      return <TerminalButtonsPage />;
    case 'waitingMusicSong':
      return <WaitingMusicSongPage />;
    case 'demo':
      return <DemoSettingsPage />;
    case 'readAloudVoice':
      return <ReadAloudVoicePage />;
    case 'dictateLanguage':
      return <DictateLanguagePage />;
    case 'pastRecordings':
      return <PastRecordingsPage />;
    case 'allowedFolders':
      return <AllowedFoldersPage />;
    case 'finishedSound':
      return <SoundPickerPage kind="finished" />;
    case 'needsYouSound':
      return <SoundPickerPage kind="needsYou" />;
    case 'terminalPaletteDark':
      return <TerminalPalettePage dark />;
    case 'terminalPaletteLight':
      return <TerminalPalettePage dark={false} />;
    case 'licences':
      return <LicencesPage />;
    case 'crashReports':
      return <CrashReportsPage />;
  }
}
