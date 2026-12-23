/**
 * The app's own words in the language picked in Settings › Experience: the languages it offers, the one in use, and
 * the lookup from an English string to its translation in the language's downloaded file (languageFile.ts), keyed by
 * the sentence's short id (stringId.ts). The readable sources stay in `locales/<code>.json` (English to translation)
 * for the translators and are not in the bundle. A string with no translation stays in English. Only the app's own words go through `t` and `localized`: never chat text, agent
 * output, computer, project or session names, or anything else a person or an agent wrote.
 *
 * CDXC:Languages 2026-12-03 DECISION: The user named the languages (Q3, 2026-11-28): Indonesian, Russian, Chinese
 * (Simplified), Japanese, French, German, Portuguese (Brazil), Spanish, Polish and Turkish, no right-to-left languages
 * for now, on the computer, the browser build and the phone; chats and agent output stay as they are. They picked "A
 * Language row in Settings" (Q5830, "settings only": no prompt offers a language) and "English until you pick one"
 * (Q5831): the phone starts in English whatever its own language is. SEE-ALSO: the desktop's packages/i18n (the same
 * languages and codes) and tooling/i18n/extract-strings.mjs; this app's list is scripts/extract-i18n-strings.mjs.
 */

import type * as LanguageFileModule from './languageFile';
import { stringKey } from './stringId';

function languageFile(): typeof LanguageFileModule {
  return require('./languageFile') as typeof LanguageFileModule;
}

export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'ru', name: 'Русский' },
  { code: 'zh-CN', name: '简体中文' },
  { code: 'ja', name: '日本語' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'es', name: 'Español' },
  { code: 'pl', name: 'Polski' },
  { code: 'tr', name: 'Türkçe' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];

type Table = Readonly<Record<string, string>>;

let current: LanguageCode = 'en';
let table: Table | null = null;
/** The tables read this run, so switching back to a language needs no read. */
const tables = new Map<LanguageCode, Table>();
const loadedListeners = new Set<() => void>();

/** The saved setting's language: English when it is missing or unknown. */
export function sanitizeLanguage(value: unknown): LanguageCode {
  return LANGUAGES.find((language) => language.code === value)?.code ?? 'en';
}

export function currentLanguage(): LanguageCode {
  return current;
}

/** Runs `listener` when the picked language's file arrives after the switch (the settings store redraws then). */
export function onLanguageFileLoaded(listener: () => void): () => void {
  loadedListeners.add(listener);
  return () => loadedListeners.delete(listener);
}

function use(code: LanguageCode, loaded: Table): void {
  tables.set(code, loaded);
  if (current !== code) return;
  table = loaded;
  for (const listener of loadedListeners) listener();
}

/**
 * Downloads the current language's file when it is not on the phone yet (Try again, and every pick and start).
 * Meanwhile the words show in English, or in the previous version of the file when the phone has one.
 */
export function loadLanguageFile(): void {
  const code = current;
  if (code === 'en') return;
  void languageFile()
    .ensureLanguageFile(code)
    .then((loaded) => {
      if (loaded !== null) use(code, loaded);
    });
}

/**
 * Switches the language the app's words show in (the settings store calls it on load and on every change).
 *
 * CDXC:Languages 2026-12-03 DECISION: the user picked "Phone: download its language too (not bundled)", so no
 * translation is in the bundle: the file downloads on the pick (languageFile.ts), and the words switch when it arrives.
 */
export function setLanguage(code: LanguageCode): void {
  if (code === current) return;
  current = code;
  if (code === 'en') {
    table = null;
    languageFile().clearLanguageFileStatus();
    return;
  }
  const known = tables.get(code);
  if (known !== undefined) {
    table = known;
    return;
  }
  const onPhone = languageFile().readLanguageFile(code, false);
  if (onPhone !== null) {
    tables.set(code, onPhone);
    table = onPhone;
    languageFile().clearLanguageFileStatus();
    return;
  }
  // The previous version, if the phone has one, until the new one arrives.
  table = languageFile().readLanguageFile(code, true);
  loadLanguageFile();
}

/** `english` in the current language, or `english` itself when it has no translation. */
export function t(english: string): string;
export function t(english: string | undefined): string | undefined;
export function t(english: string | undefined): string | undefined {
  if (english === undefined || table === null || english.length === 0) return english;
  return table[stringKey(english)] ?? english;
}

const proxies = new WeakMap<object, object>();
const localizedProxies = new WeakSet<object>();

/**
 * A sentence-building function written in a copy object: an arrow function or a method, which have no `prototype`.
 * A class or a constructor has one, and is never wrapped (a wrapper would call it without `new`).
 *
 * CDXC:Languages 2026-12-03 WHY: the 12.9.0 release check found the app closing at launch on Android with "Class
 * constructor invoked without new". `ConnectStartCopy.steps.map(...)` went through the proxy: `map` (an array method,
 * not a copy function) was wrapped, the React elements it returned were proxied, every element's `type` read back as
 * a wrapper, and React called react-native-svg's `Svg` class (the steps' icons) without `new`. Only a copy object's
 * own functions are wrapped, and only plain copy objects and arrays are proxied.
 */
function isCopyFunction(value: Function): boolean {
  return !Object.prototype.hasOwnProperty.call(value, 'prototype');
}

/** A plain object or array as written in a copy file: never a React element, a class instance or another built-in. */
function isCopyObject(value: unknown): value is object {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return true;
  if ('$$typeof' in value) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * A copy object (`src/copy.ts`) whose strings read in the current language whenever a screen reads them. Functions
 * that build a sentence return it translated when the whole sentence has a translation.
 *
 * CDXC:Languages 2026-12-03 WHY: the copy objects are read at render time all over the app, so translating where
 * they are read keeps every screen's code as it is; a screen that kept a string from before the switch shows the new
 * language the next time it draws.
 */
export function localized<T extends object>(value: T): T {
  if (localizedProxies.has(value)) return value;
  const known = proxies.get(value);
  if (known !== undefined) return known as T;
  const functions = new Map<PropertyKey, unknown>();
  const proxy = new Proxy(value, {
    get(target, key, receiver) {
      const field: unknown = Reflect.get(target, key, receiver);
      // A frozen field must read as itself (a Proxy rule), so it stays untranslated.
      const own = Reflect.getOwnPropertyDescriptor(target, key);
      if (own !== undefined && !own.configurable && own.writable !== true) return field;
      if (typeof field === 'string') return t(field);
      if (typeof field === 'function') {
        // An inherited method (an array's `map`, `filter`, ...) runs on the proxy itself, so the items it reads are
        // translated and what it returns (a screen's React elements, say) is never proxied.
        if (own === undefined || !isCopyFunction(field)) return field;
        let wrapped = functions.get(key);
        if (wrapped === undefined) {
          wrapped = (...args: unknown[]) => {
            const result: unknown = (field as (...a: unknown[]) => unknown).apply(target, args);
            if (typeof result === 'string') return t(result);
            return isCopyObject(result) ? localized(result) : result;
          };
          functions.set(key, wrapped);
        }
        return wrapped;
      }
      if (isCopyObject(field)) return localized(field);
      return field;
    },
  });
  proxies.set(value, proxy);
  localizedProxies.add(proxy);
  return proxy;
}
