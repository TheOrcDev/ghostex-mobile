/**
 * The Inbox's Statuses section (gx-chat-core `extras::inbox_statuses`, the dock's `statuses`): the
 * Live pages that ask nothing and the to-do style statuses, under the asks, each with a gray mark
 * (a page, or a to-do's checkbox), its title, when it was sent and a small Seen check at its end
 * (no swipe). Its header folds it (the core keeps the fold); a tap opens the page, which moves it
 * to Recent, or a to-do style status in the dock's sheet with Seen in place of Done; "N more" shows
 * the rest in place; Mark all read clears them all with the Inbox's Undo toast. The phone only
 * lays out what the core gives; an older core sends no `statuses` (or no `seen`) and draws less.
 *
 * CDXC:Coordinators 2026-12-06 SEE-ALSO: the user's decision lives in the main repo's
 * packages/gx-chat-core/src/extras/inbox_statuses.rs; the desktop draws the same section
 * (apps/desktop/src/app/native_chat/inbox_statuses.rs).
 */
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { CountBadge } from '../../../components/common/CountBadge';
import type { ChatDocument } from '../../rust/document';
import { FoldChevron } from '../transcript/foldChevron';
import { animateNextFold } from '../transcript/foldMotion';
import { PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Glyph } from './icons';
import { VISUAL as WORKING_VISUAL } from './WorkingStrip';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import { workActions } from './workActions';
import { DOCK_HEADER_PAD_R, DockHeaderEnd, MarkAllReadButton } from './InboxPings';
import { InboxRowIcon, inboxRow } from './InboxRow';
import { SESSION_REPLY_ROW, useReplyDraft, type ReplyDraftScope } from './replyDrafts';
import { Sheet } from '../composer/Sheet';
import { WorkButton, WorkDescription, WorkMenuList, openWorkReply, type WorkMenuRow } from './workItemParts';
import { useDropWaitingReply, useQuestionReplyOwner } from '../transcript/QuestionReply';

/** The dock's Statuses section, or null when no status is unread. */
/**
 * A status row's mark and colour, shared by its Inbox row and its opened card so the two always
 * match (desktop inbox_statuses.rs `status_row_mark`): a to-do the checkbox (a suggestion the
 * bulb), a page the file, in Finished's green when the row sits under Finished, else gray.
 *
 * CDXC:Coordinators 2026-12-15 DECISION:
 * User, of an opened Finished card whose mark was gray: "should be green like the inbox item so i
 * can associate it's the same one".
 */
export function StatusRowMark({ row, inFinished, size }: { row: JsonRecord; inFinished: boolean; size: number }) {
  const P = useTranscriptTheme();
  const note = isTrue(row, 'note');
  const suggestion = note && str(row, 'noteKind') === 'suggestion';
  // Finished's rows take its count's green (user: "color icons under finished with green pls").
  return (
    <Glyph
      name={note ? (suggestion ? 'bulb' : 'checkbox') : 'file'}
      size={size}
      color={inFinished ? '#2fa865' : P.cardMuted}
    />
  );
}

/** Whether a status row sits under Finished (gx-chat-core `inbox_statuses::kind_of`). */
export function statusRowInFinished(row: JsonRecord): boolean {
  return !(isTrue(row, 'note') && str(row, 'noteKind') === 'suggestion');
}

export function dockStatuses(document: ChatDocument | null): JsonRecord | null {
  return obj(obj(document?.workDock)?.statuses);
}

/** How many statuses are unread: the header's gray number beside the pings. */
export function dockStatusCount(document: ChatDocument | null): number {
  const count = obj(document?.workDock)?.statusCount;
  return typeof count === 'number' ? count : 0;
}

/** The header's gray status count, its word only when no ping sits beside it. */
export function StatusCount({ count, named }: { count: number; named: boolean }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  if (count <= 0) return null;
  const word = count === 1 ? 'status' : 'statuses';
  return (
    <View accessibilityLabel={`${count} ${word}`} style={styles.count}>
      <Glyph name="file" size={13} color={P.cardMuted} />
      <Text style={styles.countNumber}>{count}</Text>
      {named ? <Text style={styles.countNumber}>{word}</Text> : null}
    </View>
  );
}

/**
 * The section: its header (page mark, "Statuses", count, a ⋯ with Mark all read while open, chevron), then
 * while open its rows and "N more". `onShow` opens a to-do style status in the dock's sheet.
 */
export function StatusesSection({
  value,
  dispatch,
  onShow,
  scope = null,
  part,
  openOverride,
  onToggle,
}: {
  value: JsonRecord;
  dispatch: (action: never) => void;
  onShow: (key: string) => void;
  scope?: ReplyDraftScope | null;
  /** Only the header or only its rows, for the Inbox's sticky headers (WorkCards.tsx). */
  part?: 'header' | 'body';
  openOverride?: boolean;
  onToggle?: () => void;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const owner = useQuestionReplyOwner();
  const [menuRow, setMenuRow] = useState<JsonRecord | null>(null);
  const afterMenuDismiss = useRef<(() => void) | null>(null);
  useDropWaitingReply(afterMenuDismiss);
  const open = openOverride ?? !isTrue(value, 'folded');
  const count = typeof value.count === 'number' ? value.count : 0;
  // Finished's rows take its count's green (user: "color icons under finished with green pls").
  const finished = str(value, 'id') === 'finished';
  const toggle = obj(value.toggle);
  const markAll = obj(value.markAllRead);
  const markAllCommand = obj(markAll?.command);
  const more = obj(value.more);
  const moreCommand = obj(more?.command);
  const shown = typeof value.shown === 'number' ? value.shown : Number.POSITIVE_INFINITY;
  const rows = arr(value.rows)
    .map(obj)
    .filter((row): row is JsonRecord => row !== null)
    .slice(0, shown);
  const toggleSection = () => {
    if (onToggle !== undefined) return onToggle();
    if (toggle === null) return;
    animateNextFold();
    dispatch(toggle as never);
  };
  const header = (
    <Pressable
      accessible={false}
      style={({ pressed }) => [styles.head, pressed && { backgroundColor: P.ink(0.04) }]}
      onPress={toggleSection}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${str(value, 'label') || 'Statuses'}, ${str(value, 'countLabel')}`}
        accessibilityState={{ expanded: open }}
        onPress={toggleSection}
        style={styles.headMain}
      >
        <Text style={styles.headLabel} numberOfLines={1}>
          {str(value, 'label') || 'Statuses'}
        </Text>
        {/* CDXC:Coordinators 2026-12-13 SEE-ALSO: no header icons, Finished's count green, Pings'
          pink (main repo apps/desktop/src/app/native_chat/work_cards.rs `dock_group_label`). */}
        <CountBadge
          count={count}
          light={P.light}
          {...(str(value, 'id') === 'finished' ? { color: '#2fa865', backgroundColor: 'rgba(47,168,101,0.14)' } : {})}
        />
      </Pressable>
      {/* Mark all as read is the header's own button, folded or not; no ⋯ is left here
          (CDXC:Coordinators 2026-12-12 in the main repo's gx-chat-core extras/inbox_pings.rs). */}
      <DockHeaderEnd open={open}>
        {markAllCommand !== null ? <MarkAllReadButton command={markAllCommand} dispatch={dispatch} /> : null}
      </DockHeaderEnd>
    </Pressable>
  );
  // The held row's actions; none while no menu is open.
  const menuRows: WorkMenuRow[] = [];
  const askForChanges = obj(menuRow?.askForChanges);
  if (askForChanges !== null) {
    menuRows.push({ label: 'Ask for changes\u2026', icon: 'edit', replyTarget: askForChanges });
  }
  const withdraw = obj(menuRow?.withdraw);
  if (withdraw !== null) menuRows.push({ label: 'Withdraw page', icon: 'file-minus', command: withdraw });
  const seen = obj(menuRow?.seen);
  if (seen !== null) menuRows.push({ label: str(menuRow, 'seenLabel') || 'Seen', icon: 'check', command: seen });
  const body = (
    <View>
      {open
        ? rows.map((row) => {
            const openCommand = obj(row.open);
            const seenCommand = obj(row.seen);
            const note = isTrue(row, 'note');
            const thread = str(row, 'thread');
            const key = str(row, 'key');
            const sent = str(row, 'age') || str(row, 'sent');
            const sentTime = sent.length > 0 ? <Text style={styles.rowSent}>{sent}</Text> : null;
            const threadName =
              thread.length > 0 ? (
                <Text style={styles.rowThread} numberOfLines={1}>
                  {thread}
                </Text>
              ) : null;
            const belowTitle = finished && (thread.length > 0 || seenCommand !== null);
            const seenLabel = str(row, 'seenLabel') || 'Seen';
            const rowLabel = [str(row, 'title'), thread, sent].filter((part) => part.length > 0).join(', ');
            const hasLongPressMenu = obj(row.askForChanges) !== null || obj(row.withdraw) !== null;
            return (
              <View key={key} style={!finished && styles.suggestionRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={rowLabel}
                  {...workActions(hasLongPressMenu ? () => setMenuRow(row) : undefined)}
                  style={({ pressed }) => [
                    styles.row,
                    !finished && styles.suggestionText,
                    belowTitle && styles.withFooter,
                    pressed && { backgroundColor: P.ink(0.04) },
                  ]}
                  onPress={() => {
                    if (note) onShow(key);
                    else if (openCommand !== null) dispatch(openCommand as never);
                  }}
                >
                  <View style={inboxRow.line}>
                    <InboxRowIcon>
                      <StatusRowMark row={row} inFinished={finished} size={13} />
                    </InboxRowIcon>
                    <View style={inboxRow.title}>
                      <Text style={styles.rowTitle}>{str(row, 'title')}</Text>
                      {!finished && threadName !== null ? (
                        <View style={styles.rowMeta}>
                          {threadName}
                          {sentTime}
                        </View>
                      ) : null}
                    </View>
                    {finished || threadName === null ? sentTime : null}
                  </View>
                  {belowTitle ? (
                    <View style={[styles.rowMeta, styles.footer, seenCommand !== null && styles.withSeen]}>
                      {threadName}
                    </View>
                  ) : null}
                </Pressable>
                {/* CDXC:Coordinators 2026-12-21 DECISION: Match Pings' 30-point buttons, with
                    a separate 44-point tap area. Finished puts Seen below the age (Q2168, Q2169). */}
                {seenCommand !== null ? (
                  <View style={[styles.seen, finished && styles.finishedSeen]}>
                    <WorkButton
                      iconOnly
                      icon="check"
                      label={seenLabel}
                      accessibilityLabel={`${seenLabel}: ${str(row, 'title')}`}
                      hitSlop={7}
                      onPress={() => dispatch(seenCommand as never)}
                    />
                  </View>
                ) : null}
              </View>
            );
          })
        : null}
      {open && more !== null && moreCommand !== null ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: isTrue(more, 'expanded') }}
          hitSlop={8}
          onPress={() => {
            animateNextFold();
            dispatch(moreCommand as never);
          }}
        >
          <Text style={styles.more}>{str(more, 'label')}</Text>
        </Pressable>
      ) : null}
      {/*
        CDXC:Coordinators 2026-12-22 WHY: the Sheet stays mounted while no menu is open, as WorkCards.tsx keeps its
        own. Drawn only while `menuRow` was set, it left the tree in the update that closed it, and React Native's
        Modal calls `onDismiss` from its own state, so on iOS Ask for changes… never opened its Reply (GitHub #2081).
        `Sheet` keeps drawing the last row's title and actions while it slides away.
      */}
      <Sheet
        visible={menuRows.length > 0}
        onClose={() => setMenuRow(null)}
        onDismissed={() => {
          const run = afterMenuDismiss.current;
          afterMenuDismiss.current = null;
          run?.();
        }}
        title={str(menuRow, 'title')}
      >
        <WorkMenuList
          rows={menuRows}
          onReplyTarget={(target) => {
            setMenuRow(null);
            const openReply = () => openWorkReply(target, owner, scope);
            if (Platform.OS === 'ios') afterMenuDismiss.current = openReply;
            else openReply();
          }}
          onPick={(command) => {
            setMenuRow(null);
            dispatch(command as never);
          }}
        />
      </Sheet>
    </View>
  );
  if (part === 'header') return header;
  if (part === 'body') return body;
  return (
    <View>
      {header}
      {body}
    </View>
  );
}

/**
 * A coordinator suggestion's foot in the dock's sheet (gx-chat-core `suggestion_actions`): Not now
 * as plain text at the left, Reply and Do it at the right in the dock's neutral buttons. Reply is
 * every ping's Reply: it opens the usual Reply sheet (`openWorkReply`, QuestionReply.tsx) on the
 * session's one Reply draft, which sends the words through the suggestion's `send` (the user's
 * 2026-12-08 decision in the main repo's packages/gx-chat-core/src/extras/inbox_statuses.rs). The
 * desktop draws the same foot (apps/desktop/src/app/native_chat/suggestion_card.rs).
 */
export function SuggestionFoot({
  actions,
  busy,
  dispatch,
  scope,
  before,
  afterSheet,
}: {
  actions: JsonRecord;
  busy: boolean;
  dispatch: (action: never) => void;
  scope: ReplyDraftScope | null;
  /** Closes the sheet the foot stands in before its Reply opens. */
  before?: () => void;
  /** Runs the Reply's opening once that sheet has gone (iOS cannot present over a closing sheet). */
  afterSheet?: (open: () => void) => void;
}) {
  const styles = useStyles();
  const owner = useQuestionReplyOwner();
  const notNow = obj(actions.notNow);
  const reply = obj(actions.reply);
  const doIt = obj(actions.doIt);
  const draft = useReplyDraft(scope, reply !== null ? SESSION_REPLY_ROW : null);
  const openReply = () => {
    if (reply === null) return;
    before?.();
    const open = () => openWorkReply(reply, owner, scope);
    if (afterSheet !== undefined) afterSheet(open);
    else open();
  };
  return (
    <View style={styles.suggestionFoot}>
      {notNow !== null ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          hitSlop={8}
          onPress={() => dispatch(notNow.command as never)}
        >
          <Text style={styles.notNow}>{str(notNow, 'label')}</Text>
        </Pressable>
      ) : null}
      <View style={styles.suggestionRight}>
        {reply !== null ? (
          <WorkButton
            keep
            label="Reply"
            icon="arrow-back-up"
            hasDot={draft.trim().length > 0}
            disabled={busy}
            onPress={openReply}
          />
        ) : null}
        {doIt !== null ? (
          <WorkButton label={str(doIt, 'label')} disabled={busy} onPress={() => dispatch(doIt.command as never)} />
        ) : null}
      </View>
    </View>
  );
}

/**
 * Quiet neutral availability badge on a Done status card (Q1088 `plain-pill`), matching desktop
 * `dock_ask_modal.rs::status_availability_badge`.
 */
export function StatusAvailabilityPill({ text, inline = false }: { text: string; inline?: boolean }) {
  const styles = useStyles();
  if (text.trim().length === 0) return null;
  return (
    <View style={inline ? styles.availabilityInline : styles.availabilityWrap}>
      <View style={styles.availabilityPill}>
        <View style={styles.availabilityDot} />
        <Text style={styles.availabilityText}>{text}</Text>
      </View>
    </View>
  );
}

/** The opened card's Details, shown under the text while its foot's Details icon is on. */
export function StatusDetailsBox({
  details,
  realDetails,
  title,
  dispatch,
}: {
  details: string;
  realDetails?: string;
  title: string;
  dispatch: (action: never) => void;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  return (
    <View style={[styles.detailsBox, { marginTop: 8 }]}>
      <WorkDescription text={details} realText={realDetails} color={P.muted} title={title} dispatch={dispatch} />
    </View>
  );
}

/**
 * Collapsed Details fold holding PR links, commit hashes, work IDs, and internal `--note`
 * bookkeeping on a Done status card (Q1089 `action-plus-details`), matching desktop
 * `dock_ask_modal.rs::status_details_fold`.
 */
export function StatusDetailsFold({
  rowKey,
  details,
  realDetails,
  title,
  dispatch,
}: {
  rowKey: string;
  details: string;
  realDetails?: string;
  title: string;
  dispatch: (action: never) => void;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
  }, [rowKey]);
  if (details.trim().length === 0) return null;
  return (
    <View style={styles.detailsWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={() => {
          animateNextFold();
          setOpen((was) => !was);
        }}
        style={({ pressed }) => [styles.detailsToggle, pressed && { backgroundColor: P.ink(0.05) }]}
      >
        <FoldChevron open={open} size={11} color={P.muted} />
        <Text style={styles.detailsLabel}>Details</Text>
      </Pressable>
      {open ? (
        <View style={styles.detailsBox}>
          <WorkDescription text={details} realText={realDetails} color={P.muted} title={title} dispatch={dispatch} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Quiet primary footer action link on a Done status card (for example `Open PR #1532`, Q1089),
 * matching desktop `dock_ask_modal.rs::status_action_button`.
 */
export function StatusActionButton({
  action,
  dispatch,
}: {
  action: JsonRecord | null;
  dispatch: (action: never) => void;
}) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  const [menu, setMenu] = useState(false);
  if (action === null) return null;
  const label = str(action, 'label');
  const command = obj(action.command);
  if (label.length === 0 || command === null) return null;
  // A Live page's link: a tap opens it in the phone's page viewer, a long press offers Open in
  // Default Browser (the core's `menu`; the desktop's right-click adds Open in Side Panel). An older
  // core sends no `menu` and the link only opens.
  const menuRows: WorkMenuRow[] = arr(action.menu).flatMap((raw): WorkMenuRow[] => {
    const row = obj(raw);
    const rowCommand = row === null ? null : obj(row.command);
    const rowLabel = row === null ? '' : str(row, 'label');
    return rowCommand !== null && rowLabel.length > 0
      ? [{ label: rowLabel, icon: 'external-link', command: rowCommand }]
      : [];
  });
  const held = menuRows.length > 0;
  return (
    <>
      <Pressable
        accessibilityRole="link"
        {...workActions(held ? () => setMenu(true) : undefined)}
        hitSlop={8}
        onPress={() => dispatch(command as never)}
        style={({ pressed }) => [styles.actionBtn, pressed && { backgroundColor: P.ink(0.06) }]}
      >
        <Text style={styles.actionText}>{label}</Text>
      </Pressable>
      {held ? (
        <Sheet visible={menu} onClose={() => setMenu(false)} title={label}>
          <WorkMenuList
            rows={menuRows}
            onPick={(picked) => {
              setMenu(false);
              dispatch(picked as never);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

const useStyles = themedStyles((P) => ({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: DOCK_HEADER_PAD_R,
    borderRadius: 8,
  },
  headMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  headLabel: { flexShrink: 1, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.muted },
  suggestionRow: { flexDirection: 'row', alignItems: 'center' },
  suggestionText: { flex: 1, paddingRight: 0 },
  row: {
    alignSelf: 'stretch',
    minWidth: 0,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  seen: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: 1 },
  finishedSeen: { position: 'absolute', bottom: 3, right: 0 },
  withFooter: { paddingBottom: 3 },
  footer: { paddingLeft: inboxRow.icon.width + inboxRow.line.gap },
  withSeen: { minHeight: 44, paddingRight: 44 },
  rowTitle: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.foreground },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowThread: { flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: 17, color: P.cardMuted },
  rowSent: {
    flexShrink: 0,
    fontSize: PROSE_SIZE,
    lineHeight: PROSE_LINE,
    color: P.muted,
    fontVariant: ['tabular-nums'],
  },
  more: { paddingLeft: 31, paddingRight: 8, paddingTop: 2, paddingBottom: 6, fontSize: PROSE_SIZE, color: P.muted },
  count: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0, paddingHorizontal: 4 },
  countNumber: { fontSize: WORKING_VISUAL.fontSize, color: P.muted, fontVariant: ['tabular-nums'] },
  suggestionFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 31,
    paddingRight: 8,
    paddingBottom: 8,
  },
  suggestionRight: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto' },
  notNow: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.muted, paddingHorizontal: 4 },
  availabilityWrap: { flexDirection: 'row', marginTop: 8 },
  availabilityInline: { flexDirection: 'row', flexShrink: 1, maxWidth: '100%' },
  availabilityPill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: P.ink(0.06),
  },
  availabilityDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: P.muted },
  availabilityText: { flexShrink: 1, fontSize: 12, lineHeight: 16, color: P.muted },
  detailsWrap: { marginTop: 8, gap: 6 },
  detailsToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 6,
  },
  detailsLabel: { fontSize: 12.5, lineHeight: 17, color: P.muted },
  detailsBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: P.ink(0.04),
    borderWidth: 1,
    borderColor: P.ink(0.08),
  },
  actionBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 7,
  },
  actionText: {
    fontSize: PROSE_SIZE,
    lineHeight: PROSE_LINE,
    fontWeight: '500',
    color: P.light ? '#1c61b4' : '#73acec',
  },
}));
