/**
 * Reads the Inbox of every project from each computer and sends what a tap does to it (`list.ts` joins them). A
 * computer says when its Inbox changed on the live channel the notifications already keep open
 * (`notifications/feedStream.ts`), and it is read again then and whenever that channel opens, so nothing here polls.
 *
 * An answer waits out its Undo on the computer, not here, so leaving the app never loses it;
 * what takes many items away at once is the exception (`takeMany.ts`).
 */

import { useMemo } from 'react';
import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import { randomUuid } from '../chat/rust/host-records';
import { clearToast, showToast } from '../components/common/appToast';
import { NOTICE_WITH_BUTTON_MS } from '../components/common/NoticeToast';
import { InboxCopy } from '../copy';
import { useInventoryStore } from '../inventory/store';
import { enabledMachines, machineDisplayLabel, useMachinesStore } from '../machines/store';
import { useAttentionFeedStore } from '../notifications/feedStore';
import { giveOwnerAnswer, ownerAnswer } from './approvals';
import { onInboxChanged } from './inboxChanges';
import { SETTLES_MS, staysGone, takenAt, type Gone, type Read } from './gone';
import {
  inboxItemKey,
  itemsOf,
  joinedInbox,
  pageKey,
  parseInbox,
  snoozedKey,
  type Answered,
  type InboxItem,
  type InboxList,
  type InboxProject,
  type InboxSnoozed,
} from './list';

const READ_TIMEOUT_MS = 15_000;
/** How long an answer whose computer cannot be reached is tried again before its item is back. */
const TRY_FOR_MS = 60_000;
/** What gxserver says to an answer it already has (server/src/server/inbox_http.rs). */
export const ALREADY_ANSWERED = 'This is already answered.';
/** How long an answer can be taken back: the computer holds it as long as the notice with Undo shows. */
export const UNDO_MS = NOTICE_WITH_BUTTON_MS;

type InboxState = {
  /** Per computer, its last answer. A computer that cannot be reached keeps it; one without an Inbox has none. */
  projects: Record<string, readonly InboxProject[]>;
  /** The computers that answered that they have no Inbox. */
  without: Readonly<Record<string, true>>;
  /** What was just answered here, which leaves the list on the tap (`gone.ts`), and what did not go through. */
  gone: Answered['gone'];
  notSent: Answered['notSent'];
};

export const useInboxStore = create<InboxState>()(() => ({ projects: {}, without: {}, gone: {}, notSent: {} }));

/** Answers come back out of order: only one asked for after the last one kept is kept. */
let calls = 0;
const kept = new Map<string, number>();
/** The number of the last call made to each computer (`update`). */
const started = new Map<string, number>();

function nextCall(machineId: string): Read {
  calls += 1;
  started.set(machineId, calls);
  return { call: calls, at: Date.now() };
}

/** Per computer, what can be made open again there after its Undo: what was seen, what was snoozed or dismissed, and an answered page. */
type Restores = { seen: boolean; closed: boolean; answers: boolean };
const restorable = new Map<string, Restores>();
export const inboxRestores = (machineId: string): Restores =>
  restorable.get(machineId) ?? { seen: false, closed: false, answers: false };

/** A computer's answer as its projects. */
function listOf(machineId: string, answer: unknown): InboxProject[] {
  const says = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<string, unknown>;
  restorable.set(machineId, {
    seen: says.restores === true,
    closed: says.restoresClosed === true,
    answers: says.takesBack === true,
  });
  return parseInbox(machineId, answer);
}

function keep(machineId: string, read: Read, projects: readonly InboxProject[] | null): void {
  if ((kept.get(machineId) ?? 0) > read.call) return;
  kept.set(machineId, read.call);
  useInboxStore.setState((state) => {
    const { [machineId]: _, ...others } = state.projects;
    const { [machineId]: __, ...without } = state.without;
    const rows = rowsByKey(projects ?? []);
    const gone = Object.fromEntries(
      Object.entries(state.gone).filter(([key, of]) => of.machineId !== machineId || staysGone(of, rows.get(key), read)),
    );
    // What the computer no longer lists has nothing left to send again.
    const notSent = Object.fromEntries(
      Object.entries(state.notSent).filter(([key]) => !key.startsWith(`${machineId}:`) || rows.has(key)),
    );
    return projects === null
      ? { projects: others, without: { ...without, [machineId]: true }, gone, notSent }
      : { projects: { ...others, [machineId]: projects }, without, gone, notSent };
  });
}

/** A computer's rows as `gone` names them; a page answers for all of its items. */
function rowsByKey(projects: readonly InboxProject[]): Map<string, InboxItem | InboxSnoozed> {
  const rows = new Map<string, InboxItem | InboxSnoozed>();
  for (const project of projects) {
    for (const item of itemsOf(project)) {
      rows.set(inboxItemKey(project.machineId, item), item);
      if (item.page !== null) rows.set(pageKey(item.page.id), item);
    }
    for (const item of project.snoozed) rows.set(snoozedKey(project.machineId, item), item);
  }
  return rows;
}

type Outcome = { ok: true; result: unknown } | { ok: false; code: string; message: string };

async function ask(machineId: string, method: 'readInbox' | 'updateInbox', params: unknown): Promise<Outcome> {
  const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === machineId);
  const unreachable: Outcome = { ok: false, code: 'unreachable', message: InboxCopy.unreachable };
  if (machine === undefined) return unreachable;
  const link = chatMachineLink(machine);
  const route = await link.route();
  if (route === 'legacy') return { ok: false, code: 'notFound', message: '' };
  if (route !== 'socket') return unreachable;
  const answer = await link.rpc(method, params, READ_TIMEOUT_MS);
  if (answer.error === null || answer.error === undefined) return { ok: true, result: answer.result };
  if (answer.error.code === 'unreachable') return unreachable;
  return { ok: false, code: answer.error.code ?? '', message: answer.error.message };
}

/** Reads one computer's Inbox again; `fresh` has it look at its chats first, for something that just happened there. */
export async function refreshInbox(machineId: string, fresh = false): Promise<void> {
  const read = nextCall(machineId);
  try {
    const answer = await ask(machineId, 'readInbox', { fresh });
    if (answer.ok) keep(machineId, read, listOf(machineId, answer.result));
    // Any other refusal is a Ghostex without an Inbox, or one that gives this phone none.
    else if (answer.code !== 'unreachable') keep(machineId, read, null);
  } catch {
    // Out of reach: its last list stays, and is read again when its live channel opens.
  }
}

export async function refreshEveryInbox(): Promise<void> {
  await Promise.all(enabledMachines(useMachinesStore.getState()).map((machine) => refreshInbox(machine.id)));
}

onInboxChanged((machineId) => void refreshInbox(machineId));

/** Sends one change and keeps the list it gives. */
async function change(machineId: string, params: unknown): Promise<Outcome> {
  const read = nextCall(machineId);
  try {
    const answer = await ask(machineId, 'updateInbox', params);
    if (answer.ok) {
      keep(machineId, read, listOf(machineId, answer.result));
      // A list asked for while the change was on its way counts as the newer one and can still be from before it.
      if ((started.get(machineId) ?? 0) > read.call) void refreshInbox(machineId);
    }
    return answer;
  } catch {
    return { ok: false, code: 'unreachable', message: InboxCopy.unreachable };
  }
}

/** The change, tried again for a while when its computer could not be reached and as long as it is `wanted`. */
export async function keepChanging(machineId: string, params: unknown, wanted: () => boolean): Promise<Outcome> {
  const until = Date.now() + TRY_FOR_MS;
  for (let tries = 1; ; tries += 1) {
    const answer = await change(machineId, params);
    if (answer.ok || !wanted()) return answer;
    if (answer.code !== 'unreachable') {
      // An earlier try got there and only its reply was lost.
      if (tries === 1 || answer.message !== ALREADY_ANSWERED) return answer;
      return { ok: true, result: null };
    }
    if (Date.now() >= until) return answer;
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** (tries - 1), 8000)));
    if (!wanted()) return answer;
  }
}

/** A change to the list itself: what went wrong is only said. */
async function update(machineId: string, params: unknown, failed: string): Promise<boolean> {
  const answer = await change(machineId, params);
  if (answer.ok) return true;
  void refreshInbox(machineId);
  showToast(answer.message || InboxCopy.unreachable, { error: true, title: failed });
  return false;
}

/** Marks every ping of a project read: they stay in the list and no longer count. */
export const markPingsRead = (project: InboxProject): Promise<boolean> =>
  update(project.machineId, { op: 'markPingsRead', projectId: project.projectId }, InboxCopy.pingsNotRead);

export function muteInboxProject(project: InboxProject, muted: boolean): void {
  void update(project.machineId, { op: 'mute', projectId: project.projectId, muted }, InboxCopy.choiceNotSaved);
}

/** A project ticked or unticked in the Projects menu. */
export function leaveOutInboxProject(project: InboxProject, leftOut: boolean): void {
  void update(
    project.machineId,
    { op: 'projects', leftOut: { [project.projectId]: leftOut } },
    InboxCopy.choiceNotSaved,
  );
}

function without<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const { [key]: _, ...others } = record;
  return others;
}

export function leaves(key: string, gone: Gone): void {
  useInboxStore.setState((state) => ({
    gone: { ...state.gone, [key]: gone },
    notSent: without(state.notSent, key),
  }));
}

export function comesBack(key: string): void {
  if (useInboxStore.getState().gone[key] === undefined) return;
  useInboxStore.setState((state) => ({ gone: without(state.gone, key) }));
}

/** Its computer took it; `heldFor` is how long it waits there for an Undo. */
export function wasTaken(key: string, heldFor = 0): void {
  const gone = useInboxStore.getState().gone[key];
  if (gone === undefined) return;
  const taken = takenAt(gone, calls, Date.now(), heldFor);
  useInboxStore.setState((state) => ({ gone: { ...state.gone, [key]: taken } }));
  setTimeout(() => settle(key, taken), SETTLES_MS + heldFor + 100);
}

/** The time a list may be old is over: one that still has the item is read again and decides. */
function settle(key: string, gone: Gone): void {
  const { gone: now, projects } = useInboxStore.getState();
  if (now[key] !== gone) return;
  if (gone.final === true) {
    // A list that still has it does not bring it back, and its chat may have a card again.
    useInboxStore.setState((state) => ({ gone: { ...state.gone, [key]: { ...gone, sessionId: '' } } }));
  }
  if (rowsByKey(projects[gone.machineId] ?? []).has(key)) void refreshInbox(gone.machineId, true);
  else comesBack(key);
}

/**
 * A Live page's answers, or its reader's request for a change (`chat/native/cards/pageAnswers.ts`): on their way, taken,
 * or not sent. `final` for answers, which a page takes once. `line` says on the item what was not sent, unless the reader took it back.
 */
export function notePage(
  machineId: string,
  pageId: string,
  sent: 'onItsWay' | 'taken' | 'notSent',
  final: boolean,
  line: string | null = null,
): void {
  const key = pageKey(pageId);
  const { gone, projects } = useInboxStore.getState();
  if (sent === 'onItsWay') {
    // A later try of what is gone already.
    if (gone[key]?.taken === null) return;
    const sessionId = rowsByKey(projects[machineId] ?? []).get(key)?.sessionId ?? '';
    leaves(key, { machineId, sessionId, asked: null, taken: null, final, inChat: false });
    return;
  }
  if (sent === 'taken') {
    wasTaken(key);
  } else {
    comesBack(key);
    const about = (projects[machineId] ?? []).flatMap(itemsOf).filter((item) => item.page?.id === pageId);
    for (const item of about) comesBack(inboxItemKey(machineId, item));
    if (line !== null) {
      const failed = Object.fromEntries(about.map((item) => [inboxItemKey(machineId, item), { line }]));
      useInboxStore.setState((state) => ({ notSent: { ...state.notSent, ...failed } }));
    }
  }
  // The list learns of it from its chat, which gxserver looks at again only when it is asked to.
  void refreshInbox(machineId, true);
}

/** An item left its open chat right after the reader did something there, or is back in it (`chatAnswers.ts`). */
export function noteInChat(machineId: string, sessionId: string, id: string, open: boolean): void {
  const key = inboxItemKey(machineId, { sessionId, id });
  const { gone, projects } = useInboxStore.getState();
  if (open) {
    if (gone[key]?.inChat === true) comesBack(key);
    return;
  }
  const row = rowsByKey(projects[machineId] ?? []).get(key);
  if (row === undefined || gone[key] !== undefined) return;
  // A page's own sending says what becomes of it (`notePage`).
  if ('page' in row && row.page !== null && gone[pageKey(row.page.id)] !== undefined) return;
  const asked = { offer: row.offer, refused: 'refused' in row ? row.refused : '' };
  leaves(key, { machineId, sessionId, asked, taken: null, inChat: true });
  wasTaken(key);
}

/** Calls back whenever the joined list (`currentInbox`) may read differently. */
export function onInboxListChange(changed: () => void): () => void {
  const stops = [
    useInboxStore.subscribe(changed),
    useMachinesStore.subscribe((now, before) => {
      if (now.machines !== before.machines) changed();
    }),
    useInventoryStore.subscribe((now, before) => {
      if (now.inventoriesByMachineId !== before.inventoriesByMachineId) changed();
    }),
    useAttentionFeedStore.subscribe((now, before) => {
      if (now.feeds !== before.feeds) changed();
    }),
  ];
  return () => stops.forEach((stop) => stop());
}

/** The answers taken back while they waited out their Undo: their items are back already. */
const takenBack = new Set<string>();

const keyOf = (machineId: string, item: InboxItem | InboxSnoozed): string =>
  'unsnooze' in item ? snoozedKey(machineId, item) : inboxItemKey(machineId, item);

/** An answer only the owner's own devices may give goes to the request itself, once and without an Undo. */
async function sendOwnerAnswer(
  machineId: string,
  item: InboxItem | InboxSnoozed,
  answer: NonNullable<ReturnType<typeof ownerAnswer>>,
): Promise<Outcome> {
  const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === machineId);
  const request = 'approval' in item ? item.approval : null;
  if (machine === undefined || request === null) return { ok: false, code: 'unreachable', message: InboxCopy.unreachable };
  try {
    await giveOwnerAnswer(machine, request, answer);
    return { ok: true, result: null };
  } catch (failure) {
    return { ok: false, code: '', message: failure instanceof Error ? failure.message : String(failure) };
  }
}

/** What an answer that did not go through is called on its item, and the reply that goes back in its box. */
export type InboxWords = { label: string; reply?: string };

/**
 * Sends an item's own command; `waitMs` is how long the computer holds it for an Undo (`takeBackInboxAnswer`). The item
 * leaves the list at once, and is back with a line that says so when it did not go through.
 */
export async function sendInboxAnswer(
  { machineId, projectId }: Pick<InboxProject, 'machineId' | 'projectId'>,
  item: InboxItem | InboxSnoozed,
  command: unknown,
  words: InboxWords,
  answerId: string,
  waitMs: number,
): Promise<boolean> {
  const key = keyOf(machineId, item);
  const { sessionId, offer } = item;
  // The line of an earlier try is this phone's own.
  const refused = 'refused' in item && useInboxStore.getState().notSent[key] === undefined ? item.refused : '';
  leaves(key, { machineId, sessionId, asked: { offer, refused }, taken: null, inChat: false });
  const own = ownerAnswer(command);
  const answer =
    own === null
      ? await keepChanging(
          machineId,
          { op: 'answer', projectId, sessionId, item: item.id, offer, command, answerId, waitMs },
          () => !takenBack.has(answerId),
        )
      : await sendOwnerAnswer(machineId, item, own);
  if (takenBack.delete(answerId)) return true;
  if (answer.ok) {
    wasTaken(key, waitMs);
    // Its reply holds no list, as an Inbox change's does.
    if (own !== null) void refreshInbox(machineId, true);
    return true;
  }
  const why = answer.code === 'unreachable' ? InboxCopy.notReached : answer.message || InboxCopy.notReached;
  if (answer.message === ALREADY_ANSWERED) {
    // Someone was first: it is no longer open.
    wasTaken(key);
  } else {
    comesBack(key);
    const unsent = words.reply;
    useInboxStore.setState((state) => ({
      notSent: { ...state.notSent, [key]: { line: InboxCopy.notSent(unsent ?? words.label, why), unsent } },
    }));
  }
  // The row may have changed under the tap: what it is now.
  void refreshInbox(machineId);
  showToast(why, { error: true, title: InboxCopy.answerNotSent });
  return false;
}

export async function takeBackInboxAnswer(
  machineId: string,
  item: InboxItem | InboxSnoozed,
  answerId: string,
): Promise<void> {
  const key = keyOf(machineId, item);
  takenBack.add(answerId);
  comesBack(key);
  const answer = await keepChanging(machineId, { op: 'undo', answerId }, () => true);
  if (answer.ok) return;
  void refreshInbox(machineId);
  showToast(answer.message || InboxCopy.unreachable, { error: true, title: InboxCopy.tooLate });
}

/** Makes one item open again that was seen, snoozed or dismissed: `answerId` while its answer still waits to be sent. */
export async function restoreInboxItem(
  { machineId, projectId }: Pick<InboxProject, 'machineId' | 'projectId'>,
  item: InboxItem,
  answerId: string | null,
): Promise<boolean> {
  const key = keyOf(machineId, item);
  if (answerId !== null) takenBack.add(answerId);
  comesBack(key);
  if (item.page !== null) comesBack(pageKey(item.page.id));
  if (answerId !== null && (await keepChanging(machineId, { op: 'undo', answerId }, () => true)).ok) return true;
  const { sessionId } = item;
  const answer = await keepChanging(machineId, { op: 'restore', projectId, sessionId, item: item.id }, () => true);
  if (answer.ok) return true;
  void refreshInbox(machineId);
  showToast(answer.message || InboxCopy.unreachable, { error: true, title: InboxCopy.notRestored });
  return false;
}

/** Runs an item's own command, called `label`; with `undoWords` the answer can be taken back for a moment. */
export async function answerInboxItem(
  project: InboxProject,
  item: InboxItem | InboxSnoozed,
  command: unknown,
  label: string,
  undoWords: string | null,
): Promise<void> {
  const { machineId } = project;
  const undo = ownerAnswer(command) === null ? undoWords : null;
  if (useInboxStore.getState().gone[keyOf(machineId, item)] !== undefined) return;
  const answerId = randomUuid();
  const toast = undo === null
    ? 0
    : showToast(undo, {
        durationMs: UNDO_MS,
        action: {
          label: InboxCopy.undo,
          onPress: () => {
            clearToast(toast);
            void takeBackInboxAnswer(machineId, item, answerId);
          },
        },
      });
  const sent = await sendInboxAnswer(project, item, command, { label }, answerId, undo === null ? 0 : UNDO_MS);
  if (!sent) clearToast(toast);
}

/** Every computer's Inbox as one list, in the Sessions list's project order. */
function joinedNow(
  { projects, gone, notSent }: InboxState,
  machines: ReturnType<typeof useMachinesStore.getState>['machines'],
  inventories: ReturnType<typeof useInventoryStore.getState>['inventoriesByMachineId'],
  feeds: ReturnType<typeof useAttentionFeedStore.getState>['feeds'],
): InboxList {
  return joinedInbox(
    enabledMachines({ machines }).map((machine) => {
      const summary = inventories[machine.id]?.summary;
      return {
        machineId: machine.id,
        name: machineDisplayLabel(machine),
        online: feeds[machine.id]?.status !== 'unreachable',
        projects: projects[machine.id],
        order:
          summary === null || summary === undefined
            ? undefined
            : [
                ...(summary.workspaceGroups?.projectOrder ?? []),
                ...summary.projects.map((project) => project.projectId),
              ],
      };
    }),
    { gone, notSent },
  );
}

/** The list as it is now, outside React. */
export function currentInbox(): InboxList {
  return joinedNow(
    useInboxStore.getState(),
    useMachinesStore.getState().machines,
    useInventoryStore.getState().inventoriesByMachineId,
    useAttentionFeedStore.getState().feeds,
  );
}

export function useInbox(): InboxList {
  const inbox = useInboxStore();
  const machines = useMachinesStore((state) => state.machines);
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  const feeds = useAttentionFeedStore((state) => state.feeds);
  return useMemo(() => joinedNow(inbox, machines, inventories, feeds), [inbox, machines, inventories, feeds]);
}
