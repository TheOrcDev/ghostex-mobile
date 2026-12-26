/**
 * Run with `bun test src/inbox/clearAll.test.ts`: Clear all sends nothing while its Undo stands, Undo brings every row
 * back unsent, and one its computer refused is back in the list.
 */

// The globals `bun test` gives a test file, typed here for `bunx tsc --noEmit` (the repo has no test types).
type Matchers = { toBe(expected: unknown): void; toEqual(expected: unknown): void };
declare const test: (name: string, body: () => Promise<void> | void, timeoutMs?: number) => void;
declare const expect: (value: unknown) => Matchers;
declare const require: (path: string) => unknown;
const { mock } = require('bun:test') as { mock: { module: (path: string, make: () => unknown) => void } };

type Sent = { op: string; item?: string };
const sent: Sent[] = [];
let refuse: string | null = null;
let undo = (): void => {};
const toasts: string[] = [];
const machine = { id: 'm', name: 'Computer' };
const finished = (id: string) => ({
  id,
  sessionId: 'G1',
  kind: 'note',
  finished: true,
  title: id,
  offer: id,
  read: { read: id },
});
let rows = [finished('a'), finished('b'), finished('c')];
const answer = () => ({ projects: [{ projectId: 'P1', name: 'Shop', pings: [], finished: rows, snoozed: [] }] });

mock.module('../components/common/appToast', () => ({
  clearToast: () => {},
  showToast: (words: string, more: { title?: string; action?: { onPress: () => void } } = {}) => {
    toasts.push(more.title ?? words);
    if (more.action !== undefined) undo = more.action.onPress;
    return toasts.length;
  },
}));
mock.module('./approvals', () => ({ ownerAnswer: () => null, giveOwnerAnswer: async () => {} }));
mock.module('../chat/rust/host-records', () => ({ randomUuid: () => `${Math.random()}` }));
mock.module('../chat/rust/machine-link', () => ({
  chatMachineLink: () => ({
    route: async () => 'socket',
    rpc: async (method: string, params: Sent) => {
      if (method === 'updateInbox') {
        sent.push(params);
        if (params.item === refuse) return { error: { code: 'x', message: 'It changed.' } };
        rows = rows.filter(({ id }) => id !== params.item);
      }
      return { result: answer() };
    },
  }),
}));
const summary = { summary: { workspaceGroups: { projectOrder: ['P1'] }, projects: [] } };
const storeOf = (state: object) => Object.assign(() => state, { getState: () => state, subscribe: () => () => {} });
mock.module('../inventory/store', () => ({ useInventoryStore: storeOf({ inventoriesByMachineId: { m: summary } }) }));
mock.module('../machines/store', () => ({
  enabledMachines: () => [machine],
  machineDisplayLabel: () => machine.name,
  useMachinesStore: storeOf({ machines: [machine] }),
}));
mock.module('../notifications/feedStore', () => ({ useAttentionFeedStore: storeOf({ feeds: {} }) }));
mock.module('../copy', () => ({
  InboxCopy: new Proxy({}, { get: (_, key) => (key === 'undo' ? 'Undo' : (n: number) => `${String(key)} ${n}`) }),
}));

const { clearFinished } = require('./clearAll') as { clearFinished: (projects: readonly unknown[]) => void };
const { currentInbox, refreshInbox, UNDO_MS } = require('./store') as {
  currentInbox: () => { shown: { finished: { id: string }[] }[] };
  refreshInbox: (machineId: string) => Promise<void>;
  UNDO_MS: number;
};
const shown = (): string[] => currentInbox().shown.flatMap((project) => project.finished.map(({ id }) => id));
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

test('Undo brings every row back and nothing was sent', async () => {
  await refreshInbox('m');
  expect(shown()).toEqual(['a', 'b', 'c']);
  clearFinished(currentInbox().shown);
  expect(shown()).toEqual([]);
  // A list read meanwhile still has them, and does not bring them back.
  await refreshInbox('m');
  expect(shown()).toEqual([]);
  await wait(UNDO_MS - 1500);
  expect(sent).toEqual([]);
  undo();
  expect(shown()).toEqual(['a', 'b', 'c']);
  await wait(2000);
  expect(sent).toEqual([]);
}, 15_000);

test('after the Undo each one is sent once, and a refused one is back', async () => {
  refuse = 'b';
  clearFinished(currentInbox().shown);
  await wait(UNDO_MS + 500);
  expect(sent.map(({ item }) => item)).toEqual(['a', 'b', 'c']);
  expect(shown()).toEqual(['b']);
  expect(toasts[toasts.length - 1]).toBe('finishedNotCleared 1');
}, 15_000);
