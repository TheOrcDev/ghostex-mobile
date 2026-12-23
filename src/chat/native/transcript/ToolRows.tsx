/**
 * The run of tool rows under a message (desktop `tool_run.rs`): a per-tool glyph and one-line
 * preview, the "+N previous tool calls" fold, failed results in the error tone, the subagent link,
 * and each row's arguments and result, which the core ships only while the row is open.
 */

import { memo, useContext, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { ProjectedMessage } from '../../rust/document';
import { subagentOpenAction } from '../cards';
import {
  quietStyle,
  useChatLook,
  useNativeChatUi,
  useRowDetail,
  useTranscriptEnv,
  useTranscriptFlags,
} from './context';
import { DisclosureBody, DisclosureHeading, useFoldPlace } from './Disclosure';
import { Glyph, toolGlyph } from './icons';
import { ToolBody, ToolDescription } from './ToolBody';
import { commandLabel, commandText } from '../../../broadcast/drawnRegistry';
import { SearchResults } from './SearchResults';
import { BoxedToolCards, LINE_OUTPUT_LINES, Shimmer, ShowAllLines, ToolCard } from './ToolCard';
import {
  SINGLE_LINE_CARD,
  SINGLE_LINE_HEADER_HEIGHT,
  SINGLE_LINE_TITLE,
  SingleLineTile,
  singleLineShell,
  SingleLineOpenBody,
  singleLineOpenBody,
  singleLinePressed,
} from './singleLineCard';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { FOLDED_CALLS_INSET, ReadImageStrip, ReadImages } from './Images';
import { highlightLabel, useRowFind } from './searchHighlight';
import { useDisclosure } from './state';
import { steadyHold } from './steadyHold';
import { openTranscriptMenu } from './transcriptMenuStore';
import {
  finishedMark,
  QUIET_LINE_HEIGHT,
  QUIET_TEXT_SIZE,
  quietDim,
  QuietStatusMark,
  quietStepText,
  QuietWorkLine,
  successTone,
} from './quietWork';
import { useChatGlassFills } from './glassFills';
import { CODE_SIZE, MONO_FONT, PROSE_LINE, PROSE_SIZE } from './theme';
import { userBandFill } from './userMessageLook';
import { FoldChevron } from './foldChevron';
import { chatTextSheet } from './chatText';

/** Each row carries its own padding (the 2026-10-11 work look), so the gap between rows is small. */
const ROW_GAP = 2;
/** A row's padding beside its glyph tile, and the tile's side (desktop `tool_run.rs`). */
const ROW_PAD_X = 8;
const TILE = 22;
/**
 * A described tool row's label: the agent's prose colour, 20% dimmer.
 * SEE-ALSO: apps/desktop/src/app/native_chat/tool_run.rs (`DESCRIBED_LABEL_OPACITY`).
 */
const DESCRIBED_LABEL_OPACITY = 0.8;

/** A `#rrggbb` theme colour at an alpha (a nested `Text` run ignores `opacity`). */
function dimmed(hex: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`;
}

/**
 * The tool rows of one message, folded the way the core's `toolFold` says, or in Simple mode
 * behind one "N tool calls" heading (desktop `tool_run.rs`).
 */
export function ToolRows({ message }: { message: ProjectedMessage }) {
  const { toolLines } = useTranscriptEnv();
  const boxed = useContext(BoxedToolCards);
  const { inWorkFold, quietSteps } = useFoldPlace();
  const { workflowCards } = useTranscriptFlags();
  const card = obj(message.toolCard);
  // Settings > Chat > Tool call cards: the calls and edits are one card (`ToolCard.tsx`). Tool call
  // lines leave a background task's run as these rows (the core's `background`).
  if (card !== null && !(toolLines === true && card.background === true)) return <ToolCard message={message} />;
  // Inside an opened Quiet View line the plain rows sit in the "Message to" card's shell too
  // (`BoxedToolCards`, CDXC:SessionChat 2026-11-12), whatever Tool call cards says.
  if (boxed && !inWorkFold && quietSteps !== true && hasVisibleTools(message, inWorkFold, workflowCards)) {
    return <ToolRunRows message={message} boxed />;
  }
  return <ToolRunRows message={message} />;
}

/** Whether `ToolRows` draws anything for a message's calls (the same filter as its run's `visible`). */
export function hasVisibleTools(
  message: ProjectedMessage,
  inWorkFold: boolean,
  workflowCards: { [callId: string]: unknown },
): boolean {
  if (obj(message.toolCard) !== null) return true;
  const cardsAsRows = message.toolsShowAllRows === true || inWorkFold;
  return arr(message.tools).some((entry) => {
    const tool = obj(entry);
    return (
      tool !== null &&
      (cardsAsRows ||
        (tool.exchange !== true &&
          tool.sentMessage !== true &&
          tool.plan !== true &&
          obj(workflowCards[str(tool, 'workflow')]) === null))
    );
  });
}

/**
 * A message's visible plain tool rows inside a boxed Quiet View card (such as an opened Working
 * thought card, `MessageRow.tsx` `BoxedThinkingCard`): full width under a hairline, padded like
 * the plain "N tool calls" card's body, with no nested card or rail (desktop `boxed_card_tool_rows`).
 */
export function BoxedCardToolRows({ message }: { message: ProjectedMessage }) {
  const { theme } = useTranscriptEnv();
  const { workflowCards } = useTranscriptFlags();
  const { inWorkFold } = useFoldPlace();
  const tools = arr(message.tools)
    .map((tool) => obj(tool))
    .filter((tool): tool is JsonRecord => tool !== null);
  if (tools.length === 0) return null;
  const cardsAsRows = message.toolsShowAllRows === true || inWorkFold;
  const visible = tools
    .map((_, index) => index)
    .filter(
      (index) =>
        cardsAsRows ||
        (tools[index]!.exchange !== true &&
          tools[index]!.sentMessage !== true &&
          tools[index]!.plan !== true &&
          obj(workflowCards[str(tools[index]!, 'workflow')]) === null),
    );
  if (visible.length === 0) return null;
  return (
    <View style={[styles.cardBody, styles.column, singleLineOpenBody(theme)]}>
      {visible.map((index) => (
        <ToolRow key={index} messageId={message.id} index={index} tool={tools[index]!} />
      ))}
    </View>
  );
}

/**
 * A message's plain tool rows. `boxed`: in an opened Quiet View line they sit in the "Message to"
 * card's shell, where a folded group's "3 tool calls" or a lone call is the card's header, filling
 * it edge to edge with that card's pressed fill (desktop `tool_rows`).
 *
 * CDXC:SessionChat 2026-11-12 DECISION: User, of a folded "3 tool calls" card in a Quiet View line:
 * "make hovering here please show hover effect on whole card header not just small part like now".
 */
function ToolRunRows({ message, boxed = false }: { message: ProjectedMessage; boxed?: boolean }) {
  const { theme, simple, workOpen } = useTranscriptEnv();
  const { workflowCards, chatLook } = useTranscriptFlags();
  const { disclosures } = useNativeChatUi();
  const { inWorkFold, quietSteps } = useFoldPlace();
  // Agent work Reduced or Quiet: the run is one live quiet line in every view, open in
  // Detailed (`quietWork.tsx`, desktop `tool_run.rs`).
  const quiet = quietStyle(chatLook);
  const tools = arr(message.tools)
    .map((tool) => obj(tool))
    .filter((tool): tool is JsonRecord => tool !== null);
  const runKey = `tool-run:${message.id}`;
  const [runOpen, toggleRun] = useDisclosure(disclosures, runKey);
  // Simple mode's run heading opens on demand only; verbose mode never opens it. A call waiting on
  // an approval opens it (gx-chat-core `approval_wait.rs`).
  const awaiting = tools.some((tool) => tool.awaitingApproval === true);
  // Under kept words the line has a key of its own, apart from their chevron's (gx-chat-core
  // `grouped_work::only_what_waits`).
  const lineKey = message.toolsLineKey ?? `tools:${message.id}`;
  const [simpleOpen, toggleSimple] = useDisclosure(disclosures, lineKey, awaiting || (quiet && workOpen));
  if (tools.length === 0) return null;
  // Under a heading that already folds the run, every row shows (React's `showAllRows`).
  const showAll = message.toolsShowAllRows === true;
  // An answered question is its own exchange card and a message sent to another agent its own message
  // card; each stays a plain row only where its card shows elsewhere.
  const cardsAsRows = showAll || inWorkFold;
  const visible = tools
    .map((_, index) => index)
    .filter(
      (index) =>
        cardsAsRows ||
        (tools[index]!.exchange !== true &&
          tools[index]!.sentMessage !== true &&
          tools[index]!.plan !== true &&
          // A Workflow call with a run to show is drawn as its card (`WorkflowCard.tsx`).
          obj(workflowCards[str(tools[index]!, 'workflow')]) === null),
    );
  if (visible.length === 0) return null;
  const fold = obj(message.toolFold);
  const hidden = typeof fold?.hiddenCount === 'number' ? fold.hiddenCount : 0;
  const rows = (indices: number[]) =>
    indices.map((index) => <ToolRow key={index} messageId={message.id} index={index} tool={tools[index]!} />);
  const shell = (node: ReactNode, flush = false) =>
    boxed ? <View style={[flush ? styles.boxedFlush : styles.boxed, singleLineShell(theme)]}>{node}</View> : node;
  // An opened quiet line lists each call as one of its steps.
  if (quietSteps === true) {
    return (
      <View style={styles.quietSteps}>
        {visible.map((index) => (
          <QuietStepRow key={index} messageId={message.id} index={index} tool={tools[index]!} />
        ))}
      </View>
    );
  }
  // Opened, a group of one says what kind of call it was and its row says which (gx-chat-core
  // `simple::calls_open_label`); shut, it keeps the call's own words. SEE-ALSO: the desktop's
  // native_chat/tool_run.rs.
  const headingLabel = (simpleOpen && str(message, 'simpleToolOpenLabel')) || str(message, 'simpleToolLabel');
  if (quiet && !showAll) {
    const running = tools.some((tool) => tool.status === 'running');
    const label = headingLabel;
    return shell(
      <View style={styles.column}>
        <QuietWorkLine
          segments={[{ text: running ? `Working \u00b7 ${label}\u2026` : label }]}
          mark={running ? 'running' : finishedMark([message])}
          open={simpleOpen}
          expandable
          onPress={toggleSimple}
        />
        {simpleOpen ? (
          <DisclosureBody onCollapse={toggleSimple} label="Collapse tool calls" gap={ROW_GAP}>
            {rows(visible)}
          </DisclosureBody>
        ) : (
          <ReadImageStrip images={message.readImages} inset={0} />
        )}
      </View>,
    );
  }
  // CDXC:SessionChat 2026-11-14 DECISION: User, of an opened Quiet View line whose one call sat on its
  // rail as a bare row: "when there's only 1 tool call, still show 1 tool call card that you expand to
  // see that tool call, because all the ones there are cards now, not tool calls shown directly". In the
  // boxed card a run with no fold of its own (one call, or none hidden) gets the same shut "1 tool call"
  // card as a longer run. SEE-ALSO: the desktop's `unboxed_tool_rows` in native_chat/tool_run.rs.
  if ((simple || hidden === 0) && !showAll && boxed) {
    return shell(
      <View style={styles.flushColumn}>
        <Pressable
          onPress={toggleSimple}
          accessibilityRole="button"
          accessibilityState={{ expanded: simpleOpen }}
          style={({ pressed }) => [styles.cardHeader, pressed && singleLinePressed(theme)]}
        >
          {/* CDXC:SessionChat 2026-11-14 DECISION: User, of a shut "5 tool calls" card in an opened
              Reports line drawn with a chevron and no icon beside "Work item added …" and "Message
              from …": make it match them. A one-line card like they are: the tools icon in the
              neutral tile, the card's title type, no chevron; the whole card opens and shuts.
              SEE-ALSO: `boxed_card_heading` in the desktop's native_chat/tool_run.rs. */}
          <SingleLineTile glyph="tool" />
          <Text numberOfLines={1} style={[SINGLE_LINE_TITLE, styles.cardHeaderText, { color: theme.foreground }]}>
            {headingLabel}
          </Text>
        </Pressable>
        {simpleOpen ? (
          // CDXC:SessionChat 2026-11-13 DECISION: User, of the thin line beside the rows of an opened
          // "1 tool call" card in a Quiet View line: "no need for this line here and widen the tool
          // call inside to take up the space when that line is gone". The card's rows carry no rail
          // and take its full width; every other open tool group keeps its `DisclosureBody` rail.
          // SEE-ALSO: the desktop's `unboxed_tool_rows` in native_chat/tool_run.rs.
          <SingleLineOpenBody foldKey={lineKey} onClose={toggleSimple} style={[styles.cardBody, styles.column]}>
            {rows(visible)}
          </SingleLineOpenBody>
        ) : (message.readImages ?? []).length > 0 ? (
          <View style={styles.cardPictures}>
            <ReadImageStrip images={message.readImages} inset={FOLDED_CALLS_INSET} />
          </View>
        ) : null}
      </View>,
      true,
    );
  }
  if (simple && !showAll) {
    return (
      <View style={styles.column}>
        <DisclosureHeading label={headingLabel} open={simpleOpen} onToggle={toggleSimple} />
        {simpleOpen ? (
          <DisclosureBody onCollapse={toggleSimple} label="Collapse tool calls" gap={ROW_GAP}>
            {rows(visible)}
          </DisclosureBody>
        ) : (
          // The closed group keeps the pictures its calls read in view (gx-chat-core `read_images.rs`).
          <ReadImageStrip images={message.readImages} inset={FOLDED_CALLS_INSET} />
        )}
      </View>
    );
  }
  if (showAll || hidden === 0) {
    if (boxed && visible.length === 1) {
      const index = visible[0]!;
      return shell(<ToolRow messageId={message.id} index={index} tool={tools[index]!} flush />, true);
    }
    return shell(<View style={styles.column}>{rows(visible)}</View>);
  }
  // Closed, the toggle sits right before the last call; open, it moves to the top of the group and
  // every call follows below it in order, so it is never between the calls it reveals (gx-chat-core
  // `tool_run_fold`, `toggleBefore` and `toggleBeforeOpen`; CDXC:SessionChat 2026-11-08).
  const closedBefore = typeof fold?.toggleBefore === 'number' ? fold.toggleBefore : Number.MAX_SAFE_INTEGER;
  const openBefore = typeof fold?.toggleBeforeOpen === 'number' ? fold.toggleBeforeOpen : 0;
  const before = runOpen ? openBefore : closedBefore;
  const label = str(fold, runOpen ? 'expandedLabel' : 'collapsedLabel');
  const keptFlags = arr(fold?.visible);
  const foldedPictures = tools
    .filter((_, index) => keptFlags[index] !== true)
    .flatMap((tool) => arr(tool.images))
    .filter((image) => !isTrue(image, 'userShown'));
  const keptAbove = visible.filter((index) => keptFlags[index] === true && index < before);
  const keptBelow = visible.filter((index) => keptFlags[index] === true && index >= before);
  // Closed in an opened Quiet View line's card, the toggle reaches past the card's inset to its
  // sides, and to its top or bottom where it is the first or last row, so pressing it fills the
  // card's whole header (desktop `tool_fold_toggle`, CDXC:SessionChat 2026-11-12).
  const bleed = boxed && !runOpen;
  const bleedTop = bleed && keptAbove.length === 0;
  const bleedBottom = bleed && foldedPictures.length === 0 && keptBelow.length === 0;
  const toggle = (
    <Pressable
      onPress={toggleRun}
      accessibilityRole="button"
      accessibilityState={{ expanded: runOpen }}
      style={({ pressed }) => [
        styles.foldToggle,
        bleed && styles.foldToggleBleed,
        bleedTop && styles.foldToggleBleedTop,
        bleedBottom && styles.foldToggleBleedBottom,
        bleedTop && bleedBottom && styles.foldToggleAlone,
        pressed && { backgroundColor: theme.pressed },
      ]}
    >
      {/* The chevron sits in a slot as wide as the rows' glyph tiles, so the label starts where their names do. */}
      <View style={styles.foldSlot}>
        <FoldChevron open={runOpen} size={14} color={theme.muted} />
      </View>
      <Text style={[styles.foldLabel, { color: theme.muted }]}>{label}</Text>
    </Pressable>
  );
  if (runOpen) {
    return shell(
      <DisclosureBody onCollapse={toggleRun} label="Show fewer tool calls" gap={ROW_GAP}>
        {rows(visible.filter((index) => index < before))}
        {toggle}
        {rows(visible.filter((index) => index >= before))}
      </DisclosureBody>,
    );
  }
  // The pictures the folded calls read stay in view under the toggle, except one the user's own
  // message already shows (`userShown`), which only its open row keeps (gx-chat-core
  // `read_images.rs`, CDXC:SessionChat 2026-11-06).
  return shell(
    <View style={styles.column}>
      {rows(keptAbove)}
      {toggle}
      <ReadImageStrip images={foldedPictures} inset={FOLDED_CALLS_INSET} />
      {rows(keptBelow)}
    </View>,
  );
}

/**
 * A `!` command the user ran (`shellCard`, gx-chat-core's `shell_card`), in the user's bubble
 * (desktop `shell_command_card` in `tool_run.rs`): a header with the terminal glyph, the command and
 * its failure status, opening onto the output alone; Copy is in the long-press menu. It shows in Simple mode too, since it is
 * what the user typed. A running card opens on its output by default and folds like every
 * disclosure, from the header or the rail. Under the chat look it sits where your other messages do
 * (`userMessageLook.tsx`): Left aligned keeps the bubble at the left edge, and Band draws the header and
 * its output across the column on the band's fill.
 */
export function ShellCommandCard({ message }: { message: ProjectedMessage }) {
  const { theme } = useTranscriptEnv();
  const look = useChatLook();
  const band = look.userStyle === 'band';
  const left = look.messageLayout === 'left';
  const fills = useChatGlassFills(theme);
  const frame = band
    ? [styles.shellBand, { backgroundColor: userBandFill(theme) }]
    : { backgroundColor: fills.userBubble };
  const { disclosures } = useNativeChatUi();
  const card = obj(message.shellCard);
  const hasBody = card?.hasBody === true;
  const [openState, toggle] = useDisclosure(disclosures, `shell:${message.id}`, card?.openByDefault === true);
  const fullCommand = str(card, 'fullCommand');
  const copyCommand = str(card, 'realFullCommand') || fullCommand;
  const open = hasBody && openState;
  const failed = card?.failed === true;
  const status = str(card, 'status');
  const blocks = (
    [
      ['commandBody', false],
      ['stdout', false],
      ['stderr', true],
    ] as const
  )
    .map(([part, error]) => ({ part, error, content: str(card, part) }))
    .filter(({ content }) => content.trim().length > 0);
  return (
    <View style={[styles.shellColumn, left && styles.shellColumnLeft]}>
      <View style={[styles.shellBubble, styles.shellHeaderBubble, frame]}>
        <View style={styles.shellHeader}>
          <Pressable
            onPress={hasBody ? toggle : undefined}
            // Holding the bubble opens the menu with Copy of the bare command.
            {...(copyCommand.length > 0
              ? steadyHold(() => openTranscriptMenu({ selection: copyCommand, drawnSelection: fullCommand }))
              : {})}
            accessibilityRole="button"
            {...commandLabel('Shell command: ', fullCommand)}
            accessibilityHint="Long press for Copy"
            accessibilityState={{ expanded: open, disabled: !hasBody }}
            style={({ pressed }) => [
              styles.trigger,
              styles.shellTrigger,
              pressed && { backgroundColor: theme.pressed },
            ]}
          >
            <View style={styles.glyphSlot}>
              <Glyph name={toolGlyph('terminal')} size={14} color={theme.muted} />
            </View>
            <Text
              {...commandText()}
              numberOfLines={1}
              style={[styles.shellCommand, { color: failed ? theme.error : theme.primary }]}
            >
              {str(card, 'command')}
            </Text>
            {hasBody ? <FoldChevron open={open} size={12} color={theme.muted} /> : null}
            <View style={styles.shellSpacer} />
            {status.length > 0 ? (
              <Text style={[styles.shellStatus, { color: failed ? theme.error : theme.muted }]}>{status}</Text>
            ) : null}
          </Pressable>
        </View>
      </View>
      {/* The output opens in a bubble of its own below the header, which keeps its collapsed size;
          the header is its toggle, so it carries no rail. */}
      {open && blocks.length > 0 ? (
        <View style={[styles.shellBubble, styles.shellOutputBubble, frame]}>
          {blocks.map(({ part, error, content }) => (
            <ToolBody
              key={part}
              label={null}
              content={content}
              failed={error}
              copyText=""
              command={part === 'commandBody'}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const ToolRow = memo(function ToolRow({
  messageId,
  index,
  tool,
  flush = false,
}: {
  messageId: string;
  index: number;
  tool: JsonRecord;
  /** The lone call of a Quiet View card, drawn as its header (`ToolRunRows`). */
  flush?: boolean;
}) {
  const { theme, dispatch, simple, working } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const key = `tool:${messageId}:${index}`;
  // A call waiting on an approval starts open so its command shows beside the card, and folds back
  // once it is answered unless the reader toggled it (gx-chat-core `approval_wait.rs`).
  const [open, toggle] = useDisclosure(disclosures, key, tool.awaitingApproval === true);
  const hasDetail = tool.hasDetail === true;
  const expanded = open && hasDetail;
  const failed = tool.failed === true;
  // A call the agent described is named by that description in every mode, without its command
  // preview (gx-chat-core `tool_description`); opening the row shows the command.
  const described = str(tool, 'description').length > 0;
  const name = str(tool, 'label') || str(tool, 'name');
  const failure = str(tool, 'failure');
  const duration = str(tool, 'duration');
  const status = str(tool, 'status');
  // Simple mode and a description hide the command preview; a failed call says what failed after it.
  const argument = simple || described ? '' : str(tool, 'preview');
  const preview = failure.length === 0 ? argument : argument.length === 0 ? failure : `${argument} \u00b7 ${failure}`;
  const subagent = str(tool.subagent, 'name');
  const openSubagent = subagentOpenAction(tool.subagent);
  // A description reads as the agent's own prose: the reply's size and weight, a fifth dimmer. A
  // background job stopped before it finished (gx-chat-core `is_stopped_task`) takes the tool-call
  // card's stopped look (`ToolCard.tsx`): a muted name and a muted cross.
  const heading = failed
    ? theme.error
    : status === 'stopped'
      ? theme.muted
      : described
        ? dimmed(theme.prose, DESCRIBED_LABEL_OPACITY)
        : theme.foreground;
  const nameStyle = described ? [styles.name, styles.described] : styles.name;
  // Holding a call that names a file opens that file's menu (Copy Path; CDXC:SessionChat 2026-10-17 in desktop `native_chat/file_actions.rs`).
  const filePath = str(tool, 'filePath');
  // The find's words in the name and the preview (core `visible_segments` searches both).
  const find = useRowFind();
  const nameText = highlightLabel(name, find, key);
  const trigger = (
    <Pressable
      disabled={!hasDetail && filePath.length === 0}
      onPress={hasDetail ? toggle : undefined}
      {...(filePath.length > 0 ? steadyHold(() => openTranscriptMenu({ href: filePath })) : {})}
      accessibilityRole="button"
      accessibilityLabel={
        subagent.length > 0
          ? `Tool ${name} (${subagent})`
          : argument.length > 0
            ? `Tool ${name}: ${argument}`
            : `Tool ${name}`
      }
      accessibilityState={{ expanded }}
      style={({ pressed }) => [
        styles.trigger,
        subagent.length === 0 && styles.triggerFill,
        flush && styles.flushTrigger,
        failed && { backgroundColor: errorWash(theme.error) },
        pressed && (flush ? singleLinePressed(theme) : { backgroundColor: theme.pressed }),
      ]}
    >
      <View style={[styles.tile, { backgroundColor: theme.ink(0.05) }]}>
        <Glyph name={toolGlyph(str(tool, 'glyph'))} size={13} color={theme.muted} />
      </View>
      {preview.length > 0 && subagent.length === 0 ? (
        // One line with two runs (desktop `name_and_preview`): side by side, the mono preview sat
        // below the name's baseline; nested runs share one.
        <Text numberOfLines={1} style={[styles.nameLine, styles.fill]}>
          <Text style={[nameStyle, { color: heading }]}>{nameText}</Text>
          {' '}
          <Text style={[styles.preview, { color: theme.muted }]}>
            {highlightLabel(preview, find, `tool-preview:${messageId}:${index}`)}
          </Text>
        </Text>
      ) : status === 'running' && working === true ? (
        // A call still running sweeps the Tool call cards' shimmer across its words, in every look
        // (gx-chat-core `tool_card.rs`, CDXC:SessionChat 2026-11-09).
        <View style={[styles.shimmerBox, subagent.length === 0 && styles.fill]}>
          <Text numberOfLines={1} style={[nameStyle, { color: heading }]}>
            {nameText}
          </Text>
          <Shimmer color={theme.light ? '#000000' : '#ffffff'} />
        </View>
      ) : (
        <Text numberOfLines={1} style={[nameStyle, subagent.length === 0 && styles.fill, { color: heading }]}>
          {nameText}
        </Text>
      )}
      {duration.length > 0 ? <Text style={[styles.duration, { color: theme.mutedInk(0.75) }]}>{duration}</Text> : null}
      {status === 'done' ? <Glyph name="check" size={13} color={successTone(theme.light)} /> : null}
      {status === 'failed' ? <Glyph name="x" size={13} color={theme.error} /> : null}
      {status === 'stopped' ? <Glyph name="x" size={13} color={theme.muted} /> : null}
    </Pressable>
  );
  return (
    <View style={[styles.row, flush && expanded && styles.flushOpen]}>
      {subagent.length === 0 ? (
        trigger
      ) : (
        <View style={styles.subagentLine}>
          {trigger}
          {openSubagent !== null ? (
            <Pressable
              onPress={() => dispatch(openSubagent)}
              accessibilityRole="button"
              accessibilityLabel={`View ${subagent}'s transcript`}
              style={styles.subagentLink}
            >
              <Text numberOfLines={1} style={[styles.subagentText, { color: theme.controlPrimary }]}>
                {subagent}
              </Text>
            </Pressable>
          ) : (
            <Text numberOfLines={1} style={[styles.subagentText, { color: theme.controlPrimary }]}>
              {subagent}
            </Text>
          )}
        </View>
      )}
      {/* The picture the call opened from disk, under its label (gx-chat-core `read_images.rs`). */}
      <ReadImages images={tool.images} inset={ROW_PAD_X + TILE + 8} />
      <ToolDetail
        messageId={messageId}
        index={index}
        tool={tool}
        expanded={expanded}
        onCollapse={toggle}
        name={name}
        inset={flush ? [styles.detailInset, styles.flushDetail] : styles.detailInset}
      />
    </View>
  );
});

/**
 * An open call's arguments and result, which the core ships only while the row is open, on the rail
 * that folds it back (desktop `tool_detail_body`).
 */
function ToolDetail({
  messageId,
  index,
  tool,
  expanded,
  onCollapse,
  name,
  inset,
}: {
  messageId: string;
  index: number;
  tool: JsonRecord;
  expanded: boolean;
  onCollapse(): void;
  name: string;
  inset: StyleProp<ViewStyle>;
}) {
  const { toolLines } = useTranscriptEnv();
  const key = `tool:${messageId}:${index}`;
  const [showAll, setShowAll] = useState(false);
  const detail = obj(useRowDetail(key, 'tool', messageId, index, expanded));
  const failed = tool.failed === true;
  let body = null;
  if (expanded && detail !== null) {
    const input = str(detail, 'input');
    const fullOutput = str(detail, 'output');
    // Tool call lines show a long output's first lines and a button for the rest (`ToolCard.tsx`).
    const outputLines = fullOutput.split('\n');
    const capped = toolLines === true && !showAll && outputLines.length > LINE_OUTPUT_LINES;
    const output = capped ? outputLines.slice(0, LINE_OUTPUT_LINES).join('\n') : fullOutput;
    const command = tool.glyph === 'terminal';
    // The first block's label row carries the copy button, which copies the whole call (the core's `copyText`).
    const copyText = str(detail, 'copyText');
    // A cut output being read back whole (gx-chat-core `output_cut.rs`): its copy waits for the full text.
    const copyPending = detail.loadingFullOutput === true;
    const parts = [];
    // The full description first: the row's title above is cut to one line (`ToolDescription`).
    const description = str(tool, 'description');
    // A web or file search opens onto its results as rows (gx-chat-core `transcript/search_results.rs`).
    const searchResults = obj(detail.searchResults);
    if (searchResults !== null) {
      parts.push(<SearchResults key="results" results={searchResults} copyText={copyText} copyPending={copyPending} />);
    } else if (input.length > 0) {
      parts.push(
        <ToolBody
          key="input"
          label={command ? 'Command' : output.length > 0 ? 'Input' : null}
          command={command || detail.inputIsCommand === true}
          content={input}
          failed={false}
          copyText={copyText}
          copyPending={copyPending}
        />,
      );
    }
    if (output.length > 0 && searchResults === null) {
      parts.push(
        <ToolBody
          key="output"
          label={tool.hasCall === true ? 'Result' : null}
          content={output}
          failed={failed}
          copyText={parts.length === 0 ? copyText : ''}
          copyPending={parts.length === 0 && copyPending}
        />,
      );
      if (capped) {
        parts.push(<ShowAllLines key="show-all" count={outputLines.length} onPress={() => setShowAll(true)} />);
      }
    }
    if (parts.length > 0 && description.length > 0)
      parts.unshift(<ToolDescription key="description" text={description} />);
    if (parts.length > 0) {
      // The rail hangs from the middle of the glyph tile, which the row's padding moved right of the
      // marker column the rail is measured from.
      body = (
        <View style={inset}>
          <DisclosureBody onCollapse={onCollapse} label={`Collapse ${name}`} rail="tool">
            {parts}
          </DisclosureBody>
        </View>
      );
    }
  }
  return body;
}

/**
 * One call among an opened quiet line's steps (desktop `quiet_step_row` in `quiet_work.rs`): its
 * check (a cross when it failed, the loader while it runs, dashes when it was stopped), the tool's
 * name in the muted colour, then its argument in mono, both from the core's `quiet_step_text` so
 * Find searches what is drawn. Pressing it opens today's detail for the call, under the key its tool
 * row uses; holding one that names a file opens that file's menu.
 */
const QuietStepRow = memo(function QuietStepRow({
  messageId,
  index,
  tool,
}: {
  messageId: string;
  index: number;
  tool: JsonRecord;
}) {
  const { theme, dispatch } = useTranscriptEnv();
  const { disclosures } = useNativeChatUi();
  const key = `tool:${messageId}:${index}`;
  const [open, toggle] = useDisclosure(disclosures, key, tool.awaitingApproval === true);
  // A Task or Agent call names its subagent after the step, and the name opens that child's
  // transcript, as the full tool row does (`ToolRow`).
  const subagent = str(tool.subagent, 'name');
  const openSubagent = subagentOpenAction(tool.subagent);
  const hasDetail = tool.hasDetail === true;
  const expanded = open && hasDetail;
  const status = str(tool, 'status');
  const [name, preview] = quietStepText(tool);
  const filePath = str(tool, 'filePath');
  const find = useRowFind();
  const trigger = (
    <Pressable
      disabled={!hasDetail && filePath.length === 0}
      onPress={hasDetail ? toggle : undefined}
      {...(filePath.length > 0 ? steadyHold(() => openTranscriptMenu({ href: filePath })) : {})}
      accessibilityRole="button"
      accessibilityLabel={`Tool ${name}: ${preview}`}
      accessibilityState={{ expanded }}
      style={[styles.quietStepTrigger, subagent.length > 0 && styles.quietStepTriggerBeside]}
    >
      {({ pressed }) => (
        <>
          <QuietStatusMark
            mark={
              status === 'failed'
                ? 'failed'
                : status === 'stopped'
                  ? 'stopped'
                  : status === 'running'
                    ? 'running'
                    : 'done'
            }
          />
          <Text
            numberOfLines={1}
            style={[
              styles.quietStepLine,
              subagent.length > 0 && styles.quietStepLineBeside,
              { color: pressed ? theme.muted : quietDim(theme) },
            ]}
          >
            <Text style={[styles.quietStepName, { color: status === 'failed' ? theme.error : theme.muted }]}>
              {highlightLabel(name, find, key)}
            </Text>
            {preview.length > 0 ? '  ' : ''}
            <Text style={styles.quietStepPreview}>
              {highlightLabel(preview, find, `tool-preview:${messageId}:${index}`)}
            </Text>
          </Text>
          {/* The picture the call opened from disk, at the step's right (gx-chat-core `read_images.rs`). */}
          {arr(tool.images).length > 0 ? (
            <View style={styles.quietStepPictures}>
              <ReadImages images={tool.images} inset={0} />
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
  return (
    <View style={styles.quietStep}>
      {subagent.length === 0 ? (
        trigger
      ) : (
        <View style={styles.subagentLine}>
          {trigger}
          {openSubagent !== null ? (
            <Pressable
              onPress={() => dispatch(openSubagent)}
              accessibilityRole="button"
              accessibilityLabel={`View ${subagent}'s transcript`}
              style={styles.subagentLink}
            >
              <Text numberOfLines={1} style={[styles.quietStepSubagent, { color: theme.controlPrimary }]}>
                {subagent}
              </Text>
            </Pressable>
          ) : (
            <Text numberOfLines={1} style={[styles.quietStepSubagent, { color: theme.controlPrimary }]}>
              {subagent}
            </Text>
          )}
        </View>
      )}
      <ToolDetail
        messageId={messageId}
        index={index}
        tool={tool}
        expanded={expanded}
        onCollapse={toggle}
        name={name}
        inset={styles.quietStepDetail}
      />
    </View>
  );
});

/** A failed row's tint: the error tone at 6%. */
function errorWash(error: string): string {
  return `${error}0f`;
}

const styles = chatTextSheet({
  column: { gap: ROW_GAP, minWidth: 0 },
  // The rows' own 8pt inset puts their tiles where the "Message to" card's is; a single row in it
  // is that card's height.
  // Never shorter than that card, a folded "2 tool calls" heading too.
  // A lone call or a group's heading fills the card (`ToolRunRows`).
  boxedFlush: { minWidth: 0 },
  flushColumn: { minWidth: 0 },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    height: SINGLE_LINE_HEADER_HEIGHT,
    minWidth: 0,
  },
  cardHeaderText: { flexShrink: 1, minWidth: 0 },
  cardBody: { padding: 4 },
  cardPictures: { paddingHorizontal: SINGLE_LINE_CARD.paddingX, paddingBottom: 8 },
  flushTrigger: {
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    paddingVertical: 0,
    minHeight: SINGLE_LINE_HEADER_HEIGHT,
    borderRadius: 0,
  },
  flushOpen: { paddingBottom: 4 },
  flushDetail: { marginLeft: SINGLE_LINE_CARD.paddingX - ROW_PAD_X },
  boxed: {
    paddingHorizontal: SINGLE_LINE_CARD.paddingX - ROW_PAD_X,
    paddingVertical: 1,
    minHeight: SINGLE_LINE_CARD.height,
    justifyContent: 'center',
    minWidth: 0,
  },
  quietSteps: { minWidth: 0 },
  quietStep: { minWidth: 0 },
  quietStepTrigger: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  quietStepLine: { flex: 1, minWidth: 0, fontSize: QUIET_TEXT_SIZE, lineHeight: QUIET_LINE_HEIGHT },
  // Beside a subagent link the step takes only its text's width, so the link follows it.
  quietStepTriggerBeside: { flexShrink: 1 },
  quietStepLineBeside: { flex: 0, flexShrink: 1 },
  quietStepName: { fontWeight: '500' },
  quietStepPreview: { fontFamily: MONO_FONT, fontSize: 12 },
  quietStepPictures: { flexShrink: 0 },
  quietStepSubagent: { fontSize: QUIET_TEXT_SIZE, lineHeight: QUIET_LINE_HEIGHT },
  // The detail's rail hangs from the middle of the step's 12pt mark (the rail's own centre sits 10pt in).
  quietStepDetail: { marginLeft: -4, paddingVertical: 4 },
  shellColumn: { alignItems: 'flex-end', gap: 6 },
  shellColumnLeft: { alignItems: 'flex-start' },
  shellBubble: { maxWidth: '80%', flexShrink: 1, minWidth: 0, borderRadius: 16 },
  // Your messages Band: the full column on the band's fill (desktop `shell_command_card`).
  shellBand: { alignSelf: 'stretch', maxWidth: '100%', borderRadius: 8 },
  shellHeaderBubble: { paddingHorizontal: 12, paddingVertical: 8 },
  shellOutputBubble: { gap: 4, padding: 2 },
  shellHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  shellTrigger: { flex: 1 },
  shellCommand: { fontFamily: MONO_FONT, fontSize: CODE_SIZE, lineHeight: PROSE_LINE, flexShrink: 1, minWidth: 0 },
  shellSpacer: { flexGrow: 1 },
  shellStatus: { fontSize: 12.25, flexShrink: 0 },
  row: { gap: 4, minWidth: 0 },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: ROW_PAD_X,
    paddingVertical: 5,
    borderRadius: 10,
    minWidth: 0,
    flexShrink: 1,
  },
  triggerFill: { alignSelf: 'stretch' },
  glyphSlot: { width: 16, marginLeft: 2, height: PROSE_LINE, alignItems: 'center', justifyContent: 'center' },
  tile: { width: TILE, height: TILE, borderRadius: 6, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  fill: { flex: 1 },
  // The running call's words with the shimmer over them (`ToolCard.tsx`'s `Shimmer`).
  shimmerBox: { flexShrink: 1, minWidth: 0, overflow: 'hidden' },
  name: { fontSize: 13.5, lineHeight: 20, fontWeight: '500', flexShrink: 0 },
  described: { fontSize: PROSE_SIZE, fontWeight: '400' },
  preview: { fontFamily: MONO_FONT, fontSize: 12.3, fontWeight: '400', flexShrink: 1, minWidth: 0 },
  nameLine: { fontSize: 13.5, lineHeight: 20, flexShrink: 1, minWidth: 0 },
  duration: { fontSize: 11.5, flexShrink: 0, fontVariant: ['tabular-nums'] },
  detailInset: { paddingLeft: ROW_PAD_X + TILE / 2 - 10 },
  subagentLine: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  subagentLink: { flexShrink: 1, minWidth: 0 },
  subagentText: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE },
  foldToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: ROW_PAD_X,
    paddingVertical: 2,
    borderRadius: 10,
  },
  // In the boxed card (`boxed` above): past its horizontal inset, and past its 5.5pt top or bottom
  // padding where the toggle is the first or last row; the shell's overflow clips the corners.
  foldToggleBleed: {
    marginHorizontal: -(SINGLE_LINE_CARD.paddingX - ROW_PAD_X),
    paddingHorizontal: SINGLE_LINE_CARD.paddingX,
    borderRadius: 0,
  },
  foldToggleBleedTop: { marginTop: -5.5, paddingTop: 2 + 5.5 },
  foldToggleBleedBottom: { marginBottom: -5.5, paddingBottom: 2 + 5.5 },
  // Alone in the card it is the card's whole height inside its border.
  foldToggleAlone: { minHeight: SINGLE_LINE_CARD.height - 2 },
  foldSlot: { width: TILE, height: PROSE_LINE, alignItems: 'center', justifyContent: 'center' },
  foldLabel: { fontSize: 13.5, lineHeight: PROSE_LINE },
});
