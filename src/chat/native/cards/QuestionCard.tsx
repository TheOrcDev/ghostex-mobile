/**
 * The agent's blocking question (`AskUserQuestion` and the like) and its approval request, drawn
 * from `questionCard` and `prompt`. Port of desktop `question.rs` and `approval.rs`: the same
 * copy, the same actions and payloads.
 *
 * While `prompt.kind` is `question` desktop draws this card in place of the composer; the screen
 * decides that (see `questionReplacesComposer`).
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import { useChatViewSize } from '../chatPlacement';
import type { RustChat } from '../../rust/useRustChat';
import { RECONNECTING_NOTE, questionOptionAnswer } from './answers';
import { useAnswerGuard } from './AnswerGuard';
import { ApprovalSpansText, hasApprovalSpans, hasShortApprovalDisplay } from './ApprovalText';
import { AddPicturesButton, AnswerPictureTiles, useAnswerPictures } from '../composer/answerPictures';
import { answerWords, withWords, wordsOffset } from '../composer/answerText';
import { Glyph } from './icons';
import { arr, isTrue, obj, realOf, realStr, str } from './json';
import { MONO_FONT, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { AskCard, AskHead, AskOption, PrimaryButton, ProgressDots } from './askCard';
import { SingleLineTile } from '../transcript/singleLineCard';
import { CardButton, CardHeader, StatusCard, useCardText } from './primitives';
import { ApprovalCard } from './ApprovalCard';
import { useEchoedText } from './useEchoedText';
import { ErrorLine } from './ErrorLine';
import { AutopilotLine } from './AutopilotLine';

/**
 * The share of the window (of a chat in a pane: the chat's own height, `chatPlacement`) the cards band above the
 * composer may take (`NativeChatCards`).
 */
export const CARD_BAND_SHARE = 0.6;

/**
 * CDXC:SessionChat 2026-10-23 DECISION: User: "please make the height of this limited and the text in the middle scrollable. right now it sometimes becomes super tall and i can't click on the buttons at the bottom." The card stands in for the composer at the foot of the cards band, so it is no taller than that band (less its top padding): its head, options and footer keep their height and only the question text scrolls. The options keep their own scroll at under half the card. Desktop caps its card the same way (`question_card_max_height` in apps/desktop/src/app/native_chat/question.rs).
 */
function questionCardMaxHeight(viewHeight: number): number {
  return viewHeight * CARD_BAND_SHARE - 8;
}

/** Desktop returns the question card instead of the composer for a `question` prompt. */
export function questionReplacesComposer(document: ChatDocument | null | undefined): boolean {
  return document?.questionCard?.visible === true && str(document.prompt, 'kind') === 'question';
}

export function QuestionCard({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const cardText = useCardText();
  const card = document.questionCard;
  if (card?.visible !== true) return null;
  if (card.loading) {
    return (
      <StatusCard
        header={<CardHeader icon="help-circle" title="Question" />}
        body={[
          <Text key="restoring" style={cardText.prose}>
            Restoring your answer…
          </Text>,
        ]}
      />
    );
  }
  if (str(document.prompt, 'kind') === 'approval') {
    return <ApprovalCard chat={chat} document={document} />;
  }
  return <QuestionPromptCard chat={chat} document={document} />;
}

function QuestionPromptCard({ chat, document }: { chat: RustChat; document: ChatDocument }) {
  const cardText = useCardText();
  const styles = useStyles();
  const P = useTranscriptTheme();
  const { dispatch } = chat;
  const maxHeight = questionCardMaxHeight(useChatViewSize().height);
  const card = document.questionCard;
  const prompt = document.prompt;
  const questions = arr(obj(prompt)?.questions);
  const count = questions.length;
  const index = card.questionIndex ?? 0;
  const question = questions[index];
  const draft = card.drafts[index] ?? { indices: [], other: '' };
  const multi = isTrue(question, 'multiSelect');
  const header = str(question, 'header');
  const promptKey = useMemo(() => JSON.stringify(prompt), [prompt]);
  const options = arr(obj(question)?.options);
  const realPrompt = useMemo(() => JSON.stringify(realOf(prompt)), [prompt]);
  const [collapsedKey, setCollapsedKey] = useState<string | null>(null);
  const [questionExpanded, setQuestionExpanded] = useState(false);
  const collapsed = collapsedKey === promptKey;
  // Folded, the options are out of sight, so the answers wait from the moment the card is opened.
  const guard = useAnswerGuard(
    `${realPrompt}:${index}:${collapsed}`,
    options.map((option) => realStr(option, 'label')),
  );
  const next = guard.press(() => dispatch({ type: 'questionNext' }));

  const reportText = useCallback((text: string) => dispatch({ type: 'questionText', text }), [dispatch]);
  const [other, setOther] = useEchoedText(`${promptKey}:${index}`, draft.other ?? '', reportText);
  const otherRef = useRef(other);
  otherRef.current = other;
  const selection = useRef<{ start: number; end: number } | null>(null);
  const pictures = useAnswerPictures(chat, {
    read: () => otherRef.current,
    selection: () => selection.current,
    write: (text, caret) => {
      otherRef.current = text;
      const at = wordsOffset(text, caret);
      selection.current = { start: at, end: at };
      setOther(text);
    },
    others: () =>
      card.drafts
        .map((entry, at) => (at === index ? '' : (entry.other ?? '')))
        .filter((text) => text.length > 0)
        .join('\n'),
    question: `${promptKey}:${index}`,
  });
  // The card stays on its question until a picture is saved, so the answer never goes without it.
  const busy = card.busy || pictures.saving > 0;
  const allowCustom = obj(question)?.allowCustom !== false;

  // The header names the ask over the question's own header and its place (desktop question.rs, CDXC:SessionChat 2026-10-11).
  const detail = collapsed
    ? str(question, 'question')
    : count > 1
      ? header.length > 0
        ? `${header} · ${index + 1} of ${count}`
        : `${index + 1} of ${count}`
      : header;
  const head = (
    <AskHead
      lead={<SingleLineTile glyph="checklist" badge="ask" ring={P.cardPanel} />}
      title="Needs your answer"
      detail={detail}
      trailing={count > 1 && !collapsed ? <ProgressDots index={index} count={count} /> : undefined}
      chevron={collapsed ? 'closed' : 'open'}
      accessibilityLabel={collapsed ? 'Show the question and its options' : 'Hide the question and its options'}
      onPress={() => setCollapsedKey(collapsed ? null : promptKey)}
    />
  );

  const footer = (
    <>
      {index > 0 ? <CardButton label="←" disabled={busy} onPress={() => dispatch({ type: 'questionBack' })} /> : null}
      {allowCustom ? (
        <View style={styles.answerField}>
          <View style={styles.answerLine}>
            <Glyph name="pencil" size={13} color={P.muted} />
            <TextInput
              accessibilityLabel="Your answer"
              onSelectionChange={(event) => {
                selection.current = event.nativeEvent.selection;
              }}
              style={styles.answerInput}
              value={answerWords(other)}
              onChangeText={(words) => setOther(withWords(otherRef.current, words))}
              editable={!busy}
              multiline
              submitBehavior="submit"
              returnKeyType="send"
              onSubmitEditing={next}
              placeholder={draft.indices.length > 0 ? 'Add a note (optional)' : 'Or type your own answer'}
              placeholderTextColor={P.placeholder}
            />
            <AddPicturesButton color={P.muted} pressedColor={P.pressedFill} disabled={busy} onPress={pictures.pick} />
          </View>
          <AnswerPictureTiles
            answer={other}
            saving={pictures.saving}
            {...(busy ? {} : { onRemove: pictures.remove })}
            style={styles.answerTiles}
          />
        </View>
      ) : (
        <View style={styles.spacer} />
      )}
      <CardButton
        label="Cancel"
        disabled={busy}
        onPress={guard.press(() => dispatch({ type: 'questionCancel' }))}
      />
      <PrimaryButton
        label={card.controls.label}
        disabled={busy || card.controls.disabled}
        onPress={next}
      />
    </>
  );

  return (
    <AskCard head={head} footer={footer} style={{ maxHeight }} bodyStyle={styles.shrinks}>
      {collapsed ? null : (
        <View style={[styles.body, styles.shrinks]}>
          <ScrollView style={styles.questionScroll} nestedScrollEnabled>
            {hasApprovalSpans(obj(question)?.questionDisplay) ? (
              <View style={{ gap: 4 }}>
                <ApprovalSpansText
                  display={obj(question)?.questionDisplay}
                  fallback={str(question, 'question')}
                  expanded={questionExpanded}
                  style={styles.question}
                  selectable
                />
                {hasShortApprovalDisplay(obj(question)?.questionDisplay) ? (
                  <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setQuestionExpanded((was) => !was)}>
                    <Text style={cardText.hint}>{questionExpanded ? 'Show less' : 'Show all'}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <Text style={styles.question}>{str(question, 'question')}</Text>
            )}
          </ScrollView>
          {multi ? <Text style={[cardText.hint, styles.multiHint]}>Select one or more options.</Text> : null}
          <ScrollView
            style={{ maxHeight: maxHeight * 0.45 }}
            contentContainerStyle={styles.options}
            nestedScrollEnabled
          >
            {options.map((option, optionIndex) => {
              // A multi-select note is sent beside the picks, so they stay visible while it is typed.
              const selected = (multi || draft.other.trim().length === 0) && draft.indices.includes(optionIndex);
              const preview = str(option, 'preview');
              return (
                <View key={optionIndex} style={styles.optionWithPreview}>
                  <AskOption
                    label={str(option, 'label')}
                    detail={str(option, 'description')}
                    picked={selected}
                    multiple={multi}
                    enabled={!busy}
                    onPress={guard.press(() => dispatch(questionOptionAnswer(optionIndex)))}
                  />
                  {/* The mockup Claude shows beside the option, under the row that picks it (desktop question.rs):
                      its lines kept as written, up to ten tall, then its own scroll; long lines scroll sideways
                      instead of wrapping, so the mockup's columns stay lined up. */}
                  {preview.length > 0 ? (
                    <ScrollView style={styles.optionPreview} nestedScrollEnabled persistentScrollbar>
                      <ScrollView
                        horizontal
                        nestedScrollEnabled
                        persistentScrollbar
                        contentContainerStyle={styles.optionPreviewLines}
                      >
                        <Text style={styles.commandText} selectable>
                          {preview.replace(/\n+$/, '')}
                        </Text>
                      </ScrollView>
                    </ScrollView>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
          {card.reconnecting === true ? <Text style={cardText.hint}>{RECONNECTING_NOTE}</Text> : null}
        </View>
      )}
      {pictures.error === null || collapsed ? null : <ErrorLine message={pictures.error} />}
      <AutopilotLine
        line={card.autopilot}
        dispatch={(action) => guard.press(() => dispatch(action))()}
      />
    </AskCard>
  );
}

const useStyles = themedStyles((P) => ({
  body: {
    gap: 12,
  },
  shrinks: {
    flexShrink: 1,
    minHeight: 0,
  },
  questionScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  question: {
    color: P.foreground,
    fontSize: 15,
    lineHeight: 22,
  },
  multiHint: {
    marginTop: -6,
  },
  options: {
    gap: 8,
  },
  answerField: {
    flexGrow: 1,
    flexBasis: 160,
    minWidth: 0,
    paddingLeft: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: P.inputBorder,
    backgroundColor: P.light ? P.background : P.cardRow,
  },
  answerLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  answerTiles: {
    paddingBottom: 8,
  },
  answerInput: {
    flex: 1,
    minWidth: 0,
    maxHeight: 96,
    color: P.foreground,
    fontSize: 13.5,
    lineHeight: 20,
    paddingVertical: 6,
    paddingHorizontal: 0,
  },
  spacer: {
    flexGrow: 1,
  },
  optionWithPreview: {
    gap: 6,
  },
  optionPreview: {
    // Ten 20px lines and the padding.
    maxHeight: 216,
    flexGrow: 0,
    marginLeft: 28,
    borderRadius: 6,
    backgroundColor: P.wellFill,
  },
  optionPreviewLines: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  commandText: {
    color: P.cardMuted,
    fontFamily: MONO_FONT,
    fontSize: 13,
    lineHeight: 20,
  },
}));
