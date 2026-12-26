/**
 * Ghostex's own prompt queue above the input (`queue.rs`, React's `session-chat-queue-rows.tsx`):
 * one line per prompt with its grip, preview, and Retry / Edit / Pause / Send now / Delete. A phone has no
 * hover, so the controls stay on screen (React's `@media (hover: none)` rule). Dragging the grip
 * moves a row (`moveQueue`, the drop desktop sends).
 */

import { coreText } from '../../../i18n/coreText';
import { useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, Pressable, ScrollView, Text, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import type { ChatDocument, QueuedPrompt } from '../../rust/document';
import { Glyph, type GlyphName } from './icons';
import { PictureTile } from './AttachmentPreviews';
import { Markdown } from '../transcript/markdown/Markdown';
import { Sheet } from './Sheet';
import { useDispatchWithAnswerCancel } from '../transcript/context';
import { PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { GhostexUiScale, colorWithOpacity } from '../../../theme/palette';

const ROW_HEIGHT = 34;
const ROW_GAP = 4;

/**
 * A failed row's line, in the chat's one wording for a message that did not go out (core `composer/delivery_card.rs`
 * `plain_reason`): the reason without the instructions written into it, since the row's buttons say what to do.
 */
function notSent(reason: string | null | undefined): string {
  let text = (reason ?? '').trim();
  for (const lead of ['Not sent.', 'Not sent:', 'Not delivered:']) {
    if (text.startsWith(lead)) text = text.slice(lead.length).trimStart();
  }
  for (const tail of [
    ' Retry, or open Terminal view to check it.',
    ' Open Terminal view to check it.',
    ' Send it again.',
  ]) {
    if (text.endsWith(tail)) text = text.slice(0, -tail.length).trimEnd();
  }
  return text.length > 0 ? `${coreText('Not sent')}. ${coreText(text)}` : coreText('Not sent');
}

export function QueueList({
  document,
  dispatch: rawDispatch,
}: {
  document: ChatDocument;
  dispatch: (action: UserAction) => void;
}) {
  const styles = useStyles();
  const dispatch = useDispatchWithAnswerCancel(rawDispatch);
  // The row whose status chip was tapped or held: its full sentence shows under the list.
  const [shown, setShown] = useState<{ id: string; part: RowDetail } | null>(null);
  // The row whose message shows in the sheet (a tap on the row).
  const [opened, setOpened] = useState<string | null>(null);
  const prompts = document.queue.prompts.filter((prompt) => prompt.startupSend !== true);
  const capabilities = document.queue.capabilities;
  if (!capabilities.supported || prompts.length === 0) return null;
  const blocked = typeof document.sendBlockedReason === 'string';
  const canDrag = !blocked && prompts.length > 1 && capabilities.canReorder;
  // The sentence sits under the list rather than in the row, whose fixed height the drag math
  // counts on; the chip in the row says the short form (desktop: the chip's tooltip, queue.rs).
  const shownPrompt = shown === null ? undefined : prompts.find((prompt) => prompt.id === shown.id);
  const detail = shown === null || shownPrompt === undefined ? '' : waitReason(shownPrompt);
  const openedPrompt = opened === null ? undefined : prompts.find((prompt) => prompt.id === opened);
  return (
    <View style={styles.list} accessibilityLabel="Queued prompts">
      {prompts.map((prompt, index) => (
        <QueueRow
          key={prompt.id}
          prompt={prompt}
          index={index}
          count={prompts.length}
          canDrag={canDrag}
          blocked={blocked}
          capabilities={capabilities}
          onCard={document.sendFailureCardPromptId === prompt.id}
          shownPart={shown?.id === prompt.id ? shown.part : null}
          onDetailPress={(part, hold) =>
            setShown((current) =>
              current?.id === prompt.id && current.part === part && !hold ? null : { id: prompt.id, part },
            )
          }
          onOpen={() => setOpened(prompt.id)}
          onMove={(to) => {
            const target = prompts[to];
            if (target !== undefined && to !== index)
              dispatch({ type: 'moveQueue', promptId: prompt.id, targetId: target.id });
          }}
          dispatch={dispatch}
        />
      ))}
      {detail.length > 0 ? (
        <Text style={styles.waitReason} accessibilityRole="text">
          {detail}
        </Text>
      ) : null}
      <QueuedMessageSheet prompt={openedPrompt} onClose={() => setOpened(null)} />
    </View>
  );
}

/**
 * CDXC:SessionChat 2026-11-29 DECISION: User (Q5373): "clicking on anywhere in the queued message line we should see
 * a pop up like this one [the to-do's detail] but it should show the queued prompt text and the images like we show
 * them in teh chat box". The phone's form of the desktop's popup (native_chat/queued_prompt_panel.rs) is the sheet
 * the to-do opens in (WorkCards.tsx), with the whole message and the chat box's own picture tiles; a tile opens the
 * viewer. It closes by itself once the message goes out or is deleted.
 */
function QueuedMessageSheet({ prompt, onClose }: { prompt: QueuedPrompt | undefined; onClose: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  // The words marked as a sent prompt's bubble is, so a picture written into them draws as its thumbnail (core
  // `queue_row_detail_markdown`, CDXC:SessionChat 2026-12-05); the tiles are the pictures they do not already draw.
  const marked = prompt?.detailMarkdown ?? '';
  const images = (marked.length > 0 ? prompt?.detailImages : prompt?.images) ?? [];
  const words = (prompt?.detailText ?? '').length > 0 ? (prompt?.detailText ?? '') : (prompt?.text ?? '');
  const status = prompt === undefined ? '' : prompt.state === 'failed' ? coreText('Not sent') : coreText((prompt.waitLabel ?? '').trim());
  return (
    <Sheet
      visible={prompt !== undefined}
      onClose={onClose}
      title={(prompt?.detailTitle ?? '').length > 0 ? prompt?.detailTitle : 'Queued message'}
      subtitle={status.length > 0 ? status : undefined}
      maxHeight="85%"
    >
      {prompt !== undefined ? (
        <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent}>
          {marked.length > 0 ? (
            <Markdown
              text={marked}
              realText={typeof prompt.realDetailMarkdown === 'string' ? prompt.realDetailMarkdown : undefined}
              references={prompt.detailReferences}
              color={P.foreground}
              breaks
              strips={false}
            />
          ) : words.trim().length > 0 ? (
            <Text style={styles.sheetText} selectable>
              {words}
            </Text>
          ) : null}
          {images.length > 0 ? (
            <View style={styles.sheetPictures}>
              {images.map((_, index) => (
                <PictureTile key={`${prompt.id}:${index}`} images={images} index={index} />
              ))}
            </View>
          ) : null}
        </ScrollView>
      ) : null}
    </Sheet>
  );
}

/** What a press on a row's status chip shows under the list: its sentence. */
type RowDetail = 'wait';

/** Why gxserver still holds a waiting row, once it has waited about a minute; empty otherwise. */
function waitReason(prompt: QueuedPrompt): string {
  return prompt.state === 'failed' ? '' : coreText((prompt.waitReason ?? '').trim());
}

function QueueRow({
  prompt,
  index,
  count,
  canDrag,
  blocked,
  capabilities,
  onCard,
  shownPart,
  onDetailPress,
  onOpen,
  onMove,
  dispatch,
}: {
  prompt: QueuedPrompt;
  index: number;
  count: number;
  canDrag: boolean;
  blocked: boolean;
  capabilities: ChatDocument['queue']['capabilities'];
  /** The card that stands for this failed row is showing, with its own Retry. */
  onCard: boolean;
  /** Which of this row's details shows under the list, if any. */
  shownPart: RowDetail | null;
  /** A tap toggles a detail; a hold (`hold`) shows it. */
  onDetailPress: (part: RowDetail, hold: boolean) => void;
  /** A tap on the row opens its message in the sheet. */
  onOpen: () => void;
  onMove: (to: number) => void;
  dispatch: (action: UserAction) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const busy = prompt.busy;
  const failed = prompt.state === 'failed';
  const paused = prompt.paused === true;
  const locked = blocked || busy;
  const reason = waitReason(prompt);
  const label = coreText((prompt.waitLabel ?? '').trim());
  const moreLines = prompt.moreLines ?? '';
  const fullText = prompt.fullText ?? '';
  const pictures = prompt.images?.length ?? 0;
  // A row gxserver has not answered for yet (core `QUEUEING_PROMPT_ID_PREFIX`) has no id to show it by.
  const opens = !prompt.id.startsWith('queueing:');
  const offset = useRef(new Animated.Value(0)).current;
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ index, count, onMove });
  latest.current = { index, count, onMove };
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => setDragging(true),
      onPanResponderMove: (_, gesture) => offset.setValue(gesture.dy),
      onPanResponderRelease: (_, gesture) => {
        const { index: from, count: total, onMove: move } = latest.current;
        const to = Math.min(total - 1, Math.max(0, from + Math.round(gesture.dy / (ROW_HEIGHT + ROW_GAP))));
        offset.setValue(0);
        setDragging(false);
        move(to);
      },
      onPanResponderTerminate: () => {
        offset.setValue(0);
        setDragging(false);
      },
    }),
  ).current;

  const actions: { glyph: GlyphName; label: string; action: UserAction; show: boolean; disabled: boolean }[] = [
    {
      glyph: 'refresh',
      label: 'Retry',
      action: { type: 'retryQueue', promptId: prompt.id },
      show: capabilities.canRetry && failed && !onCard,
      disabled: blocked,
    },
    {
      glyph: 'pencil',
      label: 'Edit',
      action: { type: 'removeQueue', promptId: prompt.id, edit: true },
      show: capabilities.canEdit,
      disabled: locked,
    },
    // CDXC:SessionChat 2026-12-12 DECISION: User: "let me please pause sending a queued item so it stays bottom of
    // queue". Pause / Resume sits beside Send now as on the desktop (native_chat/queue.rs); gxserver keeps a paused row
    // at the bottom and never sends it on its own (session_chat_queue.rs `deliverable_head`).
    {
      glyph: paused ? 'player-play' : 'mode-pause',
      label: paused ? 'Resume' : 'Pause',
      action: { type: 'pauseQueue', promptId: prompt.id, paused: !paused },
      show: prompt.canPause === true,
      disabled: busy,
    },
    {
      glyph: 'arrow-up',
      label: 'Send now',
      action: { type: 'sendQueue', promptId: prompt.id },
      show: capabilities.canSendNow,
      disabled: locked,
    },
    {
      glyph: 'trash',
      label: 'Delete',
      action: { type: 'removeQueue', promptId: prompt.id },
      show: capabilities.canRemove,
      disabled: locked,
    },
  ];

  return (
    <Animated.View
      style={[
        styles.row,
        failed ? styles.rowFailed : null,
        paused ? styles.rowPaused : null,
        dragging ? styles.rowDragging : null,
        { transform: [{ translateY: offset }], zIndex: dragging ? 2 : 0 },
      ]}
    >
      {canDrag && !busy ? (
        <View
          {...responder.panHandlers}
          style={styles.grip}
          accessibilityRole="adjustable"
          accessibilityLabel="Reorder queued prompt"
        >
          <Glyph name="grip-vertical" size={15} color={P.muted} strokeWidth={1.8} />
        </View>
      ) : (
        <View style={[styles.grip, busy ? null : styles.gripInert]}>
          {busy ? (
            <ActivityIndicator size="small" color={P.muted} />
          ) : (
            <Glyph name="grip-vertical" size={15} color={P.muted} strokeWidth={1.8} />
          )}
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${prompt.preview}. Show the whole message`}
        disabled={opens === false}
        onPress={onOpen}
        style={({ pressed }) => [styles.body, pressed ? styles.bodyPressed : null]}
      >
        <Text
          style={[
            styles.text,
            failed ? styles.textFailed : null,
            prompt.state === 'sending' ? styles.textSending : null,
          ]}
          numberOfLines={1}
        >
          {prompt.preview}
        </Text>
        {moreLines.length > 0 && fullText.length > 0 ? (
          // CDXC:SessionChat 2026-11-29 DECISION: supersedes Q4866's tap on "+N lines" showing the message under
          // the list: User (Q5373) wants a tap anywhere on the row to open the message, so the count is plain words
          // in the row and the whole message is in the sheet (desktop keeps the hover tooltip).
          <Text style={styles.moreLinesText} numberOfLines={1}>
            {moreLines}
          </Text>
        ) : null}
        {pictures > 0 ? (
          <View style={styles.pictureChip} accessibilityLabel={prompt.picturesLabel}>
            <Glyph name="photo" size={11} color={P.muted} />
            <Text style={styles.waitChipText}>{pictures}</Text>
          </View>
        ) : null}
        {failed ? (
          <View style={styles.error}>
            <Glyph name="alert-triangle" size={13} color={P.error} />
            <Text style={styles.errorText} numberOfLines={1}>
              {notSent(prompt.errorMessage)}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {reason.length > 0 && label.length > 0 ? (
        // CDXC:SessionChat 2026-11-25 DECISION: User (Q4865, "chip"): the status is a short chip on
        // the row's right, worded by gxserver (`waitLabel`, wait_reason.rs) as on the desktop, and
        // "the full text on hovering on that status pill": a phone has no hover, so a tap or a hold
        // on the chip shows the sentence, as the (i) of a background task does (WorkingStrip.tsx).
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={reason}
          accessibilityState={{ expanded: shownPart === 'wait' }}
          hitSlop={6}
          onPress={() => onDetailPress('wait', false)}
          onLongPress={() => onDetailPress('wait', true)}
          style={({ pressed }) => [styles.waitChip, pressed ? styles.actionPressed : null]}
        >
          <Glyph name={paused ? 'mode-pause' : 'clock'} size={11} color={P.muted} />
          <Text style={styles.waitChipText} numberOfLines={1}>
            {label}
          </Text>
        </Pressable>
      ) : null}
      {actions
        .filter((entry) => entry.show)
        .map((entry) => (
          <Pressable
            key={entry.label}
            accessibilityRole="button"
            accessibilityLabel={entry.label}
            disabled={entry.disabled}
            hitSlop={4}
            onPress={() => dispatch(entry.action)}
            style={({ pressed }) => [
              styles.action,
              pressed ? styles.actionPressed : null,
              entry.disabled ? styles.disabled : null,
            ]}
          >
            <Glyph name={entry.glyph} size={15} color={P.muted} />
          </Pressable>
        ))}
    </Animated.View>
  );
}

const useStyles = themedStyles((P) => ({
  list: { gap: ROW_GAP, paddingBottom: 6, maxHeight: 5 * (ROW_HEIGHT + ROW_GAP) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: ROW_HEIGHT,
    borderRadius: GhostexUiScale.chat,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingRight: 2,
    backgroundColor: P.panel,
  },
  rowFailed: {},
  rowPaused: { opacity: 0.55, borderStyle: 'dashed', borderColor: P.border },
  rowDragging: { backgroundColor: P.cardPanel, opacity: 0.9 },
  grip: { width: 26, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  gripInert: { opacity: 0.35 },
  body: {
    flex: 1,
    minWidth: 0,
    height: ROW_HEIGHT - 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 6,
  },
  bodyPressed: { backgroundColor: P.controlPressed },
  text: { flex: 1, minWidth: 64, color: P.muted, fontSize: 13 },
  pictureChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
    height: 22,
    paddingHorizontal: 8,
    borderRadius: 11,
    backgroundColor: colorWithOpacity(P.foreground, 6),
  },
  sheetScroll: { flexGrow: 0 },
  sheetContent: { paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  sheetText: { color: P.foreground, fontSize: PROSE_SIZE, lineHeight: Math.round(PROSE_SIZE * 1.45) },
  sheetPictures: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  textFailed: { color: P.muted },
  textSending: { opacity: 0.7 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, maxWidth: '45%' },
  errorText: { color: P.cardMuted, fontSize: 11.5, flexShrink: 1 },
  waitReason: { color: P.muted, fontSize: 11.5, paddingLeft: 26, paddingRight: 8 },
  waitChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
    height: 22,
    paddingHorizontal: 8,
    marginLeft: 2,
    borderRadius: 11,
    backgroundColor: colorWithOpacity(P.foreground, 6),
  },
  waitChipText: { color: P.muted, fontSize: 11.5 },
  moreLinesText: { flexShrink: 0, paddingHorizontal: 4, color: colorWithOpacity(P.muted, 75), fontSize: 11.5 },
  action: { width: 30, height: 30, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  actionPressed: { backgroundColor: P.controlPressed },
  disabled: { opacity: 0.4 },
}));
