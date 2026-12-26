/**
 * A computer's pushed sessions list: `/api/events?stream=sessionsList` over the chat link's SSH port
 * forward. While it is live, the inventory reads the list from here instead of running
 * `ghostex sessions --json --mobile-summary` over SSH every 5 s (`client.ts`), and a change reaches the
 * list as soon as gxserver sends it.
 *
 * CDXC:StateSync 2026-11-12 DECISION:
 * The user chose to push the sessions list ("push the sessions list over the existing socket") and to keep the poll for
 * every pairing that cannot: "let's please not break things on older versions at all, so we might need to keep both".
 * The stream opens only when the computer's `ghostex server endpoint` lists `sessionsListStream`; otherwise, and
 * whenever this stream is not live (not open yet, no whole list yet, nothing heard for `STALE_MS`, closed), the SSH
 * poll runs exactly as before. A gxserver without that capability would treat the unknown `stream` as its whole event
 * hub, so it is never opened there.
 * SEE-ALSO: server/src/server/sessions_list_stream.rs, src/inventory/summaryPatch.ts
 */

import { chatMachineLink, frameText, LINK_COMPRESSION_CAPABILITY } from '../chat/rust/machine-link';
import { FrameInflater } from '../remote/inflate';
import type { MachineConnectionTarget } from '../machines/credentials';
import { isCloudBoxMachineId } from '../cloudBoxes/types';
import { isDemoMachine } from '../demo/identity';
import { foldListFrame, type ListState } from './summaryPatch';

export const SESSIONS_LIST_STREAM_CAPABILITY = 'sessionsListStream';
/**
 * CDXC:StateSync 2026-11-12 DECISION: the user asked to fold the Cloud Boxes list into the same push ("ride the same push,
 * same capability rules"). A computer that lists this sends `cloudBoxesList` (the answer of `POST /api/cloudBoxes {action:
 * list}`) on this stream whenever it changes, and `cloudBoxes/sync.ts` reads it instead of asking every 5 s.
 */
const CLOUD_BOXES_PUSH_CAPABILITY = 'cloudBoxesPush';

/** `GXSERVER_PROTOCOL_VERSION`, as the chat socket speaks it. */
const PROTOCOL_VERSION = 1;
const PROTOCOL_HEADER = 'x-gxserver-protocol-version';
/** gxserver sends at least an alive frame every 20 s; a stream silent longer than this is not trusted. */
const STALE_MS = 45_000;
/** How long a fresh read waits for its answer on the stream before the caller runs the SSH read instead. */
const FRESH_READ_MS = 4_000;
/** How long a normal read waits for an already-opening `sessionsList` WebSocket's initial frame before falling back to SSH CLI. */
const OPENING_STREAM_WAIT_MS = 2_000;
/** After a stream closed, it is opened again no sooner than this (the SSH poll covers the gap). */
const REOPEN_AFTER_MS = 5_000;

type HeaderWebSocket = new (
  url: string,
  protocols: string | string[] | undefined,
  options: { headers: Record<string, string> },
) => WebSocket;

export type PushedSummary = {
  /** Folded summary object held by the stream; avoids JSON.stringify + JSON.parse on every delta. */
  summary: Record<string, unknown>;
  /** Monotonic stream+sequence fingerprint; changes only when the computer pushes a new list or delta. */
  fingerprint: string;
  /** Epoch ms when the stream last heard from the computer (change or alive frame). */
  heardAt: number;
};

type Stream = {
  id: number;
  socket: WebSocket | null;
  state: ListState | null;
  /** Monotonic fingerprint (`stream:<id>:<seq>`); changes only when the list does. */
  fingerprint: string | null;
  heardAt: number;
  pendingReads: Map<string, () => void>;
  closed: boolean;
  /** Resolves once the stream delivers its first snapshot (`true`) or closes (`false`). */
  firstReady: Promise<boolean>;
  resolveFirstReady: (ready: boolean) => void;
  /** The latest `cloudBoxesList` answer, when the computer pushes it. */
  cloudBoxes: unknown;
  pushesCloudBoxes: boolean;
};

const streams = new Map<string, Stream>();
const closedAt = new Map<string, number>();
const pendingHandshakes = new Set<string>();
let streamsAllowed = true;
let changeListener: ((machineId: string) => void) | null = null;
let readCounter = 0;
let nextStreamId = 1;

/** Controls whether background handshakes may proactively open pushed streams (tracks `polling`). */
export function setPushedListsAllowed(allowed: boolean): void {
  streamsAllowed = allowed;
}

/** Called with the machine id whenever its pushed list changed. */
export function onPushedListChanged(listener: (machineId: string) => void): void {
  changeListener = listener;
}

function live(stream: Stream | undefined): stream is Stream & { state: ListState; fingerprint: string } {
  return (
    stream !== undefined &&
    !stream.closed &&
    stream.state !== null &&
    stream.fingerprint !== null &&
    stream.socket !== null &&
    Date.now() - stream.heardAt < STALE_MS
  );
}

function close(machineId: string, stream: Stream): void {
  if (stream.closed) return;
  stream.closed = true;
  if (streams.get(machineId) === stream) streams.delete(machineId);
  closedAt.set(machineId, Date.now());
  stream.resolveFirstReady(false);
  for (const resolve of stream.pendingReads.values()) resolve();
  stream.pendingReads.clear();
  try {
    stream.socket?.close();
  } catch {
    // Already closed.
  }
}

/**
 * The pushed list's folded object and fingerprint when the stream is live, else null (and the stream is opened
 * in the background when this computer offers it, for the next read).
 */
export function pushedSummary(machine: MachineConnectionTarget): PushedSummary | null {
  const stream = streams.get(machine.id);
  if (live(stream)) {
    return { summary: stream.state.summary, fingerprint: stream.fingerprint, heardAt: stream.heardAt };
  }
  if (stream !== undefined && stream.socket !== null && stream.fingerprint !== null) close(machine.id, stream);
  ensureStream(machine);
  return null;
}

/**
 * Like `pushedSummary`, but when a `sessionsList` WebSocket is already opening for this machine (handshake
 * already proved `sessionsListStream` capability), briefly awaits its initial snapshot instead of launching
 * a duplicate full summary download over SSH CLI in parallel.
 */
export async function pushedSummaryOrWait(
  machine: MachineConnectionTarget,
  waitMs = OPENING_STREAM_WAIT_MS,
): Promise<PushedSummary | null> {
  const immediate = pushedSummary(machine);
  if (immediate !== null) return immediate;
  const stream = streams.get(machine.id);
  if (stream === undefined || stream.closed || stream.state !== null) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), waitMs);
  });
  try {
    const ready = await Promise.race([stream.firstReady, timedOut]);
    const latest = streams.get(machine.id);
    if (ready && live(latest)) {
      return { summary: latest.state.summary, fingerprint: latest.fingerprint, heardAt: latest.heardAt };
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks gxserver to build the list now and waits for the answer: the list after something the user just did.
 * Null when the stream is not live or did not answer in time, so the caller reads over SSH.
 */
export async function pushedSummaryFresh(machine: MachineConnectionTarget): Promise<PushedSummary | null> {
  const stream = streams.get(machine.id);
  if (!live(stream)) return pushedSummary(machine);
  readCounter += 1;
  const requestId = `r${readCounter}`;
  const answered = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      stream.pendingReads.delete(requestId);
      resolve(false);
    }, FRESH_READ_MS);
    stream.pendingReads.set(requestId, () => {
      clearTimeout(timer);
      resolve(true);
    });
    try {
      stream.socket?.send(JSON.stringify({ type: 'readSessionsList', requestId }));
    } catch {
      stream.pendingReads.delete(requestId);
      clearTimeout(timer);
      resolve(false);
    }
  });
  return answered && live(stream)
    ? { summary: stream.state.summary, fingerprint: stream.fingerprint, heardAt: stream.heardAt }
    : null;
}

/**
 * The computer's Cloud Boxes list as its stream last pushed it (`{boxes, machines}`), or undefined when it does not push it
 * or the stream is not live; the caller then asks for it.
 */
export function pushedCloudBoxes(machineId: string): unknown {
  const stream = streams.get(machineId);
  if (!live(stream) || !stream.pushesCloudBoxes) return undefined;
  return stream.cloudBoxes;
}

/**
 * Closes every stream: the app left the foreground or the poll stopped. Clears the error-reopen cooldown
 * so a quick return to the foreground (< 5 s) reopens the pushed stream instead of falling back to SSH CLI polls.
 */
export function closePushedLists(): void {
  for (const [machineId, stream] of [...streams.entries()]) {
    close(machineId, stream);
    closedAt.delete(machineId);
  }
}

/** Closes one computer's stream (removed, re-paired). */
export function closePushedList(machineId: string): void {
  const stream = streams.get(machineId);
  if (stream !== undefined) close(machineId, stream);
}

function ensureStream(machine: MachineConnectionTarget): void {
  if (!streamsAllowed || streams.has(machine.id) || isCloudBoxMachineId(machine.id) || isDemoMachine(machine)) return;
  if (Date.now() - (closedAt.get(machine.id) ?? 0) < REOPEN_AFTER_MS) return;
  const link = chatMachineLink(machine);
  const capabilities = link.capabilities();
  if (capabilities === null) {
    // The handshake (one `ghostex server endpoint`, shared with chats and the notification feed) has not run yet.
    // Open the stream as soon as it finishes instead of waiting for the next 5s poll tick to run another SSH summary.
    if (!pendingHandshakes.has(machine.id)) {
      pendingHandshakes.add(machine.id);
      void link
        .route()
        .then((route) => {
          if (route === 'socket' && streamsAllowed) ensureStream(machine);
        })
        .catch(() => undefined)
        .finally(() => pendingHandshakes.delete(machine.id));
    }
    return;
  }
  if (!capabilities.includes(SESSIONS_LIST_STREAM_CAPABILITY)) return;
  let resolveFirstReady!: (ready: boolean) => void;
  const firstReady = new Promise<boolean>((resolve) => {
    resolveFirstReady = resolve;
  });
  const stream: Stream = {
    id: nextStreamId++,
    socket: null,
    state: null,
    fingerprint: null,
    heardAt: 0,
    pendingReads: new Map(),
    closed: false,
    firstReady,
    resolveFirstReady,
    cloudBoxes: undefined,
    pushesCloudBoxes: capabilities.includes(CLOUD_BOXES_PUSH_CAPABILITY),
  };
  streams.set(machine.id, stream);
  void link
    .gxserverLink()
    .then((gxserver) => {
      if (stream.closed) return;
      if (gxserver === null) {
        close(machine.id, stream);
        return;
      }
      open(
        machine.id,
        stream,
        gxserver.localPort,
        gxserver.authToken,
        gxserver.capabilities.includes(LINK_COMPRESSION_CAPABILITY),
      );
    })
    .catch(() => close(machine.id, stream));
}

function open(machineId: string, stream: Stream, localPort: number, authToken: string, deflate: boolean): void {
  // `iconRefs=1` and `chosenIconRefs=1` name project icons by ref (src/inventory/projectIcons.ts); a Ghostex without
  // them ignores the options.
  const url = `ws://127.0.0.1:${localPort}/api/events?protocolVersion=${PROTOCOL_VERSION}&stream=sessionsList&iconRefs=1&chosenIconRefs=1&recentPreview=1${deflate ? '&encoding=deflate' : ''}`;
  // React Native's WebSocket takes headers, so the token never travels in the URL.
  const socket = new (WebSocket as unknown as HeaderWebSocket)(url, undefined, {
    headers: { Authorization: `Bearer ${authToken}`, [PROTOCOL_HEADER]: String(PROTOCOL_VERSION) },
  });
  const inflater = deflate ? new FrameInflater() : null;
  if (deflate) socket.binaryType = 'arraybuffer';
  stream.socket = socket;
  socket.onmessage = (event: WebSocketMessageEvent) => {
    if (stream.closed) return;
    const text = frameText(event.data, inflater);
    if (text === null) {
      // Deflated bytes that do not decode: the poll covers the gap and the next read opens a fresh stream.
      if (inflater !== null && typeof event.data !== 'string') close(machineId, stream);
      return;
    }
    let frame: unknown;
    try {
      frame = JSON.parse(text);
    } catch {
      return;
    }
    const kind = (frame as { type?: unknown } | null)?.type;
    if (kind === 'serverStopping') {
      close(machineId, stream);
      return;
    }
    if (kind === 'cloudBoxesList') {
      stream.cloudBoxes = (frame as { result?: unknown }).result;
      return;
    }
    const result = foldListFrame(stream.state, frame);
    if (result.kind === 'ignored') return;
    if (result.kind === 'resync') {
      // A missed or unreadable frame: the poll covers the gap and the next read opens a fresh stream.
      close(machineId, stream);
      closedAt.delete(machineId);
      return;
    }
    stream.heardAt = Date.now();
    stream.state = result.state;
    if (result.kind === 'changed') stream.fingerprint = `stream:${stream.id}:${result.state.seq}`;
    if (stream.fingerprint !== null) stream.resolveFirstReady(true);
    const requestId = (frame as { requestId?: unknown }).requestId;
    if (typeof requestId === 'string') {
      const resolve = stream.pendingReads.get(requestId);
      stream.pendingReads.delete(requestId);
      resolve?.();
    }
    if (result.kind === 'changed') changeListener?.(machineId);
  };
  socket.onerror = () => {
    // `onclose` follows.
  };
  socket.onclose = () => close(machineId, stream);
}
