/** Tells the rest of the app that a computer just let this phone in (`pairing.ts`, `sshPairing.ts`). */

type Listener = (machineId: string) => void;

const listeners = new Set<Listener>();

export function onPhonePaired(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notePhonePaired(machineId: string): void {
  for (const listener of listeners) listener(machineId);
}
