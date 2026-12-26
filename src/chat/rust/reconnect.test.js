// Run with bun test src/chat/rust/reconnect.test.js. Keep the real chat, command budget and stall timers.
import { afterEach, expect, jest, mock, test } from 'bun:test';

const events = [];
const app = { currentState: 'active', addEventListener: (_, listener) => events.push(listener) };
const connections = [];
const native = {
  addListener: (_, listener) => connections.push(listener),
  startPortForward: async () => ({ localPort: 1234 }),
};
let handshake;
mock.module('react-native', () => ({ AppState: app, Platform: { OS: 'ios' } }));
mock.module('../../../modules/ghostex-native/src', () => ({ GhostexNative: native }));
mock.module('../../inventory/client', () => ({ ensureConnected: async () => {} }));
mock.module('../../machines/store', () => ({ machineNameById: String }));
mock.module('../../app/appLog', () => ({ logAppEvent: () => {} }));
mock.module('../../remote/connectionTrace', () => ({
  noteGxserverVersion() {},
  readGxserverVersion() {},
  routeLabel: () => 'Easy Connect',
}));
mock.module('../../remote/inflate', () => ({ FrameInflater: class {} }));
mock.module('../../cloudBoxes/boxLink', () => ({ boxForward() {}, boxHandshake() {}, closeBoxForward() {} }));
mock.module('../../cloudBoxes/store', () => ({ cloudBoxEntryOfMachine: () => null, homeMachineOf: () => null }));
mock.module('../../cloudBoxes/types', () => ({ isCloudBoxMachineId: () => false, isReachable: () => true }));
mock.module('../../demo/identity', () => ({ isDemoMachine: () => false }));
mock.module('./serverEndpoint', () => ({
  ENDPOINT_TIMEOUT_MS: 20000,
  forgetCachedServerEndpoint() {},
  GXSERVER_FORWARD_HOST: '',
  noteServerEndpointIdentity() {},
  probeServerHealth() {},
  readServerEndpoint() {},
  tryFastPathServerEndpoint: () => handshake.promise,
}));

const { chatMachineLink, onChatLinkStuck } = await import('./machine-link');
const { withCommandChannel, commandsWaiting } = await import('../../remote/channelBudget');
const { installStallWatch } = await import('../../remote/stallWatch');
const { noteLinkProgress } = await import('../../remote/linkActivity');
const original = globalThis.WebSocket;
const flush = globalThis.setImmediate;
const sockets = [];
let stop;
afterEach(() => {
  stop?.();
  globalThis.WebSocket = original;
  sockets.length = 0;
  jest.useRealTimers();
});
async function advance(ms) {
  jest.advanceTimersByTime(ms);
  await new Promise(flush);
}

async function resume(id, connected = true) {
  jest.useFakeTimers();
  handshake = Promise.withResolvers();
  globalThis.WebSocket = class {
    constructor() {
      sockets.push(this);
    }
    send() {}
    close() {}
  };
  const replacements = [];
  stop = onChatLinkStuck((machine) => replacements.push(machine));
  const link = chatMachineLink({ id, transport: 'tailcat' });
  link.watchSilence(() => {});
  link.follow('project', 'session', 10, () => {});
  const change = events.at(-1);
  app.currentState = 'background';
  change(app.currentState);
  await advance(69000);
  app.currentState = 'active';
  change(app.currentState);
  await advance(5000);
  if (connected) for (const emit of connections) emit({ machineId: id, state: 'connected' });
  return { replacements, link };
}

test('a fresh link gets its handshake even when the dial used five seconds', async () => {
  const { replacements, link } = await resume('slow');
  await advance(12000);
  handshake.resolve({ capabilities: [], port: 1234 });
  await advance(0);
  sockets[0].onopen();
  expect(link.silentSince()).toBeNull();
  expect(replacements).toEqual([]);
});

test('a silent fresh link still escalates, even with a hung handshake', async () => {
  const { replacements } = await resume('dead');
  await advance(21000);
  expect(replacements).toEqual(['dead']);
});

test('a slow first list and another read can finish before the stall watch replaces the link', async () => {
  const id = 'large';
  const { replacements } = await resume(id);
  installStallWatch({
    mayRecover: () => true,
    plainShells: () => 0,
    check: async () => {
      await new Promise((resolve) => setTimeout(resolve, 8000));
      return 'stalled';
    },
    replace: async () => {
      replacements.push('stall');
    },
  });
  const list = Promise.withResolvers();
  const reads = [withCommandChannel(id, 20000, () => list.promise), withCommandChannel(id, 20000, () => list.promise)];
  await advance(1000);
  reads.push(withCommandChannel(id, 20000, async () => 'other'));
  reads.push(
    withCommandChannel(
      id,
      20000,
      async () => {
        handshake.resolve({ capabilities: [], port: 1234 });
        return 'endpoint';
      },
      'handshake',
    ),
  );
  await advance(7000);
  expect(commandsWaiting(id)).toBe(2);
  await advance(8100);
  list.resolve('x'.repeat(418 * 1024));
  const [summary] = await Promise.all(reads);
  expect(summary.length).toBe(418 * 1024);
  await advance(0);
  sockets[0].onopen();
  await advance(10000);
  expect(replacements).toEqual([]);
});

test('the next free command slot goes to endpoint discovery ahead of queued reads', async () => {
  jest.useFakeTimers();
  const order = [];
  const held = Promise.withResolvers();
  const run = (name) =>
    withCommandChannel(
      'queue',
      20000,
      async () => {
        order.push(name);
        if (name === 'busy') await held.promise;
      },
      name === 'endpoint' ? 'handshake' : 'normal',
    );
  const reads = [run('busy'), run('busy')];
  await advance(1000);
  reads.push(run('list'), run('endpoint'));
  held.resolve();
  await Promise.all(reads);
  expect(order).toEqual(['busy', 'busy', 'endpoint', 'list']);
});

test('an answering connection keeps the list and retries just the unopened socket', async () => {
  const { replacements } = await resume('alive');
  handshake.resolve({ capabilities: [], port: 1234 });
  await advance(0);
  await advance(9000);
  noteLinkProgress('alive');
  await advance(11500);
  expect(replacements).toEqual([]);
  expect(sockets.length).toBe(2);
});

test('no new connection still triggers the original foreground recovery at 15 seconds', async () => {
  const { replacements } = await resume('offline', false);
  await advance(9999);
  expect(replacements).toEqual([]);
  await advance(1);
  expect(replacements).toEqual(['offline']);
});

test('a confirmed outage during the first list read still replaces the connection immediately', async () => {
  const id = 'lost';
  const { replacements } = await resume(id);
  installStallWatch({
    mayRecover: () => true,
    plainShells: () => 0,
    check: async () => 'lost',
    replace: async () => {
      replacements.push('closed');
    },
  });
  const list = Promise.withResolvers();
  const read = withCommandChannel(id, 20000, () => list.promise);
  await advance(8000);
  expect(replacements).toEqual(['closed']);
  list.resolve();
  await read;
});
