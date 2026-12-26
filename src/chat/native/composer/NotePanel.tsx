/**
 * The session note above the composer (`note.rs`): a free text field kept per conversation. Typing
 * sends `editNote`, leaving the field saves (`saveNote`), and the header has Copy, Clear
 * (`clearNote`) and Close (`toggleNote`).
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { useWasmMaskedText } from '../../../broadcast/wasmMask';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import type { UserAction } from '../../rust/actions';
import type { NoteState } from '../../rust/document';
import { Glyph, type GlyphName } from './icons';
import { useEchoedText } from '../cards/useEchoedText';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { GhostexUiScale } from '../../../theme/palette';

export function NotePanel({ note, dispatch }: { note: NoteState; dispatch: (action: UserAction) => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const broadcastMode = useBroadcastMode();
  // The core's value wins only when it moved somewhere this field did not put it (a load, a clear);
  // a lagging echo of an earlier keystroke stays out of the field.
  const report = useCallback((next: string) => dispatch({ type: 'editNote', text: next }), [dispatch]);
  const [text, setText] = useEchoedText('note', note.value, report);
  /*
   * CDXC:ScreenshotMode 2026-12-19 WHY: the note is an editor seeded with its real text, and an editor cannot draw
   * masks without saving them. While Broadcast mode would mask part of `note.value`, the closed note shows it masked
   * and read-only; edit again once nothing is masked. An editor already open stays open and editable whatever is
   * typed (tenth review, as the desktop's Work topic editor): each keystroke echoes a new `note.value`, and asking the
   * mask about it swapped the field for an empty view and closed the keyboard on every letter (phone review 3). The
   * note is asked about only while it is not being edited, so typing adds nothing to the shared mask cache either.
   */
  const [editing, setEditing] = useState(false);
  const masked = useWasmMaskedText(note.open && !editing ? note.value : '');
  if (!note.open) {
    // A closed panel's field may unmount without a blur; it opens again as a fresh, unedited note.
    if (editing) setEditing(false);
    return null;
  }
  const checkingMask = broadcastMode && !editing && note.value.length > 0 && masked.length === 0;
  const readOnlyMasked = broadcastMode && !editing && masked.length > 0 && masked !== note.value;
  const button = (glyph: GlyphName, label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, pressed ? styles.pressed : null]}
    >
      <Glyph name={glyph} size={15} color={P.muted} />
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.title}>Session note</Text>
        <View style={styles.actions}>
          {button('copy', 'Copy note', () => void Clipboard.setStringAsync(readOnlyMasked || checkingMask ? note.value : text))}
          {button('eraser', 'Clear note', () => dispatch({ type: 'clearNote' }))}
          {button('x', 'Close session note', () => dispatch({ type: 'toggleNote' }))}
        </View>
      </View>
      {readOnlyMasked ? (
        <View style={styles.readOnly}>
          <ScrollView style={styles.readOnlyScroll} nestedScrollEnabled>
            <Text style={styles.readOnlyText}>{masked}</Text>
          </ScrollView>
          <Text style={styles.readOnlyHint}>Editing is off while Broadcast mode hides part of this note.</Text>
        </View>
      ) : checkingMask ? (
        <View style={styles.readOnly} />
      ) : (
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            setEditing(false);
            dispatch({ type: 'saveNote' });
          }}
          editable={!note.loading}
          multiline
          autoFocus
          placeholder="What’s next in this thread…"
          placeholderTextColor={P.placeholder}
          style={styles.input}
        />
      )}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  panel: {
    gap: 4,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    borderRadius: GhostexUiScale.chat,
    backgroundColor: P.panel,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: P.muted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 4 },
  icon: { width: 30, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: P.controlPressed },
  input: {
    color: P.foreground,
    fontSize: 14,
    lineHeight: 20,
    minHeight: 60,
    maxHeight: 160,
    paddingTop: 0,
    paddingBottom: 0,
    textAlignVertical: 'top',
  },
  readOnly: { gap: 4, minHeight: 60 },
  readOnlyScroll: { maxHeight: 160 },
  readOnlyText: { color: P.foreground, fontSize: 14, lineHeight: 20 },
  readOnlyHint: { color: P.muted, fontSize: 12, lineHeight: 16 },
}));
