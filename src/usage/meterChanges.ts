/** Re-read only the changed computer, including when a different client paused a
 * login. The signal carries no account data. Older computers still poll normally. */
type Listener = (machineId: string, fromSettings: boolean) => void;
const listeners = new Set<Listener>();

export function onMeterChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function metersChanged(machineId: string, fromSettings = false): void {
  for (const listener of listeners) listener(machineId, fromSettings);
}
