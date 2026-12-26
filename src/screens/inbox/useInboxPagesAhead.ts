/**
 * React hook driving `inbox/pagesAhead.ts` inside `InboxCatchUpScreen`: keeps up to two upcoming
 * Inbox Live pages (and the previous page for Undo) mounted in place behind the deck, bounded to at
 * most three mounted WebViews total, with automatic eviction on answer/take-back, theme/Broadcast
 * mode flips, layout changes, timeouts, backgrounding, or OS memory warnings.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { GhostexNative } from '../../../modules/ghostex-native/src';
import type { SheetSize } from '../../chat/native/cards/pageArtBackdrop';
import { chatMachineLink } from '../../chat/rust/machine-link';
import { findMachineRecord, useCloudBoxesStore } from '../../cloudBoxes/store';
import { boxIdOfMachine, cloudBoxMachineId, isCloudBoxMachineId, isReachable } from '../../cloudBoxes/types';
import { isDemoMachine } from '../../demo/identity';
import {
  AFTER_MS,
  BACKGROUND_CLOSE_MS,
  EMPTY_POOL,
  GIVEN_UP_MS,
  MEMORY_COOLDOWN_MS,
  SLOW_MS,
  clearPageFailure,
  dropHiddenSlots,
  dropHiddenSlotsForMachine,
  markSlotFailed,
  markSlotReady,
  onPreparedPageInvalidated,
  pageInvalidationRevision,
  reconcilePool,
  type PoolSlot,
  type PoolState,
} from '../../inbox/pagesAhead';
import type { InboxRun } from '../../inbox/run';
import { isMachineEnabled, useMachinesStore } from '../../machines/store';
import { useAttentionFeedStore } from '../../notifications/feedStore';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';

export type UseInboxPagesAheadParams = {
  run: InboxRun;
  light: boolean;
  /** Normal deck dimensions (measured only when keyboard, reply box, and change box are closed). */
  normalDeckSize: SheetSize | null;
  /** Current live deck dimensions (for active slots even while keyboard or change box is open). */
  currentDeckSize: SheetSize | null;
  /** True for the render cycle where the user explicitly picked an item from the Catch-up list sheet. */
  pickedKey: string | null;
};

export type UseInboxPagesAheadResult = {
  slots: readonly PoolSlot[];
  onSlotReady: (slotKey: string) => void;
  onSlotFailed: (slotKey: string) => void;
};

function sizeKey(size: SheetSize | null): string | null {
  if (size === null || size.width <= 0 || size.height <= 0) return null;
  // Key on width + orientation rather than exact height: showing or hiding the ~44pt Undo toast in
  // RunFoot nudges deck height inside a scrollable WebView without changing responsive layout, so it
  // should never evict or reload already-prepared pages. Rotations and foldables change width/aspect.
  return `${Math.round(size.width)}:${size.width > size.height ? 'L' : 'P'}`;
}

export function useInboxPagesAhead({
  run,
  light,
  normalDeckSize,
  currentDeckSize,
  pickedKey,
}: UseInboxPagesAheadParams): UseInboxPagesAheadResult {
  const broadcast = useBroadcastMode();
  const reducedMotion = useReducedMotion();
  const machines = useMachinesStore((state) => state.machines);
  const cloudBoxes = useCloudBoxesStore((state) => state.entries);
  const feeds = useAttentionFeedStore((state) => state.feeds);

  const [pool, setPool] = useState<PoolState>(EMPTY_POOL);
  const [appActive, setAppActive] = useState(() => AppState.currentState === 'active');
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((count) => count + 1), []);

  // Track settled normal deck size (after `AFTER_MS` without change) so rotations settle before reloading hidden slots.
  const normalKey = sizeKey(normalDeckSize);
  const currentKey = sizeKey(currentDeckSize) ?? normalKey ?? '';
  const [settledLayoutKey, setSettledLayoutKey] = useState<string | null>(null);
  useEffect(() => {
    if (normalKey === null) {
      setSettledLayoutKey(null);
      return undefined;
    }
    if (settledLayoutKey === normalKey) return undefined;
    const timer = setTimeout(() => setSettledLayoutKey(normalKey), AFTER_MS);
    return () => clearTimeout(timer);
  }, [normalKey, settledLayoutKey]);

  // Wait `AFTER_MS` after each step change before launching a new hidden WebView so the visible page gets priority.
  const currentStepKey = run.phase === 'item' ? (run.current?.item ?? null) : null;
  const [armedForStep, setArmedForStep] = useState<string | null>(null);
  useEffect(() => {
    setArmedForStep(null);
    if (!appActive) return undefined;
    const target = currentStepKey ?? '__none__';
    const timer = setTimeout(() => setArmedForStep(target), AFTER_MS);
    return () => clearTimeout(timer);
  }, [currentStepKey, appActive]);
  const preloadArmed = appActive && armedForStep === (currentStepKey ?? '__none__');

  // App foreground/background + OS memory warning lifecycle.
  useEffect(() => {
    const changeSub = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
    });
    const memorySub = AppState.addEventListener('memoryWarning', () => {
      setPool((prev) => dropHiddenSlots(prev, Date.now()));
    });
    return () => {
      changeSub.remove();
      memorySub.remove();
    };
  }, []);

  // Release hidden WebViews if the app stays in the background past `BACKGROUND_CLOSE_MS`.
  useEffect(() => {
    if (appActive) return undefined;
    const timer = setTimeout(() => {
      setPool((prev) => dropHiddenSlots(prev));
    }, BACKGROUND_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [appActive]);

  // Drop hidden copies immediately whenever a page's answers are sent, fail, are taken back, or are put back.
  useEffect(
    () =>
      onPreparedPageInvalidated((machineId, pageId) => {
        setPool((prev) => clearPageFailure(prev, machineId, pageId));
        bump();
      }),
    [bump],
  );

  // Drop hidden slots whose computer disconnected or reconnected (its forwarded local port changed),
  // including any `direct`-transport Cloud Box whose tunnel rides that computer's SSH connection.
  useEffect(() => {
    const sub = GhostexNative.addListener('onConnectionState', (event) => {
      if (event.state === 'connecting') return;
      setPool((prev) => {
        let next = dropHiddenSlotsForMachine(prev, event.machineId);
        for (const entry of Object.values(useCloudBoxesStore.getState().entries)) {
          if (entry.homeMachineId !== event.machineId) continue;
          next = dropHiddenSlotsForMachine(next, cloudBoxMachineId(entry.box.boxId));
        }
        return next;
      });
      bump();
    });
    return () => sub.remove();
  }, [bump]);

  const canPrefetchMachine = useCallback(
    (machineId: string): boolean => {
      const machine = findMachineRecord(machineId);
      if (machine === null || isDemoMachine(machine)) return false;
      if (isCloudBoxMachineId(machineId)) {
        const boxId = boxIdOfMachine(machineId);
        const entry = boxId === null ? undefined : cloudBoxes[boxId];
        if (entry === undefined || !isReachable(entry.box.state)) return false;
        return chatMachineLink(machine).current() === 'socket';
      }
      if (!isMachineEnabled(machine)) return false;
      if (feeds[machineId]?.status === 'unreachable') return false;
      const route = chatMachineLink(machine).current();
      return route !== 'unavailable';
    },
    // `machines` is read through `findMachineRecord` when updated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [machines, cloudBoxes, feeds],
  );

  // Reconcile synchronously so promoting a preloaded page or Undo reveals it on the very first frame.
  const nowRef = useRef(Date.now());
  nowRef.current = Date.now();
  const reconciled = useMemo(() => {
    void tick;
    const now = nowRef.current;
    const activeSlot = pool.slots.find((slot) => slot.role === 'active') ?? null;
    const activeSettled =
      activeSlot === null ||
      activeSlot.ready ||
      activeSlot.page.itemKey !== currentStepKey ||
      now - activeSlot.since >= SLOW_MS;
    const pickedFromList = pickedKey !== null && pickedKey === currentStepKey;
    return reconcilePool({
      state: pool,
      run,
      light,
      broadcast,
      settledLayoutKey,
      currentLayoutKey: currentKey,
      activeSettled,
      canPreload: preloadArmed,
      pickedFromList,
      reducedMotion,
      canPrefetchMachine,
      revisionOf: pageInvalidationRevision,
      now,
    });
  }, [
    tick,
    pool,
    run,
    light,
    broadcast,
    settledLayoutKey,
    currentKey,
    preloadArmed,
    pickedKey,
    currentStepKey,
    reducedMotion,
    canPrefetchMachine,
  ]);

  useLayoutEffect(() => {
    if (reconciled !== pool) setPool(reconciled);
  }, [reconciled, pool]);

  // Schedule the next deadline (active `SLOW_MS`, waiting `SLOW_MS` / `GIVEN_UP_MS`, memory cooldown).
  useEffect(() => {
    const now = Date.now();
    let nextDue = Infinity;
    for (const slot of reconciled.slots) {
      if (slot.ready) continue;
      if (slot.role === 'active') {
        const slowAt = slot.since + SLOW_MS;
        if (slowAt > now) nextDue = Math.min(nextDue, slowAt);
      } else if (slot.role === 'next') {
        const slowAt = slot.since + SLOW_MS;
        const giveUpAt = slot.since + GIVEN_UP_MS;
        if (slowAt > now) nextDue = Math.min(nextDue, slowAt);
        nextDue = Math.min(nextDue, Math.max(now, giveUpAt));
      }
    }
    if (reconciled.memoryWarningAt !== null) {
      const resumeAt = reconciled.memoryWarningAt + MEMORY_COOLDOWN_MS;
      if (resumeAt > now) nextDue = Math.min(nextDue, resumeAt);
    }
    if (nextDue === Infinity) return undefined;
    const delay = Math.max(16, nextDue - now + 10);
    const timer = setTimeout(bump, delay);
    return () => clearTimeout(timer);
  }, [reconciled, bump]);

  const onSlotReady = useCallback((slotKey: string) => {
    setPool((prev) => markSlotReady(prev, slotKey));
  }, []);

  const onSlotFailed = useCallback((slotKey: string) => {
    setPool((prev) => markSlotFailed(prev, slotKey, Date.now()));
  }, []);

  return { slots: reconciled.slots, onSlotReady, onSlotFailed };
}
