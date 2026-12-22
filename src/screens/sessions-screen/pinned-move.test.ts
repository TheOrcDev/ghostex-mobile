/**
 * Run with `bun test src/screens/sessions-screen/pinned-move.test.ts`. A pinned Unified card's Move rows (Move to Top,
 * Move Up, Move Down, Move to Bottom), through the real chain: a computer's `--mobile-summary` JSON parsed by
 * `parseMobileSummary`, built by `unifiedListOf` with the settings the Unified list uses (`groupedUnifiedSettings`),
 * the card's pinned peers (`unifiedPinnedPeersOf`) and the moves its place among them allows (`pinnedMovesOf`), which
 * the long-press menu shows. The expected peers and moves come from the behaviour with Group sessions by tags off, as
 * on `main` (its project's pinned cards with Group by project on, else the whole Pinned shelf, in the shelf's order);
 * Group sessions by tags on draws Pinned as one shelf, so the whole shelf is used regardless of Group by project.
 * The menu's drawing is not covered.
 */

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types). The
// mocks stand in for React Native's components and storage, which the summary parser and the Unified builder reach
// and Bun cannot load (nothing under test draws); the modules under test are imported after them.
type Matchers = { toEqual(expected: unknown): void };
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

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

const { parseMobileSummary } = await import('../../contract/mobileSummary');
const { EMPTY_UNIFIED_FILTER } = await import('../../contract/unified/build');
const { unifiedListOf } = await import('../../contract/unified/fromSummary');
const { groupedUnifiedSettings } = await import('../../contract/unified/sessionGroups');
const { pinnedMovesOf, planPinnedMove, unifiedPinnedPeersOf } = await import('./pinned-move');

const NOW = Date.parse('2026-11-30T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const PROJECTS = [
  {
    projectId: 'p-aurora',
    name: 'Aurora',
    path: '/work/aurora',
    gitRemoteOriginUrl: 'https://github.com/acme/aurora.git',
  },
  {
    projectId: 'p-fieldnotes',
    name: 'Fieldnotes',
    path: '/work/fieldnotes',
    gitRemoteOriginUrl: 'https://github.com/acme/fieldnotes.git',
  },
];

/** A session as the computer sends it: idle, last touched half an hour ago, unless `extra` says otherwise. */
const wire = (id: string, project: string, extra: Record<string, unknown> = {}) => ({
  sessionId: id,
  projectId: project,
  provider: 'zmx',
  title: id,
  activity: 'idle',
  createdAt: ago(90),
  lastInteractionAt: ago(30),
  ...extra,
});

// Three pinned cards in the dragged order Aurora, Fieldnotes, Aurora, and unpinned cards that grouping puts in groups.
const SESSIONS = [
  wire('pin-a1', 'p-aurora', { isPinned: true, sidebarOrder: 1000 }),
  wire('pin-f1', 'p-fieldnotes', { isPinned: true, sidebarOrder: 2000 }),
  wire('pin-a2', 'p-aurora', { isPinned: true, sidebarOrder: 3000 }),
  wire('waits', 'p-aurora', { activity: 'attention', attention: { kind: 'needsInput', enteredAt: ago(5) } }),
  wire('works', 'p-fieldnotes', { activity: 'working', workingStartedAt: ago(4) }),
  wire('idle', 'p-fieldnotes'),
];

/** Pinned order and the computer's write capability; by default Manual on a computer that writes the order. */
type MenuOptions = { pinnedOrder?: 'manual' | 'recent'; writes?: boolean };

/** The pinned peers a card's menu gets (the card may be pinned or on the Active shelf). */
function peersOf(id: string, grouping: boolean, groupByProject: boolean, options: MenuOptions = {}) {
  const summary = parseMobileSummary(
    JSON.stringify({
      projects: PROJECTS,
      sessions: SESSIONS,
      capabilities: { pinnedSidebarOrder: options.writes ?? true },
    }),
  );
  if (summary === null) throw new Error('summary did not parse');
  const settings = groupedUnifiedSettings(
    { workingSection: true, parking: true, pinnedOrder: options.pinnedOrder ?? 'manual' },
    grouping,
  );
  const view = unifiedListOf(
    [{ machineId: 'mac', label: 'Mac', summary, workspaceId: null }],
    settings,
    EMPTY_UNIFIED_FILTER,
    NOW,
  );
  const row = [...view.pinned, ...view.active].find((candidate) => candidate.session.sessionId === id);
  if (row === undefined) throw new Error(`the list has no pinned or active card ${id}`);
  // The list's state as the Unified list passes it; grouping is part of it.
  const layout = { pinnedOrder: settings.pinnedOrder, groupByProject, projectOrder: [], grouping };
  return unifiedPinnedPeersOf(row, view, layout, (machineId) => (machineId === 'mac' ? summary : null));
}

/** The peers and moves a card's menu gets. */
function menuOf(id: string, grouping: boolean, groupByProject: boolean, options: MenuOptions = {}) {
  const peers = peersOf(id, grouping, groupByProject, options);
  return { peers: peers.map((peer) => peer.sessionId), moves: pinnedMovesOf(peers, 'mac', id) };
}

const ALL_FOUR = ['top', 'up', 'down', 'bottom'];

test("with Group sessions by tags on, a pinned card's Move rows place it among the whole Pinned shelf regardless of Group by project", () => {
  // Grouping draws Pinned as one shelf, so all pinned cards are peers.
  expect(menuOf('pin-a1', true, true)).toEqual({ peers: ['pin-a1', 'pin-f1', 'pin-a2'], moves: ['down', 'bottom'] });
  expect(menuOf('pin-f1', true, true)).toEqual({ peers: ['pin-a1', 'pin-f1', 'pin-a2'], moves: ALL_FOUR });
  expect(menuOf('pin-a2', true, true)).toEqual({ peers: ['pin-a1', 'pin-f1', 'pin-a2'], moves: ['top', 'up'] });
  // Without Group by project, the whole Pinned shelf as well.
  expect(menuOf('pin-f1', true, false)).toEqual({ peers: ['pin-a1', 'pin-f1', 'pin-a2'], moves: ALL_FOUR });
});

test("with grouping off, a pinned card's Move rows place it among its project's pinned cards with Group by project on, else among the whole Pinned shelf", () => {
  expect(menuOf('pin-a1', false, true)).toEqual({ peers: ['pin-a1', 'pin-a2'], moves: ['down', 'bottom'] });
  expect(menuOf('pin-a2', false, true)).toEqual({ peers: ['pin-a1', 'pin-a2'], moves: ['top', 'up'] });
  expect(menuOf('pin-f1', false, true)).toEqual({ peers: ['pin-f1'], moves: [] });
  expect(menuOf('pin-f1', false, false)).toEqual({ peers: ['pin-a1', 'pin-f1', 'pin-a2'], moves: ALL_FOUR });
});

// main's rules, with Group sessions by tags and Group by project off.
test('a card off the Pinned shelf has no pinned neighbours', () => {
  expect(peersOf('idle', false, false)).toEqual([]);
});

test('with Pinned order Most recently updated, a pinned card has no neighbours and no Move rows', () => {
  expect(menuOf('pin-f1', false, false, { pinnedOrder: 'recent' })).toEqual({ peers: [], moves: [] });
});

test('on a computer that cannot write the order, a pinned card has no neighbours and no Move rows', () => {
  expect(menuOf('pin-f1', false, false, { writes: false })).toEqual({ peers: [], moves: [] });
});

test('Move Down writes only the pinned cards whose place changes, in the drawn order', () => {
  expect(planPinnedMove(peersOf('pin-a1', false, false), 'mac', 'pin-a1', 'down')).toEqual([
    { machineId: 'mac', sessionId: 'pin-f1', sidebarOrder: 1000 },
    { machineId: 'mac', sessionId: 'pin-a1', sidebarOrder: 2000 },
  ]);
});
