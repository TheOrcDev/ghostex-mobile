/**
 * Autopilot's line at the bottom of the card it is looking at (gx-chat-core `extras/autopilot_card.rs`, desktop
 * `native_chat/autopilot_cards.rs`): "Autopilot is looking at this.", "Autopilot is asking its supervisor.",
 * "Autopilot answers this at 3:42 PM if you don't." or "Autopilot won't run this: <reason>.", with "Leave it"
 * while Autopilot has not decided. The core words it and decides when it shows; a computer that sends none of this
 * leaves `line` empty and nothing is drawn.
 *
 * CDXC:Autopilot 2026-12-05 DECISION:
 * User, round 3: the card's buttons go on the Autopilot line's row, right aligned, `[plane  Autopilot is asking its
 * supervisor.  ...  Leave it  Allow  Deny]`, with no separate row of Allow / Deny under the line. Long words wrap on
 * the left; on a narrow card the buttons drop under them, still one right-aligned row. The phone's numbered option
 * rows stay where they are; only buttons move. Desktop `autopilot_card_line` matches.
 */

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ANSWER_TOUCH } from './AnswerGuard';
import type { UserAction } from '../../rust/actions';
import { useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { obj, str } from './json';
import { ToneButton } from './ToneCard';

/** Whether the core sent a line for this card. */
export function hasAutopilotLine(line: unknown): boolean {
  return str(obj(line), 'text').length > 0;
}

export function AutopilotLine({
  line,
  dispatch,
  buttons,
}: {
  /** The core's `{ text, leave }`, or nothing. */
  line: unknown;
  dispatch: (action: UserAction) => void;
  /**
   * The card's own buttons, drawn after "Leave it" at the line's right end; or a line of buttons that places "Leave
   * it" itself (`leave`, null when it does not show), so a line that folds its answers counts it (the Inbox row's
   * `WorkAnswerLine`).
   */
  buttons?: ReactNode[] | ((leave: AutopilotLeave | null) => ReactNode);
}) {
  const P = useTranscriptTheme();
  const value = obj(line);
  const text = str(value, 'text');
  if (value === null || text.length === 0) return null;
  const leave = obj(value.leave);
  const command = obj(leave?.command);
  const label = str(leave, 'label');
  if (typeof buttons === 'function') {
    const slot = buttons(
      leave === null || command === null
        ? null
        : { label, onPress: () => dispatch(command as unknown as UserAction) },
    );
    return (
      <View style={styles.line}>
        <Lead text={text} color={P.cardMuted} />
        <View style={styles.slot}>{slot}</View>
      </View>
    );
  }
  const own = (buttons ?? []).filter(Boolean);
  const leaveButton =
    leave === null || command === null ? null : own.length > 0 ? (
      // Beside the card's own buttons it wears their shape, so the row reads as one.
      <ToneButton
        key="autopilot-leave"
        kind="secondary"
        label={label}
        onPress={() => dispatch(command as unknown as UserAction)}
      />
    ) : (
      <Pressable
        {...ANSWER_TOUCH}
        key="autopilot-leave"
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={6}
        onPress={() => dispatch(command as unknown as UserAction)}
        style={({ pressed }) => [
          styles.leave,
          { backgroundColor: P.ink(pressed ? (P.light ? 0.09 : 0.11) : P.light ? 0.05 : 0.06) },
        ]}
      >
        <Text style={[styles.leaveText, { color: P.ink(0.85) }]}>{label}</Text>
      </Pressable>
    );
  const actions = leaveButton === null ? own : [leaveButton, ...own];
  return (
    <View style={styles.line}>
      <Lead text={text} color={P.cardMuted} />
      {actions.length > 0 ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

/** "Leave it", for a line of buttons that places it itself. */
export type AutopilotLeave = { label: string; onPress: () => void };

/** The plane and the words, which wrap on the left. */
function Lead({ text, color }: { text: string; color: string }) {
  return (
    <View style={styles.lead}>
      <View style={styles.plane}>
        <Glyph name="plane" size={13} color={color} />
      </View>
      <Text style={[styles.text, { color }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
    paddingTop: 6,
    minWidth: 0,
  },
  // Its least room before the buttons drop under it.
  lead: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  // Beside the first line, however many the words take.
  plane: { marginTop: 2 },
  text: { flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 17 },
  // One row at the right end; never wider than the card: a card with many long choices wraps them onto more rows,
  // still right aligned.
  actions: {
    flexShrink: 0,
    maxWidth: '100%',
    marginLeft: 'auto',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 6,
  },
  // A line of buttons that sizes and folds itself (`WorkAnswerLine` with `fit`).
  slot: { flexShrink: 1, maxWidth: '100%', marginLeft: 'auto', alignItems: 'flex-end' },
  leave: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  leaveText: { fontSize: 12.5, fontWeight: '500' },
});
