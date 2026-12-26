#!/usr/bin/env node
// Lists the English words the phone's translated screens draw, for src/i18n/locales/*.json.
//
// CDXC:Languages 2026-12-03 WHY:
// The English text names each translation (its short id, src/i18n/stringId.ts, is made from it, and
// scripts/build-language-files.mjs builds the downloaded files), so the list is every plain string
// literal in the translated code: the shared copy (src/copy.ts, src/copy/) and Settings. Templates
// with `${`, lower-case identifiers and log lines are left out.
//
// Usage: node scripts/extract-i18n-strings.mjs            writes src/i18n/source-strings.json
//        node scripts/extract-i18n-strings.mjs --missing  says, per language, how many have a translation
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const SOURCES = [
  'src/chat/native/transcript/UnsendControls.tsx',
  'src/copy.ts',
  'src/copy',
  'src/screens/SettingsScreen.tsx',
  'src/screens/settings',
  'src/settings/experience.ts',
];
/** Drawn words that look like an identifier: the unit after a number box. */
const LOWER_CASE_WORDS = ['seconds'];
const NATIVE_NAMES = new Set([
  'English',
  'Bahasa Indonesia',
  'Русский',
  '简体中文',
  '日本語',
  'Français',
  'Deutsch',
  'Português (Brasil)',
  'Español',
  'Polski',
  'Türkçe',
]);
const NOT_UI_LINE = /\b(console\.|logAppEvent|throw new|import |require\(|testID|accessibilityRole|name=)/;
const LITERAL = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`/g;

/** What a literal's escapes stand for: the key is the text the app looks up. */
function unescape(literal) {
  return literal
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\n/g, '\n')
    .replace(/\\(["'`\\])/g, '$1');
}

function looksLikeUi(text) {
  if (text.length < 2 || !/[A-Za-z]/.test(text)) return false;
  // An icon's path data, a rotation, or code quoted in a comment.
  if (/^M-?[\d.]+[ ,]?-?[\d.]+\s?[A-Za-z]/.test(text) || /^\d+deg$/.test(text) || /\w\[\w+\]/.test(text)) return false;
  // A sentence may start with what is filled in: "{names} didn't update".
  if (!/^([A-Z0-9(•+−…]|\{\w+\} )/u.test(text)) return false;
  if (/^[A-Z0-9_]+$/.test(text) && /_/.test(text)) return false;
  if (/\/|\.svg$|\.png$|^https?:|\.json$|^#/.test(text)) return false;
  if (/^[A-Z][a-z]+[A-Z][A-Za-z]*$/.test(text)) return false;
  if (/^[A-Za-z0-9_.:-]+$/.test(text) && /[_.:]/.test(text)) return false;
  if (NATIVE_NAMES.has(text)) return false;
  return true;
}

function* sourceFiles(path) {
  const full = join(root, path);
  const stat = lstatSync(full);
  if (stat.isFile()) {
    if (/\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path)) yield path;
    return;
  }
  for (const name of readdirSync(full).sort()) yield* sourceFiles(join(path, name));
}

function extract() {
  // The chat core's words the phone draws (src/i18n/coreText.ts) are in no phone source: they are listed.
  const found = new Set([...LOWER_CASE_WORDS, ...JSON.parse(readFileSync(join(root, 'src/i18n/core-strings.json'), 'utf8'))]);
  for (const source of SOURCES) {
    for (const file of sourceFiles(source)) {
      const text = readFileSync(join(root, file), 'utf8');
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || NOT_UI_LINE.test(line)) continue;
        for (const match of line.matchAll(LITERAL)) {
          const value = unescape(match[1] ?? match[2] ?? match[3] ?? '');
          if (looksLikeUi(value)) found.add(value);
        }
      }
    }
  }
  return [...found].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const out = join(root, 'src/i18n/source-strings.json');
if (process.argv.includes('--missing')) {
  const strings = JSON.parse(readFileSync(out, 'utf8'));
  const keep = new Set(JSON.parse(readFileSync(join(root, 'src/i18n/keep-english.json'), 'utf8')));
  const dir = join(root, 'src/i18n/locales');
  for (const name of readdirSync(dir).sort()) {
    const table = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    const done = strings.filter((s) => table[s] || keep.has(s)).length;
    console.log(`${name}: ${done}/${strings.length} translated`);
  }
} else {
  const strings = extract();
  writeFileSync(out, JSON.stringify(strings, null, 1) + '\n');
  const characters = strings.reduce((n, s) => n + s.length, 0);
  console.log(`${strings.length} strings, ${characters} characters -> ${relative(root, out)}`);
}
