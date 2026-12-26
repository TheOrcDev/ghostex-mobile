/**
 * The async question strip: questions a still-working agent (Codex) asks without stopping, drawn
 * from `asyncQuestions`. Port of desktop `async_questions.rs`: the same header, the same
 * option rows and the same Skip / Send answer actions and payloads.
 */

import { useCallback, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import { useChatViewSize } from '../chatPlacement';
import type { RustChat } from '../../rust/useRustChat';
import { AddPicturesButton, AnswerPictureTiles, useAnswerPictures } from '../composer/answerPictures';
import { answerWords, withWords, wordsOffset } from '../composer/answerText';
import { useAnswerGuard } from './AnswerGuard';
import { Glyph } from './icons';
import { ErrorLine } from './ErrorLine';
import { arr, obj } from './json';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { CardButton, ChoiceRow, Spinner } from './primitives';
import { useEchoedText } from './useEchoedText';
import { FoldChevron } from '../transcript/foldChevron';

export function AsyncQuestionsCard({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const { dispatch } = chat;
  const { height } = useChatViewSize();
  const state = document.asyncQuestions;
  const question = state?.question;
  const key = question?.key ?? '';
  const options = question?.options ?? [];
  // Folded, the answers are out of sight, so they wait from the moment the card is opened.
  const guard = useAnswerGuard(`${key}:${state?.collapsed}`, arr(obj(question)?.realOptions ?? options).map(String));
  const send = guard.press(() => dispatch({ type: 'asyncQuestionSend' }));
  const report = useCallback((text: string) => dispatch({ type: 'asyncQuestionText', key, text }), [dispatch, key]);
  const [answer, setAnswer] = useEchoedText(key, state?.draft?.other ?? '', report);
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const selection = useRef<{ start: number; end: number } | null>(null);
  const pictures = useAnswerPictures(chat, {
    read: () => answerRef.current,
    selection: () => selection.current,
    write: (text, caret) => {
      answerRef.current = text;
      const at = wordsOffset(text, caret);
      selection.current = { start: at, end: at };
      setAnswer(text);
    },
    others: () => '',
    question: key,
  });
  const picturesSaving = pictures.saving > 0;
  useEffect(() => {
    if (!picturesSaving) return;
    dispatch({ type: 'asyncQuestionImagesPending', pending: true });
    return () => dispatch({ type: 'asyncQuestionImagesPending', pending: false });
  }, [dispatch, picturesSaving]);
  if (state === undefined || question === undefined || typeof question.key !== 'string') return null;

  const collapsed = state.collapsed;
  const count = state.count || 1;
  const busy = state.disabled;
  const inputLocked = state.submitting || state.loading;

  const header = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={collapsed ? 'Expand questions from Codex' : 'Collapse questions from Codex'}
      onPress={() => dispatch({ type: 'asyncQuestionToggle' })}
      style={({ pressed }) => [styles.header, pressed && { backgroundColor: P.pressedFill }]}
    >
      <View style={styles.indicator}>
        {state.working ? (
          <View style={StyleSheet.absoluteFill}>
            <Spinner size={16} color={P.asyncSpinner} periodMs={820} />
          </View>
        ) : null}
        <View style={styles.dot} />
      </View>
      <Text style={styles.headerTitle}>{count > 1 ? 'Questions from Codex' : 'Question from Codex'}</Text>
      <Text style={styles.headerMeta} numberOfLines={1}>
        {state.working ? 'Still working' : ''}
      </Text>
      <Text style={styles.headerCount}>{`${state.index + 1}/${count}`}</Text>
      <FoldChevron open={!collapsed} size={16} color={P.foreground} />
    </Pressable>
  );

  return (
    <View style={styles.card}>
      {header}
      {collapsed ? null : (
        <ScrollView
          style={{ maxHeight: Math.min(360, Math.max(64, height * 0.42 - 44)) }}
          contentContainerStyle={styles.body}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>{question.title}</Text>
          {options.length > 0 ? (
            <View style={styles.options}>
              {options.map((option, optionIndex) => (
                <ChoiceRow
                  key={`${optionIndex}`}
                  label={option}
                  selected={state.selected.includes(optionIndex)}
                  disabled={busy}
                  onPress={guard.press(() => dispatch({ type: 'asyncQuestionOption', key, index: optionIndex }))}
                />
              ))}
            </View>
          ) : null}
          <View style={styles.answerRow}>
            <TextInput
              accessibilityLabel="Your answer"
              onSelectionChange={(event) => {
                selection.current = event.nativeEvent.selection;
              }}
              style={styles.answer}
              value={answerWords(answer)}
              onChangeText={(words) => setAnswer(withWords(answerRef.current, words))}
              editable={!inputLocked}
              multiline
              submitBehavior="submit"
              returnKeyType="send"
              onSubmitEditing={send}
              placeholder={
                options.length > 0
                  ? state.selected.length > 0
                    ? 'Add a note (optional)'
                    : 'Or type your own answer'
                  : 'Write your answer…'
              }
              placeholderTextColor={P.placeholder}
            />
            <AddPicturesButton
              color={P.muted}
              pressedColor={P.input}
              disabled={inputLocked || picturesSaving}
              onPress={pictures.pick}
            />
          </View>
          <AnswerPictureTiles
            answer={answer}
            saving={pictures.saving}
            {...(inputLocked ? {} : { onRemove: pictures.remove })}
          />
          {pictures.error === null ? null : <ErrorLine message={pictures.error} />}
          {state.error.length > 0 ? <ErrorLine message={state.error} /> : null}
          {state.canSend === false ? (
            <Text style={styles.readOnly}>Answers are unavailable while this chat is read-only or disconnected.</Text>
          ) : null}
          <View style={styles.actions}>
            {count > 1 ? (
              <>
                <NavButton
                  label="Previous question"
                  icon="chevron-left"
                  disabled={state.previousDisabled}
                  onPress={() => dispatch({ type: 'asyncQuestionNavigate', direction: 'previous' })}
                />
                <NavButton
                  label="Next question"
                  icon="chevron-right"
                  disabled={state.nextDisabled}
                  onPress={() => dispatch({ type: 'asyncQuestionNavigate', direction: 'next' })}
                />
              </>
            ) : null}
            <View style={styles.spacer} />
            <CardButton
              key="skip"
              label="Skip"
              tint={P.primary}
              disabled={busy}
              onPress={guard.press(() => dispatch({ type: 'asyncQuestionSkip' }))}
            />
            <CardButton
              key="send"
              label={state.submitting ? 'Sending…' : 'Send answer'}
              disabled={busy || state.answer.trim().length === 0}
              onPress={send}
            />
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function NavButton({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: 'chevron-left' | 'chevron-right';
  disabled: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.nav, disabled && { opacity: 0.5 }, pressed && { backgroundColor: P.input }]}
    >
      <Glyph name={icon} size={16} color={P.primary} />
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  card: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.inputBorder,
    backgroundColor: P.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  indicator: {
    width: 16,
    height: 16,
  },
  dot: {
    position: 'absolute',
    left: 5,
    top: 5,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: P.asyncDot,
  },
  headerTitle: {
    color: P.primary,
    fontSize: 12,
    fontWeight: '500',
  },
  headerMeta: {
    flex: 1,
    minWidth: 0,
    color: P.muted,
    fontSize: 12,
  },
  headerCount: {
    color: P.muted,
    fontSize: 12,
  },
  body: {
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: {
    color: P.foreground,
    fontSize: 13,
    lineHeight: 18,
  },
  options: {
    gap: 6,
  },
  answerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
  },
  answer: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    maxHeight: 118,
    color: P.foreground,
    fontSize: 13,
    lineHeight: 20,
    borderWidth: 1,
    borderColor: P.inputBorder,
    borderRadius: 12,
    backgroundColor: P.background,
    paddingHorizontal: 10,
    paddingVertical: 8,
    textAlignVertical: 'top',
  },
  readOnly: {
    color: P.muted,
    fontSize: 13,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  spacer: {
    flex: 1,
  },
  nav: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
