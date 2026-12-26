/**
 * The small arrow of a line that opens, right behind its last word (desktop `words_arrow.rs`).
 *
 * CDXC:SessionChat 2026-12-25 DECISION: User picked C of the three pictures for the dot that squeezed or moved a
 * reply: "No dots at all. Every text starts at the left and stays there. A step that ran something has its small
 * arrow behind the words instead of before them." So no reply, thought or short note has a dot, every line of words
 * starts at the chat's left edge while it is written and after it ended, and a line that opens carries its arrow
 * behind its last word. It replaces the 2026-10-09 rule that only a turn's final reply lost its dot.
 *
 * CDXC:SessionChat 2026-12-25 WHY: the arrow comes when a step's first call starts, under words that are already
 * there, so it takes no part in their wrapping: the laid-out text says where its last line ends (`onTextLayout`) and
 * the arrow is placed there, behind a full last line in the row's side padding. An inline view at the end of the text
 * would push a last word that just fits onto a new line.
 */

import { cloneElement, useState, type ReactElement, type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type TextLayoutEvent,
  type TextProps,
} from 'react-native';

import { FoldChevron } from './foldChevron';
import { PROSE_LINE } from './theme';

/** A line's arrow: its colour and whether the line is open. */
export type WordsArrow = { open: boolean; color: string };

/** How far the pressed fill of a line that opens reaches past its words on both sides, into the row's side padding. */
export const WORDS_BLEED = 12;

/** The arrow's box. Its glyph fills the middle half, so the box itself is the space after the last word. */
const ARROW = 14;
/** The space before that box: with it the arrow still fits the 16 points a row keeps free beside its column. */
const ARROW_GAP = 2;

function Arrow({ arrow, mirrored = false }: { arrow: WordsArrow; mirrored?: boolean }) {
  return (
    <View style={mirrored && styles.mirrored}>
      <FoldChevron open={arrow.open} size={ARROW} color={arrow.color} />
    </View>
  );
}

/** One text with the arrow behind its last word. */
export function WordsWithArrow({
  arrow,
  rtl = false,
  children,
}: {
  arrow: WordsArrow;
  /** The words read right to left, so they end at the last line's left. */
  rtl?: boolean;
  children: ReactElement<TextProps>;
}) {
  const [text, setText] = useState({ x: 0, y: 0 });
  const [line, setLine] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  return (
    <View>
      {cloneElement(children, {
        onLayout: (event: LayoutChangeEvent) => {
          const { x, y } = event.nativeEvent.layout;
          setText((before) => (before.x === x && before.y === y ? before : { x, y }));
        },
        onTextLayout: (event: TextLayoutEvent) => {
          const last = event.nativeEvent.lines.at(-1);
          if (last !== undefined) setLine({ x: last.x, y: last.y, width: last.width, height: last.height });
        },
      })}
      {line !== null ? (
        <View
          pointerEvents="none"
          style={[
            styles.arrow,
            {
              left: text.x + (rtl ? line.x - ARROW_GAP - ARROW : line.x + line.width + ARROW_GAP),
              top: text.y + line.y,
              height: line.height,
            },
          ]}
        >
          <Arrow arrow={arrow} mirrored={rtl} />
        </View>
      ) : null}
    </View>
  );
}

/** A block that is not words (code, a table, a picture) with the arrow beside its last line. */
export function BlockWithArrow({ arrow, children }: { arrow: WordsArrow; children: ReactNode }) {
  return (
    <View>
      {children}
      <View pointerEvents="none" style={[styles.arrow, styles.beside]}>
        <Arrow arrow={arrow} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  arrow: { position: 'absolute', width: ARROW, justifyContent: 'center' },
  beside: { right: -(ARROW + ARROW_GAP), bottom: 0, height: PROSE_LINE },
  mirrored: { transform: [{ scaleX: -1 }] },
});
