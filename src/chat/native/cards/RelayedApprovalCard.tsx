/**
 * A coordinator's threads' approval cards, relayed to its own chat (`relayedApprovals` in the chat
 * core's document, `packages/gx-chat-core/src/extras/relayed_approvals.rs`, which holds the user's
 * decision): the card under the thread's "waiting for an answer" report, the Approvals pill's
 * sheet, and, in the thread's own chat, the "Approved from <coordinator>" line. The board's Needs
 * you row draws the same buttons (`CoordinatorBoard.tsx`). Port of desktop `relayed_approval.rs`.
 *
 * A tap sends `answerRelayedApproval`; the core turns it into the thread card's own answer for the
 * thread's session. Every button is a neutral fill, never the dark primary one: the card sits on
 * the chat's glass (the user's standing rule, no black fills on glass).
 */

import { Masked } from '../../../broadcast/Masked';
import { useWasmMaskedText } from '../../../broadcast/wasmMask';
import { useLayoutEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type ViewInstance } from 'react-native';

import type { ChatDocument } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { GhostexUiScale, SidebarPalette } from '../../../theme/palette';
import { Glyph, type GlyphName } from './icons';
import { arr, isTrue, obj, realStr, str, type JsonRecord } from './json';
import { noticeOfCard, relayedCards } from './relayedApprovals';
import { ApprovalAnswers } from './ApprovalAnswers';
import { ANSWER_TOUCH, useAnswerGuard, type AnswerGuard } from './AnswerGuard';
import { ApprovalCommandBox, ApprovalSpansText } from './ApprovalText';
import { CARD_TEXT_SIZE } from './primitives';
import { AutoBlockLine, PendingAnswerNote, ToneButton, ToneCard, dimPending } from './ToneCard';
import { AutopilotLine, hasAutopilotLine } from './AutopilotLine';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import {
  SINGLE_LINE_CARD,
  SINGLE_LINE_HEADER_HEIGHT,
  SINGLE_LINE_TITLE,
  SingleLineBadge,
  SingleLineTileBox,
  TITLE_ROW_GAP,
  singleLinePressed,
  singleLineShell,
  singleLineOpenBody,
} from '../transcript/singleLineCard';

type Dispatch = RustChat['dispatch'];

function relayedChoices(card: JsonRecord): JsonRecord[] {
  return arr(card.choices)
    .map(obj)
    .filter((choice): choice is JsonRecord => choice !== null);
}

function useRelayedGuard(card: JsonRecord, choices: JsonRecord[]): AnswerGuard {
  return useAnswerGuard(
    str(card, 'key'),
    choices.map((choice) => realStr(choice, 'label')),
  );
}

/** One relayed card: open with the thread's own buttons, or one line saying how it ended. */
export function RelayedApprovalCard({
  card,
  dispatch,
  pinned,
}: {
  card: JsonRecord;
  dispatch: Dispatch;
  /** Its buttons stay in sight and only its body scrolls when it is taller than its room (the sheet). */
  pinned?: boolean;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const choices = relayedChoices(card);
  const guard = useRelayedGuard(card, choices);
  // Another card or list starts at its first answer, and so does this one when it comes back.
  const [picked, setPicked] = useState(0);
  const [pickedIn, setPickedIn] = useState(guard.asked);
  if (pickedIn !== guard.asked) {
    setPickedIn(guard.asked);
    setPicked(0);
  }
  if (!isTrue(card, 'open')) return <RelayedSettledRow card={card} />;
  const key = str(card, 'key');
  const busy = isTrue(card, 'busy');
  // A usage limit's pick list (the chat core's `pick_list`) says why in its own wrapped line under
  // the title, not cut off at the end of this one.
  // Every answer as a row with what it covers; the footer then has none.
  const rows = isTrue(card, 'answerRows');
  const pickList = !rows && (isTrue(card, 'pickList'));
  const source = str(card, 'source');
  const detail = [str(card, 'header'), str(card, 'threadTitle'), pickList ? '' : source]
    .filter((part) => part.length > 0)
    .join(' · ');
  const pick = picked < choices.length ? picked : 0;
  const lasting = rows ? [] : choices.map((choice) => str(choice, 'tooltip')).filter((tip) => tip.length > 0);
  const buttons = rows
    ? []
    : pickList
    ? [
        <ToneButton
          key="continue"
          kind="secondary"
          label="Continue"
          accessibilityLabel={`Continue: ${str(choices[pick] ?? {}, 'label')}`}
          disabled={busy}
          onPress={guard.press(() => dispatch({ type: 'answerRelayedApproval', key, choice: pick }))}
        />,
      ]
    : choices.map((choice, index) => (
        <ToneButton
          key={`choice:${index}`}
          kind="secondary"
          label={str(choice, 'label')}
          disabled={busy}
          onPress={guard.press(() => dispatch({ type: 'answerRelayedApproval', key, choice: index }))}
        />
      ));
  // Autopilot's line, as on the thread's own card, takes the card's buttons on its row (`AutopilotLine`), pinned at
  // the card's bottom as the buttons were.
  const autopilot = hasAutopilotLine(card.autopilot);
  return (
    <ToneCard
      tone="approval"
      // A usage limit is no approval: a clock, as its wait is (Q1073 page).
      icon={str(card, 'kind') === 'account' ? 'clock' : 'shield-check'}
      pinFooter={pinned}
      title={str(card, 'title')}
      titleDisplay={card.titleDisplay}
      detail={detail}
      body={dimPending(
        [
          pickList && source.length > 0 ? (
            <Text key="why" style={styles.why}>
              {source}
            </Text>
          ) : null,
          <RelayedAsk key="ask" card={card} />,
          // The phone has no hover, so what a lasting choice changes is said under the card.
          ...lasting.map((tip, index) => (
            <Text key={`tip:${index}`} style={styles.tip}>
              {tip}
            </Text>
          )),
          <RelayedAskEnd key="end" card={card} />,
          rows ? <ApprovalAnswers key="answers" card={card} dispatch={dispatch} /> : null,
          pickList ? (
            <PickList
              key="picks"
              choices={choices}
              picked={pick}
              busy={busy}
              onPick={(index) => {
                if (guard.armed()) setPicked(index);
              }}
            />
          ) : null,
        ].filter(Boolean),
        busy,
      )}
      footerStart={[
        ...(busy
          ? [<PendingAnswerNote key="pending" words="Sending…" />]
          : // While Autopilot's line shows, the core sends no "Only you can answer this".
            str(card, 'note').length === 0
            ? []
            : [
              <Pressable
                key="open"
                accessibilityRole="link"
                accessibilityLabel="Open the thread"
                hitSlop={6}
                onPress={() =>
                  dispatch({
                    type: 'openCoordinatorThread',
                    projectId: str(card, 'projectId'),
                    sessionId: str(card, 'sessionId'),
                  })
                }
                style={styles.note}
              >
                <Text style={styles.noteText}>
                  <Masked text={str(card, 'note')} />
                </Text>
              </Pressable>,
            ]),
        autopilot ? (
          <AutopilotLine
            key="autopilot"
            line={card.autopilot}
            dispatch={(action) => guard.press(() => dispatch(action))()}
            buttons={buttons}
          />
        ) : null,
      ]}
      footerEnd={autopilot ? [] : buttons}
    />
  );
}

/** What an open card asks about: its path, its command or arguments with Show all, and the reason.
 * Catch up shows the same inside its card (InboxCatchUp.tsx). */
export function RelayedAsk({ card }: { card: JsonRecord }) {
  const styles = useStyles();
  const [codeOpen, setCodeOpen] = useState(false);
  // `path` is a key the chat core keeps real: masked where drawn.
  const shownPath = useWasmMaskedText(str(card, 'path'));
  const code = str(card, 'code');
  const reason = str(obj(card.reason), 'text');
  return (
    <>
      {str(card, 'path').length > 0 ? (
        <ApprovalSpansText display={card.pathDisplay} fallback={shownPath} style={styles.path} />
      ) : null}
      {code.length > 0 ? (
        <ApprovalCommandBox
          display={card.codeDisplay}
          command={code}
          shell={str(card, 'codeLabel') === 'Command'}
          expanded={codeOpen}
          onToggleExpand={() => setCodeOpen((was) => !was)}
          moreLabel="Show all"
          lessLabel="Show less"
        />
      ) : null}
      {/* The computer's own cut of the command ("12 more lines in the terminal"), as on the thread's own card. */}
      {code.length > 0 && str(card, 'codeCut').length > 0 ? (
        <Text style={styles.tip}>{str(card, 'codeCut')}</Text>
      ) : null}
      {reason.length > 0 ? (
        <ApprovalSpansText display={card.reasonDisplay} fallback={reason} style={styles.reason} />
      ) : null}
    </>
  );
}

/** When an open card closes by itself, and why its last answer did not land. */
export function RelayedAskEnd({ card }: { card: JsonRecord }) {
  const styles = useStyles();
  const error = str(card, 'error');
  return (
    <>
      {str(card, 'autoBlockAt').length > 0 ? <AutoBlockLine at={str(card, 'autoBlockAt')} /> : null}
      {error.length > 0 ? <Text style={styles.error}>{error}</Text> : null}
    </>
  );
}

/**
 * A usage limit's ways out as rows, each with what it does under it; a tap picks one and the card's
 * Continue sends it. Rows span the card's full width (the user's note on Q1073: "wider so that it's
 * better looking on mobile screens"). Desktop `relayed_pick_list` (native_chat/relayed_approval.rs);
 * the decision is CDXC:Coordinators 2026-12-09 in the chat core's extras/relayed_approvals.rs.
 */
function PickList({
  choices,
  picked,
  busy,
  onPick,
}: {
  choices: JsonRecord[];
  picked: number;
  busy: boolean;
  onPick: (index: number) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <View style={styles.picks} accessibilityRole="radiogroup">
      {choices.map((choice, index) => {
        const on = index === picked;
        const hint = str(choice, 'hint');
        return (
          <Pressable
            {...ANSWER_TOUCH}
            key={`pick:${index}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: busy }}
            accessibilityLabel={hint.length > 0 ? `${str(choice, 'label')}. ${hint}` : str(choice, 'label')}
            disabled={busy}
            onPress={() => onPick(index)}
            style={({ pressed }) => [
              styles.pick,
              { borderColor: on ? P.foreground : P.ink(0.14) },
              pressed && { backgroundColor: P.ink(0.06) },
            ]}
          >
            <View style={[styles.pickDot, { borderColor: on ? P.foreground : P.muted }]}>
              {on ? <View style={[styles.pickDotFill, { backgroundColor: P.foreground }]} /> : null}
            </View>
            <View style={styles.pickWords}>
              <Text
                style={[styles.pickLabel, str(choice, 'tone') === 'deny' && { color: SidebarPalette.ROW_APPROVAL }]}
              >
                {str(choice, 'label')}
              </Text>
              {hint.length > 0 ? <Text style={styles.pickHint}>{hint}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** How a settled card ended, as its tile's badge: a green check, a red cross or an amber clock. */
const SETTLED_BADGE: Record<string, { fill: string; icon: GlyphName }> = {
  good: { fill: SINGLE_LINE_CARD.badge.fill, icon: 'check' },
  bad: { fill: SINGLE_LINE_CARD.badge.errorFill, icon: 'x' },
  warn: { fill: '#d97706', icon: 'clock' },
};

/**
 * An ended card as the shared one-line card (`singleLineCard.tsx`): the approvals shield in the
 * tile with how it ended as the badge, how it ended as the title and when; a tap opens the whole
 * sentence and the command it asked about.
 *
 * CDXC:SessionChat 2026-11-15 DECISION: User, picking Q3401 B on the event cards page
 * (~/.local/share/agent-work/Ghostex/chat-event-cards/more-cards.html): a settled approval is the
 * shared card that opens, not the smaller tinted line whose sentence wrapped to two lines. Desktop
 * `relayed_settled_row` (native_chat/relayed_approval.rs).
 */
function RelayedSettledRow({ card }: { card: JsonRecord }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [open, setOpen] = useState(false);
  const badge = SETTLED_BADGE[str(card, 'settledTone')];
  const time = str(card, 'settledTime');
  const detail = str(card, 'settledDetail');
  const lead = str(card, 'settledLead');
  const sentence = str(card, 'settledText');
  const code = str(card, 'code');
  return (
    <View style={singleLineShell(P)}>
      <Pressable
        onPress={() => setOpen((was) => !was)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${lead} ${detail} ${sentence}`}
        style={({ pressed }) => [styles.settledHeader, pressed && singleLinePressed(P)]}
      >
        <SingleLineTileBox>
          <Glyph
            name="shield-check"
            size={SINGLE_LINE_CARD.tile.glyphSize}
            color={P.ink(SINGLE_LINE_CARD.tile.glyphAlpha)}
          />
          {badge !== undefined ? (
            <SingleLineBadge fill={badge.fill}>
              <Glyph name={badge.icon} size={SINGLE_LINE_CARD.badge.glyphSize + 2} color="#ffffff" />
            </SingleLineBadge>
          ) : null}
        </SingleLineTileBox>
        <Text numberOfLines={1} style={[SINGLE_LINE_TITLE, styles.settledTitle]}>
          {lead.replace(/\.$/u, '')}
          {detail ? <Text style={styles.settledDetail}>{`\u2002${detail}`}</Text> : null}
        </Text>
        {time.length > 0 ? <Text style={styles.settledTime}>{time}</Text> : null}
      </Pressable>
      {open ? (
        <View style={[singleLineOpenBody(P), styles.settledBody]}>
          {sentence.length > 0 ? <Text style={styles.settledSentence}>{sentence}</Text> : null}
          {code.length > 0 ? (
            <ApprovalCommandBox
              display={card.codeDisplay}
              command={code}
              shell={str(card, 'codeLabel') === 'Command'}
              expanded
              hideToggle
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** The Approvals pill's sheet: every card that waits on the user. */
export function RelayedApprovalsMenu({
  chat,
  document,
  onDone,
  afterSheet,
}: {
  chat: RustChat;
  document: ChatDocument;
  onDone: () => void;
  /** Runs once this sheet has gone: the floating card is a sheet of its own. */
  afterSheet: (open: () => void) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const { height } = useWindowDimensions();
  const open = relayedCards(document).filter((card) => isTrue(card, 'open'));
  // CDXC:SessionChat 2026-11-16 DECISION: User: a card's Yes / No stay pinned at its bottom and
  // only its command area scrolls. Each card is at most about half the screen, so it always fits
  // the sheet (80% of the screen) with its buttons in sight; several cards scroll as a list.
  // SEE-ALSO: apps/desktop/src/app/native_chat/relayed_approval.rs (`approvals_menu_body`).
  const cardMax = Math.max(240, Math.round(height * 0.55));
  return (
    <ScrollView style={styles.menu} contentContainerStyle={styles.menuList} nestedScrollEnabled>
      {open.map((card) => {
        // One line that opens its card, as in the Inbox (`plainNotice` in WorkCards.tsx); whole only while the Inbox has
        // no row for it (a snoozed one).
        const notice = noticeOfCard(document, card);
        return notice !== null ? (
          <Pressable
            key={str(card, 'key')}
            accessibilityRole="button"
            onPress={() => {
              onDone();
              afterSheet(() => chat.dispatch(notice.open as never));
            }}
            style={({ pressed }) => [styles.noticeRow, pressed && { backgroundColor: P.ink(0.06) }]}
          >
            <Glyph name="shield-alert" size={16} color={SidebarPalette.ROW_APPROVAL} />
            <View style={styles.noticeWords}>
              <Text style={styles.noticeTitle} numberOfLines={1}>
                {str(notice, 'title')}
              </Text>
              <Text style={styles.tip} numberOfLines={1}>
                {str(card, 'threadTitle')}
              </Text>
            </View>
          </Pressable>
        ) : (
          <View key={str(card, 'key')} style={{ maxHeight: cardMax }}>
            <RelayedApprovalCard card={card} dispatch={chat.dispatch} pinned />
          </View>
        );
      })}
    </ScrollView>
  );
}

/**
 * The thread card's own choices as the buttons of its board card or Inbox row; the board has the question on the line
 * under them (the phone has no tooltip). Where all of them fit on the line they are one segmented pill as wide as its
 * words. Where they do not, each is a button of its own: the buttons wrap onto more lines and a long choice wraps in
 * its button, so none is cut off. Both grow with the text size. While Autopilot decides, its words
 * stand to the right of the buttons, as on the desktop (`board_relay_buttons` in native_chat/relayed_approval.rs,
 * which holds the user's decision, Q2707).
 *
 * WHY: The phone has no tooltip for words that are cut, so it wraps them where desktop `board_relay_buttons` cuts.
 * 28 points is the least a finger needs; 44 would make the line much taller than the rows around it.
 */
export function BoardRelayButtons({ card, dispatch }: { card: JsonRecord; dispatch: Dispatch }) {
  const styles = useStyles();
  const key = str(card, 'key');
  const busy = isTrue(card, 'busy');
  const choices = relayedChoices(card);
  // Under answers that wrap, Autopilot's words take a line of their own. In the Inbox that moves the answers, and
  // another one can come under the finger. So the answers wait again when the words come or go.
  const guard = useRelayedGuard({ ...card, key: `${key}:${isTrue(card.autopilot, 'deciding')}` }, choices);
  const line = useRef<ViewInstance>(null);
  const whole = useRef<ViewInstance>(null);
  // Single buttons until measured: they show every choice at any width.
  const [fits, setFits] = useState(false);
  const measure = () => {
    line.current?.measure((_x, _y, room) => {
      whole.current?.measure((_left, _top, width) => {
        // Beside other buttons the line is only as wide as what it shows, and the same width can round to one pixel
        // more in another place: without that pixel the two shapes would take turns forever. The hundredth is for the
        // sizes' single precision.
        setFits(width > 0 && width - room < StyleSheet.hairlineWidth + 0.01);
      });
    });
  };
  // Before the line shows, so no frame has the other shape first. `onLayout` hears a width or text size that changes
  // while nothing draws the line again.
  useLayoutEffect(measure);
  const autopilot = obj(card.autopilot);
  const words = (choice: JsonRecord, lines?: number) => (
    <Text
      style={[styles.segmentText, str(choice, 'tone') === 'deny' && { color: SidebarPalette.ROW_APPROVAL }]}
      numberOfLines={lines}
    >
      {str(choice, 'label')}
    </Text>
  );
  return (
    <View ref={line} style={styles.relayLine} onLayout={measure}>
      {/* The pill at its whole width, never seen: what decides whether it fits. */}
      <View
        style={styles.relayMeasure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View ref={whole} style={styles.segmented} onLayout={measure}>
          {choices.map((choice, index) => (
            <View key={`whole:${index}`} style={[styles.segment, index > 0 && styles.segmentDivider]}>
              {words(choice, 1)}
            </View>
          ))}
        </View>
      </View>
      {/* One view for both shapes, which native never leaves out: a button keeps its place and its press when the shape
          changes under a finger. */}
      <View collapsable={false} style={fits ? styles.segmented : styles.singles}>
        {choices.map((choice, index) => (
          <Pressable
            {...ANSWER_TOUCH}
            key={`relay:${index}`}
            accessibilityRole="button"
            accessibilityLabel={`${str(choice, 'label')}: ${str(card, 'title')}`}
            disabled={busy}
            onPress={guard.press(() => dispatch({ type: 'answerRelayedApproval', key, choice: index }))}
            style={({ pressed }) => [
              styles.segment,
              fits ? index > 0 && styles.segmentDivider : styles.single,
              pressed && styles.segmentPressed,
              busy && styles.segmentBusy,
            ]}
          >
            {words(choice, fits ? 1 : undefined)}
          </Pressable>
        ))}
      </View>
      {autopilot !== null && isTrue(autopilot, 'deciding') ? (
        <Text style={styles.relayAutopilot} numberOfLines={1}>
          {str(autopilot, 'text')}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  path: {
    color: P.cardMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  code: {
    gap: 4,
  },
  more: {
    color: P.muted,
    fontSize: 12.5,
  },
  reason: {
    color: '#f5a524',
    fontSize: 12.5,
    lineHeight: 17,
  },
  tip: {
    color: P.muted,
    fontSize: 12,
    lineHeight: 16,
  },
  error: {
    color: '#ef9999',
    fontSize: 12.5,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  why: {
    color: P.cardMuted,
    fontSize: 13.5,
    lineHeight: 19,
  },
  picks: {
    gap: 8,
    alignSelf: 'stretch',
  },
  pick: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  pickDot: {
    width: 18,
    height: 18,
    marginTop: 1,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickDotFill: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  pickWords: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  pickLabel: {
    color: P.foreground,
    fontSize: 15,
    fontWeight: '600',
  },
  pickHint: {
    color: P.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  noteText: {
    color: P.muted,
    fontSize: 12,
  },
  settledHeader: {
    height: SINGLE_LINE_HEADER_HEIGHT,
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    flexDirection: 'row',
    alignItems: 'center',
    gap: TITLE_ROW_GAP,
  },
  settledTitle: { flex: 1, minWidth: 0, color: P.foreground },
  settledDetail: { color: P.muted, fontWeight: '400' },
  settledTime: { flexShrink: 0, fontSize: GhostexUiScale.textTime, lineHeight: 16, color: P.muted },
  settledBody: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 6,
  },
  settledSentence: { fontSize: 13, lineHeight: 19, color: P.cardMuted },
  /**
   * The list shrinks to the room the sheet has (80% of the screen at most), so on a short phone
   * it scrolls inside the sheet. Without `flexShrink` it kept its full height and ran past the
   * sheet's bottom edge, and the last card's buttons could not be scrolled to (2026-11-16).
   */
  menu: {
    maxHeight: 560,
    flexShrink: 1,
  },
  menuList: {
    gap: 8,
    paddingBottom: 8,
  },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 10, borderRadius: 10 },
  noticeWords: { flex: 1, minWidth: 0 },
  noticeTitle: { color: P.foreground, fontSize: CARD_TEXT_SIZE, fontWeight: '500' },
  // Takes the room its line has, whatever shape the choices are in.
  relayLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    maxWidth: '100%',
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  relayAutopilot: {
    color: P.cardMuted,
    fontSize: 12.5,
    lineHeight: 17,
    flexShrink: 1,
    minWidth: 0,
  },
  // Out of the flow, and wide enough for any pill.
  relayMeasure: { position: 'absolute', left: 0, top: 0, width: 20000, opacity: 0, alignItems: 'flex-start' },
  segmented: {
    flexDirection: 'row',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.ink(0.14),
    overflow: 'hidden',
  },
  segment: {
    justifyContent: 'center',
    minHeight: 28,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  singles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    maxWidth: '100%',
  },
  // As high as the pill with its border.
  single: {
    minHeight: 30,
    maxWidth: '100%',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.ink(0.14),
  },
  segmentDivider: {
    borderLeftWidth: 1,
    borderLeftColor: P.ink(0.14),
  },
  segmentPressed: {
    backgroundColor: P.ink(0.1),
  },
  segmentBusy: {
    opacity: 0.5,
  },
  segmentText: {
    color: P.foreground,
    fontSize: 12.5,
  },
}));
