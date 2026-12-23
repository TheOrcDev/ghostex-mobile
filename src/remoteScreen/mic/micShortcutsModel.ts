/**
 * Pure per-computer shortcut model for (`MicHoldBar` + `MicShortcutsSheet`).
 * Kept free of runtime `react-native` / `AsyncStorage` imports so unit tests run directly under
 * `bun test`. Up to 4 shortcuts are stored per computer:
 * - A computer that reports its voice apps (`voiceShortcuts`) gives one button per app shortcut,
 *   with the keys that app uses now (`resolveMicShortcuts`).
 * - An older computer: macOS starts with Skydive (`⌃` `Space`) and Stop (`Esc` `Esc`); Windows
 *   and Linux start empty (`Add a shortcut`).
 */

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';

export const MAX_MIC_SHORTCUTS = 4;

export type MicShortcutIconKind = 'skydive' | 'stop' | 'dictation' | 'custom';

/** Where the keys of a shortcut the computer reported came from. */
export type MicShortcutKeysSource = 'setting' | 'default' | 'unreadable';

export type MicShortcut = {
  id: string;
  label: string;
  icon: MicShortcutIconKind;
  /** Key labels shown in `KeyBadgeRow` and sent in order via the viewer `keys` command. */
  keys: string[];
  /**
   * The computer's shortcut id these keys follow (`skydive`, `stop`); a shortcut whose keys the
   * user changed on the phone has none and stays as they set it.
   */
  follows?: string;
  /** For a followed shortcut: the app it belongs to and where its keys came from. */
  app?: string;
  keysSource?: MicShortcutKeysSource;
};

/** One voice app shortcut the computer reports in `/api/remoteScreenStatus` (`voiceShortcuts`). */
export type ComputerVoiceShortcut = {
  id: string;
  app: string;
  label: string;
  icon: MicShortcutIconKind;
  keys: string[];
  source: MicShortcutKeysSource;
};

export type MicComputerPlatform = 'macos' | 'windows' | 'linux' | string;

export const MIC_SHORTCUT_STORAGE_PREFIX = '@ghostex/remoteScreen/micShortcuts/v1:';
/** The computer's shortcut ids the user removed on the phone, kept apart from the list itself. */
export const MIC_SHORTCUT_DISMISSED_STORAGE_PREFIX = '@ghostex/remoteScreen/micShortcutsDismissed/v1:';

export function micShortcutsStorageKey(computerId: string): string {
  const clean = computerId.trim() || 'default';
  return `${MIC_SHORTCUT_STORAGE_PREFIX}${clean}`;
}

export function micShortcutsDismissedStorageKey(computerId: string): string {
  const clean = computerId.trim() || 'default';
  return `${MIC_SHORTCUT_DISMISSED_STORAGE_PREFIX}${clean}`;
}

export function isMacPlatform(platform?: MicComputerPlatform | null): boolean {
  if (!platform) return true;
  const p = platform.toLowerCase();
  return p === 'macos' || p === 'darwin' || p === 'mac';
}

export function defaultMicShortcuts(platform?: MicComputerPlatform | null): MicShortcut[] {
  if (!isMacPlatform(platform)) {
    return [];
  }
  return [
    {
      id: 'skydive',
      label: 'Skydive',
      icon: 'skydive',
      keys: ['⌃', 'Space'],
    },
    {
      id: 'stop',
      label: 'Stop',
      icon: 'stop',
      keys: ['Esc', 'Esc'],
    },
  ];
}

export function normalizeMicShortcut(raw: unknown, fallbackId: string): MicShortcut | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim().length > 0 ? obj.id.trim() : fallbackId;
  const label = typeof obj.label === 'string' ? obj.label.slice(0, 32) : '';
  const icon: MicShortcutIconKind =
    obj.icon === 'skydive' || obj.icon === 'stop' || obj.icon === 'dictation' || obj.icon === 'custom'
      ? obj.icon
      : 'custom';
  const keys = Array.isArray(obj.keys)
    ? obj.keys
        .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
        .map((k) => k.trim())
        .slice(0, 4)
    : [];
  const out: MicShortcut = { id, label, icon, keys };
  if (typeof obj.follows === 'string' && obj.follows.trim().length > 0) {
    out.follows = obj.follows.trim().slice(0, 32);
    if (typeof obj.app === 'string' && obj.app.trim().length > 0) out.app = obj.app.trim().slice(0, 32);
    const source = parseKeysSource(obj.keysSource);
    if (source !== null) out.keysSource = source;
  }
  return out;
}

function parseKeysSource(raw: unknown): MicShortcutKeysSource | null {
  return raw === 'setting' || raw === 'default' || raw === 'unreadable' ? raw : null;
}

/**
 * Parses `voiceShortcuts` from `/api/remoteScreenStatus`: `null` when the computer does not say
 * (an older computer, or one that does not read voice apps), a list (maybe empty) when it does.
 */
export function parseComputerVoiceShortcuts(raw: unknown): ComputerVoiceShortcut[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ComputerVoiceShortcut[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 32) : '';
    const keys = Array.isArray(obj.keys)
      ? obj.keys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 4)
      : [];
    const source = parseKeysSource(obj.source);
    if (id === '' || keys.length === 0 || source === null || out.some((c) => c.id === id)) continue;
    const icon: MicShortcutIconKind =
      obj.icon === 'skydive' || obj.icon === 'stop' || obj.icon === 'dictation' ? obj.icon : 'custom';
    const label = typeof obj.label === 'string' && obj.label.trim() !== '' ? obj.label.slice(0, 32) : id;
    const app = typeof obj.app === 'string' && obj.app.trim() !== '' ? obj.app.slice(0, 32) : label;
    out.push({ id, app, label, icon, keys, source });
  }
  return out;
}

/** Parses the stored list of computer shortcut ids the user removed. */
export function parseDismissedJson(jsonText: string | null): string[] {
  if (!jsonText) return [];
  try {
    const parsed: unknown = JSON.parse(jsonText);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string').slice(0, 16) : [];
  } catch {
    return [];
  }
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, i) => key === b[i]);
}

/** The Mac buttons the phone app started with before computers reported their voice apps. */
const UNCHANGED_EARLIER_DEFAULTS: Readonly<Record<string, readonly string[]>> = {
  skydive: ['⌃', 'Space'],
  stop: ['Esc', 'Esc'],
};

/**
 * A list stored by the phone app before computers reported their voice apps (no record of
 * removals beside it), taken over once as it is read: on a Mac, a Skydive or Stop button still
 * with its old default keys was never changed and follows the computer from now on, and one
 * missing was removed by the user. Elsewhere the app started empty, so nothing changes. Only
 * here, never on every look: a user who later sets the same keys on purpose keeps them.
 */
export function adoptEarlierList(
  stored: readonly MicShortcut[],
  platform?: MicComputerPlatform | null,
): { stored: MicShortcut[]; dismissed: string[] } {
  if (!isMacPlatform(platform)) return { stored: [...stored], dismissed: [] };
  return {
    stored: stored.map((item) => {
      const earlier = UNCHANGED_EARLIER_DEFAULTS[item.id];
      return item.follows === undefined && earlier !== undefined && sameKeys(item.keys, earlier)
        ? { ...item, follows: item.id }
        : item;
    }),
    dismissed: Object.keys(UNCHANGED_EARLIER_DEFAULTS).filter(
      (id) => !stored.some((item) => item.id === id),
    ),
  };
}

/** The user picked keys for this button in the sheet: it no longer follows the computer. */
export function takeOverShortcut(item: MicShortcut, keys: string[]): MicShortcut {
  const { follows: _follows, app: _app, keysSource: _keysSource, ...own } = item;
  return { ...own, keys };
}

function followedId(item: MicShortcut): string | null {
  return item.follows ?? null;
}

function fromComputer(shortcut: ComputerVoiceShortcut): MicShortcut {
  return {
    id: shortcut.id,
    label: shortcut.label,
    icon: shortcut.icon,
    keys: [...shortcut.keys],
    follows: shortcut.id,
    app: shortcut.app,
    keysSource: shortcut.source,
  };
}

/**
 * The buttons to show for one computer.
 *
 * CDXC:RemoteScreen 2026-12-22 DECISION: Voice shortcut bindings come from the computer's own app settings rather than being hard-coded on the phone. A shortcut that follows the computer takes the keys the app uses now; an app the computer no longer has shows no button; a shortcut whose keys the user changed on the phone, and every shortcut they added, stays as they set it; one they removed stays removed. An older computer that reports nothing keeps the phone's own list and its defaults.
 */
export function resolveMicShortcuts(
  stored: readonly MicShortcut[] | null,
  dismissed: readonly string[],
  computer: readonly ComputerVoiceShortcut[] | null,
  platform?: MicComputerPlatform | null,
): MicShortcut[] {
  if (computer === null) {
    return stored !== null ? [...stored] : defaultMicShortcuts(platform);
  }
  if (stored === null) {
    return computer
      .filter((shortcut) => !dismissed.includes(shortcut.id))
      .map(fromComputer)
      .slice(0, MAX_MIC_SHORTCUTS);
  }
  const out: MicShortcut[] = [];
  const shown = new Set<string>();
  for (const item of stored) {
    const follows = followedId(item);
    if (follows === null) {
      out.push(item);
      continue;
    }
    const now = computer.find((shortcut) => shortcut.id === follows);
    if (now === undefined || shown.has(follows)) continue;
    shown.add(follows);
    out.push({ ...item, keys: [...now.keys], follows, app: now.app, keysSource: now.source });
  }
  for (const shortcut of computer) {
    if (shown.has(shortcut.id) || dismissed.includes(shortcut.id)) continue;
    if (out.some((item) => item.id === shortcut.id)) continue;
    out.push(fromComputer(shortcut));
  }
  return out.slice(0, MAX_MIC_SHORTCUTS);
}

/**
 * What to store after the user edits the list in the sheet: a followed shortcut they removed is
 * remembered so it does not come back. Keys the user picked already took the button over in the
 * sheet (`takeOverShortcut`), so a shortcut the computer changed while the sheet was open still
 * follows the computer.
 */
export function applyMicShortcutEdit(
  shown: readonly MicShortcut[],
  next: readonly MicShortcut[],
  dismissed: readonly string[],
): { stored: MicShortcut[]; dismissed: string[] } {
  const nextIds = new Set(next.map((item) => item.id));
  const nextDismissed = [...dismissed];
  for (const item of shown) {
    const follows = followedId(item);
    if (follows !== null && !nextIds.has(item.id) && !nextDismissed.includes(follows)) {
      nextDismissed.push(follows);
    }
  }
  return { stored: [...next], dismissed: nextDismissed };
}

export function normalizeMicShortcuts(raw: unknown): MicShortcut[] {
  if (!Array.isArray(raw)) return [];
  const out: MicShortcut[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && out.length < MAX_MIC_SHORTCUTS; i += 1) {
    const item = normalizeMicShortcut(raw[i], `shortcut-${i + 1}`);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function parseMicShortcutsJson(jsonText: string | null): MicShortcut[] | null {
  if (!jsonText) return null;
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!Array.isArray(parsed)) return null;
    return normalizeMicShortcuts(parsed);
  } catch {
    return null;
  }
}

export function createEmptyMicShortcut(existing: readonly MicShortcut[]): MicShortcut {
  let n = existing.length + 1;
  const used = new Set(existing.map((item) => item.id));
  while (used.has(`custom-${n}`)) {
    n += 1;
  }
  return {
    id: `custom-${n}`,
    label: RemoteScreenMicCopy.shortcutFallback,
    icon: 'custom',
    keys: ['Esc'],
  };
}

/** Plain single `fn` / Globe button for macOS dictation apps that toggle on one `fn` press (Raycast, Wispr Flow, Superwhisper). */
export function createFnMicShortcut(existing: readonly MicShortcut[] = []): MicShortcut {
  const used = new Set(existing.map((item) => item.id));
  let id = 'fn';
  let n = 2;
  while (used.has(id)) {
    id = `fn-${n}`;
    n += 1;
  }
  return {
    id,
    label: RemoteScreenMicCopy.fnOncePreset,
    icon: 'dictation',
    keys: ['fn'],
  };
}

export type MicShortcutKeyPreset = {
  label: string;
  /** Short caption rendered beside the key badges in the picker. */
  caption?: string;
  /** Default button title/icon applied when picked on a brand-new unnamed shortcut. */
  suggestedTitle?: string;
  suggestedIcon?: MicShortcutIconKind;
  keys: readonly string[];
};

/**
 * Quick preset key sequences offered inside `MicShortcutsSheet`, filtered for the host OS and
 * whether the computer supports `fn` (`remoteScreenFnKey`).
 * On updated Macs, plain single `fn` comes first because apps such as Raycast, Wispr Flow, and
 * Superwhisper toggle or hold-to-talk on a single `fn` press (macOS's own "Press Globe key to"
 * action runs below user-space event taps, so we never hard-code Apple Dictation as `fn fn`).
 */
export function micShortcutKeyPresetsForPlatform(
  platform?: MicComputerPlatform | null,
  supportsFnKey = true,
): readonly MicShortcutKeyPreset[] {
  if (isMacPlatform(platform)) {
    const fnPresets: MicShortcutKeyPreset[] = supportsFnKey
      ? [
          {
            label: RemoteScreenMicCopy.fnOncePresetLabel,
            caption: RemoteScreenMicCopy.fnOnceCaption,
            suggestedTitle: RemoteScreenMicCopy.fnOncePreset,
            suggestedIcon: 'dictation',
            keys: ['fn'],
          },
          {
            label: RemoteScreenMicCopy.doubleFnPreset,
            caption: RemoteScreenMicCopy.doubleFnCaption,
            keys: ['fn', 'fn'],
          },
        ]
      : [];
    return [
      ...fnPresets,
      { label: RemoteScreenMicCopy.presetControlSpace, keys: ['⌃', 'Space'] },
      { label: RemoteScreenMicCopy.presetOptionSpace, keys: ['⌥', 'Space'] },
      { label: RemoteScreenMicCopy.presetCommandSpace, keys: ['⌘', 'Space'] },
      { label: RemoteScreenMicCopy.presetDoubleEscape, keys: ['Esc', 'Esc'] },
      { label: RemoteScreenMicCopy.presetEscape, keys: ['Esc'] },
      { label: RemoteScreenMicCopy.presetReturn, keys: ['Return'] },
    ];
  }
  const p = (platform ?? '').toLowerCase();
  if (p === 'windows' || p === 'win32' || p === 'win') {
    return [
      {
        label: RemoteScreenMicCopy.presetWinDictation,
        caption: RemoteScreenMicCopy.dictationPresetTitle,
        suggestedTitle: RemoteScreenMicCopy.dictationPresetTitle,
        suggestedIcon: 'dictation',
        keys: ['Win', 'H'],
      },
      { label: RemoteScreenMicCopy.presetControlSpace, keys: ['Ctrl', 'Space'] },
      { label: RemoteScreenMicCopy.presetAltSpace, keys: ['Alt', 'Space'] },
      { label: RemoteScreenMicCopy.presetDoubleEscape, keys: ['Esc', 'Esc'] },
      { label: RemoteScreenMicCopy.presetEscape, keys: ['Esc'] },
      { label: RemoteScreenMicCopy.presetReturn, keys: ['Return'] },
    ];
  }
  return [
    { label: RemoteScreenMicCopy.presetControlSpace, keys: ['Ctrl', 'Space'] },
    { label: RemoteScreenMicCopy.presetAltSpace, keys: ['Alt', 'Space'] },
    { label: RemoteScreenMicCopy.presetSuperSpace, keys: ['Super', 'Space'] },
    { label: RemoteScreenMicCopy.presetDoubleEscape, keys: ['Esc', 'Esc'] },
    { label: RemoteScreenMicCopy.presetEscape, keys: ['Esc'] },
    { label: RemoteScreenMicCopy.presetReturn, keys: ['Return'] },
  ];
}

/** Quick preset key sequences offered if an external All-keys picker isn't attached yet. */
export const MIC_SHORTCUT_KEY_PRESETS: readonly MicShortcutKeyPreset[] = [
  {
    label: RemoteScreenMicCopy.fnOncePresetLabel,
    caption: RemoteScreenMicCopy.fnOnceCaption,
    suggestedTitle: RemoteScreenMicCopy.fnOncePreset,
    suggestedIcon: 'dictation',
    keys: ['fn'],
  },
  {
    label: RemoteScreenMicCopy.doubleFnPreset,
    caption: RemoteScreenMicCopy.doubleFnCaption,
    keys: ['fn', 'fn'],
  },
  { label: RemoteScreenMicCopy.presetControlSpace, keys: ['⌃', 'Space'] },
  { label: RemoteScreenMicCopy.presetOptionSpace, keys: ['⌥', 'Space'] },
  { label: RemoteScreenMicCopy.presetCommandSpace, keys: ['⌘', 'Space'] },
  { label: RemoteScreenMicCopy.presetDoubleEscape, keys: ['Esc', 'Esc'] },
  { label: RemoteScreenMicCopy.presetEscape, keys: ['Esc'] },
  { label: RemoteScreenMicCopy.presetReturn, keys: ['Return'] },
  {
    label: RemoteScreenMicCopy.presetWinDictation,
    caption: RemoteScreenMicCopy.dictationPresetTitle,
    suggestedTitle: RemoteScreenMicCopy.dictationPresetTitle,
    suggestedIcon: 'dictation',
    keys: ['Win', 'H'],
  },
];

/** Formats elapsed seconds as `M:SS` (e.g. `0:42`, `1:05`) matching. */
export function formatMicElapsed(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}
