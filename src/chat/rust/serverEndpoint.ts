/**
 * Where a computer's gxserver is: the chat link (`machine-link.ts`) and the link opener
 * (`webPreview/machineLinks.ts`) reach it the way the desktop's remote chats reach a computer
 * through their tunnel.
 *
 * The computer tells its port and bearer token over SSH (`ghostex server endpoint`), and the phone
 * forwards its loopback to that port through the SSH session it already holds (the Web Preview's
 * `startPortForward`).
 *
 * Once known, the endpoint port/capabilities/version are cached (in memory across reconnects, and
 * non-secret metadata persisted to AsyncStorage across launches) so reconnects and paired cold
 * launches can fast-path directly to `startPortForward(cachedPort)` + authenticated
 * `GET /api/health/server` without spawning a remote shell/PowerShell + `ghostex server endpoint`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { GhostexNative } from '../../../modules/ghostex-native/src';
import { execRemoteCommand } from '../../remote/commands';
import { ensureConnected } from '../../inventory/client';
import { getDeviceApiToken, type MachineConnectionTarget } from '../../machines/credentials';
import { freshDeviceToken } from '../../machines/deviceToken';
import { onPairingChanged } from '../../machines/pairingEpoch';
import { noteGxserverVersion } from '../../remote/connectionTrace';
import { readStartupKey } from '../../app/startupStorage';

export const ENDPOINT_TIMEOUT_MS = 20_000;
const FAST_PATH_PROBE_TIMEOUT_MS = 3_000;
const PROTOCOL_VERSION = 1;
const PROTOCOL_HEADER = 'x-gxserver-protocol-version';
const ENDPOINT_CACHE_STORAGE_KEY = 'serverEndpoint.cache.v1';

/**
 * The address the computer's end of the forward dials: gxserver binds `127.0.0.1` only, as the
 * desktop's tunnels (`server/src/ghostex_cli/rpc.rs`) know. The forward's default `localhost` broke
 * every request to a Windows computer (CDXC:Mobile 2026-10-09 in `GhostexSshConnection.kt`).
 */
export const GXSERVER_FORWARD_HOST = '127.0.0.1';

/** Non-secret endpoint metadata persisted per machine so cold launches can verify & fast-path cached ports. */
type CachedEndpointMeta = {
  port: number;
  protocolVersion: number;
  capabilities: string[];
  version?: string;
  buildIdentity?: string;
};

type InMemoryEndpoint = CachedEndpointMeta & {
  authToken: string;
};

/** The gxserver port each computer last reported, whoever asked (the chat link, a link opener). */
const reportedPorts = new Map<string, number>();
/** Full last-known endpoint per machine in memory (survives transient SSH reconnects). */
const inMemoryEndpoints = new Map<string, InMemoryEndpoint>();
/** Machines forgotten via `forgetCachedServerEndpoint` before persisted hydration settled. */
const forgottenEndpointIds = new Set<string>();
const endpointForgetGen = new Map<string, number>();
let persistedMetaLoaded: Promise<void> | null = null;
let persistedMeta: Record<string, CachedEndpointMeta> = {};

function isValidCachedMeta(value: unknown): value is CachedEndpointMeta {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.port === 'number' &&
    Number.isInteger(record.port) &&
    record.port > 0 &&
    record.port <= 65535 &&
    typeof record.protocolVersion === 'number' &&
    Array.isArray(record.capabilities) &&
    record.capabilities.every((entry) => typeof entry === 'string') &&
    (record.version === undefined || typeof record.version === 'string') &&
    (record.buildIdentity === undefined || typeof record.buildIdentity === 'string')
  );
}

function loadPersistedEndpointMeta(): Promise<void> {
  persistedMetaLoaded ??= readStartupKey(ENDPOINT_CACHE_STORAGE_KEY)
    .then((raw) => {
      if (raw === null) return;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) return;
      let pruned = false;
      for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
        if (forgottenEndpointIds.has(id)) {
          pruned = true;
          continue;
        }
        if (isValidCachedMeta(entry)) {
          if (!(id in persistedMeta)) persistedMeta[id] = entry;
          if (!reportedPorts.has(id)) reportedPorts.set(id, entry.port);
        }
      }
      if (pruned) savePersistedEndpointMeta();
    })
    .catch(() => undefined);
  return persistedMetaLoaded;
}

function savePersistedEndpointMeta(): void {
  void AsyncStorage.setItem(ENDPOINT_CACHE_STORAGE_KEY, JSON.stringify(persistedMeta)).catch(() => undefined);
}

/** Hydrates persisted non-secret endpoint metadata ahead of first connect (best-effort). */
export function hydrateServerEndpointCache(): Promise<void> {
  return loadPersistedEndpointMeta();
}

/** Drops cached endpoint port/token/capabilities for a machine (re-paired, 401 token refused, port moved). */
export function forgetCachedServerEndpoint(machineId: string): void {
  forgottenEndpointIds.add(machineId);
  endpointForgetGen.set(machineId, (endpointForgetGen.get(machineId) ?? 0) + 1);
  reportedPorts.delete(machineId);
  inMemoryEndpoints.delete(machineId);
  if (machineId in persistedMeta) {
    delete persistedMeta[machineId];
    savePersistedEndpointMeta();
  }
}

onPairingChanged((machineId) => {
  forgetCachedServerEndpoint(machineId);
});

/**
 * Records the live gxserver version/build identity observed over an already-authenticated forward so
 * future cold launches can safely verify cached capabilities against the running daemon.
 */
export function noteServerEndpointIdentity(
  machineId: string,
  port: number,
  version: string,
  buildIdentity?: string,
): void {
  const mem = inMemoryEndpoints.get(machineId);
  if (mem !== undefined && mem.port === port) {
    mem.version = version;
    if (buildIdentity !== undefined) mem.buildIdentity = buildIdentity;
  }
  const saved = persistedMeta[machineId];
  if (saved !== undefined && saved.port === port) {
    if (saved.version === version && saved.buildIdentity === buildIdentity) return;
    persistedMeta[machineId] = {
      ...saved,
      version,
      ...(buildIdentity !== undefined ? { buildIdentity } : {}),
    };
    savePersistedEndpointMeta();
  }
}

/**
 * The port the computer's gxserver listens on, when any handshake (or cached metadata) has learned it. A
 * loopback link to that port is gxserver's own (an agent's `ghostex show` page), which opens through
 * the `127.0.0.1` forward the chat already holds rather than a Web preview forward of its own.
 */
export function knownGxserverPort(machineId: string): number | null {
  return reportedPorts.get(machineId) ?? null;
}

/**
 * What `ghostex server endpoint` answered: the daemon's port, token and wire protocol; a computer
 * whose Ghostex predates the verb; or a verb that ran but found no daemon to describe.
 */
export type ServerEndpointAnswer =
  | { kind: 'endpoint'; port: number; authToken: string; protocolVersion: number | null; capabilities: string[] }
  | { kind: 'unsupported'; message: string }
  | { kind: 'failed'; message: string };

export type FastPathEndpointResult = Extract<ServerEndpointAnswer, { kind: 'endpoint' }> & {
  localPort: number;
};

/**
 * Probes `GET /api/health/server` over `localPort` with `authToken` to confirm gxserver identity,
 * protocol version, port, token validity, and daemon version/build identity in one local HTTP hop.
 */
export async function probeServerHealth(
  localPort: number,
  authToken: string,
  timeoutMs = FAST_PATH_PROBE_TIMEOUT_MS,
): Promise<{
  status: number;
  port: number | null;
  protocolVersion: number | null;
  version: string | null;
  buildIdentity: string | null;
} | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`http://127.0.0.1:${localPort}/api/health/server`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${authToken}`,
        [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
      },
      signal: controller.signal,
    });
    if (response.status !== 200) {
      return { status: response.status, port: null, protocolVersion: null, version: null, buildIdentity: null };
    }
    const body = (await response.json()) as Record<string, unknown> | null;
    if (typeof body !== 'object' || body === null || body.ok !== true || body.product !== 'gxserver') {
      return null;
    }
    return {
      status: 200,
      port: typeof body.port === 'number' ? body.port : null,
      protocolVersion: typeof body.protocolVersion === 'number' ? body.protocolVersion : null,
      version: typeof body.version === 'string' && body.version.length > 0 ? body.version : null,
      buildIdentity: typeof body.buildIdentity === 'string' && body.buildIdentity.length > 0 ? body.buildIdentity : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fast-path endpoint handshake when `gxserverPort` & token are already known (in memory after a
 * reconnect, or persisted metadata + device API token on cold launch). Starts the SSH port forward
 * directly and verifies with one authenticated `GET /api/health/server`, skipping `probeEnvironment`
 * and `ghostex server endpoint` remote shell spawns on the happy path.
 *
 * Returns `null` on any mismatch, upgrade, auth refusal, or missing cache so the caller transparently
 * falls back to `readServerEndpoint(machine)`. Rethrows `E_FORWARDING_PROHIBITED`.
 */
export async function tryFastPathServerEndpoint(
  machine: MachineConnectionTarget,
): Promise<FastPathEndpointResult | null> {
  const startGen = endpointForgetGen.get(machine.id) ?? 0;
  await loadPersistedEndpointMeta();
  if ((endpointForgetGen.get(machine.id) ?? 0) !== startGen) return null;
  const mem = inMemoryEndpoints.get(machine.id);
  const persisted = persistedMeta[machine.id];
  const cached = mem ?? persisted;
  if (cached === undefined || cached.protocolVersion !== PROTOCOL_VERSION) return null;

  // Cold launch (persisted only) requires a recorded server version so a daemon upgrade always refreshes capabilities.
  if (mem === undefined && cached.version === undefined) return null;

  const storedDeviceToken = await getDeviceApiToken(machine.id);
  const candidateToken = storedDeviceToken ?? mem?.authToken ?? null;
  if (candidateToken === null || candidateToken.length === 0) return null;

  await ensureConnected(machine);

  let localPort: number;
  try {
    const forward = await GhostexNative.startPortForward(machine.id, cached.port, GXSERVER_FORWARD_HOST);
    localPort = forward.localPort;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'E_FORWARDING_PROHIBITED') throw error;
    return null;
  }

  const authToken = storedDeviceToken
    ? ((await freshDeviceToken(machine.id, cached.port, GXSERVER_FORWARD_HOST)) ?? storedDeviceToken)
    : candidateToken;

  const health = await probeServerHealth(localPort, authToken);
  if (health === null) return null;
  if (health.status === 401) {
    // Token rotated or revoked; clear in-memory token so fallback reads the fresh one.
    inMemoryEndpoints.delete(machine.id);
    return null;
  }
  if (health.status !== 200 || health.protocolVersion !== PROTOCOL_VERSION || health.port !== cached.port) {
    return null;
  }
  if (cached.version !== undefined && health.version !== cached.version) {
    // gxserver version changed since capabilities were cached; fall back to `ghostex server endpoint`.
    return null;
  }
  if (cached.buildIdentity !== undefined && health.buildIdentity !== null && health.buildIdentity !== cached.buildIdentity) {
    return null;
  }
  if ((endpointForgetGen.get(machine.id) ?? 0) !== startGen) return null;
  if (health.version !== null) {
    noteGxserverVersion(machine.id, health.version);
    noteServerEndpointIdentity(machine.id, cached.port, health.version, health.buildIdentity ?? undefined);
  }
  reportedPorts.set(machine.id, cached.port);
  inMemoryEndpoints.set(machine.id, {
    port: cached.port,
    authToken,
    protocolVersion: PROTOCOL_VERSION,
    capabilities: [...cached.capabilities],
    ...(health.version !== null ? { version: health.version } : cached.version !== undefined ? { version: cached.version } : {}),
    ...(health.buildIdentity !== null
      ? { buildIdentity: health.buildIdentity }
      : cached.buildIdentity !== undefined
        ? { buildIdentity: cached.buildIdentity }
        : {}),
  });
  return {
    kind: 'endpoint',
    port: cached.port,
    authToken,
    protocolVersion: PROTOCOL_VERSION,
    capabilities: [...cached.capabilities],
    localPort,
  };
}

/**
 * Asks the computer where its gxserver is, over one SSH exec. Throws only when SSH itself fails;
 * the phone's chat link (`machine-link.ts`) uses the answer as its handshake.
 */
export async function readServerEndpoint(machine: MachineConnectionTarget): Promise<ServerEndpointAnswer> {
  const startGen = endpointForgetGen.get(machine.id) ?? 0;
  await ensureConnected(machine);
  /*
  CDXC:RemotePairing 2026-10-25 DECISION:
  User (security audit, Q4 "per-device tokens and a tunnel allow-list"): a phone paired through Easy
  Connect calls gxserver with its own token from `/api/pairDevice` and asks for the endpoint with
  `--no-token`, so the computer's main token never reaches it and removing the phone from Paired
  devices cuts it off. A computer whose Ghostex predates the flag ignores it and still prints its
  token, which this then leaves unused. Machines without a device token keep using the main token.
  */
  const storedDeviceToken = await getDeviceApiToken(machine.id);
  const command = storedDeviceToken ? 'ghostex server endpoint --no-token' : 'ghostex server endpoint';
  const exec = await execRemoteCommand(machine.id, command, ENDPOINT_TIMEOUT_MS, 'handshake');
  const answer = lastJsonObject(exec.stdout);
  const port = typeof answer?.port === 'number' ? answer.port : null;
  // A pairing v2 token is renewed with the device key before it lapses (`deviceToken.ts`).
  const deviceToken =
    storedDeviceToken && port !== null
      ? await freshDeviceToken(machine.id, port, GXSERVER_FORWARD_HOST)
      : storedDeviceToken;
  const authToken = deviceToken ?? (typeof answer?.authToken === 'string' ? answer.authToken : null);
  if (port !== null && authToken !== null) {
    const protocolVersion = typeof answer?.protocolVersion === 'number' ? answer.protocolVersion : null;
    // Older daemons print no list; they promise nothing beyond the port and token.
    const capabilities = Array.isArray(answer?.capabilities)
      ? answer.capabilities.filter((entry): entry is string => typeof entry === 'string')
      : [];
    const stillCurrent = (endpointForgetGen.get(machine.id) ?? 0) === startGen;
    if (stillCurrent) {
      reportedPorts.set(machine.id, port);
      if (protocolVersion === PROTOCOL_VERSION) {
        inMemoryEndpoints.set(machine.id, { port, authToken, protocolVersion, capabilities });
        await loadPersistedEndpointMeta();
        if ((endpointForgetGen.get(machine.id) ?? 0) === startGen) {
          forgottenEndpointIds.delete(machine.id);
          persistedMeta[machine.id] = { port, protocolVersion, capabilities };
          savePersistedEndpointMeta();
        }
      }
    }
    return { kind: 'endpoint', port, authToken, protocolVersion, capabilities };
  }
  const detail = `${exec.stderr}`.trim() || `${exec.stdout}`.trim();
  if (/Unknown gxserver command: endpoint|Unknown command/u.test(detail)) {
    return {
      kind: 'unsupported',
      message: 'The computer runs an older Ghostex without `ghostex server endpoint`; update it.',
    };
  }
  return {
    kind: 'failed',
    message: `Could not read the computer's gxserver endpoint${detail ? `: ${detail.slice(0, 200)}` : '.'}`,
  };
}

function lastJsonObject(stdout: string): Record<string, unknown> | null {
  const lines = `${stdout}`.trim().split('\n').reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'object' && parsed !== null) return parsed as Record<string, unknown>;
    } catch {
      // not the answer line
    }
  }
  return null;
}
