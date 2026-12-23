/**
 * Where the phone keeps what Export remembers: a per-client preference, like desktop's
 * prefs file. The rules are `contract/handoff/handoff.ts`'s.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { handoffPrefsJson, parseHandoffPrefs, type HandoffPrefs } from '../../../contract/handoff/handoff';

const PREFS_KEY = 'ghostex.chat.handoffPrefs';

export async function loadHandoffPrefs(): Promise<HandoffPrefs> {
  try {
    const saved = await AsyncStorage.getItem(PREFS_KEY);
    return parseHandoffPrefs(saved === null ? null : JSON.parse(saved));
  } catch {
    return parseHandoffPrefs(null);
  }
}

export function saveHandoffPrefs(prefs: HandoffPrefs): void {
  void AsyncStorage.setItem(PREFS_KEY, JSON.stringify(handoffPrefsJson(prefs))).catch(() => undefined);
}
