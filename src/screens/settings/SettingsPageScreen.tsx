import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../../navigation/types';
import DemoSettingsPage from '../../demo/DemoSettingsPage';
import AdvancedPage from './AdvancedPage';
import AgentsHubPage from './AgentsHubPage';
import { AgentsHubHeaderButton } from './agentsHub/EditorView';
import AllowedFoldersPage from './AllowedFoldersPage';
import AutopilotPage from './AutopilotPage';
import BackgroundModelPage from './BackgroundModelPage';
import MediaGenPage from './MediaGenPage';
import PermissionsPage from './PermissionsPage';
import CollabPage from './CollabPage';
import ChatPage from './ChatPage';
import CrashReportsPage from './CrashReportsPage';
import ConnectionPage from './ConnectionPage';
import ConnectorsPage from './ConnectorsPage';
import CoordinatorsPage from './CoordinatorsPage';
import DictateLanguagePage from './DictateLanguagePage';
import SoundPickerPage from './SoundPickerPage';
import KeyboardPage from './KeyboardPage';
import NotificationsPage from './NotificationsPage';
import LiveActivityPage from './LiveActivityPage';
import MacPermissionsPage from './MacPermissionsPage';
import LicencesPage from './LicencesPage';
import PrivacyAnalyticsPage from './PrivacyAnalyticsPage';
import { SETTINGS_PAGES, type SettingsPageId } from './pages';
import ReadAloudVoicePage from './ReadAloudVoicePage';
import { SettingsColumnsFrame } from './SettingsColumns';
import { SettingsPageBadge, SettingsPageIntro } from './SettingsControls';
import SessionsListPage from './SessionsListPage';
import SyncPage from './SyncPage';
import TerminalPage from './TerminalPage';
import { SettingsPageBoundary } from './SectionBoundary';
import TerminalPalettePage from './TerminalPalettePage';
import ThemePage, { ThemeResetHeaderButton } from './ThemePage';
import ExperiencePage from './ExperiencePage';
import UpdatesPage from './UpdatesPage';
import VoicePage from './VoicePage';
import { SettingsSearchFocusProvider } from './search/SettingsSearchAnchor';
import type { SettingsSearchFocus } from './search/settingsSearchFocus';

/** One Settings page, chosen by the `SettingsPage` route's `page` param; beside the list in two columns. */
export default function SettingsPageScreen({ route }: NativeStackScreenProps<RootStackParamList, 'SettingsPage'>) {
  const { page, focus } = route.params;
  return (
    <SettingsColumnsFrame
      title={SETTINGS_PAGES[page].title}
      trailing={
        page === 'theme' ? <ThemeResetHeaderButton /> : page === 'agentsHub' ? <AgentsHubHeaderButton /> : undefined
      }
    >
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
    case 'voice':
      return <VoicePage />;
    case 'terminal':
      return <TerminalPage />;
    case 'keyboard':
      return <KeyboardPage />;
    case 'notifications':
      return <NotificationsPage />;
    case 'liveActivity':
      return <LiveActivityPage />;
    case 'connection':
      return <ConnectionPage />;
    case 'sync':
      return <SyncPage />;
    case 'backgroundModel':
      return <BackgroundModelPage />;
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
    case 'privacy':
      return <PrivacyAnalyticsPage />;
    case 'demo':
      return <DemoSettingsPage />;
    case 'readAloudVoice':
      return <ReadAloudVoicePage />;
    case 'dictateLanguage':
      return <DictateLanguagePage />;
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
