/**
 * The pieces every fold in the transcript is built from: the heading with its arrow behind the
 * words (`disclosure` in desktop's `transcript.rs`, `wordsArrow.tsx`) and the rail that hangs an
 * open body off its heading (`disclosure_body.rs`, React's `SessionChatExpansion`).
 */

import { createContext, useContext, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useTranscriptEnv } from './context';
import { MARKER_INSET, MARKER_SLOT, PROSE_LINE, PROSE_SIZE } from './theme';
import { FoldChevron } from './foldChevron';
import { chatTextSheet } from './chatText';
import { WORDS_BLEED, WordsWithArrow } from './wordsArrow';

/**
 * Where a row is drawn: inside a finished turn's work fold, rows keep their tool pairs as plain rows
 * (`in_work_fold`), and every row of a finished turn hides its writes, which belong to the turn's
 * "N files changed" fold instead (`hide_file_changes`).
 */
export type FoldPlace = {
  inWorkFold: boolean;
  hideFileChanges: boolean;
  /** An opened quiet line (Agent work Reduced or Quiet): each call draws as one of its steps (`quietWork.tsx`). */
  quietSteps?: boolean;
};
const FoldContext = createContext<FoldPlace>({ inWorkFold: false, hideFileChanges: false });
export const FoldPlaceProvider = FoldContext.Provider;
export function useFoldPlace(): FoldPlace {
  return useContext(FoldContext);
}

/** The chevron slot at the left of a control that opens and is not words ("Show more"). */
export function Chevron({ open, color, size = 14 }: { open: boolean; color: string; size?: number }) {
  return (
    <View style={styles.markerSlot}>
      <FoldChevron open={open} size={size} color={color} />
    </View>
  );
}

/** A heading that opens and closes the rows below it. */
export function DisclosureHeading({
  label,
  highlighted,
  open,
  onToggle,
  color,
  medium = false,
}: {
  label: string;
  /** The label's text with the find's words highlighted (`highlightLabel`). */
  highlighted?: ReactNode;
  open: boolean;
  onToggle(): void;
  color?: string;
  medium?: boolean;
}) {
  const { theme } = useTranscriptEnv();
  const tone = color ?? theme.primary;
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.heading, pressed && { backgroundColor: theme.pressed }]}
    >
      <WordsWithArrow arrow={{ open, color: tone }}>
        <Text style={[styles.headingText, { color: tone }, medium && styles.medium]}>{highlighted ?? label}</Text>
      </WordsWithArrow>
    </Pressable>
  );
}

/**
 * An open disclosure's rows on the rail that says they belong to the heading above. Pressing the
 * rail closes the disclosure, as React's `.ghostex-chat-expansion-rail` button does.
 */
export function DisclosureBody({
  onCollapse,
  label,
  gap = 8,
  rail = 'marker',
  children,
}: {
  onCollapse(): void;
  label: string;
  gap?: number;
  /**
   * `words` hangs off a line of words, whose arrow is behind them: the line stands under the first letter.
   * `work` is a finished turn's log under its "Worked" summary: a hairline, rows hung further off it.
   */
  rail?: 'words' | 'marker' | 'tool' | 'work';
  children: ReactNode;
}) {
  const { theme } = useTranscriptEnv();
  // The line is centred under the glyph that opens the body, at every depth (`SLOT_CENTRE` in
  // desktop's `disclosure_body.rs`), or stands under the words that do; the content keeps its own column.
  const contentX = rail === 'words' ? 8 : rail === 'marker' ? 17 : rail === 'work' ? 23 : 29.5;
  const lineX = rail === 'words' ? 0.5 : SLOT_CENTRE;
  if (rail === 'work') {
    // CDXC:SessionChat 2026-11-12 DECISION: user, of the line down an opened Quiet View fold:
    // "please make clicking on the line there collapse". As on the desktop (`closing_rail` in
    // `disclosure_body.rs`), the whole strip from the column's edge to the content shuts the fold,
    // and a few points more to the left so the target is 26pt wide, centred on the line.
    return (
      <View style={styles.body}>
        <Pressable
          onPress={onCollapse}
          accessibilityRole="button"
          accessibilityLabel={label}
          hitSlop={{ left: WORK_RAIL_SLOP }}
          style={[styles.workRailBox, { width: contentX, paddingLeft: SLOT_CENTRE - 0.5 }]}
        >
          {({ pressed }) => (
            <View style={[styles.rail, { backgroundColor: pressed ? theme.foreground : theme.ink(RAIL_LINE_OPACITY) }]} />
          )}
        </Pressable>
        <View style={[styles.bodyColumn, { gap }]}>{children}</View>
      </View>
    );
  }
  return (
    <View style={[styles.body, { marginLeft: lineX - RAIL_BOX / 2, gap: contentX - lineX - RAIL_BOX / 2 }]}>
      <Pressable onPress={onCollapse} accessibilityRole="button" accessibilityLabel={label} style={styles.railBox}>
        {({ pressed }) => (
          <View style={[styles.rail, { backgroundColor: pressed ? theme.foreground : theme.ink(RAIL_LINE_OPACITY) }]} />
        )}
      </Pressable>
      <View style={[styles.bodyColumn, { gap }]}>{children}</View>
    </View>
  );
}

const SLOT_CENTRE = MARKER_INSET + MARKER_SLOT / 2;
const RAIL_BOX = 14;
/** How far a fold's rail target reaches left of the column, so it runs as far left of the line as right of it. */
const WORK_RAIL_SLOP = 3;
/**
 * CDXC:SessionChat 2026-10-12 DECISION: the user pointed at the thin, subtle line down an opened
 * "Worked" fold and the thicker, brighter line beside a tool group's rows and said "make the line
 * in B look like the one at A". Every rail (the fold's, a tool group's, one tool's detail) is that
 * hairline at this share of the foreground; desktop's `disclosure_body.rs` matches it.
 */
const RAIL_LINE_OPACITY = 0.1;

const styles = chatTextSheet({
  markerSlot: {
    width: MARKER_SLOT,
    height: PROSE_LINE,
    marginLeft: MARKER_INSET,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heading: { borderRadius: 4, marginHorizontal: -WORDS_BLEED, paddingHorizontal: WORDS_BLEED },
  headingText: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
  medium: { fontWeight: '500' },
  body: { flexDirection: 'row', minWidth: 0 },
  railBox: { width: RAIL_BOX, alignItems: 'center', flexShrink: 0 },
  workRailBox: { flexShrink: 0 },
  rail: { width: 1, flex: 1, borderRadius: 0.5 },
  bodyColumn: { flex: 1, minWidth: 0 },
});
