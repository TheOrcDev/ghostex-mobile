/** Run with `bun test src/machines/linkRun.test.ts`: how connecting two computers from the phone ends. */

import type { ApprovalRequest } from '../security/approvalPayload';
import {
  LinkError,
  NoAnswer,
  NotConfirmedHere,
  runLink,
  type LinkDirection,
  type LinkIo,
  type LinkLimits,
  type LinkProgress,
  type PairingAnswer,
} from './linkRun';

declare const test: (name: string, body: () => Promise<void>) => void;
declare const expect: (value: unknown) => {
  toBe(value: unknown): void;
  toEqual(value: unknown): void;
  toContain(value: unknown): void;
};

type Computer = { name: string };
const A: Computer = { name: 'A' };
const B: Computer = { name: 'B' };

const LIMITS: LinkLimits = {
  identify: 40,
  code: 120,
  start: 120,
  request: 100,
  approve: 80,
  status: 60,
  finish: 150,
  reach: 40,
  cleanUp: 40,
  checkAfter: 10,
  settle: 2,
  poll: 1,
};

const never = <T>() => new Promise<T>(() => undefined);
const APPROVED: PairingAnswer = { status: 'approved', machineAdded: true, sshKeyInstalled: true, deviceId: 'dev' };
const answer = (status: string): PairingAnswer => ({ ...APPROVED, status, machineAdded: false });

/** Two computers where everything works, with what was called in `calls`. */
function computers(changes: Partial<LinkIo<Computer>> = {}): { io: LinkIo<Computer>; calls: string[] } {
  const calls: string[] = [];
  let asked = 0;
  const io: LinkIo<Computer> = {
    identify: async (computer) => ({ serverId: `S-${computer.name}`, name: computer.name, saved: [] }),
    code: async (host) => ({ from: host.name }),
    start: async (joiner, code) => {
      calls.push(`${joiner.name} asks ${String(code.from)}`);
      return `p${++asked}`;
    },
    request: async (_host, pendingId) => ({ id: `apr_${pendingId}`, target: pendingId }) as unknown as ApprovalRequest,
    approve: async (host) => void calls.push(`approved on ${host.name}`),
    deny: async (host) => void calls.push(`denied on ${host.name}`),
    status: async () => APPROVED,
    cancel: async (joiner) => void calls.push(`cancelled on ${joiner.name}`),
    reach: async () => false,
    ...changes,
  };
  return { io, calls };
}

async function run(io: LinkIo<Computer>, direction: LinkDirection = 'both', signal?: AbortSignal) {
  const steps: LinkProgress[] = [];
  const added: string[] = [];
  const end = await runLink(
    io,
    A,
    B,
    { direction, ...(signal ? { signal } : {}), onProgress: (step) => steps.push(step), onAdded: (name) => added.push(name) },
    LIMITS,
  ).then(
    () => 'connected',
    (error: unknown) => {
      if (error instanceof LinkError) return error;
      throw error;
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 5));
  return {
    ending: end instanceof LinkError ? end.ending : end,
    message: end instanceof LinkError ? end.message : '',
    steps,
    added,
  };
}

test('approved: both directions are made, the opened computer first', async () => {
  const { io, calls } = computers();
  const { ending, added } = await run(io);
  expect(ending).toBe('connected');
  expect(added).toEqual(['B', 'A']);
  expect(calls).toEqual(['A asks B', 'approved on B', 'B asks A', 'approved on A']);
});

test('the connection cut by the first approval is made again and the return goes through', async () => {
  // 25 December: B lets A in, restarts what the phone connects through, and the return ask to B hangs.
  let dead = false;
  const good = computers();
  const { io, calls } = computers({
    approve: async (host) => {
      calls.push(`approved on ${host.name}`);
      if (host === B) dead = true;
    },
    start: (joiner, code) => (joiner === B && dead ? never() : good.io.start(joiner, code)),
    reach: async (computer) => {
      if (computer !== B || !dead) return false;
      dead = false;
      return true;
    },
  });
  const { ending, added, steps } = await run(io);
  expect(ending).toBe('connected');
  expect(added).toEqual(['B', 'A']);
  expect(steps.map((step) => step.step)).toContain('reaching');
});

test('a connection that dies under an ask is replaced, and the ask is sent again with a new code', async () => {
  let codes = 0;
  let asks = 0;
  const { io } = computers({
    code: async () => ({ number: ++codes }),
    start: () => (++asks === 1 ? never() : Promise.resolve('p')),
    reach: async () => asks === 1,
  });
  const { ending } = await run(io, 'one');
  expect(ending).toBe('connected');
  expect([codes, asks]).toEqual([2, 2]);
});

test('declined on the computer', async () => {
  const { io, calls } = computers({
    approve: async () => {
      throw new Error('This request was already answered.');
    },
    status: async () => answer('denied'),
  });
  const { ending, message, added } = await run(io);
  expect(ending).toBe('declined');
  expect(message).toBe('B said no to A.');
  expect(added).toEqual([]);
  expect(calls).toContain('cancelled on A');
});

test('declined at the fingerprint: the request is taken off the computer', async () => {
  const { io, calls } = computers({
    approve: async () => {
      throw new NotConfirmedHere('cancelled');
    },
  });
  const { ending } = await run(io);
  expect(ending).toBe('declined');
  expect(calls).toContain('denied on B');
  expect(calls).toContain('cancelled on A');
});

test('timed out: nobody approves', async () => {
  const { io, calls } = computers({ approve: () => never() });
  const { ending, message } = await run(io);
  expect(ending).toBe('timedOut');
  expect(message).toContain('on this phone in time');
  expect(calls).toContain('denied on B');
});

test('timed out: the request runs out on the computer, or never gets there', async () => {
  expect((await run(computers({ status: async () => answer('expired') }).io)).ending).toBe('timedOut');
  expect((await run(computers({ request: async () => undefined, status: async () => answer('pending') }).io)).ending).toBe(
    'timedOut',
  );
});

test('timed out: a connected computer that never answers is asked once, not again and again', async () => {
  let asks = 0;
  const { io } = computers({
    start: () => {
      asks += 1;
      return never();
    },
  });
  const { ending, message } = await run(io);
  expect(ending).toBe('timedOut');
  expect(message).toBe("A didn't answer in time. Try again.");
  expect(asks).toBe(1);
});

test('offline: a computer that is off ends as not reachable, whatever hangs', async () => {
  const off: Partial<LinkIo<Computer>>[] = [
    { identify: () => never(), code: () => never(), reach: () => never() },
    { start: () => never(), reach: () => never() },
    { start: () => Promise.reject(new NoAnswer()), reach: () => Promise.reject(new Error('no route')) },
    { status: () => never(), reach: () => never() },
    { status: async () => answer('unreachable') },
  ];
  for (const changes of off) expect((await run(computers(changes).io)).ending).toBe('unreachable');
});

test('half done: the first direction is kept when the return fails', async () => {
  const { io } = computers({
    start: async (joiner) => {
      if (joiner === B) throw new NoAnswer();
      return 'p';
    },
  });
  const { ending, added, message } = await run(io);
  expect(ending).toBe('unreachable');
  expect(added).toEqual(['B']);
  expect(message).toContain("can't reach B");
});

test('return only never makes the direction that works', async () => {
  const { io, calls } = computers();
  expect((await run(io, 'return')).added).toEqual(['A']);
  expect(calls).toEqual(['B asks A', 'approved on A']);
});

test('the same computer twice is refused before anything is asked', async () => {
  const { io, calls } = computers({ identify: async () => ({ serverId: 'S01', name: 'Mac', saved: [] }) });
  expect((await run(io)).ending).toBe('sameComputer');
  expect(calls).toEqual([]);
});

test('two computers that drew the same short id are not the same computer', async () => {
  const { io } = computers({ identify: async (computer) => ({ serverId: 'S01', name: computer.name, saved: [] }) });
  expect((await run(io)).ending).toBe('connected');
});

test('Stop ends a wait at once and leaves no request behind', async () => {
  const stop = new AbortController();
  const { io, calls } = computers({ approve: () => never() });
  setTimeout(() => stop.abort(), 10);
  expect((await run(io, 'both', stop.signal)).ending).toBe('stopped');
  expect(calls).toContain('denied on B');
});

test('an approved answer lost on the way still counts once the computer has saved the other', async () => {
  let looks = 0;
  const { io } = computers({
    identify: async (computer) => ({
      serverId: `S-${computer.name}`,
      name: computer.name,
      saved: computer === A && ++looks > 1 ? ['S-B'] : [],
    }),
    status: async () => answer('expired'),
  });
  expect((await run(io, 'one')).ending).toBe('connected');
});
