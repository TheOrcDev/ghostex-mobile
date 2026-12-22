declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toEqual(expected: unknown): void };

/** Run with `bun test src/spaces/firstProjectIcon.test.ts`. */
declare const jest: { mock(specifier: string, factory: () => unknown): void };

// The contract modules reach React Native, whose Flow sources Bun cannot load (nothing under test draws).
const noop = () => null;
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (options: { ios?: unknown }) => options.ios },
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  View: noop,
  Text: noop,
  Pressable: noop,
  AppState: { addEventListener: () => ({ remove: noop }), currentState: 'active' },
  AccessibilityInfo: {},
  NativeModules: {},
}));
jest.mock('expo-constants', () => ({ default: {} }));
jest.mock('expo-file-system', () => ({ Directory: noop, File: noop, Paths: {} }));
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

import type { GhostexMobileSummary } from '../contract/mobileSummary';

const { parseMobileSummary } = await import('../contract/mobileSummary/parseSummary');
const { slimSummaryForCache } = await import('../inventory/slimSummary');
const { firstProjectIcons, firstProjectIds, firstProjectOfSpace, followsFirstProject } = await import('./firstProjectIcon');
const { spaceRowItems } = await import('./spaceFilter');

const SVG = 'data:image/svg+xml;base64,PHN2Zy8+';

function summary(projects: object[], more: object = {}): GhostexMobileSummary {
  const parsed = parseMobileSummary(
    JSON.stringify({
      sessions: [],
      projects,
      sidebarSpaces: {
        order: ['work', 'play'],
        spaces: {
          work: {
            name: 'Work',
            icon: 'rocket',
            iconSource: 'firstProject',
            memberCollectionIds: ['team'],
            memberProjectIds: ['home', 'a', 'b'],
          },
          play: { name: 'Play', icon: 'stack', memberProjectIds: ['x'] },
        },
      },
      ...more,
    }),
  );
  if (parsed === null) throw new Error('the summary did not parse');
  return parsed;
}

const project = (projectId: string, discoveredIconDataUrl = '', more: object = {}) => ({
  projectId,
  name: projectId,
  path: `/code/${projectId}`,
  discoveredIconDataUrl,
  ...more,
});

test('The tile takes the first drawn project of its own Space and follows a reorder', () => {
  const list = summary([project('x', 'data:image/png;base64,X'), project('a', SVG), project('b')]);
  expect(firstProjectOfSpace(list, 'work')?.projectId).toEqual('a');
  expect(Object.keys(firstProjectIcons(list))).toEqual(['work']);
  const moved = summary([project('b'), project('a', SVG)]);
  expect(firstProjectOfSpace(moved, 'work')?.projectId).toEqual('b');
});

test('Main Hub never counts, and a group of the Space counts where the phone draws it', () => {
  const list = summary([project('home', SVG, { isHome: true }), project('a'), project('b'), project('c')], {
    sidebarProjectCollections: { order: ["team"], collections: { team: { title: 'Team', projectIds: ['c'] } } },
  });
  // The phone draws groups of projects before the others.
  expect(firstProjectOfSpace(list, 'work')?.projectId).toEqual('c');
  const ungrouped = summary([project('home', SVG, { isHome: true }), project('a')]);
  expect(firstProjectOfSpace(ungrouped, 'work')?.projectId).toEqual('a');
});

test('A first project without an icon leaves the Space its own look, and its list still hides icons', () => {
  const list = summary([project('a'), project('b', SVG)]);
  expect(firstProjectIcons(list)).toEqual({});
  expect(followsFirstProject(list, 'work')).toEqual(true);
  expect(followsFirstProject(list, 'play')).toEqual(false);
  const items = spaceRowItems(list.sidebarSpaces, firstProjectIcons(list));
  expect(items.map((item) => [item.icon, item.projectIcon])).toEqual([
    ['rocket', undefined],
    ['stack', undefined],
  ]);
});

test('The saved list for a cold start keeps the followed icon and drops the others', () => {
  const image = { imageDataUrl: 'data:image/png;base64,A' };
  const list = summary([project('a'), project('b')]);
  const pictured = { ...list, projects: list.projects.map((row) => ({ ...row, icon: { ...row.icon, ...image } })) };
  const slim = slimSummaryForCache(pictured, firstProjectIds(pictured));
  expect(slim.projects.map((row) => row.icon.imageDataUrl)).toEqual([image.imageDataUrl, '']);
});
