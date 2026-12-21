/**
 * Structural sharing for mobile summaries (`keepUnchanged`): keeps unchanged session and project
 * object identities across inventory refreshes and returns `previous` itself when nothing changed,
 * using zero-allocation deep equality instead of `JSON.stringify` on every record.
 *
 * Kept free of React Native and stores so it is directly testable and benchmarkable under `bun`.
 */

import type { GhostexMobileSummary } from '../contract/mobileSummary';

/**
 * Deep value equality matching `JSON.stringify` semantics for plain JSON-like values:
 * - Fast O(1) pointer short-circuit on `a === b`.
 * - Short-circuits on the first differing element or property with zero string allocations.
 * - Treats omitted object keys and `undefined`-valued keys identically, as `JSON.stringify` does.
 */
export function jsonValuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return false;
  if (aIsArray) {
    const left = a as readonly unknown[];
    const right = b as readonly unknown[];
    if (left.length !== right.length) return false;
    for (let i = 0; i < left.length; i += 1) {
      if (!jsonValuesEqual(left[i], right[i])) return false;
    }
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  let leftDefined = 0;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i]!;
    const leftVal = left[key];
    if (leftVal === undefined) continue;
    leftDefined += 1;
    if (!jsonValuesEqual(leftVal, right[key])) return false;
  }
  const rightKeys = Object.keys(right);
  let rightDefined = 0;
  for (let i = 0; i < rightKeys.length; i += 1) {
    if (right[rightKeys[i]!] !== undefined) rightDefined += 1;
  }
  return leftDefined === rightDefined;
}

function sameSummaryMetadata(previous: GhostexMobileSummary, next: GhostexMobileSummary): boolean {
  const prevRec = previous as unknown as Record<string, unknown>;
  const nextRec = next as unknown as Record<string, unknown>;
  const prevKeys = Object.keys(prevRec);
  let prevDefined = 0;
  for (let i = 0; i < prevKeys.length; i += 1) {
    const key = prevKeys[i]!;
    if (key === 'sessions' || key === 'projects') continue;
    const prevVal = prevRec[key];
    if (prevVal === undefined) continue;
    prevDefined += 1;
    if (!jsonValuesEqual(prevVal, nextRec[key])) return false;
  }
  const nextKeys = Object.keys(nextRec);
  let nextDefined = 0;
  for (let i = 0; i < nextKeys.length; i += 1) {
    const key = nextKeys[i]!;
    if (key === 'sessions' || key === 'projects') continue;
    if (nextRec[key] !== undefined) nextDefined += 1;
  }
  return prevDefined === nextDefined;
}

/**
 * `next`, a computer's newly rendered list, with every session and project that is the same as in `previous` (the list
 * the store holds now) kept as the object held before, and `previous` itself when nothing at all changed. A read, a
 * pushed change or a re-laid list rebuilds every record from scratch; without this, a screen that shows one session
 * (the terminal screen, its chat's links) re-renders for any change to any other session, and for none at all.
 */
export function keepUnchanged(
  previous: GhostexMobileSummary | null | undefined,
  next: GhostexMobileSummary,
): GhostexMobileSummary {
  if (previous === null || previous === undefined || previous === next) return next;
  const reuse = <T>(before: readonly T[], after: T[], key: (item: T) => string): { items: T[]; all: boolean } => {
    const held = new Map<string, T>();
    for (let i = 0; i < before.length; i += 1) {
      const item = before[i]!;
      held.set(key(item), item);
    }
    let all = before.length === after.length;
    const items = new Array<T>(after.length);
    for (let index = 0; index < after.length; index += 1) {
      const item = after[index]!;
      const old = held.get(key(item));
      if (old !== undefined && jsonValuesEqual(old, item)) {
        if (before[index] !== old) all = false;
        items[index] = old;
      } else {
        all = false;
        items[index] = item;
      }
    }
    return { items, all };
  };
  const sessions = reuse(
    previous.sessions,
    next.sessions,
    (session) => session.globalRef || `${session.projectId}:${session.sessionId}`,
  );
  const projects = reuse(previous.projects, next.projects, (project) => project.projectId);
  if (sessions.all && projects.all && sameSummaryMetadata(previous, next)) return previous;
  return { ...next, sessions: sessions.items, projects: projects.items };
}
