/**
 * A Live page's answers (Send answers, Send to agent, Skip all, Archive) and its "Ask for changes"
 * that the page sheet took from the page so the sheet closes on the tap: kept in the phone's storage
 * until gxserver took them, posted to the page's `/visual/<id>/answers` or `/request-changes` right
 * away, tried again while the computer is unreachable or busy, and again whenever the link to that
 * computer comes back or the app starts.
 *
 * CDXC:LivePages 2026-12-24 DECISION:
 * User: "When I ask for a change on a live page and then click Send, I wanted to optimistically update
 * and just close the live page instantly." The page hands the request over (`__ghostexHostChange`) and
 * the sheet closes on the tap. What the user wrote is never lost: gxserver keeps the words of a request
 * it refused in the page's own box, and an alert shows them with Copy when the page can't.
 *
 * CDXC:PendingActions 2026-12-07 DECISION:
 * User: "PLEASE AGAIN MAKE SURE WHEN I CLICK ON THE SEND BUTTON END OF A LIVE PAGE IT CLOSES THE LIVE
 * PAGE INSTANTLY!!". The page hands its answers over (`__ghostexHostSubmit`, pageSheetScript.ts) and the
 * sheet closes at once, instead of waiting for gxserver's reply, which a busy computer gave after more
 * than 15 seconds. The phone shows no pending row (the desktop's sidebar has it); answers gxserver
 * refuses for good say so in a toast. JavaScript only, so it ships over the air.
 * SEE-ALSO: apps/desktop/src/app/pending_actions.rs (the desktop's queue),
 * server/src/visual_pages/theme.rs (`handOff` in the page API's submit).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';

import { GhostexNative } from '../../../../modules/ghostex-native/src';
import { showToast } from '../../../components/common/appToast';
import { showAlert } from '../../../components/common/dialog/alert';
import { noteAskedPage } from '../../../inbox/store';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { openComputerForward, type ComputerAddress } from '../../../webPreview/machineLinks';
import { localPreviewUrl } from '../../../webPreview/urls';
import { onRustChatHostStarted, openRustChatHostsForMachine } from '../../rust/host';

type PendingAnswers = {
  machine: MachineConnectionTarget;
  page: ComputerAddress;
  pageId: string;
  /** What the page posts to `/answers` (`{"answers": …}`), or to `/request-changes`. */
  body: string;
  /** A request for a change rather than answers: the page's id for it and the user's words. */
  change?: { id: string; note: string };
  /** The page's title, for the toast when gxserver refuses them. */
  title: string;
  queuedAt: number;
};

const STORAGE_PREFIX = 'ghostex.pageAnswers.pending.';
/** Apart from the answers, which an app from before change requests would post them as. */
const CHANGE_STORAGE_PREFIX = 'ghostex.pageChanges.pending.';
/** Android's storage takes about 2 MB in one entry; a request with larger pictures keeps its words. */
const MAX_STORED_CHARS = 1_500_000;
/** Answers whose computer was not reached again in this long are let go. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** Tries while the app runs before it waits for the link to come back or the next app start. */
const TRIES = 6;

const pending = new Map<string, PendingAnswers>();
/** Pages whose answers are being posted now, so a reconnect does not post them twice at once. */
const posting = new Set<string>();

const entryKey = ({ machine, pageId, change }: PendingAnswers): string =>
  `${machine.id}\u0000${pageId}${change ? `\u0000${change.id}` : ''}`;
const storageKey = ({ machine, pageId, change }: PendingAnswers): string =>
  `${change ? CHANGE_STORAGE_PREFIX : STORAGE_PREFIX}${encodeURIComponent(machine.id)}.${pageId}${change ? `.${change.id}` : ''}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a Live page's posted body only marks it seen (`{"answers": {"seen": true}}`), matching `page_action_kind`. */
function isSeenOnlyBody(body: string): boolean {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed) || !isRecord(parsed.answers)) return false;
    const answers = parsed.answers;
    if (answers.seen !== true) return false;
    for (const [key, value] of Object.entries(answers)) {
      if (key === 'seen') continue;
      if (value === null) continue;
      if (typeof value === 'string' && value.trim().length === 0) continue;
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function notifyPageSubmit(
  machineId: string,
  action:
    | { type: 'pageSubmitPending'; pageId: string; seenOnly: boolean; atMs: number }
    | { type: 'pageSubmitSettled'; pageId: string; seenOnly: boolean }
    | { type: 'pageSubmitFailed'; pageId: string; error: string }
    | { type: 'pageChangePending'; pageId: string; title: string; note: string; atMs: number }
    | { type: 'pageChangeSettled'; pageId: string }
    | { type: 'pageChangeFailed'; pageId: string; error: string },
): void {
  for (const host of openRustChatHostsForMachine(machineId)) {
    host.dispatch(action);
  }
}

function notifyPending(entry: PendingAnswers): void {
  if (entry.change) noteAskedPage(entry.pageId, 'onItsWay');
  notifyPageSubmit(entry.machine.id, pendingAction(entry));
}

/** What the open chats hear while `entry` is on its way. */
function pendingAction({ pageId, body, change, title, queuedAt }: PendingAnswers) {
  return change
    ? ({ type: 'pageChangePending', pageId, title, note: change.note, atMs: queuedAt } as const)
    : ({ type: 'pageSubmitPending', pageId, seenOnly: isSeenOnlyBody(body), atMs: queuedAt } as const);
}

/** Another request for the same page is still on its way: the page goes on showing that one. */
const anotherChangeWaits = ({ machine, pageId, change }: PendingAnswers): boolean =>
  change !== undefined &&
  [...pending.values()].some(
    (other) =>
      other.change !== undefined &&
      other.change.id !== change.id &&
      other.pageId === pageId &&
      other.machine.id === machine.id,
  );

function notifySettled(entry: PendingAnswers): void {
  if (anotherChangeWaits(entry)) return;
  const { machine, pageId, body, change } = entry;
  if (change) noteAskedPage(pageId, 'taken');
  if (change) notifyPageSubmit(machine.id, { type: 'pageChangeSettled', pageId });
  else notifyPageSubmit(machine.id, { type: 'pageSubmitSettled', pageId, seenOnly: isSeenOnlyBody(body) });
}

function notifyFailed(entry: PendingAnswers): void {
  if (anotherChangeWaits(entry)) return;
  const { machine, pageId, change } = entry;
  if (change) noteAskedPage(pageId, 'notSent');
  notifyPageSubmit(machine.id, { type: change ? 'pageChangeFailed' : 'pageSubmitFailed', pageId, error: '' });
}

/** Says that gxserver won't take `entry` as it is; `kept` when its words wait in the page's own box. */
function sayRefused({ title, change }: PendingAnswers, why: string, kept: boolean): void {
  const named = title ? `${title}. ${why}` : why;
  if (!change) {
    showToast(named, { error: true, title: 'Answers not sent' });
  } else if (kept) {
    showToast(`${named} What you wrote is kept on the page: open it and send it again.`, {
      error: true,
      title: 'Change request not sent',
    });
  } else {
    showAlert('Change request not sent', `${named}\n\nYou wrote:\n${change.note}`, [
      { text: 'Copy what I wrote', onPress: () => void Clipboard.setStringAsync(change.note) },
      { text: 'Close', style: 'cancel' },
    ]);
  }
}

onRustChatHostStarted((machineId, host) => {
  for (const entry of pending.values()) {
    if (entry.machine.id === machineId) host.dispatch(pendingAction(entry));
  }
});

function answersFromValue(value: unknown): PendingAnswers | null {
  if (!isRecord(value) || !isRecord(value.machine) || !isRecord(value.page)) return null;
  const { machine, page } = value;
  if (typeof machine.id !== 'string' || typeof machine.host !== 'string' || typeof machine.username !== 'string')
    return null;
  if (typeof machine.port !== 'number' || typeof page.remotePort !== 'number') return null;
  if ((page.scheme !== 'http' && page.scheme !== 'https') || typeof page.host !== 'string') return null;
  if (typeof page.path !== 'string' || typeof value.pageId !== 'string' || typeof value.body !== 'string') return null;
  if (typeof value.queuedAt !== 'number') return null;
  const { change } = value;
  if (change !== undefined && (!isRecord(change) || typeof change.id !== 'string' || typeof change.note !== 'string'))
    return null;
  return {
    machine: machine as MachineConnectionTarget,
    page: page as ComputerAddress,
    pageId: value.pageId,
    body: value.body,
    title: typeof value.title === 'string' ? value.title : '',
    queuedAt: value.queuedAt,
    ...(change === undefined ? {} : { change: { id: change.id as string, note: change.note as string } }),
  };
}

/** Each page's storage writes run one after another, so a removal never lands before its write. */
const storageQueue = new Map<string, Promise<void>>();

function queueStorage(key: string, write: () => Promise<void>): void {
  const next = (storageQueue.get(key) ?? Promise.resolve()).then(write).catch(() => undefined);
  storageQueue.set(key, next);
  void next.then(() => {
    if (storageQueue.get(key) === next) storageQueue.delete(key);
  });
}

function remove(entry: PendingAnswers): void {
  const id = entryKey(entry);
  if (pending.get(id) === entry) pending.delete(id);
  const key = storageKey(entry);
  queueStorage(key, () => AsyncStorage.removeItem(key));
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 1, 2, 4, 8, 16 seconds between tries. */
const retryDelay = (tries: number): number => Math.min(1000 * 2 ** Math.max(0, tries - 1), 30_000);

/**
 * Posts one page's kept answers until gxserver took them (or already had them), refused them for
 * good, or the tries ran out (the next connection or app start tries again).
 */
async function deliver(id: string): Promise<void> {
  if (posting.has(id)) return;
  posting.add(id);
  try {
    let lastError = '';
    for (let tries = 1; tries <= TRIES; tries++) {
      const entry = pending.get(id);
      if (entry === undefined) return;
      if (tries === 1) notifyPending(entry);
      let status: number | null = null;
      let error = '';
      let kept = false;
      try {
        const { localPort } = await openComputerForward(entry.machine, entry.page);
        const route = entry.change ? 'request-changes' : 'answers';
        const url = localPreviewUrl(entry.page.scheme, localPort, `/visual/${entry.pageId}/${route}`);
        const response = await fetch(url, { method: 'POST', body: entry.body });
        status = response.status;
        const answer: unknown = await response.json().catch(() => null);
        if (isRecord(answer) && typeof answer.error === 'string') error = answer.error;
        kept = isRecord(answer) && answer.kept === true;
      } catch {
        status = null;
      }
      // Newer answers for the same page came meanwhile: send those, from the first try.
      if (pending.get(id) !== entry) {
        tries = 0;
        continue;
      }
      // Taken or, for answers, taken before (409): settle optimistically so the row stays cleared. A
      // change request is refused with a 409: the page was answered or replaced, or its chat is closed.
      if (status !== null && ((status >= 200 && status < 300) || (status === 409 && !entry.change))) {
        remove(entry);
        notifySettled(entry);
        return;
      }
      if (status !== null && status < 500 && status !== 408 && status !== 429) {
        remove(entry);
        notifyFailed(entry);
        const again = entry.change ? 'Ghostex did not take it.' : 'Open the page again to send them.';
        sayRefused(entry, status === 404 ? 'The page is no longer on its computer.' : error || again, kept);
        return;
      }
      lastError = error || (status === null ? 'Could not reach the computer.' : 'Ghostex was busy.');
      if (tries < TRIES) await wait(retryDelay(tries));
    }
    const exhausted = pending.get(id);
    if (exhausted !== undefined) {
      notifyFailed(exhausted);
      const why = exhausted.change ? `${lastError} It is kept and goes out once the computer is back.` : lastError;
      showToast(exhausted.title ? `${exhausted.title}. ${why}` : why, {
        error: true,
        title: exhausted.change ? 'Change request not sent yet' : 'Answers not sent yet',
      });
    }
  } finally {
    posting.delete(id);
  }
}

/** The answers kept before this app run, read once and sent. */
const loaded: Promise<void> = (async () => {
  let keys: string[] = [];
  try {
    keys = (await AsyncStorage.getAllKeys()).filter(
      (key) => key.startsWith(STORAGE_PREFIX) || key.startsWith(CHANGE_STORAGE_PREFIX),
    );
  } catch {
    return;
  }
  for (const key of keys) {
    let entry: PendingAnswers | null = null;
    try {
      const raw = await AsyncStorage.getItem(key);
      entry = raw === null ? null : answersFromValue(JSON.parse(raw));
    } catch {
      entry = null;
    }
    if (entry === null || Date.now() - entry.queuedAt > MAX_AGE_MS) {
      queueStorage(key, () => AsyncStorage.removeItem(key));
      continue;
    }
    const id = entryKey(entry);
    if (!pending.has(id)) {
      pending.set(id, entry);
      void deliver(id);
    }
  }
})();

/**
 * Takes a page's answers from the sheet: kept at once (replacing earlier ones for the same page) and
 * posted afterwards. Returns before anything reaches the computer.
 */
export function queuePageAnswers(
  machine: MachineConnectionTarget,
  page: ComputerAddress,
  pageId: string,
  body: string,
  title: string,
): void {
  queue({ machine, page, pageId, body, title, queuedAt: Date.now() });
}

/**
 * Lets the Inbox and the open chats show the page as being changed from the tap on, while the request still waits
 * for its files (`PageChangeBox.tsx`), or (`asked` false) take that back.
 */
export function notePageChange(machine: MachineConnectionTarget, pageId: string, title: string, asked: boolean): void {
  noteAskedPage(pageId, asked ? 'onItsWay' : 'notSent');
  notifyPageSubmit(
    machine.id,
    asked
      ? { type: 'pageChangePending', pageId, title, note: '', atMs: Date.now() }
      : { type: 'pageChangeFailed', pageId, error: '' },
  );
}

/** Takes a page's request for a change from the sheet, the same way. */
export function queuePageChange(
  machine: MachineConnectionTarget,
  page: ComputerAddress,
  pageId: string,
  body: string,
  title: string,
  change: { id: string; note: string },
): void {
  queue({ machine, page, pageId, body, title, queuedAt: Date.now(), change });
}

function queue(entry: PendingAnswers): void {
  const id = entryKey(entry);
  // Deduplicate rapid double-taps while the exact same page submission is already posting.
  if (posting.has(id) && pending.get(id)?.body === entry.body) return;
  pending.set(id, entry);
  notifyPending(entry);
  const key = storageKey(entry);
  let raw = JSON.stringify(entry);
  if (entry.change && raw.length > MAX_STORED_CHARS) raw = JSON.stringify({ ...entry, body: withoutPictures(entry.body) });
  queueStorage(key, () => AsyncStorage.setItem(key, raw));
  void loaded.then(() => deliver(id));
}

/** A change request's body without the pictures it brings; gxserver refuses it then and keeps the words on the page. */
function withoutPictures(body: string): string {
  const parsed: unknown = JSON.parse(body);
  return JSON.stringify(isRecord(parsed) ? { ...parsed, images: undefined } : parsed);
}

GhostexNative.addListener('onConnectionState', (event) => {
  if (event.state !== 'connected') return;
  void loaded.then(() => {
    for (const entry of [...pending.values()]) {
      if (entry.machine.id === event.machineId) void deliver(entryKey(entry));
    }
  });
});
