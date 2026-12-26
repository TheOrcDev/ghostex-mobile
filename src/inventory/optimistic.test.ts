/** Run with `bun test src/inventory/optimistic.test.ts`: what a tap shows, and what a refusal brings back. */

import type { GhostexMobileSummary } from '../contract/mobileSummary';
import {
  applyOptimisticMutations,
  reconcileOptimisticMutations,
  type OptimisticInventoryChange,
  type PendingInventoryMutation,
} from './optimistic';

declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => { toBe(value: unknown): void; toEqual(value: unknown): void };

const WAKE = '2026-12-25T09:00:00.000Z';

/** Two projects with a chat each. */
function list(patch: { name?: string; snoozedUntil?: string } = {}): GhostexMobileSummary {
  const name = patch.name ?? 'Site';
  return {
    projects: [
      { projectId: 'P1', name },
      { projectId: 'P2', name: 'Shop' },
    ],
    sessions: [
      { sessionId: 'G1', projectId: 'P1', projectName: name, snoozedUntil: patch.snoozedUntil },
      { sessionId: 'G2', projectId: 'P2', projectName: 'Shop' },
    ],
  } as unknown as GhostexMobileSummary;
}

function pending(change: OptimisticInventoryChange, phase: 'inFlight' | 'committed'): PendingInventoryMutation {
  const confirmAfterRevision = phase === 'committed' ? 1 : null;
  return { id: 'm1', change, phase, confirmAfterRevision, confirmationMisses: 0 };
}

const names = (summary: GhostexMobileSummary) => [
  summary.projects.map((project) => project.name),
  summary.sessions.map((session) => session.projectName),
];

test('a new project name shows on the tap, stays over an older list and is gone when refused', () => {
  const rename = pending({ kind: 'projectRename', projectId: 'P1', name: 'Website' }, 'inFlight');
  const shown = [['Website', 'Shop'], ['Website', 'Shop']];
  expect(names(applyOptimisticMutations(list(), [rename]))).toEqual(shown);
  expect(names(reconcileOptimisticMutations(list(), [rename], 5).summary)).toEqual(shown);
  // Refused: the change is dropped, and the computer's own name is back.
  expect(names(applyOptimisticMutations(list(), []))).toEqual([['Site', 'Shop'], ['Site', 'Shop']]);
  // Saved: the computer says it itself.
  const saved = pending(rename.change, 'committed');
  expect(reconcileOptimisticMutations(list({ name: 'Website' }), [saved], 1).pending).toEqual([]);
});

test('a closed project leaves with its chats and both are back when refused', () => {
  const hide = pending({ kind: 'projectHide', projectId: 'P1' }, 'inFlight');
  expect(names(applyOptimisticMutations(list(), [hide]))).toEqual([['Shop'], ['Shop']]);
  expect(names(applyOptimisticMutations(list(), []))).toEqual([['Site', 'Shop'], ['Site', 'Shop']]);
});

test('a snooze shows on the tap and ends when the computer names the same moment', () => {
  const patch = { snoozedUntil: WAKE };
  const snooze: OptimisticInventoryChange = { kind: 'sessionPatch', sessionId: 'G1', patch, confirmPatch: patch };
  const wakeOf = (summary: GhostexMobileSummary) => summary.sessions[0].snoozedUntil;
  expect(wakeOf(applyOptimisticMutations(list(), [pending(snooze, 'inFlight')]))).toBe(WAKE);
  expect(wakeOf(applyOptimisticMutations(list(), []))).toBe(undefined);
  const same = list({ snoozedUntil: '2026-12-25T09:00:00Z' });
  expect(reconcileOptimisticMutations(same, [pending(snooze, 'committed')], 1).pending).toEqual([]);
});

test('an unsnooze shows on the tap', () => {
  const patch = { snoozedUntil: undefined };
  const wake: OptimisticInventoryChange = { kind: 'sessionPatch', sessionId: 'G1', patch, confirmPatch: patch };
  const shown = applyOptimisticMutations(list({ snoozedUntil: WAKE }), [pending(wake, 'inFlight')]);
  expect(shown.sessions[0].snoozedUntil).toBe(undefined);
});
