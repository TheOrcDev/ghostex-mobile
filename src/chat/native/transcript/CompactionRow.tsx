/**
 * A compaction the reader did not ask for: a tile, what happened with a ⋯ at the end, and under it
 * how much smaller the chat got and why, with Undo once it was turned off from the ⋯. The words,
 * the menu's rows and the commands are the core's (`suppressed.compaction`).
 *
 * CDXC:SessionChat 2026-12-23 SEE-ALSO: packages/gx-chat-core/src/transcript/compaction.rs (the
 * user's decision and the words) and apps/desktop/src/app/native_chat/compaction_row.rs (the
 * desktop's row, whose sizes sit in a pill: here the title needs that room).
 */

import { chatNoteWords } from '../../../copy/chatNotes';
import { Pressable, Text, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import { CardMoreMenu } from '../cards/CardMoreMenu';
import type { MenuRow } from '../composer/MenuSheet';
import { toneColor } from './AgentMessageCards';
import { chatTextSheet } from './chatText';
import { useTranscriptEnv } from './context';
import type { GlyphName } from './icons';
import { arr, obj, str, type JsonRecord } from './json';
import { highlightLabel, useRowFind } from './searchHighlight';
import { SINGLE_LINE_CARD, SINGLE_LINE_TITLE, SingleLineTile, singleLineShell } from './singleLineCard';

const GAP = 10;

export function CompactionRow({
  id,
  suppressed,
  compaction,
  glyph = 'arrows-diagonal-minimize',
}: {
  id: string;
  suppressed: JsonRecord;
  /** Where the note, the menu and Undo are: `suppressed.compaction`, or `suppressed` itself for another row with a note. */
  compaction: JsonRecord;
  glyph?: GlyphName;
}) {
  const { theme, dispatch } = useTranscriptEnv();
  const find = useRowFind();
  const label = chatNoteWords(str(suppressed, 'label'));
  const sizes = str(obj(arr(suppressed.statuses)[0]) ?? {}, 'detail');
  const note = chatNoteWords(str(compaction, 'note'));
  // Undo, or a model change's way back, which names its model ("Go back to Opus 5.6").
  const goBack = obj(compaction.goBack);
  const undo = goBack !== null ? obj(goBack.command) : obj(compaction.undo);
  const undoLabel = goBack !== null ? chatNoteWords(str(goBack, 'label')) : 'Undo';
  const menu = arr(compaction.menu)
    .map((row) => obj(row))
    .filter((row): row is JsonRecord => row !== null) as MenuRow[];
  const failed = compaction.failed === true;
  return (
    <View style={styles.column}>
      <View style={[styles.head, singleLineShell(theme)]}>
        <SingleLineTile glyph={glyph} />
        <Text style={[SINGLE_LINE_TITLE, styles.label, { color: theme.foreground }]}>{highlightLabel(label, find, `compaction:${id}`)}</Text>
        {menu.length > 0 ? <CardMoreMenu rows={menu} dispatch={dispatch} color={theme.muted} size={16} /> : null}
      </View>
      {sizes.length > 0 || note.length > 0 || undo !== null ? (
        <View style={styles.note}>
          {sizes.length > 0 ? <Text style={[styles.noteText, { color: theme.cardMuted }]}>{sizes}</Text> : null}
          {note.length > 0 ? (
            <Text style={[styles.noteText, { color: failed ? toneColor('failed', theme) : theme.muted }]}>{highlightLabel(note, find, `compaction-note:${id}`)}</Text>
          ) : null}
          {undo !== null ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={undoLabel}
              hitSlop={8}
              onPress={() => dispatch(undo as unknown as UserAction)}
              style={({ pressed }) => [
                styles.undo,
                { backgroundColor: pressed ? theme.neutralFillPressed : theme.neutralFill },
              ]}
            >
              <Text style={[styles.undoText, { color: theme.primary }]}>{undoLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = chatTextSheet({
  column: { minWidth: 0 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    minHeight: SINGLE_LINE_CARD.height,
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    minWidth: 0,
  },
  label: { flex: 1, minWidth: 0 },
  note: {
    paddingLeft: SINGLE_LINE_CARD.paddingX + SINGLE_LINE_CARD.tile.size + GAP,
    paddingRight: SINGLE_LINE_CARD.paddingX,
    gap: 2,
  },
  noteText: { fontSize: 13, lineHeight: 18 },
  undo: { alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  undoText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
});
