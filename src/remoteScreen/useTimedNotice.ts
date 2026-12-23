/**
 * Timed transient notice state (`string | null` or `boolean`) with automatic timeout cleanup on
 * re-trigger or unmount. Replaces hand-written `setState + useRef<Timeout>` pairs in the viewer.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

export function useTimedNotice(durationMs: number): {
  value: string | null;
  show: (text: string) => void;
  clear: () => void;
} {
  const [value, setValue] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setValue(null);
  }, []);

  const show = useCallback(
    (text: string) => {
      setValue(text);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setValue(null);
      }, durationMs);
    },
    [durationMs],
  );

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    },
    [],
  );

  return { value, show, clear };
}
