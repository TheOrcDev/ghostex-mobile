/**
 * Run with `bun test src/settingsSync/sidebarOrganization.test.ts`. The Group sessions by tags switch as Sidebar
 * organization reads it: its default, the synced value, a computer's summary with and without the key, and the Moving
 * section's own value kept while the switch turns on and off. Expectations come from the requirements.
 */

// The two `as` type the first value the switch wrote, the tag list, for reading its entries. Neither checks anything at
// run time; the expectations after them check that list.

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types). The
// mocks stand in for React Native and the phone's storage, which the settings stores reach; the modules under test are
// imported after them.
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
// The language files' module, which the text formatting reaches at import, reads the app's version and its documents
// folder only when a language is picked; nothing here picks one, so both stand in empty.
jest.mock('expo-constants', () => ({ default: { expoConfig: null } }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
// Modules the settings store now loads at import, through the crash reports, without using them here: the clipboard,
// the secure store the computers' credentials read, and the crash-report module (none in a test, as on a build without
// it).
jest.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }));
jest.mock('expo-secure-store', () => ({
  getItemAsync: () => Promise.resolve(null),
  setItemAsync: () => Promise.resolve(),
  deleteItemAsync: () => Promise.resolve(),
}));
jest.mock('../../modules/ghostex-native/src/GhostexCrashReports', () => ({ default: null }));
// The theme artworks, which the settings store now loads at import for its window art settings, bundle WebP images
// bun cannot load; nothing here holds window art, so reading it gives the fallback, as for a store without art.
jest.mock('../theme/artworks', () => ({ sanitizeWindowArt: (_value: unknown, fallback = 'none') => fallback }));
// The computers' store now loads the native module at import, through the Easy Connect link key; nothing here calls
// it, so it stands in empty.
jest.mock('../../modules/ghostex-native/src', () => ({ GhostexNative: {} }));

const { parseMobileSummary } = await import('../contract/mobileSummary');
const {
  computerSidebarValues,
  SIDEBAR_ORGANIZATION_DEFAULTS,
  SIDEBAR_ORGANIZATION_KEYS,
  SIDEBAR_ORGANIZATION_PREFIX,
  sidebarOrganizationOf,
  syncedSidebarValues,
} = await import('./sidebarOrganization');
const { groupedUnifiedSettings } = await import('../contract/unified/sessionGroups');

const summaryOf = (root: Record<string, unknown>) => {
  const summary = parseMobileSummary(JSON.stringify({ projects: [], sessions: [], ...root }));
  if (summary === null) throw new Error('summary did not parse');
  return summary;
};
const key = (name: string) => `${SIDEBAR_ORGANIZATION_PREFIX}${name}`;

test('one grouping key, synced as Sidebar organization, false by default', () => {
  expect(SIDEBAR_ORGANIZATION_DEFAULTS.groupSessionsByTags).toBe(false);
  expect(SIDEBAR_ORGANIZATION_KEYS.filter((name) => /group.*tag|tag.*group/i.test(name))).toEqual([
    'groupSessionsByTags',
  ]);
  expect(SIDEBAR_ORGANIZATION_KEYS.includes('sidebarSessionTagListItems')).toBe(true);
});

test('no synced value, no phone-own value and a computer summary without the key read as off', () => {
  const summary = summaryOf({ sidebarView: 'unified' });
  expect(summary.groupSessionsByTags).toBe(false);
  expect(computerSidebarValues(summary).groupSessionsByTags).toBe(false);
  expect(sidebarOrganizationOf(summary, {}, {}).groupSessionsByTags).toBe(false);
  expect(sidebarOrganizationOf(null, {}, {}).groupSessionsByTags).toBe(false);
});

test('A computer that sends the key on, and a synced value over it', () => {
  const summary = summaryOf({ groupSessionsByTags: true });
  expect(sidebarOrganizationOf(summary, {}, {}).groupSessionsByTags).toBe(true);
  const synced = syncedSidebarValues({ [key('groupSessionsByTags')]: false });
  expect(sidebarOrganizationOf(summary, synced, {}).groupSessionsByTags).toBe(false);
  expect(syncedSidebarValues({ [key('groupSessionsByTags')]: 'yes' })).toEqual({});
});

test('the Moving section keeps its value while grouping turns on and off; only the list leaves it out', () => {
  const values: Record<string, unknown> = { [key('unifiedWorkingSection')]: true };
  values[key('groupSessionsByTags')] = true;
  const on = sidebarOrganizationOf(null, syncedSidebarValues(values), {});
  expect(on.unifiedWorkingSection).toBe(true);
  const base = { workingSection: on.unifiedWorkingSection, parking: true };
  expect(groupedUnifiedSettings(base, on.groupSessionsByTags).workingSection).toBe(false);
  expect(base.workingSection).toBe(true);
  values[key('groupSessionsByTags')] = false;
  const off = sidebarOrganizationOf(null, syncedSidebarValues(values), {});
  expect(off.unifiedWorkingSection).toBe(true);
  expect(groupedUnifiedSettings(base, off.groupSessionsByTags).workingSection).toBe(true);
});

// The switch's writer is passed in below; its default module (the settings exchange) reaches Expo, which Bun
// cannot load, so it is stood in for.
jest.mock('./settingsSync', () => ({ setSidebarSetting: noop }));
const { setGroupSessionsByTags } = await import('./groupingSwitch');

test('switching grouping on saves the full tag list first, then the switch; off writes the switch only', () => {
  const writes: Array<[string, unknown]> = [];
  // A list stored before the status entries existed: a hand tag first, then No tag.
  const older = [
    { id: 'bug', kind: 'tag', enabled: true, visible: true },
    { id: 'untagged', kind: 'untagged', enabled: true, visible: true },
  ];
  const deps = {
    write: (name: string, value: unknown) => {
      writes.push([name, value]);
    },
    readTagList: () => older,
  };
  setGroupSessionsByTags(true, null, deps);
  expect(writes.map(([name]) => name)).toEqual(['sidebarSessionTagListItems', 'groupSessionsByTags']);
  // The six status entries at the top in their default order, switched on; then the held entries exactly as held.
  const saved = writes[0][1] as Array<{ id: string; enabled: boolean; visible: boolean }>;
  expect(saved.slice(0, 6).map((item) => [item.id, item.enabled, item.visible])).toEqual([
    ['status-needs-you', true, true],
    ['status-question', true, true],
    ['status-error', true, true],
    ['status-finished', true, true],
    ['status-working', true, true],
    ['status-idle', true, true],
  ]);
  expect(saved.slice(6)).toEqual(older);
  expect(writes[1][1]).toBe(true);
  writes.length = 0;
  setGroupSessionsByTags(false, null, deps);
  expect(writes).toEqual([['groupSessionsByTags', false]]);
});

test('switching on keeps every held entry, also a custom tag and a separator the computer does not know', () => {
  const writes: Array<[string, unknown]> = [];
  // A held list whose custom tag the selected computer's catalog lacks, with a separator this phone does not know,
  // a status entry already moved below a hand tag, and one entry switched off.
  const held = [
    { id: 'bug', type: 'tag', tag: 'bug', enabled: true, visible: true },
    { id: 'custom-elsewhere', type: 'tag', tag: 'custom-elsewhere', enabled: false, visible: true },
    { id: 'separator-from-a-newer-desktop', type: 'separator', enabled: true, visible: true },
    { id: 'status-error', type: 'status', enabled: true, visible: false },
    { id: 'untagged', type: 'untagged', enabled: true, visible: true },
  ];
  const summary = summaryOf({ customSessionTags: { order: [], tags: {} } });
  setGroupSessionsByTags(true, summary, {
    write: (name: string, value: unknown) => {
      writes.push([name, value]);
    },
    readTagList: () => held,
  });
  const saved = writes[0][1] as Array<{ id: string }>;
  // The five missing status entries on top, in the default order; every held entry after them, unchanged.
  expect(saved.slice(0, 5).map((item) => item.id)).toEqual([
    'status-needs-you',
    'status-question',
    'status-finished',
    'status-working',
    'status-idle',
  ]);
  expect(saved.slice(5)).toEqual(held);
  expect(writes[1]).toEqual(['groupSessionsByTags', true]);
});

test('with no tag list held (the default fallback), switching on writes only the switch', () => {
  const writes: Array<[string, unknown]> = [];
  setGroupSessionsByTags(true, null, {
    write: (name: string, value: unknown) => {
      writes.push([name, value]);
    },
    readTagList: () => null,
  });
  expect(writes).toEqual([['groupSessionsByTags', true]]);
});
