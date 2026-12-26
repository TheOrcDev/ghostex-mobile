/**
 * One notice on the shared card (`ToastSurface.tsx`): its kind's dot, at most two lines of words, and its action as the
 * word alone behind a thin divider (CDXC:AppModal 2026-12-22 in `toastLook.ts`). A swipe closes it, so no ✕ takes room
 * from the words. Words that need more end in "…" after a whole word, and a tap on them shows the rest. The action keeps its whole word at every text size:
 * where it would leave the words too little room, it stands below them.
 */

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native';

import { maskScreenTextAsync, useWasmMaskedText } from '../../broadcast/wasmMask';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { cutAtWord } from './cutAtWord';
import { ToastSurface } from './ToastSurface';
import { TOAST_DOT_SIZE, toastCardColors, toastDotColor } from './toastLook';
import { clearToast, NOTICE_WITH_BUTTON_MS, noticeShownMs, toastGone, type ShownNotice } from './toastStore';

const TITLE_SIZE = 14;
const DETAIL_SIZE = 13;
/** The share of the card's width an action may take beside the words, and about how wide a letter of it is. */
const ACTION_SHARE = 0.36;
const ACTION_LETTER = 8;
/** What is left of its time at least once a finger lets it go. */
const LEAST_LEFT_MS = 1500;

const DISMISS = [{ name: 'dismiss', label: 'Dismiss' }];

export function ToastCard({ shown, width }: { shown: ShownNotice; width: number }) {
  const { notice, leaving } = shown;
  const { id, action } = notice;
  const appearance = useAppearance();
  const { fontScale } = useWindowDimensions();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const comesIn = useRef(shown.shownAt === null).current;
  const [expanded, setExpanded] = useState(false);
  const [cut, setCut] = useState({ title: false, message: false });
  const isCut = cut.title || cut.message;

  // It leaves once its time is over; a finger on it stops the time.
  const endsAt = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const run = (): void => {
    hold();
    if (endsAt.current === null) return;
    timer.current = setTimeout(() => clearToast(id), Math.max(0, endsAt.current - Date.now()));
  };
  const start = useEffectEvent(() => {
    shown.shownAt ??= Date.now();
    const lasts = noticeShownMs(notice);
    endsAt.current = lasts === null ? null : shown.shownAt + lasts;
    run();
  });
  useEffect(() => {
    start();
    return hold;
  }, [id]);
  const stayAtLeast = (ms: number): void => {
    // Never one with a button: an answer can be taken back only as long as its Undo was to show.
    if (endsAt.current !== null && action === undefined) endsAt.current = Math.max(endsAt.current, Date.now() + ms);
    run();
  };

  const announce = useEffectEvent(() => {
    if (!comesIn || notice.announce !== true || Platform.OS !== 'ios') return;
    void maskScreenTextAsync(notice.title === undefined ? notice.message : `${notice.title}. ${notice.message}`, {
      chat: true,
    }).then((safe) => {
      // Not masked in time (null): nothing is announced rather than the raw words.
      if (safe !== null && safe.length > 0) AccessibilityInfo.announceForAccessibility(safe);
    });
  });
  useEffect(() => announce(), [id]);

  // A notice can quote agent text (a tapped answer, a session's title), so it is read as Markdown.
  const title = useWasmMaskedText(notice.title ?? '', { chat: true });
  const message = useWasmMaskedText(notice.message, { chat: true });
  const below = action !== undefined && action.label.length * ACTION_LETTER * fontScale > width * ACTION_SHARE;
  const buttons =
    action === undefined ? null : (
      <View style={[styles.buttons, below ? styles.buttonsBelow : null]}>
        {below ? null : <View style={styles.divider} />}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            action.onPress();
            clearToast(id);
          }}
          style={({ pressed }) => [styles.action, pressed ? styles.pressed : null]}
        >
          <Text numberOfLines={1} style={styles.actionText}>
            {action.label}
          </Text>
        </Pressable>
      </View>
    );
  return (
    <ToastSurface
      testID="toast"
      comesIn={comesIn}
      leaving={leaving}
      onGone={() => toastGone(id)}
      onHeld={(held) => (held ? hold() : stayAtLeast(LEAST_LEFT_MS))}
    >
      <View style={below ? null : styles.row}>
        <Pressable
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          // A screen reader cannot swipe the card away.
          accessibilityActions={DISMISS}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'dismiss') clearToast(id);
          }}
          onPress={
            isCut || expanded
              ? () => {
                  setExpanded((now) => !now);
                  stayAtLeast(NOTICE_WITH_BUTTON_MS);
                }
              : undefined
          }
          style={[styles.words, action !== undefined && !below ? styles.wordsBesideAction : null]}
        >
          <View style={styles.line}>
            <View
              style={[
                styles.dot,
                {
                  marginTop: (19 * fontScale - TOAST_DOT_SIZE) / 2,
                  backgroundColor: toastDotColor(notice.kind ?? (notice.error ? 'error' : 'success'), appearance.light),
                },
              ]}
            />
            <View style={styles.copy}>
              {notice.title === undefined ? null : (
                <ToastWords
                  text={title}
                  size={TITLE_SIZE * fontScale}
                  style={styles.title}
                  lines={expanded ? null : 1}
                  onCut={(is) => setCut((was) => (was.title === is ? was : { ...was, title: is }))}
                />
              )}
              <ToastWords
                text={message}
                size={(notice.title === undefined ? TITLE_SIZE : DETAIL_SIZE) * fontScale}
                style={notice.title === undefined ? styles.title : styles.detail}
                lines={expanded ? null : notice.title === undefined ? 2 : 1}
                onCut={(is) => setCut((was) => (was.message === is ? was : { ...was, message: is }))}
              />
            </View>
          </View>
        </Pressable>
        {buttons}
      </View>
    </ToastSurface>
  );
}

/** Text of at most `lines` lines (`null`: all of it), cut at the end of a word. */
function ToastWords({
  text,
  size,
  style,
  lines,
  onCut,
}: {
  text: string;
  /** The size its letters are drawn at, for the width of "…". */
  size: number;
  style: StyleProp<TextStyle>;
  lines: number | null;
  onCut: (cut: boolean) => void;
}) {
  const [room, setRoom] = useState(0);
  const [laidOut, setLaidOut] = useState<{ text: string; lines: { text: string; width: number }[] } | null>(null);
  const known = laidOut !== null && laidOut.text === text ? laidOut.lines : null;
  const most = lines ?? Infinity;
  const short = known === null || room === 0 || lines === null ? null : cutAtWord(known, most, room, size);
  const over = known !== null && lines !== null && known.length > lines;
  const report = useEffectEvent(onCut);
  useEffect(() => {
    // Shown in full it is still text that was cut: the next tap cuts it again.
    if (lines !== null && known !== null) report(over);
  }, [over, lines, known]);
  return (
    <View onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      {/* The whole text, unseen, for where its lines end. */}
      <Text
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[style, styles.unseen]}
        onTextLayout={(event) =>
          setLaidOut({ text, lines: event.nativeEvent.lines.map((line) => ({ text: line.text, width: line.width })) })
        }
      >
        {text}
      </Text>
      <Text accessibilityLabel={text} style={style} numberOfLines={lines ?? undefined} ellipsizeMode="tail">
        {short ?? text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  unseen: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
});

const createStyles = (appearance: Appearance) => {
  const colors = toastCardColors(appearance.light);
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    words: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 11,
      justifyContent: 'center',
    },
    wordsBesideAction: { flexBasis: 0, paddingRight: 10 },
    dot: { width: TOAST_DOT_SIZE, height: TOAST_DOT_SIZE, borderRadius: TOAST_DOT_SIZE / 2 },
    line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    copy: { flex: 1, minWidth: 0, gap: 1 },
    title: { color: colors.title, fontSize: TITLE_SIZE, lineHeight: 19, fontWeight: '600' },
    detail: { color: colors.detail, fontSize: DETAIL_SIZE, lineHeight: 18 },
    buttons: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, paddingRight: 8 },
    buttonsBelow: { justifyContent: 'flex-end', marginTop: -6, paddingBottom: 6 },
    divider: { width: StyleSheet.hairlineWidth * 2, height: 24, marginRight: 4, backgroundColor: colors.divider },
    action: {
      minHeight: 44,
      minWidth: 48,
      paddingHorizontal: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 14,
    },
    actionText: { color: colors.title, fontSize: 14, fontWeight: '600' },
    pressed: { backgroundColor: colors.pressed },
  });
};
