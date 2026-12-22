/**
 * The Inbox's Being built group (gx-chat-core `extras::being_built`, the dock's `beingBuilt`): the
 * Live pages the user asked for that are not shown yet, plus active work items (`kind: "work"`).
 * Its header folds open in place like Snoozed and Recent, and each entry under it shows a state
 * dot, its title with its short age (and the agent's icon on a task) at the line's end, the
 * worker's progress line, and Restart and Drop on a stopped page. A press on the row opens the
 * user's whole message in a sheet over the chat (`ReadingSheet`).
 * The phone only lays out what the core gives; an older core sends no `beingBuilt` and nothing
 * is drawn.
 *
 * CDXC:Coordinators 2026-12-07 DECISION: User (Q750, "Yes, same on the phone"): the phone's Being
 * built matches the desktop's. A page that is simply being built shows no state (the group's header
 * says it), and the group opens in place in the Inbox instead of a sheet. The fold follows the
 * core's `open`. Read message's sheet is the 2026-12-08 decision in gx-chat-core
 * `extras/being_built_reading.rs`.
 *
 * CDXC:Coordinators 2026-12-08 DECISION: User picked A on "Being built row options": "name of the
 * thread doing the work isn't important in most cases so let's hide it" and "the minutes since asked
 * can be moved". The grey line under the words is gone; the core's short `age` ("33m", "2h") sits at
 * the title line's end with the agent's icon beside it. The phone does not show the thread's name
 * (no hover here); the desktop has it in the age's tooltip.
 * SEE-ALSO: the main repo's server/src/coordinators/coming_pages.rs (the pages) and
 * apps/desktop/src/app/native_chat/being_built.rs (the desktop's group), and gx-chat-core
 * `extras/being_built.rs` (the state dot's decision: pink, `askColor`, while it waits on the user).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedText } from '../../../broadcast/wasmMask';
import { CountBadge } from '../../../components/common/CountBadge';
import type { ChatDocument, SentHistoryItem } from '../../rust/document';
import type { RustChat } from '../../rust/useRustChat';
import { MenuSheet } from '../composer/MenuSheet';
import { Sheet } from '../composer/Sheet';
import { TranscriptEnvProvider, useForkFromMessage, type TranscriptEnv } from '../transcript/context';
import { DOCK_HEADER_PAD_R, DockHeaderEnd } from './InboxPings';
import { InboxRowIcon, inboxRow } from './InboxRow';
import { animateNextFold } from '../transcript/foldMotion';
import { Markdown } from '../transcript/markdown/Markdown';
import { strengthenedText } from '../transcript/textStrength';
import { useDropWaitingReply, useQuestionReplyOwner } from '../transcript/QuestionReply';
import { PROSE_LINE, PROSE_SIZE, themedStyles, useTranscriptTheme } from '../transcript/theme';
import { AgentMark } from './agentMark';
import { askColor } from './askCard';
import { Glyph, type GlyphName } from './icons';
import { arr, isTrue, obj, str, type JsonRecord } from './json';
import type { ReplyDraftScope } from './replyDrafts';
import {
  runSentCardAction,
  sentCardActions,
  sentCardMenuRows,
  type SentCardActionKey,
  type SentCardContext,
} from './sentCardActions';
import { ToneButton } from './ToneCard';
import { openWorkReply } from './workItemParts';

/** The dock's Being built value, or null when nothing is being built. */
export function dockBeingBuilt(document: ChatDocument | null): JsonRecord | null {
  return obj(obj(document?.workDock)?.beingBuilt);
}

/** A row's icon and the gap after it: where a page's lines start, under its title. */
const LEAD = inboxRow.icon.width + inboxRow.line.gap;

function stateGlyph(icon: string): GlyphName {
  if (icon === 'half') return 'circle-half';
  if (icon === 'stop') return 'player-stop';
  return 'loader';
}

/**
 * The group beside Snoozed and Recent: its header, and while the core says it is open, its pages
 * (or the message one page was asked in) under it.
 */
export function BeingBuiltGroup({
  value,
  chat,
  scope,
  part,
  openOverride,
  onToggle,
}: {
  value: JsonRecord;
  chat: RustChat;
  scope: ReplyDraftScope | null;
  /** Only the header or only what is under it, for the Inbox's sticky headers (WorkCards.tsx). */
  part?: 'header' | 'body';
  openOverride?: boolean;
  onToggle?: () => void;
}) {
  const dispatch = chat.dispatch;
  const P = useTranscriptTheme();
  const styles = useStyles();
  const count = typeof value.count === 'number' ? value.count : 0;
  const toggle = obj(value.toggle);
  const open = openOverride ?? isTrue(value, 'open');
  const panel = obj(value.panel);
  const reading = obj(panel?.reading);
  const entries = arr(panel?.entries)
    .map(obj)
    .filter((entry): entry is JsonRecord => entry !== null);
  const send = (command: JsonRecord | null) => {
    if (command !== null) dispatch(command as never);
  };
  const header = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={str(value, 'countLabel')}
      accessibilityState={{ expanded: open }}
      style={({ pressed }) => [styles.row, styles.headEnd, pressed && { backgroundColor: P.ink(0.04) }]}
      onPress={() => {
        if (onToggle !== undefined) {
          onToggle();
          return;
        }
        animateNextFold();
        send(toggle);
      }}
    >
      <View style={styles.rowMain}>
        <Text style={styles.rowLabel} numberOfLines={1}>
          {str(value, 'label') || 'In progress'}
        </Text>
        <CountBadge count={count} light={P.light} />
      </View>
      <DockHeaderEnd open={open} />
    </Pressable>
  );
  const body = (
    <>
      <ReadingSheet reading={reading} chat={chat} scope={scope} />
      {open ? entries.map((entry) => <Entry key={str(entry, 'id')} entry={entry} send={send} />) : null}
    </>
  );
  if (part === 'header') return header;
  if (part === 'body') return body;
  return (
    <>
      {header}
      {body}
    </>
  );
}

/**
 * One row: its state dot, title (and where it stands, unless it is simply being built) with its
 * short age, the worker's progress line, then Restart and Drop on a stopped one. A press on the row
 * opens the message (core `open`).
 *
 * CDXC:Coordinators 2026-12-08 SEE-ALSO: the user's A "Light touch" + C "State dot" pick lives in
 * the main repo's packages/gx-chat-core/src/extras/being_built.rs; the desktop draws the same row in
 * apps/desktop/src/app/native_chat/being_built.rs.
 */
function Entry({ entry, send }: { entry: JsonRecord; send: (command: JsonRecord | null) => void }) {
  const P = useTranscriptTheme();
  const styles = useStyles();
  // A core from before `dot` sends none: the row keeps its icon and its Read message button.
  const dot = typeof entry.dot === 'string' ? entry.dot : null;
  // The thread doing the work opens when there is one (core `thread`; null without a thread or
  // from an older core), else the message.
  const thread = obj(entry.thread);
  const open = thread ?? obj(entry.open);
  const waiting = dot === 'waiting';
  const dotColor = waiting ? askColor(P.light) : dot === 'stopped' ? P.cardMuted : P.alert.tip;
  // Restart and Drop on a stopped page (and Read message first from an older core).
  const buttons = [dot === null ? obj(entry.read) : null, ...arr(entry.buttons).map(obj)].filter(
    (button): button is JsonRecord => button !== null,
  );
  const agent = str(entry, 'agent');
  // A core from before `age` sends none: the old grey line (who · asked · why) shows, as it did.
  const age = typeof entry.age === 'string' ? entry.age : null;
  const meta = [str(entry, 'who'), str(entry, 'asked'), str(entry, 'why')].filter((part) => part.length > 0);
  // A core from before `stateShown` sends none: the state shows, as it did.
  const stateShown = entry.stateShown !== false;
  return (
    <Pressable
      accessibilityRole={open !== null ? 'button' : undefined}
      accessibilityLabel={[str(entry, 'title'), str(entry, 'dotLabel')].filter((part) => part.length > 0).join(', ')}
      disabled={open === null}
      style={({ pressed }) => [styles.entry, pressed && open !== null && { backgroundColor: P.ink(0.04) }]}
      onPress={() => {
        if (thread === null) animateNextFold();
        send(open);
      }}
    >
      <View style={inboxRow.line}>
        <InboxRowIcon>
          {dot !== null ? (
            <View style={[styles.dot, { backgroundColor: dotColor }]} />
          ) : (
            <Glyph name={str(entry, 'kind') === 'work' ? 'tool' : 'file'} size={13} color={P.cardMuted} />
          )}
        </InboxRowIcon>
        <View style={styles.titleWrap}>
          <Text style={styles.entryTitle} numberOfLines={2}>
            {str(entry, 'title')}
          </Text>
          {/* A coming Live page's "Page" tag (core `tag`; a core from before it sends none). */}
          {str(entry, 'tag').length > 0 ? (
            <View style={styles.tag}>
              <Text style={styles.tagText}>{str(entry, 'tag')}</Text>
            </View>
          ) : null}
        </View>
        {stateShown ? (
          <View style={styles.state}>
            {dot === null ? <Glyph name={stateGlyph(str(entry, 'stateIcon'))} size={13} color={P.cardMuted} /> : null}
            <Text style={styles.stateLabel}>{str(entry, 'stateLabel')}</Text>
          </View>
        ) : null}
        {age !== null && (age.length > 0 || agent.length > 0) ? (
          <View style={styles.age}>
            {agent.length > 0 ? <AgentMark icon={agent} size={12} /> : null}
            {age.length > 0 ? <Text style={styles.ageText}>{age}</Text> : null}
          </View>
        ) : null}
      </View>
      {str(entry, 'ask').length > 0 ? (
        <Text
          style={[dot !== null ? styles.progress : styles.ask, waiting && { color: askColor(P.light) }]}
          numberOfLines={1}
        >
          {str(entry, 'ask')}
        </Text>
      ) : null}
      {age === null ? (
        <View style={styles.meta}>
          {agent.length > 0 ? <AgentMark icon={agent} size={12} /> : null}
          <Text style={styles.metaText}>{meta.join(' · ')}</Text>
        </View>
      ) : null}
      {buttons.length > 0 ? (
        <View style={styles.buttons}>
          {buttons.map((button) => (
            <ToneButton
              key={str(button, 'label')}
              label={str(button, 'label')}
              kind="secondary"
              onPress={() => {
                animateNextFold();
                send(obj(button.command));
              }}
            />
          ))}
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Read message: the Inbox's sheet (the dock ask sheet's look, `WorkCards.tsx`) with the user's whole message, its
 * pictures each on a line of their own so they draw as the chat's picture strip, and at its bottom right Mention (the
 * Reply sheet pings use, the message's reference put before the words), Jump to message and the ⋯ of a History card
 * (`sentCardActions.ts`). Mention and the ⋯'s rows close the sheet; on iOS what they open waits for it to go.
 * CDXC:Coordinators 2026-12-08 SEE-ALSO: the user's decision is in gx-chat-core `extras/being_built_reading.rs`.
 */
function ReadingSheet({
  reading,
  chat,
  scope,
}: {
  reading: JsonRecord | null;
  chat: RustChat;
  scope: ReplyDraftScope | null;
}) {
  const theme = useTranscriptTheme();
  const styles = useStyles();
  const dispatch = chat.dispatch;
  const owner = useQuestionReplyOwner();
  const fork = useForkFromMessage();
  // The last message stays drawn while the sheet slides away.
  const [shown, setShown] = useState<JsonRecord | null>(reading);
  useEffect(() => {
    if (reading !== null) setShown(reading);
  }, [reading]);
  const [menuOpen, setMenuOpen] = useState(false);
  const afterDismiss = useRef<(() => void) | null>(null);
  useDropWaitingReply(afterDismiss);
  const env = useMemo<TranscriptEnv>(
    () => ({ dispatch, theme, simple: false, workOpen: false, filePreviews: false, mutedThinking: false, main: false }),
    [dispatch, theme],
  );
  const value = reading ?? shown;
  const message = obj(value?.message);
  const body = str(message, 'text');
  const pageChange = obj(message?.pageChange);
  const pageChangeLabel = str(pageChange, 'label') || str(pageChange, 'title');
  const pageChangeUrl = str(obj(pageChange?.page), 'url');
  const pageChangeId = str(pageChange, 'pageId');
  const close = obj(value?.close);
  const mention = obj(value?.mention);
  // `mention` is a key the chat core keeps real (contract: link addresses), so its label is masked here.
  const mentionLabel = useWasmMaskedText(str(mention, 'label'));
  const jump = obj(value?.jump);
  const item = obj(value?.item) as SentHistoryItem | null;
  const document = chat.state?.document;
  const cardContext: SentCardContext = {
    dispatch,
    fork,
    canFork: fork !== null && document?.forkFromMessageAvailable === true,
    canRewind: document?.rewindAvailable === true && document?.rewindEnabled === true,
    draft: chat.state?.composer.text ?? '',
  };
  const actions = item !== null ? sentCardActions(item, cardContext) : [];
  /** Closes the sheet, then runs `then` once it has gone (iOS) or at once (Android). */
  const closeThen = (then: (() => void) | null) => {
    if (close !== null) dispatch(close as never);
    if (then === null) return;
    if (Platform.OS === 'ios') afterDismiss.current = then;
    else then();
  };
  return (
    <Sheet
      visible={reading !== null}
      onClose={() => closeThen(null)}
      onDismissed={() => {
        const run = afterDismiss.current;
        afterDismiss.current = null;
        setShown(null);
        run?.();
      }}
      title={str(value, 'title')}
      subtitle={str(value, 'age')}
      maxHeight="85%"
    >
      {value !== null ? (
        <TranscriptEnvProvider value={env}>
          <ScrollView style={styles.readingScroll} contentContainerStyle={styles.readingBody}>
            {pageChangeLabel.length > 0 ? (
              <Pressable
                accessibilityRole={pageChangeUrl.length > 0 || pageChangeId.length > 0 ? 'button' : undefined}
                accessibilityLabel={pageChangeLabel}
                disabled={pageChangeUrl.length === 0 && pageChangeId.length === 0}
                onPress={() => {
                  if (pageChangeUrl.length > 0) {
                    closeThen(() => dispatch({ type: 'openMarkdownLink', href: pageChangeUrl, external: false }));
                  } else if (pageChangeId.length > 0) {
                    closeThen(() => dispatch({ type: 'openResource', id: pageChangeId }));
                  }
                }}
                style={({ pressed }) => [
                  styles.pageChangeChip,
                  { backgroundColor: theme.ink(pressed ? 0.12 : theme.light ? 0.05 : 0.08) },
                ]}
              >
                <Glyph name="file" size={12} color={theme.muted} />
                <Text numberOfLines={1} style={[styles.pageChangeText, { color: theme.muted }]}>
                  {pageChangeLabel}
                </Text>
              </Pressable>
            ) : null}
            {message !== null && body.length > 0 ? (
              <View accessibilityLabel={`your message: ${body.slice(0, 2000)}`}>
                <Markdown
                  text={body}
                  realText={typeof message.realText === 'string' ? message.realText : undefined}
                  references={message.markdownReferences}
                  color={strengthenedText(theme.prose, 0, theme.light)}
                  codeColor={theme.primary}
                  breaks
                  selectable
                  strips
                />
              </View>
            ) : null}
          </ScrollView>
          <View style={styles.readingFoot}>
            {mention !== null ? (
              <ToneButton
                label={mentionLabel || 'Mention'}
                icon="message-plus"
                kind="secondary"
                onPress={() => {
                  const reply = obj(mention.reply);
                  if (reply !== null) closeThen(() => openWorkReply(reply, owner, scope));
                }}
              />
            ) : null}
            {jump !== null ? (
              <ToneButton
                label={str(jump, 'label') || 'Jump to message'}
                icon="arrow-up-right"
                kind="secondary"
                onPress={() => {
                  const command = obj(jump.command);
                  // The core closes the sheet with the jump.
                  if (command !== null) dispatch(command as never);
                }}
              />
            ) : null}
            {actions.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="More actions"
                onPress={() => setMenuOpen(true)}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.more,
                  { backgroundColor: pressed ? theme.neutralFillPressed : theme.neutralFill },
                ]}
              >
                <Glyph name="dots" size={14} color={theme.foreground} />
              </Pressable>
            ) : null}
          </View>
          <MenuSheet
            rows={menuOpen ? sentCardMenuRows(actions) : null}
            onClose={() => setMenuOpen(false)}
            onCommand={(command) => {
              const key = command.sentCardAction as SentCardActionKey | undefined;
              if (key === undefined || item === null) return;
              closeThen(() => runSentCardAction(key, item, cardContext));
            }}
          />
        </TranscriptEnvProvider>
      ) : null}
    </Sheet>
  );
}

const useStyles = themedStyles((P) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  headEnd: { paddingRight: DOCK_HEADER_PAD_R },
  rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowLabel: { fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.muted },
  entry: { paddingVertical: 6, paddingHorizontal: 8, gap: 2, borderRadius: 8 },
  titleWrap: { ...inboxRow.title, flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  entryTitle: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: PROSE_SIZE,
    lineHeight: PROSE_LINE,
    color: P.foreground,
  },
  state: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stateLabel: { fontSize: 13, lineHeight: PROSE_LINE, color: P.cardMuted },
  tag: { marginTop: 2, paddingHorizontal: 6, borderRadius: 999, borderWidth: 1, borderColor: P.ink(0.14) },
  tagText: { fontSize: 11, lineHeight: 16, color: P.cardMuted },
  age: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  ageText: { fontSize: 12, lineHeight: PROSE_LINE, color: P.cardMuted },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  // User: the progress line under an In progress row "more dimmed" (as on the computer).
  progress: { paddingLeft: LEAD, fontSize: 13, lineHeight: 19, color: P.cardMuted, opacity: 0.7 },
  ask: { paddingLeft: LEAD, fontSize: PROSE_SIZE, lineHeight: PROSE_LINE, color: P.prose },
  meta: { paddingLeft: LEAD, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  metaText: { fontSize: 12.5, lineHeight: 19, color: P.cardMuted, flexShrink: 1 },
  buttons: { paddingLeft: LEAD, flexDirection: 'row', gap: 6, paddingTop: 4 },
  readingScroll: { flexGrow: 0 },
  readingBody: { paddingHorizontal: 16, paddingBottom: 12, gap: 6 },
  pageChangeChip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  pageChangeText: { fontSize: 12, lineHeight: 16, flexShrink: 1 },
  readingFoot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: P.ink(0.08),
  },
  more: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
}));
