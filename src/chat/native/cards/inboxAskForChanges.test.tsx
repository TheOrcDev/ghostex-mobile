/**
 * Run with `bun test src/chat/native/cards/inboxAskForChanges.test.tsx`. GitHub #2081: on iPhone, Ask for changes…
 * in a Finished row's menu closed the menu and opened nothing. The menu's Sheet left the tree in the update that
 * closed it, and React Native's Modal reports `onDismiss` from its own state, so a Modal that is gone never does.
 *
 * There is no React renderer in this repo's test setup, so a small one below keeps each component's state, runs its
 * effects and drops the state of what leaves the tree. `Modal` follows React Native's rule (Libraries/Modal/Modal.js):
 * it draws until the native side has dismissed it, and reports that only while it is still mounted, on iOS only. The
 * section, its Sheet and the sheet's presence are the app's own.
 */

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void };
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

import type { ReactNode } from 'react';

import { host, reactNative } from '../../../../test/setup';

const realReact = await import('react');
const noop = () => undefined;
// By another name: `bun test` moves `jest.mock` calls above the values their factories use.
const mockModule = jest.mock;

// ---- the renderer ------------------------------------------------------------------------------

type Effect = { deps: readonly unknown[] | undefined; cleanup: (() => void) | void };
type Instance = { type: unknown; hooks: unknown[] };
type Drawn = { name: string; props: Record<string, any> };

let instances = new Map<string, Instance>();
let current: Instance = { type: null, hooks: [] };
let cursor = 0;
let dirty = false;
let effects: (() => void)[] = [];
const changed = (before: readonly unknown[] | undefined, after: readonly unknown[] | undefined) =>
  before === undefined || after === undefined || after.some((value, index) => !Object.is(value, before[index]));

/** This render's slot for the hook being called, made on the first render. */
function slot<T>(make: () => T): T {
  const { hooks } = current;
  if (cursor === hooks.length) hooks.push(make());
  return hooks[cursor++] as T;
}
function useState<T>(init: T | (() => T)) {
  const cell = slot(() => {
    const made = { value: typeof init === 'function' ? (init as () => T)() : init, set: noop as (next: any) => void };
    made.set = (next) => {
      const value = typeof next === 'function' ? next(made.value) : next;
      if (Object.is(value, made.value)) return;
      made.value = value;
      dirty = true;
    };
    return made;
  });
  return [cell.value, cell.set] as const;
}
function useMemo<T>(make: () => T, deps?: readonly unknown[]): T {
  const cell = slot(() => ({ value: undefined as T, deps: undefined as readonly unknown[] | undefined }));
  if (changed(cell.deps, deps)) Object.assign(cell, { value: make(), deps });
  return cell.value;
}
function useEffect(run: () => (() => void) | void, deps?: readonly unknown[]) {
  const cell = slot<{ effect: Effect | null }>(() => ({ effect: null }));
  if (cell.effect !== null && !changed(cell.effect.deps, deps)) return;
  effects.push(() => {
    cell.effect?.cleanup?.();
    cell.effect = { deps, cleanup: run() };
  });
}
mockModule('react', () => ({
  ...realReact,
  default: realReact,
  useState,
  useMemo,
  useEffect,
  useLayoutEffect: useEffect,
  useCallback: (fn: unknown, deps?: readonly unknown[]) => useMemo(() => fn, deps),
  useRef: (value: unknown) => slot(() => ({ current: value })),
  useId: () => 'id',
  useContext: (context: { _currentValue: unknown }) => context._currentValue,
}));

/** Draws `node`, keeping each component's state by its place in the tree. */
function draw(node: ReactNode, path: string, alive: Map<string, Instance>, out: Drawn[]): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (typeof node === 'string' || typeof node === 'number') return void out.push({ name: String(node), props: {} });
  if (Array.isArray(node))
    return node.forEach((child, index) => draw(child, `${path}/${child?.key ?? index}`, alive, out));
  const { type, props } = node as unknown as { type: unknown; props: Record<string, any> };
  if (typeof type !== 'function') {
    if (typeof type === 'string') out.push({ name: type, props });
    return draw(props.children, `${path}/${typeof type === 'string' ? type : '*'}`, alive, out);
  }
  const at = `${path}/${type.name}`;
  const kept = instances.get(at);
  const instance = kept !== undefined && kept.type === type ? kept : { type, hooks: [] };
  alive.set(at, instance);
  current = instance;
  cursor = 0;
  draw(type(props), at, alive, out);
}

function mount(element: ReactNode) {
  instances = new Map();
  let drawn: Drawn[] = [];
  const update = () => {
    do {
      dirty = false;
      effects = [];
      const alive = new Map<string, Instance>();
      drawn = [];
      draw(element, '', alive, drawn);
      for (const [at, gone] of instances) {
        if (alive.get(at) === gone) continue;
        for (const hook of gone.hooks) (hook as { effect?: Effect | null } | null)?.effect?.cleanup?.();
      }
      instances = alive;
      for (const run of effects) run();
    } while (dirty);
  };
  update();
  const find = (name: string) => drawn.find((host) => host.props.accessibilityLabel === name);
  return {
    shows: (name: string) => find(name) !== undefined || drawn.some((host) => host.name === name),
    press(name: string, how: 'onPress' | 'onLongPress' = 'onPress') {
      const target = find(name);
      if (target === undefined) throw new Error(`${name} is not drawn`);
      target.props[how]();
      update();
    },
    /** The closing animation ends, then iOS takes the Modal down. */
    settle() {
      for (const waiting of [animations, dismissals]) {
        for (const run of waiting.splice(0)) run();
        update();
      }
    },
  };
}

// ---- React Native ------------------------------------------------------------------------------

const animations: (() => void)[] = [];
const dismissals: (() => void)[] = [];
const Platform = { OS: 'ios' };

function Modal({ visible, onDismiss, children }: { visible: boolean; onDismiss?: () => void; children: ReactNode }) {
  const [rendered, setRendered] = useState(visible);
  const live = slot(() => ({ mounted: true, wasVisible: visible, onDismiss }));
  live.onDismiss = onDismiss;
  useEffect(() => () => void (live.mounted = false), []);
  useEffect(() => {
    if (visible) setRendered(true);
    else if (live.wasVisible) {
      dismissals.push(() => {
        if (!live.mounted) return;
        setRendered(false);
        if (Platform.OS === 'ios') live.onDismiss?.();
      });
    }
    live.wasVisible = visible;
  }, [visible]);
  return visible || rendered ? realReact.createElement('Modal', null, children) : null;
}

class Value {
  interpolate = () => 0;
}
mockModule('react-native', () => ({
  ...reactNative,
  Platform,
  Modal,
  useWindowDimensions: () => ({ width: 402, height: 874 }),
  Easing: { in: noop, out: noop },
  Animated: {
    View: host('Animated.View'),
    Value,
    add: () => 0,
    timing: () => ({
      start: (done?: (result: { finished: boolean }) => void) => {
        if (done !== undefined) animations.push(() => done({ finished: true }));
      },
    }),
  },
}));
mockModule('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));

// ---- what the section and its Sheet only draw or measure with --------------------------------------

const common = '../../../components/common';
const theme = { ink: () => '' };
mockModule('../transcript/theme', () => ({
  PROSE_LINE: 20,
  PROSE_SIZE: 15,
  themedStyles: () => () => ({}),
  useTranscriptTheme: () => theme,
}));
mockModule('../transcript/foldChevron', () => ({ FoldChevron: () => null }));
mockModule('../transcript/foldMotion', () => ({ animateNextFold: noop }));
mockModule(`${common}/CountBadge`, () => ({ CountBadge: () => null }));
mockModule(`${common}/foldAvoidance`, () => ({ useFoldSheetMaxHeight: noop }));
mockModule(`${common}/keyboard/keyboardFrame`, () => ({ useKeyboardTop: () => null }));
mockModule(`${common}/keyboard/KeyboardAvoidingContainer`, () => ({ default: host('KeyboardAvoidingContainer') }));
mockModule(`${common}/dialog/AlertHost`, () => ({ AlertOutlet: () => null, closeOrCancelAlert: () => noop }));
mockModule(`${common}/useGrabberDrag`, () => ({ useGrabberDrag: () => ({ offset: 0, grabber: {} }) }));
mockModule('../../../updates/reloadRestore', () => ({ useHoldAutoReload: noop }));
mockModule('../composer/icons', () => ({ Glyph: () => null }));
mockModule('./icons', () => ({ Glyph: () => null }));
mockModule('./WorkingStrip', () => ({ VISUAL: {} }));
mockModule('./InboxPings', () => ({
  DOCK_HEADER_PAD_R: 0,
  DockHeaderEnd: () => null,
  ClearButton: () => null,
  HeaderMenu: () => null,
  HeaderMore: () => null,
}));
mockModule('./InboxRow', () => ({ InboxRowIcon: () => null, inboxRow: {} }));
mockModule('./replyDrafts', () => ({ SESSION_REPLY_ROW: 'session', useReplyDraft: () => '' }));
mockModule('../transcript/QuestionReply', () => ({ useDropWaitingReply: noop, useQuestionReplyOwner: () => null }));

type MenuRow = { label: string; command?: unknown; replyTarget?: unknown };
type MenuProps = { rows: MenuRow[]; onPick: (command: unknown) => void; onReplyTarget: (target: unknown) => void };
const replies: unknown[] = [];
mockModule('./workItemParts', () => ({
  WorkButton: () => null,
  WorkDescription: () => null,
  WorkMenuList: ({ rows, onPick, onReplyTarget }: MenuProps) =>
    rows.map((row) =>
      realReact.createElement('Pressable', {
        key: row.label,
        accessibilityLabel: row.label,
        onPress: () => (row.replyTarget !== undefined ? onReplyTarget(row.replyTarget) : onPick(row.command)),
      } as never),
    ),
  workMenuRows: (row: Record<string, any> | null) =>
    (row?.menu ?? []).map(({ action, label }: { action: string; label: string }) =>
      action === 'askForChanges' ? { label, replyTarget: row?.[action] } : { label, command: row?.[action] },
    ),
  openWorkReply: (target: unknown) => replies.push(target),
}));

const { StatusesSection } = await import('./InboxStatuses');

// ---- the cases ---------------------------------------------------------------------------------

const ASK = 'Ask for changes…';
const askForChanges = { name: 'Release report', send: { type: 'requestPageChanges', id: 'p1' } };
const seen = { type: 'inboxStatuses', op: 'seen', key: 'page:p1' };
const finished = {
  id: 'finished',
  label: 'Finished',
  rows: [
    {
      key: 'page:p1',
      title: 'Release report',
      askForChanges,
      seen,
      menu: [
        { action: 'askForChanges', label: ASK },
        { action: 'seen', label: 'Seen' },
      ],
    },
  ],
};

/** The section on `os` with the row's menu open. */
function openMenu(os: 'ios' | 'android') {
  Platform.OS = os;
  for (const list of [animations, dismissals, replies]) list.length = 0;
  const dispatched: unknown[] = [];
  const dispatch = (action: unknown) => void dispatched.push(action);
  const screen = mount(realReact.createElement(StatusesSection, { value: finished, dispatch, onShow: noop }));
  expect(screen.shows(ASK)).toBe(false);
  screen.press('Release report', 'onLongPress');
  expect(screen.shows(ASK)).toBe(true);
  return { screen, dispatched };
}

test('iOS: Ask for changes… opens its Reply once the menu has gone, and the menu keeps its rows until then', () => {
  const { screen } = openMenu('ios');
  screen.press(ASK);
  expect(replies).toEqual([]);
  expect(screen.shows(ASK)).toBe(true);
  expect(screen.shows('Seen')).toBe(true);
  screen.settle();
  expect(replies).toEqual([askForChanges]);
  expect(screen.shows(ASK)).toBe(false);
});

test('iOS: the menu opens again after a Reply, and closing it without a pick opens nothing', () => {
  const { screen } = openMenu('ios');
  screen.press(ASK);
  screen.settle();
  screen.press('Release report', 'onLongPress');
  screen.press('Close');
  screen.settle();
  expect(replies).toEqual([askForChanges]);
  expect(screen.shows(ASK)).toBe(false);
});

test('Android: Ask for changes… opens its Reply at once', () => {
  const { screen } = openMenu('android');
  screen.press(ASK);
  expect(replies).toEqual([askForChanges]);
  screen.settle();
  expect(replies).toEqual([askForChanges]);
  expect(screen.shows(ASK)).toBe(false);
});

for (const os of ['ios', 'android'] as const) {
  test(`${os}: Seen runs at once and closes the menu`, () => {
    for (const [label, command] of [['Seen', seen]] as const) {
      const { screen, dispatched } = openMenu(os);
      screen.press(label);
      screen.settle();
      expect(dispatched).toEqual([command]);
      expect(replies).toEqual([]);
      expect(screen.shows(ASK)).toBe(false);
    }
  });
}
