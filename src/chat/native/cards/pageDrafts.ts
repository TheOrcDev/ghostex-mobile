/**
 * What a page in the page sheet had typed but not yet saved on its computer when it had to go: the
 * sheet closed, the page moved to a new phone port, or the app went to the background. The phone keeps
 * it in its own storage, so it outlasts the app being closed, and posts it to the page's
 * `/visual/<id>/draft` route as soon as it can (right away, when the link to that computer comes back,
 * or when that page opens again, before it loads), so the page opens with it.
 *
 * CDXC:SessionChat 2026-10-26 WHY:
 * The user typed answers to every question of a page on the phone over Tailscale while the link
 * reconnected; the page's drafts could not land, Send said "Failed to fetch", and closing the page
 * lost the text. The page keeps retrying its drafts and send itself (server/src/visual_pages/theme.rs)
 * and the forward keeps its phone port (GhostexPortForward.kt), but a page that is closed while the
 * link is down takes its unsaved text with it, since its WebView goes and a page has no storage of its
 * own; this is where that text waits.
 *
 * CDXC:SessionChat 2026-12-05 DECISION:
 * User approved Q549 A: the phone keeps a page's unsaved notes after the app closes. Each kept draft
 * is saved in the phone's storage (one key per page) with the time of its last edit (`__pendingAt()`),
 * read back when the app starts, and sent when the link to its computer is back or the page opens
 * again; the edit time lets gxserver keep a later edit made elsewhere instead of this older copy
 * (store.rs `store_draft`). A page from a gxserver without `__pendingAt` gets the time it was read,
 * which is never earlier than its edit. JavaScript only, so it ships over the air.
 * SEE-ALSO: apps/desktop/src/app/window/visual_page_modal/kept_draft.rs (the desktop keeps the same
 * draft on its disk).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { GhostexNative } from '../../../../modules/ghostex-native/src';
import type { MachineConnectionTarget } from '../../../machines/credentials';
import { openComputerForward, type ComputerAddress } from '../../../webPreview/machineLinks';
import { localPreviewUrl } from '../../../webPreview/urls';

type UnsavedDraft = {
  machine: MachineConnectionTarget;
  page: ComputerAddress;
  pageId: string;
  draft: Record<string, unknown>;
  /** Milliseconds since the epoch of the edit the draft ends with. */
  editedAt: number;
};

/** One storage key per page, so a long draft never shares a value with another page's. */
const STORAGE_PREFIX = 'ghostex.pageDrafts.unsaved.';
/** At most this many pages' drafts are kept; the oldest edits go first. */
const MAX_KEPT = 100;
/** A draft whose page was not reached again in this long is let go. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const unsavedDrafts = new Map<string, UnsavedDraft>();

const draftKey = (machineId: string, pageId: string): string => `${machineId}\u0000${pageId}`;
const storageKey = (machineId: string, pageId: string): string =>
  `${STORAGE_PREFIX}${encodeURIComponent(machineId)}.${pageId}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function draftFromValue(value: unknown): UnsavedDraft | null {
  if (!isRecord(value) || !isRecord(value.machine) || !isRecord(value.page) || !isRecord(value.draft)) return null;
  const { machine, page } = value;
  if (typeof machine.id !== 'string' || typeof machine.host !== 'string' || typeof machine.username !== 'string')
    return null;
  if (typeof machine.port !== 'number' || typeof page.remotePort !== 'number') return null;
  if ((page.scheme !== 'http' && page.scheme !== 'https') || typeof page.host !== 'string') return null;
  if (typeof page.path !== 'string' || typeof value.pageId !== 'string') return null;
  if (typeof value.editedAt !== 'number') return null;
  return {
    machine: machine as MachineConnectionTarget,
    page: page as ComputerAddress,
    pageId: value.pageId,
    draft: value.draft,
    editedAt: value.editedAt,
  };
}

/**
 * Each page's storage writes run one after another, so a slow write can never land after the
 * removal that followed it and bring a sent draft back.
 */
const storageQueue = new Map<string, Promise<void>>();

function queueStorage(key: string, write: () => Promise<void>): void {
  const next = (storageQueue.get(key) ?? Promise.resolve()).then(write).catch(() => undefined);
  storageQueue.set(key, next);
  void next.then(() => {
    if (storageQueue.get(key) === next) storageQueue.delete(key);
  });
}

function store(entry: UnsavedDraft): void {
  const key = storageKey(entry.machine.id, entry.pageId);
  const raw = JSON.stringify(entry);
  queueStorage(key, () => AsyncStorage.setItem(key, raw));
}

function remove(machineId: string, pageId: string): void {
  unsavedDrafts.delete(draftKey(machineId, pageId));
  const key = storageKey(machineId, pageId);
  queueStorage(key, () => AsyncStorage.removeItem(key));
}

/** Drops the oldest drafts past `MAX_KEPT`. */
function trim(): void {
  const entries = [...unsavedDrafts.values()].sort((a, b) => b.editedAt - a.editedAt);
  for (const entry of entries.slice(MAX_KEPT)) remove(entry.machine.id, entry.pageId);
}

/** The drafts kept before this app run, read once; a draft kept since then is newer and stays. */
const loaded: Promise<void> = (async () => {
  let keys: string[] = [];
  try {
    keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(STORAGE_PREFIX));
  } catch {
    return;
  }
  for (const key of keys) {
    let entry: UnsavedDraft | null = null;
    try {
      const raw = await AsyncStorage.getItem(key);
      entry = raw === null ? null : draftFromValue(JSON.parse(raw));
    } catch {
      entry = null;
    }
    // An unreadable or expired entry has nothing to give back and is removed.
    if (entry === null || Date.now() - entry.editedAt > MAX_AGE_MS) {
      queueStorage(key, () => AsyncStorage.removeItem(key));
      continue;
    }
    const id = draftKey(entry.machine.id, entry.pageId);
    if (!unsavedDrafts.has(id)) unsavedDrafts.set(id, entry);
  }
  trim();
})();

/**
 * Keeps the draft a page could not save, replacing an older one for the same page. `editedAt` is the
 * page's own edit time (`ghostex.__pendingAt()`), or `null` from a page whose gxserver has none.
 */
export function keepUnsavedDraft(
  machine: MachineConnectionTarget,
  page: ComputerAddress,
  pageId: string,
  draft: Record<string, unknown>,
  editedAt: number | null,
): void {
  const entry = { machine, page, pageId, draft, editedAt: editedAt ?? Date.now() };
  unsavedDrafts.set(draftKey(machine.id, pageId), entry);
  store(entry);
  trim();
}

/** Whether an unsaved draft is waiting locally for this page (passive; never opens a connection). */
export async function hasUnsavedDraft(machineId: string, pageId: string): Promise<boolean> {
  await loaded;
  return unsavedDrafts.has(draftKey(machineId, pageId));
}

/**
 * Lets go of the draft kept for a page that has since saved everything itself (the page sheet asks
 * only for a draft it kept from that same page while it was open).
 */
export function forgetUnsavedDraft(machineId: string, pageId: string): void {
  void loaded.then(() => remove(machineId, pageId));
}

/** gxserver settled a draft: saved, no such page, or already answered (theme.rs `settled`). */
const settled = (status: number): boolean => (status >= 200 && status < 300) || status === 404 || status === 409;

async function postDraft(url: string, draft: Record<string, unknown>, editedAt: number): Promise<Response> {
  return fetch(url, { method: 'POST', body: JSON.stringify({ draft, editedAt }) });
}

/**
 * Posts the kept draft of one page, if there is one. It is let go once gxserver settled it; a link
 * that is still down, or any other answer, keeps it for the next try. When gxserver keeps a later
 * edit whose time is ahead of this phone's clock (another device's clock runs ahead), the draft goes
 * again just after it, as the page itself does (theme.rs `ahead`).
 */
export async function sendUnsavedDraft(machineId: string, pageId: string): Promise<void> {
  await loaded;
  const key = draftKey(machineId, pageId);
  const entry = unsavedDrafts.get(key);
  if (entry === undefined) return;
  try {
    const { localPort } = await openComputerForward(entry.machine, entry.page);
    const url = localPreviewUrl(entry.page.scheme, localPort, `/visual/${entry.pageId}/draft`);
    const response = await postDraft(url, entry.draft, entry.editedAt);
    if (!settled(response.status)) return;
    if (response.ok) {
      const answer: unknown = await response.json().catch(() => null);
      if (isRecord(answer) && answer.kept === false) {
        const stored: unknown = await (await fetch(url)).json().catch(() => null);
        const storedAt = isRecord(stored) && typeof stored.editedAt === 'number' ? stored.editedAt : null;
        if (storedAt !== null && storedAt > Date.now()) {
          const again = await postDraft(url, entry.draft, storedAt + 1);
          if (!settled(again.status)) return;
        }
      }
    }
    if (unsavedDrafts.get(key) === entry) remove(machineId, pageId);
  } catch {
    // The link is still down: the next connection, or opening the page again, sends it.
  }
}

GhostexNative.addListener('onConnectionState', (event) => {
  if (event.state !== 'connected') return;
  void loaded.then(() => {
    for (const entry of [...unsavedDrafts.values()]) {
      if (entry.machine.id === event.machineId) void sendUnsavedDraft(entry.machine.id, entry.pageId);
    }
  });
});
