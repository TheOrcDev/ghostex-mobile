/**
 * Optimistic UI toggle state shared by the Inbox and Work Items sheet (desktop mirror:
 * `OptimisticToggle` in `apps/desktop/src/app/native_chat/coordinator_board.rs`): applies a fold
 * or collapse immediately on tap while `gx-chat-core` settles in the background, then hands back
 * cleanly once the core's value catches up.
 */
export interface OptimisticToggle {
  target: boolean;
  lastCore: boolean;
  pendingFlips: number;
  updatedAt: number;
}

const COALESCE_GRACE_MS = 2000;

export function nextOptimisticToggle(
  current: OptimisticToggle | undefined,
  nextTarget: boolean,
  coreValue: boolean,
): OptimisticToggle {
  if (current === undefined) {
    return {
      target: nextTarget,
      lastCore: coreValue,
      pendingFlips: 1,
      updatedAt: Date.now(),
    };
  }
  return {
    target: nextTarget,
    lastCore: current.lastCore,
    pendingFlips: current.pendingFlips + 1,
    updatedAt: Date.now(),
  };
}

/**
 * Reconciles an in-flight toggle against the latest core value. Returns `undefined` once the core
 * has caught up and the override can be dropped.
 */
export function reconcileOptimisticToggle(
  current: OptimisticToggle | undefined,
  coreValue: boolean,
): OptimisticToggle | undefined {
  if (current === undefined) return undefined;
  let lastCore = current.lastCore;
  let pendingFlips = current.pendingFlips;
  if (coreValue !== lastCore) {
    lastCore = coreValue;
    pendingFlips = Math.max(0, pendingFlips - 1);
  }
  if (pendingFlips === 0 || (current.target === coreValue && Date.now() - current.updatedAt >= COALESCE_GRACE_MS)) {
    return undefined;
  }
  if (lastCore === current.lastCore && pendingFlips === current.pendingFlips) {
    return current;
  }
  return { ...current, lastCore, pendingFlips };
}
