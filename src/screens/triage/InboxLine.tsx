/**
 * The way to Catch up: one line right above the Sessions screen's bottom bar that says what waits in the Inbox of every
 * project ("3 blocked, 4 pings", or its title when it is one thing). A tap starts the main Catch up at its first item,
 * without the start sheet of the Inbox. A swipe down hides it until something new waits. The list runs behind it and
 * scrolls clear of it.
 *
 * Its counts are those of the Catch up it opens (`inbox/list.ts` `inboxInOrder`), which goes past answers that were not
 * sent: with only those left the line says so and opens the Inbox. Sessions that wait with nothing in the
 * Inbox (`model.ts` `withoutInbox`) are not in Catch up, so they never count beside it: once only they are left, the line
 * says how many wait and opens the one, or the attention list the bell opens. What is finished has a line of its own once
 * nothing else waits. Nothing shows while nothing waits and nothing is finished.
 *
 * CDXC:Inbox 2026-12-26 DECISION: User, of the cards that stood here: "I'm thinking we take user directly to the bigger
 * catch up and not show these cards on the sessioms list". They picked "One line, then Catch up" (Q3037) over a card with
 * more buttons, a button in the bar, a round button, a line that pulls up, only the bell and a Catch up that opens by
 * itself, and asked for "usful text on the inbox line (like 3 blocked, 4 pings, etc...". It supersedes the card
 * stack of 2026-12-23 to 2026-12-25, and the Live page that grew out of a card. The Inbox itself is in the ☰ menu. The desktop keeps its row.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewInstance } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import type { FoldDivision } from '../../../modules/ghostex-native/src/GhostexNative.types';
import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { Glyph } from '../../chat/native/cards/icons';
import { useScreenGlassFills } from '../../chat/native/transcript/glassFills';
import {
  SWIPE_ACTIVATE_SLOP,
  SWIPE_FLICK_MIN_DISTANCE,
  SWIPE_FLICK_VELOCITY,
} from '../../components/common/HorizontalSwipe';
import { ChevronRightGlyph } from '../../components/sessions/icons';
import type { GhostexSession } from '../../contract/mobileSummary';
import { InboxCopy, TriageCopy } from '../../copy';
import '../../inbox/chatAnswers';
import { inboxInOrder, inboxItemKey, needsReply, plainTitle, type InboxEntry } from '../../inbox/list';
import { useInbox, useInboxStore } from '../../inbox/store';
import type { MachineRecord } from '../../machines/store';
import { attachSessionKey } from '../../terminal/sessions';
import { GhostexUiScale } from '../../theme/palette';
import type { SidebarAppearance } from '../../theme/sidebarAppearance';
import { useAppearanceIsLight } from '../../theme/useAppearance';
import { FloatingGlass, SIDE_GAP, useAboveBottomBar, useFloatingFrame } from '../sessions-screen/BottomBar';
import { sessionTitle } from '../sessions-screen/session-actions';
import { hideLine, useHiddenLine } from './hiddenLine';
import { cardPlace, foldInSection } from './layout';
import { isHidden, lineCounts, type HiddenLine } from './lineRules';
import { waitSignature, withoutInbox, type TriageWait } from './model';

/** The corners of your sent messages, whose look the line takes. */
const RADIUS = GhostexUiScale.chat;
const LINE_HEIGHT = 48;
/** The room between the line and the bar. */
const GAP = 8;
/** How far a slow drag hides it, and how far it has gone out of sight. */
const HIDE_DISTANCE = 28;
const FADE_DISTANCE = 44;
const BACK_MS = 180;

export type InboxLineProps = {
  /**
   * The list's waiting sessions with their computers, the one waiting longest first (`model.ts`): every computer's over
   * the one Project list and the Unified list, the selected computer's with a tab each, as the list's own filter leaves
   * them.
   */
  waiting: readonly TriageWait<MachineRecord>[];
  appearance: SidebarAppearance;
  /** The fold's divisions in window points (`useFoldDivisions`): half folded as a book the line keeps off the fold. */
  divisions?: readonly FoldDivision[];
  /** Opens the main Catch up at its first item. */
  onCatchUp: () => void;
  /** Opens the whole Inbox. */
  onInbox: () => void;
  /** Opens the Catch up over what is finished. */
  onFinished: () => void;
  /** Opens the one session that waits with nothing in the Inbox: the list row's own open. */
  onOpen: (machine: MachineRecord, session: GhostexSession) => void;
  /** Opens the attention list, for several of them. */
  onWaiting: () => void;
  /** The room the line takes above the bar, which the list and the message leave free; 0 while none shows. */
  onHeight: (height: number) => void;
};

type Line = { words: string; way: string; muted: boolean; waits: HiddenLine | null; open: () => void };

const printOf = (entries: readonly InboxEntry[]): HiddenLine =>
  Object.fromEntries(entries.map(({ project, item }) => [inboxItemKey(project.machineId, item), item.offer]));

export default function InboxLine({
  waiting: listed,
  appearance,
  divisions,
  onCatchUp,
  onInbox,
  onFinished,
  onOpen,
  onWaiting,
  onHeight,
}: InboxLineProps) {
  const inbox = useInbox();
  const listedItems = useMemo(() => inboxInOrder(inbox), [inbox]);
  const entries = listedItems.filter(({ item }) => needsReply(item));
  const unsent = listedItems.filter(({ item }) => !needsReply(item));
  const noInbox = useInboxStore((state) => state.without);
  // Until a computer's Inbox was read, its sessions may well be in it.
  const waiting = useMemo(
    () =>
      withoutInbox(listed, inbox).filter(
        ({ machine }) => inbox.machines.includes(machine.id) || noInbox[machine.id] === true,
      ),
    [inbox, listed, noInbox],
  );
  const { hidden, read } = useHiddenLine();
  const only = entries.length === 1 ? entries[0] : undefined;
  const one = only === undefined ? '' : plainTitle(only.item);
  const masked = useWasmMaskedTexts(useMemo(() => [one], [one]));

  const current = ((): Line | null => {
    if (entries.length > 0) {
      const { blocked, pings, review, suggestions } = lineCounts(entries);
      return {
        words: one.length > 0 ? masked(one) : InboxCopy.waits(blocked, pings, review, suggestions),
        way: InboxCopy.catchUp,
        muted: false,
        waits: printOf(entries),
        open: onCatchUp,
      };
    }
    if (unsent.length > 0) {
      return { words: InboxCopy.unsent(unsent.length), way: '', muted: false, waits: printOf(unsent), open: onInbox };
    }
    const first = waiting[0];
    if (first !== undefined) {
      return {
        words: waiting.length === 1 ? sessionTitle(first.session) : TriageCopy.waiting(waiting.length),
        way: waiting.length === 1 ? TriageCopy.waitsForYou : '',
        muted: false,
        waits: Object.fromEntries(
          waiting.map(({ machine, session, capabilities }) => [
            attachSessionKey(machine.id, session.sessionId),
            waitSignature(session, capabilities),
          ]),
        ),
        open: waiting.length === 1 ? () => onOpen(first.machine, first.session) : onWaiting,
      };
    }
    if (!inbox.loaded || inbox.finished === 0) return null;
    return {
      words: InboxCopy.emptyTitle,
      way: InboxCopy.finishedToSee(inbox.finished),
      muted: true,
      waits: null,
      open: onFinished,
    };
  })();
  // Until it is known what was hidden, a hidden line would show for a moment.
  const line = current === null || (current.waits !== null && (!read || isHidden(hidden, current.waits))) ? null : current;

  const shows = line !== null;
  const report = useRef(onHeight);
  report.current = onHeight;
  useEffect(() => report.current(shows ? LINE_HEIGHT + GAP : 0), [shows]);
  useEffect(() => () => report.current(0), []);

  const bottom = useAboveBottomBar();
  const { frame, onLayout } = useFloatingFrame(bottom);
  const windowSize = useWindowDimensions();
  const foot = useRef<ViewInstance>(null);
  const [left, setLeft] = useState(SIDE_GAP);
  const [width, setWidth] = useState(windowSize.width - 2 * SIDE_GAP);
  const place = cardPlace(width, foldInSection(divisions, left, width));

  return (
    <>
      <View
        ref={foot}
        pointerEvents="none"
        collapsable={false}
        style={[styles.foot, { bottom }]}
        onLayout={(event) => {
          onLayout(event);
          setWidth(event.nativeEvent.layout.width);
          foot.current?.measureInWindow((x) => setLeft(x));
        }}
      />
      {line === null ? null : (
        <Shown
          line={line}
          appearance={appearance}
          bottom={bottom}
          place={place}
          frame={frame === null ? null : { ...frame, x: frame.x + place.left, y: frame.y - LINE_HEIGHT }}
        />
      )}
    </>
  );
}

function Shown({
  line,
  appearance,
  bottom,
  place,
  frame,
}: {
  line: Line;
  appearance: SidebarAppearance;
  bottom: number;
  place: { left: number; width: number };
  frame: ReturnType<typeof useFloatingFrame>['frame'];
}) {
  // Under the glass, and all there is without an artwork.
  const solid = useScreenGlassFills(useAppearanceIsLight()).solid.userBubble;
  const reduceMotion = useReducedMotion();
  const down = useSharedValue(0);
  const latest = useRef(line.waits);
  latest.current = line.waits;
  const hide = useCallback((): void => {
    if (latest.current !== null) hideLine(latest.current);
  }, []);
  const pan = usePanGesture({
    enabled: line.waits !== null,
    maxPointers: 1,
    activeOffsetY: SWIPE_ACTIVATE_SLOP,
    failOffsetX: [-2 * SWIPE_ACTIVATE_SLOP, 2 * SWIPE_ACTIVATE_SLOP],
    onUpdate: (event) => {
      'worklet';
      down.value = Math.max(0, event.translationY);
    },
    onDeactivate: (event) => {
      'worklet';
      const away =
        event.translationY >= HIDE_DISTANCE ||
        (event.velocityY >= SWIPE_FLICK_VELOCITY && event.translationY >= SWIPE_FLICK_MIN_DISTANCE);
      if (event.canceled || !away || event.velocityY <= -SWIPE_FLICK_VELOCITY) {
        down.value = withTiming(0, { duration: reduceMotion ? 0 : BACK_MS });
        return;
      }
      down.value = withTiming(FADE_DISTANCE, { duration: reduceMotion ? 0 : BACK_MS }, () => runOnJS(hide)());
    },
  });
  // It fades before it reaches the bar, so nothing goes behind that.
  const goes = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - down.value / FADE_DISTANCE),
    transform: [{ translateY: Math.min(down.value, GAP) }],
  }));
  /** The artwork stays with the screen's while the line moves over it. */
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: -Math.min(down.value, GAP) }] }));
  const label = line.way.length > 0 ? `${line.words}, ${line.way}` : line.words;
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          styles.line,
          { bottom, left: SIDE_GAP + place.left, width: place.width, backgroundColor: solid },
          { borderColor: appearance.border },
          goes,
        ]}
      >
        <FloatingGlass frame={frame} slide={slide} border={1} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityActions={line.waits !== null ? [{ name: 'hide', label: InboxCopy.hideLine }] : []}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'hide') hide();
          }}
          testID="inbox-line"
          onPress={line.open}
          style={({ pressed }) => [styles.row, pressed ? { backgroundColor: appearance.cardActive } : null]}
        >
          <Glyph name="inbox" size={18} color={line.muted ? appearance.muted : appearance.foreground} />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[styles.words, { color: appearance.foreground }]}
          >
            {line.words}
          </Text>
          {line.way.length > 0 ? (
            <Text numberOfLines={1} style={[styles.way, { color: appearance.muted }]}>
              {line.way}
            </Text>
          ) : null}
          <ChevronRightGlyph size={14} color={appearance.mutedGlyph} />
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  foot: { position: 'absolute', left: SIDE_GAP, right: SIDE_GAP },
  line: { position: 'absolute', height: LINE_HEIGHT, borderRadius: RADIUS, borderWidth: 1, overflow: 'hidden' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  words: { flex: 1, minWidth: 0, marginLeft: 4, fontSize: 15, fontWeight: '500' },
  way: { fontSize: 13 },
});
