/**
 * ghostex-mobile entry: dark navigation shell over the shared TS core.
 * Welcome shows while no machine is saved; once one exists Sessions is home.
 * The setup routes (ConnectChoose, ScanCode, TailscaleForm, SshDetailsForm, MachineForm, MachineSection) are registered in both states so the stack survives the
 * moment the first machine is saved mid-flow.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DarkTheme, DefaultTheme, NavigationContainer, NavigationContext, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { RootStackParamList } from './src/navigation/types';
import { initAlerts } from './src/app/alerts';
import { initAutoReconnect, redialAfterServerStop } from './src/app/autoReconnect';
import { installEasyConnectLinkKeys } from './src/machines/easyConnectLinkKey';
import { checkForCrashReport, noteCrashRoute } from './src/app/crashReports';
import { initMobileAnalytics, reportMobileView } from './src/analytics/clientView';
import { flushPendingDeepLink, initDeepLinks, navigationRef } from './src/app/deepLinks';
import { initShareTarget } from './src/share/shareTarget';
import { initAppLifecycle } from './src/app/lifecycle';
import { reconcileInheritedNative } from './src/app/inheritedNative';
import { preloadStartupStorage } from './src/app/startupStorage';
import { hydrateRemoteEnvironments } from './src/remote/commands';
import { hydrateServerEndpointCache } from './src/chat/rust/serverEndpoint';
import { initRouteMoveBack } from './src/app/routeMoveBack';
import { initSettingsSync } from './src/settingsSync/settingsSync';
import { useBroadcastMode } from './src/settingsSync/broadcastMode';
import { initBroadcastScreenCapture, useBroadcastCaptureChecked } from './src/settingsSync/broadcastMode';
import { initBroadcastWasmKnownValues } from './src/broadcast/wasmMask';
import { useSyncedEntriesStore } from './src/settingsSync/syncedEntries';
import { initLiveActivity } from './src/notifications/liveActivity';
import { initLiveActivityPush } from './src/notifications/liveActivityPushStore';
import { initWidgets } from './src/notifications/widgets';
import { initPersistentNotification } from './src/app/persistentNotification';
import { securityNoticeTarget } from './src/app/securityNotice';
import { useMachinesStore } from './src/machines/store';
import { useInventoryStore } from './src/inventory/store';
import { initAttentionNotifications } from './src/notifications/feedStore';
import { initPaneLayouts } from './src/panes/store';
import { initPushNotifications } from './src/notifications/pushStore';
import { useAgentHotkeysStore } from './src/settings/agentHotkeys';
import { useExtraKeysStore } from './src/settings/extraKeys';
import { initSettingsNativeSync } from './src/settings/nativeSync';
import { useSettingsStore } from './src/settings/store';
import { initChatGridClaim } from './src/terminal/chatGridClaim';
import { initTerminalKeepAwake } from './src/terminal/keepAwake';
import { initTerminalEvents, useTerminalStore } from './src/terminal/sessions';
import { initTabTitleSync } from './src/terminal/tabTitles';
import { initNotSentKeys } from './src/terminal/notSentKeys';
import { initZmxDisplayPolicy } from './src/terminal/zmxDisplay';
import { initAppUpdates } from './src/updates/appUpdateStore';
import { initTestFlightNotice } from './src/updates/testFlightNotice';
import { initOverTheAirUpdates } from './src/updates/overTheAir';
import { OverTheAirWatcher } from './src/updates/OverTheAirWatcher';
import { noteAutoReloadEdit } from './src/updates/autoApplyGuard';
import { RELOAD_RESTORE_STORAGE_KEY, restoreAfterReload } from './src/updates/reloadRestore';
import { useCollapseStore } from './src/components/sessions/collapseStore';
import { useLauncherStore } from './src/components/sessions/launcherStore';
import { useSpacesStore } from './src/spaces/store';
import { useWorkspacesStore } from './src/workspaces/store';
import { useUnifiedListStore } from './src/screens/sessions-screen/unified-list-store';
import { UNIFIED_SAVED_STATE_KEY } from './src/contract/unified/saved';
import { hydrateVoiceCapabilities, VOICE_CAPABLE_STORAGE_KEY } from './src/voice/VoiceButton';
import { addProjectSourceLabel } from './src/addProject/sources';

import CrashReportPrompt from './src/components/common/CrashReportPrompt';
import { useBarGeometryStore } from './src/components/common/verticalBar/barGeometry';
import { useStackHeaderOptions } from './src/components/common/verticalBar/StackHeader';
import VerticalBarArea, { useTwoColumns } from './src/components/common/verticalBar/VerticalBarArea';
import { ChatCoreWebViewHost } from './src/chat/rust/wasm-core/ChatCoreWebView';
import ExtraKeysEditorScreen from './src/screens/ExtraKeysEditorScreen';
import FeedbackScreen from './src/screens/FeedbackScreen';
import AgentHotkeysEditorScreen from './src/screens/AgentHotkeysEditorScreen';
import CommandPadKeysEditorScreen from './src/screens/CommandPadKeysEditorScreen';
import LicenceNoticeScreen from './src/screens/LicenceNoticeScreen';
import CrashReportScreen, { crashReportScreenTitle } from './src/screens/settings/CrashReportScreen';
import AddProjectAskScreen from './src/screens/AddProjectAskScreen';
import AddProjectDestinationScreen from './src/screens/AddProjectDestinationScreen';
import AddProjectLocalScreen from './src/screens/AddProjectLocalScreen';
import AddProjectRepositoryScreen from './src/screens/AddProjectRepositoryScreen';
import AddProjectSourceScreen from './src/screens/AddProjectSourceScreen';
import MachineFormScreen from './src/screens/MachineFormScreen';
import MachinesScreen from './src/screens/MachinesScreen';
import SessionsScreen from './src/screens/SessionsScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SettingsPageScreen from './src/screens/settings/SettingsPageScreen';
import { SETTINGS_PAGES } from './src/screens/settings/pages';
import StartingChatScreen from './src/screens/StartingChatScreen';
import TerminalScreen from './src/screens/TerminalScreen';
import VoiceScreen from './src/screens/VoiceScreen';
import { initVoice } from './src/voice/conversation';
import FindPromptScreen from './src/screens/FindPromptScreen';
import FindPromptsScreen from './src/screens/FindPromptsScreen';
import WebPreviewPortsScreen from './src/screens/WebPreviewPortsScreen';
import WebPreviewScreen from './src/screens/WebPreviewScreen';
import RemoteScreenScreen from './src/screens/RemoteScreenScreen';
import RemoteScreenSnapshotScreen from './src/screens/RemoteScreenSnapshotScreen';
import WelcomeScreen from './src/screens/WelcomeScreen';
import ConnectChooseScreen from './src/screens/ConnectChooseScreen';
import ScanCodeScreen from './src/screens/ScanCodeScreen';
import CantReachScreen from './src/screens/CantReachScreen';
import AttentionListScreen from './src/screens/AttentionListScreen';
import InboxScreen from './src/screens/InboxScreen';
import InboxCatchUpScreen from './src/screens/inbox/InboxCatchUpScreen';
import ShareToChatScreen from './src/screens/ShareToChatScreen';
import ChangesScreen from './src/screens/ChangesScreen';
import DocsScreen from './src/screens/DocsScreen';
import DocViewerScreen from './src/screens/DocViewerScreen';
import SshAccessHelpScreen from './src/screens/SshAccessHelpScreen';
import UsageScreen from './src/screens/UsageScreen';
import AccountsScreen from './src/accounts/AccountsScreen';
import CliProxyStatusScreen from './src/accounts/CliProxyStatusScreen';
import ApprovalsScreen from './src/screens/ApprovalsScreen';
import ImportChatsScreen from './src/screens/ImportChatsScreen';
import LinkComputersScreen from './src/screens/LinkComputersScreen';
import MeshScreen from './src/screens/MeshScreen';
import AutomationsScreen from './src/screens/AutomationsScreen';
import SshPairingNotices from './src/components/security/SshPairingNotices';
import EasyConnectFallbackAsk from './src/components/security/EasyConnectFallbackAsk';
import GroupComputersAsk from './src/components/security/GroupComputersAsk';
import ApprovalAlerts from './src/components/security/ApprovalAlerts';
import BroadcastIndicator from './src/components/common/BroadcastIndicator';
import { WindowPages } from './src/components/common/AppModal';
import { ToastHost } from './src/components/common/appToast';
import { AlertHost } from './src/components/common/dialog/AlertHost';
import { PageShareHost } from './src/sharing/pageShare';
import { HexSetupSheet } from './src/components/machines/HexSetupSheet';
import { ComputerResourcesSheet } from './src/components/sessions/ComputerResourcesSheet';
import TestFlightNotice from './src/components/common/TestFlightNotice';
import { useWebPreviewStore } from './src/webPreview/store';
import {
  AddProjectCopy,
  ApprovalsCopy,
  ImportChatsCopy,
  AutomationsCopy,
  BeadsCopy,
  ChangesCopy,
  ConnectStartCopy,
  DocsCopy,
  FeedbackCopy,
  FindPromptsCopy,
  LinkComputersCopy,
  MachineCopy,
  InboxCopy,
  NotificationsCopy,
  ShareCopy,
  AccountsCopy,
  PanesCopy,
  ScanCopy,
  SettingsCopy,
  WebPreviewCopy,
} from './src/copy';
import { MeshCopy } from './src/copy/mesh';
import { MachinesCopy, SshAccessCopy, TailscaleFormCopy, SshDetailsFormCopy } from './src/copy/machines';
import { isSettingsRoute } from './src/screens/settings/columnRules';
import { ArtPage } from './src/theme/ArtPage';
import { ART_HEADER, isArtPage } from './src/theme/artPages';
import { useHasScreenArtBackdrop } from './src/theme/ScreenArtBackdrop';
import { useAppearance } from './src/theme/useAppearance';
import { useTerminalColours } from './src/theme/useTerminalColours';

const Stack = createNativeStackNavigator<RootStackParamList>();

/** A screen's title, drawn through the masked `Text` (src/broadcast/reactNative.tsx). */
function BroadcastHeaderTitle({ children, tintColor }: { children: string; tintColor?: string }) {
  return (
    <Text numberOfLines={1} style={[styles.headerTitle, tintColor !== undefined ? { color: tintColor } : null]}>
      {children}
    </Text>
  );
}

/**
 * Broadcast mode's header: the title is drawn by the app, masked, and the back button shows no word.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: the native header draws `options.title` itself, past every drawn-text mask, and
 * the iOS back button and its long-press menu draw the screens below by their titles (a project or computer name).
 */
const BROADCAST_HEADER: NativeStackNavigationOptions = {
  headerTitle: BroadcastHeaderTitle,
  headerBackButtonDisplayMode: 'minimal',
  headerBackButtonMenuEnabled: false,
};

/**
 * The stack, with the iPhone Duo's header in the status band or side bar (StackHeader) where it has one.
 * While Settings shows two columns its screens change without a push or pop animation: picking a
 * page swaps the right column, as iPad Settings does.
 */
function DuoStackNavigator({
  screenOptions,
  children,
}: {
  screenOptions: NativeStackNavigationOptions;
  children: ReactNode;
}) {
  const duoOptions = useStackHeaderOptions();
  const twoColumns = useTwoColumns();
  const broadcastMode = useBroadcastMode();
  const art = useHasScreenArtBackdrop();
  const options = useMemo(() => {
    const merged = { ...screenOptions, ...(broadcastMode ? BROADCAST_HEADER : null), ...duoOptions };
    return ({ route }: { route: { name: string } }): NativeStackNavigationOptions =>
{
      const page = art && isArtPage(route.name) ? { ...merged, ...ART_HEADER } : merged;
      return twoColumns && isSettingsRoute(route.name) ? { ...page, animation: 'none' } : page;
    };
  }, [screenOptions, duoOptions, twoColumns, broadcastMode, art]);
  return (
    <Stack.Navigator
      screenOptions={options}
      screenLayout={({ route, children: page }) => <ArtPage route={route.name}>{page}</ArtPage>}
    >
      {children}
    </Stack.Navigator>
  );
}

/** `WindowPages` stands around all the app draws: only under it does one window move at a time (AppModal.tsx). */
export default function App() {
  return (
    <WindowPages.Provider value={NavigationContext}>
      <AppContent />
    </WindowPages.Provider>
  );
}

function AppContent() {
  const appearance = useAppearance();
  const terminalSurface = useTerminalColours().chrome;
  const navigationTheme = useMemo<Theme>(() => {
    const base = appearance.light ? DefaultTheme : DarkTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: appearance.accent,
        background: appearance.background,
        card: appearance.background,
        text: appearance.foreground,
        border: appearance.border,
      },
    };
  }, [appearance]);
  const machinesHydrated = useMachinesStore((state) => state.hydrated);
  const settingsHydrated = useSettingsStore((state) => state.hydrated);
  const [startupUiReady, setStartupUiReady] = useState(false);
  const hydrated = machinesHydrated && settingsHydrated && startupUiReady;
  const syncLoaded = useSyncedEntriesStore((state) => state.loaded);
  const captureChecked = useBroadcastCaptureChecked();
  const hasMachines = useMachinesStore((state) => state.machines.length > 0);
  const storesReadyRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    // One batched AsyncStorage.multiGet for all small startup stores & caches before they hydrate,
    // replacing ~20 separate AsyncStorage/SQLite bridge round trips with a single transaction.
    void preloadStartupStorage([
      'machines.v1',
      'machines.selectedId',
      'machines.cleanHealSig.v1',
      'machines.provenServerKeys.v1',
      'settings.v1',
      'settingsSync.v1',
      'extraKeys.v1',
      'agentHotkeys.v1',
      'verticalBar.geometry.v1',
      'webPreview.v1',
      'terminal.fontSizes.v1',
      'terminal.sessionViewModes.v1',
      'widgets.snapshotMayHoldNames.v1',
      'remoteEnv.cache.v1',
      'serverEndpoint.cache.v1',
      'drawer.disclosure.v2',
      'drawer.launcher.v1',
      'spaces.selectedIdByMachine',
      'workspaces.selectedIdByMachine',
      UNIFIED_SAVED_STATE_KEY,
      RELOAD_RESTORE_STORAGE_KEY,
      VOICE_CAPABLE_STORAGE_KEY,
    ]);
    initTerminalEvents();
    initTabTitleSync();
    initNotSentKeys();
    initZmxDisplayPolicy();
    initAppLifecycle();
    initPersistentNotification();
    initDeepLinks();
    initShareTarget();
    initAlerts();
    initAttentionNotifications();
    initLiveActivity();
    initLiveActivityPush();
    initWidgets();
    initPushNotifications();
    initAutoReconnect();
    initRouteMoveBack();
    // A computer that accepts this phone's own key ends the tunnel on the shared key: dial again on the new one.
    installEasyConnectLinkKeys(redialAfterServerStop);
    initSettingsSync();
    initBroadcastScreenCapture();
    initBroadcastWasmKnownValues();
    initTerminalKeepAwake();
    initChatGridClaim();
    initMobileAnalytics();
    initPaneLayouts();
    initAppUpdates();
    // 11.8.0 is the last TestFlight build: a TestFlight install is asked once to switch to the App Store.
    initTestFlightNotice();
    initOverTheAirUpdates();
    initVoice();
    void checkForCrashReport().catch(() => undefined);
    // Hydrate slim per-machine session inventory cache and local UI stores in parallel so frame 1
    // renders with the saved theme, cached sessions, spaces/groups, and 5 stable bottom-bar icons.
    const cachedInventoryLoaded = useInventoryStore.getState().hydrateFromCache();
    void hydrateRemoteEnvironments();
    void hydrateServerEndpointCache();
    const localUiLoaded = Promise.allSettled([
      cachedInventoryLoaded,
      useCollapseStore.getState().hydrate(),
      useLauncherStore.getState().hydrate(),
      useSpacesStore.getState().hydrate(),
      useWorkspacesStore.getState().hydrate(),
      useUnifiedListStore.getState().hydrateAsync(),
      hydrateVoiceCapabilities(),
    ]);
    // Cap splash hold at 500 ms so slow storage never blocks startup.
    let settled = false;
    const finishUi = () => {
      if (settled) return;
      settled = true;
      setStartupUiReady(true);
    };
    const uiTimeout = setTimeout(finishUi, 500);
    void localUiLoaded.finally(() => {
      clearTimeout(uiTimeout);
      finishUi();
    });
    // Stores keyed by machine id load after the machine list, whose load may merge duplicate
    // records and move their saved data to the record it keeps (healDuplicateComputers).
    const terminalsLoaded = useMachinesStore
      .getState()
      .hydrate()
      .finally(() => {
        void cachedInventoryLoaded.finally(() => {
          useInventoryStore.getState().pruneCachedMachines(useMachinesStore.getState().machines.map((m) => m.id));
        });
        void useWebPreviewStore.getState().hydrate();
        return useTerminalStore.getState().hydrate();
      });
    void useExtraKeysStore.getState().hydrate();
    void useAgentHotkeysStore.getState().hydrate();
    void useBarGeometryStore.getState().hydrate();
    // Native sync installs after hydration so it pushes the persisted values.
    const settingsLoaded = useSettingsStore
      .getState()
      .hydrate()
      .then(() => initSettingsNativeSync());
    // What native kept from before a JavaScript restart (an over-the-air update) is settled once the computers, the
    // terminals and the auto-reconnect setting have loaded (src/app/inheritedNative.ts).
    storesReadyRef.current = Promise.allSettled([terminalsLoaded, settingsLoaded]);
    void storesReadyRef.current.then(() => reconcileInheritedNative());
    return () => clearTimeout(uiTimeout);
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        {/* Syncs natively downloaded OTA updates into overTheAir.ts without rendering UI. */}
        <OverTheAirWatcher />
        {/* The chat core's hidden WebView, the phone's chat brain: 1×1, under the screens, never touched.
            Mounted immediately (never gated behind `hydrated`) so the hidden WebView and WASM warm
            in parallel with startup hydration, keeping the exact same fiber position across renders. */}
        <ChatCoreWebViewHost />
        {!hydrated || !syncLoaded || !captureChecked ? (
          <View style={[styles.splash, { backgroundColor: appearance.background }]} />
        ) : (
          <>
            {/* The screens stay clear of the iPhone Duo's side status bar (VerticalBarArea). */}
            <VerticalBarArea>
          <NavigationContainer
            ref={navigationRef}
            theme={navigationTheme}
            onReady={() => {
              flushPendingDeepLink();
              // Restore open chat + scroll position if we just reloaded into an OTA update.
              void storesReadyRef.current.then(() => restoreAfterReload());
              const current = navigationRef.getCurrentRoute();
              noteCrashRoute(current?.name);
              reportMobileView(current);
              // The 11.0.1 notice opens straight into the scanner when a computer needs this phone paired again.
              void securityNoticeTarget(useMachinesStore.getState().machines).then((target) => {
                if (target === null || !navigationRef.isReady()) return;
                navigationRef.navigate('ScanCode', {
                  rePairMachineId: target.rePairMachineId,
                  securityNotice: { computers: target.computers },
                });
              });
            }}
            onStateChange={() => {
              noteAutoReloadEdit();
              noteCrashRoute(navigationRef.getCurrentRoute()?.name);
              reportMobileView(navigationRef.getCurrentRoute());
            }}
          >
            <StatusBar style={appearance.light ? 'dark' : 'light'} />
            <DuoStackNavigator
              screenOptions={{
                headerStyle: { backgroundColor: appearance.background },
                headerTintColor: appearance.foreground,
                contentStyle: { backgroundColor: appearance.background },
              }}
            >
              {!hasMachines ? (
                <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
              ) : (
                <Stack.Screen name="Sessions" component={SessionsScreen} options={{ headerShown: false }} />
              )}
              <Stack.Screen
                name="Voice"
                component={VoiceScreen}
                options={{ headerShown: false, animation: 'slide_from_bottom' }}
              />
              <Stack.Screen
                name="ConnectChoose"
                component={ConnectChooseScreen}
                options={{ title: ConnectStartCopy.addTitle }}
              />
              <Stack.Screen name="ScanCode" component={ScanCodeScreen} options={{ title: ScanCopy.title }} />
              <Stack.Screen
                name="TailscaleForm"
                component={MachineFormScreen}
                options={{ title: TailscaleFormCopy.navTitle }}
              />
              <Stack.Screen
                name="SshDetailsForm"
                component={MachineFormScreen}
                options={{ title: SshDetailsFormCopy.navTitle }}
              />
              <Stack.Screen
                name="SshAccessHelp"
                component={SshAccessHelpScreen}
                options={{ title: SshAccessCopy.routeTitle }}
              />
              <Stack.Screen
                name="MachineForm"
                component={MachineFormScreen}
                options={({ route }) => ({
                  title:
                    route.params?.machineId !== undefined ? MachineCopy.editor.editTitle : MachineCopy.editor.addTitle,
                })}
              />
              <Stack.Screen
                name="MachineSection"
                component={MachineFormScreen}
                options={{ title: MachineCopy.editor.editTitle }}
              />
              {/* Outside the machine routes: feedback posts with no computer connected. */}
              <Stack.Screen name="Feedback" component={FeedbackScreen} options={{ title: FeedbackCopy.title }} />
              {hasMachines ? (
                <>
                  <Stack.Screen name="Machines" component={MachinesScreen} options={{ title: MachinesCopy.title }} />
                  <Stack.Screen name="CantReach" component={CantReachScreen} options={{ title: '' }} />
                  <Stack.Screen
                    name="Terminal"
                    component={TerminalScreen}
                    options={({ route }) => ({
                      title: route.params.title ?? 'Terminal',
                      headerStyle: { backgroundColor: terminalSurface.background },
                      contentStyle: { backgroundColor: terminalSurface.background },
                    })}
                  />
                  <Stack.Screen
                    name="StartingChat"
                    component={StartingChatScreen}
                    options={({ route }) => ({
                      title: route.params.title,
                      headerStyle: { backgroundColor: terminalSurface.background },
                      contentStyle: { backgroundColor: terminalSurface.background },
                    })}
                  />
                  <Stack.Screen
                    name="FindPrompts"
                    component={FindPromptsScreen}
                    options={{ title: FindPromptsCopy.title }}
                  />
                  <Stack.Screen
                    name="FindPrompt"
                    component={FindPromptScreen}
                    options={{ title: FindPromptsCopy.promptTitle }}
                  />
                  <Stack.Screen
                    name="WebPreviewPorts"
                    component={WebPreviewPortsScreen}
                    options={{ title: WebPreviewCopy.pickerTitle }}
                  />
                  <Stack.Screen name="WebPreview" component={WebPreviewScreen} options={{ headerShown: false }} />
                  <Stack.Screen
                    name="RemoteScreen"
                    component={RemoteScreenScreen}
                    options={{ headerShown: false, gestureEnabled: false }}
                  />
                  <Stack.Screen
                    name="RemoteScreenSnapshot"
                    component={RemoteScreenSnapshotScreen}
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen name="Docs" component={DocsScreen} options={{ title: DocsCopy.listTitle }} />
                  <Stack.Screen name="DocViewer" component={DocViewerScreen} options={{ title: '' }} />
                  <Stack.Screen name="Changes" component={ChangesScreen} options={{ title: ChangesCopy.title }} />
                  {/* CDXC:ProjectBoard 2026-11-13: loaded on first open, so a phone whose computers all have Beads off never evaluates the Beads screens (src/beads/featureSwitch.ts). */}
                  <Stack.Screen
                    name="Beads"
                    getComponent={() => require('./src/screens/BeadsScreen').default}
                    options={{ title: BeadsCopy.title }}
                  />
                  <Stack.Screen
                    name="Bead"
                    getComponent={() => require('./src/screens/BeadScreen').default}
                    options={{ title: '' }}
                  />
                  <Stack.Screen
                    name="ProjectEditor"
                    getComponent={() => require('./src/screens/ProjectEditorScreen').default}
                    options={{ title: '' }}
                  />
                  <Stack.Screen
                    name="SpaceEditor"
                    getComponent={() => require('./src/screens/SpaceEditorScreen').default}
                    options={{ title: '' }}
                  />
                  <Stack.Screen
                    name="Automations"
                    component={AutomationsScreen}
                    options={{ title: AutomationsCopy.title }}
                  />
                  <Stack.Screen
                    name="AutomationEditor"
                    getComponent={() => require('./src/screens/AutomationEditorScreen').default}
                    options={{ title: '' }}
                  />
                  <Stack.Screen
                    name="MediaGen"
                    getComponent={() => require('./src/screens/MediaGenScreen').default}
                    options={{ title: 'Media Gen' }}
                  />
                  <Stack.Screen
                    name="AttentionList"
                    component={AttentionListScreen}
                    options={{ title: NotificationsCopy.title }}
                  />
                  <Stack.Screen name="Inbox" component={InboxScreen} options={{ title: InboxCopy.title }} />
                  <Stack.Screen name="InboxCatchUp" component={InboxCatchUpScreen} options={{ headerShown: false }} />
                  <Stack.Screen
                    name="ShareToChat"
                    component={ShareToChatScreen}
                    options={{ title: ShareCopy.title, presentation: 'modal' }}
                  />
                  <Stack.Screen name="Usage" component={UsageScreen} options={{ title: PanesCopy.usageType }} />
                  <Stack.Screen name="Accounts" component={AccountsScreen} options={{ title: AccountsCopy.title }} />
                  <Stack.Screen name="CliProxyStatus" component={CliProxyStatusScreen} options={{ title: 'CLIProxyAPI' }} />
                  <Stack.Screen name="Approvals" component={ApprovalsScreen} options={{ title: ApprovalsCopy.open }} />
                  <Stack.Screen name="ImportChats" component={ImportChatsScreen} options={{ title: ImportChatsCopy.title }} />
                  <Stack.Screen
                    name="LinkComputers"
                    component={LinkComputersScreen}
                    options={{ title: LinkComputersCopy.sectionLabel }}
                  />
                  <Stack.Screen name="Mesh" component={MeshScreen} options={{ title: MeshCopy.title }} />
                  <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: SettingsCopy.title }} />
                  <Stack.Screen
                    name="SettingsPage"
                    component={SettingsPageScreen}
                    // A page opened from another one is a screen of its own, so Back returns to the page it came from.
                    getId={({ params }) => params.page}
                    options={({ route }) => ({ title: SETTINGS_PAGES[route.params.page].title })}
                  />
                  <Stack.Screen
                    name="ExtraKeysEditor"
                    component={ExtraKeysEditorScreen}
                    options={{ title: SettingsCopy.extraKeysTitle }}
                  />
                  <Stack.Screen
                    name="AgentHotkeysEditor"
                    component={AgentHotkeysEditorScreen}
                    options={{ title: SettingsCopy.agentHotkeysTitle }}
                  />
                  <Stack.Screen
                    name="CommandPadKeysEditor"
                    component={CommandPadKeysEditorScreen}
                    options={{ title: SettingsCopy.padKeysTitle }}
                  />
                  <Stack.Screen
                    name="LicenceNotice"
                    component={LicenceNoticeScreen}
                    options={({ route }) => ({ title: route.params.name })}
                  />
                  <Stack.Screen
                    name="CrashReport"
                    component={CrashReportScreen}
                    options={({ route }) => ({ title: crashReportScreenTitle(route.params.id) })}
                  />
                  <Stack.Screen
                    name="AddProjectSource"
                    component={AddProjectSourceScreen}
                    options={{ title: AddProjectCopy.sourceTitle }}
                  />
                  <Stack.Screen
                    name="AddProjectAsk"
                    component={AddProjectAskScreen}
                    options={{ title: AddProjectCopy.askRowTitle }}
                  />
                  <Stack.Screen
                    name="AddProjectLocal"
                    component={AddProjectLocalScreen}
                    options={{ title: AddProjectCopy.localTitle }}
                  />
                  <Stack.Screen
                    name="AddProjectRepository"
                    component={AddProjectRepositoryScreen}
                    options={({ route }) => ({ title: addProjectSourceLabel(route.params.source) })}
                  />
                  <Stack.Screen
                    name="AddProjectDestination"
                    component={AddProjectDestinationScreen}
                    options={{ title: AddProjectCopy.destinationTitle }}
                  />
                </>
              ) : null}
            </DuoStackNavigator>
          </NavigationContainer>
          {/* Under the screens, not over them: the once-per-crash offer to send its report. */}
          <CrashReportPrompt />
        </VerticalBarArea>
        {/* Pairing this phone with a computer it signs in to over SSH (GitHub #495). */}
        <SshPairingNotices />
        {/* Whether a Tailscale computer falls back to Easy Connect: asked once per computer. */}
        <EasyConnectFallbackAsk />
        <GroupComputersAsk />
        {/* A connected computer's approval request, live (src/security/approvalAlerts.ts). */}
        <ApprovalAlerts />
        {/* Agent switch requests shown as clickable toasts instead of switching automatically. */}
        {/* TestFlight installs only: switch to the App Store version (src/updates/testFlightNotice.ts). */}
        <TestFlightNotice />
        {/* Live computer memory breakdown and relief actions (src/components/sessions/ComputerResourcesSheet.tsx). */}
        <ComputerResourcesSheet />
        {/* Setting up Hex on a computer (src/voice/hexSetup.ts). */}
        <HexSetupSheet />
        {/* Share link picked in a page's row (src/sharing/pageShare.tsx). */}
        <PageShareHost />
        {/* Always-visible indicator while Broadcast mode is active (never masked). */}
        <BroadcastIndicator />
        {/* Short notices and switch requests (src/components/common/appToast.tsx). */}
        <ToastHost />
            {/* `alert()` questions while no sheet is open (src/components/common/dialog/AlertHost.tsx). */}
            <AlertHost />
          </>
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  /** Gesture handler needs a flex root above the navigator for swipe rows to receive touches. */
  root: {
    flex: 1,
  },
  splash: {
    flex: 1,
  },
  /** The native header title's look: iOS 17 semibold, Android 20 medium. */
  headerTitle: Platform.select({
    ios: { fontSize: 17, fontWeight: '600' },
    default: { fontSize: 20, fontWeight: '500' },
  }),
});
