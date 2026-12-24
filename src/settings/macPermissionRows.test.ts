/** Run with `bun test src/settings/macPermissionRows.test.ts`: a Mac's answer as the phone's page reads it. */

import { macPermissionWord, parseMacPermissions } from './macPermissionRows';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void };
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

describe('a Mac tells the phone what macOS allows', () => {
  test('rows and states a newer Ghostex adds never break the list', () => {
    const read = parseMacPermissions({
      isMac: true,
      permissions: {
        rows: [
          { id: 'screenshots', state: 'notAllowed' },
          { id: 'somethingNew', state: 'allowed' },
          { id: 'microphone', state: 'somethingNew' },
          null,
        ],
      },
    });
    expect(read).toEqual({
      kind: 'rows',
      rows: [
        { id: 'screenshots', state: 'notAllowed' },
        { id: 'microphone', state: 'unknown' },
      ],
    });
  });

  test('a computer that is no Mac, and a Mac that has not looked yet', () => {
    expect(parseMacPermissions({ isMac: false, permissions: null })).toEqual({ kind: 'none' });
    expect(parseMacPermissions(null)).toEqual({ kind: 'none' });
    expect(parseMacPermissions({ isMac: true, permissions: null })).toEqual({ kind: 'notRead' });
  });

  test('Full Disk Access reads Optional while it is off', () => {
    expect(macPermissionWord({ id: 'folders', state: 'notAllowed' })).toBe('optional');
    expect(macPermissionWord({ id: 'folders', state: 'outOfDate' })).toBe('outOfDate');
    expect(macPermissionWord({ id: 'microphone', state: 'notAllowed' })).toBe('notAllowed');
  });
});
