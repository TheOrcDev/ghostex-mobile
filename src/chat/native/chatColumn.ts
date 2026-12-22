/**
 * Where the transcript and the composer sit in the chat's column, for the composer's `room` and the
 * dock's height cap (`NativeChatScreen.tsx`).
 *
 * CDXC:SessionChat 2026-12-17 WHY:
 * GitHub #1803 (Android, "Maximum update depth exceeded" in the composer's `onLayout`): each part
 * used to store its own numbers from its own layout event, as a new object every time. When the
 * composer grew, the transcript's new bottom arrived before the composer's new top, so the rows
 * between them looked that much taller for a render, the composer was given that much less room and
 * changed height, and the same happened again the other way round. On a slow phone, where the two
 * events are handled apart, that never settled. So every layout event reads all the parts at once from
 * the same laid-out tree, and a change of a point or less (whole-point rounding) is no change.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ViewInstance } from 'react-native';

export type ChatColumnFrame = {
  readonly height: number;
  readonly transcriptTop: number;
  /** The height of the rows between the transcript and the composer (the dock, the working card, the cards). */
  readonly between: number;
  readonly composerHeight: number;
};

/** -1: not laid out yet. */
const UNMEASURED: ChatColumnFrame = { height: -1, transcriptTop: -1, between: -1, composerHeight: -1 };

const settled = (was: number, now: number): boolean => was >= 0 && Math.abs(was - now) <= 1;

/** Read the live views now, before React schedules the state update. */
export function measureChatColumn(
  column: Pick<ViewInstance, 'offsetHeight'>,
  transcript: Pick<ViewInstance, 'offsetTop' | 'offsetHeight'>,
  composer: Pick<ViewInstance, 'offsetTop' | 'offsetHeight'> | null,
) {
  const height = column.offsetHeight;
  const transcriptTop = transcript.offsetTop;
  const transcriptBottom = transcriptTop + transcript.offsetHeight;
  // Without a composer (a question card in its place) its last numbers stand.
  const box =
    composer === null
      ? null
      : {
          // React Native rounds each offset separately. Touching rows can read as a -1 gap,
          // which would collide with UNMEASURED and make every layout event replace the frame.
          between: Math.max(0, composer.offsetTop - transcriptBottom),
          composerHeight: composer.offsetHeight,
        };
  return (was: ChatColumnFrame): ChatColumnFrame => {
    const next = { ...was, height, transcriptTop, ...box };
    return settled(was.height, next.height) &&
      settled(was.transcriptTop, next.transcriptTop) &&
      (box === null || (settled(was.between, next.between) && settled(was.composerHeight, next.composerHeight)))
      ? was
      : next;
  };
}

// CDXC:SessionChat 2026-12-20 WHY: On iOS, rotating during a reconnect can deliver enough
// transcript and box events in one React update to hit the nested update limit (#1898).
// Read the latest layout once on the next frame, outside that commit, even during a long resize.
export function columnMeasurements(
  read: () => void,
  frames: Pick<typeof globalThis, 'requestAnimationFrame' | 'cancelAnimationFrame'> = globalThis,
) {
  let pending: number | null = null;
  return {
    measure() {
      if (pending !== null) return;
      pending = frames.requestAnimationFrame(() => {
        pending = null;
        read();
      });
    },
    cancel() {
      if (pending !== null) frames.cancelAnimationFrame(pending);
      pending = null;
    },
  };
}

export function useChatColumn() {
  const column = useRef<ViewInstance>(null);
  const transcript = useRef<ViewInstance>(null);
  const composer = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState(UNMEASURED);
  const measurements = useMemo(
    () =>
      columnMeasurements(() => {
        if (column.current === null || transcript.current === null) return;
        setFrame(measureChatColumn(column.current, transcript.current, composer.current));
      }),
    [],
  );
  useEffect(() => measurements.cancel, [measurements]);
  return { column, transcript, composer, frame, measure: measurements.measure };
}
