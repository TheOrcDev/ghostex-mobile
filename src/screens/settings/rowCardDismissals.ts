/**
 * The Settings warnings the user dismissed (`RowWithCard` in SettingsControls.tsx): each one folds into the yellow i
 * beside its setting's control, also after the app is opened again. Kept on this phone with AsyncStorage, as the
 * other "seen" and "hide this" notices are; a warning's key names its computer and what is wrong, so a different
 * problem shows its card again.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

const STORAGE_KEY = 'settings.dismissedRowCards.v1';
/** The newest keys kept; older dismissals show their card again, which is harmless. */
const MAX_KEYS = 200;

type DismissedRowCards = {
  /** False until the saved keys are read, so a dismissed warning never flashes open first. */
  loaded: boolean;
  keys: readonly string[];
};

export const useDismissedRowCards = create<DismissedRowCards>(() => ({ loaded: false, keys: [] }));

let reading = false;

/** Reads the saved keys once per run. */
export function loadDismissedRowCards(): void {
  if (reading) return;
  reading = true;
  void AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      const parsed: unknown = raw === null ? [] : JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : [];
    })
    .catch(() => [] as string[])
    .then((saved) => {
      // Keys dismissed while the read was running stay.
      const keys = unique([...saved, ...useDismissedRowCards.getState().keys]);
      useDismissedRowCards.setState({ loaded: true, keys });
    });
}

export function dismissRowCard(key: string): void {
  const keys = unique([...useDismissedRowCards.getState().keys.filter((known) => known !== key), key]);
  useDismissedRowCards.setState({ keys });
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(keys)).catch(() => undefined);
}

function unique(keys: readonly string[]): string[] {
  return [...new Set(keys)].slice(-MAX_KEYS);
}
