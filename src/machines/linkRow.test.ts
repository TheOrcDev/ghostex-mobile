/** Run with `bun test src/machines/linkRow.test.ts`: what a row of "Connect to another computer" says and offers. */

import { linkRow } from './linkRow';
import type { LinkIdentity } from './linkRun';
import type { LinkRun } from './linkRuns';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void; toEqual(value: unknown): void; toContain(value: unknown): void };

const machine = { id: 'a', name: 'Studio' };
const other = { id: 'b', name: 'Laptop' };
const who = (serverId: string, name: string, saved: string[] | null = []): LinkIdentity => ({ serverId, name, saved });

function row(state: LinkRun['state'] | null, made: LinkRun['made'] = [], identities: Record<string, LinkIdentity | null> = {}) {
  const run = state === null ? undefined : ({ first: machine, second: other, direction: 'both', made, state } as unknown as LinkRun);
  return linkRow({ machine, other, run, identities, double: null, both: true });
}

test('waiting says where the approval is', () => {
  const at = (step: 'approving' | 'waitingThere') =>
    row({ kind: 'running', progress: { added: 'Laptop', to: 'Studio', step } }).text;
  expect(at('approving')).toContain('from this phone');
  expect(at('waitingThere')).toContain('on Laptop');
});

test('every end but the same computer offers Try again', () => {
  for (const ending of ['declined', 'timedOut', 'unreachable', 'stopped', 'refused'] as const) {
    const shown = row({ kind: 'failed', ending, message: 'Why.' });
    expect(shown.running).toBe(false);
    expect(shown.action).toEqual({ label: 'Try again', direction: 'both' });
  }
  expect(row({ kind: 'failed', ending: 'sameComputer', message: 'Why.' }).action).toBe(null);
});

test('half done says so, finishes only the missing direction and can be undone', () => {
  const made = [{ added: 'b', to: 'a', deviceId: 'dev' }];
  const shown = row({ kind: 'failed', ending: 'unreachable', message: 'Why.' }, made);
  expect(shown.text).toContain('Studio can open Laptop, but not the other way round.');
  expect(shown.action?.direction).toBe('return');
  expect(shown.canUndo).toBe(true);
});

test('a direction made earlier shows without a run', () => {
  const shown = row(null, [], { a: who('S1', 'Studio', ['S2']), b: who('S2', 'Laptop') });
  expect(shown.action).toEqual({ label: 'Let Laptop open Studio too', direction: 'return' });
  expect(shown.canUndo).toBe(false);
  expect(row(null, [], { a: who('S1', 'Studio', ['S2']), b: who('S2', 'Laptop', ['S1']) }).action).toBe(null);
});

test('a computer is never offered itself', () => {
  const shown = row(null, [], { a: who('S1', 'Studio'), b: who('S1', 'Studio') });
  expect(shown.action).toBe(null);
  expect(shown.text).toContain('is Studio itself');
});

test('computers on an older Ghostex keep the plain button and Add return only', () => {
  const shown = row(null, [], { a: who('S1', 'Studio', null), b: who('S2', 'Laptop', null) });
  expect(shown.action).toEqual({ label: 'Connect both ways', direction: 'both' });
  expect(shown.returnOnly).toBe(true);
});
