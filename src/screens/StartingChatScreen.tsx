/**
 * A new chat before its computer has made it (`chat/native/startingChats.ts`): the empty chat with a box to type in.
 * `runCreationFlow` puts the real chat in its place once it is there, with the text in its box or already sent.
 */

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useRef, type ComponentRef } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { KeyboardLiftedView } from '../chat/native/composer/KeyboardLiftedView';
import { Glyph } from '../chat/native/composer/icons';
import { retryStartingChat } from '../chat/native/startingChatRetry';
import { useStartingChats } from '../chat/native/startingChats';
import { themedStyles, useTranscriptTheme } from '../chat/native/transcript/theme';
import KeyboardAvoidingContainer from '../components/common/keyboard/KeyboardAvoidingContainer';
import { StartingChatCopy } from '../copy';
import type { RootStackParamList } from '../navigation/types';

export default function StartingChatScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParamList, 'StartingChat'>) {
  const { startingId } = route.params;
  const styles = useStyles();
  const P = useTranscriptTheme();
  const chat = useStartingChats((store) => store.chats[startingId]);
  const { type, focus, send } = useStartingChats.getState();

  // Back on it after the app was restarted: there is nothing left to wait for.
  const gone = chat === undefined;
  useEffect(() => {
    if (!gone) return undefined;
    const timer = setTimeout(() => {
      if (navigation.isFocused() && navigation.canGoBack()) navigation.goBack();
    }, 1_000);
    return () => clearTimeout(timer);
  }, [gone, navigation]);

  const field = useRef<ComponentRef<typeof TextInput>>(null);
  // Android keeps a field focused when its keyboard is closed. It lets go, so the chat takes over no closed keyboard.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      if (field.current?.isFocused() === true) field.current.blur();
    });
    return () => subscription.remove();
  }, []);

  const text = chat?.text ?? '';
  const failed = chat?.problem ?? null;
  const sending = chat?.sending === true;
  const sendable = text.trim().length > 0 && !sending && failed === null;
  return (
    // On Android the box only keeps its gap to the keyboard, and the screen ends at its top (KeyboardLiftedView).
    <KeyboardAvoidingContainer enabled={Platform.OS === 'android'} style={styles.screen}>
      <ScrollView
        style={styles.transcript}
        contentContainerStyle={styles.transcriptContent}
        keyboardShouldPersistTaps="handled"
      >
        {sending ? (
          <View style={styles.bubble}>
            <Text style={styles.bubbleText}>{text}</Text>
          </View>
        ) : null}
        {failed !== null ? (
          <View style={styles.card} accessibilityRole="alert">
            <Text style={styles.cardTitle}>{StartingChatCopy.failedTitle}</Text>
            <Text style={styles.cardBody}>{failed}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => retryStartingChat(startingId)}
              style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
            >
              <Text style={styles.buttonText}>{StartingChatCopy.tryAgain}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
      <KeyboardLiftedView padBelow={false}>
        {(bottom) => (
          <View style={[styles.dock, { paddingBottom: bottom + 8 }]}>
            {failed === null ? (
              <View style={styles.status}>
                <ActivityIndicator size="small" color={P.muted} />
                <Text style={styles.statusText}>
                  {sending ? StartingChatCopy.sendsWhenReady : StartingChatCopy.starting}
                </Text>
              </View>
            ) : null}
            <View style={styles.row}>
              <TextInput
                ref={field}
                autoFocus
                onFocus={() => focus(startingId, true)}
                onBlur={() => focus(startingId, false)}
                multiline
                editable={!sending}
                value={sending ? '' : text}
                onChangeText={(next) => type(startingId, next)}
                placeholder={StartingChatCopy.placeholder}
                placeholderTextColor={P.muted}
                style={styles.input}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={StartingChatCopy.send}
                accessibilityState={{ disabled: !sendable }}
                disabled={!sendable}
                hitSlop={6}
                onPress={() => send(startingId)}
                style={({ pressed }) => [
                  styles.send,
                  !sendable ? styles.dim : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Glyph name="arrow-up" size={16} color={P.send.ink} strokeWidth={2.4} />
              </Pressable>
            </View>
          </View>
        )}
      </KeyboardLiftedView>
    </KeyboardAvoidingContainer>
  );
}

const useStyles = themedStyles((P) => ({
  screen: { flex: 1 },
  transcript: { flex: 1 },
  transcriptContent: { flexGrow: 1, justifyContent: 'flex-end', padding: 14, gap: 12 },
  bubble: {
    alignSelf: 'flex-end',
    maxWidth: '85%',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: P.neutralFill,
    opacity: 0.7,
  },
  bubbleText: { color: P.foreground, fontSize: 15, lineHeight: 21 },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.border,
    backgroundColor: P.composerBackground,
    padding: 14,
    gap: 6,
  },
  cardTitle: { color: P.foreground, fontSize: 15, fontWeight: '600' },
  cardBody: { color: P.muted, fontSize: 14, lineHeight: 20 },
  button: {
    alignSelf: 'flex-start',
    marginTop: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonText: { color: P.foreground, fontSize: 14, fontWeight: '500' },
  dock: {
    borderTopWidth: 1,
    borderTopColor: P.composerBorder,
    backgroundColor: P.composerBackground,
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { color: P.muted, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 32, maxHeight: 160, color: P.foreground, fontSize: 16, padding: 0, paddingVertical: 5 },
  send: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.send.fill,
  },
  dim: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
}));
