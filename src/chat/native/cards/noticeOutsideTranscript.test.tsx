/**
 * Run with `bun test src/chat/native/cards/noticeOutsideTranscript.test.tsx`. The chat's notice card is drawn in the
 * chat's card band, outside the transcript's `TranscriptEnvProvider` and `NativeChatUiProvider`. GitHub #1650: on
 * Android 11.8.0 a notice whose checkbox carries an (i) hint ("Compact first") closed the app, because `InfoHint` read
 * `useTranscriptEnv`, which threw outside a transcript. This renders the notice card, and the hooks it can reach, with
 * no provider mounted and expects them to draw.
 *
 * There is no React renderer in this repo's test setup, so React's hooks are stood in for below and a small renderer
 * calls each function component in the tree in turn: a hook that throws, or a context read that throws outside its
 * provider, fails the case. Contexts read their default value, which is what React gives outside a provider.
 */

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toContain(expected: unknown): void;
  toBeGreaterThan(expected: number): void;
  not: Matchers;
};
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => Matchers;
declare const jest: { mock(specifier: string, factory: () => unknown): void };

import type { ReactNode } from 'react';

import { stub, stubModule } from '../../../../test/setup';

const realReact = await import('react');
const noop = () => undefined;
// By another name: `bun test` moves `jest.mock` calls above the values their factories use.
const mockModule = jest.mock;
type AnyContext = { _currentValue?: unknown; _currentValue2?: unknown };
mockModule('react', () => ({
  ...realReact,
  default: realReact,
  useState: (init: unknown) => [typeof init === 'function' ? (init as () => unknown)() : init, noop],
  useReducer: (_reducer: unknown, arg: unknown, init?: (arg: unknown) => unknown) => [init ? init(arg) : arg, noop],
  useRef: (current: unknown) => ({ current }),
  useMemo: (make: () => unknown) => make(),
  useCallback: (fn: unknown) => fn,
  useEffect: noop,
  useLayoutEffect: noop,
  useInsertionEffect: noop,
  useImperativeHandle: noop,
  useDebugValue: noop,
  useId: () => 'id',
  useTransition: () => [false, (fn: () => void) => fn()],
  useDeferredValue: (value: unknown) => value,
  useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
  useContext: (context: AnyContext) => context._currentValue ?? context._currentValue2 ?? null,
}));

// The app's navigation wiring, which the card reaches through an import cycle Metro tolerates and Bun does not.
mockModule(
  '../../../app/deepLinks',
  stubModule([
    'setSessionOpenedMarker',
    'navigationRef',
    'personNavigations',
    'tapOpens',
    'flushPendingDeepLink',
    'navigateWhenReady',
    'deepLinkStoresReady',
    'openDeepLink',
    'initDeepLinks',
  ]),
);

// PillsStrip loads first: CoordinatorBoard reaches it back through workItemParts, Markdown and Images, and Bun, unlike
// Metro, throws on reading its BLOCKED_PILL before CoordinatorBoard has finished loading.
await import('./PillsStrip');
const { NoticeCard } = await import('./NoticeCard');
const { InfoHint } = await import('../transcript/InfoHint');
const { useNativeChatUi, useTranscriptEnv } = await import('../transcript/context');

type Element = { type: unknown; props: { children?: ReactNode; hint?: string; accessibilityLabel?: string } };

/** Calls every function component under `node`, returning the host elements drawn and the components called. */
function render(node: ReactNode, drawn: { hosts: Element[]; components: string[] }) {
  if (node === null || node === undefined || typeof node === 'boolean') return drawn;
  if (typeof node === 'string' || typeof node === 'number' || node === stub) return drawn;
  if (Array.isArray(node)) {
    for (const child of node) render(child as ReactNode, drawn);
    return drawn;
  }
  const element = node as unknown as Element;
  const type = element.type as { $$typeof?: symbol; render?: unknown; type?: unknown; name?: string } | string;
  if (type === stub) return drawn;
  if (typeof type === 'function') {
    drawn.components.push((type as { name: string }).name);
    return render((type as (props: unknown) => ReactNode)(element.props), drawn);
  }
  if (typeof type === 'object' && type !== null && typeof type.render === 'function') {
    // forwardRef
    return render((type.render as (props: unknown, ref: null) => ReactNode)(element.props, null), drawn);
  }
  if (typeof type === 'object' && type !== null && type.type !== undefined) {
    // memo
    return render({ ...element, type: type.type } as unknown as ReactNode, drawn);
  }
  if (typeof type === 'string') drawn.hosts.push(element);
  return render(element.props.children, drawn);
}

const dispatched: unknown[] = [];
const chat = { dispatch: (action: unknown) => dispatched.push(action) } as never;

test('the transcript hooks give their fallbacks outside a transcript instead of throwing', () => {
  const env = useTranscriptEnv();
  expect(typeof env.dispatch).toBe('function');
  expect(env.main).toBe(false);
  expect(typeof env.theme).toBe('object');
  expect(typeof useNativeChatUi().requestImage).toBe('function');
});

test('an (i) hint draws outside a transcript', () => {
  const drawn = render(realReact.createElement(InfoHint, { hint: 'Why this box is here' }), {
    hosts: [],
    components: [],
  });
  expect(drawn.hosts.map((element) => element.props.accessibilityLabel)).toContain('Why this box is here');
});

test('a notice whose checkbox has an (i) hint draws outside a transcript (GitHub #1650)', () => {
  const document = {
    noticeVisible: true,
    terminalNotice: {
      kind: 'carryOn',
      detectedAt: '2026-12-14T14:11:51Z',
      tone: 'info',
      title: 'Carry on in a new chat',
      detail: 'The conversation is full.',
      checkboxes: [
        {
          id: 'compact-first',
          label: 'Compact first',
          checked: true,
          hint: 'Compacting keeps a summary of this chat in the new one.',
          answer: { id: 'compact-first', checked: false },
        },
      ],
    },
  } as never;
  const drawn = render(realReact.createElement(NoticeCard, { chat, document }), { hosts: [], components: [] });
  expect(drawn.components).toContain('InfoHint');
  expect(drawn.hosts.map((element) => element.props.accessibilityLabel)).toContain(
    'Compacting keeps a summary of this chat in the new one.',
  );
});
