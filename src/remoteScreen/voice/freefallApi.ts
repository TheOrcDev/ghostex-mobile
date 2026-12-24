/**
 * Remote Freefall client: typed RPC calls to `/api/freefallCommand` and the narrow
 * `/api/events?protocolVersion=1&stream=freefall` WebSocket stream.
 *
 * Kept free of top-level React Native runtime imports so all parsing, protocol framing, and stream
 * lifecycle rules run directly under `bun test`. The machine-link transport adapter lives in
 * `machineTransport.ts`.
 *
 * CDXC:Freefall 2026-12-21 WHY:
 * Freefall runs on the user's computer (its brain in gxserver, its driver in the desktop app). The
 * phone watches live steps, sends typed or dictated instructions, toggles Live/Ask or input modes,
 * stops a task, and answers safety confirmations through `/api/freefallCommand` and
 * `stream=freefall`, gated by the `freefallRemote` capability so older daemons never receive an
 * unknown `stream=` value (which would fall back to the full event hub).
 */

import type { GxserverLink } from '../../chat/rust/machine-link';
import type { RpcAnswer } from '../../chat/rust/transport';
import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';

/** Capability advertised by `/api/health/server` and `ghostex server endpoint`. */
export const FREEFALL_REMOTE_CAPABILITY = 'freefallRemote';
/** Query parameter value for `/api/events?stream=freefall`. */
export const FREEFALL_STREAM_NAME = 'freefall';
/** Event frame `type` carried on `stream=freefall` and full `/api/events`. */
export const FREEFALL_STATE_CHANGED_EVENT = 'freefallStateChanged';
/** RPC endpoint method name (maps to `POST /api/freefallCommand`). */
export const FREEFALL_COMMAND_METHOD = 'freefallCommand';

const PROTOCOL_VERSION = 1;
const PROTOCOL_HEADER = 'x-gxserver-protocol-version';
const DEFAULT_STATUS_TIMEOUT_MS = 10_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 20_000;
const MAX_ROWS = 200;

export type FreefallPhase = 'off' | 'checking' | 'needsInstall' | 'installing' | 'starting' | 'on' | 'failed';

export type FreefallInputMode = 'dry-run' | 'background' | 'drive' | '';
export type FreefallStartIn = 'live' | 'ask';
export type FreefallRowKind = 'you' | 'freefall' | 'step' | 'note';

export type FreefallRow = {
  kind: FreefallRowKind;
  text: string;
  ok?: boolean;
};

export type FreefallConfirm = {
  id: string;
  summary: string;
};

export type FreefallErrorDetail = {
  message: string;
  lines: string[];
};

/** The computer's Cua driver is behind, or its update runs or just ended; `null` with nothing to say. */
export type FreefallCuaDriver = {
  state: 'available' | 'updating' | 'updated' | 'failed';
  step: string | null;
  current: string | null;
  latest: string | null;
  betterBrowserControl: boolean;
  message: string | null;
};

/** Full remote-visible state returned by `/api/freefallCommand` and `freefallStateChanged`. */
export type FreefallRemoteState = {
  enabled: boolean;
  supported: boolean;
  appConnected: boolean;
  revision: number;
  updatedAtMs: number;
  phase: FreefallPhase;
  active: boolean;
  statusText: string;
  live: boolean;
  muted: boolean;
  listening: boolean;
  inputMode: FreefallInputMode;
  allowDrive: boolean;
  backgroundAvailable: boolean;
  liveKeyMissing: string | null;
  label: string | null;
  missingPermissions: string[];
  rows: FreefallRow[];
  partial: FreefallRow | null;
  confirm: FreefallConfirm | null;
  error: FreefallErrorDetail | null;
  installVersion: string | null;
  installStep: string | null;
  /** Always `null` from a computer whose Ghostex doesn't look at the Cua driver yet. */
  cuaDriver: FreefallCuaDriver | null;
};

export type FreefallCommandError = {
  code: string;
  message: string;
};

export type FreefallCommandResult =
  | { ok: true; state: FreefallRemoteState }
  | { ok: false; error: FreefallCommandError };

export type FreefallCommandParams =
  | { action: 'status' }
  | { action: 'start'; startIn?: FreefallStartIn; inputMode?: Exclude<FreefallInputMode, ''> }
  | { action: 'turnOff' }
  | { action: 'stop' }
  | { action: 'sendText'; text: string; autoStart?: boolean; startIn?: FreefallStartIn }
  | { action: 'setLive'; live: boolean }
  | { action: 'setInputMode'; inputMode: Exclude<FreefallInputMode, ''> }
  | { action: 'setMuted'; muted: boolean }
  | { action: 'setTalking'; down: boolean }
  | { action: 'answerConfirm'; id: string; approved: boolean }
  | { action: 'install' }
  | { action: 'retry' }
  | { action: 'updateCuaDriver' }
  | { action: 'dismissCuaDriver' };

/** Minimal WebSocket shape used by `openFreefallStream`, compatible with RN WebSocket and test doubles. */
export interface FreefallSocketLike {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
  close(): void;
}

export type FreefallSocketFactory = (url: string, headers: Record<string, string>) => FreefallSocketLike;

/** Transport abstraction satisfied by both `chatMachineLink` and direct loopback/test transports. */
export interface FreefallTransport {
  readonly id: string;
  readonly label: string;
  gxserverLink(options?: { repair?: boolean }): Promise<GxserverLink | null>;
  rpc(method: string, params: unknown, timeoutMs: number): Promise<RpcAnswer>;
  openSocket?: FreefallSocketFactory;
}

export type FreefallStreamCallbacks = {
  onOpen?: () => void;
  onState: (state: FreefallRemoteState) => void;
  onStopping?: () => void;
  onStarted?: () => void;
  onClosed: (reason: 'closed' | 'error') => void;
};

/** React Native's WebSocket constructor accepts a third `{ headers }` options argument. */
type HeaderWebSocketCtor = new (
  url: string,
  protocols: string | string[] | undefined,
  options: { headers: Record<string, string> },
) => FreefallSocketLike;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimmedOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function parsePhase(value: unknown): FreefallPhase {
  switch (value) {
    case 'off':
    case 'checking':
    case 'needsInstall':
    case 'installing':
    case 'starting':
    case 'on':
    case 'failed':
      return value;
    default:
      return 'off';
  }
}

function parseInputMode(value: unknown): FreefallInputMode {
  switch (value) {
    case 'dry-run':
    case 'background':
    case 'drive':
      return value;
    default:
      return '';
  }
}

function parseRow(value: unknown): FreefallRow | null {
  if (!isObject(value)) return null;
  const text = trimmedOrNull(value.text);
  if (text === null) return null;
  const kind: FreefallRowKind =
    value.kind === 'you' || value.kind === 'freefall' || value.kind === 'step' || value.kind === 'note'
      ? value.kind
      : 'note';
  if (kind === 'step') {
    return { kind, text, ok: value.ok === true };
  }
  return { kind, text };
}

function parseConfirm(value: unknown): FreefallConfirm | null {
  if (!isObject(value)) return null;
  const id = trimmedOrNull(value.id);
  const summary = trimmedOrNull(value.summary);
  if (id === null || summary === null) return null;
  return { id, summary };
}

function parseErrorDetail(value: unknown): FreefallErrorDetail | null {
  if (!isObject(value)) return null;
  const message = trimmedOrNull(value.message);
  if (message === null) return null;
  return { message, lines: stringList(value.lines) };
}

function parseCuaDriver(value: unknown): FreefallCuaDriver | null {
  if (!isObject(value)) return null;
  const state = value.state;
  if (state !== 'available' && state !== 'updating' && state !== 'updated' && state !== 'failed') return null;
  return {
    state,
    step: trimmedOrNull(value.step),
    current: trimmedOrNull(value.current),
    latest: trimmedOrNull(value.latest),
    betterBrowserControl: value.betterBrowserControl === true,
    message: trimmedOrNull(value.message),
  };
}

/**
 * Parses a `/api/freefallCommand` result or `freefallStateChanged` frame into a typed snapshot.
 * Returns `null` only when `value` is not an object at all.
 */
export function parseFreefallState(value: unknown): FreefallRemoteState | null {
  if (!isObject(value)) return null;
  const phase = parsePhase(value.phase);
  const isOn = phase === 'on';
  const rawRows = Array.isArray(value.rows) ? value.rows : [];
  const rows: FreefallRow[] = [];
  for (const entry of rawRows) {
    const parsed = parseRow(entry);
    if (parsed !== null) rows.push(parsed);
  }
  if (rows.length > MAX_ROWS) {
    rows.splice(0, rows.length - MAX_ROWS);
  }
  const revision =
    typeof value.revision === 'number' && Number.isFinite(value.revision) && value.revision >= 0
      ? Math.floor(value.revision)
      : 0;
  const updatedAtMs =
    typeof value.updatedAtMs === 'number' && Number.isFinite(value.updatedAtMs) && value.updatedAtMs >= 0
      ? Math.floor(value.updatedAtMs)
      : 0;

  return {
    enabled: value.enabled === true,
    supported: value.supported !== false,
    appConnected: value.appConnected === true,
    revision,
    updatedAtMs,
    phase,
    active: value.active === true || phase !== 'off',
    statusText: typeof value.statusText === 'string' ? value.statusText.trim() : '',
    live: value.live === true,
    muted: value.muted === true,
    listening: value.listening === true,
    inputMode: parseInputMode(value.inputMode),
    allowDrive: value.allowDrive === true,
    backgroundAvailable: value.backgroundAvailable === true,
    liveKeyMissing: trimmedOrNull(value.liveKeyMissing),
    label: trimmedOrNull(value.label),
    missingPermissions: stringList(value.missingPermissions),
    rows,
    partial: isOn ? parseRow(value.partial) : null,
    confirm: isOn ? parseConfirm(value.confirm) : null,
    error: phase === 'failed' ? parseErrorDetail(value.error) : null,
    installVersion: phase === 'needsInstall' ? trimmedOrNull(value.installVersion) : null,
    installStep: phase === 'installing' ? trimmedOrNull(value.installStep) : null,
    cuaDriver: parseCuaDriver(value.cuaDriver),
  };
}

/** Whether a computer's gxserver advertises `/api/freefallCommand` and `stream=freefall`. */
export function hasFreefallRemoteCapability(link: Pick<GxserverLink, 'capabilities'> | null | undefined): boolean {
  return link?.capabilities?.includes(FREEFALL_REMOTE_CAPABILITY) === true;
}

/** Plain user-facing sentence for a Freefall command error. */
export function freefallErrorMessage(error: FreefallCommandError, computerName?: string): string {
  const host = computerName?.trim() || RemoteScreenVoiceCopy.errDefaultComputer;
  // These two are about the phone, so the phone's own words come before the computer's.
  if (error.code === 'remoteScreenApprovalRequired') return RemoteScreenVoiceCopy.errPhoneNotAllowed(host);
  if (error.code === 'remoteScreenOff') return RemoteScreenVoiceCopy.errRemoteScreenOff(host);
  if (error.message.trim().length > 0) return error.message.trim();
  switch (error.code) {
    case 'turnedOff':
      return RemoteScreenVoiceCopy.errTurnedOff(host);
    case 'notInstalled':
      return RemoteScreenVoiceCopy.errNotInstalled(host);
    case 'notRunning':
      return RemoteScreenVoiceCopy.errNotRunning;
    case 'missingKey':
      return RemoteScreenVoiceCopy.errMissingKey(host);
    case 'driveNotAllowed':
      return RemoteScreenVoiceCopy.errDriveNotAllowed(host);
    case 'confirmExpired':
      return RemoteScreenVoiceCopy.errConfirmExpired;
    case 'confirmMismatch':
      return RemoteScreenVoiceCopy.errConfirmMismatch;
    case 'dependencyUnavailable':
      return RemoteScreenVoiceCopy.errDependencyUnavailable(host);
    case 'unreachable':
      return RemoteScreenVoiceCopy.errUnreachable(host);
    case 'forbidden':
      return RemoteScreenVoiceCopy.errForbidden;
    default:
      return RemoteScreenVoiceCopy.errGeneric;
  }
}

/** Sends one typed command to `POST /api/freefallCommand`. Never throws. */
export async function sendFreefallCommand(
  transport: FreefallTransport,
  params: FreefallCommandParams,
  timeoutMs = params.action === 'status' ? DEFAULT_STATUS_TIMEOUT_MS : DEFAULT_COMMAND_TIMEOUT_MS,
): Promise<FreefallCommandResult> {
  try {
    const answer = await transport.rpc(FREEFALL_COMMAND_METHOD, params, timeoutMs);
    if (answer.error !== null) {
      return {
        ok: false,
        error: {
          code: answer.error.code ?? 'freefallCommandFailed',
          message: answer.error.message,
        },
      };
    }
    const parsed = parseFreefallState(answer.result);
    if (parsed === null) {
      return {
        ok: false,
        error: {
          code: 'badAnswer',
          message: RemoteScreenVoiceCopy.errUnexpectedState,
        },
      };
    }
    return { ok: true, state: parsed };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'unreachable',
        message: err instanceof Error ? err.message : RemoteScreenVoiceCopy.errCouldNotReach,
      },
    };
  }
}

export function readFreefallStatus(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'status' });
}

export function startFreefall(
  transport: FreefallTransport,
  options: { startIn?: FreefallStartIn; inputMode?: Exclude<FreefallInputMode, ''> } = {},
): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'start', ...options });
}

export function turnOffFreefall(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'turnOff' });
}

export function stopFreefallTask(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'stop' });
}

export function sendFreefallText(
  transport: FreefallTransport,
  text: string,
  options: { autoStart?: boolean; startIn?: FreefallStartIn } = {},
): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'sendText', text, ...options });
}

export function setFreefallLive(transport: FreefallTransport, live: boolean): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'setLive', live });
}

export function setFreefallInputMode(
  transport: FreefallTransport,
  inputMode: Exclude<FreefallInputMode, ''>,
): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'setInputMode', inputMode });
}

export function setFreefallMuted(transport: FreefallTransport, muted: boolean): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'setMuted', muted });
}

export function setFreefallTalking(transport: FreefallTransport, down: boolean): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'setTalking', down });
}

export function answerFreefallConfirm(
  transport: FreefallTransport,
  id: string,
  approved: boolean,
): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'answerConfirm', id, approved });
}

export function installFreefall(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'install' });
}

export function retryFreefall(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'retry' });
}

export function updateFreefallCuaDriver(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'updateCuaDriver' });
}

export function dismissFreefallCuaDriver(transport: FreefallTransport): Promise<FreefallCommandResult> {
  return sendFreefallCommand(transport, { action: 'dismissCuaDriver' });
}

function defaultOpenSocket(url: string, headers: Record<string, string>): FreefallSocketLike {
  return new (WebSocket as unknown as HeaderWebSocketCtor)(url, undefined, { headers });
}

/**
 * Opens `/api/events?protocolVersion=1&stream=freefall` against a computer that advertises
 * `freefallRemote`. Returns an idempotent close function.
 */
export function openFreefallStream(
  link: GxserverLink,
  callbacks: FreefallStreamCallbacks,
  openSocket: FreefallSocketFactory = defaultOpenSocket,
): () => void {
  const url = `ws://127.0.0.1:${link.localPort}/api/events?protocolVersion=${PROTOCOL_VERSION}&stream=${FREEFALL_STREAM_NAME}`;
  const headers = {
    Authorization: `Bearer ${link.authToken}`,
    [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
  };
  let socket: FreefallSocketLike;
  try {
    socket = openSocket(url, headers);
  } catch {
    callbacks.onClosed('error');
    return () => undefined;
  }

  let closed = false;
  let sawError = false;
  const finish = (reason: 'closed' | 'error'): void => {
    if (closed) return;
    closed = true;
    callbacks.onClosed(reason);
  };

  socket.onmessage = (event) => {
    if (closed || typeof event.data !== 'string') return;
    for (const line of event.data.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      let frame: Record<string, unknown> | null = null;
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (isObject(parsed)) frame = parsed;
      } catch {
        continue;
      }
      if (frame === null) continue;
      const type = frame.type;
      if (type === 'eventStreamReady') {
        callbacks.onOpen?.();
      } else if (type === FREEFALL_STATE_CHANGED_EVENT) {
        const state = parseFreefallState(frame);
        if (state !== null) callbacks.onState(state);
      } else if (type === 'serverStopping') {
        callbacks.onStopping?.();
      } else if (type === 'serverStarted') {
        callbacks.onStarted?.();
      }
    }
  };

  socket.onerror = () => {
    sawError = true;
  };

  socket.onclose = () => {
    finish(sawError ? 'error' : 'closed');
  };

  return () => {
    if (closed) return;
    closed = true;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  };
}
