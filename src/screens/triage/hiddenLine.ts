/** What the Inbox line was swiped down over (`lineRules.ts`), kept on the phone, so it stays away after the app was closed. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import type { HiddenLine } from './lineRules';

const STORAGE_KEY = 'inbox.line.hidden.v1';

export const useHiddenLine = create<{ hidden: HiddenLine; read: boolean }>(() => ({ hidden: {}, read: false }));

function parsed(text: string | null): HiddenLine {
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    if (typeof value !== 'object' || value === null) return {};
    return Object.fromEntries(Object.entries(value).filter(([, asks]) => typeof asks === 'string'));
  } catch {
    return {};
  }
}

export function hideLine(waits: HiddenLine): void {
  useHiddenLine.setState({ hidden: waits, read: true });
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(waits)).catch(() => undefined);
}

void AsyncStorage.getItem(STORAGE_KEY)
  .catch(() => null)
  .then((text) => useHiddenLine.setState(({ hidden, read }) => ({ hidden: read ? hidden : parsed(text), read: true })));
