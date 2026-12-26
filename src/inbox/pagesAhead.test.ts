/**
 * Run with `bun test src/inbox/pagesAhead.test.ts`: verifies the bounded Catch-up Live page pool
 * (`pagesAhead.ts`) and hidden-page sleep guard (`pageSheetScript.ts`), including memory-warning
 * idempotency, `<End>` unmount cleanup, active-slot invalidation preservation, and focus/fetch guards.
 */

import vm from 'node:vm';

import { pageSleepGuardScript, setWaitingScript } from '../chat/native/cards/pageSheetScript';
import { joinedInbox, parseInbox, type Answered, type InboxList } from './list';
import {
  EMPTY_POOL,
  GIVEN_UP_MS,
  MAX_MOUNTED,
  MEMORY_COOLDOWN_MS,
  SLOW_MS,
  dropHiddenSlots,
  invalidatePreparedPage,
  markSlotFailed,
  markSlotReady,
  pageInvalidationRevision,
  reconcilePool,
  type PoolState,
  type ReconcileInput,
} from './pagesAhead';
import { InboxRun } from './run';

type Matchers = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeGreaterThan(expected: number): void;
  toBeLessThanOrEqual(expected: number): void;
  toContain(expected: unknown): void;
};
declare const describe: (name: string, body: () => void) => void;
declare const test: (name: string, body: () => void) => void;
declare const expect: (value: unknown) => Matchers;

const NONE: Answered = { gone: {}, notSent: {} };
const hexId = (n: number): string => n.toString(16).padStart(32, '0');

const pageRow = (id: string, num: number, sessionId = 'G1') => ({
  id,
  sessionId,
  kind: 'page',
  title: `Page ${id}`,
  unread: true,
  offer: `offer-${id}`,
  page: { pageId: hexId(num), url: `http://127.0.0.1:58744/visual/${hexId(num)}` },
  answers: null,
});

const cardRow = (id: string, sessionId = 'G1') => ({
  id,
  sessionId,
  kind: 'todo',
  title: `Card ${id}`,
  unread: true,
  offer: `offer-${id}`,
  answers: [{ label: 'Yes', command: {} }],
});

function buildInbox(rows: unknown[], machineId = 'm1'): InboxList {
  const project = { projectId: 'P1', name: 'Shop', unread: rows.length, pings: rows, finished: [], snoozed: [] };
  const projects = parseInbox(machineId, { projects: [project] });
  return joinedInbox([{ machineId, name: 'Computer', online: true, projects, order: ['P1'] }], NONE);
}

function stepPool(
  state: PoolState,
  run: InboxRun,
  now: number,
  overrides: Partial<ReconcileInput> = {},
): PoolState {
  return reconcilePool({
    state,
    run,
    light: false,
    broadcast: false,
    settledLayoutKey: '390:P',
    currentLayoutKey: '390:P',
    activeSettled: true,
    canPreload: true,
    pickedFromList: false,
    reducedMotion: false,
    canPrefetchMachine: () => true,
    revisionOf: pageInvalidationRevision,
    now,
    ...overrides,
  });
}

describe('pagesAhead pool', () => {
  test('returns referentially identical state across renders while memoryPaused', () => {
    const list = buildInbox([pageRow('p1', 1), pageRow('p2', 2), pageRow('p3', 3)]);
    const run = InboxRun.over(list);
    run.begin(null);

    let pool = stepPool(EMPTY_POOL, run, 1_000);
    pool = markSlotReady(pool, pool.slots[0]!.slotKey);
    pool = stepPool(pool, run, 1_500);
    expect(pool.slots.length).toBe(2);

    // OS memory warning drops hidden slots immediately and starts cooldown.
    const warnedAt = 2_000;
    const dropped = dropHiddenSlots(pool, warnedAt);
    expect(dropped.slots.length).toBe(1);

    // First reconcile settles under memoryPaused; every subsequent render within cooldown MUST
    // return the exact same object reference so `useLayoutEffect` never loops.
    const paused1 = stepPool(dropped, run, warnedAt + 10);
    const paused2 = stepPool(paused1, run, warnedAt + 20);
    const paused3 = stepPool(paused2, run, warnedAt + 500);
    expect(paused2).toBe(paused1);
    expect(paused3).toBe(paused1);
    expect(paused1.slots.length).toBe(1);
    expect(paused1.slots[0]?.role).toBe('active');

    // Once MEMORY_COOLDOWN_MS elapses, background preloading resumes.
    const resumed = stepPool(paused3, run, warnedAt + MEMORY_COOLDOWN_MS + 1);
    expect(resumed.slots.length).toBe(2);
    expect(resumed.slots.some((s) => s.role === 'next')).toBe(true);
  });

  test('clears all slots at <End> so Undo never promotes an unmounted page with preloaded: true', () => {
    const list = buildInbox([pageRow('p1', 10), pageRow('p2', 11)]);
    const run = InboxRun.over(list);
    run.begin(null);

    let pool = stepPool(EMPTY_POOL, run, 1_000);
    pool = markSlotReady(pool, pool.slots[0]!.slotKey);
    pool = stepPool(pool, run, 1_300);
    pool = markSlotReady(pool, pool.slots.find((s) => s.role === 'next')!.slotKey);

    // Step to p2 (promoted with preloaded: true).
    run.take('later', 'Later', null);
    pool = stepPool(pool, run, 2_000);
    expect(pool.slots.find((s) => s.role === 'active')?.preloaded).toBe(true);
    expect(pool.slots.find((s) => s.role === 'last')?.page.pageId).toBe(hexId(10));

    // Step past the final item -> Catch-up enters `end` and InboxCatchUpScreen unmounts the deck.
    run.take('later', 'Later', null);
    expect(run.phase).toBe('end');
    const atEnd1 = stepPool(pool, run, 3_000);
    expect(atEnd1.slots.length).toBe(0);
    // Idempotent while staying on `<End>`.
    expect(stepPool(atEnd1, run, 3_500)).toBe(atEnd1);

    // Tapping Undo from `<End>` returns to p2 as a cold load (`preloaded: false`).
    run.undo();
    expect(run.phase).toBe('item');
    const afterUndo = stepPool(atEnd1, run, 4_000);
    expect(afterUndo.slots.length).toBe(1);
    expect(afterUndo.slots[0]?.role).toBe('active');
    expect(afterUndo.slots[0]?.page.pageId).toBe(hexId(11));
    expect(afterUndo.slots[0]?.preloaded).toBe(false);
  });

  test('invalidation keeps active slot mounted in place, evicts hidden copies, and drops parked last on leave', () => {
    const list = buildInbox([pageRow('p1', 20), pageRow('p2', 21), pageRow('p3', 22)]);
    const run = InboxRun.over(list);
    run.begin(null);

    let pool = stepPool(EMPTY_POOL, run, 1_000);
    const activeSlotBefore = pool.slots[0]!;
    pool = markSlotReady(pool, activeSlotBefore.slotKey);
    pool = stepPool(pool, run, 1_500);
    const nextSlotBefore = pool.slots.find((s) => s.role === 'next')!;
    pool = markSlotReady(pool, nextSlotBefore.slotKey);

    // Invalidating the active page (e.g. Take back / Put back from its ⋯ menu) must NOT change its
    // slotKey or unmount it while the user stays on it.
    invalidatePreparedPage('m1', hexId(20));
    pool = stepPool(pool, run, 2_000);
    const activeSlotAfter = pool.slots.find((s) => s.role === 'active')!;
    expect(activeSlotAfter.slotKey).toBe(activeSlotBefore.slotKey);

    // Invalidating a hidden preloaded page evicts its stale slot immediately; once the other opening
    // slot settles, the invalidated page mounts again under a fresh slotKey.
    invalidatePreparedPage('m1', hexId(21));
    pool = stepPool(pool, run, 2_100);
    expect(pool.slots.some((s) => s.slotKey === nextSlotBefore.slotKey)).toBe(false);
    const otherNext = pool.slots.find((s) => s.role === 'next');
    if (otherNext !== undefined) pool = markSlotReady(pool, otherNext.slotKey);
    pool = stepPool(pool, run, 2_200);
    const reloadedNext = pool.slots.find((s) => s.role === 'next' && s.page.pageId === hexId(21))!;
    expect(reloadedNext.page.pageId).toBe(hexId(21));
    expect(reloadedNext.ready).toBe(false);
    expect(reloadedNext.slotKey === nextSlotBefore.slotKey).toBe(false);

    // Leaving the invalidated active page must NOT keep it in `last` (stale HTML).
    run.take('later', 'Later', null);
    pool = stepPool(pool, run, 2_500);
    expect(pool.slots.some((s) => s.role === 'last')).toBe(false);
  });

  test('bounds mounted WebViews to MAX_MOUNTED, skips failed/timed-out pages, and preserves child order', () => {
    const list = buildInbox([pageRow('p1', 30), pageRow('p2', 31), pageRow('p3', 32), pageRow('p4', 33), cardRow('c5')]);
    const run = InboxRun.over(list);
    run.begin(null);

    // First page active, then open p2, then open p3 after p2 settles (capped at MAX_MOUNTED = 3).
    let pool = stepPool(EMPTY_POOL, run, 1_000);
    pool = markSlotReady(pool, pool.slots[0]!.slotKey);
    pool = stepPool(pool, run, 1_300);
    const p2Key = pool.slots.find((s) => s.page.pageId === hexId(31))!.slotKey;

    // Mark p2 failed: evicted and p3 opens next without blocking.
    pool = markSlotFailed(pool, p2Key, 1_500);
    pool = stepPool(pool, run, 1_600);
    expect(pool.slots.some((s) => s.page.pageId === hexId(31))).toBe(false);
    expect(pool.slots.some((s) => s.page.pageId === hexId(32))).toBe(true);

    // Slow p3 (> SLOW_MS) lets p4 open, staying <= MAX_MOUNTED.
    pool = stepPool(pool, run, 1_600 + SLOW_MS + 10);
    expect(pool.slots.length).toBeLessThanOrEqual(MAX_MOUNTED);
    expect(pool.slots.some((s) => s.page.pageId === hexId(33))).toBe(true);

    // Timed-out p3 (>= GIVEN_UP_MS) is dropped; p4 stays at its existing index when promoted.
    const p4Slot = pool.slots.find((s) => s.page.pageId === hexId(33))!;
    pool = markSlotReady(pool, p4Slot.slotKey);
    pool = stepPool(pool, run, 1_600 + GIVEN_UP_MS + 10);
    expect(pool.slots.some((s) => s.page.pageId === hexId(32))).toBe(false);

    // Child order of surviving slots stays stable across step transitions.
    const beforeKeys = pool.slots.map((s) => s.slotKey);
    run.take('later', 'Later', null); // p1 -> p2 (p2 failed earlier -> cold)
    pool = stepPool(pool, run, 1_600 + GIVEN_UP_MS + 50);
    const surviving = pool.slots.map((s) => s.slotKey).filter((k) => beforeKeys.includes(k));
    const expectedOrder = beforeKeys.filter((k) => surviving.includes(k));
    expect(surviving).toEqual(expectedOrder);
  });
});

describe('pageSleepGuardScript hardening', () => {
  function createMockWindow(initialWaiting: boolean) {
    const posted: unknown[] = [];
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const fetchCalls: string[] = [];
    let focusCalls = 0;
    let blurCalls = 0;
    let speechSpeakCalls = 0;
    let speechCancelCalls = 0;
    let speechPauseCalls = 0;

    class MockHTMLElement {
      focus() {
        focusCalls += 1;
      }
      blur() {
        blurCalls += 1;
      }
    }
    const activeEl = new MockHTMLElement();

    const docEl = {
      attrs: new Set<string>(),
      setAttribute(name: string) {
        this.attrs.add(name);
      },
      removeAttribute(name: string) {
        this.attrs.delete(name);
      },
      appendChild() {},
    };
    const doc = {
      readyState: 'complete',
      documentElement: docEl,
      head: docEl,
      activeElement: activeEl,
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      querySelectorAll: () => [],
      getAnimations: () => [],
      addEventListener(type: string, fn: (e: unknown) => void) {
        listeners.set(type, [...(listeners.get(type) ?? []), fn]);
      },
      dispatchEvent() {},
    };

    const sandbox: Record<string, unknown> = {
      URL,
      Document: { prototype: {} },
      HTMLElement: MockHTMLElement,
      HTMLMediaElement: class {},
      Event: class {
        constructor(public type: string) {}
      },
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      document: doc,
      addEventListener(type: string, fn: (e: unknown) => void) {
        listeners.set(`window:${type}`, [...(listeners.get(`window:${type}`) ?? []), fn]);
      },
      navigator: {
        sendBeacon: () => true,
      },
      speechSynthesis: {
        speak() {
          speechSpeakCalls += 1;
        },
        cancel() {
          speechCancelCalls += 1;
        },
        pause() {
          speechPauseCalls += 1;
        },
      },
      requestAnimationFrame: (cb: () => void) => {
        cb();
        return 1;
      },
      cancelAnimationFrame: () => {},
      fetch: (input: unknown) => {
        const href =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : String((input as { url?: string })?.url ?? '');
        fetchCalls.push(href);
        return Promise.resolve({ ok: true, status: 200 });
      },
      ReactNativeWebView: {
        postMessage(raw: string) {
          posted.push(JSON.parse(raw));
        },
      },
    };
    sandbox.window = sandbox;
    sandbox.top = sandbox;
    const ctx = vm.createContext(sandbox);
    vm.runInContext(pageSleepGuardScript(initialWaiting), ctx);
    return {
      ctx,
      sandbox,
      MockHTMLElement,
      posted,
      listeners,
      fetchCalls,
      stats: () => ({ focusCalls, blurCalls, speechSpeakCalls, speechCancelCalls, speechPauseCalls }),
    };
  }

  test('blocks focus, speechSynthesis, and URL-object mutation fetches including /notice while waiting', async () => {
    const env = createMockWindow(true);
    // Initial parkExisting blurs activeElement and cancels/pauses speechSynthesis.
    expect(env.stats().blurCalls).toBe(1);
    expect(env.stats().speechCancelCalls).toBe(1);
    expect(env.stats().speechPauseCalls).toBe(1);

    // Focus calls and focusin events are blocked/blurred while waiting.
    const input = new env.MockHTMLElement();
    input.focus();
    expect(env.stats().focusCalls).toBe(0);
    for (const fn of env.listeners.get('focusin') ?? []) fn({ target: input });
    expect(env.stats().blurCalls).toBe(2);

    // speechSynthesis.speak is suppressed while waiting.
    (env.sandbox.speechSynthesis as { speak: (u: unknown) => void }).speak({});
    expect(env.stats().speechSpeakCalls).toBe(0);

    // URL object fetches to /answers and /notice are blocked while waiting (GET allowed).
    const pageId = hexId(99);
    const fetchFn = env.sandbox.fetch as (input: unknown, init?: { method?: string }) => Promise<unknown>;
    let answersRejected = false;
    let noticeRejected = false;
    await fetchFn(new URL(`http://127.0.0.1:58744/visual/${pageId}/answers`), { method: 'POST' }).catch(() => {
      answersRejected = true;
    });
    await fetchFn(new URL(`http://127.0.0.1:58744/visual/${pageId}/notice`), { method: 'POST' }).catch(() => {
      noticeRejected = true;
    });
    await fetchFn(new URL(`http://127.0.0.1:58744/visual/${pageId}/draft`), { method: 'GET' });
    expect(answersRejected).toBe(true);
    expect(noticeRejected).toBe(true);
    expect(env.fetchCalls.length).toBe(1);
    expect(env.posted).toEqual([{ type: 'waitingBlocked' }]);

    // After waking, focus and fetches work normally.
    vm.runInContext(setWaitingScript(false), env.ctx);
    input.focus();
    expect(env.stats().focusCalls).toBe(1);
    await fetchFn(new URL(`http://127.0.0.1:58744/visual/${pageId}/notice`), { method: 'POST' });
    expect(env.fetchCalls.length).toBe(2);
  });

  test('starts awake when initialWaiting is false (active reload never enters sleep mode)', () => {
    const env = createMockWindow(false);
    expect(env.sandbox.__gxWaiting).toBe(false);
    const input = new env.MockHTMLElement();
    input.focus();
    expect(env.stats().focusCalls).toBe(1);
    expect(env.stats().blurCalls).toBe(0);
  });
});
