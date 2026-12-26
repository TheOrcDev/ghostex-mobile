/**
 * The phone's warm chat connection to one computer: one `/api/events?stream=sessionChat` socket for
 * every open chat on it, and each chat request as a direct `POST /api/<method>`, both through the
 * SSH port forward to that computer's gxserver. It is the TypeScript twin of
 * `packages/gx-chat-client` (socket, followers, reconnect ladder) plus the desktop chat's
 * `native_chat/rpc.rs` (one call, one envelope); the chat rules stay in gx-chat-core, which folds
 * these frames exactly as it folds the desktop's.
 *
 * CDXC:Mobile 2026-10-08 DECISION:
 * User picked "Phone: one warm connection" from the chat-open report: each chat request was its
 * own SSH exec + login shell + `ghostex` CLI + HTTP call, with only 3 SSH command slots per
 * computer. Hard rule: "pls dont break things for users who set default to terminal at all". So
 * chat traffic (reads, the live stream, sends, prompt answers) rides one socket and plain HTTP over
 * an SSH port forward, which leaves the SSH command slots to
 * inventory and terminals; the terminal attach path is untouched. Old computers keep the exec path
 * (`transport.ts`): the handshake is `ghostex server endpoint` (missing verb or another wire
 * protocol means old) plus the forward's own probe (an sshd that refuses forwarding), decided
 * before any chat request is sent, never by a request failing first.
 *
 * The socket lives in JavaScript rather than in the phone library's Rust (`gx-chat-client` behind
 * UniFFI) because it is transport, not a chat rule: React Native's WebSocket and fetch reach the
 * loopback forward directly, and a Rust socket would need a thread calling back into JS through new
 * Kotlin and Swift event plumbing plus an HTTP client, and a native rebuild for every change.
 * SEE-ALSO: packages/gx-chat-client/src/wire.rs, apps/desktop/src/app/native_chat/rpc.rs,
 * server/src/server/ws.rs (`handle_events`), apps/mobile/app/src/chat/rust/serverEndpoint.ts
 */

import { AppState, Platform, type AppStateStatus } from 'react-native';

import { GhostexNative } from '../../../modules/ghostex-native/src';
import { ensureConnected } from '../../inventory/client';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { machineNameById } from '../../machines/store';
import {
  ENDPOINT_TIMEOUT_MS,
  forgetCachedServerEndpoint,
  GXSERVER_FORWARD_HOST,
  noteServerEndpointIdentity,
  probeServerHealth,
  readServerEndpoint,
  tryFastPathServerEndpoint,
} from './serverEndpoint';
import { boxForward, boxHandshake, closeBoxForward, type BoxEndpoint } from '../../cloudBoxes/boxLink';
import { cloudBoxEntryOfMachine, homeMachineOf } from '../../cloudBoxes/store';
import { isCloudBoxMachineId, isReachable } from '../../cloudBoxes/types';
import { isDemoMachine } from '../../demo/identity';
import type { RpcAnswer } from './transport';
import type { ChatRpcProblem } from './core-types';
import { beginLinkTransfer, linkProgressAt, linkTransferring, noteLinkProgress } from '../../remote/linkActivity';
import { onPairingChanged, pairingEpoch, samePairing } from '../../machines/pairingEpoch';
import { FrameInflater } from '../../remote/inflate';
import { logAppEvent } from '../../app/appLog';
import { noteGxserverVersion, readGxserverVersion, routeLabel } from '../../remote/connectionTrace';
import { protectOpeningHandshake } from '../../remote/stallWatch';
import { isChannelRefusal } from '../../remote/channelBudget';

/** `GXSERVER_PROTOCOL_VERSION`: the only wire this client speaks. */
const PROTOCOL_VERSION = 1;
const PROTOCOL_HEADER = 'x-gxserver-protocol-version';
/**
 * A computer that lists this sends deflated socket frames when asked (`encoding=deflate`) and gzips JSON answers to a
 * request carrying `COMPRESS_HEADER` (server/src/server/link_compression.rs); the phone's HTTP stack undoes the gzip.
 */
export const LINK_COMPRESSION_CAPABILITY = 'linkCompression';
export const COMPRESS_HEADER = 'x-gxserver-compress';
/** A computer that lists this skips the model catalog on a socket opened with the revision the phone holds. */
const CATALOG_REVISION_CAPABILITY = 'modelCatalogRevision';
/**
 * CDXC:SessionChat 2026-11-12 DECISION: the user chose "Head and tail plus counts" for long tool outputs (Q2729). A
 * computer that lists this cuts them on a chat socket opened with `toolOutputs=cut` and on reads with `cutToolOutputs`
 * (the core sets that from its start config, `host.ts`), keeping what open rows and card labels show; an opened row
 * reads the whole text back for Copy (gx-chat-core `transcript/output_cut.rs`).
 */
export const TOOL_OUTPUT_CUT_CAPABILITY = 'toolOutputCut';
/** `RECONNECT_DELAYS_MS` in `packages/gx-chat-client/src/wire.rs`; the last step repeats. */
const RECONNECT_DELAYS_MS = [500, 1_000, 2_000];
/** The ladder in the background, for Voice mode's computer only: the SSH reconnect's steps. */
const BACKGROUND_RECONNECT_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];
/** Opens that failed in a row before the endpoint is asked for again (port or token may have moved). */
const FAILED_OPENS_BEFORE_RECHECK = 3;
/** How long an older Ghostex is taken at its word before the handshake runs again (it may update). */
const LEGACY_RECHECK_MS = 10 * 60_000;
/** How long "Ghostex is not answering" is kept before the handshake runs again. */
const UNAVAILABLE_RECHECK_MS = 5_000;
/** A handshake the computer was too busy to answer (out of channels) is asked again this soon. */
const BUSY_RECHECK_MS = 1_500;
/** The socket stays open this long after its last chat closes, so the next chat reuses it. */
const IDLE_CLOSE_MS = 30_000;
/** How long a socket that survived the background has to answer its fresh subscribes. */
const RESUME_ANSWER_MS = 5_000;
/** The four chat frame types a chat-only stream carries (`FRAME_TYPES` in `wire.rs`). */
const FRAME_TYPES = new Set(['sessionChatSnapshot', 'sessionChatReplaced', 'sessionChatAppended', 'sessionChatState']);
/** A forward is rebuilt at most this often; failures in between go straight to the exec route. */
const REPAIR_MIN_INTERVAL_MS = 5_000;
/** A watched socket that heard nothing from gxserver this long asks it whether it is still there. */
const QUIET_MS = 5_000;
/** How long that question (`GET /api/health`) may go unanswered before the chat counts as cut off. */
const PROBE_TIMEOUT_MS = 5_000;
/** How often a watched link looks at how long it has been quiet. */
const QUIET_CHECK_MS = 2_500;
/** A silence check answered slower than this gets its own log line with the time. */
const SLOW_QUIET_ANSWER_MS = 1_000;
/**
 * How long a snapshot the socket asked for may take to arrive before the link counts as idle again.
 * Until then a quiet socket is loading it, not lost (CDXC:RemoteMachines 2026-11-10 in
 * src/remote/linkActivity.ts).
 */
const SNAPSHOT_TRANSFER_MAX_MS = 25_000;
/** Reads whose answer can be large (a page of rows, a picture): the link is busy while they run. */
const HEAVY_READ_METHODS = new Set([
  'readSessionChat',
  'readSessionChatImage',
  'readVisualPageThumbnail',
  'readVisualPageSource',
  'readSessionTerminalTail',
  'readSessionChatReport',
]);
/** Requests that only read, so a lost one may simply be asked again. */
const READ_ONLY_METHODS = new Set([
  'readSessionChat',
  'readSessionChatSkills',
  'readSessionChatFiles',
  'readSessionFilesLinks',
  'readSessionChatSent',
  'readSessionChatImage',
  'readVisualPageThumbnail',
  'readVisualPageSource',
  'readSessionTerminalTail',
  'readSessionChatReport',
  'readSessionAgentNote',
  'readCoordinator',
  'readCoordinatorPlaybook',
  'readCoordinatorGuide',
  'readCoordinatorThreads',
  'sessionForkBranches',
  'agentAccounts',
  'listStashedPrompts',
  'browseProjectDirectories',
  'readSharedSettings',
  'readAutomationState',
]);
/** The sends gxserver delivers at most once per `sendRequestId` (`session_chat_send_requests.rs`). */
const LEDGER_SEND_METHODS = new Set(['sendSessionChatMessage', 'queueSessionChatPrompt', 'answerSessionChatPrompt']);

/**
 * What the user reads when a request never got an answer: one plain sentence naming the computer
 * (`machineName`), never a Java exception.
 */
export function unreachableMessage(computer: string): string {
  return `Couldn't reach Ghostex on ${computer}; try again in a moment.`;
}
function timeoutMessage(computer: string): string {
  return `Ghostex on ${computer} didn't answer in time.`;
}

/**
 * How this computer's chat traffic travels: `socket` (the warm link), `legacy` (an older Ghostex, or
 * an sshd that refuses forwarding: one SSH exec per request), or `unavailable` (the handshake could
 * not finish, usually because Ghostex is not running; requests use exec until it is asked again).
 */
export type ChatRoute = 'socket' | 'legacy' | 'unavailable';

/**
 * `sendLedger`: the daemon advertised `sendRequestLedger`, so a send may be retried under its id.
 * `capabilities`: everything `ghostex server endpoint` listed (`voiceAgent` gates Voice mode).
 */
type Endpoint = {
  port: number;
  /** Loopback port last established for this authenticated gxserver, if using SSH. */
  localPort?: number;
  authToken: string;
  sendLedger: boolean;
  capabilities: readonly string[];
  /** A Cloud Box's gxserver (`cloudbox:` machine): reached through `cloudBoxes/boxLink.ts`, not SSH. */
  box?: BoxEndpoint;
};

/** The phone's loopback forward to a computer's gxserver, for sockets other than the chat's. */
export type GxserverLink = { localPort: number; authToken: string; capabilities: readonly string[] };

/**
 * How one request over the link ended: an answer for the core, or `fallBack` when nothing reached
 * gxserver (or a lost request was safe to repeat) and the exec route should carry it instead.
 */
export type LinkAnswer = { kind: 'answered'; answer: RpcAnswer } | { kind: 'fallBack' };

/** One HTTP attempt: answered, never sent (no forward), or lost after it may have been sent. */
type Attempt = { kind: 'answered'; answer: RpcAnswer } | { kind: 'notSent' } | { kind: 'lost'; timedOut: boolean };

/**
 * A socket message's text: a text frame as it is, a binary frame inflated when the socket asked for deflated frames,
 * else null (a frame this socket cannot read, or bytes that do not decode).
 */
export function frameText(data: unknown, inflater: FrameInflater | null): string | null {
  if (typeof data === 'string') return data;
  if (inflater === null || !(data instanceof ArrayBuffer)) return null;
  try {
    return inflater.frame(data);
  } catch {
    return null;
  }
}

function unreachable(endpoint: string, message: string): LinkAnswer {
  return { kind: 'answered', answer: { error: { code: 'unreachable', message, endpoint } } };
}

type LinkState =
  | { kind: 'unknown' }
  | { kind: 'probing'; done: Promise<ChatRoute> }
  | { kind: 'socket'; endpoint: Endpoint }
  | { kind: 'legacy' | 'unavailable'; until: number };

/** React Native's WebSocket constructor, whose third argument the DOM typings do not know. */
type HeaderWebSocket = new (
  url: string,
  protocols: string | string[] | undefined,
  options: { headers: Record<string, string> },
) => WebSocket;

/** One conversation the socket follows. */
type Follower = {
  projectId: string;
  sessionId: string;
  limit: number;
  onFrame(frame: Record<string, unknown>, rawJson?: string): void;
  /** The newest frame handed to this chat, which a resubscribe resumes from (`CHAT_RESUME_CAPABILITY`). */
  position?: { serverId: string; epoch: number; seq: number };
};

/**
 * CDXC:SessionChat 2026-11-12 DECISION:
 * The user chose to resume a chat from where it was after a reconnect (Q2720): every new socket and every return to the
 * app resubscribed each followed chat and got its whole snapshot again. On a computer that lists this, the resubscribe
 * carries the position of the newest frame this chat got, and gxserver answers `sessionChatResumed` plus only the frames
 * after it, or the snapshot as before when it cannot (server/src/session_chat_stream.rs).
 */
const CHAT_RESUME_CAPABILITY = 'chatResume';

function followerKey(projectId: string, sessionId: string): string {
  return JSON.stringify([projectId, sessionId]);
}

function errorCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function foreground(): boolean {
  return AppState.currentState !== 'background';
}

/** The computer whose chat link keeps reconnecting in the background (Read aloud's Voice mode). */
let backgroundMachineId: string | null = null;

/**
 * Lets one computer's chat link reconnect while the app is in the background, or none (`null`).
 *
 * CDXC:VoiceMode 2026-10-22 WHY: in the background nothing reconnects, so a cell handover while driving would end Auto-read without a word. While Voice mode reads a chat, its computer alone keeps retrying (SSH on its own ladder in `src/app/autoReconnect.ts`, the socket here on the same slower steps), and only until Voice mode stops.
 */
export function keepChatLinkInBackground(machineId: string | null): void {
  backgroundMachineId = machineId;
}

/** Whether `machineId` is the computer Voice mode keeps reconnecting in the background. */
export function chatLinkKeptInBackground(machineId: string): boolean {
  return backgroundMachineId === machineId;
}

function mayReconnect(machineId: string): boolean {
  return foreground() || chatLinkKeptInBackground(machineId);
}

const cutOffListeners = new Set<(machineId: string) => void>();

/**
 * Hears a computer whose open chat just went silent: its socket heard nothing and gxserver did not
 * answer `GET /api/health` either (`watchSilence`). Once per silence, not on every failed check.
 *
 * CDXC:RemoteMachines 2026-11-07 WHY: until then a tunnel that stalled mid-chat (a Wi-Fi to cellular
 * handover on iOS, which reports no network change, or a relay path that died) was replaced only
 * when the Sessions poll's own command timed out, 20 s later, and the chat said "Reconnecting…" all
 * that time (#490). The silent chat is the earliest sign, about 10 s in, so it starts the reconnect.
 */
export function onChatLinkCutOff(listener: (machineId: string) => void): () => void {
  cutOffListeners.add(listener);
  return () => cutOffListeners.delete(listener);
}

const stuckListeners = new Set<(machineId: string) => void>();

/**
 * How long after an open chat went silent it is called stuck, a step at a time while it stays silent: the
 * "Reconnecting to …" card shows at 5 s (`ConnectionLostNotice.tsx`), so the first step is 10 s of it.
 */
export const STUCK_AFTER_MS = [15_000, 45_000, 105_000] as const;

/**
 * Hears a computer whose open chat is still silent `STUCK_AFTER_MS` after it went silent, in front.
 *
 * CDXC:RemoteMachines 2026-12-17 WHY: issue #1163 (reopened): "Reconnecting…" spun for minutes after a return to the
 * front and only a force-quit dialled again. A chat that stays silent without recent progress gives up on its connection
 * and dials again from nothing (`redialFresh` in src/app/autoReconnect.ts), twice more on later steps, and the card
 * shows Retry for the person to do the same.
 */
export function onChatLinkStuck(listener: (machineId: string) => void): () => void {
  stuckListeners.add(listener);
  return () => stuckListeners.delete(listener);
}

/**
 * Hooks for pairing over SSH (`machines/sshPairing.ts`, GitHub #495), which registers them when the
 * app loads it, so this module stays free of it: a finished handshake (with the computer's
 * capabilities), and a bearer token the computer refused (HTTP 401).
 */
type HandshakeListener = (machine: MachineConnectionTarget, capabilities: readonly string[]) => void;
type RefusedTokenListener = (machine: MachineConnectionTarget, token: string) => void;
const handshakeListeners = new Set<HandshakeListener>();
const refusedTokenListeners = new Set<RefusedTokenListener>();

export function onChatLinkHandshake(listener: HandshakeListener): () => void {
  handshakeListeners.add(listener);
  return () => handshakeListeners.delete(listener);
}

export function onChatLinkTokenRefused(listener: RefusedTokenListener): () => void {
  refusedTokenListeners.add(listener);
  return () => refusedTokenListeners.delete(listener);
}

class ChatMachineLink {
  private state: LinkState = { kind: 'unknown' };
  /** The last handshake found the computer out of channels (`unavailable`, busy), until the next one settles. */
  private lastHandshakeBusy = false;
  /** The route the last handshake settled on, so listeners hear only real changes. */
  private lastRoute: ChatRoute | null = null;
  private readonly routeListeners = new Set<(route: ChatRoute) => void>();
  private readonly followers = new Map<string, Follower>();
  /** The model catalog this computer's gxserver last pushed on the socket, or null before its first. */
  private modelCatalog: unknown = null;
  /** The `catalogRevision` of `modelCatalog`, sent when a socket opens so it need not start with the catalog again. */
  private modelCatalogRevision: string | null = null;
  private readonly catalogListeners = new Set<(catalog: unknown) => void>();
  private socket: WebSocket | null = null;
  private socketOpen = false;
  /** Bumped for every socket, so a late callback of a replaced one does nothing. */
  private socketGeneration = 0;
  private connecting = false;
  private failedOpens = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private repairing: Promise<void> | null = null;
  private lastRepairAt = 0;
  /** Set when the app went to the background, so the next `active` checks the open socket. */
  private wasBackgrounded = false;
  /** Armed while a socket that survived the background owes an answer (`checkResumedSocket`). */
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly socketListeners = new Set<(open: boolean) => void>();
  /** When gxserver was last heard: the socket opened or sent something, or a request was answered. */
  private lastHeardAt = 0;
  /** `silentSince`. */
  private silence: number | null = null;
  private readonly silenceListeners = new Set<() => void>();
  private quietTimer: ReturnType<typeof setInterval> | null = null;
  /** The next `STUCK_AFTER_MS` step of this silence, and which step it is. */
  private stuckTimer: ReturnType<typeof setTimeout> | null = null;
  private stuckStep = 0;
  /** When the app last came to the front: a silence counts toward `STUCK_AFTER_MS` only from then. */
  private frontSince = Date.now();
  private connectedAt: number | null = null;
  private probing = false;
  /** Ends the heavy transfer of a snapshot the socket asked for, once its first frame arrives. */
  private owedSnapshot: ((delivered: boolean) => void) | null = null;

  constructor(private machine: MachineConnectionTarget) {
    AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'background') this.wasBackgrounded = true;
      if (next === 'active' && this.wasBackgrounded) this.frontSince = Date.now();
      this.armStuck();
      if (next !== 'active') return;
      const resumed = this.wasBackgrounded;
      this.wasBackgrounded = false;
      if (resumed && this.socket !== null) this.checkResumedSocket();
      else this.reconnectNow();
    });
    GhostexNative.addListener('onConnectionState', (event) => {
      if (event.machineId !== this.machine.id) return;
      this.connectedAt = event.state === 'connected' && Platform.OS === 'ios' ? Date.now() : null;
      this.armStuck();
      if (event.state !== 'connected') return;
      // A new SSH connection means the old forward, and any socket riding it, is gone.
      if (this.socket !== null) this.replaceSocket();
      else this.reconnectNow();
      // CDXC:RemoteMachines 2026-12-21 WHY: #1924. The first endpoint read shares the iPhone's
      // two slots with the sessions list. A slow echo at 8 + 8 s could kill both before the
      // endpoint's own 20 s deadline. A confirmed closed socket still recovers immediately.
      if (this.connectedAt !== null && this.state.kind === 'probing' && this.silence !== null) {
        protectOpeningHandshake(this.machine.id, this.state.done, this.connectedAt + ENDPOINT_TIMEOUT_MS);
      }
    });
  }

  /** The newest connection target for this computer (credentials can change while the app runs). */
  retarget(machine: MachineConnectionTarget): void {
    this.machine = machine;
  }

  /** The route already known, or `null` when the handshake has to run (again). */
  current(): ChatRoute | null {
    const state = this.state;
    if (state.kind === 'socket') return 'socket';
    if ((state.kind === 'legacy' || state.kind === 'unavailable') && Date.now() < state.until) return state.kind;
    return null;
  }

  /** The route for the next request, running the handshake when nothing current is known. */
  route(): Promise<ChatRoute> {
    // The demo computer has no gxserver. Stay off the socket so a handshake cannot dial.
    if (isDemoMachine(this.machine)) {
      this.state = { kind: 'unavailable', until: Date.now() + UNAVAILABLE_RECHECK_MS };
      this.lastRoute = 'unavailable';
      return Promise.resolve('unavailable');
    }
    const known = this.current();
    if (known !== null) return Promise.resolve(known);
    if (this.state.kind === 'probing') return this.state.done;
    const handshakeAt = Date.now();
    const done = this.handshake().then((outcome) => {
      const previous = this.lastRoute;
      this.lastRoute = outcome.route;
      const busy = outcome.route === 'unavailable' && outcome.busy === true;
      this.lastHandshakeBusy = busy;
      this.state =
        outcome.route === 'socket'
          ? { kind: 'socket', endpoint: outcome.endpoint }
          : {
              kind: outcome.route,
              until:
                Date.now() +
                (outcome.route === 'legacy' ? LEGACY_RECHECK_MS : busy ? BUSY_RECHECK_MS : UNAVAILABLE_RECHECK_MS),
            };
      // Every handshake, with its time and the connection's route: a slow or failing one is part of a drop's story.
      logAppEvent(
        `Chat link: ${this.machine.id} handshake ${outcome.route} in ${Date.now() - handshakeAt}ms over ${routeLabel(this.machine)}${
          busy ? ' (computer busy, asking again soon)' : ''
        }`,
      );
      if (outcome.route !== previous) for (const listener of this.routeListeners) listener(outcome.route);
      if (outcome.route === 'socket') this.ensureSocket();
      return outcome.route;
    });
    this.state = { kind: 'probing', done };
    return done;
  }

  /**
   * The route for a user's own read of this computer (its updates, tools and skills): when it reads `unavailable`, the
   * link is repaired once (a stale forward, a handshake the computer was too busy for) before the caller says the
   * computer can't be reached.
   */
  /** Whether an `unavailable` route came from a computer that was only busy (out of channels), not unreachable. */
  routeBusy(): boolean {
    return this.state.kind === 'unavailable' && this.lastHandshakeBusy;
  }

  async routeOrRepair(): Promise<ChatRoute> {
    const first = await this.route();
    if (first !== 'unavailable' || isDemoMachine(this.machine)) return first;
    this.forgetRoute();
    await this.repair();
    return this.route();
  }

  /**
   * CDXC:AgentModelCatalog 2026-10-17 WHY: gxserver serves the model lineups its own CLIs print, so
   * each computer's catalog is its own (the Mac's Cursor account lists other models than the
   * Windows machine's). The catalog a computer pushes reaches only that computer's chats, as on
   * desktop (`adopt_catalog` in apps/desktop/src/app/gx_chat/transport.rs); until 2026-10-17 the
   * phone dropped the pushes and every chat showed the build's bundled list.
   */
  currentModelCatalog(): unknown {
    return this.modelCatalog;
  }

  /** Hears every model catalog this computer pushes. */
  onModelCatalog(listener: (catalog: unknown) => void): () => void {
    this.catalogListeners.add(listener);
    return () => this.catalogListeners.delete(listener);
  }

  /** Called with each new route once the handshake settles on a different one. */
  onRouteChange(listener: (route: ChatRoute) => void): () => void {
    this.routeListeners.add(listener);
    return () => this.routeListeners.delete(listener);
  }

  /** Whether the chat socket is open now (Voice mode's "reconnecting" line and 5-minute rule). */
  socketUp(): boolean {
    return this.socketOpen;
  }

  /** Hears the chat socket open and close. */
  onSocketChange(listener: (open: boolean) => void): () => void {
    this.socketListeners.add(listener);
    return () => this.socketListeners.delete(listener);
  }

  private setSocketOpen(open: boolean): void {
    if (this.socketOpen === open) return;
    this.socketOpen = open;
    if (open) this.heard();
    else if (this.followers.size > 0) this.setSilence(this.silence ?? Date.now());
    for (const listener of this.socketListeners) listener(open);
  }

  /**
   * Since when this computer's open chats have heard nothing from gxserver (a `Date.now()` time),
   * or null while they do: their socket is down (closed, or not open yet), or it went quiet and
   * gxserver did not answer `GET /api/health` in time (`watchSilence`). A chat on the exec route
   * follows no socket and is never silent here.
   */
  silentSince(): number | null {
    return this.silence;
  }

  /**
   * Hears every change of `silentSince` while a chat on this computer is on screen. While anyone
   * watches, a socket that has heard nothing for `QUIET_MS` asks gxserver whether it is still there.
   *
   * CDXC:SessionChat 2026-10-23 WHY: the socket rides an SSH port forward, so when the network stops
   * carrying packets (Wi-Fi gone dead, a stalled tunnel) nothing closes: SSH notices only once its
   * keepalives go unanswered, minutes later at the default 30-second interval, and until then the
   * chat looked live. An iPhone test cut the network for 20 seconds and the chat said nothing; the
   * user asked for that to be fixed. The question is gxserver's open `GET /api/health`, which every
   * version answers without a token.
   */
  watchSilence(listener: () => void): () => void {
    this.silenceListeners.add(listener);
    this.quietTimer ??= setInterval(() => this.checkQuiet(), QUIET_CHECK_MS);
    this.armStuck();
    return () => {
      this.silenceListeners.delete(listener);
      this.armStuck();
      if (this.silenceListeners.size > 0 || this.quietTimer === null) return;
      clearInterval(this.quietTimer);
      this.quietTimer = null;
    };
  }

  private setSilence(since: number | null): void {
    if (this.silence === since) return;
    this.silence = since;
    if (since === null) this.stuckStep = 0;
    this.armStuck();
    for (const listener of this.silenceListeners) listener();
  }

  /** Times this silence's next `STUCK_AFTER_MS` step while a chat on this computer is on screen, in front. */
  private armStuck(): void {
    if (this.stuckTimer !== null) clearTimeout(this.stuckTimer);
    this.stuckTimer = null;
    const since = this.silence;
    const step = STUCK_AFTER_MS[this.stuckStep];
    if (since === null || step === undefined || this.silenceListeners.size === 0 || !foreground()) return;
    // Time in the background does not count: the return to the front checks or dials first (`recoverConnections`).
    const from = Math.max(since, this.frontSince);
    // The foreground dial can take most of the first step. Give the new link one endpoint
    // timeout, without delaying recovery when no connection came up.
    const due = this.connectedAt === null ? from + step : Math.max(from + step, this.connectedAt + ENDPOINT_TIMEOUT_MS);
    this.stuckTimer = setTimeout(
      () => {
        this.stuckTimer = null;
        if (this.silence !== since || this.silenceListeners.size === 0 || !foreground()) return;
        this.stuckStep += 1;
        logAppEvent(
          `Chat link: ${this.machine.id} still reconnecting after ${Math.round((Date.now() - from) / 1000)} s in front`,
        );
        const progress = linkProgressAt(this.machine.id);
        if (
          this.connectedAt !== null &&
          progress > Math.max(from, this.connectedAt) &&
          Date.now() - progress < STUCK_AFTER_MS[0] &&
          (!this.connecting || this.stuckStep === 1)
        ) {
          // A read on this link answered. Leave the other reads alone and retry only chat.
          if (!this.connecting) this.replaceSocket();
        } else {
          for (const listener of stuckListeners) listener(this.machine.id);
        }
        this.armStuck();
      },
      Math.max(0, due - Date.now()),
    );
  }

  /** gxserver answered something. Until the socket is open the chat is not live, so it stays silent. */
  private heard(): void {
    this.lastHeardAt = Date.now();
    noteLinkProgress(this.machine.id);
    if (this.socketOpen) this.setSilence(null);
  }

  /** The socket asked for a snapshot: until its first frame, a quiet link is loading it. */
  private oweSnapshot(): void {
    this.owedSnapshot ??= beginLinkTransfer(this.machine.id, SNAPSHOT_TRANSFER_MAX_MS);
  }

  private settleOwedSnapshot(delivered: boolean): void {
    const owed = this.owedSnapshot;
    this.owedSnapshot = null;
    owed?.(delivered);
  }

  /** When anything last came back from this computer: on this socket or any other call over its connection. */
  private lastProgressAt(): number {
    return Math.max(this.lastHeardAt, linkProgressAt(this.machine.id));
  }

  /**
   * CDXC:RemoteMachines 2026-11-10 WHY: the socket's own frames are not the only sign of life. A
   * big transfer on the same SSH connection (a snapshot, an upload) can hold the socket quiet for
   * longer than `QUIET_MS` while everything works, and `GET /api/health` would only queue behind
   * it; then a quiet link is busy, not cut off, and an answer to any other call proves it alive
   * (src/remote/linkActivity.ts).
   */
  private checkQuiet(): void {
    const state = this.state;
    if (this.probing || !this.socketOpen || state.kind !== 'socket' || !foreground()) return;
    const lastProgress = this.lastProgressAt();
    if (this.silence !== null && lastProgress > this.silence) this.heard();
    if (Date.now() - lastProgress < QUIET_MS) return;
    if (linkTransferring(this.machine.id)) return;
    this.probing = true;
    const askedAt = Date.now();
    const generation = this.socketGeneration;
    void this.probe(state.endpoint).then((answered) => {
      this.probing = false;
      // A quick answer is written the same way each time so a long quiet chat collapses to one line ("×N").
      const tookMs = Date.now() - askedAt;
      logAppEvent(
        answered && tookMs < SLOW_QUIET_ANSWER_MS
          ? `Chat link: ${this.machine.id} quiet, gxserver check answered`
          : `Chat link: ${this.machine.id} quiet ${Math.round((askedAt - lastProgress) / 1000)} s, gxserver check ${
              answered ? `answered in ${tookMs}ms` : 'got no answer'
            }`,
      );
      if (answered) this.heard();
      // A socket replaced meanwhile, or a frame that came in while the question hung, says nothing about now.
      else if (
        generation === this.socketGeneration &&
        this.lastProgressAt() < askedAt &&
        !linkTransferring(this.machine.id) &&
        this.socketOpen &&
        this.followers.size > 0
      ) {
        const wasHeard = this.silence === null;
        this.setSilence(this.silence ?? this.lastHeardAt);
        if (wasHeard) for (const listener of cutOffListeners) listener(this.machine.id);
      }
    });
  }

  /**
   * Whether gxserver answers `GET /api/health` over the forward within `PROBE_TIMEOUT_MS`. Any answer
   * counts. It asks the forward as it is and never dials: that is the reconnect's job.
   */
  private async probe(endpoint: Endpoint): Promise<boolean> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(false);
      }, PROBE_TIMEOUT_MS);
    });
    const asked = (async () => {
      const localPort =
        endpoint.box !== undefined
          ? await boxForward(this.machine.id, endpoint.box)
          : (await GhostexNative.startPortForward(this.machine.id, endpoint.port, GXSERVER_FORWARD_HOST)).localPort;
      const response = await fetch(`http://127.0.0.1:${localPort}/api/health`, { signal: controller.signal });
      await response.text();
      return true;
    })().catch(() => false);
    try {
      return await Promise.race([asked, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** What this computer's gxserver advertised, once a handshake settled on the socket route. */
  capabilities(): readonly string[] | null {
    return this.state.kind === 'socket' ? this.state.endpoint.capabilities : null;
  }

  /**
   * The loopback forward and token for another socket to this computer's gxserver (the voice
   * agent's `/api/voice`), or null when the computer has no socket route. `repair` first rebuilds
   * a forward a socket was just lost on (the same repair a lost chat request runs).
   */
  async gxserverLink(options: { repair?: boolean } = {}): Promise<GxserverLink | null> {
    if (options.repair === true) await this.repair();
    if ((await this.route()) !== 'socket') return null;
    const state = this.state;
    if (state.kind !== 'socket') return null;
    const localPort = await this.forward(state.endpoint);
    return { localPort, authToken: state.endpoint.authToken, capabilities: state.endpoint.capabilities };
  }

  /**
   * Loopback port to this computer's gxserver for passive round-trip checks when the socket route and
   * SSH connection are already up, or null otherwise. Never dials SSH or runs the handshake, so a
   * disconnected or reconnecting computer cannot stall passive health checks.
   */
  async healthLocalPort(timeoutMs: number): Promise<number | null> {
    const state = this.state;
    if (state.kind !== 'socket' || state.endpoint.box !== undefined) return null;
    if (!(await GhostexNative.isConnected(this.machine.id).catch(() => false))) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const forward = GhostexNative.startPortForward(this.machine.id, state.endpoint.port, GXSERVER_FORWARD_HOST)
      .then(({ localPort }) => {
        if (this.state === state) state.endpoint.localPort = localPort;
        return localPort;
      })
      .catch(() => null);
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), Math.max(0, timeoutMs));
    });
    try {
      return await Promise.race([forward, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- the handshake -----------------------------------------------------------------------------

  private async handshake(): Promise<
    { route: 'socket'; endpoint: Endpoint } | { route: 'legacy' } | { route: 'unavailable'; busy?: boolean }
  > {
    if (isCloudBoxMachineId(this.machine.id)) return this.boxHandshake();
    // An answer read over the connection of a pairing the entry no longer has is that computer's
    // endpoint and token, not this entry's (machines/pairingEpoch.ts).
    const epoch = pairingEpoch(this.machine.id);
    try {
      // Fast path: when gxserverPort and token are already known, open the forward directly and
      // verify with one authenticated `/api/health/server` call instead of spawning a remote shell.
      const fast = await tryFastPathServerEndpoint(this.machine);
      if (!samePairing(this.machine.id, epoch)) return { route: 'unavailable' };
      if (fast !== null) {
        const sendLedger = fast.capabilities.includes('sendRequestLedger');
        const machine = this.machine;
        setTimeout(() => handshakeListeners.forEach((listener) => listener(machine, fast.capabilities)), 0);
        return {
          route: 'socket',
          endpoint: {
            port: fast.port,
            localPort: fast.localPort,
            authToken: fast.authToken,
            sendLedger,
            capabilities: fast.capabilities,
          },
        };
      }
      const answer = await readServerEndpoint(this.machine);
      if (!samePairing(this.machine.id, epoch)) return { route: 'unavailable' };
      if (answer.kind === 'unsupported') return { route: 'legacy' };
      if (answer.kind === 'failed') return { route: 'unavailable' };
      // A computer on another wire protocol keeps the exec path, whose CLI speaks its own daemon's.
      if (answer.protocolVersion !== PROTOCOL_VERSION) return { route: 'legacy' };
      const forward = await GhostexNative.startPortForward(this.machine.id, answer.port, GXSERVER_FORWARD_HOST);
      // Record the daemon's version & build identity (for logs and future cold-launch fast-path verification).
      void probeServerHealth(forward.localPort, answer.authToken).then((health) => {
        if (health !== null && health.status === 200 && health.version !== null) {
          noteGxserverVersion(this.machine.id, health.version);
          noteServerEndpointIdentity(this.machine.id, answer.port, health.version, health.buildIdentity ?? undefined);
        } else {
          void readGxserverVersion(this.machine.id, forward.localPort);
        }
      });
      const sendLedger = answer.capabilities.includes('sendRequestLedger');
      const machine = this.machine;
      // After this handshake settles, so a listener's own requests don't wait on it.
      setTimeout(() => handshakeListeners.forEach((listener) => listener(machine, answer.capabilities)), 0);
      return {
        route: 'socket',
        endpoint: {
          port: answer.port,
          localPort: forward.localPort,
          authToken: answer.authToken,
          sendLedger,
          capabilities: answer.capabilities,
        },
      };
    } catch (error) {
      // An sshd with `AllowTcpForwarding no` will never carry the link; anything else may pass.
      const code = errorCode(error);
      if (code === 'E_FORWARDING_PROHIBITED') return { route: 'legacy' };
      // Out of channels, or the phone's own slots full: the computer is there, just busy (src/remote/channelBudget.ts).
      return { route: 'unavailable', busy: isChannelRefusal(error) || code === 'E_BUSY' };
    }
  }

  /**
   * A Cloud Box's handshake: its connect info from the box's computer (or the phone's stored copy),
   * then a probe of the forward. A box that is not up answers `unavailable` without any network
   * call, so opening a sleeping box's chat never wakes it (Q1013); a box is never `legacy`.
   */
  private async boxHandshake(): Promise<{ route: 'socket'; endpoint: Endpoint } | { route: 'unavailable' }> {
    try {
      const box = await boxHandshake(this.machine.id);
      if (box === null) return { route: 'unavailable' };
      const localPort = await boxForward(this.machine.id, box);
      return {
        route: 'socket',
        endpoint: {
          port: box.info.gxserverPort,
          localPort,
          authToken: box.info.gxserverToken,
          // A box runs the gxserver its creator installed, which has the send ledger.
          sendLedger: true,
          capabilities: [],
          box,
        },
      };
    } catch {
      return { route: 'unavailable' };
    }
  }

  /**
   * Forgets the known route of a woken Cloud Box, so the next request runs the handshake at once:
   * a box that slept may come back on another address or port (a `local` box's Docker port, a Boat
   * box on a new machine), and an `unavailable` answer would otherwise wait out its recheck time.
   */
  forgetRoute(): void {
    if (this.state.kind !== 'probing') this.state = { kind: 'unknown' };
  }

  /** The route by a handshake that starts now: one still running may be with what the phone had there before. */
  async newRoute(): Promise<ChatRoute> {
    if (this.state.kind === 'probing') await this.state.done;
    this.forgetRoute();
    return this.route();
  }

  /** Forgets the endpoint so the next request or reconnect asks the computer again. */
  private recheck(): void {
    if (this.state.kind === 'socket') this.state = { kind: 'unknown' };
  }

  /** The next request shakes hands again: this phone just got (or lost) a token of its own here. */
  forgetEndpoint(): void {
    forgetCachedServerEndpoint(this.machine.id);
    this.recheck();
  }

  /**
   * Rebuilds the route after a request or socket was lost on the forward.
   *
   * CDXC:Mobile 2026-10-09 WHY: the forward's loopback listener accepts every connection even when
   * the SSH channel behind it cannot be opened (SSH dropped, the tunnel stalled, gxserver
   * restarting), and it closes each one at once, which OkHttp reports as "unexpected end of
   * stream". `startPortForward` hands back a cached listener without probing it, so asking it again
   * kept every request and the chat socket on the dead one. Here the cached forward is closed, the
   * SSH connection is verified (`ensureConnected` with `verify`, the reconnect rule), and the
   * handshake runs again, which opens and probes a fresh forward. Once per `REPAIR_MIN_INTERVAL_MS`.
   */
  private repair(): Promise<void> {
    if (this.repairing !== null) return this.repairing;
    if (Date.now() - this.lastRepairAt < REPAIR_MIN_INTERVAL_MS) return Promise.resolve();
    this.lastRepairAt = Date.now();
    const state = this.state;
    this.repairing = (async () => {
      if (state.kind === 'socket') {
        this.state = { kind: 'unknown' };
        if (state.endpoint.box !== undefined) await closeBoxForward(this.machine.id, state.endpoint.box);
        else await GhostexNative.stopPortForward(this.machine.id, state.endpoint.port).catch(() => undefined);
      }
      if (!isCloudBoxMachineId(this.machine.id)) {
        await ensureConnected(this.machine, { verify: true, reason: 'the chat link repair' }).catch(() => undefined);
      }
      await this.route();
    })().finally(() => {
      this.repairing = null;
    });
    return this.repairing;
  }

  /**
   * Whether a request lost on the forward may be sent again. Reads may. A send may only when
   * gxserver advertised its send ledger and the request names its `sendRequestId`: the first attempt
   * may already have typed the message, and the ledger answers a repeat from that attempt instead of
   * typing it twice. Every other request is left to the user.
   */
  private retrySafe(method: string, params: unknown, endpoint: Endpoint): boolean {
    if (READ_ONLY_METHODS.has(method)) return true;
    if (method === 'projectPickerPlaces') {
      const record = params as { pin?: unknown; unpin?: unknown } | null;
      return record?.pin === undefined && record?.unpin === undefined;
    }
    if (method === 'coordinatorControlPanel') {
      const op = (params as { op?: unknown } | null)?.op;
      return op === 'read' || op === 'stamp' || op === 'ruleList' || op === 'preview';
    }
    const sendRequestId = (params as { sendRequestId?: unknown } | null)?.sendRequestId;
    return LEDGER_SEND_METHODS.has(method) && endpoint.sendLedger && typeof sendRequestId === 'string';
  }

  /**
   * The phone's loopback port for this computer's gxserver. Both calls are cheap when the SSH
   * connection and the forward are alive; after a reconnect (which closes every forward) they
   * dial and forward again.
   */
  private async forward(endpoint: Endpoint): Promise<number> {
    if (endpoint.box !== undefined) {
      try {
        const localPort = await boxForward(this.machine.id, endpoint.box);
        endpoint.localPort = localPort;
        return localPort;
      } catch (error) {
        this.recheck();
        throw error;
      }
    }
    await ensureConnected(this.machine);
    try {
      const { localPort } = await GhostexNative.startPortForward(this.machine.id, endpoint.port, GXSERVER_FORWARD_HOST);
      endpoint.localPort = localPort;
      return localPort;
    } catch (error) {
      // Nothing listens on the old port: gxserver is down or moved.
      if (errorCode(error) === 'E_PORT_NOT_LISTENING') {
        forgetCachedServerEndpoint(this.machine.id);
        this.recheck();
      }
      throw error;
    }
  }

  // ---- requests ----------------------------------------------------------------------------------

  /**
   * One chat request over the forward, answered in the core's terms like `native_chat/rpc.rs`.
   * Never throws. A request lost on the forward repairs the link, then a read (or a ledger send) is
   * sent once more over the fresh forward and, failing that, handed to the exec route; anything
   * else answers `unreachable` with one plain sentence, which the core treats like a failed SSH
   * command (a read retries quietly, a send returns to the composer under the same
   * `sendRequestId`).
   */
  async request(method: string, params: unknown, timeoutMs: number): Promise<LinkAnswer> {
    const endpoint = `/api/${method}`;
    const state = this.state;
    if (state.kind !== 'socket') return { kind: 'fallBack' };
    const retrySafe = this.retrySafe(method, params, state.endpoint);
    const first = await this.attempt(state.endpoint, method, params, timeoutMs);
    if (first.kind === 'answered') return first;
    if (first.kind === 'notSent') return { kind: 'fallBack' };
    // A timed-out request may still be running on the computer; the core decides what follows.
    if (first.timedOut) return unreachable(endpoint, timeoutMessage(machineNameById(this.machine.id)));
    await this.repair();
    if (!retrySafe) return unreachable(endpoint, unreachableMessage(machineNameById(this.machine.id)));
    const repaired = this.state;
    if (repaired.kind === 'socket') {
      const second = await this.attempt(repaired.endpoint, method, params, timeoutMs);
      if (second.kind === 'answered') return second;
      if (second.kind === 'lost' && second.timedOut) {
        return unreachable(endpoint, timeoutMessage(machineNameById(this.machine.id)));
      }
    }
    return { kind: 'fallBack' };
  }

  /**
   * Already-established loopback port to this computer's gxserver for passive background work
   * (such as preloading upcoming Inbox Live pages), or null if not currently live.
   * Never calls `ensureConnected`, `startPortForward`, `boxHandshake`, `boxForward`, or `repair()`,
   * so background prefetch cannot dial offline computers, open new SSH channels, or wake sleeping
   * Cloud Boxes.
   */
  async passiveGxserverLocalPort(): Promise<number | null> {
    const state = this.state;
    if (state.kind !== 'socket') return null;
    const { port, localPort, box } = state.endpoint;
    if (!localPort) return null;
    if (box !== undefined) {
      const entry = cloudBoxEntryOfMachine(this.machine.id);
      if (entry === null || !isReachable(entry.box.state)) return null;
      if (box.info.transport === 'direct') {
        const home = homeMachineOf(box.info.boxId);
        if (home === null || !(await GhostexNative.isConnected(home.id).catch(() => false))) return null;
        const forwards = await GhostexNative.listPortForwards(home.id).catch(() => []);
        if (!forwards.some((f) => f.localPort === localPort)) return null;
      }
      return state === this.state && state.endpoint.localPort === localPort ? localPort : null;
    }
    if (!(await GhostexNative.isConnected(this.machine.id).catch(() => false))) return null;
    const forwards = await GhostexNative.listPortForwards(this.machine.id).catch(() => []);
    if (
      state !== this.state ||
      state.endpoint.localPort !== localPort ||
      !forwards.some((f) => f.remotePort === port && f.localPort === localPort)
    ) {
      return null;
    }
    return localPort;
  }

  /**
   * Passive, non-dialing, non-repairing HTTP request over an already-established forward.
   * Never calls `ensureConnected`, `startPortForward`, `boxForward`, or `repair()`, so background
   * prefetches cannot dial offline computers, open new forwards, trigger reconnect storms, or
   * probe paused/stopped Cloud Boxes.
   */
  async passiveRequest(method: string, params: unknown, timeoutMs: number): Promise<LinkAnswer> {
    const state = this.state;
    if (state.kind !== 'socket') return { kind: 'fallBack' };
    const { port, localPort, box } = state.endpoint;
    if (!localPort) return { kind: 'fallBack' };
    if (box !== undefined) {
      const entry = cloudBoxEntryOfMachine(this.machine.id);
      if (entry === null || !isReachable(entry.box.state)) return { kind: 'fallBack' };
      if (box.info.transport === 'direct') {
        const home = homeMachineOf(box.info.boxId);
        if (home === null || !(await GhostexNative.isConnected(home.id).catch(() => false))) {
          return { kind: 'fallBack' };
        }
        const forwards = await GhostexNative.listPortForwards(home.id).catch(() => []);
        if (!forwards.some((f) => f.localPort === localPort)) return { kind: 'fallBack' };
      }
    } else {
      if (!(await GhostexNative.isConnected(this.machine.id).catch(() => false))) return { kind: 'fallBack' };
      const forwards = await GhostexNative.listPortForwards(this.machine.id).catch(() => []);
      if (
        state !== this.state ||
        state.endpoint.localPort !== localPort ||
        !forwards.some((f) => f.remotePort === port && f.localPort === localPort)
      ) {
        return { kind: 'fallBack' };
      }
    }
    if (state !== this.state || state.endpoint.localPort !== localPort) return { kind: 'fallBack' };
    const result = await this.attemptOnce(state.endpoint, method, params, timeoutMs, localPort);
    if (state !== this.state || result.kind !== 'answered') return { kind: 'fallBack' };
    return result;
  }

  /** Device checks observe the existing link. Never run request's repair or token recovery. */
  async deviceChecks(trial?: ConfirmedTrial): Promise<RpcAnswer | null> {
    const state = this.state;
    if (state.kind !== 'socket' || state.endpoint.box) return null;
    // startPortForward can replace a listener. Only use the existing pair
    // of ports established for this authenticated endpoint.
    const { port, localPort } = state.endpoint;
    if (!localPort) return null;
    const deadline = Date.now() + (trial ? 45_000 : 18_000);
    const forwards = await GhostexNative.listPortForwards(this.machine.id);
    if (
      state !== this.state ||
      state.endpoint.localPort !== localPort ||
      !forwards.some((f) => f.remotePort === port && f.localPort === localPort)
    )
      return null;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const result = await this.attemptOnce(
      state.endpoint,
      trial ? 'deviceAgentTrial' : 'deviceChecks',
      trial ?? { check: true, offerTrial: true },
      remaining,
      localPort,
    );
    if (state !== this.state) return null;
    return result.kind === 'answered' ? result.answer : null;
  }

  /** `request` for a caller with no exec route of its own: a fall-back answers `unreachable`. */
  async rpc(method: string, params: unknown, timeoutMs: number): Promise<RpcAnswer> {
    const sent = await this.request(method, params, timeoutMs);
    if (sent.kind === 'answered') return sent.answer;
    const message = unreachableMessage(machineNameById(this.machine.id));
    return { error: { code: 'unreachable', message, endpoint: `/api/${method}` } };
  }

  /**
   * One HTTP attempt through the forward, sent again while gxserver answers that it is still
   * starting (HTTP 503 `serverStarting`), after the delay it advises and within `timeoutMs`: such a
   * request used to wait in the starting gxserver's listen backlog, and nothing ran behind that
   * answer, so a resend cannot run it twice (the rule: packages/gx-protocol/src/starting.rs).
   */
  private async attempt(endpointInfo: Endpoint, method: string, params: unknown, timeoutMs: number): Promise<Attempt> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const result = await this.attemptOnce(endpointInfo, method, params, Math.max(1, deadline - Date.now()));
      const retryAfterMs = result.kind === 'answered' ? result.startingRetryAfterMs : undefined;
      if (retryAfterMs === undefined || Date.now() + retryAfterMs >= deadline) return result;
      await new Promise((resolve) => setTimeout(resolve, retryAfterMs));
    }
  }

  private async attemptOnce(
    endpointInfo: Endpoint,
    method: string,
    params: unknown,
    timeoutMs: number,
    observedPort?: number,
  ): Promise<Attempt & { startingRetryAfterMs?: number }> {
    const endpoint = `/api/${method}`;
    let localPort: number;
    try {
      localPort = observedPort ?? (await this.forward(endpointInfo));
    } catch {
      return { kind: 'notSent' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const transfer = HEAVY_READ_METHODS.has(method) ? beginLinkTransfer(this.machine.id, timeoutMs) : null;
    try {
      const response = await fetch(`http://127.0.0.1:${localPort}${endpoint}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${endpointInfo.authToken}`,
          'Content-Type': 'application/json',
          [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
          ...(endpointInfo.capabilities.includes(LINK_COMPRESSION_CAPABILITY) ? { [COMPRESS_HEADER]: 'gzip' } : {}),
        },
        body: JSON.stringify({ protocolVersion: PROTOCOL_VERSION, params: params ?? {} }),
        signal: controller.signal,
      });
      const text = await response.text();
      transfer?.(true);
      if (observedPort === undefined) this.heard();
      // A refused token means gxserver issued a new one; the next request asks for it.
      if (response.status === 401 && observedPort === undefined) {
        const machine = this.machine;
        refusedTokenListeners.forEach((listener) => listener(machine, endpointInfo.authToken));
        forgetCachedServerEndpoint(this.machine.id);
        this.recheck();
      }
      let envelope: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(text) as unknown;
        if (typeof parsed === 'object' && parsed !== null) envelope = parsed as Record<string, unknown>;
      } catch {
        // Answered below.
      }
      if (envelope === null) {
        const message = `Ghostex on ${machineNameById(this.machine.id)} sent an answer the phone couldn't read.`;
        return { kind: 'answered', answer: { error: { code: null, message, endpoint } } };
      }
      if (envelope.ok === false) {
        const error = {
          code: typeof envelope.error === 'string' ? envelope.error : null,
          message:
            typeof envelope.message === 'string'
              ? envelope.message
              : "Ghostex on the computer couldn't do that. Try again.",
          endpoint,
          approval:
            typeof envelope.approval === 'object' && envelope.approval !== null
              ? (envelope.approval as { id?: string; summary?: string; status?: string })
              : null,
          problem: readRpcProblem(envelope),
        };
        const startingRetryAfterMs =
          response.status === 503 && envelope.product === 'gxserver' && envelope.error === 'serverStarting'
            ? Math.min(2_000, Math.max(50, typeof envelope.retryAfterMs === 'number' ? envelope.retryAfterMs : 250))
            : undefined;
        return { kind: 'answered', answer: { error }, startingRetryAfterMs };
      }
      if (!response.ok || envelope.ok !== true) {
        // CDXC:Notices 2026-11-06: no program name or HTTP code in the chat (Q1410, Q1412).
        console.warn(`[machine-link] ${endpoint} answered HTTP ${response.status}`);
        const message = "Ghostex on the computer didn't answer properly. Check that it's open there, then try again.";
        return { kind: 'answered', answer: { error: { code: null, message, endpoint } } };
      }
      return { kind: 'answered', answer: { result: envelope.result ?? null, error: null } };
    } catch (error) {
      // The raw OkHttp text ("unexpected end of stream on http://127.0.0.1:…") is for logcat only.
      console.warn(`[chat-link] ${method} lost: ${errorMessage(error)}`);
      return { kind: 'lost', timedOut: controller.signal.aborted };
    } finally {
      transfer?.(false);
      clearTimeout(timer);
    }
  }

  // ---- the socket --------------------------------------------------------------------------------

  /**
   * Follows a conversation with at least `limit` messages. The first follow subscribes it on the
   * wire; a repeat only records the wider window for the next (re)subscribe, `ChatStreams::follow`'s
   * rule.
   */
  follow(
    projectId: string,
    sessionId: string,
    limit: number,
    onFrame: (frame: Record<string, unknown>, rawJson?: string) => void,
  ): void {
    const key = followerKey(projectId, sessionId);
    const existing = this.followers.get(key);
    if (existing !== undefined) {
      existing.limit = Math.max(existing.limit, limit);
      existing.onFrame = onFrame;
      return;
    }
    this.followers.set(key, { projectId, sessionId, limit, onFrame });
    // The chat is not live until the socket opens (`silentSince`).
    if (!this.socketOpen) this.setSilence(this.silence ?? Date.now());
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.socketOpen) {
      this.send(this.subscribeMessage(this.followers.get(key)!));
      this.oweSnapshot();
    } else this.ensureSocket();
  }

  /** Subscribes a followed conversation again, which makes gxserver send a fresh snapshot. */
  refresh(projectId: string, sessionId: string): void {
    const follower = this.followers.get(followerKey(projectId, sessionId));
    if (follower === undefined) return;
    // Clear the stored stream cursor so `subscribeMessage` omits `resume` and gxserver sends a
    // fresh authoritative snapshot + resets its per-socket `coordinatorThreadsPatch` base
    // (matching desktop `native.rs` and `web.rs`).
    follower.position = undefined;
    if (!this.socketOpen) return;
    this.send(this.subscribeMessage(follower));
    this.oweSnapshot();
  }

  /** Stops following a conversation. The socket closes a while after its last follower leaves. */
  unfollow(projectId: string, sessionId: string): void {
    const key = followerKey(projectId, sessionId);
    if (!this.followers.delete(key)) return;
    if (this.followers.size === 0) this.setSilence(null);
    if (this.socketOpen) this.send(JSON.stringify({ type: 'unsubscribeSessionChat', projectId, sessionId }));
    if (this.followers.size > 0 || this.idleTimer !== null) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.followers.size === 0) this.closeSocket();
    }, IDLE_CLOSE_MS);
  }

  private subscribeMessage(follower: Follower): string {
    const resume =
      follower.position !== undefined && this.capabilities()?.includes(CHAT_RESUME_CAPABILITY) === true
        ? { resume: follower.position }
        : {};
    return JSON.stringify({
      type: 'subscribeSessionChat',
      projectId: follower.projectId,
      sessionId: follower.sessionId,
      limit: follower.limit,
      ...resume,
      // CDXC:SessionChat 2026-11-10: a coordinator's thread list arrives as what changed, which this
      // build's chat core rebuilds (gx-chat-core session/thread_patch.rs). An older gxserver ignores it.
      coordinatorThreadsPatch: true,
    });
  }

  private send(message: string): void {
    try {
      this.socket?.send(message);
    } catch {
      // A socket that cannot send is closing; its close handler reconnects and resubscribes.
    }
  }

  /** Opens the socket when a chat follows this computer and none is open or opening. */
  private ensureSocket(): void {
    if (this.followers.size === 0 || this.socket !== null || this.connecting || this.retryTimer !== null) return;
    void this.connect();
  }

  /**
   * Starts opening the chat WebSocket ahead of `follow()` when the socket route is already
   * established, so the WS upgrade completes in parallel with `readComposerBoot` + WASM start
   * and first chat open can use `lightSeed` without a duplicate 300-row HTTP fetch.
   */
  warmSocket(): void {
    if (this.state.kind !== 'socket' || this.socket !== null || this.connecting || this.retryTimer !== null) return;
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    void this.connect({ allowWarm: true });
  }

  /** Back in the foreground, or SSH just reconnected: try at once instead of waiting out the ladder. */
  private reconnectNow(): void {
    if (this.socket !== null || this.connecting || this.followers.size === 0) return;
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.failedOpens = 0;
    void this.connect();
  }

  /**
   * CDXC:RemoteMachines 2026-10-16 WHY:
   * iOS suspends the app's sockets in the background, and one it killed there can still read as
   * open on return, so the chat sat on a socket that would never deliver another frame. Back from
   * the background every follower subscribes again (gxserver answers each with a fresh snapshot,
   * which also replaces anything missed while suspended); a socket that sends nothing within
   * `RESUME_ANSWER_MS` is dropped and a new one opened.
   */
  private checkResumedSocket(): void {
    if (!this.socketOpen) {
      this.replaceSocket();
      return;
    }
    for (const follower of this.followers.values()) this.send(this.subscribeMessage(follower));
    if (this.resumeTimer !== null) clearTimeout(this.resumeTimer);
    const generation = this.socketGeneration;
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (generation === this.socketGeneration) this.replaceSocket();
    }, RESUME_ANSWER_MS);
  }

  /** Drops the current socket without waiting for its close and opens a fresh one now. */
  private replaceSocket(): void {
    this.closeSocket();
    this.reconnectNow();
  }

  private async connect(options: { allowWarm?: boolean } = {}): Promise<void> {
    if (this.connecting || !mayReconnect(this.machine.id)) return;
    this.connecting = true;
    try {
      const route = await this.route();
      // A computer that turned out to be old: its followers move to the exec long poll themselves.
      if (route === 'legacy' || (this.followers.size === 0 && options.allowWarm !== true)) return;
      const state = this.state;
      if (route !== 'socket' || state.kind !== 'socket') {
        if (this.followers.size > 0) this.openFailed();
        return;
      }
      let localPort: number;
      try {
        localPort = await this.forward(state.endpoint);
      } catch {
        if (this.followers.size > 0) this.openFailed();
        return;
      }
      if (this.followers.size === 0 && options.allowWarm !== true) return;
      this.open(localPort, state.endpoint);
    } finally {
      this.connecting = false;
    }
  }

  private open(localPort: number, endpoint: Endpoint): void {
    const generation = ++this.socketGeneration;
    const deflate = endpoint.capabilities.includes(LINK_COMPRESSION_CAPABILITY);
    const knownCatalog =
      endpoint.capabilities.includes(CATALOG_REVISION_CAPABILITY) && this.modelCatalogRevision !== null
        ? `&catalogRevision=${encodeURIComponent(this.modelCatalogRevision)}`
        : '';
    const cutOutputs = endpoint.capabilities.includes(TOOL_OUTPUT_CUT_CAPABILITY) ? '&toolOutputs=cut' : '';
    const url = `ws://127.0.0.1:${localPort}/api/events?protocolVersion=${PROTOCOL_VERSION}&stream=sessionChat${deflate ? '&encoding=deflate' : ''}${knownCatalog}${cutOutputs}`;
    // React Native's WebSocket takes headers, so the token never travels in the URL.
    const socket = new (WebSocket as unknown as HeaderWebSocket)(url, undefined, {
      headers: { Authorization: `Bearer ${endpoint.authToken}`, [PROTOCOL_HEADER]: String(PROTOCOL_VERSION) },
    });
    const inflater = deflate ? new FrameInflater() : null;
    if (deflate) socket.binaryType = 'arraybuffer';
    this.socket = socket;
    socket.onopen = () => {
      if (generation !== this.socketGeneration) return;
      this.setSocketOpen(true);
      this.failedOpens = 0;
      // gxserver has no replay: every open subscribes every follower, and each answers with a
      // fresh snapshot that replaces whatever a dropped socket lost.
      for (const follower of this.followers.values()) this.send(this.subscribeMessage(follower));
      if (this.followers.size > 0) {
        this.oweSnapshot();
      } else if (this.idleTimer === null) {
        // Warmed before `follow()` arrived: close if no follower subscribes within the idle window.
        this.idleTimer = setTimeout(() => {
          this.idleTimer = null;
          if (this.followers.size === 0) this.closeSocket();
        }, IDLE_CLOSE_MS);
      }
    };
    socket.onmessage = (event: WebSocketMessageEvent) => {
      if (generation !== this.socketGeneration) return;
      const text = frameText(event.data, inflater);
      if (text === null) {
        // A deflated frame that does not decode leaves the stream unreadable: a fresh socket resubscribes.
        if (inflater !== null && typeof event.data !== 'string') socket.close();
        return;
      }
      if (this.resumeTimer !== null) {
        clearTimeout(this.resumeTimer);
        this.resumeTimer = null;
      }
      this.heard();
      this.receive(text);
    };
    socket.onerror = () => {
      // `onclose` follows and does the work.
    };
    socket.onclose = () => {
      if (generation !== this.socketGeneration) return;
      const wasOpen = this.socketOpen;
      this.socket = null;
      this.settleOwedSnapshot(false);
      this.setSocketOpen(false);
      if (this.followers.size === 0) return;
      if (wasOpen) this.scheduleReconnect();
      else this.openFailed();
    };
  }

  private openFailed(): void {
    this.failedOpens += 1;
    if (this.failedOpens >= FAILED_OPENS_BEFORE_RECHECK) {
      this.failedOpens = 0;
      // The same dead listener would refuse every later open too (`repair`).
      void this.repair().then(() => this.scheduleReconnect());
      return;
    }
    this.scheduleReconnect();
  }

  /**
   * The next ladder step. In the background nothing is scheduled (`active` reconnects at once),
   * except for Voice mode's computer, on the slower background steps.
   */
  private scheduleReconnect(): void {
    if (this.retryTimer !== null || this.followers.size === 0 || !mayReconnect(this.machine.id)) return;
    const ladder = foreground() ? RECONNECT_DELAYS_MS : BACKGROUND_RECONNECT_DELAYS_MS;
    const delay = ladder[Math.min(this.failedOpens, ladder.length - 1)];
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
  }

  private closeSocket(): void {
    this.socketGeneration += 1;
    const socket = this.socket;
    this.socket = null;
    this.settleOwedSnapshot(false);
    this.setSocketOpen(false);
    if (this.resumeTimer !== null) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
  }

  /**
   * Routes one socket message to the chat that follows its conversation: the checks `route` in
   * `wire.rs` makes. A model catalog push is kept for this computer's chats; the
   * `eventStreamReady` header and frames for a conversation unfollowed a moment ago are dropped.
   */
  private receive(text: string): void {
    let frame: Record<string, unknown>;
    try {
      const parsed = JSON.parse(text) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return;
      frame = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    if (frame.type === 'agentModelCatalogChanged' && typeof frame.catalog === 'object' && frame.catalog !== null) {
      this.modelCatalog = frame.catalog;
      this.modelCatalogRevision = typeof frame.catalogRevision === 'string' ? frame.catalogRevision : null;
      for (const listener of this.catalogListeners) listener(frame.catalog);
      return;
    }
    // The chat's view pick, pushed when another device changed it (gxserver session_chat_view.rs):
    // no stream position, handed to the chat that follows the conversation like a frame.
    if (frame.type === 'sessionChatViewChanged') {
      if (typeof frame.projectId === 'string' && typeof frame.sessionId === 'string') {
        this.followers.get(followerKey(frame.projectId, frame.sessionId))?.onFrame(frame);
      }
      return;
    }
    // A resumed subscribe's answer: the frames it missed follow, and the chat keeps what it holds.
    if (frame.type === 'sessionChatResumed') {
      this.settleOwedSnapshot(true);
      return;
    }
    if (
      typeof frame.type !== 'string' ||
      !FRAME_TYPES.has(frame.type) ||
      typeof frame.epoch !== 'number' ||
      typeof frame.seq !== 'number' ||
      typeof frame.serverId !== 'string' ||
      frame.protocolVersion !== PROTOCOL_VERSION ||
      typeof frame.projectId !== 'string' ||
      typeof frame.sessionId !== 'string'
    ) {
      return;
    }
    // A chat frame (never the stream's ready header) is what the socket was asked for.
    this.settleOwedSnapshot(true);
    const follower = this.followers.get(followerKey(frame.projectId, frame.sessionId));
    if (follower === undefined) return;
    const held = follower.position;
    if (
      held === undefined ||
      held.serverId !== frame.serverId ||
      frame.epoch > held.epoch ||
      (frame.epoch === held.epoch && frame.seq > held.seq)
    ) {
      follower.position = { serverId: frame.serverId, epoch: frame.epoch, seq: frame.seq };
    }
    follower.onFrame(frame, text);
  }
}

const links = new Map<string, ChatMachineLink>();

// An entry paired again asks its computer for the endpoint again (machines/pairingEpoch.ts).
onPairingChanged((machineId) => links.get(machineId)?.forgetEndpoint());

/** The one chat link for a computer, created on first use and kept for the life of the app. */
/** A refusal's `title`, `steps` and `fixSteps` (a remote screen that did not start); `null` without a title. */
export function readRpcProblem(value: Record<string, unknown>): ChatRpcProblem | null {
  const text = (key: string) => (typeof value[key] === 'string' ? (value[key] as string).trim() : '');
  const title = text('title');
  if (title === '') return null;
  return { title, steps: text('steps'), fixSteps: text('fixSteps') };
}

export function chatMachineLink(machine: MachineConnectionTarget): ChatMachineLink {
  let link = links.get(machine.id);
  if (link === undefined) {
    link = new ChatMachineLink(machine);
    links.set(machine.id, link);
  } else {
    link.retarget(machine);
  }
  return link;
}

/** A check must not create or retarget a link, even for a configured machine. */
type ConfirmedTrial = { confirmedAgentTrial: string; confirmation: string };
export function checkExistingDeviceLink(machineId: string, trial?: ConfirmedTrial): Promise<RpcAnswer | null> {
  return links.get(machineId)?.deviceChecks(trial) ?? Promise.resolve(null);
}

export type { ChatMachineLink };
