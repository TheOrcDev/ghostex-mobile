/**
 * The dock's Recent drawer past its first rows, on the phone: the history sheet of every answer
 * from the last 24 hours ("See all answers") and the read-only sheet an answered row opens, as the
 * desktop draws them in its floating panel (apps/desktop/src/app/native_chat/recent_panel.rs). The
 * rules (how long, how many, what each row was and holds) are the chat core's
 * (packages/gx-chat-core/src/extras/recent_answers.rs, with the user's decision). JavaScript only,
 * so it ships in an over-the-air update.
 */
import { Masked } from '../../../broadcast/Masked';
import { workActions } from './workActions';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { RustChat } from '../../rust/useRustChat';
import { Sheet } from '../composer/Sheet';
import { MONO_FONT, CODE_SIZE, PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph, type GlyphName } from './icons';
import { ForAgentsBox, ForAgentsMenu, StatusActionButton, StatusAvailabilityPill } from './InboxStatuses';
import { InboxRowIcon, inboxRow } from './InboxRow';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { STATUS_COLOR, WorkDescription, WorkMenuList, workMenuRows } from './workItemParts';

/** The Done green of the Recent drawer's marks. */
const DONE_GREEN = '#2fa865';

/** What the Recent sheet shows: the history list, or one answer (`back` when opened from it). */
export type RecentView = { mode: 'history' } | { mode: 'answer'; key: string; back: boolean } | null;

/**
 * A Recent row's mark: the icon its open row had (a page, a form, a question, a to-do, an approval)
 * in green, a denied approval's red shield as before (the user's Q414 B).
 */
export function recentGlyph(row: JsonRecord): { name: GlyphName; color: string } {
  const status = str(row, 'status');
  if (str(row, 'kind') === 'withdrawnPage' || status === 'withdrawn') {
    return { name: 'file-minus', color: '#888888' };
  }
  if (status === 'denied' || status === 'dropped') return { name: 'shield-x', color: STATUS_COLOR.blocked };
  const byKind: Record<string, GlyphName> = {
    page: 'file',
    form: 'list-check',
    question: 'help-circle',
    todo: 'checkbox',
    approval: 'shield-check',
  };
  return { name: byKind[str(row, 'askKind')] ?? 'message-circle-check', color: DONE_GREEN };
}

/**
 * What a Recent row does when tapped: a page or form opens as itself (a page locked with the
 * reader's picks, a form read only), another answered ask its read-only sheet, anything else
 * scrolls the chat to it as before.
 */
export function pressRecentRow(
  row: JsonRecord,
  chat: RustChat,
  show: (view: RecentView) => void,
  fromHistory: boolean,
): void {
  if (obj(row.open) !== null) {
    show(null);
    chat.dispatch(row.open as never);
  } else if (obj(row.readOnly) !== null) {
    show({ mode: 'answer', key: str(row, 'key'), back: fromHistory });
  } else if (obj(row.showInChat) !== null) {
    show(null);
    chat.dispatch(row.showInChat as never);
  }
}

/** When `at` (epoch ms) was, as a day heading of the history list. */
function dayLabel(at: number): string {
  const day = new Date(at);
  const today = new Date();
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(day, today)) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (same(day, yesterday)) return 'Yesterday';
  return day.toLocaleDateString(undefined, { weekday: 'long' });
}

/**
 * One Recent row, in the drawer and in the history list. A long press opens its menu (Mark as
 * unread, Show in chat, and a Live page's own rows), as the desktop's ⋯ and right-click do (`row_menu`).
 */
export function RecentRow({ row, chat, onPress }: { row: JsonRecord; chat: RustChat; onPress: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [menu, setMenu] = useState(false);
  const menuRows = workMenuRows(row);
  const glyph = recentGlyph(row);
  // The answer on one line with no box behind it; the core leaves out generic words and folds line
  // breaks (gx-chat-core extras/recent_answers.rs `outcome`, where the user's decision lives).
  const outcome = str(row, 'outcome').trim();
  const showOutcome = outcome.length > 0;
  const undo = obj(row.undo);
  const undoLabel = str(row, 'undoLabel') || 'Undo';
  const age = str(row, 'age');
  const pressable = obj(row.open) !== null || obj(row.readOnly) !== null || obj(row.showInChat) !== null;
  const held = menuRows.length > 0;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={!pressable && !held}
        onPress={pressable ? onPress : held ? () => setMenu(true) : undefined}
        {...workActions(held ? () => setMenu(true) : undefined)}
        style={({ pressed }) => [styles.row, pressed && (pressable || held) && { backgroundColor: P.ink(0.04) }]}
      >
        {/* Gray as the Recent count (user: "color icons under Recent as gray please"; desktop work_cards.rs `recent_row_look`). */}
        <InboxRowIcon>
          <Glyph name={glyph.name} size={13} color={P.cardMuted} />
        </InboxRowIcon>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {str(row, 'title')}
        </Text>
        {showOutcome ? (
          <Text style={styles.rowOutcome} numberOfLines={1}>
            {outcome}
          </Text>
        ) : null}
        {undo !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={undoLabel}
            hitSlop={6}
            onPress={(event) => {
              event.stopPropagation?.();
              chat.dispatch(undo as never);
            }}
            style={({ pressed }) => [styles.undoBtn, pressed && { backgroundColor: P.ink(0.14) }]}
          >
            <Text style={styles.undoText}>{undoLabel}</Text>
          </Pressable>
        ) : null}
        {age.length > 0 ? <Text style={styles.rowAge}>{age}</Text> : null}
      </Pressable>
      {held ? (
        <Sheet visible={menu} onClose={() => setMenu(false)} title={str(row, 'title')}>
          <WorkMenuList
            rows={menuRows}
            onCopied={() => setMenu(false)}
            onPick={(command) => {
              setMenu(false);
              chat.dispatch(command as never);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** The drawer's "See all answers" row, under its first rows. */
export function RecentAllRow({ more, onPress }: { more: number; onPress: () => void }) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`See all answers, ${more} more`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, styles.allRow, pressed && { backgroundColor: P.ink(0.04) }]}
    >
      <Glyph name="chevron-right" size={13} color={P.cardMuted} />
      <Text style={styles.allTitle} numberOfLines={1}>
        See all answers
      </Text>
      <Text style={styles.rowAge}>{`${more} more`}</Text>
    </Pressable>
  );
}

/** The Recent sheet: the history list or one read-only answer. */
export function RecentSheet({
  view,
  recent,
  chat,
  show,
}: {
  view: RecentView;
  recent: JsonRecord[];
  chat: RustChat;
  show: (view: RecentView) => void;
}) {
  const answer = view?.mode === 'answer' ? (recent.find((row) => str(row, 'key') === view.key) ?? null) : null;
  const age = answer !== null ? str(answer, 'age') : '';
  const [forAgents, setForAgents] = useState<string | null>(null);
  const agentsShown = answer !== null && forAgents === str(answer, 'key');
  useEffect(() => {
    if (view === null) setForAgents(null);
  }, [view]);
  return (
    <Sheet
      visible={view !== null && (view.mode === 'history' || answer !== null)}
      onClose={() => show(null)}
      title={
        view?.mode === 'history'
          ? 'Answered in the last 24 hours'
          : answer !== null
            ? // A seen status says "Seen" (gx-chat-core `settledWord`).
              str(answer, 'settledWord') || 'Answered'
            : undefined
      }
      subtitle={
        view?.mode === 'history'
          ? recent.length === 1
            ? '1 answer'
            : `${recent.length} answers`
          : age.length > 0
            ? // The core's age is "now", "5m", "26h" or "3d": only a duration takes "ago".
              /^\d/.test(age)
              ? `${age} ago`
              : age
            : undefined
      }
      accessory={
        answer !== null && str(answer, 'detailsBody').length > 0 ? (
          <ForAgentsMenu
            row={answer}
            shown={agentsShown}
            onToggle={() => setForAgents(agentsShown ? null : str(answer, 'key'))}
          />
        ) : undefined
      }
      onBack={view?.mode === 'answer' && view.back ? () => show({ mode: 'history' }) : undefined}
      maxHeight="85%"
    >
      {view?.mode === 'history' ? (
        <RecentHistory recent={recent} chat={chat} show={show} />
      ) : answer !== null ? (
        <RecentAnswer row={answer} chat={chat} show={show} forAgents={agentsShown} />
      ) : null}
    </Sheet>
  );
}

function RecentHistory({
  recent,
  chat,
  show,
}: {
  recent: JsonRecord[];
  chat: RustChat;
  show: (view: RecentView) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    if (words.length === 0) return recent;
    return recent.filter(
      (row) =>
        str(row, 'title').toLowerCase().includes(words) ||
        str(row, 'outcome').toLowerCase().includes(words) ||
        str(obj(row.readOnly) ?? {}, 'answer')
          .toLowerCase()
          .includes(words),
    );
  }, [recent, query]);
  let lastDay = '';
  return (
    <View style={styles.history}>
      <View style={styles.search}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search answers"
          placeholderTextColor={P.muted}
          style={styles.searchInput}
          autoCorrect={false}
          accessibilityLabel="Search answers"
        />
      </View>
      <ScrollView style={styles.historyList} keyboardShouldPersistTaps="handled">
        {shown.map((row, index) => {
          const at = typeof row.at === 'number' ? row.at : null;
          const day = at !== null ? dayLabel(at) : '';
          const heading = day.length > 0 && day !== lastDay;
          if (heading) lastDay = day;
          return (
            <View key={`${str(row, 'key')}:${index}`}>
              {heading ? <Text style={styles.day}>{day}</Text> : null}
              <RecentRow row={row} chat={chat} onPress={() => pressRecentRow(row, chat, show, true)} />
            </View>
          );
        })}
        {shown.length === 0 ? (
          <Text style={styles.empty}>
            {recent.length === 0 ? 'Nothing answered in the last 24 hours.' : 'No answer matches.'}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** An answered ask, read only: its details, its choices with the pick marked, the typed words. */
function RecentAnswer({
  row,
  chat,
  show,
  forAgents,
}: {
  row: JsonRecord;
  chat: RustChat;
  show: (view: RecentView) => void;
  /** Its links and numbers show, picked in the sheet's ⋯. */
  forAgents: boolean;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const glyph = recentGlyph(row);
  const readOnly = obj(row.readOnly) ?? {};
  const choices = arr(readOnly.choices)
    .map(obj)
    .filter((choice): choice is JsonRecord => choice !== null);
  const said = str(readOnly, 'said');
  const answer = str(readOnly, 'answer');
  const [label, words] =
    said.length > 0
      ? ['Your reply', said]
      : choices.length === 0 && answer.length > 0
        ? ['Your answer', answer]
        : ['', ''];
  const asked = str(readOnly, 'asked');
  const body = str(row, 'body');
  const availability = str(row, 'availability');
  const statusAction = obj(row.statusAction);
  const command = str(readOnly, 'command');
  const showInChat = obj(row.showInChat);
  return (
    <ScrollView style={styles.answer} contentContainerStyle={styles.answerContent}>
      <View style={styles.answerHead}>
        <Glyph name={glyph.name} size={15} color={glyph.color} />
        <Text style={styles.answerTitle}>{str(row, 'title')}</Text>
      </View>
      {asked.length > 0 ? <Text style={styles.answerText}>{asked}</Text> : null}
      {body.length > 0 ? (
        <WorkDescription
          text={body}
          realText={str(row, 'realBody') || undefined}
          color={P.cardMuted}
          title={str(row, 'title')}
          dispatch={chat.dispatch as never}
        />
      ) : null}
      <StatusAvailabilityPill text={availability} />
      {forAgents ? <ForAgentsBox row={row} dispatch={chat.dispatch as never} /> : null}
      {command.length > 0 ? (
        <Text style={styles.command} selectable>
          {command}
        </Text>
      ) : null}
      {choices.length > 0 ? (
        <View style={styles.choices}>
          {choices.map((choice, index) => {
            const picked = isTrue(choice, 'picked');
            return (
              <View key={`${index}`} style={[styles.choice, picked && styles.choicePicked]}>
                <Text style={styles.choiceLetter}>{String.fromCharCode(65 + (index % 26))}</Text>
                <Text style={[styles.choiceLabel, picked && styles.choiceLabelPicked]}>{str(choice, 'label')}</Text>
                {picked ? <Text style={styles.choiceLetter}>Your answer</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {words.length > 0 ? (
        <View style={styles.said}>
          <Text style={styles.saidLabel}>{label}</Text>
          <Text style={styles.saidWords} selectable>
            {/* A terminal row's `answer` is a key the chat core keeps real: masked where drawn. */}
            <Masked text={words} chat />
          </Text>
        </View>
      ) : null}
      {statusAction !== null ? <StatusActionButton action={statusAction} dispatch={chat.dispatch as never} /> : null}
      {showInChat !== null ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            show(null);
            chat.dispatch(showInChat as never);
          }}
          style={styles.showButton}
        >
          <Glyph name="message-share" size={13} color={styles.showText.color as string} />
          <Text style={styles.showText}>Show in chat</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const useStyles = themedStyles((P) => ({
  allRow: { alignItems: 'center', paddingRight: 8 },
  row: {
    ...inboxRow.line,
    paddingLeft: 8,
    paddingRight: 8 + inboxRow.line.paddingRight,
    paddingVertical: 5,
    borderRadius: 8,
  },
  rowTitle: { ...inboxRow.title, lineHeight: PROSE_LINE, fontSize: PROSE_SIZE - 0.5, color: P.cardMuted },
  allTitle: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE - 0.5, color: P.muted },
  rowOutcome: {
    flexShrink: 0,
    maxWidth: '40%',
    lineHeight: PROSE_LINE,
    fontSize: PROSE_SIZE - 1,
    color: P.muted,
  },
  rowAge: { flexShrink: 0, lineHeight: PROSE_LINE, fontSize: PROSE_SIZE - 1, color: P.muted },
  undoBtn: {
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: P.ink(0.08),
  },
  undoText: { fontSize: PROSE_SIZE - 1.5, fontWeight: '500', color: P.foreground },
  history: { paddingHorizontal: 8, paddingBottom: 8, gap: 8 },
  /**
   * CDXC:Sidebar 2026-12-06 SEE-ALSO: the border is on this wrapper and the field inside is bare, because an Android
   * text field with its own border keeps the system underline (composer/ProjectPickerSheet.tsx explains it).
   */
  search: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.ink(0.1),
  },
  searchInput: { paddingVertical: 0, color: P.foreground, fontSize: PROSE_SIZE },
  historyList: { flexGrow: 0 },
  day: { paddingHorizontal: 8, paddingTop: 10, paddingBottom: 4, fontSize: PROSE_SIZE - 2, color: P.muted },
  empty: { paddingHorizontal: 8, paddingVertical: 6, color: P.muted, fontSize: PROSE_SIZE - 0.5 },
  answer: { flexGrow: 0 },
  answerContent: { paddingHorizontal: 12, paddingBottom: 12, gap: 12 },
  answerHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  answerTitle: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE + 1, fontWeight: '600', color: P.foreground },
  answerText: { fontSize: PROSE_SIZE, color: P.cardMuted },
  command: {
    fontFamily: MONO_FONT,
    fontSize: CODE_SIZE,
    color: P.cardMuted,
    padding: 8,
    borderRadius: 8,
    backgroundColor: P.ink(0.05),
  },
  choices: { gap: 6 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.ink(0.08),
  },
  choicePicked: { backgroundColor: P.ink(0.08) },
  choiceLetter: { flexShrink: 0, fontSize: PROSE_SIZE - 2, color: P.muted },
  choiceLabel: { flex: 1, minWidth: 0, fontSize: PROSE_SIZE, color: P.muted },
  choiceLabelPicked: { color: P.foreground },
  said: { padding: 10, borderRadius: 8, backgroundColor: P.ink(0.05), gap: 2 },
  saidLabel: { fontSize: PROSE_SIZE - 2, color: P.muted },
  saidWords: { fontSize: PROSE_SIZE, color: P.foreground },
  showButton: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.ink(0.1),
    backgroundColor: P.ink(0.05),
  },
  showText: { fontSize: PROSE_SIZE - 1, color: P.foreground },
}));
