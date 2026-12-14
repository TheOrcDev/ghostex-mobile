/**
 * Single batched `AsyncStorage.multiGet` at app boot so every store's `hydrate()` reads from
 * memory in one bridge/SQLite transaction instead of firing 10+ separate `getItem` calls.
 *
 * Each store still works standalone (tests, background tasks): `readStartupKey(key)` returns and
 * consumes the preloaded value once when `preloadStartupStorage()` was started, else falls back
 * directly to `AsyncStorage.getItem(key)`.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

let preloadPromise: Promise<Map<string, string | null> | null> | null = null;
let preloadedKeys: Set<string> | null = null;
let generation = 0;

/**
 * Starts one `AsyncStorage.multiGet` for `keys`. Safe to call once at startup before stores hydrate.
 */
export function preloadStartupStorage(keys: readonly string[]): Promise<void> {
  if (preloadPromise !== null) return preloadPromise.then(() => undefined);
  const myGeneration = generation;
  preloadedKeys = new Set(keys);
  preloadPromise = AsyncStorage.multiGet([...keys])
    .then((pairs) => {
      if (generation !== myGeneration) return null;
      const map = new Map<string, string | null>();
      for (const [key, value] of pairs) map.set(key, value);
      return map;
    })
    .catch(() => null);
  return preloadPromise.then(() => undefined);
}

/**
 * Reads `key`, consuming its preloaded value from the startup `multiGet` batch if available,
 * otherwise calling `AsyncStorage.getItem(key)` directly.
 */
export async function readStartupKey(key: string): Promise<string | null> {
  if (preloadPromise !== null && preloadedKeys?.has(key) === true) {
    const myGeneration = generation;
    const map = await preloadPromise;
    if (map !== null && generation === myGeneration && map.has(key)) {
      const value = map.get(key) ?? null;
      map.delete(key);
      preloadedKeys.delete(key);
      return value;
    }
  }
  return AsyncStorage.getItem(key);
}

/**
 * Drops any unconsumed preloaded values (e.g. after `healDuplicateComputers` migrates AsyncStorage
 * keys to a surviving machine id so downstream stores read the migrated values fresh).
 */
export function clearStartupStorageCache(): void {
  generation += 1;
  preloadPromise = null;
  preloadedKeys = null;
}
