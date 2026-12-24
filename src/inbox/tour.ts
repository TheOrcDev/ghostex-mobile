/**
 * Catch up through every project: ▶ on the Inbox row and Catch up on the Inbox screen open the first chat with
 * something waiting and start its Catch up. When that run is through, its card names what comes next and Go on opens
 * it here. Once nothing is left the Inbox shows again. Closing Catch up ends it where the reader is.
 *
 * CDXC:Inbox 2026-12-23 SEE-ALSO: the user's decision ("Project by project") is in the main repo's
 * packages/gx-chat-core/src/extras/inbox_catch_up/tour.rs; `inboxStops` is the copy of packages/gx-core
 * `InboxList::stops`, and apps/desktop/src/app/native_inbox/tour.rs is the desktop's host.
 */

import { sessionDeepLink } from '../app/deepLinkHandler';
import { navigationRef, openDeepLink } from '../app/deepLinks';
import { showToast } from '../components/common/appToast';
import { InboxCopy } from '../copy';
import type { InboxList } from './list';
import { aimAskDetails } from '../notifications/pendingAskDetails';
import { attachSessionKey } from '../terminal/sessions';
import { currentInbox, useInboxStore } from './store';

/** How long a chat has to come on screen with its Inbox before Catch up goes on without it. */
const OPENS_WITHIN_MS = 12_000;

export type InboxStop = {
  /** `attachSessionKey` of the chat. */
  key: string;
  machineId: string;
  projectId: string;
  sessionId: string;
  project: string;
  chat: string;
  pings: number;
  review: number;
  finished: number;
};

/** What comes after a run, as the chat core takes it (`tour`). */
export type TourNext = { name: string; waits: string; sameProject: boolean } | null;

/** The chats a Catch up goes through: project by project as shown, those with pings, then with something to review, then only finished. */
export function inboxStops(inbox: InboxList): InboxStop[] {
  return inbox.shown.flatMap((project) => {
    const stops = new Map<string, InboxStop>();
    for (const item of [...project.pings, ...project.review, ...project.finished]) {
      if (item.sessionId.length === 0) continue;
      const stop = stops.get(item.sessionId) ?? {
        key: attachSessionKey(project.machineId, item.sessionId),
        machineId: project.machineId,
        projectId: project.projectId,
        sessionId: item.sessionId,
        project: project.name,
        chat: item.chat,
        pings: 0,
        review: 0,
        finished: 0,
      };
      if (item.review !== null) stop.review += 1;
      else if (item.finished) stop.finished += 1;
      else stop.pings += 1;
      stops.set(item.sessionId, stop);
    }
    return [...stops.values()];
  });
}

let tour: { done: Set<string>; on: InboxStop; since: number; started: boolean } | null = null;
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

export function subscribeInboxTour(listener: () => void): () => void {
  listeners.add(listener);
  const stop = useInboxStore.subscribe(listener);
  return () => {
    listeners.delete(listener);
    stop();
  };
}

export function startInboxTour(): void {
  tour = null;
  if (inboxStops(currentInbox()).length === 0) {
    showToast(InboxCopy.caughtUp);
    return;
  }
  goOnInboxTour();
}

/** Opens the next chat, or the Inbox when none is left. */
export function goOnInboxTour(): void {
  const done = tour?.done ?? new Set<string>();
  tour = null;
  const on = inboxStops(currentInbox()).find((stop) => !done.has(stop.key));
  if (on === undefined) {
    if (navigationRef.isReady()) navigationRef.navigate('Inbox');
    return;
  }
  done.add(on.key);
  tour = { done, on, since: Date.now(), started: false };
  aimAskDetails(on.key, null);
  openDeepLink(sessionDeepLink({ machineId: on.machineId, sessionId: on.sessionId, view: 'question' }));
  changed();
}

/** Whether this chat's Catch up should start now: its Inbox came in (`ready`), or it had long enough to. */
export function takeInboxTourStart(key: string, ready: boolean): boolean {
  if (tour === null || tour.started || tour.on.key !== key) return false;
  if (!ready && Date.now() - tour.since < OPENS_WITHIN_MS) return false;
  tour.started = true;
  return true;
}

export function inboxTourWaits(key: string): boolean {
  return tour !== null && !tour.started && tour.on.key === key;
}

/** What comes after the run in this chat; undefined when it is not part of one. */
export function inboxTourNext(key: string): TourNext | undefined {
  const now = tour;
  if (now === null || now.on.key !== key) return undefined;
  const next = inboxStops(currentInbox()).find((stop) => !now.done.has(stop.key));
  if (next === undefined) return null;
  const sameProject = next.machineId === now.on.machineId && next.projectId === now.on.projectId;
  return {
    name: sameProject && next.chat.length > 0 ? next.chat : next.project,
    waits: InboxCopy.waits(next.pings, next.finished, next.review),
    sameProject,
  };
}
