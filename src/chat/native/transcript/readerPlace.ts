/**
 * Keeping a reader who scrolled up where they are while the rows below or around them are replaced.
 *
 * CDXC:SessionChat 2026-12-17 WHY:
 * Issue #1163 (reopened): on the iPhone the chat jumped back to the prompt while a reply streamed, though the reader
 * had scrolled up to read. The inverted list holds the rows on screen still with `maintainVisibleContentPosition`,
 * which keeps one row (the first that starts on screen) in place; when that row is replaced rather than changed (a
 * turn folding into its summary, Quiet View regrouping a running stretch, a new turn starting right after), nothing
 * is kept and the list keeps its distance from the bottom instead, which lands on older rows such as the prompt.
 * Desktop had the same jump and fixed it in `SplicedHeight` (`native_chat/scroll_bottom.rs`, issue #781). Here, while
 * the reader is away from the bottom, the rows on screen and where they sat are noted whenever the list settles, and
 * after rows were added, removed or replaced the one nearest the middle of the screen that is still there is put
 * back where it was. Nothing moves while the reader drags or the list coasts, while a long reply is held at its top
 * (`replyArrival.ts`), or at the bottom, where new rows are followed as before; Scroll to bottom, or scrolling back
 * down, follows the newest rows again.
 */

import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import type { FlatList, ViewInstance } from 'react-native';

/** How long after rows changed the list may still lay them out, putting the row back on each change of its size. */
const SETTLE_MS = 700;
/** How soon after the list moved by itself the rows on screen are noted again. */
const NOTE_AFTER_MS = 200;

type Mark = { key: string; top: number };

export function useReaderPlace({
  enabled,
  rowKeys,
  listRef,
  listOffset,
  rootRef,
  edge,
  replyHeld,
  onAnchorNoted,
}: {
  enabled: boolean;
  /** The rows' keys in transcript order. */
  rowKeys: readonly string[];
  listRef: RefObject<FlatList<never> | FlatList<any> | null>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The list's offset from the bottom (inverted), kept by its scroll handler. */
  listOffset: RefObject<number>;
  rootRef: RefObject<ViewInstance | null>;
  /** How close to the bottom still counts as the bottom. */
  edge: number;
  /** A long reply is held at its top: that hold moves the list, not this. */
  replyHeld: () => boolean;
  /** Called when the middle visible row is measured relative to the list viewport top. */
  onAnchorNoted?: (anchor: { key: string; topFromList: number } | null) => void;
}) {
  const views = useRef(new Map<string, ViewInstance>()).current;
  const refs = useRef(new Map<string, (view: ViewInstance | null) => void>()).current;
  const visible = useRef<string[]>([]);
  const marks = useRef<Mark[]>([]);
  const touching = useRef(false);
  const coasting = useRef(false);
  const settlingUntil = useRef(0);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Streaming changes the rows on every frame but rarely their keys: only a change of keys is a replacement.
  const keysRef = useRef(rowKeys);
  if (!sameKeys(keysRef.current, rowKeys)) keysRef.current = rowKeys;
  const stableKeys = keysRef.current;

  const away = (): boolean => enabled && listOffset.current > edge && !replyHeld();

  const onAnchorNotedRef = useRef(onAnchorNoted);
  onAnchorNotedRef.current = onAnchorNoted;

  /** Notes the rows on screen and where they sit, nearest the screen's middle first. */
  const note = useCallback(() => {
    if (!away() || Date.now() < settlingUntil.current) {
      if (!away()) onAnchorNotedRef.current?.(null);
      return;
    }
    const root = rootRef.current;
    const keys = visible.current.filter((key) => views.has(key));
    if (root === null || keys.length === 0) {
      marks.current = [];
      onAnchorNotedRef.current?.(null);
      return;
    }
    root.measureInWindow((_x, listTop, _width, listHeight) => {
      const middle = listTop + listHeight / 2;
      const found: (Mark & { distance: number })[] = [];
      let left = keys.length;
      const done = (): void => {
        left -= 1;
        if (left > 0) return;
        const sorted = found.sort((a, b) => a.distance - b.distance);
        marks.current = sorted.map(({ key, top }) => ({ key, top }));
        const first = sorted[0];
        onAnchorNotedRef.current?.(first ? { key: first.key, topFromList: first.top - listTop } : null);
      };
      for (const key of keys) {
        const view = views.get(key);
        if (view === undefined) {
          done();
          continue;
        }
        view.measureInWindow((_rx, top, _rw, height) => {
          if (height > 0 && top < listTop + listHeight && top + height > listTop) {
            found.push({ key, top, distance: Math.abs(top + height / 2 - middle) });
          }
          done();
        });
      }
    });
  }, [enabled, edge]); // eslint-disable-line react-hooks/exhaustive-deps

  const noteSoon = useCallback(() => {
    if (noteTimer.current !== null) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => {
      noteTimer.current = null;
      note();
    }, NOTE_AFTER_MS);
  }, [note]);

  /** Puts the noted row that is still there back where it sat. */
  const putBack = useCallback(() => {
    if (!away() || touching.current || coasting.current || Date.now() > settlingUntil.current) return;
    const mark = marks.current.find((entry) => views.has(entry.key));
    const view = mark === undefined ? undefined : views.get(mark.key);
    if (mark === undefined || view === undefined) return;
    view.measureInWindow((_x, top, _width, height) => {
      if (height <= 0 || !away()) return;
      // Inverted: a larger offset moves the rows down the screen.
      const moved = mark.top - top;
      if (Math.abs(moved) < 1) return;
      const offset = Math.max(0, listOffset.current + moved);
      listOffset.current = offset;
      listRef.current?.scrollToOffset({ offset, animated: false });
    });
  }, [enabled, edge]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rows added, removed or replaced: put the reader's row back as the list lays them out, then note again.
  const previousKeys = useRef<readonly string[]>(stableKeys);
  useEffect(() => {
    const before = previousKeys.current;
    previousKeys.current = stableKeys;
    if (!enabled || before === stableKeys || !away() || marks.current.length === 0) return;
    settlingUntil.current = Date.now() + SETTLE_MS;
    const frame = requestAnimationFrame(putBack);
    const settled = setTimeout(() => {
      settlingUntil.current = 0;
      note();
    }, SETTLE_MS + 16);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settled);
      settlingUntil.current = 0;
    };
  }, [stableKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      if (noteTimer.current !== null) clearTimeout(noteTimer.current);
    },
    [],
  );

  /** A stable ref callback per row key, so a memoized row does not render again for it. */
  const rowRef = useCallback(
    (key: string) => {
      let ref = refs.get(key);
      if (ref === undefined) {
        ref = (view: ViewInstance | null) => {
          if (view === null) views.delete(key);
          else views.set(key, view);
        };
        refs.set(key, ref);
      }
      return ref;
    },
    [refs, views],
  );

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: readonly { key: string }[] }) => {
    visible.current = viewableItems.map((token) => token.key);
  }).current;

  const onDragStart = useCallback(() => {
    touching.current = true;
    settlingUntil.current = 0;
  }, []);
  const onDragEnd = useCallback(() => {
    touching.current = false;
    noteSoon();
  }, [noteSoon]);
  const onCoastStart = useCallback(() => {
    coasting.current = true;
  }, []);
  const onCoastEnd = useCallback(() => {
    coasting.current = false;
    noteSoon();
  }, [noteSoon]);

  const viewForKey = useCallback((key: string): ViewInstance | undefined => views.get(key), [views]);

  return useMemo(
    () => ({
      rowRef,
      viewForKey,
      onViewableItemsChanged,
      /** The list moved (by the reader, a jump or the list keeping its rows still): note the rows again soon. */
      onScroll: noteSoon,
      onDragStart,
      onDragEnd,
      onCoastStart,
      onCoastEnd,
      /** The list's content changed size: while rows that just changed are laid out, put the reader's row back. */
      onContentSizeChange: putBack,
    }),
    [noteSoon, onCoastEnd, onCoastStart, onDragEnd, onDragStart, onViewableItemsChanged, putBack, rowRef, viewForKey],
  );
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return false;
  return true;
}
