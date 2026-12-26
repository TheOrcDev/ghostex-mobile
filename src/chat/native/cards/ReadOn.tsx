/**
 * A scrolled part of Catch up that says when it goes on below: its end fades out under a More
 * button, which scrolls on. A chat's Catch up (`InboxCatchUp.tsx`) and the full Inbox's
 * (`screens/inbox/`) use it for a card's text and for the answers.
 *
 * CDXC:Coordinators 2026-12-26 SEE-ALSO: the user's decision ("so the text shows that more when
 * there isn't space", with the answers side by side where the window is low) is in the Ghostex repo's
 * apps/desktop/src/app/native_chat/inbox_catch_up/low_room.rs, which draws the same on the desktop.
 */

import { type ReactNode, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, type StyleProp, Text, View, type ViewStyle, useWindowDimensions } from 'react-native';

import { InboxCopy } from '../../../copy';
import { VerticalFade } from '../transcript/verticalFade';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';

/** A phone on its side is lower than this, and no other window is. */
const LOW_WINDOW = 500;
const FADE = 52;

/** Whether the window has room for little more than a title over a list of answers. */
export function useLowWindow(): boolean {
  return useWindowDimensions().height < LOW_WINDOW;
}

/** How many answers share a line of a low window: all up to four when their words are short, else two. */
export function answersPerLine(answers: { label: string; more: string }[]): number {
  const short = answers.every(({ label, more }) => label.length <= 26 && more.length <= 64);
  return Math.min(answers.length, short && answers.length <= 4 ? 4 : 2);
}

/** The answers as lines of `perLine`; each needs a `flex` of its own to share its line. */
export function answerLines(answers: ReactNode[], perLine: number): ReactNode[] {
  if (perLine < 2) return answers;
  const lines: ReactNode[] = [];
  for (let at = 0; at < answers.length; at += perLine) {
    lines.push(
      <View key={at} style={{ flexDirection: 'row', alignItems: 'stretch', gap: 8 }}>
        {answers.slice(at, at + perLine)}
      </View>,
    );
  }
  return lines;
}

export function ReadOn({
  style,
  contentContainerStyle,
  edge,
  column,
  children,
}: {
  /** Its place: it fills it, or is as tall as its content up to a `maxHeight`. */
  style: StyleProp<ViewStyle>;
  contentContainerStyle: StyleProp<ViewStyle>;
  /** The empty edge under the content's last line, which is nothing to scroll to. */
  edge: number;
  /** How wide its cards or answers get at most, where they do not fill it. */
  column?: number;
  children: ReactNode;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const scroll = useRef<ScrollViewInstance>(null);
  const place = useRef({ top: 0, seen: 0, all: 0 });
  const [more, setMore] = useState(false);
  const moved = (now: Partial<typeof place.current>) => {
    Object.assign(place.current, now);
    const { top, seen, all } = place.current;
    setMore(seen > 0 && all - seen - top > edge);
  };
  return (
    <View style={style}>
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={contentContainerStyle}
        alwaysBounceVertical={false}
        scrollEventThrottle={32}
        onLayout={({ nativeEvent }) => moved({ seen: nativeEvent.layout.height })}
        onContentSizeChange={(_, all) => moved({ all })}
        onScroll={({ nativeEvent }) => moved({ top: nativeEvent.contentOffset.y })}
      >
        {children}
      </ScrollView>
      {more ? (
        <View pointerEvents="box-none" style={styles.end}>
          <View style={styles.under}>
            <VerticalFade id="readOn" color={P.background} from={0} to={0.9} style={[styles.fade, { maxWidth: column }]} />
          </View>
          <Pressable
            testID="catch-up-more"
            accessibilityRole="button"
            accessibilityLabel={InboxCopy.more}
            hitSlop={{ top: 10, bottom: 6, left: 14, right: 14 }}
            onPress={() => {
              const { top, seen } = place.current;
              scroll.current?.scrollTo({ y: top + Math.max(seen - FADE, FADE), animated: true });
            }}
            style={styles.more}
          >
            {({ pressed }) => (
              <View style={[styles.moreFill, { backgroundColor: pressed ? P.neutralFillPressed : P.neutralFill }]}>
                <Text style={styles.moreText}>{InboxCopy.more}</Text>
                <Glyph name="chevron-down" size={13} color={P.foreground} />
              </View>
            )}
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  scroll: { flexGrow: 1, flexShrink: 1 },
  end: { position: 'absolute', left: 0, right: 0, bottom: 0, height: FADE, alignItems: 'center', justifyContent: 'flex-end' },
  // As wide as the cards and the answers, so it reads as theirs.
  under: { position: 'absolute', left: 14, right: 14, top: 0, bottom: 0, alignItems: 'center' },
  fade: { width: '100%', height: '100%' },
  more: { marginBottom: 4, borderRadius: 13, overflow: 'hidden', backgroundColor: P.background },
  moreFill: { height: 26, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 12, paddingRight: 9 },
  moreText: { fontSize: 13, fontWeight: '500', color: P.foreground },
}));
