/**
 * Run with `bun test src/screens/settings/search/settingsSearch.test.ts`. The Settings search result for Group sessions
 * by tags in both sidebars, through the real search (`searchSettings`) and the real landing choice of the opened page
 * (`focusedAnchor`), over the rows Sidebar & Sessions' Layout section draws in each sidebar with Computers set to One
 * list (SessionsListPage.tsx), under the page's labels.
 * Expectations come from the requirements: in the Project sidebar the result says where
 * the switch is and leads to the Sidebar choice without changing it; once Unified is chosen there, the switch's row is
 * on the page and the landing moves to it; in the Unified sidebar the result opens the switch.
 */

// A `!` on `result.focus` follows the case's expectation of that landing place, which fails first were it missing, and
// an `as const` keeps a literal type; neither checks anything at run time.

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types). The
// mocks stand in for the modules that tell the Settings list which other pages this phone has (notifications, Live
// Activities, voice, updates, the Android self-update flag), and for what the real crash-report module reaches at
// import: React Native, the clipboard, the phone's storage and secure store, the native modules and the theme
// artworks, the same stand-ins as in sidebarOrganization.test.ts. Without any one of them but the storage, Bun cannot
// load this file. Bun does load the phone's real storage module; its stand-in stays so that the stores the
// crash-report module reaches read and write the stand-in, not that module. Bun shares a stand-in with every test
// file of the run, and that file needs the whole crash-report module, so it is not stood in. The modules under test
// are imported after them. React Native is never loaded: the landing choice lives in settingsSearchFocus.ts.
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void; toBeNull(): void; not: Matchers };
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

jest.mock('../../../config/featureFlags', () => ({ ANDROID_SELF_UPDATE_ENABLED: false }));
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (options: { ios?: unknown }) => options.ios },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  AppState: { addEventListener: () => ({ remove: () => null }), currentState: 'active' },
  NativeModules: {},
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
// The language files' module, which the text formatting reaches at import, reads the app's version and its documents
// folder only when a language is picked; nothing here picks one, so both stand in empty.
jest.mock('expo-constants', () => ({ default: { expoConfig: null } }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: () => Promise.resolve(null),
  setItemAsync: () => Promise.resolve(),
  deleteItemAsync: () => Promise.resolve(),
}));
jest.mock('../../../../modules/ghostex-native/src/GhostexCrashReports', () => ({ default: null }));
jest.mock('../../../../modules/ghostex-native/src', () => ({ GhostexNative: {} }));
jest.mock('../../../theme/artworks', () => ({ sanitizeWindowArt: (_value: unknown, fallback = 'none') => fallback }));
jest.mock('../../../notifications/liveActivityPushStore', () => ({ LIVE_ACTIVITY_PUSH_SUPPORTED: true }));
jest.mock('../../../notifications/notificationCentre', () => ({ NOTIFICATIONS_SUPPORTED: true }));
jest.mock('../../../notifications/liveActivity', () => ({ LIVE_ACTIVITY_SUPPORTED: true }));
jest.mock('../../../updates/overTheAir', () => ({ OTA_ENABLED: true }));
jest.mock('../../../voice/conversation', () => ({ VOICE_SUPPORTED: true }));
// The Voice page's waiting music choices (its module loads expo-asset and the music files at import).
jest.mock('../../../voice/waitingMusic', () => ({ WAITING_MUSIC_PIECES: [] }));

const { searchSettings } = await import('./settingsSearchIndex');
const { focusedAnchor } = await import('./settingsSearchFocus');
const { SessionGroupsCopy } = await import('../../../copy');

const SECTION = 'settings:sessions-list:sidebar';
const SWITCH = 'Group sessions by tags';
const row = (label: string) => ({ section: SECTION, kind: 'row' as const, label });

/**
 * The Layout section's anchors as SessionsListPage draws them in each sidebar with Computers set to One list (which
 * draws every row), in order and under the page's labels.
 */
const PROJECT_ROWS = [
  { section: SECTION, kind: 'header' as const, label: 'Layout' },
  row('Sidebar'),
  row('Computers'),
  row('Merge copies of the same repository'),
  row('Hide projects without sessions'),
  row('Worktree sessions'),
  row("Hide sessions and projects from computers that aren't connected"),
  row('Group working sessions'),
  row('Pinned order'),
  row('Enable session parking'),
];
const UNIFIED_ROWS = [
  ...PROJECT_ROWS.slice(0, 4),
  row(SWITCH),
  row('Moving section'),
  row('Group by project'),
  row('Session order'),
  ...PROJECT_ROWS.slice(8),
];

const resultFor = (query: string, title: string, sidebar: 'project' | 'unified') => {
  const found = searchSettings(query, ['sessionsList'], sidebar).find((result) => result.title === title);
  if (found === undefined) throw new Error(`no result ${title} for ${query}`);
  return found;
};

test('in the Unified sidebar the result opens the switch, as before', () => {
  const result = resultFor(SWITCH, SWITCH, 'unified');
  expect(result.description).toBe('Group Unified by the Session Tags order. Change the order in Session Tags.');
  expect(result.focus).toEqual({ section: SECTION, target: { kind: 'row', label: SWITCH } });
  expect(focusedAnchor(UNIFIED_ROWS, result.focus!)).toEqual({ anchor: row(SWITCH), exact: true });
});

test('in the Project sidebar the result names the Unified sidebar and leads to the Sidebar choice', () => {
  const result = resultFor(SWITCH, SWITCH, 'project');
  expect(result.description).toBe(SessionGroupsCopy.searchInProjectSidebar);
  expect(result.focus).toEqual({
    section: SECTION,
    target: { kind: 'row', label: SWITCH },
    standIn: { kind: 'row', label: 'Sidebar' },
  });
  // The Project sidebar's page has no switch row: the landing takes the Sidebar choice, not the section's top.
  expect(focusedAnchor(PROJECT_ROWS, result.focus!)).toEqual({ anchor: row('Sidebar'), exact: false });
  // Unified chosen there: the switch's row is on the page, in the same section, and the landing moves to it.
  expect(focusedAnchor(UNIFIED_ROWS, result.focus!)).toEqual({ anchor: row(SWITCH), exact: true });
});

test('the other Unified-only results stay as they were in both sidebars', () => {
  for (const title of ['Moving section', 'Group by project']) {
    const project = resultFor(title, title, 'project');
    const unified = resultFor(title, title, 'unified');
    expect(project).toEqual(unified);
    expect(project.focus).toEqual({ section: SECTION, target: { kind: 'row', label: title } });
  }
});

test('phone Settings search finds Remote screen via desktop catalog words and feature keywords', () => {
  for (const query of ['remote screen', 'screen sharing', 'remote desktop', 'phone microphone', 'clipboard', 'waiting window']) {
    const found = searchSettings(query, ['connection'], 'unified').find((result) => result.title === 'Remote screen');
    if (found === undefined) throw new Error(`phone Settings search did not find Remote screen for ${query}`);
    expect(found.page).toBe('connection');
  }
});
