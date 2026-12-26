/**
 * The Live pages around the one on screen in Catch up through the Inbox (`screens/inbox/`): up to two
 * upcoming Live pages prepared out of sight (and the previous page kept for Undo), bounded to at most
 * three mounted WebViews total so iOS WKWebView and Android WebView stay smooth and never OOM.
 *
 * Twin of the desktop's Option A (`apps/desktop/src/app/native_inbox/run/pages_ahead.rs` in the main
 * repo), adapted for mobile memory bounds and React Native WebView lifecycle: each slot keeps a stable
 * `slotKey` across `next` -> `active` -> `last` -> `active` promotions so React never unmounts or
 * remounts its WebView when the reader steps forward or taps Undo.
 */

import type { InboxRun, InboxRunEntry } from './run';
import { onPageSent } from './pageSent';

/** How many upcoming Live pages are kept prepared ahead of the reader (matching desktop Option A). */
export const MAX_AHEAD = 2;
/** Hard cap on mounted Live page WebViews at once (active + next + last) to protect mobile RAM. */
export const MAX_MOUNTED = 3;
/** How many upcoming pages are inspected so failed or offline pages never block ones after them. */
export const LOOKED_AT = 5;
/** The page on screen comes first: wait this long after room settles before starting a preload. */
export const AFTER_MS = 250;
/** A waiting page slower than this no longer holds up starting the next waiting page. */
export const SLOW_MS = 1_500;
/** A waiting page that has not finished laying out by then is dropped and skipped. */
export const GIVEN_UP_MS = 10_000;
/** A page that failed to load or tried to act while hidden is left out of preload for this long. */
export const LEFT_OUT_MS = 5 * 60_000;
/** Hidden preloaded pages are released after the app stays in the background this long. */
export const BACKGROUND_CLOSE_MS = 30_000;
/** After an OS memory warning, pause background preloading for this long. */
export const MEMORY_COOLDOWN_MS = 60_000;

export type PageSlotRole = 'active' | 'next' | 'last';

/** Identity + item state of a Live page in the run; changes force a fresh load. */
export type PageDescriptor = {
  itemKey: string;
  machineId: string;
  projectId: string;
  sessionId: string;
  pageId: string;
  url: string;
  /** Fingerprint of item fields that change when the page is answered, taken back, or updated. */
  stood: string;
  /** Monotonic invalidation revision bumped whenever answers are sent or taken back. */
  revision: number;
};

export type PoolSlot = {
  /** Stable React key across role promotions (`next` <-> `active` <-> `last`). */
  slotKey: string;
  role: PageSlotRole;
  page: PageDescriptor;
  light: boolean;
  broadcast: boolean;
  layoutKey: string;
  since: number;
  ready: boolean;
  /** True when this slot became `active` already laid out from `next` or `last`. */
  preloaded: boolean;
  /** For `active`: stands at full size on frame 1 (first, picked from list, or after another page). */
  atOnce: boolean;
};

export type PoolState = {
  slots: readonly PoolSlot[];
  /** Pages left out of background preload after failure/timeout/blocked-send, keyed by `machineId\0pageId`. */
  failedAt: Readonly<Record<string, number>>;
  /** When the last OS memory warning arrived; suppresses background preload until `MEMORY_COOLDOWN_MS` passes. */
  memoryWarningAt: number | null;
  /** Last active item key seen, used to decide `first` / `afterPage`. */
  lastActiveKey: string | null;
  /** Whether the last active item seen was a Live page. */
  lastActiveWasPage: boolean;
  /** True once at least one active item has been shown in this run. */
  seenAnyItem: boolean;
};

export const EMPTY_POOL: PoolState = {
  slots: [],
  failedAt: {},
  memoryWarningAt: null,
  lastActiveKey: null,
  lastActiveWasPage: false,
  seenAnyItem: false,
};

export const pageIdentityKey = (machineId: string, pageId: string): string => `${machineId}\u0000${pageId}`;

/** Builds the fingerprint of `entry`'s state; matches desktop's `PageOf::stood` plus answer/mark fields. */
export function pageFingerprint(entry: InboxRunEntry): string {
  const { item } = entry;
  return JSON.stringify([
    item.page?.id ?? '',
    item.page?.url ?? '',
    item.at ?? null,
    item.refused,
    item.offer,
    item.busy,
    entry.gone,
    entry.leaving,
    entry.returning,
    entry.mark === 'answered' || entry.mark === 'read' ? entry.mark : '',
  ]);
}

export function descriptorOf(
  run: InboxRun,
  entry: InboxRunEntry,
  revisionOf: (machineId: string, pageId: string) => number,
): PageDescriptor | null {
  const page = entry.item.page;
  if (page === null) return null;
  const project = run.project(entry.project);
  if (project === undefined) return null;
  return {
    itemKey: entry.key,
    machineId: project.machineId,
    projectId: project.projectId,
    sessionId: entry.item.sessionId,
    pageId: page.id,
    url: page.url,
    stood: pageFingerprint(entry),
    revision: revisionOf(project.machineId, page.id),
  };
}

function makeSlotKey(page: PageDescriptor, light: boolean, broadcast: boolean): string {
  return `${page.itemKey}\u0000${page.pageId}\u0000${page.url}\u0000${page.stood}\u0000r${page.revision}\u0000${light ? 'L' : 'D'}\u0000${broadcast ? 'B' : 'N'}`;
}

function samePreparedPage(slot: PoolSlot, page: PageDescriptor, light: boolean, broadcast: boolean): boolean {
  return (
    slot.page.itemKey === page.itemKey &&
    slot.page.machineId === page.machineId &&
    slot.page.pageId === page.pageId &&
    slot.page.url === page.url &&
    slot.page.stood === page.stood &&
    slot.page.revision === page.revision &&
    slot.light === light &&
    slot.broadcast === broadcast
  );
}

/** Whether `slot` may be kept in the `last` slot for Undo (matching desktop `keeps_last`). */
function keepsLastEntry(run: InboxRun, slot: PoolSlot, revisionOf: (machineId: string, pageId: string) => number): boolean {
  const entry = run.entry(slot.page.itemKey);
  if (entry === undefined) return false;
  if (entry.gone) return false;
  if (entry.mark !== null && entry.mark !== 'later') return false;
  const fresh = descriptorOf(run, entry, revisionOf);
  if (fresh === null) return false;
  return samePreparedPage(slot, fresh, slot.light, slot.broadcast);
}

export type ReconcileInput = {
  state: PoolState;
  run: InboxRun;
  light: boolean;
  broadcast: boolean;
  /** Settled normal deck size key (e.g. `"390x680"`), or `null` while resizing / unmeasured. */
  settledLayoutKey: string | null;
  /** Current deck size key for newly created active slots even before settled. */
  currentLayoutKey: string;
  /** Whether the active item (if a Live page) has settled or waited `SLOW_MS`, or is not a Live page. */
  activeSettled: boolean;
  /** Whether background preloading is allowed right now (app active, screen focused, past `AFTER_MS`). */
  canPreload: boolean;
  /** True when the user explicitly picked the current item from the list sheet. */
  pickedFromList: boolean;
  /** True when OS reduced-motion is on. */
  reducedMotion: boolean;
  /** Whether a candidate upcoming page's machine is eligible for passive background preload (online, not sleeping). */
  canPrefetchMachine: (machineId: string) => boolean;
  /** Invalidation revision for `(machineId, pageId)`. */
  revisionOf: (machineId: string, pageId: string) => number;
  now: number;
};

function pruneFailed(failedAt: Readonly<Record<string, number>>, now: number): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [key, at] of Object.entries(failedAt)) {
    if (now - at < LEFT_OUT_MS) next[key] = at;
  }
  return next;
}

function isFailed(failedAt: Readonly<Record<string, number>>, machineId: string, pageId: string, now: number): boolean {
  const at = failedAt[pageIdentityKey(machineId, pageId)];
  return at !== undefined && now - at < LEFT_OUT_MS;
}

/**
 * Pure pool reconciliation:
 * 1. Promotes a matching preloaded `next` or `last` slot to `active` in place (same `slotKey`!).
 * 2. Moves the previous `active` page into `last` if it is still valid for Undo (`keepsLastEntry`).
 * 3. Evicts stale, invalidated, timed-out (`GIVEN_UP_MS`), theme/broadcast/layout-mismatched hidden slots.
 * 4. Opens at most 1 new upcoming page at a time (up to `MAX_AHEAD` ahead, hard-capped at `MAX_MOUNTED`
 *    total mounted WebViews) when `canPreload && activeSettled` and no existing waiting page is still
 *    within `SLOW_MS`.
 */
export function reconcilePool(input: ReconcileInput): PoolState {
  const {
    state,
    run,
    light,
    broadcast,
    settledLayoutKey,
    currentLayoutKey,
    activeSettled,
    canPreload,
    pickedFromList,
    reducedMotion,
    canPrefetchMachine,
    revisionOf,
    now,
  } = input;

  const failedAt = pruneFailed(state.failedAt, now);
  const step = run.phase === 'item' ? run.step() : null;
  const activeEntry = step !== null && step.entries.length === 1 ? step.entries[0] : undefined;
  // When Catch-up leaves `'item'` (e.g. `<End>` or empty step), `InboxCatchUpScreen` unmounts the
  // deck and destroys every mounted WebView. Clear `slots` immediately so Undo from `<End>` never
  // promotes a destroyed `last` slot with `preloaded: true`.
  if (run.phase !== 'item' || step === null || step.entries.length === 0) {
    const nextState: PoolState = {
      slots: [],
      failedAt,
      memoryWarningAt: state.memoryWarningAt,
      lastActiveKey: null,
      lastActiveWasPage: false,
      seenAnyItem: state.seenAnyItem,
    };
    return samePoolState(state, nextState) ? state : nextState;
  }
  const activeDescriptor = activeEntry === undefined ? null : descriptorOf(run, activeEntry, revisionOf);
  const activeKey = activeEntry?.key ?? null;
  const activeIsPage = activeDescriptor !== null;

  const itemChanged = activeKey !== state.lastActiveKey;
  const first = !state.seenAnyItem;
  const afterPage = itemChanged && state.lastActiveWasPage;

  // Separate existing slots before reconciling.
  const prevActive = state.slots.find((slot) => slot.role === 'active') ?? null;
  const prevHidden = state.slots.filter((slot) => slot.role !== 'active');

  // 1. Resolve the active slot (reusing an existing matching active, next, or last slot in place!).
  let nextActive: PoolSlot | null = null;
  if (activeDescriptor !== null) {
    const matchActive =
      prevActive !== null &&
      prevActive.page.itemKey === activeDescriptor.itemKey &&
      prevActive.page.machineId === activeDescriptor.machineId &&
      prevActive.page.pageId === activeDescriptor.pageId &&
      prevActive.page.url === activeDescriptor.url;
    if (matchActive) {
      // Never unmount an already-active sheet just because its invalidation revision bumped (e.g.
      // `onAnswerMoved` / `answerState` flip): `PageSheet` reloads itself in place via
      // `reloadShowingScript`. Keep its original `revision` so `keepsLastEntry` evicts it if parked.
      nextActive = {
        ...prevActive,
        role: 'active',
        page: { ...activeDescriptor, revision: prevActive.page.revision },
        light,
        broadcast,
      };
    } else {
      const promoted = prevHidden.find((slot) => samePreparedPage(slot, activeDescriptor, light, broadcast)) ?? null;
      const atOnce = first || pickedFromList || afterPage || reducedMotion;
      if (promoted !== null) {
        const layoutFits = settledLayoutKey === null || promoted.layoutKey === settledLayoutKey;
        nextActive = {
          ...promoted,
          role: 'active',
          page: activeDescriptor,
          preloaded: promoted.ready && layoutFits,
          atOnce,
        };
      } else {
        nextActive = {
          slotKey: makeSlotKey(activeDescriptor, light, broadcast),
          role: 'active',
          page: activeDescriptor,
          light,
          broadcast,
          layoutKey: settledLayoutKey ?? currentLayoutKey,
          since: now,
          ready: false,
          preloaded: false,
          atOnce,
        };
      }
    }
  }

  // 2. Determine `last` slot (for instant Undo): either the active page we just left, or the existing `last`.
  let candidateLast: PoolSlot | null = null;
  if (prevActive !== null && prevActive.slotKey !== nextActive?.slotKey) {
    candidateLast = { ...prevActive, role: 'last', preloaded: false };
  } else {
    const existingLast = prevHidden.find((slot) => slot.role === 'last' && slot.slotKey !== nextActive?.slotKey) ?? null;
    if (existingLast !== null) candidateLast = existingLast;
  }

  // Validate `last`: must still match the run, light/broadcast, settled layout, and not be answered/invalidated.
  let nextLast: PoolSlot | null = null;
  if (
    candidateLast !== null &&
    candidateLast.light === light &&
    candidateLast.broadcast === broadcast &&
    (settledLayoutKey === null || candidateLast.layoutKey === settledLayoutKey) &&
    keepsLastEntry(run, candidateLast, revisionOf)
  ) {
    nextLast = candidateLast;
  }

  // 3. Plan upcoming Live pages from `run.pagesToCome(LOOKED_AT)`.
  const upcomingEntries = run.pagesToCome(LOOKED_AT);
  const upcomingDescriptors: PageDescriptor[] = [];
  const seenUpcomingIds = new Set<string>();
  for (const entry of upcomingEntries) {
    const descriptor = descriptorOf(run, entry, revisionOf);
    if (descriptor === null) continue;
    if (activeDescriptor !== null && descriptor.pageId === activeDescriptor.pageId && descriptor.machineId === activeDescriptor.machineId) {
      continue;
    }
    const idKey = pageIdentityKey(descriptor.machineId, descriptor.pageId);
    if (seenUpcomingIds.has(idKey)) continue;
    if (isFailed(failedAt, descriptor.machineId, descriptor.pageId, now)) continue;
    if (!canPrefetchMachine(descriptor.machineId)) continue;
    seenUpcomingIds.add(idKey);
    upcomingDescriptors.push(descriptor);
    if (upcomingDescriptors.length >= MAX_AHEAD) break;
  }

  // If the previous `active` page became an upcoming page again (e.g., after Undo!), move it straight into `next`!
  const reusablePool: PoolSlot[] = [
    ...prevHidden.filter((slot) => slot.slotKey !== nextActive?.slotKey),
    ...(nextLast !== null ? [nextLast] : []),
  ];

  // Check for timed-out waiting slots (`GIVEN_UP_MS`), marking them failed so they don't block the rest.
  const timedOutKeys = new Set<string>();
  for (const slot of reusablePool) {
    if (slot.role === 'next' && !slot.ready && now - slot.since >= GIVEN_UP_MS) {
      timedOutKeys.add(slot.slotKey);
      failedAt[pageIdentityKey(slot.page.machineId, slot.page.pageId)] = now;
    }
  }

  // Keep existing valid `next` slots (in plan order) that still match `upcomingDescriptors` and layout/theme/broadcast.
  const keptNext: PoolSlot[] = [];
  const usedKeys = new Set<string>(nextActive !== null ? [nextActive.slotKey] : []);
  for (const wanted of upcomingDescriptors) {
    if (isFailed(failedAt, wanted.machineId, wanted.pageId, now)) continue;
    const match = reusablePool.find(
      (slot) =>
        !timedOutKeys.has(slot.slotKey) &&
        !usedKeys.has(slot.slotKey) &&
        samePreparedPage(slot, wanted, light, broadcast) &&
        (settledLayoutKey === null || slot.layoutKey === settledLayoutKey),
    );
    if (match !== undefined) {
      usedKeys.add(match.slotKey);
      keptNext.push({ ...match, role: 'next', page: wanted, preloaded: false });
    }
  }

  // If `nextLast` got promoted into `keptNext` (e.g., Undo moved current back to previous, so old current is now next[0]!),
  // clear `nextLast` so we don't mount the same WebView twice.
  if (nextLast !== null && usedKeys.has(nextLast.slotKey)) {
    nextLast = null;
  }

  // 4. Enforce hard mobile memory cap (`MAX_MOUNTED = 3`) and memory warning cooldown.
  const memoryPaused = state.memoryWarningAt !== null && now - state.memoryWarningAt < MEMORY_COOLDOWN_MS;
  if (memoryPaused) {
    const nextState: PoolState = {
      slots: nextActive !== null ? [nextActive] : [],
      failedAt,
      memoryWarningAt: state.memoryWarningAt,
      lastActiveKey: activeKey,
      lastActiveWasPage: activeIsPage,
      seenAnyItem: state.seenAnyItem || activeKey !== null,
    };
    return samePoolState(state, nextState) ? state : nextState;
  }

  // Budget allocation: active (0 or 1) + next[0] + (last if kept, else next[1]), strictly <= MAX_MOUNTED.
  const reserved = nextActive !== null ? 1 : 0;
  let finalNext = keptNext.slice(0, Math.max(0, MAX_MOUNTED - reserved));
  let finalLast = nextLast;
  if (reserved + finalNext.length + (finalLast !== null ? 1 : 0) > MAX_MOUNTED) {
    // Keep at least next[0] AND last when active is present (active + next[0] + last = 3); trim next[1].
    if (finalLast !== null && reserved + 1 + 1 <= MAX_MOUNTED) {
      finalNext = finalNext.slice(0, MAX_MOUNTED - reserved - 1);
    } else {
      finalLast = null;
    }
  }

  // 5. Open at most ONE new upcoming page if allowed, settled, within budget, and no waiting page is still < SLOW_MS.
  const isOpening = finalNext.some((slot) => !slot.ready && now - slot.since < SLOW_MS);
  const usedCount = reserved + finalNext.length + (finalLast !== null ? 1 : 0);
  if (canPreload && activeSettled && settledLayoutKey !== null && !isOpening && usedCount < MAX_MOUNTED && finalNext.length < MAX_AHEAD) {
    const alreadyMountedIds = new Set<string>(
      [...(nextActive ? [nextActive] : []), ...finalNext, ...(finalLast ? [finalLast] : [])].map((slot) =>
        pageIdentityKey(slot.page.machineId, slot.page.pageId),
      ),
    );
    const toOpen = upcomingDescriptors.find(
      (wanted) =>
        !alreadyMountedIds.has(pageIdentityKey(wanted.machineId, wanted.pageId)) &&
        !isFailed(failedAt, wanted.machineId, wanted.pageId, now),
    );
    if (toOpen !== undefined) {
      finalNext = [
        ...finalNext,
        {
          slotKey: makeSlotKey(toOpen, light, broadcast),
          role: 'next',
          page: toOpen,
          light,
          broadcast,
          layoutKey: settledLayoutKey,
          since: now,
          ready: false,
          preloaded: false,
          atOnce: false,
        },
      ];
    }
  }

  // Preserve the existing child index order of surviving `slotKey`s so React Native never
  // detaches/reattaches a live `<WebView>` across role promotions (`next` <-> `active` <-> `last`);
  // stacking order is controlled by `zIndex` on each slot wrapper.
  const desired = [
    ...(nextActive !== null ? [nextActive] : []),
    ...finalNext,
    ...(finalLast !== null ? [finalLast] : []),
  ];
  const byKey = new Map(desired.map((slot) => [slot.slotKey, slot]));
  const slots: PoolSlot[] = [];
  for (const prev of state.slots) {
    const updated = byKey.get(prev.slotKey);
    if (updated !== undefined) {
      slots.push(updated);
      byKey.delete(prev.slotKey);
    }
  }
  for (const added of byKey.values()) {
    slots.push(added);
  }

  const nextState: PoolState = {
    slots,
    failedAt,
    memoryWarningAt: state.memoryWarningAt,
    lastActiveKey: activeKey,
    lastActiveWasPage: activeIsPage,
    seenAnyItem: state.seenAnyItem || activeKey !== null,
  };
  return samePoolState(state, nextState) ? state : nextState;
}

function samePoolState(a: PoolState, b: PoolState): boolean {
  if (
    a.memoryWarningAt !== b.memoryWarningAt ||
    a.lastActiveKey !== b.lastActiveKey ||
    a.lastActiveWasPage !== b.lastActiveWasPage ||
    a.seenAnyItem !== b.seenAnyItem ||
    a.slots.length !== b.slots.length
  ) {
    return false;
  }
  const aFailed = Object.keys(a.failedAt);
  const bFailed = Object.keys(b.failedAt);
  if (aFailed.length !== bFailed.length) return false;
  for (const key of aFailed) {
    if (a.failedAt[key] !== b.failedAt[key]) return false;
  }
  for (let i = 0; i < a.slots.length; i += 1) {
    const left = a.slots[i]!;
    const right = b.slots[i]!;
    if (
      left.slotKey !== right.slotKey ||
      left.role !== right.role ||
      left.light !== right.light ||
      left.broadcast !== right.broadcast ||
      left.layoutKey !== right.layoutKey ||
      left.ready !== right.ready ||
      left.preloaded !== right.preloaded ||
      left.atOnce !== right.atOnce ||
      left.page.stood !== right.page.stood ||
      left.page.revision !== right.page.revision
    ) {
      return false;
    }
  }
  return true;
}

/** Marks a slot as laid out (`ready: true`). */
export function markSlotReady(state: PoolState, slotKey: string): PoolState {
  const index = state.slots.findIndex((slot) => slot.slotKey === slotKey);
  if (index < 0 || state.slots[index]?.ready === true) return state;
  const slots = state.slots.map((slot) => (slot.slotKey === slotKey ? { ...slot, ready: true } : slot));
  return { ...state, slots };
}

/** Evicts a failed/blocked hidden slot and leaves it out of background preload for `LEFT_OUT_MS`. */
export function markSlotFailed(state: PoolState, slotKey: string, now: number): PoolState {
  const target = state.slots.find((slot) => slot.slotKey === slotKey);
  if (target === undefined || target.role === 'active') return state;
  const idKey = pageIdentityKey(target.page.machineId, target.page.pageId);
  return {
    ...state,
    slots: state.slots.filter((slot) => slot.slotKey !== slotKey),
    failedAt: { ...state.failedAt, [idKey]: now },
  };
}

/** Clears a previous failure cooldown for `(machineId, pageId)` (e.g. after answer taken back). */
export function clearPageFailure(state: PoolState, machineId: string, pageId: string): PoolState {
  const idKey = pageIdentityKey(machineId, pageId);
  if (state.failedAt[idKey] === undefined) return state;
  const { [idKey]: _, ...rest } = state.failedAt;
  return { ...state, failedAt: rest };
}

/** Drops hidden slots belonging to `machineId` without recording them as failed (e.g. SSH reconnect). */
export function dropHiddenSlotsForMachine(state: PoolState, machineId: string): PoolState {
  const kept = state.slots.filter((slot) => slot.role === 'active' || slot.page.machineId !== machineId);
  return kept.length === state.slots.length ? state : { ...state, slots: kept };
}

/** Drops all hidden (`next` and `last`) slots immediately, e.g. on background timeout or memory warning. */
export function dropHiddenSlots(state: PoolState, memoryWarningAt?: number): PoolState {
  const activeOnly = state.slots.filter((slot) => slot.role === 'active');
  if (activeOnly.length === state.slots.length && memoryWarningAt === undefined) return state;
  return {
    ...state,
    slots: activeOnly,
    ...(memoryWarningAt !== undefined ? { memoryWarningAt } : {}),
  };
}

// ---- Cross-screen invalidation (answers sent or taken back anywhere on the phone) ----------------

const pageRevisions = new Map<string, number>();
const invalidationListeners = new Set<(machineId: string, pageId: string) => void>();

export function pageInvalidationRevision(machineId: string, pageId: string): number {
  return pageRevisions.get(pageIdentityKey(machineId, pageId)) ?? 0;
}

/**
 * Invalidates any prepared copy of `(machineId, pageId)` so it is dropped and loaded fresh next time.
 * Called whenever a page's answers are sent, fail to send, are taken back, or are put back.
 */
export function invalidatePreparedPage(machineId: string, pageId: string): void {
  const key = pageIdentityKey(machineId, pageId);
  pageRevisions.set(key, (pageRevisions.get(key) ?? 0) + 1);
  for (const listener of invalidationListeners) listener(machineId, pageId);
}

export function onPreparedPageInvalidated(listener: (machineId: string, pageId: string) => void): () => void {
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
}

// Automatically invalidate prepared copies whenever answers or change requests are sent / fail.
onPageSent(({ machineId, pageId }) => {
  invalidatePreparedPage(machineId, pageId);
});
