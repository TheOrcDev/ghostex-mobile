/**
 * One message card (desktop `transcript.rs` `message_row`): the user's bubble with its pictures and
 * actions, an agent's prose as the heading its tool calls hang from, a reasoning row, and the cards
 * a system or harness turn becomes. What each row is and says comes from the core's projection.
 */

import { memo, useContext, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { NestedVerticalScroll } from '../../../components/common/HorizontalSwipe';
import Animated, {
  Easing,
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { ProjectedMessage } from '../../rust/document';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import { spokenMessageText } from '../../../broadcast/markup';
import { ApiErrorCard, ApiErrorNote, QuestionExchangeCards } from '../cards';
import { GhostexUiScale } from '../../../theme/palette';
import { cardStackMargin } from './cardSpacing';
import {
  quietStyle,
  useChatLook,
  useInSummaryTurn,
  useNativeChatUi,
  useTranscriptEnv,
  useTranscriptFlags,
} from './context';
import { WorkCardStack } from '../cards/WorkCards';
import { Chevron, DisclosureBody, DisclosureHeading, LaneMarker, useFoldPlace } from './Disclosure';
import { FileChangeStack, FilesFold } from './FileChanges';
import { FOLDED_CALLS_INSET, ImageRow, ReadImageStrip, WithLoadingPictures } from './Images';
import { arr, obj, str } from './json';
import { MessageLongPressContext } from './markdown/blockLongPress';
import { messageMenuSelection } from './messageCopy';
import { RAIL_ROW_GAP, quietLineLift, useCardStackGap, useInnerGap } from './messageSpacing';
import { ignoreHold, MESSAGE_TEXT_SELECTABLE, MessageSelection, messageMenuAccessibility } from './messageSelection';
import { Markdown } from './markdown/Markdown';
import { inlineText, parseInline } from './markdown/parse';
import {
  AttachingLine,
  DeliveryIndicator,
  hasReplyActions,
  isFlushReply,
  ReplyActions,
  UserActions,
  useReplyMenuActions,
  useUserMenuActions,
} from './MessageActions';
import { PageAnswersCard } from './PageAnswersCard';
import { openTranscriptMenu, type MessageMenuAction } from './transcriptMenuStore';
import { highlightLabel, useRowFind } from './searchHighlight';
import { useDisclosure } from './state';
import { InterAgentCard, SentAgentMessageCards } from './AgentMessageCards';
import { WorkflowCards } from './WorkflowCard';
import { PlanCards } from './PlanCard';
import { GbotCards, shownGbotCards } from './GbotCard';
import { estimatedLines, StartupDelivery, SuppressedRow, SystemCard } from './SystemRows';
import { useChatGlassFills } from './glassFills';
import { MESSAGE_PART_GAP, MONO_FONT, PROSE_LINE, PROSE_SIZE, type TranscriptTheme } from './theme';
import { SideQuestionRow } from './SideQuestionRow';
import { BoxedToolCards, InWorkingLine } from './ToolCard';
import { BoxedCardToolRows, hasVisibleTools, ShellCommandCard, ToolRows } from './ToolRows';
import { fileNames, QuietEditLine } from './quietWork';
import { SecretAttachment } from '../composer/SecretAttachment';
import { LeftUserMessage, userStyleProse } from './userMessageLook';
import { AgentReplyBubble, agentBubble } from './agentReplyBubble';
import { ReplySenderLine, YouSenderLine } from './senderLine';
import { HeldNotesLine } from './HeldNotesLine';
import { Glyph } from './icons';
import { strengthenedText } from './textStrength';
import { useHiddenWorkFor } from './hiddenWorkButton';
import { FoldChevron } from './foldChevron';
import { FOLD_MS } from './foldMotion';
import {
  SINGLE_LINE_CARD,
  SINGLE_LINE_HEADER_HEIGHT,
  SINGLE_LINE_TITLE,
  SingleLinePill,
  SingleLineTile,
  TITLE_ROW_GAP,
  singleLinePressed,
  singleLineShell,
  SingleLineOpenBody,
} from './singleLineCard';
import { chatTextSheet } from './chatText';

/** The gap below an agent's thinking at Message spacing Default (desktop `THINKING_GAP`). */
const THINKING_GAP = 13;

/** React caps a secondary block at 18rem (`.ghostex-chat-scroll-cap`). */
const THINKING_CAP = 288;

/**
 * The agent's thinking tone: light mode always mutes it; dark mode draws it like the answer unless
 * Grey thinking is on (desktop `ChatAppearance::thinking_lane`, CDXC:SessionChat 2026-10-16 DECISION).
 */
function thinkingTone(theme: TranscriptTheme, mutedThinking: boolean): string {
  return mutedThinking || theme.light ? theme.muted : theme.primary;
}

export const MessageRow = memo(function MessageRow({ message }: { message: ProjectedMessage }) {
  const { theme } = useTranscriptEnv();
  if (message.pending === true) return <PendingRow user={message.role === 'user'} />;
  if (message.role === 'user' && obj(message.interAgentMessage) !== null) return <InterAgentCard message={message} />;
  if (message.role === 'user' && obj(message.pageAnswers) !== null) {
    if (obj(message.pageAnswers)?.withText !== true) return <PageAnswersCard message={message} />;
    // The user's own words besides the answers follow as their ordinary message (desktop transcript.rs).
    return (
      <View style={styles.answersWithText}>
        <PageAnswersCard message={message} />
        <UserMessage message={message} />
      </View>
    );
  }
  if (message.shellCommand === true) return <ShellCommandCard message={message} />;
  if (message.role === 'user' && obj(message.suppressed) === null) return <UserMessage message={message} />;
  if (obj(message.sideQuestion) !== null) return <SideQuestionRow message={message} />;
  if (obj(message.suppressed) !== null) return <SuppressedRow message={message} />;
  if (obj(message.apiError) !== null) return <ApiErrorRow message={message} />;
  if (obj(message.systemCard) !== null) return <SystemCard message={message} />;
  // A reply always starts from the standard prose colour: Text strength alone raises it, and Grey thinking
  // only greys the thinking (CDXC:SessionChat 2026-11-09, desktop `ChatTextColors::reply_base`).
  return <AgentMessageWithWork message={message} proseColor={theme.prose} />;
});

/**
 * An agent's message, with the coordinator's work item cards that sit under it (`workCards`,
 * `cards/WorkCards.tsx`); a summary-mode turn draws them under the whole turn instead.
 */
function AgentMessageWithWork({ message, proseColor }: { message: ProjectedMessage; proseColor: string }) {
  const { dispatch } = useTranscriptEnv();
  const { workCards } = useTranscriptFlags();
  const inSummary = useInSummaryTurn();
  const cards = message.role === 'assistant' && !inSummary ? (workCards.byAnchor[message.id] ?? []) : [];
  if (cards.length === 0) return <AgentMessage message={message} proseColor={proseColor} />;
  return (
    <View>
      <AgentMessage message={message} proseColor={proseColor} />
      <WorkCardStack cards={cards} dispatch={dispatch} />
    </View>
  );
}

/** A failed API call: the open card when the core names this row, otherwise one quiet line. */
function ApiErrorRow({ message }: { message: ProjectedMessage }) {
  const { dispatch } = useTranscriptEnv();
  const { apiErrorCard } = useTranscriptFlags();
  if (obj(apiErrorCard)?.messageId === message.id) return <ApiErrorCard card={apiErrorCard} dispatch={dispatch} />;
  return <ApiErrorNote error={message.apiError} time={message.time} />;
}

/**
 * Quiet page chip inside a user bubble sent via Live page "Ask for changes…"
 * (`pageChange`, gx-chat-core `transcript/page_change.rs`; desktop `transcript.rs` `page_change_chip`).
 */
function PageChangeChip({ change }: { change: Record<string, unknown> }) {
  const { dispatch, theme } = useTranscriptEnv();
  const label = str(change, 'label') || str(change, 'title');
  if (label.length === 0) return null;
  const pageId = str(change, 'pageId');
  const page = obj(change.page);
  const pageUrl = str(page, 'url');
  const clickable = pageUrl.length > 0 || pageId.length > 0;
  const fill = theme.ink(theme.light ? 0.05 : 0.08);
  const pressedFill = theme.ink(theme.light ? 0.1 : 0.15);
  const inner = (
    <>
      <Glyph name="file-text" size={12} color={theme.muted} />
      <Text numberOfLines={1} style={[styles.pageChangeText, { color: theme.muted }]}>
        {label}
      </Text>
    </>
  );
  if (!clickable) {
    return <View style={[styles.pageChangeChip, { backgroundColor: fill }]}>{inner}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        if (pageUrl.length > 0) {
          dispatch({ type: 'openMarkdownLink', href: pageUrl, external: false });
        } else if (pageId.length > 0) {
          dispatch({ type: 'openResource', id: pageId });
        }
      }}
      style={({ pressed }) => [styles.pageChangeChip, { backgroundColor: pressed ? pressedFill : fill }]}
    >
      {inner}
    </Pressable>
  );
}

/**
 * The transcript menu of a message (desktop's right press): a hold beside the words opens the
 * message's own rows (Copy for its whole text, then `actions`), the selection menu's More the
 * selection rows for the selected words (`messageSelection.tsx`, `TranscriptMenu.tsx`). The
 * main transcript and the subagent viewer share the menu.
 */
function useMessageMenu(
  message: ProjectedMessage,
  actions: MessageMenuAction[] = [],
  ownPrompt = false,
): ((selectedWords?: string, drawnWords?: string) => void) | undefined {
  const selection = messageMenuSelection(message);
  return selection !== null
    ? (selectedWords?: string, drawnWords?: string) =>
        openTranscriptMenu({
          selection,
          actions,
          message: true,
          ownPrompt,
          ...(selectedWords !== undefined ? { selectedWords } : {}),
          ...(drawnWords !== undefined ? { drawnSelection: drawnWords } : {}),
        })
    : undefined;
}

/**
 * Plain text of a one-line slash command from the core's marked Markdown (`message.text`):
 * `native_markdown_with_mentions` escapes skill `$` (`\$`), raw HTML (`<&#97;rg>`), and bare file
 * paths (`[label](path)`). `parseInline` + `inlineText` reverses Markdown escapes while keeping
 * only link labels (never unmasked link targets), and numeric entity decoding reverses
 * `raw_html::as_literal_text`. Used while Broadcast mode is on so `copyText` is never drawn.
 */
function plainSlashCommand(marked: string): string {
  return inlineText(parseInline(marked, false)).replace(/&#(\d+);/g, (match, code: string) => {
    const point = Number.parseInt(code, 10);
    return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
  });
}

function UserMessage({ message }: { message: ProjectedMessage }) {
  const { theme } = useTranscriptEnv();
  const broadcastMode = useBroadcastMode();
  const fills = useChatGlassFills(theme);
  const { chatTextStrength, chatLook, attaching } = useTranscriptFlags();
  // Your messages Band: brighter text than the agent's prose (`userMessageLook.tsx`).
  const textColor =
    chatLook.userStyle !== 'default'
      ? userStyleProse(theme, chatTextStrength)
      : strengthenedText(theme.primary, chatTextStrength, theme.light);
  const { disclosures } = useNativeChatUi();
  const body = typeof message.text === 'string' ? message.text : '';
  const realBody = typeof message.realText === 'string' ? message.realText : undefined;
  // A long prompt shows its first lines until it is expanded (core `long_prompt.rs`, desktop `transcript.rs` `prompt_body`).
  const collapsed = typeof message.collapsedText === 'string' ? message.collapsedText : '';
  const realCollapsed = typeof message.realCollapsedText === 'string' ? message.realCollapsedText : undefined;
  const [open, toggle] = useDisclosure(disclosures, `prompt:${message.id}`);
  const shortened = collapsed.length > 0 && !open;
  const shownText = shortened ? collapsed : body;
  const realText = shortened ? realCollapsed : realBody;
  // The user's own words keep Save as Boost; a reply's do not (CDXC:Boosts 2026-12-03).
  const openMenu = useMessageMenu(message, useUserMenuActions(message), true);
  // A slash command reads as one, in the chat's monospace (core `is_slash_command_line`).
  const prose =
    message.slashCommand === true ? (
      <Text
        selectable={openMenu === undefined || MESSAGE_TEXT_SELECTABLE}
        style={[styles.slashCommand, { color: textColor }]}
      >
        {broadcastMode ? plainSlashCommand(body) : (message.copyText ?? body)}
      </Text>
    ) : (
      <Markdown
        text={shownText}
        realText={realText}
        references={shortened ? message.collapsedReferences : message.markdownReferences}
        color={textColor}
        codeColor={strengthenedText(theme.primary, chatTextStrength, theme.light)}
        breaks
        selectable={openMenu === undefined || MESSAGE_TEXT_SELECTABLE}
        strips={false}
      />
    );
  const bubble =
    collapsed.length > 0 ? (
      <View style={styles.promptColumn}>
        {prose}
        <Pressable onPress={toggle} style={styles.showMore} accessibilityRole="button">
          <Chevron open={!open} color={theme.muted} />
          <Text style={[styles.showMoreText, { color: theme.muted }]}>{open ? 'Show less' : 'Show more'}</Text>
        </Pressable>
      </View>
    ) : (
      prose
    );
  // Pictures still being saved show as loading tiles where they will land (core `composer/attaching.rs`).
  const loading = attaching.get(message.id)?.pictures ?? 0;
  const secrets = message.secretAttachments ?? [];
  const pageChange = obj(message.pageChange);
  const pageChangeChip = pageChange !== null ? <PageChangeChip change={pageChange} /> : null;
  const content = (
    <>
      {pageChangeChip}
      {body.length > 0 || loading > 0 ? (
        <WithLoadingPictures count={loading}>{body.length > 0 ? bubble : null}</WithLoadingPictures>
      ) : null}
      {secrets.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: body.length > 0 ? 6 : 0,
          justifyContent: chatLook.messageLayout === 'left' ? 'flex-start' : 'flex-end' }}>
          {secrets.map((row, index) => <SecretAttachment key={index} name={row.name} path={row.path} />)}
        </View>
      ) : null}
    </>
  );
  const hasBody = body.length > 0 || loading > 0 || secrets.length > 0 || pageChangeChip !== null;
  // Show who sent each message: "You" above your message, on its side (`senderLine.tsx`).
  const you = chatLook.senderNames === true;
  // Message layout Left aligned, or any Your messages style (`userMessageLook.tsx`).
  if (chatLook.messageLayout === 'left') {
    return (
      <>
        {you ? <YouSenderLine right={false} theme={theme} /> : null}
        <LeftUserMessage message={message} look={chatLook} hasBody={hasBody} openMenu={openMenu}>
          {content}
        </LeftUserMessage>
      </>
    );
  }
  return (
    <View style={styles.message} accessibilityLabel={`user message: ${spokenMessageText(body, broadcastMode)}`}>
      <ImageRow images={message.images} user />
      <View style={styles.userColumn}>
        {you ? <YouSenderLine right theme={theme} /> : null}
        <View style={styles.bubbleRow}>
          <DeliveryIndicator message={message} />
          {hasBody ? (
            openMenu === undefined ? (
              <View style={[styles.bubble, { backgroundColor: fills.userBubble }]}>{content}</View>
            ) : (
              <MessageSelection
                openMenu={openMenu}
                scope={message}
                style={[styles.bubble, { backgroundColor: fills.userBubble }]}
              >
                <MessageLongPressContext.Provider value={openMenu}>{content}</MessageLongPressContext.Provider>
              </MessageSelection>
            )
          ) : null}
        </View>
        {/* What became of a message that has not reached the agent sits under its bubble, as on the desktop (it drew above it). */}
        <AttachingLine message={message} />
        {/* "2 held notes went in with this message", which opens onto them (`HeldNotesLine.tsx`). */}
        <HeldNotesLine message={message} />
        <StartupDelivery message={message} waitingLine={false} />
        <UserActions message={message} />
      </View>
    </View>
  );
}

function AgentMessage({ message, proseColor }: { message: ProjectedMessage; proseColor: string }) {
  const { theme, workOpen, mutedThinking, simple } = useTranscriptEnv();
  const broadcastMode = useBroadcastMode();
  const { disclosures } = useNativeChatUi();
  const flags = useTranscriptFlags();
  const cardGap = useCardStackGap();
  const strengthened = (color: string) => strengthenedText(color, flags.chatTextStrength, theme.light);
  const { inWorkFold, hideFileChanges, quietSteps } = useFoldPlace();
  const boxedTools = useContext(BoxedToolCards);
  const inWorkingLine = useContext(InWorkingLine);
  const id = message.id;
  const body = typeof message.text === 'string' ? message.text : '';
  const realBody = typeof message.realText === 'string' ? message.realText : undefined;
  const reasoning = message.role === 'reasoning';
  // Inside a turn fold the text owns none of its calls: they follow it at the same level
  // (gx-chat-core `list_tools_in_work_fold`).
  // Settings > Chat > Tool call cards: the calls and edits are one card after the text, which owns
  // none of them (`ToolCard.tsx`).
  const toolCard = obj(message.toolCard) !== null;
  const hasTools = message.toolsFlat !== true && !toolCard && arr(message.tools).length > 0;
  const flush = isFlushReply(message, flags.finalIds);
  const toolsKey = reasoning ? `reasoning:${id}` : `tools:${id}`;
  // A running summary turn's newest row opens its tools (gx-chat-core `summary_mode_turns`).
  const [toolsOpen, toggleTools] = useDisclosure(disclosures, toolsKey, workOpen || message.toolsOpen === true);
  const openMenu = useMessageMenu(message, useReplyMenuActions(message));
  // Agent work Quiet: the reply that carries its turn's work button (`hiddenWork.tsx`).
  const work = useHiddenWorkFor(id);
  const find = useRowFind();
  let lead = null;
  let toolsRendered = false;
  let railThought = false;
  if (body.length > 0) {
    // The running turn's thought is one closed line, and so is every thought in Simple mode that
    // owns no calls; a running thought folds the calls it made behind its line, as a reply's
    // sentence does (`thinkingCard.calls`), and any other leaves them to the run below (desktop
    // `thinking_card.rs`, gx-chat-core `thinking_card.rs`).
    if (reasoning && (message.thinkingCard !== undefined || (simple && !hasTools))) {
      railThought = boxedTools && !inWorkFold && quietSteps !== true;
      lead = <ThinkingLine id={id} body={body} message={message} onRail={railThought} />;
      toolsRendered = message.thinkingCard?.calls !== undefined;
    } else if (reasoning && hasTools) {
      // A reasoning headline owns the tools that followed it (React's ReasoningRow).
      const detail = str(message.reasoning, 'body');
      const thought = mutedThinking ? theme.muted : undefined;
      lead = (
        <>
          <DisclosureHeading
            label={str(message.reasoning, 'headline')}
            highlighted={highlightLabel(str(message.reasoning, 'headline'), find, toolsKey)}
            open={toolsOpen}
            onToggle={toggleTools}
            color={thought}
          />
          {toolsOpen ? (
            <DisclosureBody onCollapse={toggleTools} label="Collapse thinking">
              {detail.length > 0 ? (
                <Markdown
                  text={detail}
                  realText={str(message.reasoning, 'realBody') || undefined}
                  references={message.markdownReferences}
                  color={thought}
                  headingColor={thought}
                />
              ) : null}
              <ToolRows message={message} />
            </DisclosureBody>
          ) : (
            // The closed headline keeps the pictures its calls read in view (gx-chat-core `read_images.rs`).
            <ReadImageStrip images={message.readImages} inset={FOLDED_CALLS_INSET} />
          )}
        </>
      );
      toolsRendered = true;
    } else if (reasoning) {
      lead = <ThinkingRow id={id} body={body} realBody={realBody} references={message.markdownReferences} />;
    } else {
      // An agent's own words are the heading its tool calls hang from (React's AgentToolsDisclosure).
      const words = (
        <Markdown
          text={body}
          realText={realBody}
          references={message.markdownReferences}
          color={strengthened(proseColor)}
          codeColor={strengthened(theme.primary)}
          selectable={openMenu === undefined || MESSAGE_TEXT_SELECTABLE}
        />
      );
      // Agent replies in a bubble: a turn's final reply wears one (`agentReplyBubble.tsx`).
      const finalReply = message.role === 'assistant' && flags.finalIds.has(id);
      const inBubble = agentBubble(flags.chatLook) && finalReply;
      // Show who sent each message: the agent's name and model above a final reply, bubble or not (`senderLine.tsx`).
      const sender = finalReply ? flags.replySender : null;
      const headingContent = (
        <>
          {hasTools ? (
            <Chevron open={toolsOpen} color={theme.primary} />
          ) : flush ? null : (
            <LaneMarker color={theme.primary} />
          )}
          <View style={styles.headingBody}>
            {sender !== null ? <ReplySenderLine sender={sender} theme={theme} /> : null}
            {inBubble ? <AgentReplyBubble theme={theme}>{words}</AgentReplyBubble> : words}
          </View>
        </>
      );
      const heading = (
        <MessageLongPressContext.Provider value={openMenu}>
          {openMenu !== undefined ? (
            // Without tools no press wraps the heading, so it keeps that press's room on the right.
            <MessageSelection
              openMenu={openMenu}
              scope={message}
              style={[styles.heading, !hasTools && styles.headingPress]}
              accessible={!hasTools}
            >
              {headingContent}
            </MessageSelection>
          ) : (
            <View style={styles.heading}>{headingContent}</View>
          )}
        </MessageLongPressContext.Provider>
      );
      lead = hasTools ? (
        <>
          <Pressable
            onPress={toggleTools}
            {...(openMenu === undefined ? {} : { onLongPress: ignoreHold, ...messageMenuAccessibility(openMenu) })}
            accessibilityRole="button"
            accessibilityState={{ expanded: toolsOpen }}
            accessibilityHint={toolsOpen ? 'Hide tool calls for this message' : 'Show tool calls for this message'}
            style={({ pressed }) => [styles.headingPress, pressed && { backgroundColor: theme.pressed }]}
          >
            {heading}
          </Pressable>
          {toolsOpen ? (
            <DisclosureBody onCollapse={toggleTools} label="Collapse tool calls">
              <ToolRows message={message} />
            </DisclosureBody>
          ) : (
            // The sentence's closed calls keep the pictures they read in view (gx-chat-core `read_images.rs`).
            <ReadImageStrip images={message.readImages} inset={FOLDED_CALLS_INSET} />
          )}
        </>
      ) : (
        heading
      );
      toolsRendered = hasTools;
    }
  }
  // Which of the row's parts are one-line cards, for the gap between two of them (`cardSpacing.ts`).
  const filesCard = !hideFileChanges && !toolCard && arr(message.files).length > 0;
  // Inside an opened Quiet View line the plain tool rows are a card too (`ToolRows`, `BoxedToolCards`).
  const boxedRows =
    boxedTools && !inWorkFold && quietSteps !== true && hasVisibleTools(message, inWorkFold, flags.workflowCards);
  const thoughtCard =
    body.length > 0 &&
    reasoning &&
    message.thinkingCard !== undefined &&
    inWorkingLine &&
    !inWorkFold &&
    quietSteps !== true;
  const callsCard = filesCard || thoughtCard || (!toolsRendered && (toolCard || boxedRows));
  const questionCards = !inWorkFold && arr(message.questions).length > 0;
  const sentCards = !inWorkFold && arr(message.sentMessages).length > 0;
  const gbotCards = !inWorkFold && shownGbotCards(message.gbotCards, flags.gbotCardStates).length > 0;
  // Agent work Reduced or Quiet: the edit line comes right after the work line, with no gap
  // between them (`quietWork.tsx`, desktop `transcript.rs`).
  const quietOrder = quietStyle(flags.chatLook) && !toolsRendered && !toolCard;
  // Message spacing Compact: the first quiet line sits closer to the text above it
  // (`messageSpacing.ts`); an opened line's steps keep their rail's spacing.
  const lift = quietOrder && body.length > 0 && quietSteps !== true ? quietLineLift(flags.chatLook) : 0;
  const toolLine = quietOrder && hasVisibleTools(message, inWorkFold, flags.workflowCards);
  return (
    <View
      style={styles.message}
      // The masked `View` masks its label; read without the markup, so a value Markdown splits is still found whole.
      accessibilityLabel={`${message.role} message: ${spokenMessageText(body, broadcastMode)}`}
    >
      <ImageRow images={message.images} user={false} />
      {lead}
      {quietOrder ? (
        <>
          {lift > 0 && toolLine ? (
            <View style={{ marginTop: -lift }}>
              <ToolRows message={message} />
            </View>
          ) : (
            <ToolRows message={message} />
          )}
          {filesCard ? (
            <View style={toolLine ? styles.afterWorkLine : lift > 0 ? { marginTop: -lift } : null}>
              <MessageFiles message={message} />
            </View>
          ) : null}
        </>
      ) : (
        <>
          {filesCard && railThought ? (
            <View style={{ marginTop: RAIL_ROW_GAP - MESSAGE_PART_GAP }}>
              <MessageFiles message={message} />
            </View>
          ) : filesCard ? (
            <MessageFiles message={message} />
          ) : null}
          {/* On an opened Quiet View line the files card and the calls' card sit the rail's gap
              apart, as every other card there (desktop `transcript.rs`, `RAIL_ROW_GAP`). */}
          {toolsRendered ? null : (filesCard || railThought) && boxedRows ? (
            <View style={{ marginTop: RAIL_ROW_GAP - MESSAGE_PART_GAP }}>
              <ToolRows message={message} />
            </View>
          ) : (
            <ToolRows message={message} />
          )}
        </>
      )}
      {/* Inside a turn's work fold the answered cards are hoisted onto the turn instead. Two one-line
          cards in a row (the tool card, a message to another agent…) are a row gap apart (`cardSpacing.ts`). */}
      {!inWorkFold ? (
        <QuestionExchangeCards exchanges={message.questions} aboveIsCard={callsCard} columnGap={MESSAGE_PART_GAP} />
      ) : null}
      {!inWorkFold ? (
        <SentAgentMessageCards
          cards={message.sentMessages}
          aboveIsCard={callsCard || questionCards}
          columnGap={MESSAGE_PART_GAP}
        />
      ) : null}
      {gbotCards ? (
        <GbotCards
          cards={message.gbotCards}
          aboveIsCard={callsCard || questionCards || sentCards}
          columnGap={MESSAGE_PART_GAP}
        />
      ) : null}
      {!inWorkFold && arr(message.workflows).length > 0 ? (
        <View
          style={{
            marginTop: cardStackMargin(callsCard || questionCards || sentCards || gbotCards, MESSAGE_PART_GAP, cardGap),
          }}
        >
          <WorkflowCards ids={message.workflows} />
        </View>
      ) : null}
      {!inWorkFold && arr(message.plans).length > 0 ? (
        <View
          style={{
            marginTop: cardStackMargin(
              callsCard || questionCards || sentCards || gbotCards || arr(message.workflows).length > 0,
              MESSAGE_PART_GAP,
              cardGap,
            ),
          }}
        >
          <PlanCards plans={message.plans} />
        </View>
      ) : null}
      {hasReplyActions(message, flags.finalIds) ? <ReplyActions message={message} flush={flush} work={work} /> : null}
      {/* Agent work Quiet: the opened work sits right under the reply's time row. */}
      {work !== null && work.open ? work.steps : null}
    </View>
  );
}

/** A message's file cards; Simple mode folds them behind "Edited N files" (desktop `file_change_card.rs`). */
function MessageFiles({ message }: { message: ProjectedMessage }) {
  const { simple, workOpen } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const { chatLook } = useTranscriptFlags();
  const { inWorkFold, quietSteps } = useFoldPlace();
  // Inside an opened Quiet View line the fold is a one-line card like the rows beside it.
  const boxed = useContext(BoxedToolCards) && !inWorkFold && quietSteps !== true;
  // Agent work Reduced or Quiet: the edits are one live edit line in every view, open in
  // Detailed (`quietWork.tsx`, desktop `file_change_card.rs`).
  const quiet = quietStyle(chatLook);
  // A write waiting on an approval opens the group (gx-chat-core `approval_wait.rs`).
  const awaiting = arr(message.files).some((file) => obj(file)?.awaitingApproval === true);
  const [open, toggle] = useDisclosure(disclosures, `files:${message.id}`, awaiting || (quiet && workOpen));
  const stack = <FileChangeStack stackId={message.id} files={message.files} card={message.fileCard} />;
  if (quiet) {
    const summary = obj(message.fileCard);
    return (
      <View style={styles.message}>
        <QuietEditLine
          label={str(message, 'simpleFileLabel')}
          added={typeof summary?.added === 'number' ? summary.added : 0}
          removed={typeof summary?.removed === 'number' ? summary.removed : 0}
          names={fileNames(summary?.paths)}
          open={open}
          onPress={toggle}
        />
        {open ? stack : null}
      </View>
    );
  }
  if (!simple) return stack;
  return (
    <FilesFold
      foldKey={`files:${message.id}`}
      stackId={message.id}
      files={message.files}
      card={message.fileCard}
      label={str(message, 'simpleFileLabel')}
      open={open}
      onToggle={toggle}
      boxed={boxed}
    />
  );
}

/** A reasoning turn with no tool calls: the quiet lane, with a long thought capped (`thinking.rs`). */
function ThinkingRow({
  id,
  body,
  realBody,
  references,
}: {
  id: string;
  body: string;
  realBody?: string;
  references: unknown;
}) {
  const { theme, mutedThinking } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const [open, toggle] = useDisclosure(disclosures, `thinking:${id}`);
  const lane = thinkingTone(theme, mutedThinking);
  const capped = estimatedLines(body) > THINKING_CAP / PROSE_LINE;
  // Message spacing Compact shrinks the gap under it like the row gap (`messageSpacing.ts`).
  const gapBelow = useInnerGap(THINKING_GAP);
  return (
    <View style={[styles.thinking, gapBelow !== THINKING_GAP && { paddingBottom: gapBelow }]}>
      <LaneMarker color={lane} />
      <View style={styles.thinkingColumn}>
        <View style={capped && !open ? styles.capped : null}>
          <Markdown
            text={body}
            realText={realBody}
            references={references}
            color={lane}
            headingColor={mutedThinking ? lane : undefined}
          />
        </View>
        {capped ? (
          <Pressable onPress={toggle} style={styles.showMore} accessibilityRole="button">
            <Chevron open={!open} color={theme.muted} />
            <Text style={[styles.showMoreText, { color: theme.muted }]}>{open ? 'Show less' : 'Show more'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const THOUGHT_FADE_CURVE = Easing.bezier(0.4, 0, 0.2, 1);

/**
 * A thought as one slim line shaped like a tool row (desktop `thinking_card.rs`; the user's decision
 * is in gx-chat-core `transcript/thinking_card.rs`): a brain tile, "Thinking…" while it is written or
 * "Thought" after, and its line (the newest finished one while it streams). Inside an opened Quiet
 * View Working line it renders as `BoxedThinkingCard` matching plain tool-call cards.
 */
type ThoughtProps = { id: string; body: string; message: ProjectedMessage; onRail: boolean };

function ThinkingLine({ id, body, message, onRail }: ThoughtProps) {
  const inWorkingLine = useContext(InWorkingLine);
  if (message.thinkingCard !== undefined && inWorkingLine && onRail) {
    return <BoxedThinkingCard id={id} body={body} message={message} />;
  }
  return <SlimThinkingLine id={id} body={body} message={message} onRail={onRail} />;
}

/**
 * A running thought inside an opened Quiet View Working line, styled as the same single-line card
 * as a plain "N tool calls" group (`ToolRows.tsx`, desktop `thinking_card.rs` `boxed_thinking_card`).
 *
 * CDXC:SessionChat 2026-11-24 DECISION: User (Q4839 A, Q4840 "working only", Q4841 "build"):
 * "when thought is collapsed just show single line truncated. when i expand fade out that line
 * that's truncated and show full thoughts inside the card below the header".
 */
function BoxedThinkingCard({ id, body, message }: { id: string; body: string; message: ProjectedMessage }) {
  const { theme, mutedThinking } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const [open, toggle] = useDisclosure(disclosures, `thinking-card:${id}`, message.toolsOpen === true);
  const reduceMotion = useReducedMotion();
  const previewOpacity = useSharedValue(open ? 0 : 0.8);
  useEffect(() => {
    const target = open ? 0 : 0.8;
    previewOpacity.value = reduceMotion
      ? target
      : withTiming(target, { duration: FOLD_MS, easing: THOUGHT_FADE_CURVE });
  }, [open, reduceMotion, previewOpacity]);
  const previewStyle = useAnimatedStyle(() => ({ opacity: previewOpacity.value }));
  const scroll = useRef<ScrollViewInstance>(null);
  const atEnd = useRef(true);
  const lane = thinkingTone(theme, mutedThinking);
  const card = message.thinkingCard;
  const live = card?.live === true;
  const preview = (card?.preview ?? '') || (message.thinkingRow?.preview ?? '');
  const title = live ? 'Thinking\u2026' : 'Thought';
  const calls = card?.calls;
  return (
    <View style={singleLineShell(theme)}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={preview.length > 0 ? `${title} ${preview}` : title}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.boxedThoughtHeader, pressed && singleLinePressed(theme)]}
      >
        <SingleLineTile glyph="brain" />
        <View style={styles.boxedThoughtHead}>
          <Text style={[SINGLE_LINE_TITLE, styles.boxedThoughtLabel, { color: theme.foreground }]}>{title}</Text>
          <Animated.Text
            numberOfLines={1}
            importantForAccessibility={open ? 'no' : 'auto'}
            accessibilityElementsHidden={open}
            style={[styles.boxedThoughtPreview, { color: theme.prose }, previewStyle]}
          >
            {/* Reanimated's Text is React Native's own: the words go through the masked `Text` (src/broadcast/reactNative.tsx). */}
            <Text>{preview}</Text>
          </Animated.Text>
        </View>
        {calls !== undefined ? <SingleLinePill label={calls} color={theme.muted} /> : null}
      </Pressable>
      {open ? (
        <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(FOLD_MS)}>
          <SingleLineOpenBody foldKey={`thinking-card:${id}`} onClose={toggle} style={styles.boxedThoughtBody}>
            <View style={styles.boxedThoughtProse}>
              <NestedVerticalScroll
                ref={scroll}
                style={styles.thinkingScroll}
                nestedScrollEnabled
                scrollEventThrottle={32}
                onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                  atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 2;
                }}
                onContentSizeChange={() => {
                  if (live && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
                }}
              >
                <Markdown
                  text={body}
                  realText={typeof message.realText === 'string' ? message.realText : undefined}
                  references={message.markdownReferences}
                  color={lane}
                  headingColor={mutedThinking ? lane : undefined}
                />
              </NestedVerticalScroll>
            </View>
            {calls !== undefined ? <BoxedCardToolRows message={message} /> : null}
          </SingleLineOpenBody>
        </Animated.View>
      ) : calls !== undefined && (message.readImages ?? []).length > 0 ? (
        <View style={styles.boxedThoughtPictures}>
          <ReadImageStrip images={message.readImages} inset={FOLDED_CALLS_INSET} />
        </View>
      ) : null}
    </View>
  );
}

function SlimThinkingLine({ id, body, message, onRail }: ThoughtProps) {
  const { theme, mutedThinking, workOpen } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const [open, toggle] = useDisclosure(disclosures, `thinking-card:${id}`);
  const calls = message.thinkingCard?.calls;
  const [callsOpen, toggleCalls] = useDisclosure(
    disclosures,
    `reasoning:${id}`,
    workOpen || message.toolsOpen === true,
  );
  const scroll = useRef<ScrollViewInstance>(null);
  const atEnd = useRef(true);
  const lane = thinkingTone(theme, mutedThinking);
  const card = message.thinkingCard;
  const live = card?.live === true;
  const preview = (card?.preview ?? '') || (message.thinkingRow?.preview ?? '');
  // A Codex reasoning summary is often its headline alone: there is nothing to open.
  const expandable = live || message.thinkingRow?.expandable !== false;
  const title = live ? 'Thinking\u2026' : 'Thought';
  return (
    <View style={[styles.thinkingLine, !onRail && styles.thinkingSpace]}>
      <Pressable
        disabled={!expandable}
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={preview.length > 0 ? `${title} ${preview}` : title}
        accessibilityState={expandable ? { expanded: open } : undefined}
        style={({ pressed }) => [styles.thinkingTrigger, pressed && { backgroundColor: theme.pressed }]}
      >
        <View style={[styles.thinkingTile, { backgroundColor: theme.ink(0.05) }]}>
          <Glyph name="brain" size={13} color={theme.muted} />
        </View>
        <Text style={[styles.thinkingTitle, { color: theme.muted }]}>{title}</Text>
        <Text style={[styles.thinkingPreview, { color: theme.prose, opacity: 0.8 }]} numberOfLines={1}>
          {open ? '' : preview}
        </Text>
        {calls !== undefined ? (
          <Pressable
            onPress={toggleCalls}
            accessibilityRole="button"
            accessibilityLabel={`${callsOpen ? 'Hide' : 'Show'} ${calls}`}
            accessibilityState={{ expanded: callsOpen }}
            hitSlop={6}
            style={({ pressed }) => [styles.thinkingCalls, pressed && { backgroundColor: theme.pressed }]}
          >
            <Text style={[styles.thinkingCallsLabel, { color: theme.muted }]}>{calls}</Text>
            <FoldChevron open={callsOpen} size={13} color={theme.muted} />
          </Pressable>
        ) : null}
      </Pressable>
      {open && expandable ? (
        <View style={styles.thinkingInset}>
          <DisclosureBody onCollapse={toggle} label="Collapse thinking" gap={4}>
            <NestedVerticalScroll
              ref={scroll}
              style={styles.thinkingScroll}
              nestedScrollEnabled
              scrollEventThrottle={32}
              onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 2;
              }}
              onContentSizeChange={() => {
                if (live && atEnd.current) scroll.current?.scrollToEnd({ animated: false });
              }}
            >
              <Markdown
                text={body}
                realText={typeof message.realText === 'string' ? message.realText : undefined}
                references={message.markdownReferences}
                color={lane}
                headingColor={mutedThinking ? lane : undefined}
              />
            </NestedVerticalScroll>
          </DisclosureBody>
        </View>
      ) : null}
      {calls !== undefined && callsOpen ? (
        <View style={styles.thinkingInset}>
          <DisclosureBody onCollapse={toggleCalls} label="Collapse tool calls">
            <ToolRows message={message} />
          </DisclosureBody>
        </View>
      ) : calls !== undefined ? (
        // Folded calls keep the pictures they read in view, as a closed turn fold does (gx-chat-core
        // `read_images.rs`; desktop `thinking_card.rs`).
        <ReadImageStrip images={message.readImages} inset={FOLDED_CALLS_INSET} />
      ) : null}
    </View>
  );
}

/** A row the core has not projected yet: a skeleton of its role (`transcript-skeleton.json`). */
function PendingRow({ user }: { user: boolean }) {
  const { theme } = useTranscriptEnv();
  const look = useChatLook();
  const tint = theme.light ? 'rgba(39,39,42,0.12)' : 'rgba(252,252,252,0.12)';
  // Your message's placeholder sits where the message will land (`userMessageLook.tsx`).
  const bubbleLook =
    look.userStyle === 'band' ? styles.pendingBand : look.messageLayout === 'left' ? styles.pendingBubbleLeft : null;
  if (user) return <View style={[styles.pendingBubble, bubbleLook, { backgroundColor: tint }]} />;
  return (
    <View style={styles.pendingLines}>
      {[0.94, 0.88, 0.62].map((width, index) => (
        <View key={index} style={[styles.pendingBar, { width: `${width * 100}%`, backgroundColor: tint }]} />
      ))}
    </View>
  );
}

const styles = chatTextSheet({
  answersWithText: { gap: 8 },
  message: { gap: MESSAGE_PART_GAP, minWidth: 0 },
  afterWorkLine: { marginTop: -MESSAGE_PART_GAP },
  userColumn: { alignItems: 'flex-end', gap: 4 },
  bubbleRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 6 },
  bubble: { maxWidth: '80%', flexShrink: 1, borderRadius: GhostexUiScale.chat, padding: 12 },
  heading: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  headingBody: { flex: 1, minWidth: 0 },
  headingPress: { borderRadius: 4, paddingRight: 5 },
  thinking: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingBottom: THINKING_GAP },
  thinkingColumn: { flex: 1, minWidth: 0, gap: 4 },
  capped: { maxHeight: THINKING_CAP, overflow: 'hidden' },
  // The tool row's shape (`ToolRows.tsx`: ROW_PAD_X 8, TILE 22).
  thinkingLine: { gap: 4, minWidth: 0 },
  thinkingSpace: { marginBottom: 6 },
  thinkingTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    minWidth: 0,
  },
  thinkingTile: {
    width: 22,
    height: 22,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  thinkingTitle: { fontSize: 13.5, lineHeight: 20, fontWeight: '500', flexShrink: 0 },
  thinkingPreview: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, lineHeight: 20 },
  thinkingCalls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    borderRadius: 4,
    flexShrink: 0,
  },
  thinkingCallsLabel: { fontSize: 12.5, lineHeight: 20 },
  thinkingInset: { paddingLeft: 8 },
  thinkingScroll: { maxHeight: THINKING_CAP },
  boxedThoughtHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: TITLE_ROW_GAP,
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    minHeight: SINGLE_LINE_HEADER_HEIGHT,
    minWidth: 0,
  },
  boxedThoughtHead: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  boxedThoughtLabel: { flexShrink: 0 },
  boxedThoughtPreview: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, lineHeight: 20 },
  boxedThoughtBody: { minWidth: 0 },
  boxedThoughtProse: { paddingHorizontal: SINGLE_LINE_CARD.paddingX, paddingTop: 10, paddingBottom: 11, minWidth: 0 },
  boxedThoughtPictures: { paddingHorizontal: SINGLE_LINE_CARD.paddingX, paddingBottom: 8 },
  promptColumn: { gap: 8 },
  pageChangeChip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
    marginBottom: 5,
  },
  pageChangeText: { fontSize: PROSE_SIZE - 2.5, lineHeight: 16, flexShrink: 1 },
  slashCommand: { fontFamily: MONO_FONT, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
  showMore: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  showMoreText: { fontSize: PROSE_SIZE },
  pendingBubble: { alignSelf: 'flex-end', width: '42%', height: 60, borderRadius: GhostexUiScale.chat },
  pendingBubbleLeft: { alignSelf: 'flex-start' },
  pendingBand: { alignSelf: 'stretch', width: '100%', borderRadius: 8 },
  pendingLines: { gap: 12 },
  pendingBar: { height: 10, borderRadius: 5 },
});
