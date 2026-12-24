/**
 * Run with `bun test src/screens/sessions-screen/neonHubSession.test.ts`. What the phone does with a Neon Hub session:
 * tapping it opens a chat, not a terminal, and its menu offers what an OpenCode session's does (Fork while it runs
 * Native, Full Reload, Export, Copy Details), through the real chat rule and the real menu.
 */

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types). The mocks
// stand in for the native modules those two reach at import and for the app modules that need more of them (computer
// commands, navigation, updates, free computers), as in settingsSync/sidebarOrganization.test.ts; the modules under
// test are imported after them.
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void; not: Matchers };
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

const noop = () => null;
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (options: { ios?: unknown }) => options.ios },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  AppState: { addEventListener: () => ({ remove: noop }), currentState: 'active' },
  NativeModules: {},
}));
jest.mock('react-native-svg', () => ({
  default: noop,
  Svg: noop,
  Path: noop,
  Circle: noop,
  Rect: noop,
  G: noop,
  Line: noop,
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }));
jest.mock('expo-constants', () => ({ default: { expoConfig: null } }));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: () => Promise.resolve(null),
  setItemAsync: () => Promise.resolve(),
  deleteItemAsync: () => Promise.resolve(),
}));
jest.mock('../../../modules/ghostex-native/src', () => ({ GhostexNative: {} }));
jest.mock('../../../modules/ghostex-native/src/GhostexCrashReports', () => ({ default: null }));
jest.mock('../../app/deepLinks', () => ({
  deepLinkStoresReady: noop,
  flushPendingDeepLink: noop,
  initDeepLinks: noop,
  navigateWhenReady: noop,
  navigationRef: noop,
  openDeepLink: noop,
  personNavigations: noop,
  setSessionOpenedMarker: noop,
  tapOpens: noop,
}));
jest.mock('../../cloudBoxes/actions', () => ({
  deleteBox: noop,
  openBoxPullRequest: noop,
  pullBoxBranch: noop,
  setProviderBoxOps: noop,
  stopBox: noop,
}));
jest.mock('../../components/sessions/cli', () => ({
  GhostexCliFailure: noop,
  createdSessionId: noop,
  runGhostexCli: noop,
}));
jest.mock('../../remote/commands', () => ({
  OwnUploadError: noop,
  WSL_PROBE_FAILED_CODE: noop,
  cachedRemoteEnvironment: noop,
  execRemoteCommand: noop,
  execRemoteScript: noop,
  forgetRemoteEnvironment: noop,
  hydrateRemoteEnvironments: noop,
  remoteEnvironment: noop,
  remoteShellCommand: noop,
  remoteTerminalCommand: noop,
  remoteUploadPath: noop,
  terminalCommandFor: noop,
  uploadOverLink: noop,
}));
jest.mock('../../updates/overTheAir', () => ({
  OTA_ENABLED: noop,
  checkForAppUpdate: noop,
  initOverTheAirUpdates: noop,
  manifestAppVersion: noop,
  noteDownloadedUpdate: noop,
  overTheAirReleaseVersion: noop,
  restartToApplyUpdate: noop,
  runningAppVersion: noop,
  updateDetails: noop,
  useDownloadedUpdate: noop,
  useRunningUpdate: noop,
}));
jest.mock('../../theme/artworks', () => ({ sanitizeWindowArt: (_value: unknown, fallback = 'none') => fallback }));

const { normalizeMobileSummary } = await import('../../contract/mobileSummary');
const { canForkAgentSession } = await import('../../sessions/sessionCommands');
const { sessionHasChatView, sessionOpensInChatView } = await import('../terminal-screen/session-lookups');
const { useTerminalStore } = await import('../../terminal/sessions');
const { buildSessionMenu, sessionMenuInputFromSummary } = await import('./sidebar-menus');
const { sessionMenuLayoutNow } = await import('../../session-menu/layout');

const NEON_HUB = { agent: 'neon-hub', agentIcon: 'neon', agentName: 'Neon Hub' };
const OPENCODE = { agent: 'opencode', agentIcon: 'opencode', agentName: 'OpenCode' };
const ANTIGRAVITY = { agent: 'antigravity', agentIcon: 'antigravity-cli', agentName: 'Neon' };

const summaryOf = (session: Record<string, unknown>) =>
  normalizeMobileSummary({
    projects: [{ projectId: 'P1', name: 'Site' }],
    sessions: [{ sessionId: 'S1', projectId: 'P1', provider: 'zmx', title: 'Fix the page', isLive: true, ...session }],
  })!;
const menuOf = (session: Record<string, unknown>): string => {
  const summary = summaryOf({ agentSessionId: 'ses_1', ...session });
  return JSON.stringify(
    buildSessionMenu(sessionMenuInputFromSummary(summary, summary.sessions[0]), sessionMenuLayoutNow()),
  );
};

test('tapping a Neon Hub session opens its chat, and a session of an agent without one its terminal', () => {
  const session = summaryOf(NEON_HUB).sessions[0];
  expect(sessionHasChatView(session)).toBe(true);
  expect(sessionOpensInChatView('m1:S1', session)).toBe(true);
  useTerminalStore.getState().setSessionViewMode('m1:S1', 'terminal');
  expect(sessionOpensInChatView('m1:S1', session)).toBe(false);
  expect(sessionHasChatView(summaryOf({ agent: 'droid', agentIcon: 'factory-droid' }).sessions[0])).toBe(false);
});

test('its menu is the menu of an OpenCode session, Native and Terminal-based', () => {
  for (const nonCliMode of [true, false]) {
    const neonHub = menuOf({ ...NEON_HUB, nonCliMode });
    expect(neonHub.includes('Agent: Neon Hub')).toBe(true);
    expect(neonHub.replaceAll('Neon Hub', 'OpenCode')).toBe(menuOf({ ...OPENCODE, nonCliMode }));
    expect(neonHub.includes('"label":"Fork')).toBe(nonCliMode);
  }
});

test('it forks while it runs Native, as OpenCode does', () => {
  for (const icon of ['neon', 'opencode']) {
    expect(canForkAgentSession(icon, true)).toBe(true);
    expect(canForkAgentSession(icon, false)).toBe(false);
  }
});

test('an Antigravity agent someone named Neon keeps its own menu', () => {
  const antigravity = menuOf({ ...ANTIGRAVITY, nonCliMode: true });
  expect(antigravity.includes('"label":"Fork')).toBe(false);
  expect(antigravity.replace('Neon Session ID', 'Antigravity Session ID')).toBe(
    menuOf({ ...ANTIGRAVITY, agentName: 'Antigravity', nonCliMode: true }),
  );
});
