/**
 * Catch up (gx-chat-core `extras::inbox_catch_up`, the dock's `catchUpButton` and `catchUp`): the
 * Inbox bar's ▶ button with its count and the run it starts. A status, the pause between statuses and
 * asks, every ask, and the end show as one card in a sheet: swipe a status right to read it, left
 * to keep it for later, with Undo; answering an ask moves on by itself. The end card closes itself after `closeAfterMs`. The phone only lays out what the core
 * gives; an older core sends neither and nothing is drawn.
 *
 * Since 2026-12-09 (Q1008 B on gx-chat-core's inbox_catch_up.rs: one card of a fixed size, every
 * action in a bar at its bottom) the sheet keeps one height for every step, every ask shows in it
 * (its question, description and answers; a page ask's page opens in the page sheet from its Open
 * page), and the bar at the bottom holds Later, Snooze, Dismiss and the card's next step. The
 * desktop's list beside the card is left out here; the progress line says where the run is.
 *
 * Since 2026-12-15 (W510 on gx-chat-core's inbox_catch_up.rs) the run goes through every ping and
 * every Finished status, not only pages: one that is not a page shows what its floating card says
 * (`RowContent`: description, Details, link) with its Reply in the bar.
 *
 * Since 2026-12-23 (W860 on gx-chat-core's inbox_catch_up.rs) the answers stand one under another
 * right above the bar (`Answers`), an approval shows what it asks and is answered here, every item
 * can be snoozed, and the last step can be undone for a few seconds, on the end card too.
 *
 * CDXC:Coordinators 2026-12-06 SEE-ALSO: the user's decision lives in the main repo's
 * packages/gx-chat-core/src/extras/inbox_catch_up.rs; the desktop draws the same run
 * (apps/desktop/src/app/native_chat/inbox_catch_up.rs).
 */
import { Masked } from '../../../broadcast/Masked';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { runSnoozeChoice } from '../../../components/common/dialog/pickSnoozeEnd';
import { inboxTourNext, inboxTourWaits, subscribeInboxTour, takeInboxTourStart } from '../../../inbox/tour';
import { Sheet } from '../composer/Sheet';
import { PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph, type GlyphName } from './icons';
import { VISUAL as WORKING_VISUAL } from './WorkingStrip';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { StatusActionButton, StatusAvailabilityPill, StatusDetailsFold, WhatToCheck } from './InboxStatuses';
import { openWorkReply, WorkDescription } from './workItemParts';
import { ApprovalSpansText } from './ApprovalText';
import { AutopilotLine, hasAutopilotLine } from './AutopilotLine';
import { RequestWords } from './RequestWords';
import { RelayedAsk, RelayedAskEnd } from './RelayedApprovalCard';
import { useQuestionReplyOwner } from '../transcript/QuestionReply';

type Dispatch = (action: never) => void;

const SWIPE_AT = 90;

/** The run, or null while none is going. */
export function dockCatchUp(document: ChatDocument | null): JsonRecord | null {
  return obj(obj(document?.workDock)?.catchUp);
}

/** Catch up's ▶ button in the Inbox bar, or null with nothing to go through. */
export function dockCatchUpButton(document: ChatDocument | null): JsonRecord | null {
  return obj(obj(document?.workDock)?.catchUpButton);
}

/** Catch up in the Inbox bar: ▶ and how many things it goes through ("▶ 4"), a quiet chip before
 * ⋯, there whether the Inbox is open or folded (Q1146 A in gx-chat-core `inbox_catch_up`; desktop
 * `work_dock_catch_up_button`). */
export function CatchUpButton({ value, dispatch }: { value: JsonRecord; dispatch: Dispatch }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const command = obj(value.command);
  const count = typeof value.count === 'number' ? value.count : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${str(value, 'label')}: ${str(value, 'hint')}`}
      hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
      onPress={(event) => {
        event.stopPropagation?.();
        if (command !== null) dispatch(command as never);
      }}
      style={({ pressed }) => [styles.catchUpButton, pressed && { backgroundColor: P.neutralFillPressed }]}
    >
      <Glyph name="player-play" size={12} color={P.cardMuted} />
      {count > 0 ? <Text style={styles.catchUpCount}>{count}</Text> : null}
    </Pressable>
  );
}

/** Width the bar keeps for `CatchUpButton` (WorkCards.tsx `DockHeader`), its gap included. */
export function catchUpButtonWidth(value: JsonRecord | null): number {
  if (value === null) return 0;
  const count = typeof value.count === 'number' ? value.count : 0;
  return 8 + 12 + (count > 0 ? 4 + String(count).length * 8 : 0) + 2;
}

/** Tells the core each ask the run reaches (`seq`) was opened, and does what the last card does by
 * itself after a while. */
export function useCatchUpRun(value: JsonRecord | null, dispatch: Dispatch) {
  const phase = str(value, 'phase');
  const ask = obj(value?.ask);
  const seq = phase === 'ask' ? str(ask, 'seq') : '';
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (value === null) opened.current = null;
    if (seq.length === 0 || opened.current === seq || ask === null) return;
    opened.current = seq;
    dispatch({ type: 'inboxCatchUp', op: 'opened', key: str(ask, 'key') } as never);
    // `ask` is read once per new `seq`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);
  // The end closes itself, and a pause goes on when the next chat needs no naming (gx-chat-core inbox_catch_up/tour.rs).
  const end = phase === 'end' ? obj(value?.end) : null;
  const pause = phase === 'pause' ? obj(value?.pause) : null;
  const wait = end !== null ? Number(end.closeAfterMs ?? 2000) : typeof pause?.goAfterMs === 'number' ? pause.goAfterMs : null;
  const command = JSON.stringify(obj(end?.back)?.command ?? obj(pause?.go)?.command ?? null);
  useEffect(() => {
    if (wait === null || command === 'null') return;
    const timer = setTimeout(() => dispatch(JSON.parse(command) as never), wait);
    return () => clearTimeout(timer);
  }, [wait, command, dispatch]);
}

/** This chat's Catch up as one stop of a run through every project (`inbox/tour.ts`): starts it once its Inbox came
 * in, and keeps what comes next up to date. */
export function useCatchUpStop(sessionKey: string | null, document: ChatDocument | null, dispatch: Dispatch) {
  const [, setTick] = useState(0);
  const ready = dockCatchUpButton(document) !== null;
  const open = dockCatchUp(document) !== null;
  const told = useRef('');
  useEffect(() => subscribeInboxTour(() => setTick((tick) => tick + 1)), []);
  const waits = sessionKey !== null && inboxTourWaits(sessionKey);
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, [waits]);
  // Runs after every draw: each of these ticks may have changed what comes next.
  useEffect(() => {
    if (sessionKey === null) return;
    const next = inboxTourNext(sessionKey);
    if (next === undefined) return;
    const now = JSON.stringify(next);
    if (takeInboxTourStart(sessionKey, ready)) {
      told.current = now;
      dispatch({ type: 'inboxCatchUp', op: 'start', tour: { next } } as never);
    } else if (open && told.current !== now) {
      told.current = now;
      dispatch({ type: 'inboxCatchUp', op: 'tour', tour: { next } } as never);
    }
  });
}

/** The run's card in a sheet: a status, the pause, an ask, or the end. */
export function CatchUpSheet({ value, dispatch }: { value: JsonRecord | null; dispatch: Dispatch }) {
  const phase = str(value, 'phase');
  const visible = value !== null && phase.length > 0;
  const close = obj(value?.close);
  const owner = useQuestionReplyOwner();
  // An ask's Reply (desktop inbox_catch_up.rs `catch_up_reply_button`, #1553): the Reply sheet cannot
  // open over this one, so Catch up closes first and the Reply opens once it has gone (iOS reports
  // that with `onDismissed`; Android's sheets are dialogs that open over a closing one at once).
  const replyAfter = useRef<(() => void) | null>(null);
  const reply = (target: JsonRecord) => {
    const open = () => openWorkReply(target, owner, null);
    if (close !== null) dispatch(close as never);
    if (Platform.OS === 'ios') replyAfter.current = open;
    else open();
  };
  return (
    <Sheet
      visible={visible}
      onClose={() => close !== null && dispatch(close as never)}
      onDismissed={() => {
        const open = replyAfter.current;
        replyAfter.current = null;
        open?.();
      }}
      title={str(value, 'title') || 'Catch up'}
      subtitle={str(value, 'counts')}
      maxHeight="100%"
    >
      {value !== null ? <CatchUpBody value={value} dispatch={dispatch} onReply={reply} /> : null}
    </Sheet>
  );
}

function CatchUpBody({
  value,
  dispatch,
  onReply,
}: {
  value: JsonRecord;
  dispatch: Dispatch;
  onReply: (reply: JsonRecord) => void;
}) {
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const phase = str(value, 'phase');
  const undo = obj(value.undo);
  return (
    <View style={[styles.body, { height: Math.round(height * 0.82) }]}>
      <View style={styles.inner}>
        <Progress value={value} />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {phase === 'status' ? <StatusCard value={value} dispatch={dispatch} /> : null}
          {phase === 'ask' ? <AskCard ask={obj(value.ask) ?? {}} dispatch={dispatch} /> : null}
          {phase === 'pause' ? <Pause pause={obj(value.pause)} /> : null}
          {phase === 'end' ? <End end={obj(value.end)} /> : null}
        </ScrollView>
        {undo !== null ? <Undo undo={undo} dispatch={dispatch} /> : null}
      </View>
      {phase === 'ask' ? <Answers ask={obj(value.ask)} dispatch={dispatch} /> : null}
      <Bar value={value} dispatch={dispatch} onReply={onReply} />
    </View>
  );
}

/** The answers of an ask, one under another right above the bar, each with what picking it means
 * (desktop inbox_catch_up/answers.rs, which numbers them for its keys). */
function Answers({ ask, dispatch }: { ask: JsonRecord | null; dispatch: Dispatch }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const answers = arr(ask?.answers)
    .map(obj)
    .filter((answer): answer is JsonRecord => answer !== null);
  if (answers.length === 0) return null;
  return (
    <ScrollView style={styles.answers} contentContainerStyle={styles.answersContent}>
      {answers.map((answer, index) => {
        const label = str(answer, 'label');
        const tooltip = str(answer, 'tooltip');
        const description = str(answer, 'description') || (tooltip !== label ? tooltip : '');
        const recommended = isTrue(answer, 'recommended');
        const busy = isTrue(answer, 'busy');
        const command = obj(answer.command);
        return (
          <Pressable
            key={`${str(ask, 'seq')}:${index}`}
            accessibilityRole="button"
            accessibilityLabel={recommended ? `${label}, Recommended` : label}
            disabled={busy}
            onPress={() => command !== null && dispatch(command as never)}
            style={({ pressed }) => [
              styles.answer,
              { backgroundColor: pressed ? P.neutralFillPressed : P.neutralFill, opacity: busy ? 0.5 : 1 },
            ]}
          >
            <View style={styles.answerWords}>
              <Text style={styles.answerLabel}>{label}</Text>
              {description.length > 0 ? <Text style={styles.answerHint}>{description}</Text> : null}
            </View>
            {recommended ? <Text style={styles.answerHint}>Recommended</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** The words that led to an item ("You asked for this"), under its text. */
function Why({ why }: { why: JsonRecord | null }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const words = str(why, 'text');
  if (words.length === 0) return null;
  return (
    <View style={styles.why}>
      <Glyph name="message" size={13} color={P.cardMuted} />
      <View style={styles.answerWords}>
        <Text style={styles.answerHint}>{str(why, 'label')}</Text>
        <Text style={styles.whyText} numberOfLines={4}>
          <RequestWords text={words} pieces={why?.pieces} />
        </Text>
      </View>
    </View>
  );
}

/** The bar at the bottom, in the same place on every card: Later, Snooze and Dismiss (an ask's)
 * on the left, the card's next step on the right (Reply, Read, Go to the asks, Back to the chat).
 * Snooze shows its lengths in the bar itself. */
function Bar({
  value,
  dispatch,
  onReply,
}: {
  value: JsonRecord;
  dispatch: Dispatch;
  onReply: (reply: JsonRecord) => void;
}) {
  const styles = useStyles();
  const phase = str(value, 'phase');
  const ask = obj(value.ask);
  const [snoozing, setSnoozing] = useState<string | null>(null);
  const run = (command: JsonRecord | null) => {
    if (command !== null) dispatch(command as never);
  };
  // The item on the card: every one can be put off (gx-chat-core `extras::row_snooze`).
  const item = phase === 'status' ? obj(value.card) : phase === 'ask' ? ask : null;
  const itemKey = str(item, 'key');
  const snooze = arr(item?.snooze);
  if (snooze.length > 0 && itemKey.length > 0 && snoozing === itemKey) {
    return (
      <View style={styles.bar}>
        <Text style={styles.muted}>Snooze for</Text>
        {snooze
          .map(obj)
          .filter((length): length is JsonRecord => length !== null)
          .map((length, index) =>
            length.separator === true ? (
              <View key="line" style={styles.barLine} />
            ) : (
              <FilledButton
                key={index}
                label={str(length, 'label')}
                onPress={() =>
                  runSnoozeChoice<JsonRecord>(length, (command) => {
                    setSnoozing(null);
                    run(command);
                  })
                }
              />
            ),
          )}
        <TextButton label="Cancel" onPress={() => setSnoozing(null)} />
      </View>
    );
  }
  const snoozeButton =
    snooze.length > 0 && itemKey.length > 0 ? (
      <FilledButton label="Snooze" onPress={() => setSnoozing(itemKey)} />
    ) : null;
  let left: ReactNode = null;
  let right: ReactNode = null;
  if (phase === 'status') {
    const card = obj(value.card) ?? {};
    left = (
      <>
        <FilledButton icon="clock" label={str(card, 'laterLabel') || 'Later'} onPress={() => run(obj(card.later))} />
        {snoozeButton}
      </>
    );
    const read = <FilledButton label={str(card, 'readLabel') || 'Read'} onPress={() => run(obj(card.read))} />;
    // Reply beside Read, on a Live page too: words to the agent need no trip to the page's end.
    const reply = replyButton({ reply: card.reply, replied: str(obj(card.row), 'replied') }, onReply);
    right =
      reply !== null ? (
        <>
          {reply}
          {read}
        </>
      ) : (
        read
      );
  } else if (phase === 'ask' && ask !== null) {
    const dismiss = obj(ask.dismiss);
    const isPage = obj(obj(obj(ask.open)?.page))?.url !== undefined;
    // The answers a list above the bar does not have: a pick of several.
    const answers =
      isPage || Array.isArray(ask.answers)
      ? []
      : arr(obj(ask.row)?.buttons)
          .map(obj)
          .filter((button): button is JsonRecord => button !== null);
    left = (
      <>
        <FilledButton
          icon="clock"
          label={str(obj(ask.later), 'label') || 'Later'}
          onPress={() => run(obj(obj(ask.later)?.command))}
        />
        {snoozeButton}
        {dismiss !== null ? (
          <FilledButton label={str(dismiss, 'label')} onPress={() => run(obj(dismiss.command))} />
        ) : null}
      </>
    );
    right =
      answers.length > 0 ? (
        <>
          {answers.map((button, index) => (
            <FilledButton
              key={index}
              label={isTrue(button, 'recommended') ? `${str(button, 'label')} ★` : str(button, 'label')}
              onPress={() => run(obj(button.command))}
            />
          ))}
        </>
      ) : obj(ask.open) !== null && !Array.isArray(ask.answers) ? (
        <FilledButton label="Open page" onPress={() => run(obj(ask.open))} />
      ) : null;
    const reply = replyButton(obj(ask.row), onReply);
    if (reply !== null) {
      right = (
        <>
          {right}
          {reply}
        </>
      );
    }
  } else if (phase === 'pause') {
    const pause = obj(value.pause);
    left = <TextButton label={str(obj(pause?.stop), 'label')} onPress={() => run(obj(obj(pause?.stop)?.command))} />;
    right = <FilledButton label={str(obj(pause?.go), 'label')} onPress={() => run(obj(obj(pause?.go)?.command))} />;
  } else {
    const end = obj(value.end);
    right = <FilledButton label={str(obj(end?.back), 'label')} onPress={() => run(obj(obj(end?.back)?.command))} />;
  }
  return (
    <View style={styles.bar}>
      {left}
      <View style={styles.barSpacer} />
      {right}
    </View>
  );
}

/** Reply beside the answers, as the Inbox row's reply arrow; once replied it shows the words sent
 * and takes no second reply (desktop `reply_answer`). */
function replyButton(row: JsonRecord | null, onReply: (reply: JsonRecord) => void): ReactNode {
  const replyTarget = obj(row?.reply);
  if (replyTarget === null) return null;
  const replied = str(row, 'replied');
  const label =
    replied.length === 0 ? 'Reply' : `Replied: ${replied.length > 32 ? `${replied.slice(0, 31).trimEnd()}…` : replied}`;
  return (
    <FilledButton
      icon={replied.length === 0 ? 'arrow-back-up' : 'check'}
      label={label}
      onPress={() => {
        if (replied.length === 0) onReply(replyTarget);
      }}
    />
  );
}

/**
 * What a ping or a to-do style status that is not a page says, as its floating card says it
 * (desktop dock_row_card.rs, the phone's Inbox sheet): its whole description, who it is for,
 * the Details fold and its link.
 */
function RowContent({ row, dispatch }: { row: JsonRecord; dispatch: Dispatch }) {
  const P = useTranscriptTheme();
  const title = str(row, 'title');
  const body = str(row, 'body');
  return (
    <>
      {body.length > 0 ? (
        <WorkDescription
          text={body}
          realText={str(row, 'realBody') || undefined}
          color={P.cardMuted}
          title={title}
          dispatch={dispatch}
        />
      ) : null}
      <WhatToCheck row={row} dispatch={dispatch} />
      <StatusAvailabilityPill text={str(row, 'availability')} />
      <StatusDetailsFold
        rowKey={str(row, 'key')}
        details={str(row, 'detailsBody')}
        realDetails={str(row, 'realDetailsBody') || undefined}
        title={title}
        dispatch={dispatch}
      />
      {obj(row.statusAction) !== null ? (
        <StatusActionButton action={obj(row.statusAction)} dispatch={dispatch} />
      ) : null}
    </>
  );
}

/** A ping in the card: what it is and who it is from, its title, what its floating card says or
 * what an approval asks, and the words that led to it. */
function AskCard({ ask, dispatch }: { ask: JsonRecord; dispatch: Dispatch }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const row = obj(ask.row) ?? {};
  const open = obj(ask.open);
  const isPage = obj(obj(open?.page))?.url !== undefined;
  const approval = obj(ask.approval);
  const title = str(ask, 'title');
  return (
    <View style={styles.askCard}>
      <Text style={styles.muted}>
        {[str(ask, 'from'), str(row, 'age')].filter((part) => part.length > 0).join(' · ')}
      </Text>
      {approval !== null ? (
        <ApprovalSpansText display={approval.titleDisplay} fallback={title} style={styles.askTitle} />
      ) : (
        <Text style={styles.askTitle}>{title}</Text>
      )}
      <GoneNotice gone={obj(ask.gone)} dispatch={dispatch} />
      {!isPage ? <RowContent row={row} dispatch={dispatch} /> : null}
      {approval !== null ? (
        <>
          <RelayedAsk card={approval} />
          <RelayedAskEnd card={approval} />
          {hasAutopilotLine(approval.autopilot) ? (
            <AutopilotLine line={approval.autopilot} dispatch={dispatch as RustChat['dispatch']} buttons={[]} />
          ) : null}
        </>
      ) : null}
      {isPage ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open page"
          onPress={() => open !== null && dispatch(open as never)}
          style={({ pressed }) => [styles.picture, pressed && { backgroundColor: P.ink(0.06) }]}
        >
          <Glyph name="file" size={22} color={P.cardMuted} />
          <Text style={styles.muted}>Open page to answer</Text>
        </Pressable>
      ) : null}
      <Why why={obj(ask.why)} />
    </View>
  );
}

function Progress({ value }: { value: JsonRecord }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const split = typeof value.statusesSplit === 'number' ? value.statusesSplit : 0;
  return (
    <View style={styles.progress}>
      {arr(value.progress).map((segment, index) => (
        <View
          key={index}
          style={[
            styles.segment,
            index === split && split > 0 && { marginLeft: 8 },
            { backgroundColor: P.ink(isTrue(obj(segment) ?? {}, 'done') ? 0.7 : 0.12) },
          ]}
        />
      ))}
    </View>
  );
}

/** A status: who sent it and where it sits among that thread's, its title and when; swipe right to read, left for later. */
function StatusCard({ value, dispatch }: { value: JsonRecord; dispatch: Dispatch }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const card = obj(value.card) ?? {};
  const read = obj(card.read);
  const later = obj(card.later);
  const open = obj(card.open);
  // The desktop's double check over its list's section this card is in, which the phone does not draw.
  const review = obj(card.review) !== null;
  const readAll =
    arr(obj(value.listView)?.sections)
      .map(obj)
      .filter((section) => (str(section, 'id') === 'review') === review)
      .map((section) => obj(section?.readAll))
      .find((found) => obj(found?.command) !== null) ?? null;
  const tx = useRef(new Animated.Value(0)).current;
  const actions = useRef({ read, later });
  actions.current = { read, later };
  // A to-do style status has no page: it shows what its floating card says (`row`).
  const note = isTrue(card, 'note') ? obj(card.row) : null;
  const pageId = str(card, 'id') || str(card, 'pageId');
  useEffect(() => {
    tx.setValue(0);
  }, [pageId, tx]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderMove: (_evt, gesture) => tx.setValue(gesture.dx),
        onPanResponderRelease: (_evt, gesture) => {
          const { read: right, later: left } = actions.current;
          const command = gesture.dx >= SWIPE_AT ? right : gesture.dx <= -SWIPE_AT ? left : null;
          if (command === null) {
            Animated.spring(tx, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
            return;
          }
          Animated.timing(tx, { toValue: gesture.dx > 0 ? 480 : -480, duration: 160, useNativeDriver: true }).start(
            () => dispatch(command as never),
          );
        },
        onPanResponderTerminate: () => Animated.spring(tx, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [dispatch, tx],
  );
  const rotate = tx.interpolate({ inputRange: [-300, 0, 300], outputRange: ['-6deg', '0deg', '6deg'] });
  return (
    <View>
      <Animated.View {...pan.panHandlers} style={[styles.card, { transform: [{ translateX: tx }, { rotate }] }]}>
        <View style={styles.cardTop}>
          <Text style={styles.cardThread} numberOfLines={1}>
            {str(card, 'from') || str(card, 'thread')}
          </Text>
          <Text style={styles.muted}>{str(card, 'place')}</Text>
        </View>
        {note === null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open page"
            onPress={() => open !== null && dispatch(open as never)}
            style={({ pressed }) => [styles.picture, pressed && { backgroundColor: P.ink(0.06) }]}
          >
            <Glyph name="file" size={22} color={P.cardMuted} />
            <Text style={styles.muted}>Open page</Text>
          </Pressable>
        ) : null}
        <Text style={styles.cardTitle}>{str(card, 'title')}</Text>
        <GoneNotice gone={obj(card.gone)} dispatch={dispatch} />
        {note !== null ? <RowContent row={note} dispatch={dispatch} /> : null}
        <Why why={obj(card.why)} />
        <View style={styles.sentLine}>
          <Glyph name="file" size={13} color={P.cardMuted} />
          <Text style={styles.muted}>{str(card, 'sent')}</Text>
        </View>
      </Animated.View>
      <Text style={styles.hint}>{str(card, 'hint')}</Text>
      {readAll !== null ? (
        <View style={styles.readAll}>
          <FilledButton icon="checks" label={str(readAll, 'label')} onPress={() => dispatch(readAll.command as never)} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * A page its agent retired or replaced while the run was on it (gx-chat-core
 * `inbox_catch_up::gone_notice`, #1549): Retired or Replaced, what that means, and Open newest
 * when the newer copy is known. The card stays until the reader moves on, as on the desktop.
 */
function GoneNotice({ gone, dispatch }: { gone: JsonRecord | null; dispatch: Dispatch }) {
  const styles = useStyles();
  if (gone === null) return null;
  const newest = obj(gone.newest);
  const command = obj(newest?.command);
  return (
    <View style={styles.gone}>
      <View style={styles.goneTop}>
        <Text style={styles.goneLabel}>{str(gone, 'label')}</Text>
        <Text style={[styles.muted, { flex: 1 }]}>{str(gone, 'line')}</Text>
      </View>
      {command !== null ? (
        <FilledButton label={str(newest, 'label') || 'Open newest'} onPress={() => dispatch(command as never)} />
      ) : null}
    </View>
  );
}

function Pause({ pause }: { pause: JsonRecord | null }) {
  const styles = useStyles();
  return (
    <View style={styles.done}>
      <Done title={str(pause, 'title')} chips={arr(pause?.chips)} />
      <Text style={styles.prose}>{str(pause, 'line')}</Text>
    </View>
  );
}

function End({ end }: { end: JsonRecord | null }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const kept = arr(end?.kept)
    .map(obj)
    .filter((row): row is JsonRecord => row !== null);
  const note = str(end, 'note');
  return (
    <View style={styles.done}>
      <Done title={str(end, 'title')} chips={arr(end?.chips)} />
      {kept.length > 0 ? (
        <View style={styles.kept}>
          {kept.map((row, index) => (
            <View key={str(row, 'key') || String(index)} style={[styles.keptRow, index > 0 && styles.keptRule]}>
              <Glyph
                name={str(row, 'kind') === 'status' ? 'file' : 'help-circle'}
                size={13}
                color={str(row, 'kind') === 'status' ? P.cardMuted : '#f472b6'}
              />
              <Text style={styles.keptTitle} numberOfLines={1}>
                {str(row, 'title')}
              </Text>
              <Text style={styles.muted}>{str(row, 'age')}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {note.length > 0 ? (
        // `note` is a key the chat core keeps real: masked where drawn.
        <Text style={styles.prose}>
          <Masked text={note} chat />
        </Text>
      ) : null}
    </View>
  );
}

function Done({ title, chips }: { title: string; chips: unknown[] }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <>
      <View style={styles.doneMark}>
        <Glyph name="circle-check" size={20} color={P.foreground} />
      </View>
      <Text style={styles.doneTitle}>{title}</Text>
      <View style={styles.chips}>
        {chips
          .map(obj)
          .filter((chip): chip is JsonRecord => chip !== null)
          .map((chip, index) => (
            <View key={index} style={styles.chip}>
              <Text style={styles.chipCount}>{String(chip.count ?? 0)}</Text>
              <Text style={styles.muted}>{str(chip, 'label')}</Text>
            </View>
          ))}
      </View>
    </>
  );
}

function Undo({ undo, dispatch }: { undo: JsonRecord; dispatch: Dispatch }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const command = obj(undo.command);
  return (
    <View style={styles.undo}>
      <Glyph name="check" size={13} color={P.cardMuted} />
      <Text style={styles.undoText} numberOfLines={1}>
        {str(undo, 'label')}
      </Text>
      <TextButton label="Undo" onPress={() => command !== null && dispatch(command as never)} />
    </View>
  );
}

function FilledButton({ label, onPress, icon }: { label: string; onPress: () => void; icon?: GlyphName }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: pressed ? P.neutralFillPressed : P.neutralFill }]}
    >
      {icon !== undefined ? <Glyph name={icon} size={13} color={P.cardMuted} /> : null}
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={onPress}>
      {({ pressed }) => <Text style={[styles.textButton, pressed && { color: P.foreground }]}>{label}</Text>}
    </Pressable>
  );
}

const useStyles = themedStyles((P) => ({
  /** Before Custom… among Snooze's lengths. */
  barLine: { width: 1, height: 18, backgroundColor: P.ink(0.18) },
  catchUpButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 26,
    paddingHorizontal: 4,
    borderRadius: 6,
    flexShrink: 0,
  },
  catchUpCount: { fontSize: WORKING_VISUAL.fontSize, color: P.foreground, fontVariant: ['tabular-nums'] },
  body: { flexDirection: 'column' },
  inner: { flex: 1, minHeight: 0, paddingHorizontal: 16, gap: 12 },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingBottom: 12 },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: P.inputBorder,
  },
  barSpacer: { flex: 1 },
  askCard: { gap: 10, paddingVertical: 4 },
  answers: { flexGrow: 0, flexShrink: 0, maxHeight: 280 },
  answersContent: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 8 },
  answer: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  answerWords: { flex: 1, minWidth: 0 },
  answerLabel: { fontSize: PROSE_SIZE, fontWeight: '500', color: P.foreground },
  answerHint: { fontSize: 12, lineHeight: 17, color: P.cardMuted },
  why: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: P.ink(0.04),
  },
  whyText: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.prose },
  readAll: { flexDirection: 'row', justifyContent: 'center', marginTop: 12 },
  askTitle: { fontSize: 18, lineHeight: 25, fontWeight: '600', color: P.foreground },
  progress: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 3, borderRadius: 2 },
  card: {
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.inputBorder,
    backgroundColor: P.cardPanel,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardThread: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, fontWeight: '600', color: P.foreground },
  picture: {
    height: 160,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.inputBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  gone: { gap: 8, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: P.ink(0.12) },
  goneTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  goneLabel: {
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: P.ink(0.12),
    fontWeight: '600',
    color: P.foreground,
  },
  cardTitle: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, fontWeight: '600', color: P.foreground },
  sentLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  muted: { fontSize: PROSE_SIZE, color: P.cardMuted },
  hint: { fontSize: PROSE_SIZE, color: P.cardMuted, textAlign: 'center', marginTop: 10 },
  buttons: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 10 },
  button: { height: 36, paddingHorizontal: 14, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  buttonText: { fontSize: PROSE_SIZE, color: P.foreground },
  textButton: { fontSize: PROSE_SIZE, color: P.muted, paddingHorizontal: 6 },
  done: { alignItems: 'center', gap: 12, paddingVertical: 12 },
  doneMark: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.ink(0.06),
  },
  doneTitle: { fontSize: 18, fontWeight: '600', color: P.foreground },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  chip: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: P.ink(0.06),
  },
  chipCount: { fontSize: PROSE_SIZE, color: P.foreground },
  prose: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.prose, textAlign: 'center' },
  kept: { alignSelf: 'stretch', borderRadius: 8, borderWidth: 1, borderColor: P.inputBorder },
  keptRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  keptRule: { borderTopWidth: 1, borderTopColor: P.inputBorder },
  keptTitle: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, color: P.foreground },
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: P.inputBorder,
  },
  undoText: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, color: P.muted },
}));
