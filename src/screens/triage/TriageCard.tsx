/**
 * The card of a session that waits without anything in the Inbox (`TriageDock.tsx`): one that needs a written reply, or
 * one on a computer whose Ghostex has no Inbox. The session, what it asks and the answer that fits it (`model.ts`).
 * Its head opens the session exactly as its list row does.
 *
 * - Approval: the stored card's Deny and Allow (`approvalAnswer`) or the permission notice's folded rows, with their
 *   labels and answers from the chat core.
 * - Question with options one tap answers: the options, sent as the question card's option row sends them
 *   (`questionOptionAnswer`). Other questions: "Open Question" opens the session at its question card (the
 *   notification's `view=question` link), and one a Live page asks "Open Live page", which opens the page itself (`WaitingPage.tsx`).
 * - Any other waiting session: "Open Chat".
 *
 * A tap locks the card's buttons at once. An answer is out once the chat takes its card away; the card then leaves and a
 * message says what went to which session. While the computer cannot be reached the card keeps its locked buttons and the
 * chat's reconnecting note. An answer goes to the request the card showed when the finger came down (`AnswerButton`), and
 * only once that request has stood in front for a moment (`ANSWER_ARM_MS`).
 * Question text stays on this screen: nothing here is logged or notified.
 *
 * CDXC:Sessions 2026-12-23 DECISION: User, of the "continue" and "yes" buttons a chat waiting for a written reply had
 * (Settings › Short Replies): leave them out, with that Settings page. The card says "Needs your reply" and opens the chat.
 */

import { useAppearance } from '../../theme/useAppearance';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type PressableProps } from 'react-native';

import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { useWasmMaskedTexts, wasmMaskGeneration } from '../../broadcast/wasmMask';
import { RECONNECTING_NOTE, questionOptionAnswer } from '../../chat/native/cards/answers';
import { Glyph } from '../../chat/native/cards/icons';
import { askColor, tint } from '../../chat/native/cards/askCard';
import { isShellTool, toneLook } from '../../chat/native/cards/ToneCard';
import { ApprovalCommandBox } from '../../chat/native/cards/ApprovalText';
import { ChevronRightGlyph } from '../../components/sessions/icons';
import { STATUS_DOT_SIZE, useSidebarInk } from '../../components/sessions/rows';
import { OverlappedDots } from '../../components/sessions/StatusDotStack';
import {
  agentIconTint,
  resolveAgentIconId,
  type GhostexSession,
  type GhostexSummaryCapabilities,
} from '../../contract/mobileSummary';
import { TriageCopy, WallCopy } from '../../copy';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { colorOver, GhostexRadii, neutralButtonFills, SetupPalette } from '../../theme/palette';
import { readableSecondaryText, type SidebarAppearance } from '../../theme/sidebarAppearance';
import { sessionTitle } from '../sessions-screen/session-actions';
import { sessionHasChatView } from '../terminal-screen/session-lookups';
import { statusBadge } from '../wall/badge';
import type { TriageEntry } from './model';
import type { TriageChat } from './useTriageData';

/** How long a request stands on a card before a tap counts, as for the approval rows of the chat's Inbox. */
export const ANSWER_ARM_MS = 400;
/** How long a card waits for its chat to say what it asks, before it offers Open Question. */
const READ_WAIT_MS = 8_000;
const stoodLongEnough = (since: number): boolean => Date.now() - since >= ANSWER_ARM_MS;
const APPROVAL_HUE = toneLook('approval', false).hue ?? SetupPalette.WARN;

/** What the dock gives every card. */
export type CardShellProps = {
  appearance: SidebarAppearance;
  /** The line at its top: the Inbox, which card this is, See all. */
  heading: ReactNode;
  /** Tuck and the other cards for a screen reader, which cannot swipe the card. */
  actions: { name: string; label: string }[];
  onAction: (name: string) => void;
  /** The tallest the card may stand; its body scrolls past that. */
  maxHeight: number;
  /** The head's height and whether the body scrolls, for the swipe down (`TriageDock.tsx`). */
  onScrolls: (scrolls: boolean) => void;
  onHeadHeight: (height: number) => void;
};

export type TriageCardProps = CardShellProps & {
  /** Whether this card is the one in sight; the others stay mounted and take no tap. */
  front: boolean;
  /** The session's computer, named while the phone has several; else empty. */
  computer: string;
  session: GhostexSession;
  /** The computer's summary capabilities, which the card's status dots read. */
  capabilities: GhostexSummaryCapabilities;
  /** What the card asks now: the chat's request, else the session's wait. */
  request: string;
  entry: TriageEntry;
  /** The session's chat, for the entries answered through it. */
  chat: TriageChat | undefined;
  waited: string | null;
  onOpen: () => void;
  /** The chat took the answered card away: `title` says what went out. */
  onAnswered: (title: string) => void;
  onOpenQuestion: () => void;
  onOpenPage: (page: string) => void;
};

/**
 * An answer handed to the chat: the request it is for, how often the chat had given that back, the card it was given on
 * with the masks its words came under, its label, its message once out, and whether that was said.
 */
type Pending = {
  request: string;
  returned: number | undefined;
  entry: TriageEntry;
  masks: number | null;
  label: string;
  title: string;
  out: boolean;
};

export default function TriageCard({
  front,
  heading,
  computer,
  session,
  capabilities,
  request,
  entry: asked,
  chat,
  waited,
  appearance,
  onOpen,
  onAnswered,
  onOpenQuestion,
  onOpenPage,
  actions,
  onAction,
  maxHeight,
  onScrolls,
  onHeadHeight,
}: TriageCardProps) {
  const [pending, setPending] = useState<Pending | null>(null);
  const ink = useSidebarInk();
  // Read as the card is drawn: `useWasmMaskedTexts` below draws it again whenever the masks change.
  const masks = useBroadcastMode() ? wasmMaskGeneration() : null;
  const returned = chat?.returned;
  const answering = asked.kind === 'approval' || asked.kind === 'question';
  /** The answer on its way: no longer once the chat gave its request back, unanswered, or asks something else. */
  const sending =
    pending !== null && (!answering || (pending.request === request && pending.returned === returned)) ? pending : null;
  // The answered card keeps its words until the triage lets it go, or until Broadcast mode went on, or another value
  // became private, after they came.
  const outdated = masks !== null && sending?.masks !== masks;
  const entry = sending !== null && !answering && !outdated ? sending.entry : asked;
  const sendingLabel = sending === null || sending.out ? null : sending.label;
  const locked = sending !== null || (answering && asked.busy);
  /** What a tap means: the request, once its card is in front (a card that just came to the front starts anew). */
  const offer = front ? request : null;
  /** What a tap meets on this card now, and since when; read when it happens, not as the button was drawn. */
  const now = useRef<{ offer: string | null; returned: number | undefined; locked: boolean; since: number }>({
    offer: null,
    returned: undefined,
    locked: true,
    since: 0,
  });
  useLayoutEffect(() => {
    // No visible jump: it runs before the frame is shown, so that a tap on it is never judged by the frame before.
    const since = now.current.offer === offer ? now.current.since : Date.now();
    now.current = { offer, returned, locked, since };
  });
  useLayoutEffect(() => {
    // Which visible jump does this prevent? The answered card standing locked for one frame before the next one.
    if (pending === null) return;
    if (!answering && !pending.out) {
      setPending({ ...pending, out: true });
      onAnswered(pending.title);
    } else if (!answering || sending === null) {
      setPending(null);
    }
  }, [answering, pending, sending, onAnswered]);

  /** Whether the card still offers what it did as the button was drawn, long enough to have been read, and takes a tap. */
  const takes = (): boolean =>
    offer !== null &&
    now.current.offer === offer &&
    now.current.returned === returned &&
    !now.current.locked &&
    stoodLongEnough(now.current.since);
  const answer = (label: string, title: string, action: Parameters<TriageChat['dispatch']>[0]): void => {
    if (chat === undefined || !takes() || chat.dispatch(action) === false) return;
    now.current.locked = true;
    setPending({ request, returned, entry, masks: chat.masks, label, title, out: false });
  };
  // Until the chat is read the card cannot tell a Live page from a form, and Open Question would take the reader into the
  // chat for a page: its button waits a moment, though not forever for a computer that does not answer.
  const unread =
    entry.kind === 'openQuestion' && entry.reason === null && entry.text.length === 0 && sessionHasChatView(session);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!unread) return undefined;
    const timer = setTimeout(() => setGaveUp(true), READ_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setGaveUp(false);
    };
  }, [unread]);
  const title = sessionTitle(session);
  const pageTitle = entry.kind === 'openQuestion' && entry.reason === null ? entry.text : '';
  // Quoted agent text, so read as Markdown: a value split by `**` or a link is still found whole.
  const maskInputs = useMemo(
    () => [title, session.projectName, computer, pageTitle],
    [computer, pageTitle, session.projectName, title],
  );
  const maskText = useWasmMaskedTexts(maskInputs, { chat: true });

  const iconId = resolveAgentIconId(
    session.agentIcon,
    session.agentName.length > 0 ? session.agentName : session.agent,
  );
  const Icon = AGENT_ICONS[iconId] ?? AGENT_ICONS.terminal;
  const shownTitle = maskText(title);
  const shownPlace = [maskText(session.projectName), maskText(computer)].filter((part) => part.length > 0).join(' · ');
  const dots = statusBadge(session, capabilities)?.dots ?? [];
  // The appearance's neutral fill.
  const fills = neutralButtonFills(ink.light);
  // The question's hue of the chat's ask card, its darker light-page tone on a light card.
  const askHue = askColor(ink.light);

  return (
    <CardBody
      label={shownTitle}
      front={front}
      maxHeight={maxHeight}
      onScrolls={onScrolls}
      onHeadHeight={onHeadHeight}
      head={
        <>
          {heading}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={TriageCopy.open(shownTitle, waited)}
            accessibilityActions={actions}
            onAccessibilityAction={(event) => onAction(event.nativeEvent.actionName)}
            onPress={onOpen}
            style={({ pressed }) => [styles.head, pressed ? { backgroundColor: appearance.cardActive } : null]}
          >
            <Icon size={18} color={agentIconTint(iconId)} />
            <View style={styles.name}>
              <Text style={[styles.title, { color: appearance.foreground }]} numberOfLines={1}>
                {shownTitle}
              </Text>
              {shownPlace.length > 0 ? (
                <Text style={[styles.project, { color: appearance.muted }]} numberOfLines={1}>
                  {shownPlace}
                </Text>
              ) : null}
            </View>
            {waited !== null ? <Text style={[styles.waited, { color: ink.time }]}>{waited}</Text> : null}
            <OverlappedDots colors={dots} size={STATUS_DOT_SIZE} ringColor={appearance.card} />
            <ChevronRightGlyph size={14} color={appearance.mutedGlyph} />
          </Pressable>
        </>
      }
      foot={
        answering && asked.reconnecting ? (
          <Text
            accessibilityRole="alert"
            style={[styles.note, { color: appearance.muted, borderTopColor: appearance.border }]}
          >
            {RECONNECTING_NOTE}
          </Text>
        ) : null
      }
    >
      {entry.kind === 'approval' ? (
        <>
          <ToneLine
            glyph="shield-check"
            hue={APPROVAL_HUE}
            title={entry.title}
            detail={entry.detail}
            appearance={appearance}
          />
          {entry.command.length > 0 ? (
            // CDXC:SessionChat 2026-11-29 WHY: The quick card drew the raw command cut to four lines with no count, so a long command's end and its hidden characters were out of sight one tap from Allow. It draws the chat core's display as the chat's approval cards do: markers, a counted gap, the real end and what the computer left out. Allow stays one tap away (Q183), so the command shows whole above it without scrolling: the core's compact view (start, counted gap and real end in about eight lines), not the chat's scroll box, which showed only its first eight lines (the third security review).
            <ApprovalCommandBox
              display={entry.commandDisplay}
              command={entry.command}
              shell={isShellTool(entry.tool)}
              cut={entry.commandCut}
              compact
            />
          ) : (
            <Text style={[styles.question, { color: appearance.foreground }]}>{entry.ask}</Text>
          )}
          <View style={styles.actions}>
            <CardButton
              fill
              label={sendingLabel === entry.deny.label ? TriageCopy.sending : entry.deny.label}
              appearance={appearance}
              accessibilityLabel={entry.deny.label}
              disabled={locked}
              onPress={() => answer(entry.deny.label, TriageCopy.sent(entry.deny.label), entry.deny.action)}
            />
            <CardButton
              fill
              primary
              label={sendingLabel === entry.approve.label ? TriageCopy.sending : entry.approve.label}
              appearance={appearance}
              accessibilityLabel={entry.approve.label}
              disabled={locked}
              onPress={() => answer(entry.approve.label, TriageCopy.sent(entry.approve.label), entry.approve.action)}
            />
          </View>
        </>
      ) : entry.kind === 'approvalInSession' ? (
        <>
          <ToneLine
            glyph="shield-check"
            hue={APPROVAL_HUE}
            title={WallCopy.badge.approval}
            detail=""
            appearance={appearance}
          />
          <CardButton label={TriageCopy.openChat} appearance={appearance} onPress={onOpen} />
        </>
      ) : entry.kind === 'question' ? (
        <>
          <QuestionText header={entry.header} text={entry.text} appearance={appearance} />
          <View accessibilityLabel={TriageCopy.answers} style={styles.options}>
            {entry.options.map((option, index) => (
              <AnswerButton
                key={index}
                accessibilityLabel={option}
                disabled={locked}
                onPress={() => answer(option, TriageCopy.answered(option), questionOptionAnswer(index))}
                style={({ pressed }) => [
                  styles.option,
                  { backgroundColor: pressed ? fills.pressed : fills.rest },
                  sendingLabel === option ? { borderColor: askHue } : null,
                  locked && sendingLabel !== option ? styles.disabled : null,
                ]}
              >
                <Text style={[styles.optionText, { color: appearance.foreground }]}>{option}</Text>
                {sendingLabel === option ? (
                  // On the option's neutral fill (at rest, or pressed while the finger is still down).
                  <Text
                    style={[
                      styles.sending,
                      {
                        color: readableSecondaryText(appearance.muted, appearance.foreground, [
                          colorOver(fills.rest, appearance.card),
                          colorOver(fills.pressed, appearance.card),
                        ]),
                      },
                    ]}
                  >
                    {TriageCopy.sending}
                  </Text>
                ) : null}
              </AnswerButton>
            ))}
          </View>
        </>
      ) : entry.kind === 'openQuestion' ? (
        <>
          {entry.text.length > 0 ? (
            <QuestionText
              header={entry.reason === 'steps' ? TriageCopy.stepHeader(entry.header, entry.steps) : entry.header}
              text={entry.reason === null ? maskText(entry.text) : entry.text}
              appearance={appearance}
            />
          ) : null}
          {entry.reason !== null ? (
            <Text style={[styles.hint, { color: appearance.muted }]}>
              {entry.reason === 'steps'
                ? TriageCopy.hint.steps(entry.steps)
                : entry.reason === 'multiSelect'
                  ? TriageCopy.hint.multiSelect
                  : TriageCopy.hint.text}
            </Text>
          ) : null}
          {entry.page !== null ? (
            <CardButton
              primary
              label={TriageCopy.openPage}
              appearance={appearance}
              trailing={<Glyph name="arrow-up-right" size={16} color={appearance.foreground} />}
              onPress={() => {
                if (entry.page !== null) onOpenPage(entry.page);
              }}
            />
          ) : (
            <CardButton
              label={unread && !gaveUp ? TriageCopy.readingQuestion : TriageCopy.openQuestion}
              disabled={unread && !gaveUp}
              appearance={appearance}
              glyph={<Glyph name="help-circle" size={16} color={appearance.foreground} />}
              onPress={onOpenQuestion}
            />
          )}
        </>
      ) : (
        <>
          <Text style={[styles.question, { color: appearance.foreground }]}>{TriageCopy.needsReply}</Text>
          <CardButton label={TriageCopy.openChat} appearance={appearance} onPress={onOpen} />
        </>
      )}
    </CardBody>
  );
}

/** A card's frame: the head, a body that scrolls once the card would stand taller than `maxHeight`, and a note. */
export function CardBody({
  label,
  front = true,
  head,
  foot = null,
  maxHeight,
  onScrolls,
  onHeadHeight,
  children,
}: Pick<CardShellProps, 'maxHeight' | 'onScrolls' | 'onHeadHeight'> & {
  label: string;
  front?: boolean;
  head: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const frame = useRef({ content: 0, room: 0 });
  const [scrolls, setScrolls] = useState(false);
  const measured = (part: Partial<{ content: number; room: number }>): void => {
    Object.assign(frame.current, part);
    const { content, room } = frame.current;
    if (room > 0) setScrolls(content > room + 1);
  };
  useEffect(() => {
    if (front) onScrolls(scrolls);
  }, [front, scrolls, onScrolls]);
  return (
    <View accessibilityLabel={label} style={{ maxHeight }}>
      <View onLayout={(event) => onHeadHeight(event.nativeEvent.layout.height)}>{head}</View>
      <ScrollView
        scrollEnabled={scrolls}
        bounces={false}
        style={styles.bodyArea}
        contentContainerStyle={styles.body}
        onLayout={(event) => measured({ room: event.nativeEvent.layout.height })}
        onContentSizeChange={(_width, height) => measured({ content: height })}
      >
        {children}
      </ScrollView>
      {foot}
    </View>
  );
}

/** The approval's line in the chat's approval tone: a tinted tile, the title and a muted detail. */
function ToneLine({
  glyph,
  hue,
  title,
  detail,
  appearance,
}: {
  glyph: 'shield-check';
  hue: string;
  title: string;
  detail: string;
  appearance: SidebarAppearance;
}) {
  return (
    <View style={styles.tone}>
      <View style={[styles.toneTile, { backgroundColor: tint(hue, 0.16), borderColor: tint(hue, 0.4) }]}>
        <Glyph name={glyph} size={16} color={hue} />
      </View>
      <View style={styles.name}>
        <Text style={[styles.toneTitle, { color: appearance.foreground }]}>{title}</Text>
        {detail.length > 0 ? (
          <Text style={[styles.project, { color: appearance.muted }]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function QuestionText({ header, text, appearance }: { header: string; text: string; appearance: SidebarAppearance }) {
  // The ask hue reads on the dark cards only; a light card's header takes its ink (the marks keep the hue).
  const ink = useSidebarInk();
  return (
    <View>
      {header.length > 0 ? (
        <Text style={[styles.questionHeader, { color: ink.light ? appearance.foreground : askColor(false) }]}>
          {header}
        </Text>
      ) : null}
      <Text style={[styles.question, { color: appearance.foreground }]}>{text}</Text>
    </View>
  );
}

/**
 * A button that does what it said when one finger came down on it. `onPress` belongs to the card as it was drawn; React
 * Native calls the newest one, also on a button locked or drawn anew under the finger, and reports the finger as down
 * again when it leaves the button and comes back. An accessibility service presses without a finger: it gets the card as
 * it is drawn now.
 */
function AnswerButton({ onPress, disabled, ...button }: Omit<PressableProps, 'onPress'> & { onPress: () => void }) {
  const touched = useRef<(() => void) | null>(null);
  const lifted = (): void => {
    touched.current = null;
  };
  return (
    <Pressable
      {...button}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      onPressIn={() => {
        touched.current ??= onPress;
      }}
      onPress={() => {
        const press = touched.current ?? onPress;
        lifted();
        press();
      }}
      onTouchEnd={lifted}
      onTouchCancel={lifted}
    />
  );
}

/**
 * A card's button: the primary one in the model's accent, the others the neutral fill of the appearance (a wash of white
 * on dark cards, of black on light ones) with the ink that reads on it.
 */
export function CardButton({
  label,
  accessibilityLabel,
  primary = false,
  fill = false,
  glyph,
  trailing,
  appearance,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  primary?: boolean;
  /** Shares its row's width with the buttons beside it. */
  fill?: boolean;
  glyph?: ReactNode;
  trailing?: ReactNode;
  appearance: SidebarAppearance;
  disabled?: boolean;
  onPress: () => void;
}) {
  const colors = useAppearance();
  const fills = neutralButtonFills(colors.light);
  return (
    <AnswerButton
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        fill ? styles.fill : null,
        {
          backgroundColor: primary
            ? pressed
              ? colors.primaryFillPressed
              : colors.primaryFill
            : pressed
              ? fills.pressed
              : fills.rest,
        },
        disabled ? styles.disabled : null,
      ]}
    >
      {glyph}
      <Text
        style={[
          styles.buttonLabel,
          {
            color: appearance.foreground,
          },
        ]}
      >
        {label}
      </Text>
      {trailing}
    </AnswerButton>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  name: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '600' },
  project: { fontSize: 12 },
  waited: { fontSize: 13, fontVariant: ['tabular-nums'] },
  bodyArea: { flexGrow: 0, flexShrink: 1 },
  body: { gap: 10, paddingHorizontal: 12, paddingBottom: 12 },
  tone: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toneTile: {
    width: 30,
    height: 30,
    borderRadius: GhostexRadii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toneTitle: { fontSize: 14, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  button: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: GhostexRadii.control,
  },
  buttonLabel: { fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  questionHeader: { fontSize: 12, fontWeight: '600', marginBottom: 2 },
  question: { fontSize: 15, lineHeight: 20 },
  hint: { fontSize: 13 },
  options: { gap: 6 },
  option: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: GhostexRadii.control,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionText: { flex: 1, fontSize: 15 },
  sending: { fontSize: 12 },
  note: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
