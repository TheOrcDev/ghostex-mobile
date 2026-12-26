/**
 * The open Modals that draw what the app's root cannot show over them: `showAlert()` questions and notices
 * (`AlertOutlet` in `AlertHost.tsx`). The top-most one draws them, the root while none is open.
 */

import { useSyncExternalStore } from 'react';

export const ROOT = 'root';
/** A sheet that hosts an outlet is still leaving: no question is drawn until it has gone. */
export const WAIT = 'wait';

/** The outlets of the open Modals, in the order they opened; the last active one draws. */
let outlets: { readonly key: string; readonly active: boolean }[] = [];
const outletListeners = new Set<() => void>();
let target = ROOT;

function updateOutlets(next: typeof outlets): void {
  outlets = next;
  // While a Modal that hosts an outlet is still on screen (sliding away), iOS cannot present the root's Modal yet.
  target = [...outlets].reverse().find((outlet) => outlet.active)?.key ?? (outlets.length > 0 ? WAIT : ROOT);
  for (const listener of outletListeners) listener();
}

export function setOutlet(key: string, active: boolean): void {
  const index = outlets.findIndex((outlet) => outlet.key === key);
  updateOutlets(
    index < 0
      ? [...outlets, { key, active }]
      : outlets.map((outlet) => (outlet.key === key ? { key, active } : outlet)),
  );
}

export function removeOutlet(key: string): void {
  updateOutlets(outlets.filter((outlet) => outlet.key !== key));
}

function subscribeOutlets(listener: () => void): () => void {
  outletListeners.add(listener);
  return () => outletListeners.delete(listener);
}

export function outletTarget(): string {
  return target;
}

export function useOutletTarget(): string {
  return useSyncExternalStore(subscribeOutlets, outletTarget);
}
