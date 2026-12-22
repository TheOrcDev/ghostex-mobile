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

declare const Bun: { plugin(plugin: { name: string; setup(build: any): void }): void };
// Pictures, fonts and sounds the theme and cards `require` load as a number, as Metro gives them.
Bun.plugin({
  name: 'assets',
  setup(build) {
    build.onLoad({ filter: /\.(webp|png|jpe?g|gif|ttf|otf|mp3|m4a|wav)$/ }, () => ({
      exports: { default: 1 },
      loader: 'object',
    }));
  },
});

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

// React Native's host components are plain names here; the renderer walks into their children.
const host = (name: string) => {
  const component = (props: { children?: ReactNode }) => realReact.createElement(name, props, props.children);
  Object.defineProperty(component, 'name', { value: name });
  return component;
};
/**
 * A stand-in for whatever a native package exports: callable, constructible and with every property, so a module that
 * reads one at load time still loads. The renderer below draws nothing for it.
 */
const stub: any = new Proxy(function stubbed() {}, {
  get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : key === 'prototype' ? {} : stub),
  apply: () => stub,
  construct: () => stub,
});
const stubModule =
  (names: string[], own: Record<string, unknown> = {}) =>
  () =>
    Object.fromEntries([...names.map((name) => [name, stub]), ...Object.entries(own)]);
mockModule(
  'react-native',
  stubModule(
    [
      'AppRegistry',
      'AppState',
      'BackHandler',
      'Easing',
      'LayoutAnimation',
      'PanResponder',
      'PermissionsAndroid',
      'Share',
      'StatusBar',
    ],
    {
      Platform: {
        OS: 'android',
        Version: 37,
        select: (choices: Record<string, unknown>) => choices.android ?? choices.default,
      },
      StyleSheet: {
        create: <T,>(styles: T) => styles,
        flatten: (style: unknown) => style,
        hairlineWidth: 1,
        absoluteFill: {},
        absoluteFillObject: {},
      },
      Appearance: { getColorScheme: () => 'dark', addChangeListener: () => ({ remove: noop }) },
      useColorScheme: () => 'dark',
      useWindowDimensions: () => ({ width: 412, height: 915, scale: 3, fontScale: 1 }),
      Dimensions: {
        get: () => ({ width: 412, height: 915, scale: 3, fontScale: 1 }),
        addEventListener: () => ({ remove: noop }),
      },
      Linking: { openURL: noop },
      Keyboard: { dismiss: noop, addListener: () => ({ remove: noop }) },
      AccessibilityInfo: {
        announceForAccessibility: noop,
        isReduceMotionEnabled: async () => false,
        addEventListener: () => ({ remove: noop }),
      },
      Animated: {
        View: host('Animated.View'),
        Text: host('Animated.Text'),
        Value: class {},
        timing: () => ({ start: noop }),
      },
      ActivityIndicator: host('ActivityIndicator'),
      FlatList: host('FlatList'),
      KeyboardAvoidingView: host('KeyboardAvoidingView'),
      Image: host('Image'),
      Modal: host('Modal'),
      Pressable: host('Pressable'),
      ScrollView: host('ScrollView'),
      Switch: host('Switch'),
      Text: host('Text'),
      TextInput: host('TextInput'),
      View: host('View'),
    },
  ),
);
const svg = [
  'Circle',
  'Defs',
  'Ellipse',
  'G',
  'LinearGradient',
  'Path',
  'RadialGradient',
  'Rect',
  'Stop',
  'SvgXml',
  'Text',
  'Svg',
];
mockModule('react-native-svg', () => ({
  default: host('Svg'),
  ...Object.fromEntries(svg.map((name) => [name, host(name)])),
}));
mockModule('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
mockModule(
  'expo',
  stubModule(['NativeModule', 'requireNativeModule', 'requireNativeView'], { requireOptionalNativeModule: () => null }),
);
mockModule('expo-constants', stubModule(['default']));
mockModule('expo-file-system', stubModule(['Directory', 'File', 'FileMode', 'Paths']));
mockModule('expo-asset', stubModule(['Asset']));
mockModule('expo-blur', () => ({ BlurView: host('BlurView') }));
mockModule('expo-updates', stubModule(['useUpdates']));
for (const name of [
  'expo-clipboard',
  'expo-secure-store',
  'expo-application',
  'expo-document-picker',
  'expo-image-picker',
  'expo-haptics',
  'expo-intent-launcher',
  'expo-font',
]) {
  mockModule(name, stubModule([]));
}
mockModule(
  'react-native-reanimated',
  stubModule(
    [
      'Easing',
      'FadeIn',
      'FadeInUp',
      'LinearTransition',
      'ReduceMotion',
      'cancelAnimation',
      'runOnJS',
      'withDecay',
      'withRepeat',
      'withSpring',
      'withTiming',
    ],
    {
      default: {
        View: host('Reanimated.View'),
        Text: host('Reanimated.Text'),
        createAnimatedComponent: (inner: unknown) => inner,
      },
      useAnimatedStyle: (make: () => unknown) => make(),
      useReducedMotion: () => false,
      useSharedValue: (value: unknown) => ({ value }),
    },
  ),
);
mockModule(
  '@react-navigation/native',
  stubModule(['CommonActions', 'createNavigationContainerRef', 'useFocusEffect', 'useNavigation']),
);
mockModule('react-native-safe-area-context', () => ({
  SafeAreaView: host('SafeAreaView'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
mockModule(
  'react-native-gesture-handler',
  stubModule(['GestureStateManager', 'usePanGesture', 'usePinchGesture', 'useSimultaneousGestures', 'useTapGesture'], {
    FlatList: host('FlatList'),
    GestureDetector: host('GestureDetector'),
    GestureHandlerRootView: host('GestureHandlerRootView'),
    ScrollView: host('ScrollView'),
  }),
);
mockModule('react-native-webview', () => ({ WebView: host('WebView') }));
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
