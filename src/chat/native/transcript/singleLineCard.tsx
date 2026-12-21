/**
 * Every transcript card that folds to one line: the "Worked for 12s" / "Previous turn" fold
 * (`TranscriptItemRow.tsx`), the Message from / Message to / subagent reply cards
 * (`AgentMessageCards.tsx`), the answered question form (`QuestionForm.tsx`) and the "You answered"
 * receipts (`cards/QuestionExchangeCards.tsx`), and the running turn's "Thinking…" card (`MessageRow.tsx`). They are 36pt tall
 * with no fill and no visible border (`singleLineShell`), an opened card's body indented under its
 * header with a hairline on its left (`singleLineOpenBody`), and title in the fold's type. None draws a chevron (the whole card opens and
 * closes), and every status on the right is a `SingleLinePill` shaped like the fold's "1 tool call",
 * in its own colour. The fold leads with a clock `SingleLineTile` wearing a green check badge, the
 * question cards with a question-bubble tile; the agent mark on "Message from" is the same size and
 * wears the same `SingleLineBadge`, so the left icons line up.
 *
 * CDXC:SessionChat 2026-10-18 SEE-ALSO:
 * The values are `packages/gx-chat-core/visual/single-line-card.json`, which the desktop reads in
 * `apps/desktop/src/app/native_chat/cards.rs` (`SINGLE_LINE_CARD`, where the user's decision is).
 * Change them together. The phone keeps its fold's own fill (`ink(0.025)`), not the desktop's
 * input tone.
 */

import { useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Glyph, type GlyphName } from './icons';
import { FoldInside } from './state';
import { useTranscriptTheme, type TranscriptTheme } from './theme';

export const SINGLE_LINE_CARD = {
  height: 36,
  radius: 10,
  paddingX: 8,
  titleSize: 14,
  titleLineHeight: 20,
  titleWeight: '500' as TextStyle['fontWeight'],
  /** The least the name in a title keeps before the time, then the name's marks, step aside. */
  nameMin: 40,
  borderAlpha: 0.06,
  pill: { paddingX: 8, paddingY: 2, gap: 5, textSize: 11.5, lineHeight: 16, iconSize: 12, borderAlpha: 0.1 },
  tile: {
    size: 22,
    radius: 6,
    glyphSize: 13,
    fillAlpha: 0.05,
    glyphAlpha: 0.8,
    numberSize: 11,
    numberWeight: '600' as TextStyle['fontWeight'],
  },
  badge: {
    size: 10,
    ring: 2,
    offset: -3,
    glyphSize: 5,
    fill: '#16a34a',
    errorFill: '#dc2626',
    askFill: '#F472B6',
    askInk: '#161616',
  },
};

/** The gap between a one-line card's row parts: its tile, title, time and pills. */
export const TITLE_ROW_GAP = 10;

/** What a one-line card's title keeps on its row (`singleLineTitleFit`). */
export type TitleFit = { showTime: boolean; showMarks: boolean };

/**
 * What a title that names something (a "Message from" card's session, a work item card's item)
 * keeps on a tight row. `room` is the title's width with the time stepped aside (null before it is
 * laid out, when everything shows and the title clips); `lead` is the words before the name with
 * their gap, `time` the time's own width (0 with none), `marks` the name's logo, state dot and
 * computer icon with their gaps. Desktop `SingleLineCard::title_fit` (cards.rs).
 *
 * CDXC:SessionChat 2026-11-15 DECISION: User, picking Q3300 A on the event cards page
 * (~/.local/share/agent-work/Ghostex/chat-event-cards/event-cards.html), of "Message from" cards
 * whose session name shrank to nothing while its agent logo, Arch logo and status dot painted over
 * "7:27 PM": cut the name, never collapse it. The name keeps at least `nameMin` and ends in "…";
 * when the row is too tight the time steps aside first (the opened message still has it), then the
 * logo, dot and computer icon; the title clips, so nothing paints over the time.
 */
export function singleLineTitleFit(room: number | null, lead: number, time: number, marks: number): TitleFit {
  if (room === null) return { showTime: true, showMarks: true };
  const withTime = room - (time > 0 ? time + TITLE_ROW_GAP : 0) - lead;
  const showTime = time <= 0 || withTime - marks >= SINGLE_LINE_CARD.nameMin;
  const nameRoom = showTime ? withTime : room - lead;
  return { showTime, showMarks: nameRoom - marks >= SINGLE_LINE_CARD.nameMin };
}

/**
 * `singleLineTitleFit` from what the card lays out: the title's width (`onTitleLayout`), the words
 * before the name (`onLeadLayout`, `leadGap` after them) and the time (`onTimeLayout`). A new width
 * lays the card out once more.
 */
export function useSingleLineTitleFit({
  hasTime,
  marks,
  leadGap,
}: {
  hasTime: boolean;
  marks: number;
  leadGap: number;
}): TitleFit & {
  onTitleLayout: (event: LayoutChangeEvent) => void;
  onLeadLayout: (event: LayoutChangeEvent) => void;
  onTimeLayout: (event: LayoutChangeEvent) => void;
} {
  const [title, setTitle] = useState<{ width: number; withTime: boolean } | null>(null);
  const [lead, setLead] = useState(0);
  const [time, setTime] = useState(0);
  const timeWidth = hasTime ? time : 0;
  const room =
    title === null || (hasTime && time === 0)
      ? null
      : title.width + (title.withTime && timeWidth > 0 ? timeWidth + TITLE_ROW_GAP : 0);
  const fit = singleLineTitleFit(room, lead > 0 ? lead + leadGap : 0, timeWidth, marks);
  const showTime = hasTime && fit.showTime;
  // Whether the time showed when the title was laid out, so its width reads with the time aside.
  const shownTime = useRef(showTime);
  shownTime.current = showTime;
  const settle = (was: number, width: number) => (Math.abs(was - width) < 0.5 ? was : width);
  return {
    showTime,
    showMarks: fit.showMarks,
    onTitleLayout: (event) => {
      const width = event.nativeEvent.layout.width;
      const withTime = shownTime.current;
      setTitle((was) =>
        was !== null && was.withTime === withTime && Math.abs(was.width - width) < 0.5 ? was : { width, withTime },
      );
    },
    onLeadLayout: (event) => {
      const width = event.nativeEvent.layout.width;
      setLead((was) => settle(was, width));
    },
    onTimeLayout: (event) => {
      const width = event.nativeEvent.layout.width;
      setTime((was) => settle(was, width));
    },
  };
}

/** The fold's border width, which the header inside a shell leaves room for. */
const BORDER = StyleSheet.hairlineWidth;

/** The header inside the shell's border, so the folded card is `SINGLE_LINE_CARD.height` tall. */
export const SINGLE_LINE_HEADER_HEIGHT = SINGLE_LINE_CARD.height - 2 * BORDER;

/**
 * The shell: no fill and no visible border, only the radius the header's press wash takes; its
 * border stays transparent so the card keeps its height.
 *
 * CDXC:SessionChat 2026-12-05 DECISION: User, of the cards under "Working" (Edited 1 file, 5 tool
 * calls, Message to "…"): "i want these to be more compact please ... i want the outer ones to be just
 * as compact basically ... and we need this to apply on phone too". Picked C1 "slim" (36pt like the
 * rows inside a group, their 22pt tile and 14pt text, 4pt apart on an opened line's rail), C2
 * "without bg" (no fill or border; an opened card's body indented under its header with a hairline on
 * its left, `singleLineOpenBody`) and C3 "phone same". The workflow card and the
 * connection notice keep their box (`singleLineBoxedShell`). Desktop: cards.rs `SingleLineCard::shell`.
 */
export function singleLineShell(_theme: TranscriptTheme): ViewStyle {
  return {
    borderRadius: SINGLE_LINE_CARD.radius,
    borderWidth: BORDER,
    borderColor: 'transparent',
    overflow: 'hidden',
  };
}

/** The shell with its box (the fold's fill and hairline), for a card that keeps standing out. */
export function singleLineBoxedShell(theme: TranscriptTheme): ViewStyle {
  return {
    borderRadius: SINGLE_LINE_CARD.radius,
    borderWidth: BORDER,
    borderColor: theme.ink(SINGLE_LINE_CARD.borderAlpha),
    backgroundColor: theme.ink(0.025),
    overflow: 'hidden',
  };
}

/** Where an opened card's body starts: its hairline runs down from the middle of the header's tile. */
export const SINGLE_LINE_BODY_INDENT = SINGLE_LINE_CARD.paddingX + SINGLE_LINE_CARD.tile.size / 2 - 0.5;

/** How far left of an opened card's line its tap target reaches: the empty column under the tile. */
const OPEN_BODY_HIT = 16;

/**
 * An opened card's body under its header, on the line that closes it (desktop `card_fold_body`):
 * the line sits where `singleLineOpenBody` draws its hairline, and tapping it, or the empty column
 * left of it, closes the card. The folds inside it close when it reopens (`FoldInside`).
 *
 * CDXC:SessionChat 2026-12-08 DECISION: User, of the line down an opened card's left: "make clicking
 * on the line on the left collapse it please". Desktop: disclosure_body.rs `card_fold_body`.
 */
export function SingleLineOpenBody({
  foldKey,
  onClose,
  style,
  children,
}: {
  foldKey: string;
  onClose: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const theme = useTranscriptTheme();
  return (
    <View style={[openBodyStyles.row, { marginLeft: SINGLE_LINE_BODY_INDENT + 1 - OPEN_BODY_HIT }]}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Collapse" style={openBodyStyles.hit}>
        {({ pressed }) => (
          <View
            style={[
              openBodyStyles.line,
              { backgroundColor: pressed ? theme.ink(0.35) : theme.ink(SINGLE_LINE_CARD.borderAlpha) },
            ]}
          />
        )}
      </Pressable>
      <View style={[openBodyStyles.body, style]}>
        <FoldInside foldKey={foldKey}>{children}</FoldInside>
      </View>
    </View>
  );
}

const openBodyStyles = StyleSheet.create({
  row: { flexDirection: 'row', minWidth: 0 },
  hit: { width: OPEN_BODY_HIT, flexShrink: 0, alignItems: 'flex-end' },
  line: { width: 1, flex: 1 },
  body: { flex: 1, minWidth: 0 },
});

/** An opened card's body under its header: indented, with the hairline on its left (desktop `open_body`). */
export function singleLineOpenBody(theme: TranscriptTheme): ViewStyle {
  return {
    marginLeft: SINGLE_LINE_BODY_INDENT,
    borderLeftWidth: 1,
    borderLeftColor: theme.ink(SINGLE_LINE_CARD.borderAlpha),
  };
}

/** The title's type, the fold's "Worked for 12s". */
export const SINGLE_LINE_TITLE: TextStyle = {
  fontSize: SINGLE_LINE_CARD.titleSize,
  lineHeight: SINGLE_LINE_CARD.titleLineHeight,
  fontWeight: SINGLE_LINE_CARD.titleWeight,
};

/**
 * A pill on the card's right: `color` tints its glyph and words, its hairline stays neutral.
 * `labelColor` takes the words alone when the tone stays on the glyph.
 */
export function SingleLinePill({
  icon,
  label,
  color,
  labelColor = color,
}: {
  icon?: GlyphName;
  label?: string;
  color: string;
  labelColor?: string;
}) {
  const theme = useTranscriptTheme();
  const pill = SINGLE_LINE_CARD.pill;
  return (
    <View style={[styles.pill, { borderColor: theme.ink(pill.borderAlpha) }]}>
      {icon !== undefined ? <Glyph name={icon} size={pill.iconSize} color={color} /> : null}
      {label !== undefined ? <Text style={[styles.pillText, { color: labelColor }]}>{label}</Text> : null}
    </View>
  );
}

/**
 * The tile leading a one-line card: the fold's `clock`, the answered question cards' `question` and
 * the waiting ones' `checklist` (the mockup's own 16-unit drawings, desktop
 * `assets/titlebar/chat-card-*.svg`), or any transcript
 * `Glyph` (a status card's). `badge` puts the green check, the red cross or a waiting question's
 * "?" at its bottom right.
 */
export function SingleLineTile({
  glyph,
  badge,
  ring,
}: {
  glyph: 'clock' | 'question' | 'checklist' | GlyphName;
  badge?: 'check' | 'error' | 'ask';
  /** The badge's ring when the tile sits on another card's fill (a question card's panel). */
  ring?: string;
}) {
  const theme = useTranscriptTheme();
  const { tile } = SINGLE_LINE_CARD;
  const ink = theme.ink(tile.glyphAlpha);
  return (
    <SingleLineTileBox>
      {glyph === 'clock' || glyph === 'question' || glyph === 'checklist' ? (
        <Svg width={tile.glyphSize} height={tile.glyphSize} viewBox="0 0 16 16" fill="none" stroke={ink}>
          {glyph === 'clock' ? (
            <>
              <Circle cx={8} cy={8} r={5.8} strokeWidth={1.4} />
              <Path d="M8 4.8V8l2.2 1.4" strokeWidth={1.4} strokeLinecap="round" />
            </>
          ) : glyph === 'checklist' ? (
            <Path
              d="M2.5 4.5 3.6 5.6 5.5 3.6M2.5 10.5l1.1 1.1 1.9-2M8 4.6h5.5M8 10.6h5.5"
              strokeWidth={1.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <>
              <Path
                d="M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5V11.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z"
                strokeWidth={1.3}
                strokeLinejoin="round"
              />
              <Path d="M6.6 6.2a1.5 1.5 0 1 1 2.1 1.4c-.5.2-.7.5-.7 1" strokeWidth={1.3} strokeLinecap="round" />
              <Circle cx={8} cy={10} r={0.7} fill={ink} stroke="none" />
            </>
          )}
        </Svg>
      ) : (
        <Glyph name={glyph} size={tile.glyphSize} color={ink} />
      )}
      {badge !== undefined ? (
        <SingleLineBadge
          fill={
            badge === 'error'
              ? SINGLE_LINE_CARD.badge.errorFill
              : badge === 'ask'
                ? SINGLE_LINE_CARD.badge.askFill
                : SINGLE_LINE_CARD.badge.fill
          }
          {...(ring !== undefined ? { ring } : {})}
        >
          <Svg
            width={SINGLE_LINE_CARD.badge.glyphSize}
            height={SINGLE_LINE_CARD.badge.glyphSize}
            viewBox="0 0 10 10"
            fill="none"
          >
            {badge === 'ask' ? (
              <>
                <Path
                  d="M3.4 3.6a1.7 1.7 0 1 1 2.4 1.5c-.5.25-.8.55-.8 1.1"
                  stroke={SINGLE_LINE_CARD.badge.askInk}
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
                <Circle cx={5} cy={8.1} r={0.8} fill={SINGLE_LINE_CARD.badge.askInk} />
              </>
            ) : (
              <Path
                d={badge === 'error' ? 'M3.2 3.2 6.8 6.8M6.8 3.2 3.2 6.8' : 'M2 5.2 4.2 7.4 8 2.8'}
                stroke="#ffffff"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </Svg>
        </SingleLineBadge>
      ) : null}
    </SingleLineTileBox>
  );
}

/**
 * The tile without its glyph, for a mark that brings its own colours (the agent's logo on
 * "Message from", drawn at `SINGLE_LINE_CARD.tile.glyphSize`); a badge goes in as a child.
 */
export function SingleLineTileBox({ children }: { children: ReactNode }) {
  const theme = useTranscriptTheme();
  return <View style={[styles.tile, { backgroundColor: theme.ink(SINGLE_LINE_CARD.tile.fillAlpha) }]}>{children}</View>;
}

/** The tile with a number in it, an answered question's row number (`ReceiptRow`; desktop `number_tile`). */
export function SingleLineNumberTile({ number }: { number: number }) {
  const theme = useTranscriptTheme();
  const { tile } = SINGLE_LINE_CARD;
  return (
    <SingleLineTileBox>
      <Text
        style={{
          color: theme.ink(tile.glyphAlpha),
          fontSize: tile.numberSize,
          lineHeight: tile.size,
          fontWeight: tile.numberWeight,
        }}
      >
        {number}
      </Text>
    </SingleLineTileBox>
  );
}

/**
 * A one-line card's header corners: all four, open or not, as the card has no box (desktop
 * `cards::header_corners`, where the user's 2026-12-08 decision is).
 */
export const SINGLE_LINE_HEADER_RADIUS = Math.max(SINGLE_LINE_CARD.radius - 1, 0);

/** What a one-line card shows while it is pressed, the desktop's hover fill (`card_hover_fill`), rounded on every corner. */
export function singleLinePressed(theme: TranscriptTheme): ViewStyle {
  return { backgroundColor: theme.ink(0.04), borderRadius: SINGLE_LINE_HEADER_RADIUS };
}

/**
 * The round badge at the bottom right of a row's leading icon (the fold tile's check, the agent
 * mark's arrow on "Message from"), its ring in the transcript's own colour (the card has no fill)
 * so the icon's corner never shows through it. Its parent is the icon's box.
 */
export function SingleLineBadge({
  fill,
  ring: ringColor,
  children,
}: {
  fill: string;
  ring?: string;
  children: ReactNode;
}) {
  const theme = useTranscriptTheme();
  const { badge } = SINGLE_LINE_CARD;
  const ring = badge.size + 2 * badge.ring;
  return (
    <View
      style={[
        styles.badge,
        { width: ring, height: ring, borderRadius: ring / 2, backgroundColor: ringColor ?? theme.background },
      ]}
    >
      <View style={[styles.badgeRing, { borderRadius: ring / 2, backgroundColor: 'transparent' }]}>
        <View style={[styles.badgeDot, { backgroundColor: fill }]}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: SINGLE_LINE_CARD.tile.size,
    height: SINGLE_LINE_CARD.tile.size,
    borderRadius: SINGLE_LINE_CARD.tile.radius,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  badge: { position: 'absolute', right: SINGLE_LINE_CARD.badge.offset, bottom: SINGLE_LINE_CARD.badge.offset },
  badgeRing: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  badgeDot: {
    width: SINGLE_LINE_CARD.badge.size,
    height: SINGLE_LINE_CARD.badge.size,
    borderRadius: SINGLE_LINE_CARD.badge.size / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: SINGLE_LINE_CARD.pill.gap,
    paddingHorizontal: SINGLE_LINE_CARD.pill.paddingX,
    paddingVertical: SINGLE_LINE_CARD.pill.paddingY,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pillText: { fontSize: SINGLE_LINE_CARD.pill.textSize, lineHeight: SINGLE_LINE_CARD.pill.lineHeight },
});
