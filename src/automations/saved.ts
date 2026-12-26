/** The editor's save, handed to the Automations list that is still open under it, so the change shows at once. */

import type { AutomationState } from './model';

export type AutomationSaved = {
  readonly machineId: string;
  /** The project's automations after the save. */
  readonly state: AutomationState;
  /** The automation left another project, whose part of the list is stale now. */
  readonly movedFrom: boolean;
};

const listeners = new Set<(saved: AutomationSaved) => void>();

export function onAutomationSaved(listener: (saved: AutomationSaved) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function announceAutomationSaved(saved: AutomationSaved): void {
  for (const listener of listeners) listener(saved);
}
