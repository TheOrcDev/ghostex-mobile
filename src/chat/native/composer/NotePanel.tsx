/**
 * The session note above the composer (`note.rs`): a free text field kept per conversation. Typing
 * sends `editNote`, leaving the field saves (`saveNote`), and the header has Copy, Clear
 * (`clearNote`) and Close (`toggleNote`).
 */

import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { maskScreenText, useKnownMaskValues } from '../../../broadcast/mask';
import { cachedWasmScreenMask, isWasmScreenMaskUnsupported, screenMaskViaWasm } from '../../../broadcast/wasmMask';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import type { UserAction } from '../../rust/actions';
import type { NoteState } from '../../rust/document';
import { Glyph, type GlyphName } from './icons';
import { useEchoedText } from '../cards/useEchoedText';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';

export function NotePanel({ note, dispatch }: { note: NoteState; dispatch: (action: UserAction) => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const broadcastMode = useBroadcastMode();
  const known = useKnownMaskValues();
  const [, setMaskRev] = useState(0);
  // The core's value wins only when it moved somewhere this field did not put it (a load, a clear);
  // a lagging echo of an earlier keystroke stays out of the field.
  const report = useCallback((next: string) => dispatch({ type: 'editNote', text: next }), [dispatch]);
  const [text, setText] = useEchoedText('note', note.value, report);
  useEffect(() => {
    if (!note.open || !broadcastMode || note.value.length === 0 || isWasmScreenMaskUnsupported()) return;
    if (cachedWasmScreenMask(note.value) !== undefined) return;
    let cancelled = false;
    void screenMaskViaWasm([note.value], 'fixed').then(() => {
      if (!cancelled) setMaskRev((rev) => rev + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [broadcastMode, known, note.open, note.value]);
  if (!note.open) return null;
  // CDXC:ScreenshotMode 2026-12-18 WHY: the note is an editor seeded with its real text, and an
  // editor cannot draw masks without saving them. While Broadcast mode would mask part of
  // `note.value`, show it masked and read-only; edit again once nothing is masked.
  const cachedMask = broadcastMode && note.value.length > 0 ? cachedWasmScreenMask(note.value) : undefined;
  const checkingMask =
    broadcastMode && note.value.length > 0 && cachedMask === undefined && !isWasmScreenMaskUnsupported();
  const maskedValue = !broadcastMode || note.value.length === 0
    ? note.value
    : cachedMask !== undefined
      ? cachedMask.text
      : isWasmScreenMaskUnsupported()
        ? maskScreenText(note.value, known)
        : null;
  const readOnlyMasked = maskedValue !== null && maskedValue !== note.value;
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
            <Text style={styles.readOnlyText}>{maskedValue}</Text>
          </ScrollView>
          <Text style={styles.readOnlyHint}>Editing is off while Broadcast mode hides part of this note.</Text>
        </View>
      ) : checkingMask ? (
        <View style={styles.readOnly} />
      ) : (
        <TextInput
          value={text}
          onChangeText={setText}
          onBlur={() => dispatch({ type: 'saveNote' })}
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
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: P.composerBackground,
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
