/**
 * "Can't reach <computer>" in the Inbox: its row, and what the bar says while the Inbox is folded.
 *
 * CDXC:SessionChat 2026-12-26 SEE-ALSO:
 * The user's words are on the desktop's `native_chat/work_cards/computer_row.rs`; the two look the same.
 */
import { Pressable, Text, View } from 'react-native';

import type { RustChat } from '../../rust/useRustChat';
import { PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { InboxRowIcon, inboxRow } from './InboxRow';
import { isTrue, str, type JsonRecord } from './json';
import { Spinner } from './primitives';
import { VISUAL } from './WorkingStrip';

type Dispatch = RustChat['dispatch'];

/** The square button's side, and the touch area that makes it a full target. */
const BUTTON = 28;
const BUTTON_SLOP = 8;

export function computerRowOf(rows: readonly JsonRecord[]): JsonRecord | null {
  return rows.find((row) => str(row, 'kind') === 'computer') ?? null;
}

/** The broken link, or a spinner while it tries. */
export function ComputerMark({ row, size }: { row: JsonRecord; size: number }) {
  const P = useTranscriptTheme();
  if (isTrue(row, 'busy')) return <Spinner size={size} color={P.muted} />;
  return <Glyph name="unlink" size={size} color={P.light ? '#b45309' : '#f5a524'} />;
}

export function ComputerRow({ row, dispatch, onShow }: { row: JsonRecord; dispatch: Dispatch; onShow?: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const busy = isTrue(row, 'busy');
  // "2h", or "checking…" while the computer is being checked.
  const end = str(row, busy ? 'age' : 'shortAge');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Shows what to check"
      onPress={onShow}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: P.ink(0.04) }]}
    >
      <InboxRowIcon>
        <ComputerMark row={row} size={14} />
      </InboxRowIcon>
      <Text numberOfLines={2} style={styles.title}>
        {str(row, 'title')}
      </Text>
      {busy ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry"
          hitSlop={BUTTON_SLOP}
          onPress={() => dispatch({ type: 'computerRetry' })}
          style={({ pressed }) => [styles.button, pressed && { backgroundColor: P.neutralFillPressed }]}
        >
          <Glyph name="refresh" size={14} color={P.foreground} />
        </Pressable>
      )}
      {end.length > 0 ? <Text style={styles.age}>{end}</Text> : null}
    </Pressable>
  );
}

/** The room its words and Retry want on the bar: with less beside the keys it takes a line of its own. */
export function computerLineWidth(row: JsonRecord, fontScale: number): number {
  return 24 + (str(row, 'title').length * 7.4 + (isTrue(row, 'busy') ? 0 : 56)) * fontScale;
}

/** The folded bar's status while the chat's computer can't be reached. */
export function ComputerLine({ row, dispatch }: { row: JsonRecord; dispatch: Dispatch }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <>
      <View style={styles.markBox}>
        <ComputerMark row={row} size={VISUAL.sparkSize} />
      </View>
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.lineTitle}>
        {str(row, 'title')}
      </Text>
      {isTrue(row, 'busy') ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Retry"
          hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
          onPress={() => dispatch({ type: 'computerRetry' })}
          style={({ pressed }) => [styles.lineButton, pressed && { backgroundColor: P.neutralFillPressed }]}
        >
          <Text style={styles.lineButtonLabel}>Retry</Text>
        </Pressable>
      )}
    </>
  );
}

const useStyles = themedStyles((P) => ({
  row: {
    ...inboxRow.line,
    alignItems: 'center',
    minHeight: BUTTON + 12,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 18,
    borderRadius: 8,
  },
  title: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.foreground },
  button: {
    width: BUTTON,
    height: BUTTON,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    backgroundColor: P.neutralFill,
  },
  age: { flexShrink: 0, fontSize: PROSE_SIZE, color: P.muted },
  markBox: { width: VISUAL.sparkBox, height: VISUAL.sparkBox, alignItems: 'center', justifyContent: 'center' },
  lineTitle: {
    flexShrink: 1,
    minWidth: 0,
    color: P.foreground,
    fontSize: VISUAL.fontSize,
    lineHeight: VISUAL.fontSize * 1.5,
  },
  lineButton: {
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: P.neutralFill,
  },
  lineButtonLabel: { color: P.foreground, fontSize: VISUAL.fontSize, lineHeight: VISUAL.fontSize * 1.5 },
}));
