type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeNull(): void;
  toBeUndefined(): void;
  toMatchObject(expected: object): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (actual: unknown) => Matchers;

import {
  applyMicShortcutEdit,
  createFnMicShortcut,
  micShortcutKeyPresetsForPlatform,
  normalizeMicShortcuts,
  parseComputerVoiceShortcuts,
  resolveMicShortcuts,
  takeOverShortcut,
  type ComputerVoiceShortcut,
  type MicShortcut,
} from './micShortcutsModel';

const skydive = (keys: string[], source: ComputerVoiceShortcut['source'] = 'setting'): ComputerVoiceShortcut => ({
  id: 'skydive',
  app: 'Skydive',
  label: 'Skydive',
  icon: 'skydive',
  keys,
  source,
});
const stop: ComputerVoiceShortcut = {
  id: 'stop',
  app: 'Skydive',
  label: 'Stop',
  icon: 'stop',
  keys: ['Esc', 'Esc'],
  source: 'default',
};
const followed: MicShortcut[] = resolveMicShortcuts(null, [], [skydive(['⌃', 'Space']), stop]);
const custom: MicShortcut = { id: 'custom-3', label: 'Dictate', icon: 'custom', keys: ['⌥', 'Space'] };

describe('voice shortcuts from the computer', () => {
  test('an older computer that says nothing keeps the phone list', () => {
    expect(resolveMicShortcuts(null, [], null)).toEqual([]);
    expect(resolveMicShortcuts([custom], [], null)).toEqual([custom]);
  });

  test('with nothing saved on the phone, the computer gives the buttons and their keys', () => {
    const shown = resolveMicShortcuts(null, [], [skydive(['⌥', 'Space']), stop]);
    expect(shown.map((s) => [s.id, s.keys, s.keysSource])).toEqual([
      ['skydive', ['⌥', 'Space'], 'setting'],
      ['stop', ['Esc', 'Esc'], 'default'],
    ]);
  });

  test('a changed shortcut on the computer reaches a list the phone saved earlier', () => {
    const earlier = { stored: [...followed, custom], dismissed: [] };
    const shown = resolveMicShortcuts(earlier.stored, earlier.dismissed, [skydive(['⌃', '⇧', 'Space']), stop]);
    expect(shown.map((s) => s.keys)).toEqual([
      ['⌃', '⇧', 'Space'],
      ['Esc', 'Esc'],
      ['⌥', 'Space'],
    ]);
    expect(shown[0]?.follows).toBe('skydive');
    expect(shown[2]?.follows).toBeUndefined();
  });

  test("an app the computer no longer has shows no button; the user's own stay", () => {
    const earlier = { stored: [...followed, custom], dismissed: [] };
    expect(resolveMicShortcuts(earlier.stored, earlier.dismissed, [])).toEqual([custom]);
  });

  test('keys the user set to the old default on the phone stay theirs', () => {
    // Skydive uses Option Space; on the phone the user picked Control Space for its button.
    const shown = resolveMicShortcuts(null, [], [skydive(['⌥', 'Space']), stop]);
    const mine = shown.map((s) => (s.id === 'skydive' ? takeOverShortcut(s, ['⌃', 'Space']) : s));
    const { stored, dismissed } = applyMicShortcutEdit(shown, mine, []);
    const later = resolveMicShortcuts(stored, dismissed, [skydive(['⌥', 'Space']), stop]);
    expect(later.map((s) => [s.id, s.keys])).toEqual([
      ['skydive', ['⌃', 'Space']],
      ['stop', ['Esc', 'Esc']],
    ]);
    // And when Skydive is uninstalled the button stays: it is the user's own now.
    expect(resolveMicShortcuts(stored, dismissed, []).map((s) => s.id)).toEqual(['skydive']);
  });

  test('a computer change while the sheet is open does not take a button over', () => {
    const shown = resolveMicShortcuts(null, [], [skydive(['⌃', 'Space']), stop]);
    const draft = shown.map((s) => ({ ...s, keys: [...s.keys] })); // copied as the sheet opened
    const nowShown = resolveMicShortcuts(null, [], [skydive(['⌥', 'Space']), stop]);
    const { stored } = applyMicShortcutEdit(nowShown, draft, []);
    expect(resolveMicShortcuts(stored, [], [skydive(['⌥', 'Space']), stop])[0]?.keys).toEqual(['⌥', 'Space']);
  });

  test('keys the user changed on the phone stay theirs', () => {
    const shown = resolveMicShortcuts(null, [], [skydive(['⌃', 'Space'], 'default'), stop]);
    // Picking keys in the sheet takes the button over (`takeOverShortcut`).
    const edited = shown.map((s) => (s.id === 'skydive' ? takeOverShortcut(s, ['⌘', 'K']) : s));
    const { stored, dismissed } = applyMicShortcutEdit(shown, edited, []);
    expect(stored[0]?.follows).toBeUndefined();
    // Later the computer reports another shortcut: the user's keys win.
    const later = resolveMicShortcuts(stored, dismissed, [skydive(['⌥', 'Space']), stop]);
    expect(later.map((s) => [s.id, s.keys])).toEqual([
      ['skydive', ['⌘', 'K']],
      ['stop', ['Esc', 'Esc']],
    ]);
  });

  test('a renamed button keeps following the computer', () => {
    const shown = resolveMicShortcuts(null, [], [skydive(['⌃', 'Space']), stop]);
    const renamed = shown.map((s) => (s.id === 'stop' ? { ...s, label: 'Halt' } : s));
    const { stored } = applyMicShortcutEdit(shown, renamed, []);
    const later = resolveMicShortcuts(stored, [], [skydive(['⌃', 'Space']), { ...stop, keys: ['⌃', '.'] }]);
    expect(later[1]).toMatchObject({ label: 'Halt', keys: ['⌃', '.'], follows: 'stop' });
  });

  test('a removed button stays removed', () => {
    const shown = resolveMicShortcuts(null, [], [skydive(['⌃', 'Space']), stop]);
    const { stored, dismissed } = applyMicShortcutEdit(
      shown,
      shown.filter((s) => s.id !== 'stop'),
      [],
    );
    expect(dismissed).toEqual(['stop']);
    expect(resolveMicShortcuts(stored, dismissed, [skydive(['⌃', 'Space']), stop]).map((s) => s.id)).toEqual([
      'skydive',
    ]);
  });

  test('follow marks survive storage, and an unknown answer from the computer reads as none', () => {
    const shown = resolveMicShortcuts(null, [], [skydive(['⌃', 'Space'], 'unreadable')]);
    const round = normalizeMicShortcuts(JSON.parse(JSON.stringify(shown)));
    expect(round[0]).toMatchObject({ follows: 'skydive', app: 'Skydive', keysSource: 'unreadable' });
    expect(parseComputerVoiceShortcuts(undefined)).toBeNull();
    expect(parseComputerVoiceShortcuts(null)).toBeNull();
    expect(parseComputerVoiceShortcuts([])).toEqual([]);
    const parsed = parseComputerVoiceShortcuts([
      { id: 'skydive', app: 'Skydive', label: 'Skydive', icon: 'skydive', keys: ['⌃', 'Space'], source: 'default' },
      { id: 'broken', keys: [], source: 'default' },
      { id: 'odd', keys: ['A'], source: 'guess' },
    ]);
    expect((parsed ?? []).map((s) => s.id)).toEqual(['skydive']);
  });

  test('macOS plain fn (once) shortcut and presets stay macOS-only and never hard-code Dictation as fn fn', () => {
    const fnOnce = createFnMicShortcut();
    expect(fnOnce).toEqual({
      id: 'fn',
      label: 'Globe (fn)',
      icon: 'dictation',
      keys: ['fn'],
    });
    expect(normalizeMicShortcuts([fnOnce])).toEqual([fnOnce]);

    const macPresets = micShortcutKeyPresetsForPlatform('macos');
    // Plain fn once comes first for single-press dictation apps (Raycast, Wispr Flow, Superwhisper).
    expect(macPresets[0]?.keys).toEqual(['fn']);
    expect(macPresets[1]?.keys).toEqual(['fn', 'fn']);
    expect(macPresets[1]?.caption).toBe('2× fn');

    const winPresets = micShortcutKeyPresetsForPlatform('windows');
    expect(winPresets.some((p) => p.keys.includes('fn'))).toBe(false);
    expect(winPresets[0]?.keys).toEqual(['Win', 'H']);

    const linuxPresets = micShortcutKeyPresetsForPlatform('linux');
    expect(linuxPresets.some((p) => p.keys.includes('fn'))).toBe(false);

    // Adding Globe (fn) when an earlier row already owns id 'fn' picks a free id ('fn-2').
    const existingWithReassignedFn: MicShortcut[] = [
      { id: 'fn', label: 'Skydive', icon: 'dictation', keys: ['⌃', 'Space'] },
    ];
    expect(createFnMicShortcut(existingWithReassignedFn).id).toBe('fn-2');

    // On an older Mac without remoteScreenFnKey, macOS presets omit fn choices.
    const olderMacPresets = micShortcutKeyPresetsForPlatform('macos', false);
    expect(olderMacPresets.some((p) => p.keys.includes('fn'))).toBe(false);
  });
});
