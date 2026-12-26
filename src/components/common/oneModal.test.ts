/**
 * Every window of the app takes `Modal` from `AppModal.tsx`, which lets only one of them move at a time on iOS. One
 * taken from React Native anywhere else slips past that rule, and two that move at once can leave the app without taps.
 */
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => { toEqual(expected: unknown): void };
declare const Bun: {
  Glob: new (pattern: string) => { scanSync(folder: string): Iterable<string> };
  file(path: string): { text(): Promise<string> };
};
declare const __dirname: string;

const ROOT = `${__dirname}/../../..`;
const SOURCES = ['*.{ts,tsx}', 'src/**/*.{ts,tsx,js,jsx}', 'modules/*/src/**/*.{ts,tsx,js,jsx}'];

/** Whether the code takes the value `Modal` from React Native: by name, through the whole module, or by `require`. */
function takesModal(text: string): boolean {
  if (!/\bModal\b/.test(text)) return false;
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const named = [...code.matchAll(/(?:import|export)\s+(?!type\b)[^;'"]*?\{([^}]*)\}\s*from\s*['"]react-native['"]/g)];
  if (named.some(([, names]) => names?.split(',').some((name) => /^\s*Modal\b/.test(name)))) return true;
  const whole = [...code.matchAll(/import\s*\*\s*as\s+(\w+)\s+from\s*['"]react-native['"]/g)];
  if (whole.some(([, name]) => new RegExp(`\\b${name}\\.Modal\\b`).test(code))) return true;
  return /require\(['"]react-native['"]\)\s*\.Modal\b|\{[^}]*\bModal\b[^}]*\}\s*=\s*require\(['"]react-native['"]\)/.test(
    code,
  );
}

test('only AppModal takes Modal from React Native', async () => {
  const files = SOURCES.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(ROOT)]);
  const sources = files.filter((file) => !/\.(test|rntl)\./.test(file));
  const takes = await Promise.all(sources.map(async (file) => takesModal(await Bun.file(`${ROOT}/${file}`).text())));
  const direct = sources.filter((_, index) => takes[index]);
  expect(direct).toEqual(['src/components/common/AppModal.tsx']);
});

test('sees every way to take it, and nothing else', () => {
  const taken = [
    "import { Modal, View } from 'react-native';",
    "import {\n  View,\n  Modal as Window,\n} from 'react-native';",
    "export { Modal } from 'react-native';",
    "import * as RN from 'react-native';\nconst a = RN.Modal;",
    "const { Modal } = require('react-native');",
    "const Window = require('react-native').Modal;",
  ];
  const other = [
    "import { type ModalProps, View } from 'react-native';",
    "import type { Modal } from 'react-native';",
    "import Modal from '../common/AppModal';",
    "// import { Modal } from 'react-native';",
  ];
  expect(taken.filter((code) => !takesModal(code))).toEqual([]);
  expect(other.filter(takesModal)).toEqual([]);
});
