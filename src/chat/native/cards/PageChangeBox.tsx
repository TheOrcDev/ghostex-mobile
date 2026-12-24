/**
 * A Live page's "Ask for changes" on the phone: the app's own chat box, drawn under the page in place of the
 * page's text box, for the chat the request goes to, and the sending of what it wrote.
 *
 * The page asks for the box (`askChanges`, pageSheetScript.ts) and brings the reader's answers so far, which go
 * along with the request. Send closes the sheet on the tap; {@link sendWhenReady} then waits for the pictures and
 * files still on their way and hands the request to the phone's queue (pageAnswers.ts).
 *
 * CDXC:LivePages 2026-12-24 WHY:
 * The page's HTML comes from an agent. It never hears what is typed, picked or attached here, and which chat the box belongs to comes from the computer (`readVisualPageSource`), not from the page's message.
 * SEE-ALSO: apps/desktop/src/app/page_change_box.rs in the Ghostex repo, the same box on the desktop and the web.
 */

import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { showToast } from '../../../components/common/appToast';
import { Masked } from '../../../broadcast/Masked';
import { useInventoryStore } from '../../../inventory/store';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { machineTargetFor } from '../../../screens/terminal-screen/session-lookups';
import type { ComputerAddress } from '../../../webPreview/machineLinks';
import { toastKindOfLevel } from '../ChatToast';
import type { ChatViewRequest } from '../../rust/effects';
import { acquireRustChatHost, type RustChatTarget } from '../../rust/host';
import { chatMachineLink } from '../../rust/machine-link';
import { useRustChat } from '../../rust/useRustChat';
import { NativeComposer } from '../composer/NativeComposer';
import { themedStyles } from '../transcript/theme';
import { notePageChange, queuePageChange } from './pageAnswers';

/** How long a sent request waits for its files before its words go back to the box. */
const GIVE_UP_AFTER_MS = 10 * 60_000;
/** After the request went (or failed), long enough for the box's own draft to be stored. */
const LINGER_MS = 3_000;
const STATUS_TIMEOUT_MS = 10_000;

/** What goes along with the request: the reader's answers so far, as the page sent them. */
export type PageChangeAnswers = Record<string, unknown>;

/** The page a change is asked of, and the chat it goes to. */
export type PageChangePlace = {
  machine: MachineConnectionTarget;
  page: ComputerAddress;
  pageId: string;
  target: RustChatTarget;
  /** "PM v2 · working", from the computer. */
  hint: string;
  /** An earlier request of this page that was not sent. */
  unsent: { note: string; reason: string } | null;
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The phone's name for the chat `changeTarget` names, on whichever of its computers lists it. */
function chatOfTarget(machine: MachineConnectionTarget, status: Record<string, unknown>): RustChatTarget | null {
  const wanted = record(status.changeTarget);
  const own = { projectId: text(status.projectId), sessionId: text(status.sessionId) };
  const named = { projectId: text(wanted.projectId), sessionId: text(wanted.sessionId) };
  if (wanted.sameComputer === true && named.projectId && named.sessionId) return { machine, ...named };
  const ref = `${text(wanted.serverId)}:${named.projectId}:${named.sessionId}`;
  for (const [machineId, inventory] of Object.entries(useInventoryStore.getState().inventoriesByMachineId)) {
    if (!inventory?.summary?.sessions.some((session) => session.globalRef === ref)) continue;
    const elsewhere = machineTargetFor(machineId);
    if (elsewhere !== null) return { machine: elsewhere, ...named };
  }
  // Its computer is none of the phone's: the chat that made the page, on the page's computer.
  return own.projectId && own.sessionId ? { machine, ...own } : null;
}

/** Which chat a change request of the page goes to; null when the page keeps its own box. */
export async function pageChangePlace(
  machine: MachineConnectionTarget,
  page: ComputerAddress,
  pageId: string,
): Promise<PageChangePlace | null> {
  const answer = await chatMachineLink(machine).rpc('readVisualPageSource', { pageId }, STATUS_TIMEOUT_MS);
  if (answer.error !== null) return null;
  const status = record(answer.result);
  if (status.canAskForChanges !== true) return null;
  const chat = chatOfTarget(machine, status);
  if (chat === null) return null;
  const unsent = record(status.changeUnsent);
  return {
    machine,
    page,
    pageId,
    target: { ...chat, pageBox: pageId },
    hint: text(record(status.target).hint),
    unsent: text(unsent.note) ? { note: text(unsent.note), reason: text(unsent.reason) } : null,
  };
}

/** The page's answers so far in its message (`draft`, `pickedSoFar`, `images`), and nothing else of it. */
export function answersOf(value: unknown): PageChangeAnswers {
  const { draft, pickedSoFar, images } = record(value);
  return { draft, pickedSoFar, images };
}

/**
 * Follows a sent request after the sheet closed: the chat core hands its text over once its files are in, and it
 * goes to the phone's queue. A file that could not be attached, or that takes too long, leaves the words in the box.
 */
function sendWhenReady(place: PageChangePlace, title: string, answers: PageChangeAnswers): void {
  const { machine, page, pageId, target } = place;
  const { host, release } = acquireRustChatHost(target);
  let over = false;
  const finish = (): void => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    stop();
    setTimeout(release, LINGER_MS);
  };
  const failed = (why: string): void => {
    if (over) return;
    notePageChange(machine, pageId, title, false);
    showToast(`${why} Open the page's Ask for changes to try again.`, { error: true, title: 'Change request not sent' });
    finish();
  };
  const timer = setTimeout(() => failed('Its files took too long.'), GIVE_UP_AFTER_MS);
  const stop = host.onViewRequest((request: ChatViewRequest) => {
    if (request.kind !== 'hostAction') return;
    if (request.action === 'pageChangeFailed') failed('A file could not be attached.');
    if (request.action !== 'pageChangeReady') return;
    const { text: note, changeId } = record(request.params);
    if (typeof note !== 'string' || typeof changeId !== 'string') return;
    queuePageChange(machine, page, pageId, JSON.stringify({ ...answers, changeId, note }), title, { id: changeId, note });
    finish();
  });
  notePageChange(machine, pageId, title, true);
}

export type PageChangeBoxProps = {
  place: PageChangePlace;
  title: string;
  answers: PageChangeAnswers;
  /** The most height the box may take, its header included. */
  room: number;
  /** Bumped each time the page asks for the box: the field takes the keyboard. */
  focusRequestId: number;
  /** Send was tapped: close the page now. */
  onSent: () => void;
  onCancel: () => void;
};

/** Between the header and the page's edge, and the line under the header. */
const HEADER_HEIGHT = 62;
/** The box is not the chat's screen: nothing in it leads elsewhere in the app. */
const NO_HOST_ACTIONS: readonly string[] = [];

export function PageChangeBox({
  place,
  title,
  answers,
  room,
  focusRequestId,
  onSent,
  onCancel,
}: PageChangeBoxProps) {
  const styles = useStyles();
  const chat = useRustChat(place.target);
  const latest = useRef({ place, title, answers, onSent });
  latest.current = { place, title, answers, onSent };
  const [failure, setFailure] = useState(place.unsent?.reason ?? '');

  const { onViewRequest, composer } = chat;
  useEffect(
    () =>
      onViewRequest((request: ChatViewRequest) => {
        if (request.kind === 'toast') {
          const kind = toastKindOfLevel(request.level);
          showToast(request.message, {
            error: request.level === 'error',
            ...(request.title !== undefined ? { title: request.title } : {}),
            ...(kind !== undefined ? { kind } : {}),
          });
        } else if (request.kind === 'hostAction' && request.action === 'pageChangeSent') {
          const now = latest.current;
          sendWhenReady(now.place, now.title, now.answers);
          now.onSent();
        }
      }),
    [onViewRequest],
  );

  // The words of an earlier request that was not sent come back, unless the box holds newer ones.
  const restored = useRef(false);
  const ready = chat.state?.composer.ready === true;
  useEffect(() => {
    if (!ready || composer === null || restored.current) return;
    restored.current = true;
    const note = latest.current.place.unsent?.note ?? '';
    if (note.length > 0 && (chat.state?.composer.text ?? '').trim().length === 0) composer.replace(note);
  }, [ready, composer, chat.state]);

  const picks = Object.keys(record(answers.pickedSoFar)).length;
  const carries =
    picks === 0
      ? 'The new version takes this page’s place.'
      : picks === 1
        ? 'Your pick carries over when replaced.'
        : `Your ${picks} picks carry over when replaced.`;
  return (
    <View style={styles.box}>
      <View style={styles.header}>
        <View style={styles.words}>
          <Text numberOfLines={1} style={styles.title}>
            Ask for changes
            {place.hint.length > 0 ? (
              <Text style={styles.hint}>
                {' · '}
                <Masked text={place.hint} />
              </Text>
            ) : null}
          </Text>
          <Text
            numberOfLines={2}
            style={[styles.note, failure.length > 0 && styles.failure]}
            accessibilityRole={failure.length > 0 ? 'alert' : undefined}
          >
            {failure.length > 0 ? `Not sent: ${failure}` : carries}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            setFailure('');
            onCancel();
          }}
          style={styles.cancel}
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
      <NativeComposer
        pageBox
        chat={chat}
        projectId={place.target.projectId}
        sessionId={place.target.sessionId}
        focusRequestId={focusRequestId}
        hostActions={NO_HOST_ACTIONS}
        onHostAction={(action, params) => {
          if (action === 'toast') showToast(text(params.message), { error: params.level === 'error' });
        }}
        room={Math.max(120, room - HEADER_HEIGHT)}
      />
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  box: { borderTopWidth: 1, borderTopColor: P.border, backgroundColor: P.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 8,
    paddingTop: 8,
    paddingBottom: 6,
  },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: P.foreground, fontSize: 14, fontWeight: '600', includeFontPadding: false },
  hint: { color: P.muted, fontWeight: '400' },
  note: { color: P.muted, fontSize: 12, includeFontPadding: false },
  failure: { color: P.light ? '#b42318' : '#f0a3a3' },
  cancel: { minHeight: 36, paddingHorizontal: 10, justifyContent: 'center' },
  cancelText: { color: P.primary, fontSize: 13 },
}));
