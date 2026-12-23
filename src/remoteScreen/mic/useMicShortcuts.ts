/**
 * AsyncStorage-backed per-computer shortcuts hook (`MicHoldBar` / `MicShortcutsSheet`).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  MAX_MIC_SHORTCUTS,
  applyMicShortcutEdit,
  micShortcutsDismissedStorageKey,
  micShortcutsStorageKey,
  normalizeMicShortcuts,
  parseDismissedJson,
  parseMicShortcutsJson,
  resolveMicShortcuts,
  type ComputerVoiceShortcut,
  type MicShortcut,
} from './micShortcutsModel';

export type UseMicShortcutsResult = {
  shortcuts: MicShortcut[];
  loaded: boolean;
  saveShortcuts: (next: readonly MicShortcut[]) => void;
};

/**
 * @param computer The computer's voice app shortcuts (`voiceShortcuts`), or `null` while it has
 *   not said (the phone's own list shows).
 */
export function useMicShortcuts(
  computerId: string,
  computer: readonly ComputerVoiceShortcut[] | null = null,
): UseMicShortcutsResult {
  const storageKey = micShortcutsStorageKey(computerId);
  const dismissedKey = micShortcutsDismissedStorageKey(computerId);
  const [stored, setStored] = useState<MicShortcut[] | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setStored(null);
    setDismissed([]);

    void Promise.all([AsyncStorage.getItem(storageKey), AsyncStorage.getItem(dismissedKey)])
      .then(([raw, rawDismissed]) => {
        if (cancelled) return;
        setStored(parseMicShortcutsJson(raw));
        setDismissed(parseDismissedJson(rawDismissed));
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [storageKey, dismissedKey]);

  const shortcuts = useMemo(() => resolveMicShortcuts(stored, dismissed, computer), [stored, dismissed, computer]);
  const shownRef = useRef(shortcuts);
  shownRef.current = shortcuts;
  const dismissedRef = useRef(dismissed);
  dismissedRef.current = dismissed;

  const saveShortcuts = useCallback(
    (next: readonly MicShortcut[]) => {
      const edit = applyMicShortcutEdit(
        shownRef.current,
        normalizeMicShortcuts(next).slice(0, MAX_MIC_SHORTCUTS),
        dismissedRef.current,
      );
      setStored(edit.stored);
      setDismissed(edit.dismissed);
      void AsyncStorage.setItem(storageKey, JSON.stringify(edit.stored)).catch(() => {
        // Storage write failure shouldn't break interactive editing.
      });
      void AsyncStorage.setItem(dismissedKey, JSON.stringify(edit.dismissed)).catch(() => {});
    },
    [storageKey, dismissedKey],
  );

  return { shortcuts, loaded, saveShortcuts };
}
