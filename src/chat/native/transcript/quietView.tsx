/**
 * Quiet View on the phone: a chat that reads as the conversation. The core names, by row, what
 * each quiet line holds (`document.quietView.stretches`, gx-chat-core `transcript/quiet_view.rs`,
 * where the user's decision is); this draws the line in the first row's place, nothing for the
 * other rows while it is shut, and, opened, every row as the full view draws it on a rail under
 * the line. What stays in view of the row that ends a line (its reply, pages, answers and messages
 * that were not sent) is drawn after it, open or shut. An answers card is its own shut line. Port of
 * desktop `native_chat/quiet_view.rs`; the lines are drawn as Agent work Reduced's quiet lines are
 * (`quietWork.tsx`).
 *
 * CDXC:SessionChat 2026-11-11 WHY:
 * The open state of a line lives in the chat's disclosure store under the line's key, so every
 * row of one line reads the same state and Find sees which lines are open, as it does for every
 * other fold.
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { Json, ProjectedMessage, QuietAnswers, QuietStretch, TranscriptItem } from '../../rust/document';
import { QuestionExchangeCards } from '../cards';
import { WorkCardStack } from '../cards/WorkCards';
import { SentAgentMessageCards } from './AgentMessageCards';
import { useNativeChatUi, useTranscriptEnv } from './context';
import { DisclosureBody, FoldPlaceProvider } from './Disclosure';
import { Glyph } from './icons';
import { MessageRow } from './MessageRow';
import { PlanCards } from './PlanCard';
import { WorkflowCards } from './WorkflowCard';
import { foldPart, keptParts, lineCards, type QuietLines } from './quietLines';
import { QuietTurnContext } from './quietTurn';
import { QuietLine, QuietStatusMark, type QuietSegment } from './quietWork';
import { RAIL_ROW_GAP, useRowGap } from './messageSpacing';
import { AnswersUnderQuietLine } from './PageAnswersCard';
import { FoldInside, useDisclosure } from './state';
import { BoxedToolCards, InWorkingLine } from './ToolCard';
import { TranscriptItemView } from './TranscriptItemRow';
import { chatTextSheet } from './chatText';

/** The space between a shut line and the reply that ends it (desktop `LINE_TO_REPLY`). */
export const LINE_TO_REPLY = 8;
const HIDE_FILES = { inWorkFold: false, hideFileChanges: true };

/** The main transcript's lines; `null` outside Quiet View and in the subagent viewer. */
export const QuietLinesContext = createContext<QuietLines | null>(null);

/** Where row `index` stands among the lines, with each line's open state. */
export type QuietRowState = {
  line: QuietStretch | null;
  open: boolean;
  toggle(): void;
  after: QuietStretch | null;
  afterOpen: boolean;
  afterToggle(): void;
  /** A shut line draws nothing for this row. */
  hidden: boolean;
  /** The space the row ends with instead of the row gap, or `null` for the row gap. */
  bottom: number | null;
};

/** Row `index`'s place among the lines, or `null` for a row they leave alone. */
export function useQuietRow(index: number): QuietRowState | null {
  const lines = useContext(QuietLinesContext);
  const { disclosures } = useNativeChatUi();
  const line = lines?.rows.get(index) ?? null;
  const after = lines?.after.get(index) ?? null;
  const [openRaw, toggle] = useDisclosure(disclosures, line?.key ?? '', line?.open === true);
  // A line with nothing inside stays shut whatever was pressed before (`QuietStretch.empty`).
  const open = openRaw && line?.empty !== true;
  const [afterOpen, afterToggle] = useDisclosure(disclosures, after?.key ?? '', after?.open === true);
  if (line === null && after === null) return null;
  let hidden = false;
  let bottom: number | null = null;
  if (line !== null) {
    const tailRow = line.tail?.row;
    if (open) {
      // The rail runs on through the row gap to the next row of the line (`QuietRow`).
      if (tailRow !== index && index + 1 < line.end) bottom = 0;
    } else if (index !== line.start && tailRow !== index) {
      hidden = true;
    } else if (index === line.start && tailRow !== undefined && tailRow > index) {
      bottom = LINE_TO_REPLY;
    }
  }
  return { line, open, toggle, after, afterOpen, afterToggle, hidden, bottom };
}

/** A transcript item, with an answers card drawn shut as its own line under Quiet View. */
export function QuietItem({ item }: { item: TranscriptItem }) {
  const lines = useContext(QuietLinesContext);
  const message = item.kind === 'message' ? (item as { message: ProjectedMessage }).message : null;
  const card = message !== null ? lines?.answers.get(message.id) : undefined;
  if (message === null || card === undefined) return <TranscriptItemView item={item} />;
  return (
    <AnswersLine card={card}>
      <MessageRow message={message} />
    </AnswersLine>
  );
}

/** Row `index` under Quiet View: the line, the row on its rail when open, and what stays in view. */
export function QuietRow({
  item,
  index,
  state,
  rowGap,
}: {
  item: TranscriptItem;
  index: number;
  state: QuietRowState;
  rowGap: number;
}) {
  const lines = useContext(QuietLinesContext);
  const { disclosures } = useNativeChatUi();
  const { dispatch } = useTranscriptEnv();
  const parts: { node: ReactNode; gap: number }[] = [];
  const { line, open } = state;
  if (line === null) {
    parts.push({ node: <QuietItem item={item} />, gap: 0 });
  } else {
    if (index === line.start) {
      // Opening the line reads back the rows of the turns it draws straight on its rail (or a
      // deferred turn card `openInner` opens) and opens its last collapsible inner group on that
      // expanding click (gx-chat-core `QuietStretch::loads`, `QuietStretch::open_inner`).
      const onPress = () => {
        if (!open) {
          for (const load of line.loads ?? []) dispatch({ type: 'loadWork', id: load.id, work: load.work as never });
        }
        // The line closes what it held while last open, then opens its last inner group (`closeInside`).
        state.toggle();
        if (!open && line.openInner) disclosures.open(line.openInner);
      };
      parts.push({ node: <StretchLine line={line} open={open} onPress={onPress} />, gap: 0 });
    }
    const turnLook = (line.turns ?? []).find((look) => look.row === index) ?? null;
    const tail = line.tail !== undefined && line.tail.row === index ? line.tail : null;
    if (open) {
      const cards = index === line.start && lines !== null ? lineCards(lines, line) : [];
      const continues = tail === null && index + 1 < line.end;
      parts.push({
        node: (
          <DisclosureBody onCollapse={state.toggle} label="Collapse" rail="work">
            <FoldInside foldKey={line.key}>
              {cards.length > 0 ? <WorkCardStack cards={cards} dispatch={dispatch} gap={RAIL_ROW_GAP} /> : null}
              {/* Its tool calls are cards, as its "Message to …" cards are (`ToolCard.tsx`). */}
              <BoxedToolCards.Provider value>
                <InWorkingLine.Provider value={line.running === true}>
                  <QuietTurnContext.Provider value={turnLook}>
                    <QuietItem item={tail !== null ? foldPart(item, tail) : item} />
                  </QuietTurnContext.Provider>
                </InWorkingLine.Provider>
              </BoxedToolCards.Provider>
              {/* The rail runs on through the body's own 8px gap to the line's next row, the same
                space as between the rows' parts (`RAIL_ROW_GAP` in the desktop's quiet_view.rs). */}
            </FoldInside>
            {continues ? <View /> : null}
          </DisclosureBody>
        ),
        gap: index === line.start ? 4 : 0,
      });
    }
    if (tail !== null) {
      const gap = parts.length === 0 ? 0 : open ? rowGap : LINE_TO_REPLY;
      parts.push({ node: <KeptTail item={item} tail={tail} />, gap });
    }
  }
  if (state.after !== null) {
    parts.push({
      node: <StretchLine line={state.after} open={state.afterOpen} onPress={state.afterToggle} />,
      gap: LINE_TO_REPLY,
    });
    const cards = lines !== null && state.afterOpen ? lineCards(lines, state.after) : [];
    if (cards.length > 0) {
      parts.push({
        node: (
          <DisclosureBody onCollapse={state.afterToggle} label="Collapse" rail="work">
            <FoldInside foldKey={state.after.key}>
              <WorkCardStack cards={cards} dispatch={dispatch} gap={RAIL_ROW_GAP} />
            </FoldInside>
          </DisclosureBody>
        ),
        gap: 4,
      });
    }
  }
  return (
    <View style={styles.column}>
      {parts.map((part, at) => (
        <View key={at} style={part.gap > 0 ? { marginTop: part.gap } : null}>
          {part.node}
        </View>
      ))}
    </View>
  );
}

/** What of the row that ends a line stays in view after it (desktop `work_tail_parts`). */
function KeptTail({ item, tail }: { item: TranscriptItem; tail: NonNullable<QuietStretch['tail']> }) {
  const lines = useContext(QuietLinesContext);
  const rowGap = useRowGap();
  return (
    <View style={[styles.column, { gap: rowGap }]}>
      <FoldPlaceProvider value={HIDE_FILES}>
        {keptParts(item, tail).map((turn) => {
          const answers = turn.questions.length > 0 ? lines?.answers.get(`${turn.id}#questions`) : undefined;
          return (
            <View key={turn.id} style={[styles.column, { gap: rowGap }]}>
              {turn.artifacts.map((message) => (
                <MessageRow key={message.id} message={message} />
              ))}
              {answers !== undefined ? (
                <AnswersLine card={answers}>
                  <QuestionExchangeCards exchanges={turn.questions} />
                </AnswersLine>
              ) : (
                <QuestionExchangeCards exchanges={turn.questions} />
              )}
              <SentAgentMessageCards cards={turn.sent} />
              <WorkflowCards ids={turn.helpers} />
              <PlanCards plans={turn.plans as Json} />
              {turn.reply !== null ? <MessageRow message={turn.reply} /> : null}
            </View>
          );
        })}
      </FoldPlaceProvider>
    </View>
  );
}

/**
 * The quiet line itself: an icon (the messages icon on a line reports came in on, else the clock)
 * alone, its counts, then its time (desktop `quiet_view_line`). While the turn runs the turning
 * loader stands alone in its place.
 *
 * CDXC:SessionChat 2026-11-12 DECISION:
 * User, of "Working · 1 message sent · 3 tool calls so far" on the phone: "Show just the spinner
 * not spinner + icon." A running line shows the loader only. Then, of finished lines ("1 item
 * updated", "You answered …", "Worked for 19s …"): "remove check mark from all these no need": a
 * finished line shows its own icon alone. Quiet View lines never fail, so no mark is lost. The
 * desktop does the same (`quiet_view.rs`).
 */
function StretchLine({ line, open, onPress }: { line: QuietStretch; open: boolean; onPress(): void }) {
  const time = line.time ?? '';
  // An open line drops its counts: its rows show them (gx-chat-core quiet_view.rs, 2026-11-13).
  const shown = open && (line.openText ?? '').length > 0 ? (line.openText as string) : line.text;
  // Calm Quiet View's running line counts its time, "Working · 1m 12s" (CDXC:Experience 2026-11-15 in
  // gx-chat-core quiet_view.rs); the desktop counts the same way.
  const startedAt = line.running === true && !open && typeof line.startedAt === 'number' ? line.startedAt : null;
  const elapsed = useElapsed(startedAt);
  const text = elapsed === null ? shown : `${shown} · ${elapsed}`;
  const segments: QuietSegment[] = [{ text }];
  if (time.length > 0) segments.push({ text: ` ${time}` });
  return (
    <QuietLine
      icons={(tone) =>
        line.running === true ? (
          <QuietStatusMark mark="running" />
        ) : (
          <Glyph name={time.length > 0 ? 'messages' : 'clock'} size={13} color={tone} />
        )
      }
      segments={segments}
      open={open}
      expandable={line.empty !== true}
      onPress={onPress}
    />
  );
}

/** "12s", "1m 12s" or "1h 2m 3s" since `startedAt`, redrawn each second; null without a start. */
function useElapsed(startedAt: number | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [startedAt]);
  if (startedAt === null) return null;
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1_000));
  const hours = Math.floor(seconds / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const rest = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${rest}s`;
  if (minutes > 0) return `${minutes}m ${rest}s`;
  return `${rest}s`;
}

/**
 * One quiet line of the Summary view's open "Active work" (gx-chat-core
 * `quiet_view::summary_work_lines`, where the user's decision is; desktop `summary_quiet_run`): the
 * line, and while it is open its rows on the rail an opened Quiet View line draws them on.
 */
export function SummaryQuietRun({ line, rows }: { line: QuietStretch; rows: ProjectedMessage[] }) {
  const { disclosures } = useNativeChatUi();
  const [openRaw, toggle] = useDisclosure(disclosures, line.key, line.open === true);
  const open = openRaw && line.empty !== true;
  const onPress = () => {
    toggle();
    if (!open && line.openInner) disclosures.open(line.openInner);
  };
  return (
    <View style={[styles.column, { gap: 4 }]}>
      <StretchLine line={line} open={open} onPress={onPress} />
      {open ? (
        <DisclosureBody onCollapse={toggle} label="Collapse" rail="work">
          <FoldInside foldKey={line.key}>
            {rows.map((row) => (
              <MessageRow key={row.id} message={row} />
            ))}
          </FoldInside>
        </DisclosureBody>
      ) : null}
    </View>
  );
}

/**
 * An answers card drawn shut as its own line, "You answered “…” · 7 answers", with the page's open
 * button; opened, the card follows it. It starts shut whatever Expand the last turn says
 * (CDXC:SessionChat 2026-12-21 DECISION on gx-chat-core `QuietAnswers`).
 */
function AnswersLine({ card, children }: { card: QuietAnswers; children: ReactNode }) {
  const { theme, dispatch } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const [open, toggle] = useDisclosure(disclosures, card.key, card.open === true);
  const segments: QuietSegment[] = [{ text: card.text }];
  if ((card.count ?? '').length > 0) segments.push({ text: ` · ${card.count}` });
  const outsideColor = theme.light ? '#059669' : '#34d399';
  const pageUrl = typeof card.page?.url === 'string' ? card.page.url : '';
  return (
    <View style={[styles.column, { gap: 4 }]}>
      <QuietLine
        icons={(tone) =>
          card.outside ? (
            <Glyph name="user" size={13} color={outsideColor} />
          ) : (
            <Glyph name="message-question" size={13} color={tone} />
          )
        }
        segments={segments}
        open={open}
        expandable
        onPress={toggle}
        trailing={
          pageUrl.length > 0 ? (
            <Pressable
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Open the page"
              onPress={() => dispatch({ type: 'openMarkdownLink', href: pageUrl, external: false })}
              style={styles.openPage}
            >
              <Glyph name="arrow-up-right" size={13} color={theme.muted} />
            </Pressable>
          ) : null
        }
      />
      {open ? <AnswersUnderQuietLine.Provider value>{children}</AnswersUnderQuietLine.Provider> : null}
    </View>
  );
}

const styles = chatTextSheet({
  column: { minWidth: 0 },
  openPage: { width: 22, height: 22, borderRadius: 5, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
});
