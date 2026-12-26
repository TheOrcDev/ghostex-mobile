/**
 * Catch up's cards on the phone (`InboxCatchUp.tsx`): each item is one card on the theme's
 * background, with the edges of blank cards under it, and a Live page's card grows until the page
 * fills the sheet above the buttons.
 *
 * CDXC:Coordinators 2026-12-24 SEE-ALSO: the user's picks (Cards; the page grows out of its card;
 * nothing about the next one, "even on mobile") are the DECISIONs in the Ghostex repo's
 * apps/desktop/src/app/native_chat/inbox_catch_up/look.rs, which draws the same cards.
 */

import {
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { visualPageAddress } from '../../../webPreview/machineLinks';
import { useChatGlassFills } from '../transcript/glassFills';
import { themedStyles, useTranscriptTheme, PROSE_SIZE } from '../transcript/theme';
import { Glyph } from './icons';
import { PageArtBackdropView } from './PageArtBackdropView';
import { usePageArtBackdrop, type SheetSize } from './pageArtBackdrop';
import { PageHostContext, PageSheet, type InlinePage, type PagePlace } from './PageSheet';

const ARRIVE_MS = 280;
const GROW_MS = 520;
/** A page whose card stands at full size from the start fades in over its title this fast (matching desktop `PAGE_SHOWS`). */
const PAGE_SHOWS_MS = 160;
/** A page taking longer than this shows "Opening the page…" under its title (matching desktop `CARD_SEEN_FOR`). */
const LATE_MS = 480;
/** A page that is slow to come does not hold its card small for longer than this. */
const GROW_ANYWAY_MS = 2_500;
const EASE = Easing.bezier(0.22, 1, 0.36, 1);
/** A page's card before it grows. */
const SMALL_HEIGHT = 168;
const HEAD_HEIGHT = 46;
const nowhere = () => undefined;

/** The light layer that lifts a page's card off the background. */
const pageWash = (light: boolean) => (light ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.034)');

/** Catch up's background, the one a Live page's own sheet has. `onSize` tells its size. */
export function CatchUpBackdrop({ open, onSize }: { open: boolean; onSize: (size: SheetSize) => void }) {
  const P = useTranscriptTheme();
  const window = useWindowDimensions();
  const [size, setSize] = useState<SheetSize | null>(null);
  const art = usePageArtBackdrop({
    open,
    light: P.light,
    baseColor: P.background,
    sheetSize: size ?? window,
    pageOrigin: { x: 0, y: 0 },
  });
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: P.background }]}
      onLayout={({ nativeEvent: { layout } }) => {
        const next = { width: layout.width, height: layout.height };
        setSize(next);
        onSize(next);
      }}
    >
      <PageArtBackdropView art={art} />
    </View>
  );
}

/**
 * Opaque deck-aligned backdrop placed at `zIndex: 1` between hidden preloaded WebViews (`zIndex: 0`)
 * and the active Catch-up item (`zIndex: 2`). Keeping hidden WebViews inside the viewport behind this
 * cover avoids off-screen tile eviction on Android Chromium and iOS WKWebView so promoted pages paint
 * all tiles on frame 1 with zero visual bleed-through on both solid and blurred-art themes.
 */
export function CatchUpDeckCover({
  sheetSize,
  origin,
}: {
  sheetSize: SheetSize | null;
  origin: { x: number; y: number };
}) {
  const P = useTranscriptTheme();
  const window = useWindowDimensions();
  const sheet = sheetSize ?? window;
  const art = usePageArtBackdrop({
    open: true,
    light: P.light,
    baseColor: P.background,
    sheetSize: sheet,
    pageOrigin: { x: 0, y: 0 },
  });
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: P.background, zIndex: 1, overflow: 'hidden' }]}
    >
      <View
        style={{
          position: 'absolute',
          left: -origin.x,
          top: -origin.y,
          width: sheet.width,
          height: sheet.height,
        }}
      >
        <PageArtBackdropView art={art} />
      </View>
    </View>
  );
}

/** The blank cards' edges under a card, for as many as are `left` after it. */
function Behind({ left }: { left: number }) {
  const styles = useStyles();
  return (
    <View pointerEvents="none">
      {left > 0 ? <View style={[styles.behind, styles.behindOne]} /> : null}
      {left > 1 ? <View style={[styles.behind, styles.behindTwo]} /> : null}
    </View>
  );
}

function useArrive(skip = false) {
  const still = useReducedMotion();
  const immediate = still || skip;
  const came = useSharedValue(immediate ? 1 : 0);
  const wasSkipped = useRef(immediate);
  useLayoutEffect(() => {
    if (immediate) {
      came.value = 1;
    } else {
      if (wasSkipped.current) came.value = 0;
      came.value = withTiming(1, { duration: ARRIVE_MS, easing: EASE });
    }
    wasSkipped.current = immediate;
  }, [came, immediate]);
  return useAnimatedStyle(() => ({
    opacity: came.value,
    transform: [{ translateY: (1 - came.value) * 22 }, { scale: 0.97 + came.value * 0.03 }],
  }));
}

/** One item's card. Give it the item's key, so the next item's card comes in anew. */
export function DeckCard({ left, children }: { left: number; children: ReactNode }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const arrive = useArrive();
  // The Inbox's own fill, your sent messages' (`glassFills.ts`).
  const fill = useChatGlassFills(P).userBubble;
  return (
    <Animated.View style={arrive}>
      <View style={[styles.card, { backgroundColor: fill }]}>{children}</View>
      <Behind left={left} />
    </Animated.View>
  );
}

/** A Live page's card: its title, then the page in its place, growing to the whole room once the page is laid out (or standing at full size at once when preloaded or stepping page-to-page). */
export function DeckPageCard({
  url,
  title,
  meta,
  above,
  sheetSize,
  roomSize,
  origin,
  leaving,
  atOnce = false,
  preloaded = false,
  waiting = false,
  onReady: notifyReady,
  onOpenFull,
  draw,
}: {
  url: string;
  title: string;
  meta: string;
  /** Lines between the title and the page: a notice, "You asked for this". */
  above: ReactNode;
  sheetSize: SheetSize | null;
  /** Optional already-measured deck room size so the WebView mounts without an extra layout pass. */
  roomSize?: SheetSize | null;
  /** The deck's corner in the sheet. */
  origin: { x: number; y: number };
  leaving: RefObject<(() => Promise<void>) | null>;
  /** Stands at full card size from frame 1 (first page, picked from list, or following another Live page). */
  atOnce?: boolean;
  /** Already laid out ahead of time before becoming visible: reveals on frame 1 with zero wait or grow. */
  preloaded?: boolean;
  /** Mounted hidden in the preload pool: laid out at full size with no arrival/grow animation yet. */
  waiting?: boolean;
  /** Notifies the caller once the page is ready (or failed to load). */
  onReady?: () => void;
  onOpenFull?: () => void;
  /**
   * Draws the page itself where this chat's page would be drawn, for a Catch up outside a chat (`screens/inbox/`):
   * at its place, with how far it has come in and the line over it, which holds the page's own buttons.
   */
  draw?: (page: { inside: PagePlace; shown: InlinePage['shown']; head: InlinePage['head'] }) => ReactNode;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const host = useContext(PageHostContext);
  const page = useMemo(() => visualPageAddress(url), [url]);
  const still = useReducedMotion();
  const skipArrive = waiting || atOnce;
  const arrive = useArrive(skipArrive);
  const [measuredRoom, setMeasuredRoom] = useState<SheetSize | null>(null);
  const room = roomSize !== undefined && roomSize !== null ? roomSize : measuredRoom;
  const [head, setHead] = useState(HEAD_HEIGHT);
  const [ready, setReady] = useState(preloaded);
  const [late, setLate] = useState(false);
  const fullNow = waiting || atOnce || still;
  const grown = useSharedValue(fullNow ? 1 : 0);
  const revealed = useSharedValue(preloaded ? 1 : 0);

  const onReady = useCallback(() => {
    setReady(true);
    notifyReady?.();
  }, [notifyReady]);

  // If promoted from waiting already ready (`preloaded`), mark ready synchronously before paint.
  useLayoutEffect(() => {
    if (preloaded) setReady(true);
  }, [preloaded]);

  // Only arm the grow-anyway and "Opening the page…" timers while the page is actually on screen.
  useEffect(() => {
    if (waiting || ready) {
      setLate(false);
      return undefined;
    }
    const lateTimer = setTimeout(() => setLate(true), LATE_MS);
    const giveUpTimer = setTimeout(onReady, GROW_ANYWAY_MS);
    return () => {
      clearTimeout(lateTimer);
      clearTimeout(giveUpTimer);
    };
  }, [waiting, ready, onReady]);

  const wasWaitingRef = useRef(waiting);
  useLayoutEffect(() => {
    const wasWaiting = wasWaitingRef.current;
    wasWaitingRef.current = waiting;
    const isReady = ready || preloaded;
    if (waiting) {
      grown.value = 1;
      revealed.value = isReady ? 1 : 0;
      return;
    }
    if (atOnce || still) {
      grown.value = 1;
      if (preloaded || (isReady && still)) {
        revealed.value = 1;
      } else if (isReady) {
        revealed.value = withTiming(1, { duration: PAGE_SHOWS_MS, easing: EASE });
      } else {
        revealed.value = 0;
      }
      return;
    }
    // Growing from a non-page card: start growing before frame 1 paints (zero wait/flash if preloaded).
    if (wasWaiting) grown.value = 0;
    if (isReady) {
      revealed.value = 1;
      grown.value = withTiming(1, { duration: GROW_MS, easing: EASE });
    } else {
      grown.value = 0;
      revealed.value = 0;
    }
  }, [waiting, atOnce, preloaded, ready, grown, revealed, still]);

  const width = room?.width ?? 0;
  const height = room?.height ?? 0;
  // The page keeps its full size from the start, so growing its card never lays it out again.
  const full = { x: 8, y: 0, width: Math.max(0, width - 16), height: Math.max(0, height - 4) };
  const small = Math.min(full.height, SMALL_HEIGHT);
  const card = useAnimatedStyle(() => {
    const at = grown.value;
    const between = (from: number, to: number) => from + (to - from) * at;
    return {
      left: between(14, full.x),
      top: between((full.height - small) / 2, full.y),
      width: between(width - 28, full.width),
      height: between(small, full.height),
    };
  }, [width, full.x, full.y, full.width, full.height, small]);
  const shown = useAnimatedStyle(
    () => ({
      opacity: waiting || (atOnce && preloaded) ? 1 : atOnce ? revealed.value : Math.min(1, grown.value * 2),
    }),
    [waiting, atOnce, preloaded],
  );
  const headWidth = useAnimatedStyle(() => ({ width: width - 30 + (full.width + 28 - width) * grown.value }), [
    width,
    full.width,
  ]);
  const top = (tools: ReactNode) => (
    <Animated.View style={headWidth} onLayout={({ nativeEvent: { layout } }) => setHead(layout.height)}>
      <View style={styles.pageHead}>
        <Text style={styles.pageMeta} numberOfLines={1}>
          {meta}
        </Text>
        {tools}
      </View>
      {above}
    </Animated.View>
  );
  const titleOverlay = useAnimatedStyle(
    () => ({
      opacity: atOnce && preloaded ? 0 : atOnce ? 1 - revealed.value : 1 - Math.min(1, grown.value * 3),
    }),
    [atOnce, preloaded],
  );
  const place: PagePlace | null =
    sheetSize === null
      ? null
      : {
          sheetSize,
          // The card's border is one point.
          pageOrigin: { x: origin.x + full.x + 1, y: origin.y + full.y + 1 + head },
          wash: pageWash(P.light),
          onReady,
          leaving,
        };
  return (
    <Animated.View
      style={[styles.deck, arrive]}
      onLayout={({ nativeEvent: { layout } }) =>
        setMeasuredRoom((prev) =>
          prev?.width === layout.width && prev.height === layout.height
            ? prev
            : { width: layout.width, height: layout.height },
        )
      }
    >
      {room !== null && (host !== null || draw !== undefined) ? (
        <Animated.View style={[styles.pageCard, { backgroundColor: pageWash(P.light) }, card]}>
          {draw !== undefined ? (
            <View style={{ position: 'absolute', left: 0, top: 0, width: full.width - 2, height: full.height - 2 }}>
              {place !== null ? draw({ inside: place, shown, head: top }) : top(null)}
            </View>
          ) : (
            <>
              {top(
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open page"
                  hitSlop={8}
                  onPress={onOpenFull}
                  style={({ pressed }) => [styles.pageOpen, pressed && { backgroundColor: P.ink(0.08) }]}
                >
                  <Glyph name="external-link" size={16} color={P.cardMuted} />
                </Pressable>,
              )}
              <Animated.View
                style={[
                  {
                    position: 'absolute',
                    left: 0,
                    top: head,
                    width: full.width,
                    height: Math.max(0, full.height - head),
                  },
                  shown,
                ]}
              >
                {place !== null && host !== null ? (
                  <PageSheet
                    chat={host.chat}
                    machine={host.machine}
                    page={page}
                    sentFrom={host.sentFrom}
                    starredPages={host.starredPages}
                    onClose={nowhere}
                    onOpenLink={host.onOpenLink}
                    inside={place}
                  />
                ) : null}
              </Animated.View>
            </>
          )}
          {waiting ? null : (
            <Animated.View pointerEvents="none" style={[styles.waiting, { top: head }, titleOverlay]}>
              <Text style={styles.pageTitle} numberOfLines={3}>
                {title}
              </Text>
              {atOnce && late && !ready ? <Text style={styles.pageOpening}>Opening the page…</Text> : null}
            </Animated.View>
          )}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const useStyles = themedStyles((P) => ({
  card: {
    marginHorizontal: 14,
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 20,
    borderRadius: 18,
  },
  behind: {
    height: 9,
    borderWidth: 1,
    borderTopWidth: 0,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
    borderColor: P.ink(P.light ? 0.1 : 0.08),
  },
  behindOne: { marginHorizontal: 28, backgroundColor: P.light ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.055)' },
  behindTwo: { marginHorizontal: 42, backgroundColor: P.light ? 'rgba(255,255,255,0.27)' : 'rgba(255,255,255,0.034)' },
  deck: { flex: 1 },
  pageCard: {
    position: 'absolute',
    overflow: 'hidden',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.ink(P.light ? 0.12 : 0.1),
  },
  pageHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: HEAD_HEIGHT, paddingLeft: 16, paddingRight: 8 },
  // As a card's title (InboxCatchUp.tsx `askTitle`): it gives way to the page's own.
  pageTitle: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: P.foreground },
  pageOpening: { marginTop: 8, fontSize: PROSE_SIZE, lineHeight: 20, color: P.cardMuted },
  pageMeta: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, color: P.cardMuted },
  pageOpen: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  waiting: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 17, paddingTop: 4 },
}));
