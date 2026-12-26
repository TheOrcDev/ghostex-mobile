/**
 * Catch up through the Inbox of every project, kept beside the lists it runs over (`store.ts`): `screens/inbox/` draws
 * it, `run.ts` has its rules. An answer waits out its Undo on its computer, as in the list.
 */

import { changePageAnswer } from './pageActions';
import { create } from 'zustand';

import { randomUuid } from '../chat/rust/host-records';
import { clearToast, showToast } from '../components/common/appToast';
import { InboxCopy } from '../copy';
import { ownerAnswer } from './approvals';
import { inboxItemKey, type InboxItem } from './list';
import { onPageSent } from './pageSent';
import { InboxRun, sameStep, type InboxMark, type InboxRunEntry, type InboxRunKind, type InboxStepId } from './run';
import {
  UNDO_MS,
  currentInbox,
  inboxRestores,
  onInboxListChange,
  restoreInboxItem,
  sendInboxAnswer,
  takeBackInboxAnswer,
} from './store';

/** `run` is replaced on every change, never changed in place. */
export const useInboxRunStore = create<{ run: InboxRun | null }>()(() => ({ run: null }));

export const inboxRun = (): InboxRun | null => useInboxRunStore.getState().run;

type Sent = { machineId: string; projectId: string; item: InboxItem; answerId: string };
/** What an Undo takes back on its computers, under the name the run has for it; `until` is when it goes out. */
type Held = { name: string; answers: Sent[]; until: number };
let held: Held[] = [];
let stopFollowing: (() => void) | null = null;
/** While answers leave the list one by one: an item still in it would read as one that did not go through. */
let sending = false;

function hold(run: InboxRun | null): void {
  useInboxRunStore.setState({ run });
  if (run === null) {
    stopFollowing?.();
    stopFollowing = null;
    held = [];
  } else {
    stopFollowing ??= onInboxListChange(follow);
  }
}

function follow(): void {
  if (!sending) change((run) => run.sync(currentInbox()));
}

function change(change: (run: InboxRun) => void): void {
  const run = inboxRun()?.copy();
  if (run === undefined) return;
  change(run);
  useInboxRunStore.setState({ run });
}

/**
 * Catch up: the start, or the item itself when there is only one. What is finished has one of its own, over all of it
 * or `within` one project, and opens its first item right away. False with nothing to go through.
 */
export function startInboxRun(kind: InboxRunKind = 'main', within: string | null = null): boolean {
  const list = currentInbox();
  const run = InboxRun.over(list, kind, within);
  if (run.entries.length === 0) {
    showToast(InboxCopy.caughtUp);
    return false;
  }
  hold(null);
  hold(run);
  return true;
}

/** What a row's menu writes to the agent with, once its item is on screen. */
export type InboxWrite = 'reply' | 'askForChanges';
let write: { on: InboxStepId; with: InboxWrite } | null = null;

/** The box the item that just came on screen was opened for. */
export function takeInboxWrite(on: InboxStepId | null): InboxWrite | null {
  const wanted = write !== null && sameStep(write.on, on) ? write.with : null;
  write = null;
  return wanted;
}

/**
 * A row tapped in the Inbox: its item, with the box to write in for `writing`, and Catch up goes on from it. False for
 * one Catch up does not go through (an answer that was not sent) or that just left the list.
 */
export function openInInboxRun(id: InboxStepId, writing: InboxWrite | null = null): boolean {
  const fromList = inboxRun() === null;
  if (fromList) {
    const list = currentInbox();
    const finished = list.shown.some(({ machineId, finished }) =>
      finished.some((item) => inboxItemKey(machineId, item) === id.item),
    );
    const run = InboxRun.over(list, finished ? 'finished' : 'main');
    if (!run.opens(id)) return false;
    hold(run);
  }
  change((run) => {
    run.fromList ||= fromList;
    run.open(id);
  });
  write = writing === null ? null : { on: id, with: writing };
  return true;
}

export function stopInboxRun(): void {
  hold(null);
}

/** Nothing is left below the row it was opened from: the Inbox is back, with the last answer's Undo in a notice. */
export function endInboxRunAtList(masked: (text: string) => string): void {
  const undo = inboxRun()?.undoable ?? null;
  const last = held.find(({ name }) => name === undo?.sent);
  const durationMs = (last?.until ?? 0) - Date.now();
  stopInboxRun();
  if (undo === null || last === undefined || durationMs <= 0) return;
  const toast = showToast(masked(undo.words), {
    durationMs,
    action: {
      label: InboxCopy.undo,
      onPress: () => {
        clearToast(toast);
        for (const { machineId, item, answerId } of last.answers) void takeBackInboxAnswer(machineId, item, answerId);
      },
    },
  });
}

export function changeInboxRun(run: (run: InboxRun) => void): void {
  change(run);
}

/** Later: the item stays in the Inbox and the run goes on. */
export function putOffInboxItem(on: InboxStepId): void {
  if (!sameStep(inboxRun()?.current ?? null, on)) return;
  change((run) => run.take('later', InboxCopy.later, null));
}

export function skipInboxProject(project: string): void {
  change((run) => run.skip(project));
}

/**
 * Marks what is on screen and sends what `commandOf` gives for each of its items. `on` is what the reader saw: a tap
 * that lands after something else came up does nothing.
 */
export function answerInInboxRun(
  on: InboxStepId,
  mark: InboxMark,
  label: string,
  commandOf: (item: InboxItem) => unknown,
  /** An answer that goes on in its chat, which opens now: there is no Undo to wait out. */
  inChat = false,
): void {
  const run = inboxRun();
  if (run === null || !sameStep(run.current, on)) return;
  answerEach(run, run.taken(), commandOf, label, inChat, (next, name) => next.take(mark, label, name));
}

/** Clear all of the Catch up through what is finished: all of it is seen, behind one Undo. */
export function clearInboxRun(): void {
  const run = inboxRun();
  if (run === null) return;
  const label = InboxCopy.read;
  answerEach(run, run.clearable(), (item) => item.read, label, false, (next, name) => next.clear(label, name));
}

function answerEach(
  run: InboxRun,
  entries: readonly InboxRunEntry[],
  commandOf: (item: InboxItem) => unknown,
  label: string,
  inChat: boolean,
  take: (next: InboxRun, name: string) => void,
): void {
  const taken = entries.flatMap((entry) => {
    const project = run.project(entry.project);
    const command = commandOf(entry.item);
    return project === undefined || typeof command !== 'object' || command === null
      ? []
      : [{ project, item: entry.item, command, answerId: randomUuid() }];
  });
  if (taken.length === 0) return;
  const atOnce = inChat || taken.some(({ command }) => ownerAnswer(command) !== null);
  const name = randomUuid();
  const answers = taken.map(({ project: { machineId, projectId }, item, answerId }) => ({
    machineId,
    projectId,
    item,
    answerId,
  }));
  if (!atOnce) held.push({ name, answers, until: Date.now() + UNDO_MS });
  change((next) => {
    take(next, name);
    if (atOnce) next.undoOver(name, () => false);
  });
  if (!atOnce) {
    // It goes out now; what Restore brings back keeps its Undo after that.
    setTimeout(
      () =>
        change((next) => next.undoOver(name, (mark) => answers.every(({ machineId }) => comesBack(machineId, mark)))),
      UNDO_MS,
    );
  }
  sending = true;
  for (const { project, item, command, answerId } of taken) {
    const reply = (command as { text?: unknown }).text;
    const words = typeof reply === 'string' ? { label, reply } : { label };
    void sendInboxAnswer(project, item, command, words, answerId, atOnce ? 0 : UNDO_MS).then((went) => {
      if (!went) change((next) => next.undoFailed(name));
    });
  }
  sending = false;
  follow();
}

/** The run after its computers brought items back. */
function broughtBack(): void {
  change((run) => {
    run.undoLanded();
    run.sync(currentInbox());
  });
}

/** Takes the last thing back, and brings the reader back to it. */
export function undoInInboxRun(): void {
  let name: string | null = null;
  change((run) => (name = run.undo()));
  const last = held.find((one) => one.name === name);
  if (last === undefined) return;
  held = held.filter((one) => one !== last);
  const waits = last.until > Date.now();
  void Promise.all(
    last.answers.map(({ machineId, projectId, item, answerId }) =>
      waits
        ? takeBackInboxAnswer(machineId, item, answerId)
        : restoreInboxItem({ machineId, projectId }, item, null),
    ),
  ).then(broughtBack);
}

/** Whether the computer can make open again what was only seen, snoozed or dismissed. */
function comesBack(machineId: string, mark: InboxMark | null): boolean {
  const can = inboxRestores(machineId);
  if (mark === 'read') return can.seen;
  return (mark === 'snoozed' || mark === 'notNeeded') && can.closed;
}

/** Why a done item cannot be open again, or null where Restore makes it so. An approval has reached its agent, and so has an answer without a page to change it on. */
export function whyNotRestored(run: InboxRun, entry: InboxRunEntry): string | null {
  const machineId = run.project(entry.project)?.machineId ?? '';
  if (comesBack(machineId, entry.mark)) return null;
  // An answered page: its answer is taken back, to change it and send it again.
  if (entry.mark === 'answered' && entry.item.pageMenu !== null && inboxRestores(machineId).answers) return null;
  switch (entry.mark) {
    case 'approved':
      return InboxCopy.staysApproved;
    case 'answered':
      return InboxCopy.staysAnswered;
    default:
      return InboxCopy.staysClosed;
  }
}

/** Restore on a done item: it is open and counted again, on every device. */
export function restoreInInboxRun(key: string): void {
  const run = inboxRun();
  const entry = run?.entry(key);
  const project = entry === undefined ? undefined : run?.project(entry.project);
  if (run === null || entry === undefined || project === undefined) return;
  const { mark, item } = entry;
  if (mark === null || whyNotRestored(run, entry) !== null) return;
  let answerId: string | null = null;
  held = held.flatMap((one) => {
    const own = one.answers.find((sent) => inboxItemKey(sent.machineId, sent.item) === key);
    if (own === undefined) return [one];
    if (one.until > Date.now()) answerId = own.answerId;
    const answers = one.answers.filter((sent) => sent !== own);
    return answers.length === 0 ? [] : [{ ...one, answers }];
  });
  change((next) => next.restore(key));
  const back =
    mark === 'answered' && item.pageMenu !== null
      ? changePageAnswer(project.machineId, item.pageMenu.id, false, (put) => {
          if (put) change((next) => next.restoreFailed(key, mark));
        })
      : restoreInboxItem(project, item, answerId);
  void back.then((went) => {
    if (went) broughtBack();
    else change((next) => next.restoreFailed(key, mark));
  });
}

onPageSent(({ pageId, state }) => {
  if (inboxRun() === null) return;
  if (state === 'onItsWay') change((run) => run.pageSent(pageId));
  else if (state === 'notSent') change((run) => run.pageNotSent(pageId));
  else if (state === 'unchanged') change((run) => run.pageUnchanged(pageId));
});
