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

import { useCallback, useRef, useState } from 'react';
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

export function useChatColumn() {
  const column = useRef<ViewInstance>(null);
  const transcript = useRef<ViewInstance>(null);
  const composer = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState(UNMEASURED);
  /** For the `onLayout` of each of the three. */
  const measure = useCallback((): void => {
    if (column.current === null || transcript.current === null) return;
    const height = column.current.offsetHeight;
    const transcriptTop = transcript.current.offsetTop;
    const transcriptBottom = transcriptTop + transcript.current.offsetHeight;
    // Without a composer (a question card in its place) its last numbers stand.
    const box =
      composer.current === null
        ? null
        : {
            between: composer.current.offsetTop - transcriptBottom,
            composerHeight: composer.current.offsetHeight,
          };
    setFrame((was) => {
      const next = { ...was, height, transcriptTop, ...box };
      return settled(was.height, next.height) &&
        settled(was.transcriptTop, next.transcriptTop) &&
        (box === null || (settled(was.between, next.between) && settled(was.composerHeight, next.composerHeight)))
        ? was
        : next;
    });
  }, []);
  return { column, transcript, composer, frame, measure };
}
