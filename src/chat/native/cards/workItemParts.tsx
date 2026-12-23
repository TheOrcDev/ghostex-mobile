/**
 * What a needs-you work item offers, drawn once for both places the phone shows it (the dock on the
 * chat box, `WorkCards.tsx`, and the Work sheet's opened cards, `CoordinatorBoard.tsx`): its answers
 * as the dock's filled buttons, the recommended one starred, Reply after them (after a thin divider
 * on an opened row), and one menu of what every item repeats: Show in chat, Dismiss, Snooze with its
 * lengths, Copy reference and Reference in chat. Port of desktop `native_chat/work_actions.rs` and the dock row's ⋯ menu
 * (`work_cards.rs` `row_menu`); the rows' words and commands are the chat core's
 * (gx-chat-core `extras/work_cards/dock.rs` `dock` and `panel_actions`).
 *
 * CDXC:Coordinators 2026-11-11 DECISION:
 * User, of the desktop's opened row: "C. Answers and one menu" (only the answers stay buttons; Show
 * in chat, Dismiss, Snooze and Mention are one ⋯ menu), Reply after a divider, and "i dont like the
 * choices wrapping, please make them never wrap… should just show a dropdown". Then, of the phone:
 * "please please make sure we make the work items work the same way as it does on desktop". The
 * phone has no hover, so its ⋯ always shows, and its menu is a sheet on the dock and a list in place
 * on the Work sheet (iOS shows no sheet over a sheet); the answers that do not fit one line fold
 * into "Choose an answer", which opens them one per line under it.
 */

import { plural } from '../../../plural';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Clipboard from 'expo-clipboard';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { SidebarPalette } from '../../../theme/palette';
import { runSnoozeChoice } from '../../../components/common/dialog/pickSnoozeEnd';
import { Glyph, type GlyphName } from './icons';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { Sheet } from '../composer/Sheet';
import { askColor, tint } from './askCard';
import { PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { useChatInView } from '../transcript/context';
import {
  openQuestionReply,
  useDropWaitingReply,
  useQuestionReplyOwner,
  type ReplyOwner,
} from '../transcript/QuestionReply';
import { Markdown } from '../transcript/markdown/Markdown';
import { messageCommands } from '../transcript/markdown/runCommands';
import { replyDraftRow, SESSION_REPLY_ROW, useReplyDraft, type ReplyDraftScope } from './replyDrafts';

/** Every button's touch area: 8 above and below a 28-point button make Apple's 44. */
export const WORK_BUTTON_SLOP = { top: 8, bottom: 8, left: 3, right: 3 };

/** The button the answers fold into when they do not fit one line (desktop `CHOOSE_ANSWER`). */
/*
 * CDXC:Coordinators 2026-11-15 DECISION:
 * User, of an opened ask whose "Choose an answer" wrapped to two lines beside a "Repl / y": "This
 * looks broken at the bottom please say just Choices instead of choose an answer there". One short
 * word everywhere the answers fold (the dock, the Work sheet, an opened ask; desktop too).
 */
export const CHOOSE_ANSWER = 'Choices';

/**
 * A button's width, roughly as `WorkButton` draws it on one line: its label at 14 points grown by
 * the phone's text size (`fontScale`: Android's and iOS's larger text), its sides, and an icon or
 * mark. Generous, so an estimate never lets a row cut an answer.
 */
function buttonWidth(label: string, icon: boolean, mark: boolean, fontScale: number): number {
  return label.length * 8.6 * fontScale + 24 + (icon ? 20 : 0) + (mark ? 16 : 0);
}

/**
 * What a Live page's button says, here and on the page's card in the chat (`transcript/PageCard.tsx`).
 *
 * CDXC:Coordinators 2026-12-23 DECISION: User: "for live pages, we need to see "View live page" button please", then picked
 * the button for the waiting card, the Inbox bar and the page's card in the chat. It uses the words the Finished cards
 * already have. In the phone's Inbox bar it supersedes the icon alone (2026-11-19, `iconOnly`) for Live pages only.
 */
export const OPEN_PAGE_LABEL = 'Open Live page';

/** Each status's colour, the board's (`CoordinatorBoard.tsx` `GROUP_COLOR`, desktop `group_look`). */
export const STATUS_COLOR: Record<string, string> = {
  needs: SidebarPalette.ROW_QUESTION,
  blocked: SidebarPalette.ROW_APPROVAL,
  waiting: '#7fa1c4',
  moving: '#c68a06',
  finished: '#2fa865',
};

/** An item pill's sides and dot. */
const PILL_PAD = 7;
const PILL_DOT = 6;

type PillFit = 'full' | 'dots' | 'plus' | 'none';

/** The item pills' widths, each with the 6 gap after it: whole, dots only, one "+N" pill. */
function pillWidths(pills: JsonRecord[], fontScale: number): [number, number, number] {
  if (pills.length === 0) return [0, 0, 0];
  const gaps = 6 * pills.length;
  const full = pills.reduce(
    (sum, pill) => sum + PILL_PAD * 2 + PILL_DOT + 4 + str(pill, 'id').length * 7.6 * fontScale + 2,
    0,
  );
  const dots = (PILL_PAD * 2 + PILL_DOT + 2) * pills.length;
  const plus = PILL_PAD * 2 + `+${pills.length}`.length * 7.6 * fontScale + 2;
  return [full + gaps, dots + gaps, plus + 6];
}

function pillFit(widths: [number, number, number], room: number): PillFit {
  if (widths[0] <= room) return 'full';
  if (widths[1] <= room) return 'dots';
  // Past "+N" the pills step out of the line: the answers and Reply never give way to them.
  if (widths[2] <= room) return 'plus';
  return 'none';
}

/**
 * An opened row's item pills, leading its answers (gx-chat-core `item_pills`; desktop
 * `item_pill_elements`): a dot in the item's state colour (an item that waits on the answer in the
 * blocked red) and its short id. A tap opens the item in the Work sheet; a long press reads its
 * whole name and state, with Open. `dots` drops the ids, `plus` is one "+N" pill that lists them.
 *
 * CDXC:Coordinators 2026-11-12 DECISION:
 * User, of the line under an opened row's title: "has to be pills looking, and small, only show id
 * (hover to read which work item), and show dot color for each one before the id in the pill".
 */
function ItemPills({ pills, fit, dispatch }: { pills: JsonRecord[]; fit: PillFit; dispatch: (action: never) => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [reading, setReading] = useState<JsonRecord[] | null>(null);
  if (pills.length === 0) return null;
  const open = (pill: JsonRecord) => {
    const command = obj(pill.command);
    if (command !== null) dispatch(command as never);
  };
  return (
    <>
      {fit === 'none' ? null : fit === 'plus' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pills.map((pill) => str(pill, 'tip')).join(', ')}
          onPress={() => setReading(pills)}
          style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
        >
          <Text style={styles.pillText}>{`+${pills.length}`}</Text>
        </Pressable>
      ) : (
        pills.map((pill, index) => (
          <Pressable
            key={`pill:${index}`}
            accessibilityRole="button"
            accessibilityLabel={str(pill, 'tip')}
            accessibilityHint="Long-press to read it"
            hitSlop={4}
            onPress={() => open(pill)}
            onLongPress={() => setReading([pill])}
            style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
          >
            <View style={[styles.pillDot, { backgroundColor: STATUS_COLOR[str(pill, 'state')] ?? P.cardMuted }]} />
            {fit === 'full' ? <Text style={styles.pillText}>{str(pill, 'id')}</Text> : null}
          </Pressable>
        ))
      )}
      <Sheet visible={reading !== null} onClose={() => setReading(null)} title="Work items">
        <View>
          {(reading ?? []).map((pill, index) => (
            <Pressable
              key={`read:${index}`}
              accessibilityRole="button"
              onPress={() => {
                setReading(null);
                open(pill);
              }}
              style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
            >
              <View style={[styles.pillDot, { backgroundColor: STATUS_COLOR[str(pill, 'state')] ?? P.cardMuted }]} />
              <Text style={[styles.menuText, { flex: 1 }]} numberOfLines={2}>
                {str(pill, 'tip')}
              </Text>
              <Glyph name="external-link" size={15} color={P.cardMuted} />
            </Pressable>
          ))}
        </View>
      </Sheet>
    </>
  );
}

/** A square icon button's side (`WorkButton` `iconOnly`): a one-line button's height. */
const ICON_BUTTON = 30;
/** The glyph of a Needs you row's Details button for a question or form popup (desktop `DETAILS_ICON`). */
const DETAILS_GLYPH: GlyphName = 'message-question';
/** The glyph of a Needs you row's Open button for a Live page (desktop `PAGE_OPEN_ICON`). */
const PAGE_OPEN_GLYPH: GlyphName = 'external-link';
/** A Needs you row's Jump to context (desktop `CONTEXT_ICON`). */
const CONTEXT_GLYPH: GlyphName = 'message-share';

/** A Reply button's width as `WorkAnswerLine` measures it. */
function replyWidthOf(replied: string, fontScale: number): number {
  return buttonWidth(replyLabel(replied), true, false, fontScale);
}

/** A Reply's label: the words it sent, cut short so the button stays a button (desktop `reply_answer`). */
function replyLabel(replied: string): string {
  if (replied.length === 0) return 'Reply';
  return replied.length > 32 ? `${replied.slice(0, 31).trimEnd()}…` : replied;
}

/** Opens a work item's Reply sheet in `owner`'s chat, which keeps its draft for the chat (`replyDrafts.ts`). */
export function openWorkReply(reply: JsonRecord, owner: ReplyOwner | null, scope: ReplyDraftScope | null): void {
  const name = str(reply, 'name');
  const realName = str(reply, 'realName') || name;
  const to = str(reply, 'realTo') || str(reply, 'to');
  const pill =
    typeof reply.realPill === 'string' ? reply.realPill : typeof reply.pill === 'string' ? reply.pill : undefined;
  openQuestionReply(
    {
      form: typeof reply.form === 'string' ? reply.form : null,
      tag: str(reply, 'tag'),
      name,
      ...(realName.length > 0 ? { realName } : {}),
      ...(typeof reply.item === 'string' ? { item: reply.item, key: str(reply, 'key') } : {}),
      ...(typeof reply.questions === 'string' ? { questions: reply.questions, to } : {}),
      ...(typeof reply.page === 'string' && reply.page.length > 0 ? { page: reply.page } : {}),
      ...(obj(reply.send) !== null ? { send: obj(reply.send) ?? undefined, key: str(reply, 'key') } : {}),
      ...(pill !== undefined ? { pill } : {}),
      scope,
      arrow: true,
    },
    owner,
  );
}

/**
 * Whether a row's `dismissLabel` clears something that asks nothing (Seen on a page, Not needed on
 * a to-do, All seen on a group of pages), as against a question's Dismiss: it takes the check
 * (desktop native_chat/work_actions.rs `is_clear_label`).
 */
export function isClearLabel(label: string): boolean {
  return label === 'Seen' || label === 'Not needed' || label === 'All seen';
}

/**
 * An opened row's (and an opened Work sheet card's) space between its title with its work item
 * line, its description and its answers: the question card's (desktop question.rs, 12 from the
 * head to the text and from the text to the options; `OPENED_ROW_GAP` in work_cards.rs).
 *
 * CDXC:Coordinators 2026-11-12 DECISION:
 * User, of an opened row: "please add space between the title/description/choice buttons they're
 * too close together now".
 */
export const OPENED_ROW_GAP = 12;

/**
 * The part of an opened work row or card under its title line: it takes a tap itself, so a tap
 * there never shuts the row or card around it (only its title line does), while the links, chips
 * and buttons inside keep their own taps.
 *
 * CDXC:Coordinators 2026-11-12 DECISION:
 * User, of an opened row whose command he could not copy: "let's make collapsing require clicking
 * on the header of the card not the inner part please".
 */
export function TextArea({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={style} onStartShouldSetResponder={() => true}>
      {children}
    </View>
  );
}

/** A Markdown text as words to copy: a link becomes its label. */
function plainWords(markdown: string): string {
  return markdown.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
}

/**
 * A work ask's description in an opened row or card. A long press opens Copy text and, for a
 * command in it (an inline span the core marked, gx-chat-core `native_markdown::ask_markdown`),
 * what a reply's command offers in the transcript's long-press menu: Copy command and Paste in
 * terminal, or Run in terminal for a command block (`MessageActions.tsx`).
 */
export function WorkDescription({
  text,
  realText,
  color,
  title,
  dispatch,
}: {
  text: string;
  /** Real-text twin (e.g. `realBody` / `realDetailsBody`) while Broadcast mode masks `text`; never drawn. */
  realText?: string;
  color: string;
  title: string;
  dispatch: (action: never) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [open, setOpen] = useState(false);
  const commands = messageCommands(text);
  const copySource = realText !== undefined && realText.length > 0 ? realText : text;
  const items: { label: string; icon: GlyphName; run: () => void }[] = [
    { label: 'Copy text', icon: 'copy', run: () => void Clipboard.setStringAsync(plainWords(copySource)) },
  ];
  commands.forEach(({ command, label, inline }, index) => {
    // Show the drawn (masked) label in the menu (or its number when empty), never the real decoded command.
    const suffix = label.length > 0 ? (label.length > 32 ? `${label.slice(0, 31)}\u2026` : label) : `${index + 1}`;
    const named = commands.length > 1 ? ` ${suffix}` : '';
    if (inline) {
      items.push({ label: `Copy command${named}`, icon: 'copy', run: () => void Clipboard.setStringAsync(command) });
      items.push({
        label: `Paste in terminal${named}`,
        icon: 'terminal-2',
        run: () => dispatch({ type: 'pasteInTerminal', command } as never),
      });
    } else {
      items.push({
        label: `Run in terminal${named}`,
        icon: 'terminal-2',
        run: () => dispatch({ type: 'runInTerminal', command } as never),
      });
    }
  });
  return (
    <>
      <Pressable accessibilityHint="Long-press to copy" delayLongPress={350} onLongPress={() => setOpen(true)}>
        <Markdown text={text} realText={realText} color={color} breaks wrapCode selectable={false} />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        <View>
          {items.map((item, index) => (
            <Pressable
              key={`${item.label}:${index}`}
              accessibilityRole="button"
              onPress={() => {
                setOpen(false);
                item.run();
              }}
              style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
            >
              <Glyph name={item.icon} size={15} color={P.cardMuted} />
              <Text style={styles.menuText} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Sheet>
    </>
  );
}

/** An answer's short description (`--answer-detail`, the chat core's `description` on its button), "" for none. */
function answerDescription(answer: JsonRecord): string {
  return str(answer, 'description').trim();
}

/**
 * The small "i" at the right end of an answer button that has a description: a tap on it shows or
 * hides the description under the answers (the phone has no hover, and the Work sheet can show no
 * sheet over itself on iOS); it never picks the answer, which the rest of the button still does.
 *
 * CDXC:Coordinators 2026-12-12 DECISION:
 * User: "if agent wants to explain more an option it can show an i icon on the right side of that
 * button so it can put a description there which i can hover to read more". The desktop shows the
 * description in its tooltip on hover.
 * SEE-ALSO: apps/desktop/src/app/native_chat/work_actions.rs (`answer_info_icon`),
 * server/src/session_needs_you/answer_details.rs.
 */
function AnswerInfo({ label, open, onPress }: { label: string; open: boolean; onPress: () => void }) {
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`About ${label}`}
      accessibilityState={{ expanded: open }}
      hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
      onPress={onPress}
    >
      <Glyph name="info-circle" size={14} color={open ? P.foreground : P.cardMuted} />
    </Pressable>
  );
}

/** The recommended answer's star, the question forms' (`askCard.tsx`). */
function Star() {
  const P = useTranscriptTheme();
  return <Glyph name="star" size={10} color={tint(askColor(P.light), 0.75)} />;
}

/**
 * A work item's button: the tone card's neutral filled button (`ToneButton`, never the dark primary
 * fill on glass), but it grows to a second line instead of having a fixed height, so a long label
 * wraps and is never clipped.
 *
 * CDXC:Coordinators 2026-11-11 WHY:
 * User, of a docked ask on Ghostex 11.4.0 for Android whose first answer ("Release 11.4.1 once the
 * running fixes land") lost its second line to the 28-point button: "Bug with the q choices in work
 * items text cut off ... if we make choices show as dropdown like in desktop would be fixed".
 */
export function WorkButton({
  label,
  icon,
  trailing,
  disabled,
  onPress,
  accessibilityLabel,
  keep,
  iconOnly,
  hitSlop,
  hasDot,
}: {
  label: string;
  icon?: GlyphName;
  /** Only its icon, in a square at the buttons' height: the dock's Details and Reply (its label
   * is what a screen reader says). */
  iconOnly?: boolean;
  /** Isolated icon buttons can extend to the edges of a dedicated tap area. */
  hitSlop?: number;
  trailing?: ReactNode;
  disabled?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  /** Hold the label's whole width: the line was measured to fit it, so it never squeezes. */
  keep?: boolean;
  /** Small top-right dot when the inline Reply button has an unsent draft. */
  hasDot?: boolean;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled === true}
      hitSlop={hitSlop ?? WORK_BUTTON_SLOP}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        keep === true && styles.kept,
        iconOnly === true && styles.iconButton,
        { backgroundColor: pressed ? P.neutralFillPressed : P.neutralFill },
        disabled === true && styles.disabled,
      ]}
    >
      {icon !== undefined ? <Glyph name={icon} size={iconOnly === true ? 16 : 14} color={P.foreground} /> : null}
      {iconOnly === true ? null : (
        <Text style={[styles.buttonLabel, keep === true && styles.kept, { color: P.foreground }]}>{label}</Text>
      )}
      {iconOnly === true ? null : trailing}
      {hasDot === true ? (
        <View pointerEvents="none" style={[styles.draftDot, { backgroundColor: P.light ? P.foreground : '#ffffff' }]} />
      ) : null}
    </Pressable>
  );
}

/**
 * The answers of a folded ask, one a row, each whole: a long one wraps to more lines, never cut; the
 * recommended one keeps its star and the one given its check (desktop `answer_menu_rows`).
 */
function AnswerChoices({
  answers,
  disabled,
  onPick,
  onReply,
}: {
  answers: JsonRecord[];
  disabled: boolean;
  onPick: (command: JsonRecord) => void;
  /** Reply as the list's last row, when the line had no room for it beside Choose an answer. */
  onReply?: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <View>
      {answers.map((answer, index) => {
        const command = obj(answer.command);
        const picked = isTrue(answer, 'picked');
        const recommended = isTrue(answer, 'recommended');
        const off = disabled || command === null || isTrue(answer, 'locked');
        return (
          <Pressable
            key={`choice:${index}`}
            accessibilityRole="button"
            accessibilityLabel={`${str(answer, 'label')}${recommended ? ', Recommended' : ''}`}
            accessibilityState={{ disabled: off && !picked, selected: picked }}
            disabled={off}
            onPress={() => (command !== null ? onPick(command) : undefined)}
            style={({ pressed }) => [
              styles.choice,
              pressed && styles.menuRowPressed,
              off && !picked && styles.disabled,
            ]}
          >
            {picked ? <Glyph name="check" size={15} color={P.foreground} /> : null}
            {answerDescription(answer).length > 0 ? (
              <View style={styles.choiceWords}>
                <Text style={styles.choiceText}>{str(answer, 'label')}</Text>
                <Text style={[styles.choiceDescription, { color: P.cardMuted }]}>{answerDescription(answer)}</Text>
              </View>
            ) : (
              <Text style={styles.choiceText}>{str(answer, 'label')}</Text>
            )}
            {recommended ? <Star /> : null}
          </Pressable>
        );
      })}
      {onReply !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reply"
          disabled={disabled}
          onPress={onReply}
          style={({ pressed }) => [styles.choice, pressed && styles.menuRowPressed, disabled && styles.disabled]}
        >
          <Glyph name="arrow-back-up" size={15} color={P.foreground} />
          <Text style={styles.choiceText}>Reply</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * A folded set of answers opened in place, in the Choices box the Work sheet's opened ask draws
 * (`chooser="inline"`): one a row, each label whole, wrapping rather than cut. The notice card's
 * action menu opens its rows in it too (`NoticeCard.tsx`).
 */
export function InlineChoices({
  answers,
  disabled,
  onPick,
}: {
  answers: JsonRecord[];
  disabled: boolean;
  onPick: (command: JsonRecord) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.choicesBox}>
      <AnswerChoices answers={answers} disabled={disabled} onPick={onPick} />
    </View>
  );
}

/**
 * A pick-several ask's answers (`item ask --multiple`), one a row with a box each, the recommended
 * ones starred, and Send at the foot with how many are ticked ("Send 2"). A row only ticks; nothing
 * is sent until Send (desktop `pick_menu_rows`).
 *
 * CDXC:Coordinators 2026-11-25 DECISION:
 * User, picking variant C "Checkboxes in the Choices menu" (question-style-page Q4933): "has to be
 * inside choices". The card keeps its one Choices button ("Choices: 2" once some are ticked), and
 * the boxes and Send live in its sheet. No summary of the picks shows above Send.
 */
function PickChoices({
  answers,
  ticked,
  disabled,
  onToggle,
  onSend,
}: {
  answers: JsonRecord[];
  ticked: string[];
  disabled: boolean;
  onToggle: (label: string) => void;
  onSend: () => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const count = answers.filter((answer) => ticked.includes(str(answer, 'label'))).length;
  const sendLabel = count > 0 ? `Send ${count}` : 'Send';
  return (
    <View>
      {answers.map((answer, index) => {
        const label = str(answer, 'label');
        const on = ticked.includes(label);
        const recommended = isTrue(answer, 'recommended');
        return (
          <Pressable
            key={`pick:${index}`}
            accessibilityRole="checkbox"
            accessibilityLabel={`${label}${recommended ? ', Recommended' : ''}`}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => onToggle(label)}
            style={({ pressed }) => [styles.choice, pressed && styles.menuRowPressed, disabled && styles.disabled]}
          >
            <View
              style={[
                styles.pickBox,
                { borderColor: on ? P.foreground : P.ink(0.45) },
                on && { backgroundColor: P.foreground },
              ]}
            >
              {on ? <Glyph name="check" size={13} color={P.background} /> : null}
            </View>
            <Text style={styles.choiceText}>{label}</Text>
            {recommended ? <Star /> : null}
          </Pressable>
        );
      })}
      <View style={[styles.pickFoot, { borderTopColor: P.ink(0.1) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={sendLabel}
          accessibilityState={{ disabled: disabled || count === 0 }}
          disabled={disabled || count === 0}
          hitSlop={WORK_BUTTON_SLOP}
          onPress={onSend}
          style={({ pressed }) => [
            styles.pickSend,
            { backgroundColor: P.foreground },
            pressed && { opacity: 0.85 },
            (disabled || count === 0) && styles.disabled,
          ]}
        >
          <Text style={[styles.pickSendText, { color: P.background }]}>{sendLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * An item's answers and its Reply on one line, never wrapped: when they do not all fit the line,
 * the answers fold into "Choose an answer" (desktop `answers_dropdown`), which opens them one a
 * row, each whole: a sheet on the dock, a list in place on the Work sheet (`chooser`), as iOS shows
 * no sheet over a sheet. Once one is given, only that one stays when they do not fit. A row with no
 * answers shows what it asks for in their place: Open for a page or form (`open`), else Reply.
 * `divider`: an opened row, whose Reply stands apart after a thin line. Every button grows to more
 * lines rather than cut its words (`WorkButton`).
 */
export function WorkAnswerLine({
  answers,
  reply,
  replied,
  open,
  busy,
  divider,
  room,
  scope,
  dispatch,
  before,
  afterSheet,
  question = '',
  chooser = 'sheet',
  initialChoosing = false,
  pills = [],
  logos,
  logosWidth = 0,
  leading,
  leadingBeside = false,
  openLabel = 'Open',
  isPage = false,
  details = null,
  iconOnly = false,
  replyIconOnly = false,
  context = null,
  fit = false,
}: {
  answers: JsonRecord[];
  reply: JsonRecord | null;
  replied: string;
  open?: JsonRecord | null;
  busy: boolean;
  divider: boolean;
  /** The line's width in points; the screen's width less `room` when negative. */
  room: number;
  scope: ReplyDraftScope | null;
  dispatch: (action: never) => void;
  /** Runs before a Reply or an answer goes (the Work sheet closes for the Reply sheet). */
  before?: (kind: 'reply' | 'answer') => void;
  /**
   * The sheet this line stands in, which closes for the Reply (`before`): it is handed the Reply's opening to run once
   * it has gone, as iOS cannot present the Reply sheet over a sheet still closing (`ChatPills.tsx` `openAfterDismiss`).
   */
  afterSheet?: (open: () => void) => void;
  /** The ask, over the answers in the Choose an answer sheet. */
  question?: string;
  chooser?: 'sheet' | 'inline';
  /** The folded answers start open (the Work sheet's closed card asked for them). */
  initialChoosing?: boolean;
  /** An opened row's item pills, before its answers (`ItemPills`). */
  pills?: JsonRecord[];
  /** An opened row's threads as their logos, after the item pills at the line's left, and their width. */
  logos?: ReactNode;
  logosWidth?: number;
  /** Quiet content anchored at the left end of the action row (such as the card's age in the Work sheet), or a
   * button before the answers that the fold counts (Autopilot's "Leave it", `AutopilotLine`). */
  leading?: ReactNode;
  /** The leading content stands just before the buttons at the line's right instead (a snoozed row's "back in 2d"). */
  leadingBeside?: boolean;
  /** What a form's or page's button says: Answer while it asks something (gx-chat-core `openLabel`). */
  openLabel?: string;
  /** Whether this row opens a Live page (external-link icon) rather than a question/form popup (message-question icon). */
  isPage?: boolean;
  /** A closed row whose question has details: Details (which shows them, with the answers under
   * them) and Reply in the answers' place (gx-chat-core `details_fields`). */
  details?: (() => void) | null;
  /** The dock's closed row: Details (for anything that opens something) and Reply as icon
   * buttons; answers keep their words.
   *
   * CDXC:Coordinators 2026-11-19 DECISION: the user, of the dock rows' "Open" and "Reply": "They
   * should be just icon buttons. Same for details ... Let's just unify the icon details for all of
   * them" (desktop `dock_row_icon_action`). */
  iconOnly?: boolean;
  /** Reply alone as an icon button (the opened card; desktop dock_ask_modal.rs, user: "let's make
   * the reply button an icon button with tooltip instead of the word Reply to save space"). */
  replyIconOnly?: boolean;
  /** Jump to context, just before Reply so Reply is always the rightmost button: what opens the
   * chat that asked when that is another chat, today a thread's to-do (gx-chat-core
   * `work_cards::context_of`; desktop `dock_context_icon`). A computer that sends none draws no
   * button. */
  context?: JsonRecord | null;
  /**
   * As wide as its buttons instead of its whole line, folding against `room` alone: the line shares its row with
   * other content (Autopilot's words, `AutopilotLine`), so its own width says nothing about the room it has.
   */
  fit?: boolean;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const { width, fontScale } = useWindowDimensions();
  const [choosing, setChoosing] = useState(initialChoosing);
  // A pick-several ask's boxes ticked so far (`PickChoices`), sent together by its Send.
  const [ticked, setTicked] = useState<string[]>([]);
  // The answer whose description shows under the line, by its label (`AnswerInfo`).
  const [info, setInfo] = useState<string | null>(null);
  // The line's own width and each button's whole width, measured (`measured`), so the fold holds at
  // any width the window gets (split screen, a folded or unfolded foldable, a small phone) rather
  // than trusting the screen's width and a guess at the letters'.
  const [lineWidth, setLineWidth] = useState(0);
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const measure = useCallback(
    (key: string) => (event: LayoutChangeEvent) => {
      const next = Math.ceil(event.nativeEvent.layout.width);
      setMeasured((was) => (was[key] === next ? was : { ...was, [key]: next }));
    },
    [],
  );
  const onLine = useCallback((event: LayoutChangeEvent) => {
    const next = Math.floor(event.nativeEvent.layout.width);
    setLineWidth((was) => (was === next ? was : next));
  }, []);
  const row = reply !== null ? replyDraftRow(reply as never) : null;
  // A Reply opens in the chat this line is drawn in.
  const owner = useQuestionReplyOwner();
  /*
   * A Reply picked in the Choices sheet opens once that sheet has gone on iOS, which cannot present the Reply sheet
   * over one still closing (the Details and Work sheets' way, `afterSheet`); Android opens it at once. A sheet this
   * line stands in (`afterSheet`) takes it instead: when it goes, the Choices sheet in it has gone too. A Reply still
   * waiting when the chat goes out of sight, or changes where it goes (`useDropWaitingReply`), is dropped.
   */
  const replyAfterChoices = useRef<(() => void) | null>(null);
  const inView = useChatInView();
  useEffect(() => {
    if (!inView) replyAfterChoices.current = null;
  }, [inView]);
  useDropWaitingReply(replyAfterChoices);
  const choicesDismissed = () => {
    const open = replyAfterChoices.current;
    replyAfterChoices.current = null;
    open?.();
  };
  const openReply = (target: JsonRecord, fromChoicesSheet = false) => {
    before?.('reply');
    const open = () => openWorkReply(target, owner, scope);
    if (afterSheet !== undefined) afterSheet(open);
    else if (fromChoicesSheet && Platform.OS === 'ios') replyAfterChoices.current = open;
    else open();
  };
  const replyDraftText = useReplyDraft(scope, row !== null ? SESSION_REPLY_ROW : null);
  const given = answers.some((answer) => isTrue(answer, 'picked'));
  const locked = given || answers.some((answer) => isTrue(answer, 'locked'));
  const lineRoom = lineWidth > 0 && !fit ? lineWidth : room > 0 ? room : width + room;
  const replyIcon = iconOnly || replyIconOnly;
  const replyButton =
    reply !== null ? (
      <WorkButton
        key="reply"
        keep={replied.length === 0}
        iconOnly={replyIcon}
        hasDot={!replyIcon && replied.length === 0 && !locked && replyDraftText.trim().length > 0}
        accessibilityLabel={replyIcon && replied.length > 0 ? `Replied: ${replied}` : undefined}
        label={replyLabel(replied)}
        icon={replied.length > 0 ? 'check' : 'arrow-back-up'}
        disabled={(busy || locked) && replied.length === 0}
        onPress={() => {
          if (replied.length > 0) return;
          openReply(reply);
        }}
      />
    ) : null;
  const contextButton =
    context != null ? (
      <WorkButton
        key="context"
        keep
        iconOnly
        label="Jump to context"
        icon={CONTEXT_GLYPH}
        onPress={() => {
          // Into the chat: the Work sheet closes as it does for a Reply.
          before?.('reply');
          dispatch(context as never);
        }}
      />
    ) : null;
  // Keep answer buttons visible on the folded row and put Details beside them in the same filled
  // style and size as Reply (icon button when `iconOnly` is set).
  const detailsButton =
    details != null ? (
      <WorkButton key="details" keep iconOnly={replyIcon} label="Details" icon={DETAILS_GLYPH} onPress={details} />
    ) : null;
  const detailsWidth =
    detailsButton !== null
      ? (measured.details ?? (replyIcon ? ICON_BUTTON : buttonWidth('Details', true, false, fontScale))) + 6
      : 0;
  const contextWidth = detailsWidth + (contextButton !== null ? ICON_BUTTON + 6 : 0);
  const hasLead = pills.length > 0 || logos != null;
  const leadingWidth = leading != null ? (measured.leading ?? 30) + 6 : 0;
  const leadingNode =
    leading != null ? (
      <View
        style={[styles.leading, leadingBeside ? !hasLead && styles.pushStart : !hasLead && !fit && styles.pushEnd]}
        onLayout={measure('leading')}
      >
        {leading}
      </View>
    ) : null;
  // A fitted line's leading button ("Leave it") stands beside the answers, after the pills and logos; the quiet
  // content of a whole line (the Work sheet's age) keeps the left end.
  const leadingStart = fit || leadingBeside ? null : leadingNode;
  const leadingEnd = fit || leadingBeside ? leadingNode : null;
  const pillRoom = pillWidths(pills, fontScale);
  if (answers.length === 0) {
    // A form or page offers Reply after its Open (gx-chat-core `questionsReply`).
    const alone =
      (open != null
        ? (iconOnly && !isPage
            ? ICON_BUTTON
            : buttonWidth(isPage ? OPEN_PAGE_LABEL : openLabel, true, false, fontScale)) +
          (replyButton !== null ? 6 + (replyIcon ? ICON_BUTTON : replyWidthOf(replied, fontScale)) : 0)
        : replyIcon
          ? ICON_BUTTON
          : replyWidthOf(replied, fontScale)) + contextWidth;
    const lead = (
      <>
        {leadingStart}
        {hasLead ? (
          <View style={[styles.lead, styles.pushEnd]}>
            <ItemPills
              pills={pills}
              fit={pillFit(pillRoom, lineRoom - alone - logosWidth - leadingWidth)}
              dispatch={dispatch}
            />
            {logos}
          </View>
        ) : null}
        {leadingEnd}
      </>
    );
    if (open != null) {
      const openGlyph = isPage === true ? PAGE_OPEN_GLYPH : DETAILS_GLYPH;
      return (
        <View style={styles.line}>
          {lead}
          {iconOnly && isPage !== true ? (
            <WorkButton keep iconOnly label="Details" icon={openGlyph} onPress={() => dispatch(open as never)} />
          ) : (
            <WorkButton
              keep
              label={isPage === true ? OPEN_PAGE_LABEL : openLabel}
              icon={openGlyph}
              onPress={() => dispatch(open as never)}
            />
          )}
          {contextButton}
          {replyButton}
        </View>
      );
    }
    return detailsButton !== null ||
      replyButton !== null ||
      contextButton !== null ||
      hasLead ||
      leadingNode !== null ? (
      <View style={styles.line}>
        {lead}
        {detailsButton}
        {contextButton}
        {replyButton}
      </View>
    ) : null;
  }
  const answer = (command: JsonRecord) => {
    if (busy || locked) return;
    setChoosing(false);
    before?.('answer');
    dispatch(command as never);
  };
  const answerButton = (choice: JsonRecord, index: number, keep: boolean) => {
    const picked = isTrue(choice, 'picked');
    const recommended = isTrue(choice, 'recommended');
    const command = obj(choice.command);
    /*
     * CDXC:Coordinators 2026-12-08 DECISION:
     * User, of a ping whose picked answer filled its button over three lines: "show check mark icon
     * instead of the whole text of my answer inside the actual button which wraps (looks ugly)". The
     * answer picked here is a square check alone; a screen reader says its words.
     * SEE-ALSO: apps/desktop/src/app/native_chat/work_actions.rs (`picked_tooltip`).
     */
    if (picked) {
      return (
        <WorkButton
          key={`answer:${index}`}
          keep={keep}
          iconOnly
          label={str(choice, 'label')}
          icon="check"
          accessibilityLabel={`Answered: ${str(choice, 'label')}`}
          onPress={() => undefined}
        />
      );
    }
    const description = answerDescription(choice);
    const label = str(choice, 'label');
    const trailing =
      recommended || description.length > 0 ? (
        <>
          {recommended ? <Star /> : null}
          {description.length > 0 ? (
            <AnswerInfo
              label={label}
              open={info === label}
              onPress={() => setInfo((was) => (was === label ? null : label))}
            />
          ) : null}
        </>
      ) : undefined;
    return (
      <WorkButton
        key={`answer:${index}`}
        keep={keep}
        label={label}
        trailing={trailing}
        accessibilityLabel={recommended ? `${str(choice, 'label')}, Recommended` : undefined}
        disabled={(busy || locked) && !picked}
        onPress={() => (command !== null ? answer(command) : undefined)}
      />
    );
  };
  // A pick-several ask (`item ask --multiple`) always folds into Choices, whose sheet holds a box per
  // answer and Send; the button says how many are ticked, or were sent.
  const multiple = answers.some((choice) => isTrue(choice, 'multiple'));
  const sentPicks = answers.filter((choice) => isTrue(choice, 'picked')).length;
  const pickCount = given ? sentPicks : answers.filter((choice) => ticked.includes(str(choice, 'label'))).length;
  const chooseLabel = multiple && pickCount > 0 ? `${CHOOSE_ANSWER}: ${pickCount}` : CHOOSE_ANSWER;
  const togglePick = (label: string) =>
    setTicked((was) => (was.includes(label) ? was.filter((one) => one !== label) : [...was, label]));
  const sendPicks = () => {
    const first = answers.find((choice) => isTrue(choice, 'multiple') && obj(choice.command) !== null);
    const command = first !== undefined ? obj(first.command) : null;
    // In the order the sheet shows them, which is how the coordinator reads them.
    const picks = answers.map((choice) => str(choice, 'label')).filter((label) => ticked.includes(label));
    if (command === null || picks.length === 0 || busy || locked) return;
    setChoosing(false);
    before?.('answer');
    dispatch({ ...command, picks } as never);
    setTicked([]);
  };
  const answerKey = (choice: JsonRecord) =>
    `answer:${str(choice, 'label')}:${isTrue(choice, 'picked')}:${isTrue(choice, 'recommended')}`;
  const replyKey = `reply:${replyLabel(replied)}`;
  const widths = answers.map(
    (choice) =>
      measured[answerKey(choice)] ??
      (isTrue(choice, 'picked')
        ? ICON_BUTTON
        : buttonWidth(str(choice, 'label'), false, isTrue(choice, 'recommended'), fontScale) +
          (answerDescription(choice).length > 0 ? 20 : 0)),
  );
  const replyAlone =
    reply !== null ? (measured[replyKey] ?? (replyIcon ? ICON_BUTTON : replyWidthOf(replied, fontScale))) : 0;
  const replyWidth = (reply !== null ? replyAlone + 6 + (divider ? 13 : 0) : 0) + contextWidth;
  const chooseWidth = measured.choose ?? buttonWidth(chooseLabel, true, false, fontScale);
  const answersWidth = widths.reduce((sum, value) => sum + value, 0) + 6 * Math.max(0, widths.length - 1);
  // The item pills lead: the answers fold first, then the pills drop their ids, then they are one "+N".
  const fits = answersWidth + replyWidth + pillRoom[0] + logosWidth + leadingWidth <= lineRoom;
  /*
   * CDXC:Coordinators 2026-11-15 WHY:
   * User, on an Android foldable in split screen, of a docked ask whose chips broke inside their
   * words ("Y / es", "fix / them", "Re / ply"): "The choice options in the left side are being
   * wrapped weird please show a dropdown button in this case." The fold was decided from the screen's
   * width and a letter-count guess, which split screen and a large text size both outran, and the
   * buttons shrank below their words. Now the line and every button are measured, a shown answer
   * keeps its whole width, and any two or more answers that do not fit fold into Choose an answer;
   * Reply joins the list too when the line has no room for it beside the dropdown.
   */
  const fold = multiple || (!given && !fits && answers.length > 1);
  const shown = fits || !given ? answers : answers.filter((choice) => isTrue(choice, 'picked'));
  const replyInList =
    !multiple && fold && reply !== null && replied.length === 0 && chooseWidth + replyWidth + leadingWidth > lineRoom;
  const replyFromList =
    replyInList && reply !== null
      ? () => {
          if (busy || locked) return;
          setChoosing(false);
          openReply(reply, chooser === 'sheet');
        }
      : undefined;
  const list = multiple ? (
    <PickChoices
      answers={answers.filter((choice) => isTrue(choice, 'multiple'))}
      ticked={ticked}
      disabled={busy || locked}
      onToggle={togglePick}
      onSend={sendPicks}
    />
  ) : (
    <AnswerChoices answers={answers} disabled={busy || locked} onPick={answer} onReply={replyFromList} />
  );
  const used = fold
    ? chooseWidth + (replyInList ? 0 : replyWidth)
    : (fits ? answersWidth : shown.reduce((sum, choice) => sum + widths[answers.indexOf(choice)]!, 0)) + replyWidth;
  return (
    <View style={fit ? styles.columnFit : styles.column} onLayout={onLine}>
      {/* Every button at its whole width, unseen, to measure the line by (`measured`). */}
      <View
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {answers.map((choice, index) => (
          <View key={`m:${index}`} style={styles.measureItem} onLayout={measure(answerKey(choice))}>
            {answerButton(choice, index, true)}
          </View>
        ))}
        {replyButton !== null ? (
          <View style={styles.measureItem} onLayout={measure(replyKey)}>
            {replyButton}
          </View>
        ) : null}
        {detailsButton !== null ? (
          <View style={styles.measureItem} onLayout={measure('details')}>
            {detailsButton}
          </View>
        ) : null}
        <View style={styles.measureItem} onLayout={measure('choose')}>
          <WorkButton keep label={chooseLabel} icon="chevron-down" onPress={() => undefined} />
        </View>
      </View>
      <View style={styles.line}>
        {leadingStart}
        {/* The pills and logos give way (clipped, then left out) before a button ever shrinks. */}
        {hasLead ? (
          <View style={[styles.lead, styles.pushEnd]}>
            <ItemPills
              pills={pills}
              fit={pillFit(pillRoom, lineRoom - used - logosWidth - leadingWidth)}
              dispatch={dispatch}
            />
            {logos}
          </View>
        ) : null}
        {leadingEnd}
        {fold ? (
          <WorkButton
            keep
            label={chooseLabel}
            icon={chooser === 'inline' && choosing ? 'chevron-up' : 'chevron-down'}
            accessibilityLabel={`${chooseLabel}, ${plural(answers.length, 'answer', 'answers')}`}
            disabled={busy || (multiple && given)}
            onPress={() => setChoosing((was) => !was)}
          />
        ) : (
          shown.map((choice) => answerButton(choice, answers.indexOf(choice), fits))
        )}
        {detailsButton}
        {contextButton}
        {replyButton !== null && divider && !replyInList ? <View style={styles.divider} /> : null}
        {replyInList ? null : replyButton}
      </View>
      {!fold && info !== null
        ? shown
            .filter((choice) => str(choice, 'label') === info && answerDescription(choice).length > 0)
            .map((choice) => (
              <Text key={`info:${info}`} style={[styles.answerInfo, { color: P.cardMuted }]}>
                <Text style={{ color: P.foreground }}>{info}: </Text>
                {answerDescription(choice)}
              </Text>
            ))
        : null}
      {fold && chooser === 'inline' && choosing ? <View style={styles.choicesBox}>{list}</View> : null}
      {fold && chooser === 'sheet' ? (
        <Sheet
          visible={choosing}
          onClose={() => setChoosing(false)}
          onDismissed={choicesDismissed}
          title={CHOOSE_ANSWER}
        >
          {question.length > 0 ? <Text style={[styles.choiceQuestion, { color: P.cardMuted }]}>{question}</Text> : null}
          {list}
        </Sheet>
      ) : null}
    </View>
  );
}

/** One row of an item's menu. */
export type WorkMenuRow = {
  label: string;
  icon: GlyphName;
  command?: JsonRecord;
  /** Target for the chat's ReplySheet (Ask for changes… on a Live page row). */
  replyTarget?: JsonRecord;
  snooze?: JsonRecord[];
  /** Words a pick copies to the clipboard (Copy as Markdown). */
  copy?: string;
  destructive?: boolean;
  /** A quiet line under the label saying what the pick does (the Inbox header's Clear Inbox). */
  hint?: string;
};

/** "Answers: A, B (recommended: A)" for a question's choices, "" for none. */
function answersLine(choices: JsonRecord[]): string {
  const labelOf = (choice: JsonRecord) => str(choice, 'realLabel') || str(choice, 'label');
  const labels = choices.map(labelOf).filter((label) => label.length > 0);
  if (labels.length === 0) return '';
  const recommended = choices.filter((choice) => isTrue(choice, 'recommended')).map(labelOf);
  return `Answers: ${labels.join(', ')}${recommended.length > 0 ? ` (recommended: ${recommended.join(', ')})` : ''}`;
}

/**
 * What a dock row's Copy as Markdown copies, "" for a row that has none (desktop `row_markdown`,
 * native_chat/work_cards.rs): a work item ask's or a one-click question's title as a heading, its
 * detail and its answers line; a form's title and each question it still asks (`forms` is the
 * document's `questionForms`, the waiting tags `reply.tag`), each with its detail and answers; a
 * page's title (a link to it when its mention carries one) and the tags it still asks.
 *
 * CDXC:Coordinators 2026-11-13 DECISION:
 * User: a work item ask in the dock needs "Copy as Markdown" in its menu, copying its title and full
 * detail as Markdown plus its answers; form and page rows copy their title and each open question.
 */
export function rowMarkdown(row: JsonRecord, forms: { [id: string]: unknown } | undefined): string {
  const join = (parts: string[]) =>
    parts
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .join('\n\n');
  const records = (value: unknown) =>
    arr(value)
      .map(obj)
      .filter((entry): entry is JsonRecord => entry !== null);
  const title = (str(row, 'realTitle') || str(row, 'title')).trim();
  const reply = obj(row.reply);
  const tags = reply !== null ? str(reply, 'tag') : '';
  const kind = str(row, 'kind');
  if (kind === 'ask' || kind === 'question') {
    return join([`## ${title}`, str(row, 'realBody') || str(row, 'body'), answersLine(records(row.buttons))]);
  }
  if (kind !== 'form') return '';
  if (isTrue(row, 'page')) {
    // Its `titleLink` is `[Name](url) (Q12 to Q14)` (gx-chat-core `questions_mention`), or the name in
    // quotes when the page has no address: the heading is the link, else the title.
    const mention = str(row, 'realTitleLink') || str(row, 'titleLink');
    const link = (tags.length > 0 ? mention.replace(/ \([^()]*\)$/u, '') : mention).trimEnd();
    const heading = link.startsWith('[') && link.endsWith(')') ? link : title;
    return join([`## ${heading}`, tags.length > 0 ? `Open questions: ${tags}` : '']);
  }
  const form = obj(forms?.[reply !== null ? str(reply, 'questions') : '']);
  const waiting = tags.split(/\s+/).filter((tag) => tag.length > 0);
  const parts = [`## ${title}`];
  for (const question of records(form?.questions)) {
    const tag = str(question, 'tag');
    if (waiting.length > 0 && !waiting.includes(tag)) continue;
    const name = (str(question, 'realTitle') || str(question, 'title')).trim();
    parts.push(
      join([
        `### ${tag.length > 0 ? `${tag} ${name}` : name}`,
        str(question, 'realDetail') || str(question, 'detail'),
        answersLine(records(question.choices)),
      ]),
    );
  }
  return join(parts);
}

/**
 * An item's menu rows from its actions (desktop `row_menu`): Show in chat, Mark as unread (a Recent
 * row's), Mark answered, Dismiss (or Mark as read), Snooze with its
 * lengths, Copy as Markdown when `markdown` has words (`rowMarkdown`), then Copy reference, which
 * copies the row's `reference` (its `mention` when an older computer sends none), and Reference in
 * chat, which puts the row's `mention` (the item, form or page) in the chat box (gx-chat-core
 * `transcript/item_references.rs`, CDXC:SessionChat 2026-11-25 there).
 */
export function workMenuRows(
  actions: JsonRecord | null,
  mention: string,
  composerText: string,
  markdown = '',
  reference = '',
): WorkMenuRow[] {
  if (actions === null) return [];
  const rows: WorkMenuRow[] = [];
  // A snoozed row's Unsnooze (gx-chat-core `dock_with`'s `snoozed`): back under Needs you now.
  const unsnooze = obj(actions.unsnooze);
  if (unsnooze !== null) rows.push({ label: 'Unsnooze', icon: 'alarm-off', command: unsnooze });
  // A Needs you to-do's command (gx-chat-core `extras::needs_you`), as its chip copies it.
  // While Broadcast mode masks `command`, the real text rides beside it in `copyCommand`.
  const command = (str(actions, 'copyCommand') || str(actions, 'command')).trim();
  if (command.length > 0) rows.push({ label: 'Copy command', icon: 'copy', copy: command });
  // CDXC:SessionChat 2026-11-27 DECISION: User, of a to-do's command chip that offered only Copy:
  // "when i hover on this i dont see the button i can click to put it in terminal pls fix". The
  // desktop shows Paste in terminal beside the chip on hover (`dock_command_chip`); the phone has no
  // hover, so it sits here beside Copy command, the transcript's own Paste in terminal: typed into a
  // terminal on the computer with Enter left to the user, never run (`ghostex run-in-terminal
  // --paste`). One line only, as Paste takes; a `! ` before it is for the agent.
  const pasted = command.startsWith('!') && command.slice(1).trim().length > 0 ? command.slice(1).trim() : command;
  if (pasted.length > 0 && !/[\u0000-\u001f\u007f]/.test(pasted)) {
    rows.push({
      label: 'Paste in terminal',
      icon: 'terminal-2',
      command: { type: 'pasteInTerminal', command: pasted },
    });
  }
  const show = obj(actions.showInChat);
  if (show !== null) rows.push({ label: 'Show in chat', icon: 'message-share', command: show });
  // A Recent row's Mark as unread: back where it came from, unread (gx-chat-core
  // extras/recent_answers.rs, CDXC:Coordinators 2026-12-08 DECISION there).
  const markUnread = obj(actions.markUnread);
  if (markUnread !== null) rows.push({ label: 'Mark as unread', icon: 'circle-dot', command: markUnread });
  // Mark answered, beside Dismiss: one answered in the chat box closes by hand (gx-chat-core
  // `questions::later::mark_answered`, CDXC:Coordinators 2026-11-16 DECISION).
  const markAnswered = obj(actions.markAnswered);
  if (markAnswered !== null) rows.push({ label: 'Mark answered', icon: 'circle-check', command: markAnswered });
  const dismiss = obj(actions.dismiss);
  // Dismiss on a question, or on a row that asks nothing what clears it: Seen on a page that only
  // waits to be seen, Not needed on a to-do with only Done, All seen on a group of pages
  // (gx-chat-core's `dismissLabel`, CDXC:Coordinators 2026-11-25 Q4918). None sends the agent
  // anything; gxserver tells it with its next message (server/src/session_chat_dismissed.rs).
  if (dismiss !== null) {
    const label = str(actions, 'dismissLabel') || 'Dismiss';
    rows.push({ label, icon: isClearLabel(label) ? 'check' : 'x', command: dismiss });
  }
  const snooze = arr(actions.snooze)
    .map(obj)
    .filter((choice): choice is JsonRecord => choice !== null);
  if (snooze.length > 0) rows.push({ label: 'Snooze', icon: 'moon', snooze });
  const askForChanges = obj(actions.askForChanges);
  if (askForChanges !== null) {
    rows.push({ label: 'Ask for changes\u2026', icon: 'edit', replyTarget: askForChanges });
  }
  const withdraw = obj(actions.withdraw);
  if (withdraw !== null) {
    rows.push({ label: 'Withdraw page', icon: 'file-minus', command: withdraw });
  }
  if (markdown.length > 0) rows.push({ label: 'Copy as Markdown', icon: 'markdown', copy: markdown });
  const copied = reference.length > 0 ? reference : mention;
  if (copied.length > 0) rows.push({ label: 'Copy reference', icon: 'hash', copy: copied });
  if (mention.length > 0) {
    rows.push({
      label: 'Reference in chat',
      icon: 'quote',
      command: { type: 'insertBoardReference', reference: mention, text: composerText },
    });
  }
  return rows;
}

/** What a screen reader says for one of Snooze's rows. */
export function snoozeChoiceSpoken(choice: JsonRecord): string {
  const label = str(choice, 'label');
  if (choice.custom === true) return 'Snooze until a time you pick';
  return choice.indefinite === true ? 'Snooze until you bring it back' : `Snooze for ${label}`;
}

/** The line above Custom… in a list of Snooze's lengths. */
export function SnoozeLine() {
  const styles = useStyles();
  return <View style={styles.snoozeLine} />;
}

/**
 * An item's menu as a list: its rows, and Snooze opening its lengths in place with a back row, as
 * the desktop's dropdown opens its submenu. `onPick` runs a row's command.
 */
export function WorkMenuList({
  rows,
  onPick,
  onReplyTarget,
  onCopied,
  header,
}: {
  rows: WorkMenuRow[];
  onPick: (command: JsonRecord) => void;
  /** Opens the chat's ReplySheet for a row carrying `replyTarget` (Ask for changes…). */
  onReplyTarget?: (target: JsonRecord) => void;
  /** After a row that copies (`copy`) put its words on the clipboard: the sheet closes. */
  onCopied?: () => void;
  header?: ReactNode;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [snoozing, setSnoozing] = useState<JsonRecord[] | null>(null);
  if (snoozing !== null) {
    return (
      <View>
        <Pressable accessibilityRole="button" onPress={() => setSnoozing(null)} style={styles.menuRow}>
          <Glyph name="chevron-left" size={15} color={P.cardMuted} />
          <Text style={[styles.menuText, { color: P.cardMuted }]}>Snooze for</Text>
        </Pressable>
        {snoozing.map((choice, index) =>
          choice.separator === true ? (
            <SnoozeLine key="line" />
          ) : (
            <Pressable
              key={`snooze:${index}`}
              accessibilityRole="button"
              accessibilityLabel={snoozeChoiceSpoken(choice)}
              onPress={() =>
                runSnoozeChoice<JsonRecord>(choice, (command) => {
                  setSnoozing(null);
                  onPick(command);
                })
              }
              style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
            >
              <Glyph name="moon" size={15} color={P.cardMuted} />
              <Text style={styles.menuText}>{str(choice, 'label')}</Text>
            </Pressable>
          ),
        )}
      </View>
    );
  }
  return (
    <View>
      {header}
      {rows.map((row) => (
        <Pressable
          key={row.label}
          accessibilityRole="button"
          onPress={() => {
            if (row.snooze !== undefined) setSnoozing(row.snooze);
            else if (row.replyTarget !== undefined) onReplyTarget?.(row.replyTarget);
            else if (row.copy !== undefined) {
              void Clipboard.setStringAsync(row.copy);
              onCopied?.();
            } else if (row.command) onPick(row.command);
          }}
          style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
        >
          <Glyph name={row.icon} size={15} color={P.cardMuted} />
          {row.hint !== undefined && row.hint.length > 0 ? (
            <View style={[styles.flex, styles.menuWords]}>
              <Text style={styles.menuText}>{row.label}</Text>
              <Text style={styles.menuHint}>{row.hint}</Text>
            </View>
          ) : (
            <Text style={[styles.menuText, styles.flex]}>{row.label}</Text>
          )}
          {row.snooze !== undefined ? <Glyph name="chevron-right" size={14} color={P.cardMuted} /> : null}
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  snoozeLine: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 6,
    marginHorizontal: 10,
    backgroundColor: P.ink(0.14),
  },
  column: { width: '100%', minWidth: 0, gap: 6 },
  columnFit: { maxWidth: '100%', minWidth: 0, gap: 6 },
  // One line: choices, Details and Reply align to the right; leading items stay on the left.
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, minWidth: 0 },
  leading: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
  pushEnd: { marginRight: 'auto' },
  pushStart: { marginLeft: 'auto' },
  // An item pill (desktop `item_pill_elements`): small and round, a dot and a short id.
  pill: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 22,
    paddingHorizontal: PILL_PAD,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: P.ink(0.1),
    backgroundColor: P.ink(0.04),
  },
  pillPressed: { backgroundColor: P.ink(0.08) },
  pillDot: { width: PILL_DOT, height: PILL_DOT, borderRadius: PILL_DOT / 2 },
  pillText: { fontSize: PROSE_SIZE, lineHeight: 18, color: P.cardMuted, fontVariant: ['tabular-nums'] },
  button: {
    minHeight: 28,
    flexShrink: 1,
    maxWidth: '100%',
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  buttonLabel: { flexShrink: 1, fontSize: PROSE_SIZE, lineHeight: 20, fontWeight: '400' },
  iconButton: {
    width: ICON_BUTTON,
    height: ICON_BUTTON,
    minHeight: ICON_BUTTON,
    paddingHorizontal: 0,
    paddingVertical: 0,
    flexShrink: 0,
  },
  // A button the line was measured to hold: it keeps its words' whole width.
  kept: { flexShrink: 0 },
  // The line's item pills and logos: the part that gives way, clipped rather than pushing a button.
  lead: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, minWidth: 0, overflow: 'hidden' },
  // Unseen and out of the flow: wide enough that every button lays out at its whole width.
  measure: { position: 'absolute', left: 0, top: 0, width: 10000, opacity: 0, alignItems: 'flex-start' },
  measureItem: { flexDirection: 'row' },
  disabled: { opacity: 0.5 },
  choicesBox: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: P.ink(0.1),
    backgroundColor: P.ink(0.04),
    paddingVertical: 2,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  choiceText: { flexShrink: 1, color: P.foreground, fontSize: PROSE_SIZE + 1, lineHeight: 21 },
  choiceWords: { flexShrink: 1, gap: 2 },
  choiceDescription: { fontSize: PROSE_SIZE - 1, lineHeight: 18 },
  // An answer's description, opened from its "i" (`AnswerInfo`), under the answers.
  answerInfo: { marginTop: 6, fontSize: PROSE_SIZE, lineHeight: 19 },
  pickBox: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  pickFoot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    marginTop: 4,
    paddingTop: 10,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  pickSend: { minHeight: 34, paddingHorizontal: 16, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  pickSendText: { fontSize: PROSE_SIZE + 1, fontWeight: '600' },
  choiceQuestion: { paddingHorizontal: 16, paddingBottom: 8, fontSize: PROSE_SIZE, lineHeight: 20 },
  divider: { width: 1, height: 16, marginHorizontal: 3, backgroundColor: P.ink(0.1) },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 16 },
  menuRowPressed: { backgroundColor: P.neutralFillPressed },
  menuText: { color: P.foreground, fontSize: PROSE_SIZE + 1 },
  menuWords: { paddingVertical: 8, gap: 2 },
  menuHint: { color: P.cardMuted, fontSize: PROSE_SIZE - 1, lineHeight: PROSE_SIZE + 4 },
  flex: { flex: 1 },
  draftDot: { position: 'absolute', top: -2, right: -2, width: 6, height: 6, borderRadius: 3 },
}));
