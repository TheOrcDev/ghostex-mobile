/**
 * The transcript list. An inverted `FlatList` keeps the newest turn pinned to the bottom while the
 * reader is there and leaves their place alone when they have scrolled up (desktop's follow-tail
 * list, `scroll_bottom.rs`); older turns page in on their own near the top (`pagination.rs`), and
 * the Scroll to bottom pill comes up once the reader has left the bottom. Rows are keyed by
 * `transcriptItemKey`, and the host keeps unchanged items' identity across splices, so a frame
 * re-renders only the rows that moved.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type FlatList,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewInstance,
} from 'react-native';
import { FlatList as GestureFlatList } from 'react-native-gesture-handler';

import Animated, { FadeIn } from 'react-native-reanimated';

import { NestedVerticalScroll, useHorizontalSwipeGesture } from '../../../components/common/HorizontalSwipe';

import { NO_BAR_INSETS } from '../../../components/common/verticalBar/layout';
import { useScrollToBarEdges } from '../../../components/common/verticalBar/VerticalBarArea';
import { useSettingsStore } from '../../../settings/store';
import { useHasScreenArtBackdrop } from '../../../theme/ScreenArtBackdrop';
import { columnPercentStyle, useTranscriptColumnPercent } from './rowWidth';
import { transcriptItemKey, type ChatDocument, type TranscriptItem } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { EmptyTranscript } from '../cards';
import { holdForAnswer, holdsTranscript, releaseAnswerHold, useAnswerHold } from './answerHold';
import { useReaderPlace } from './readerPlace';
import { QuestionReplyHost } from './QuestionReply';
import {
  ChatImagesProvider,
  ChatLookProvider,
  RowDetailsProvider,
  TranscriptEnvProvider,
  TranscriptFlagsProvider,
  transcriptFlags,
  useDispatchWithAnswerCancel,
  useNativeChatUi,
  useTranscriptEnv,
  type TranscriptEnv,
} from './context';
import { arr, num, obj, str } from './json';
import { useTranscriptTheme } from './theme';
import { useChatTextKey } from './chatText';
import { TranscriptItemView } from './TranscriptItemRow';
import { QuestionFormsProvider } from './QuestionForm';
import { RowFindContext, type RowFind } from './searchHighlight';
import {
  QUESTION_PILL,
  QuestionAnchorsProvider,
  QuestionFlashProvider,
  questionAnchorKey,
  type QuestionAnchors,
  type QuestionFlash,
} from './OpenQuestions';
import { useTranscriptBottomStore } from './bottomStore';
import { TranscriptFieldRevealContext, useTranscriptFieldReveal } from './fieldReveal';
import { ROW_GAP } from './cardSpacing';
import { REPLY_FADE_MS, useReplyArrival } from './replyArrival';
import { chatLookOf } from './context';
import { rowGapOf, useRowGap } from './messageSpacing';
import { StatusTail, statusTailShown } from '../cards/WorkingCard';
import { quietLinesOf } from './quietLines';
import { QuietItem, QuietLinesContext, QuietRow, useQuietRow } from './quietView';
import {
  clearActiveTranscriptOffset,
  noteActiveTranscriptAnchor,
  noteActiveTranscriptOffset,
  takePendingRestoreScroll,
  type PendingRestoreScroll,
} from '../../../updates/reloadRestore';

/**
 * `scroll-bottom.json`: the pill's look and how far from the bottom it appears.
 *
 * CDXC:Mobile 2026-09-12 DECISION:
 * User: do not show the Ctrl+Shift+Down shortcut on the mobile Scroll to bottom button.
 */
const SCROLL_BOTTOM = {
  label: 'Scroll to bottom',
  edgeThreshold: 10,
  height: 24,
  fontSize: 11,
  paddingX: 10,
  bottom: 4,
  errorTone: {
    dark: { background: '#1c1617', border: 'rgba(248,113,113,0.18)', text: '#e8a5a5' },
    light: { background: '#fdf8f8', border: 'rgba(220,38,38,0.15)', text: '#b43a3a' },
  },
};
/**
 * At or under this many points from the end the reader is at the bottom and a collapsed composer
 * opens again (`COMPOSER_BOTTOM_THRESHOLD_PX` in the core, `composer_scroll.rs`).
 */
const COMPOSER_BOTTOM_THRESHOLD = 10;
/**
 * Space above the first row. The last row ends with the gap every row has, so nothing stands
 * between it and the working card but that gap (the 2026-10-18 DECISION in
 * packages/gx-chat-core/src/extras/working_card.rs; desktop `transcript.rs`).
 */
const TOP_PADDING = 32;
const ROW_MAX_WIDTH = 768;

const EMPTY_DETAILS = {};
const EMPTY_IMAGES = {};
const EMPTY_FORMS = {};

export type NativeTranscriptProps = {
  chat: RustChat;
  /** The rows to draw; the main transcript by default. */
  items?: readonly TranscriptItem[];
  /** False for a subagent's rows: no rewind, and the normal display mode. */
  main?: boolean;
  /**
   * The chat is on screen (the Terminal screen's `visible`). Only such a main transcript publishes the reader's place
   * (`bottomStore.ts`): a chat mounted hidden beside one on screen (the terminal pane's preloaded chat next to a chat in
   * the other pane) never takes it over, and its unmount never clears it.
   */
  active?: boolean;
  /** Stable `${machineId}:${sessionId}` key used to save and restore scroll offset across OTA reloads. */
  sessionKey?: string;
};

type Row = { item: TranscriptItem; index: number };

export { useTranscriptTheme } from './theme';

/** The providers every transcript row reads: how the list draws, the document's row flags, details and images. */
export function TranscriptScope({ chat, main, children }: { chat: RustChat; main: boolean; children: ReactNode }) {
  const theme = useTranscriptTheme();
  const filePreviews = useSettingsStore((store) => store.settings.sessionChatFileEditPreviews);
  const mutedThinking = useSettingsStore((store) => store.settings.sessionChatMutedThinking);
  const toolLines = useSettingsStore((store) => store.settings.chatToolCallLines);
  const state = chat.state;
  const document = state?.document ?? null;
  // A subagent's transcript uses the normal display, whatever the main chat's mode (desktop DECISION).
  // The chat's one view level (gx-chat-core `transcript/view_level.rs`): only Detailed drops the
  // Normal look and opens the work under each reply; Summary shows the Normal look too.
  const simple = main && document?.viewLevel !== 'detailed';
  const collapsePageCards = main && document?.collapsePageCards === true;
  const workOpen = main && !simple;
  const working = document?.working === true;
  // An answer sent from inside the main transcript stops it following the newest row (`answerHold.ts`).
  const chatDispatch = useDispatchWithAnswerCancel(chat.dispatch);
  const dispatch = useCallback<RustChat['dispatch']>(
    (action) => {
      if (main && holdsTranscript(action.type)) holdForAnswer();
      chatDispatch(action);
    },
    [chatDispatch, main],
  );
  const env = useMemo<TranscriptEnv>(
    () => ({
      dispatch,
      theme,
      simple,
      collapsePageCards,
      workOpen,
      filePreviews: main && filePreviews,
      mutedThinking,
      main,
      working,
      toolLines,
      uploadFiles: chat.uploadFiles,
      queryAsync: chat.queryAsync,
    }),
    [
      dispatch,
      chat.uploadFiles,
      chat.queryAsync,
      collapsePageCards,
      filePreviews,
      main,
      mutedThinking,
      simple,
      theme,
      workOpen,
      working,
      toolLines,
    ],
  );
  // The document is parsed afresh per frame, so the flags are keyed by their content.
  const flagsSignature =
    document === null
      ? ''
      : JSON.stringify([
          document.finalIds,
          document.answeredPages,
          document.answersBelow,
          document.withdrawnPages,
          document.pageOpenQuestions,
          document.laterQuestions,
          document.starredPages,
          document.openQuestions?.sections,
          document.savedPrompts,
          document.rewindAvailable,
          document.rewindEnabled,
          obj(document.composerActions)?.stash,
          obj(document.queue)?.capabilities,
          document.queueTakeBackIds,
          document.queueTakeBackBusy,
          document.attachingMessages,
          document.deferredWork,
          document.markedHeadingStrength,
          document.chatTextStrength,
          document.readAloud?.available,
          document.readAloud?.speakingId,
          obj(document.coordinatorBoard)?.itemTitles,
          document.chatLook,
        ]);
  const flags = useMemo(() => transcriptFlags(document), [flagsSignature]); // eslint-disable-line react-hooks/exhaustive-deps
  const chatLook = flags.chatLook;
  // Only the forms read this, and it changes with every pick, so it rides apart from the flags.
  const formsSignature = JSON.stringify(document?.questionForms ?? null);
  const forms = useMemo(() => document?.questionForms ?? EMPTY_FORMS, [formsSignature]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <TranscriptEnvProvider value={env}>
      <TranscriptFlagsProvider value={flags}>
        <ChatLookProvider value={chatLook}>
          <RowDetailsProvider value={state?.rowDetails ?? EMPTY_DETAILS}>
            <ChatImagesProvider value={state?.images ?? EMPTY_IMAGES}>
              <QuestionFormsProvider value={forms}>{children}</QuestionFormsProvider>
            </ChatImagesProvider>
          </RowDetailsProvider>
        </ChatLookProvider>
      </TranscriptFlagsProvider>
    </TranscriptEnvProvider>
  );
}

/**
 * The subagent viewer's row renderer (`NativeChatOverlays`' `renderTranscriptItem`): the same rows
 * as the main list, in the normal display mode and without rewind.
 */
export function useSubagentRowRenderer(chat: RustChat): (item: TranscriptItem, index: number) => ReactNode {
  return useCallback(
    (item: TranscriptItem) => (
      <TranscriptScope chat={chat} main={false}>
        <SubagentRow item={item} />
      </TranscriptScope>
    ),
    [chat],
  );
}

/** A subagent viewer row, ending with the transcript's row gap (Message spacing's, `messageSpacing.ts`; desktop `transcript_row_column`). */
function SubagentRow({ item }: { item: TranscriptItem }) {
  const rowGap = useRowGap();
  return (
    <View style={[styles.subagentRow, rowGap !== ROW_GAP && { paddingBottom: rowGap }]}>
      <TranscriptItemView item={item} />
    </View>
  );
}

/** How often, and how many times, a question jump looks for its drawn question before giving up. */
const QUESTION_SETTLE_MS = 80;
const QUESTION_SETTLE_TRIES = 15;

export function NativeTranscript({ chat, items, main = true, active = true, sessionKey }: NativeTranscriptProps) {
  const theme = useTranscriptTheme();
  const state = chat.state;
  const document = state?.document ?? null;
  const rows = items ?? state?.items ?? [];
  const { dispatch } = chat;

  const horizontalSwipe = useHorizontalSwipeGesture();
  const swipePan = main ? horizontalSwipe : null;
  const listRef = useRef<FlatList<Row>>(null);
  // A new chat text size remounts the list, so every row reads its sheets at the new size (`chatText.ts`).
  const textKey = useChatTextKey();
  // The chat view's list reaches under the iPhone Duo's side bar, its rows keep clear of it;
  // a transcript inside a card (a subagent's) keeps to the card.
  const listEdges = useScrollToBarEdges(undefined, main ? null : NO_BAR_INSETS);
  const hasScreenArt = useHasScreenArtBackdrop(theme.light);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const look = chatLookOf(document);
  // Message spacing: the space every row ends with (`messageSpacing.ts`).
  const rowGap = rowGapOf(look);
  // Quiet View's lines (`quietView.tsx`), in the main transcript only.
  const quietView = document?.quietView;
  const workCards = document?.workCards;
  const quietLines = useMemo(
    () => (main && document !== null ? quietLinesOf(document) : null),
    [main, quietView, workCards], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const data = useMemo(() => {
    const reversed: Row[] = [];
    for (let index = rows.length - 1; index >= 0; index -= 1) reversed.push({ item: rows[index]!, index });
    return reversed;
  }, [rows]);

  // Transcript search: highlight the words that matched in the rows that hold them, and bring the
  // selected one into view once per explicit navigation (`search.rs`).
  const search = main ? obj(document?.transcriptSearch) : null;
  const searchKey = JSON.stringify(search?.items ?? null);
  const searchItems = useMemo(
    () => new Set(arr(search?.items).filter((value): value is number => typeof value === 'number')),
    [searchKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const activeItem = num(search, 'activeItem');
  const activeInRow = num(search, 'activeInRow');
  const activeLabelKey = str(obj(search?.activeLabel), 'key');
  const activeLabelOccurrence = num(obj(search?.activeLabel), 'occurrence');
  const searchNeedle = str(search, 'query').trim().toLowerCase();
  const searchRevision = num(search, 'revision');
  const searchOpen = search !== null;
  const scrolledRevision = useRef<number | null>(null);
  useEffect(() => {
    if (!searchOpen) {
      scrolledRevision.current = null;
      return;
    }
    if (activeItem === null || searchRevision === scrolledRevision.current) return;
    scrolledRevision.current = searchRevision;
    const position = rows.length - 1 - activeItem;
    if (position >= 0 && position < rows.length) {
      listRef.current?.scrollToIndex({ index: position, viewPosition: 0.5, animated: true });
    }
  }, [activeItem, rows.length, searchOpen, searchRevision]);

  // Files and links: a row's jump scrolls to the message (or the turn holding it) once per click
  // (`composer/files_links.rs`); the core bumps `revision` each time.
  const filesJump = main ? (document?.filesLinks?.jump ?? null) : null;
  const filesJumpItem = filesJump?.item ?? null;
  const filesJumpRevision = filesJump?.revision ?? null;
  const filesJumped = useRef<number | null>(null);
  useEffect(() => {
    if (filesJumpRevision === null || filesJumpItem === null) {
      filesJumped.current = null;
      return;
    }
    if (filesJumpRevision === filesJumped.current) return;
    filesJumped.current = filesJumpRevision;
    const position = rows.length - 1 - filesJumpItem;
    if (position >= 0 && position < rows.length) {
      listRef.current?.scrollToIndex({ index: position, viewPosition: 0.5, animated: true });
    }
  }, [filesJumpItem, filesJumpRevision, rows.length]);

  // History: a card's jump scrolls to its message once per tap (`composer/sent_history.rs`).
  const sentJump = main ? (document?.sentHistory?.jump ?? null) : null;
  const sentJumpItem = sentJump?.item ?? null;
  const sentJumpRevision = sentJump?.revision ?? null;
  const sentJumped = useRef<number | null>(null);
  useEffect(() => {
    if (sentJumpRevision === null || sentJumpItem === null) {
      sentJumped.current = null;
      return;
    }
    if (sentJumpRevision === sentJumped.current) return;
    sentJumped.current = sentJumpRevision;
    const position = rows.length - 1 - sentJumpItem;
    if (position >= 0 && position < rows.length) {
      listRef.current?.scrollToIndex({ index: position, viewPosition: 0.5, animated: true });
    }
  }, [sentJumpItem, sentJumpRevision, rows.length]);

  // The Previous question pill and Q-tag links: scroll to the reply holding the question once per
  // jump with its end at the bottom of the screen, then, when that leaves the question's top above
  // the screen, bring the question's top a margin below the top (the rule on gx-chat-core's
  // `OpenQuestionJump`; desktop's `settle_question_row` lands the same way), and outline it for a
  // moment. A Q-tag jump lands on the form question it names. A jump made before this list existed
  // is not replayed.
  const openQuestions = main ? (document?.openQuestions ?? null) : null;
  const questionJump = openQuestions?.jump ?? null;
  const questionJumpRevision = questionJump?.revision ?? 0;
  const questionJumped = useRef<number | null>(null);
  const [questionFlash, setQuestionFlash] = useState<QuestionFlash | null>(null);
  const questionAnchors = useMemo<QuestionAnchors>(() => new Map(), []);
  const rootRef = useRef<ViewInstance>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A question jump's row that was too far to scroll to at once lands the same way on its retry.
  const questionRetry = useRef(false);
  useEffect(
    () => () => {
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (questionJumped.current === null) {
      questionJumped.current = questionJumpRevision;
      return;
    }
    if (questionJump === null || questionJumpRevision === questionJumped.current) return;
    questionJumped.current = questionJumpRevision;
    const position = rows.length - 1 - questionJump.item;
    const question = questionJump.question ?? null;
    if (position >= 0 && position < rows.length) {
      // Not animated, so the row's place can be measured as soon as it is drawn; rows above it
      // that were never measured do not matter, since the question is measured where it landed.
      questionRetry.current = true;
      listRef.current?.scrollToIndex({ index: position, viewPosition: 0, animated: false });
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
      const target = questionJump.target;
      let tries = 0;
      const settle = () => {
        settleTimer.current = null;
        questionRetry.current = false;
        tries += 1;
        const anchor =
          (question !== null ? questionAnchors.get(questionAnchorKey(target, question)) : undefined) ??
          questionAnchors.get(target);
        const root = rootRef.current;
        if (anchor === undefined || root === null) {
          if (tries < QUESTION_SETTLE_TRIES) settleTimer.current = setTimeout(settle, QUESTION_SETTLE_MS);
          return;
        }
        root.measureInWindow((_x, listTop, _width, listHeight) => {
          anchor.measureInWindow((_ax, anchorTop) => {
            const goal = listTop + QUESTION_PILL.jumpMargin;
            if (anchorTop > listTop + listHeight && tries < QUESTION_SETTLE_TRIES) {
              // The list has not landed on the row yet.
              settleTimer.current = setTimeout(settle, QUESTION_SETTLE_MS);
              return;
            }
            if (anchorTop >= goal - 1) return;
            // Inverted: a larger offset moves the rows down the screen.
            listRef.current?.scrollToOffset({ offset: listOffset.current + (goal - anchorTop), animated: false });
          });
        });
      };
      settleTimer.current = setTimeout(settle, QUESTION_SETTLE_MS);
    }
    setQuestionFlash({ target: questionJump.target, question, key: questionJumpRevision });
    const timer = setTimeout(() => setQuestionFlash(null), QUESTION_PILL.flashMs);
    return () => clearTimeout(timer);
  }, [questionAnchors, questionJump, questionJumpRevision, rows.length]);

  const interruptToast = main ? (document?.interruptToast ?? null) : null;
  const errorTone = theme.light ? SCROLL_BOTTOM.errorTone.light : SCROLL_BOTTOM.errorTone.dark;
  const hasMore = main && document?.hasMore === true;
  const loadingEarlier = document?.loadingEarlier === true;
  const loadEarlier = useCallback(() => {
    if (hasMore && !loadingEarlier) dispatch({ type: 'loadEarlier' });
  }, [dispatch, hasMore, loadingEarlier]);

  // CDXC:SessionChat 2026-10-17 DECISION:
  // User: "Please disable the composer becoming smaller/bigger on scrolling when I'm on the phone app for now. it's not working that well on phone." Scrolling the transcript on the phone never sends `composerScroll`, so the chat box keeps its full size; `useComposerMotion` stays for when it comes back. Desktop and the web build still collapse on scroll.
  const collapsed = main && document?.composerCollapsed === true;
  const listOffset = useRef(0);
  const revealFocusedField = useTranscriptFieldReveal(listRef, listOffset);

  const answerHeld = useAnswerHold((hold) => hold.held);
  const { fadeKey, newestKey, newestRowRef, onNewestLayout, releaseReplyHold, replyHeld } = useReplyArrival({
    rows,
    enabled: main,
    listRef,
    listOffset,
    rootRef,
    edge: SCROLL_BOTTOM.edgeThreshold,
    margin: QUESTION_PILL.jumpMargin,
    held: answerHeld,
  });
  // A reader scrolled up keeps their place when rows are replaced (`readerPlace.ts`).
  const rowKeys = useMemo(() => rows.map(transcriptItemKey), [rows]);
  const onAnchorNoted = useCallback(
    (anchor: { key: string; topFromList: number } | null) => {
      if (main && active && sessionKey) noteActiveTranscriptAnchor(sessionKey, anchor);
    },
    [active, main, sessionKey],
  );
  const place = useReaderPlace({
    enabled: main,
    rowKeys,
    listRef,
    listOffset,
    rootRef,
    edge: SCROLL_BOTTOM.edgeThreshold,
    replyHeld,
    onAnchorNoted,
  });

  // Restore scroll position once rows arrive right after an over-the-air reload (Q2155 `state-restore`).
  // First jump to the saved scrollOffset (or anchor index), then snap the saved anchor row to its
  // exact viewport Y once FlatList lays it out so variable-height cards never cause a 1-turn drift.
  const restoredScrollFor = useRef<string | null>(null);
  const restoreTargetRef = useRef<(PendingRestoreScroll & { until: number; snapped: boolean; jumpedIndex: boolean }) | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const applyPendingRestoreScroll = useCallback(() => {
    const target = restoreTargetRef.current;
    if (target === null) return;
    if (Date.now() > target.until) {
      restoreTargetRef.current = null;
      return;
    }
    const anchorKey = target.anchorKey;
    const anchorTop = target.anchorTop;
    if (anchorKey !== undefined && anchorTop !== undefined) {
      const root = rootRef.current;
      const anchorView = place.viewForKey(anchorKey);
      if (root !== null && anchorView !== undefined) {
        root.measureInWindow((_rx, listTop) => {
          anchorView.measureInWindow((_ax, rowTop, _aw, height) => {
            if (height <= 0 || restoreTargetRef.current !== target) return;
            // Inverted list: a larger scrollOffset moves rows further down the screen.
            const moved = anchorTop - (rowTop - listTop);
            if (Math.abs(moved) <= 2) {
              target.snapped = true;
              return;
            }
            const next = Math.max(0, listOffset.current + moved);
            listOffset.current = next;
            listRef.current?.scrollToOffset({ offset: next, animated: false });
          });
        });
        return;
      }
      if (!target.jumpedIndex) {
        const index = dataRef.current.findIndex((entry) => transcriptItemKey(entry.item) === anchorKey);
        if (index >= 0) {
          target.jumpedIndex = true;
          listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
          return;
        }
      }
    }
    if (!target.snapped) {
      listRef.current?.scrollToOffset({ offset: target.offset, animated: false });
    }
  }, [place]);
  useEffect(() => {
    if (!main || !active || !sessionKey || rows.length === 0) return;
    if (restoredScrollFor.current === sessionKey) return;
    const saved = takePendingRestoreScroll(sessionKey);
    if (saved === null) return;
    restoredScrollFor.current = sessionKey;
    listOffset.current = saved.offset;
    setAwayFromBottom(saved.offset > SCROLL_BOTTOM.edgeThreshold);
    noteActiveTranscriptOffset(sessionKey, saved.offset);
    restoreTargetRef.current = { ...saved, until: Date.now() + 2_500, snapped: false, jumpedIndex: false };
    // Start with the saved offset right away so FlatList mounts rows around the saved spot.
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: saved.offset, animated: false });
      applyPendingRestoreScroll();
    });
    const t1 = setTimeout(applyPendingRestoreScroll, 150);
    const t2 = setTimeout(applyPendingRestoreScroll, 350);
    const t3 = setTimeout(applyPendingRestoreScroll, 700);
    const t4 = setTimeout(applyPendingRestoreScroll, 1_200);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [active, applyPendingRestoreScroll, main, rows.length, sessionKey]);
  useEffect(() => {
    if (!main || !sessionKey) return undefined;
    return () => {
      restoreTargetRef.current = null;
      clearActiveTranscriptOffset(sessionKey);
    };
  }, [main, sessionKey]);
  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset } = event.nativeEvent;
      // Inverted: the offset is the distance from the bottom.
      const offset = contentOffset.y;
      listOffset.current = offset;
      const restoring = restoreTargetRef.current;
      if (restoring !== null) {
        if (Date.now() > restoring.until) {
          restoreTargetRef.current = null;
        } else if (restoring.anchorKey === undefined && Math.abs(offset - restoring.offset) <= 4) {
          restoreTargetRef.current = null;
        } else {
          setAwayFromBottom(offset > SCROLL_BOTTOM.edgeThreshold);
          return;
        }
      }
      setAwayFromBottom(offset > SCROLL_BOTTOM.edgeThreshold);
      if (main && active && sessionKey) noteActiveTranscriptOffset(sessionKey, offset);
      place.onScroll();
      if (!main) return;
      // Following the newest turn again opens a collapsed box (desktop's scroll handler).
      if (collapsed && offset <= COMPOSER_BOTTOM_THRESHOLD) dispatch({ type: 'composerExpand' });
    },
    [active, collapsed, dispatch, main, place, sessionKey],
  );
  const releaseHolds = useCallback(() => {
    releaseAnswerHold();
    releaseReplyHold();
  }, [releaseReplyHold]);
  const onScrollBeginDrag = useCallback(() => {
    restoreTargetRef.current = null;
    releaseHolds();
    place.onDragStart();
  }, [place, releaseHolds]);
  const onContentSizeChange = useCallback(() => {
    if (restoreTargetRef.current !== null) {
      applyPendingRestoreScroll();
      return;
    }
    place.onContentSizeChange();
  }, [applyPendingRestoreScroll, place]);
  const jumpToBottom = useCallback(() => {
    restoreTargetRef.current = null;
    releaseHolds();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    dispatch({ type: 'composerExpand' });
  }, [dispatch, releaseHolds]);

  // The scroll-to-bottom pill lives on the working card (`cards/WorkingCard.tsx`), outside this list.
  const showJump = main && awayFromBottom && rows.length > 0;
  const publishes = main && active;
  useEffect(() => {
    if (!publishes) return;
    useTranscriptBottomStore.setState({ awayFromBottom: showJump, jumpToBottom });
  }, [jumpToBottom, publishes, showJump]);
  useEffect(() => {
    if (!publishes) return;
    // Cleared only while it is still this list's: a chat that came on screen in the same pass keeps its own.
    return () => {
      if (useTranscriptBottomStore.getState().jumpToBottom === jumpToBottom) {
        useTranscriptBottomStore.setState({ awayFromBottom: false, jumpToBottom: null });
      }
    };
  }, [jumpToBottom, publishes]);

  // The custom transcript width (desktop's `transcript_width`), or full width on a tablet: the rows
  // take that share of the pane instead of the composer's 768pt column (./rowWidth.ts).
  const rowWidth = useTranscriptColumnPercent(main);

  const renderItem = useCallback(
    ({ item: row }: ListRenderItemInfo<Row>) => (
      <TranscriptRowFrame
        item={row.item}
        index={row.index}
        fadeIn={fadeKey !== null && transcriptItemKey(row.item) === fadeKey}
        newest={
          main && transcriptItemKey(row.item) === newestKey ? { ref: newestRowRef, onLayout: onNewestLayout } : null
        }
        first={row.index === 0}
        findNeedle={searchItems.has(row.index) ? searchNeedle : ''}
        findActive={activeItem === row.index ? activeInRow : null}
        findActiveLabel={activeItem === row.index && activeLabelKey.length > 0 ? activeLabelKey : null}
        findActiveLabelOccurrence={activeLabelOccurrence ?? 0}
        widthPercent={rowWidth}
        rowGap={rowGap}
        placeRef={place.rowRef(transcriptItemKey(row.item))}
      />
    ),
    [
      activeInRow,
      activeItem,
      activeLabelKey,
      activeLabelOccurrence,
      fadeKey,
      main,
      newestKey,
      newestRowRef,
      onNewestLayout,
      place.rowRef,
      rowGap,
      rowWidth,
      searchItems,
      searchNeedle,
    ],
  );

  const keyExtractor = useCallback((row: Row) => transcriptItemKey(row.item), []);

  const onScrollToIndexFailed = useCallback((info: { index: number; averageItemLength: number }) => {
    const question = questionRetry.current;
    questionRetry.current = false;
    listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
    setTimeout(
      () =>
        listRef.current?.scrollToIndex(
          question
            ? { index: info.index, viewPosition: 0, animated: false }
            : { index: info.index, viewPosition: 0.5, animated: true },
        ),
      120,
    );
  }, []);

  let body: ReactNode;
  if (rows.length === 0) {
    const empty =
      main && hasMore ? (
        // React's one manual case: a transcript with no rows yet.
        <View style={styles.empty}>
          <Pressable
            onPress={loadEarlier}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: pressed ? theme.neutralFillPressed : theme.neutralFill },
            ]}
            accessibilityRole="button"
          >
            <Text style={[styles.buttonText, { color: theme.primary }]}>
              {loadingEarlier ? 'Loading earlier turns…' : 'Load earlier turns'}
            </Text>
          </Pressable>
        </View>
      ) : main ? (
        // The loading hold, the new-session welcome and the empty state are the cards area's.
        <EmptyTranscript chat={chat} document={document} />
      ) : null;
    /*
     * CDXC:SessionChat 2026-10-26 WHY:
     * In chat view, tapping the free area or swiping down closes the keyboard. With rows the
     * list already does both (a tap no control handles, `keyboardShouldPersistTaps="handled"`; the interactive drag);
     * the empty state gets them from a scroll view that only exists for that, where any drag closes the keyboard
     * (`on-drag`: there is nothing to drag along).
     */
    body =
      empty === null ? null : (
        <NestedVerticalScroll
          style={[styles.list, listEdges.scroll]}
          contentContainerStyle={[styles.emptyScroll, listEdges.content]}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          alwaysBounceVertical
        >
          {empty}
        </NestedVerticalScroll>
      );
  } else {
    body = (
      <GestureFlatList
        key={textKey}
        ref={listRef}
        inverted
        data={data}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        extraData={renderItem}
        onScroll={onScroll}
        scrollEventThrottle={32}
        onEndReached={loadEarlier}
        onEndReachedThreshold={0.6}
        onScrollToIndexFailed={onScrollToIndexFailed}
        // Near the bottom new rows scroll into view; after an answer sent from a row they do not,
        // so the tapped row stays put until the reader moves the list (`answerHold.ts`).
        maintainVisibleContentPosition={
          answerHeld
            ? { minIndexForVisible: 0 }
            : { minIndexForVisible: 0, autoscrollToTopThreshold: SCROLL_BOTTOM.edgeThreshold }
        }
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={place.onDragEnd}
        onMomentumScrollBegin={place.onCoastStart}
        onMomentumScrollEnd={place.onCoastEnd}
        onContentSizeChange={onContentSizeChange}
        onViewableItemsChanged={place.onViewableItemsChanged}
        viewabilityConfig={VIEWABILITY}
        keyboardDismissMode="interactive"
        // Android's scroll-into-view for a focused field is mirrored in an inverted list; the
        // question form's fields reveal themselves instead (`fieldReveal.ts`).
        scrollsChildToFocus={false}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={11}
        requireToFail={swipePan ?? undefined}
        // Status line in the chat: the working line is the list's last row while the agent works
        // (`StatusTail` in `cards/WorkingCard.tsx`); an inverted list draws its header at the bottom.
        ListHeaderComponent={
          main && document !== null && statusTailShown(document, rows.length) ? (
            <StatusTailFrame document={document} widthPercent={rowWidth} rowGap={rowGap} />
          ) : undefined
        }
        ListFooterComponent={
          loadingEarlier ? (
            <View style={styles.pageSpinner}>
              <ActivityIndicator size="small" color={theme.muted} />
            </View>
          ) : undefined
        }
        style={[styles.list, listEdges.scroll]}
        contentContainerStyle={listEdges.content}
      />
    );
  }

  return (
    <TranscriptScope chat={chat} main={main}>
      {main ? <SearchFoldsReport dispatch={dispatch} /> : null}
      {main ? <QuestionReplyHost chat={chat} /> : null}
      <QuestionFlashProvider value={questionFlash}>
        <QuestionAnchorsProvider value={questionAnchors}>
          <TranscriptFieldRevealContext.Provider value={revealFocusedField}>
            <View
              ref={rootRef}
              style={[styles.root, { backgroundColor: main && hasScreenArt ? 'transparent' : theme.background }]}
              accessibilityLabel="Conversation"
            >
              <QuietLinesContext.Provider value={quietLines}>{body}</QuietLinesContext.Provider>
              {interruptToast ? (
                /*
                 * CDXC:SessionChat 2026-10-15 DECISION:
                 * User (2026-10-01): the interrupt toasts take the Scroll to bottom pill's spot and look; "Agent was interrupted" is red. Visual only, so it takes no touches. User (2026-10-15): the Previous question and Scroll to bottom pills stop floating and become icon pills at the left of the working row's pills (`ChatPills.tsx`), so the toasts keep this floating spot on their own; since 2026-10-17 those pills ride on the working card (`cards/WorkingCard.tsx`), which since 2026-10-18 sits in its own row below the transcript, so this spot stays just above it.
                 */
                <View style={styles.pillRow} pointerEvents="none">
                  <View
                    accessibilityRole="text"
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.pill,
                      interruptToast.tone === 'error'
                        ? {
                            backgroundColor: errorTone.background,
                            borderColor: errorTone.border,
                          }
                        : {
                            backgroundColor: theme.light ? '#fefefe' : '#151515',
                            borderColor: theme.light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.05)',
                          },
                    ]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        { color: interruptToast.tone === 'error' ? errorTone.text : theme.primary },
                      ]}
                    >
                      {interruptToast.text}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          </TranscriptFieldRevealContext.Provider>
        </QuestionAnchorsProvider>
      </QuestionFlashProvider>
    </TranscriptScope>
  );
}

/**
 * Reports the open and closed folds to the core whenever they change, so it searches only what the
 * reader can see (core `transcript_search.rs`) and the working card names a running call only while
 * its words are shut (core `extras/working_card.rs`; desktop `sync_search_folds` in `search.rs`).
 */
function SearchFoldsReport({ dispatch }: { dispatch: RustChat['dispatch'] }) {
  const { disclosures } = useNativeChatUi();
  const { simple, workOpen } = useTranscriptEnv();
  useEffect(() => {
    let sent = '';
    const report = () => {
      const folds = { ...disclosures.folds(), simple, workOpen };
      const signature = JSON.stringify(folds);
      if (signature === sent) return;
      sent = signature;
      dispatch({ type: 'searchFolds', ...folds });
    };
    report();
    return disclosures.subscribeAll(report);
  }, [disclosures, dispatch, simple, workOpen]);
  return null;
}

const TranscriptRowFrame = memo(function TranscriptRowFrame({
  item,
  index,
  fadeIn,
  newest,
  first,
  findNeedle,
  findActive,
  findActiveLabel,
  findActiveLabelOccurrence,
  widthPercent,
  rowGap,
  placeRef,
}: {
  item: TranscriptItem;
  /** The row's place in the transcript list, which Quiet View's lines name (`quietView.tsx`). */
  index: number;
  /** The agent's reply that just arrived: it fades in as it mounts (`replyArrival.ts`). */
  fadeIn: boolean;
  /** The transcript's newest row, measured while a reply that arrived is held (`replyArrival.ts`). */
  newest: { ref: RefObject<ViewInstance | null>; onLayout: () => void } | null;
  first: boolean;
  /** Transcript search's query, lowercase, when this row holds a match; empty otherwise. */
  findNeedle: string;
  /** Which occurrence of this row's Markdown is the selected one (`activeInRow`), when it is here. */
  findActive: number | null;
  /** The label (by key) the selected occurrence is in, when it is in one of this row's labels (`activeLabel`). */
  findActiveLabel: string | null;
  findActiveLabelOccurrence: number;
  /** The transcript's column width, as a share of the pane (./rowWidth.ts); null keeps the 768pt column. */
  widthPercent: number | null;
  /** The space the row ends with (Message spacing, `messageSpacing.ts`). */
  rowGap: number;
  /** Where the row sits, for keeping a reader's place (`readerPlace.ts`). */
  placeRef: (view: ViewInstance | null) => void;
}) {
  const theme = useTranscriptTheme();
  // Quiet View: a shut line draws nothing for the rows under it, not even their gap.
  const quiet = useQuietRow(index);
  // A fresh counter each time the row renders: its text numbers the occurrences in reading order
  // (`searchHighlight.tsx`).
  const find: RowFind | null =
    findNeedle.length === 0
      ? null
      : {
          needle: findNeedle,
          background: theme.searchMatch,
          activeBackground: theme.searchMatchActive,
          active: findActive,
          activeLabel:
            findActiveLabel === null ? null : { key: findActiveLabel, occurrence: findActiveLabelOccurrence },
          counter: { next: 0 },
        };
  if (quiet?.hidden === true) return null;
  const bottom = quiet?.bottom ?? rowGap;
  return (
    <Animated.View
      ref={newest?.ref}
      onLayout={newest?.onLayout}
      entering={fadeIn ? FadeIn.duration(REPLY_FADE_MS) : undefined}
      style={[styles.rowOuter, first && styles.rowFirst]}
    >
      <View
        ref={placeRef}
        style={[styles.rowInner, bottom !== ROW_GAP && { paddingBottom: bottom }, columnPercentStyle(widthPercent)]}
      >
        <RowFindContext.Provider value={find}>
          {quiet !== null ? (
            <QuietRow item={item} index={index} state={quiet} rowGap={rowGap} />
          ) : (
            <QuietItem item={item} />
          )}
        </RowFindContext.Provider>
      </View>
    </Animated.View>
  );
});

/** The status row in the rows' own column, after the last row's gap and ending with its own. */
function StatusTailFrame({
  document,
  widthPercent,
  rowGap,
}: {
  document: ChatDocument;
  widthPercent: number | null;
  rowGap: number;
}) {
  return (
    <View style={styles.rowOuter}>
      <View
        style={[styles.rowInner, rowGap !== ROW_GAP && { paddingBottom: rowGap }, columnPercentStyle(widthPercent)]}
      >
        <StatusTail document={document} />
      </View>
    </View>
  );
}

/** Any row with a point on screen counts as on screen (`readerPlace.ts`). */
const VIEWABILITY = { itemVisiblePercentThreshold: 1 };

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  list: { flex: 1 },
  rowOuter: { width: '100%', alignItems: 'center' },
  rowFirst: { paddingTop: TOP_PADDING },
  rowInner: { width: '100%', maxWidth: ROW_MAX_WIDTH, paddingHorizontal: 16, paddingBottom: ROW_GAP },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  emptyScroll: { flexGrow: 1 },
  subagentRow: { paddingHorizontal: 4, paddingBottom: ROW_GAP },
  button: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  buttonText: { fontSize: 14 },
  pageSpinner: { paddingVertical: 12, alignItems: 'center' },
  pillRow: { position: 'absolute', left: 0, right: 0, bottom: SCROLL_BOTTOM.bottom, alignItems: 'center' },
  pill: {
    height: SCROLL_BOTTOM.height,
    paddingHorizontal: SCROLL_BOTTOM.paddingX,
    borderRadius: SCROLL_BOTTOM.height / 2,
    borderWidth: 1,
    justifyContent: 'center',
  },
  pillText: { fontSize: SCROLL_BOTTOM.fontSize, fontWeight: '500' },
});
