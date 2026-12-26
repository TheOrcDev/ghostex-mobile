/**
 * Run with `bun test src/inbox/gone.test.ts`: an answered item leaves at once, a late list does not bring it back, and
 * one that was not sent is back with its words.
 */

import { SETTLES_MS, staysGone, takenAt, type Gone } from './gone';
import { inboxInOrder, inboxItemKey, joinedInbox, pageKey, parseInbox, type Answered, type InboxList } from './list';

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void; toMatchObject(expected: unknown): void };
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

const row = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  sessionId: 'G1',
  kind: 'todo',
  title: id,
  unread: true,
  offer: `offer-${id}`,
  answers: [{ label: 'Yes', command: {} }],
  ...more,
});
const page = (id: string) => row(id, { kind: 'page', page: { pageId: `p-${id}`, url: 'http://x' }, answers: null });
const NONE: Answered = { gone: {}, notSent: {} };

function inbox(rows: unknown[], answered: Answered = NONE): InboxList {
  const project = { projectId: 'P1', name: 'Shop', unread: rows.length, pings: rows, finished: [], snoozed: [] };
  const projects = parseInbox('m', { projects: [project] });
  return joinedInbox([{ machineId: 'm', name: 'Computer', online: true, projects, order: ['P1'] }], answered);
}
const first = (list: InboxList): string | null => {
  const entry = inboxInOrder(list)[0];
  return entry === undefined ? null : inboxItemKey(entry.project.machineId, entry.item);
};
const gone = (offer: string | null): Gone => ({
  machineId: 'm',
  sessionId: 'G1',
  asked: offer === null ? null : { offer, refused: '' },
  taken: null,
  inChat: false,
});

describe('an answered item', () => {
  const rows = [page('a'), page('b'), row('c')];

  test('leaves at once: the next one is first and the count is one lower', () => {
    const list = inbox(rows, { gone: { [pageKey('p-a')]: gone(null) }, notSent: {} });
    expect(first(inbox(rows))).toBe('m:G1:a');
    expect(list.count).toBe(2);
    expect(first(list)).toBe('m:G1:b');
    expect([...list.answered]).toEqual(['m:G1']);
  });

  test('is back with its line and reply when it was not sent', () => {
    const list = inbox(rows, { gone: {}, notSent: { 'm:G1:a': { line: 'Not sent', unsent: 'My words' } } });
    expect(list.count).toBe(3);
    expect(list.shown[0]?.pings[0]).toMatchObject({ refused: 'Not sent', unsent: 'My words' });
  });
});

describe('a list that still has it', () => {
  const taken = takenAt(gone('o'), 5, 1000);
  const still = { offer: 'o' };

  test('does not bring it back while it is on its way, or when it was asked for before the answer was taken', () => {
    expect(staysGone(gone('o'), still, { call: 99, at: 1e9 })).toBe(true);
    expect(staysGone(taken, still, { call: 5, at: 1e9 })).toBe(true);
  });
  test('does not bring it back while its computer settles, and does after that', () => {
    expect(staysGone(taken, still, { call: 6, at: 1001 })).toBe(true);
    expect(staysGone(taken, undefined, { call: 6, at: 1001 })).toBe(true);
    expect(staysGone(taken, still, { call: 7, at: 1000 + SETTLES_MS })).toBe(false);
  });
  test('shows it at once when it asks something else or says why it was refused', () => {
    expect(staysGone(taken, { offer: 'other' }, { call: 6, at: 1001 })).toBe(false);
    expect(staysGone(taken, { offer: 'other' }, { call: 5, at: 1001 })).toBe(true);
    expect(staysGone(taken, { offer: 'o', refused: 'No.' }, { call: 6, at: 1001 })).toBe(false);
    // While it is being sent it offers nothing.
    expect(staysGone(taken, { offer: 'none', busy: true }, { call: 6, at: 1001 })).toBe(true);
  });
  test('never brings back a page that was answered, however long its computer lists it', () => {
    const answered = takenAt({ ...gone(null), final: true }, 5, 1000);
    expect(staysGone(answered, still, { call: 9, at: 1e9 })).toBe(true);
    expect(staysGone(answered, undefined, { call: 9, at: 1e9 })).toBe(false);
  });
  test('waits out an Undo first', () => {
    expect(staysGone(takenAt(gone('o'), 5, 1000, 5000), still, { call: 7, at: 1000 + SETTLES_MS })).toBe(true);
  });
});
