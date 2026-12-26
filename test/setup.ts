/**
 * Loaded before every test file by `bun test` (`preload` in bunfig.toml). Bun cannot load React Native, Expo or the
 * native packages, so each has a stand-in here. A screen or card that starts importing one more of them keeps its tests
 * loading; before, each test file listed its own and broke when an import was added somewhere below it (#694).
 *
 * A test that needs a package to answer something mocks that package itself, which wins over the stand-in. Spread
 * `reactNative` into a `react-native` mock so the names that test does not care about stay there.
 * A new native package in package.json gets its stand-in here.
 */

import { createElement, type ReactNode } from 'react';

declare const Bun: { plugin(plugin: { name: string; setup(build: any): void }): void };
declare const require: (name: string) => any;
const { mock } = require('bun:test') as { mock: { module(specifier: string, factory: () => unknown): void } };

// Metro and React Native set this; Expo's packages read it while they load.
(globalThis as { __DEV__?: boolean }).__DEV__ = true;

// Pictures, fonts and sounds the theme and cards `require` load as a number, as Metro gives them.
Bun.plugin({
  name: 'assets',
  setup(build) {
    // The Rust chat core's page is built, not in git: a checkout without it loads the same.
    build.onResolve({ filter: /chat-core\.html$/ }, () => ({ path: 'chat-core.html', namespace: 'built' }));
    build.onLoad({ filter: /.*/, namespace: 'built' }, () => ({ exports: { default: 1 }, loader: 'object' }));
    build.onLoad({ filter: /\.(webp|png|jpe?g|gif|ttf|otf|mp3|m4a|wav)$/ }, () => ({
      exports: { default: 1 },
      loader: 'object',
    }));
  },
});

const noop = () => undefined;

/** A native component by its name; a test renderer walks into its children. */
export const host = (name: string) => {
  const component = (props: { children?: ReactNode }) => createElement(name, props, props.children);
  Object.defineProperty(component, 'name', { value: name });
  return component;
};
/**
 * A stand-in for whatever a native package exports: callable, constructible and with every property, so a module that
 * reads one at load time still loads. A test renderer draws nothing for it.
 */
export const stub: any = new Proxy(function stubbed() {}, {
  get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : key === 'prototype' ? {} : stub),
  apply: () => stub,
  construct: () => stub,
});
export const stubModule =
  (names: string[], own: Record<string, unknown> = {}) =>
  () =>
    Object.fromEntries([...names.map((name) => [name, stub]), ...Object.entries(own)]);
/** What `react-native` exports in a test, for a test's own mock to spread. */
export const reactNative: Record<string, any> = stubModule(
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
    'findNodeHandle',
  ],
  {
    Platform: {
      OS: 'android',
      Version: 37,
      select: (choices: Record<string, unknown>) => choices.android ?? choices.default,
    },
    StyleSheet: {
      create: <T>(styles: T) => styles,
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
    RefreshControl: host('RefreshControl'),
    ScrollView: host('ScrollView'),
    SectionList: host('SectionList'),
    Switch: host('Switch'),
    Text: host('Text'),
    TextInput: host('TextInput'),
    View: host('View'),
  },
)();
mock.module('react-native', () => reactNative);
const svg = [
  'Circle',
  'Defs',
  'Ellipse',
  'G',
  'Line',
  'LinearGradient',
  'Path',
  'Polygon',
  'Polyline',
  'RadialGradient',
  'Rect',
  'Stop',
  'SvgXml',
  'Text',
  'Svg',
];
mock.module('react-native-svg', () => ({
  default: host('Svg'),
  ...Object.fromEntries(svg.map((name) => [name, host(name)])),
}));
mock.module('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
mock.module(
  'expo',
  stubModule(['NativeModule', 'requireNativeModule', 'requireNativeView'], { requireOptionalNativeModule: () => null }),
);
mock.module('expo-font', stubModule(['isLoaded', 'loadAsync', 'useFonts']));
mock.module('expo-constants', stubModule(['default']));
// Without this its real module loads and asks `expo` for `isRunningInExpoGo`, which the stand-in above does not have.
mock.module('expo-notifications', stubModule([]));
mock.module('expo-file-system', stubModule(['Directory', 'File', 'FileMode', 'Paths', 'UploadType']));
mock.module('expo-asset', stubModule(['Asset']));
mock.module('expo-camera', stubModule(['CameraView', 'useCameraPermissions']));
mock.module('expo-status-bar', () => ({ StatusBar: host('StatusBar') }));
mock.module('expo-blur', () => ({ BlurView: host('BlurView') }));
mock.module('expo-updates', stubModule(['useUpdates']));
for (const name of [
  'expo-clipboard',
  'expo-secure-store',
  'expo-application',
  'expo-document-picker',
  'expo-image-picker',
  'expo-haptics',
  'expo-intent-launcher',
  'expo-task-manager',
]) {
  mock.module(name, stubModule([]));
}
mock.module(
  'react-native-reanimated',
  stubModule(
    [
      'Easing',
      'FadeIn',
      'FadeInUp',
      'LinearTransition',
      'ReduceMotion',
      'cancelAnimation',
      'interpolate',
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
      useDerivedValue: (make: () => unknown) => ({ value: make() }),
      useReducedMotion: () => false,
      useSharedValue: (value: unknown) => ({ value }),
    },
  ),
);
mock.module(
  '@react-navigation/native',
  stubModule([
    'CommonActions',
    'DarkTheme',
    'DefaultTheme',
    'NavigationContainer',
    'NavigationContext',
    'StackActions',
    'createNavigationContainerRef',
    'useFocusEffect',
    'useIsFocused',
    'useNavigation',
    'useNavigationState',
    'useRoute',
  ]),
);
mock.module('@react-navigation/native-stack', stubModule(['createNativeStackNavigator']));
mock.module('@react-navigation/elements', stubModule(['useHeaderHeight']));
mock.module('react-native-safe-area-context', () => ({
  SafeAreaProvider: host('SafeAreaProvider'),
  SafeAreaView: host('SafeAreaView'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
mock.module(
  'react-native-gesture-handler',
  stubModule(
    ['Gesture', 'GestureStateManager', 'usePanGesture', 'usePinchGesture', 'useSimultaneousGestures', 'useTapGesture'],
    {
      FlatList: host('FlatList'),
      GestureDetector: host('GestureDetector'),
      GestureHandlerRootView: host('GestureHandlerRootView'),
      RefreshControl: host('RefreshControl'),
      ScrollView: host('ScrollView'),
    },
  ),
);
mock.module('react-native-webview', () => ({ WebView: host('WebView') }));
