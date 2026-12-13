import { isChannelRefusal } from '../remote/channelBudget';
import { WSL_PROBE_FAILED_CODE, execRemoteCommand } from '../remote/commands';
import { ensureConnected } from '../remote/connection';
export { ensureConnected } from '../remote/connection';
/**
 * Inventory client: runs `ghostex sessions --json --mobile-summary` over the
 * native SSH transport and maps failures to the human copy from
 * docs/specs/sessions-drawer.md §5 (matchers mirrored from the Android
 * reference implementation GhostexSessionInventoryClient).
 */

import { sessionsListCommand } from '../commands/ghostexCli';
import { parseAgentNotInstalled } from '../agents/missingAgent';
import {
  normalizeMobileSummary,
  parseMobileSummary,
  scanJsonObjects,
  type GhostexMobileSummary,
} from '../contract/mobileSummary';
import { logAppEvent } from '../app/appLog';
import { FailureCopy } from '../copy';
import { readablePowerShellError } from '../remote/powershell';
import type { MachineConnectionTarget } from '../machines/credentials';
import { pushedSummaryFresh, pushedSummaryOrWait, type PushedSummary } from './summaryStream';

export const INVENTORY_EXEC_TIMEOUT_MS = 20000;

export type InventoryFetchResult = {
  summary: GhostexMobileSummary;
  /** Raw JSON text of the matched summary object; used for change-skip. */
  fingerprint: string;
};

/**
 * Fetch and parse the mobile summary for one machine. Throws an Error whose
 * message is the raw failure text (callers summarize via summarizeFailure).
 */
export async function fetchInventory(
  machine: MachineConnectionTarget,
  options: { fresh?: boolean; onConnected?: () => void } = {},
): Promise<InventoryFetchResult> {
  // A computer that pushes its list (summaryStream.ts) is read from the stream; a fresh read asks it to
  // build the list now. Anything the stream cannot answer goes over SSH as before.
  const pushed = options.fresh === true ? await pushedSummaryFresh(machine) : await pushedSummaryOrWait(machine);
  if (pushed !== null) {
    const summary = parsePushedSummary(machine.id, pushed);
    if (summary !== null) {
      options.onConnected?.();
      return { summary, fingerprint: pushed.fingerprint };
    }
  }
  await ensureConnected(machine);
  options.onConnected?.();
  const result = await execRemoteCommand(machine.id, sessionsListCommand(), INVENTORY_EXEC_TIMEOUT_MS);
  const output = `${result.stdout}\n${result.stderr}`.trim();
  if (result.exitCode !== 0) {
    throw new Error(output.length > 0 ? output : FailureCopy.emptyOutput);
  }
  const summary = parseMobileSummary(result.stdout);
  if (summary === null) {
    throw new Error(output.length > 0 ? output : FailureCopy.noJson);
  }
  const fingerprint = fingerprintForOutput(result.stdout);
  return { summary, fingerprint };
}

/** Each computer's last pushed list normalized, so an unchanged list is not normalized again on every poll tick. */
const pushedParses = new Map<string, { fingerprint: string; summary: GhostexMobileSummary }>();

function parsePushedSummary(machineId: string, pushed: PushedSummary): GhostexMobileSummary | null {
  const cached = pushedParses.get(machineId);
  if (cached?.fingerprint === pushed.fingerprint) return cached.summary;
  const summary = normalizeMobileSummary(pushed.summary);
  if (summary !== null) pushedParses.set(machineId, { fingerprint: pushed.fingerprint, summary });
  return summary;
}

/** The matched summary JSON text (falls back to the whole stdout). */
function fingerprintForOutput(stdout: string): string {
  const matched = scanJsonObjects<string>(stdout, (text, start) => {
    try {
      const parsed: unknown = JSON.parse(text);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as Record<string, unknown>).sessions)
      ) {
        return { done: true, result: text };
      }
      return { done: false, nextIndex: start + text.length };
    } catch {
      return { done: false, nextIndex: start + 1 };
    }
  });
  return matched ?? stdout;
}

/**
 * Failed CLI JSON (`{ok:false}` / `{bridgeOk:false}`) may follow shell/profile
 * snippets with unmatched braces; prefer its error/message field over raw text.
 */
function extractCliError(output: string): string | null {
  return scanJsonObjects<string | null>(output, (text, start) => {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const ok = typeof record.ok === 'boolean' ? record.ok : true;
        const bridgeOk = typeof record.bridgeOk === 'boolean' ? record.bridgeOk : true;
        if (!ok || !bridgeOk) {
          const error = typeof record.error === 'string' ? record.error.trim() : '';
          const message = typeof record.message === 'string' ? record.message.trim() : '';
          const resolved = error.length > 0 ? error : message;
          if (resolved.length > 0) return { done: true, result: resolved };
        }
      }
    } catch {
      // Shell/profile text can contain brace blocks; keep scanning.
    }
    return { done: false, nextIndex: start + text.length };
  });
}

/**
 * True when the failure text means "this machine's Ghostex predates the feature
 * being used". A CLI that does not know a verb answers `Unknown command: <verb>`
 * followed by its entire usage dump, and a daemon that does not know an endpoint
 * answers `No gxserver endpoint for <METHOD> <path>`. Neither text belongs in a
 * phone banner: the actionable part is "update Ghostex on the machine".
 */
export function isOutdatedMachineFailure(text: string | null | undefined): boolean {
  const lower = (text ?? '').toLowerCase();
  return lower.includes('unknown command:') || lower.includes('no gxserver endpoint for');
}

/**
 * Expo wraps every native throw in its own exception chain before it reaches JS:
 * `FunctionCallException: Calling the 'connect' function has failed (at
 * ExpoModulesCore/ConcurrentFunctionDefinition.swift:88)\n→ Caused by:
 * GhostexException: <the real message>`. Both platforms build that chain with the
 * exact same fixed separator (`Exception.swift` on iOS, `CodedException.kt` on
 * Android), so the innermost cause is recoverable by splitting on it. Everything
 * above the last separator is bridge plumbing that no user can act on, and it eats
 * ~110 characters of the 220-character summary budget below.
 */
const EXPO_CAUSE_SEPARATOR = /\n?→ Caused by: /;
/** The chain also prefixes each link with its native class name... */
const NATIVE_EXCEPTION_PREFIX = /^[A-Za-z_][A-Za-z0-9_.]*Exception: /;
/** ...and appends the source location the link was thrown from. */
const NATIVE_EXCEPTION_ORIGIN = / \(at [^()\s]+:\d+\)$/;

/** The innermost cause of an Expo bridge exception chain, or `text` unchanged. */
export function unwrapNativeException(text: string): string {
  const links = text.split(EXPO_CAUSE_SEPARATOR);
  const innermost = links[links.length - 1]?.trim() ?? text;
  return innermost.replace(NATIVE_EXCEPTION_PREFIX, '').replace(NATIVE_EXCEPTION_ORIGIN, '').trim();
}

/**
 * Why a connection failed, coarse enough to pick a checklist on the "Can't
 * reach" screen and the "Other reasons" rows under it.
 */
export type FailureReasonCode =
  | 'timeout'
  | 'noRoute'
  | 'sshRefused'
  | 'authFailed'
  | 'hostKeyChanged'
  | 'ghostexMissing'
  /** SSH worked and the CLI ran, but the computer's Ghostex service did not answer it. */
  | 'ghostexNotAnswering'
  /** The connection works but the computer refused a new channel, or the phone's own slots were full (`E_BUSY`). */
  | 'channelsBusy'
  | 'unknown';

export type FailureSummary = {
  /** Actionable copy (sessions-drawer.md §5); unmatched text is truncated to 220 chars. */
  message: string;
  reasonCode: FailureReasonCode;
  /** ISO timestamp of the last successful connection, when the caller knows it. */
  lastReachedAt?: string;
};

/**
 * Contract error codes (GhostexErrors.kt / GhostexErrors.swift) a rejected
 * native call carries as `error.code`; the primary reason signal.
 */
const NATIVE_CODE_REASONS: Readonly<Record<string, FailureReasonCode>> = {
  E_AUTH_FAILED: 'authFailed',
  E_HOST_KEY_MISMATCH: 'hostKeyChanged',
  E_REFUSED: 'sshRefused',
  E_UNREACHABLE: 'noRoute',
  E_TIMEOUT: 'timeout',
};

function nativeReasonCode(error: unknown): FailureReasonCode | null {
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? (NATIVE_CODE_REASONS[code] ?? null) : null;
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return error === null || error === undefined ? '' : String(error);
}

/**
 * Map a failure (a rejected native call, an Error, or raw CLI text) to
 * actionable copy plus a reason code. The native `code` decides the reason when
 * present; the message regexes below only classify text that carries no code.
 * Pass `lastReachedAt` (the machine's `lastConnectedAt`) so the summary can say
 * when the computer last answered.
 */
export function summarizeFailureDetailed(
  error: unknown,
  hasPassword: boolean,
  lastReachedAt?: string | null,
): FailureSummary {
  const classified = classifyFailure(error, hasPassword);
  return lastReachedAt === undefined || lastReachedAt === null ? classified : { ...classified, lastReachedAt };
}

/** Map raw SSH/CLI failure text to actionable copy (sessions-drawer.md §5). */
export function summarizeFailure(raw: unknown, hasPassword: boolean): string {
  return classifyFailure(raw, hasPassword).message;
}

/**
 * The native transport's words when the SSH socket itself failed under a command (SSHConnection.swift:
 * "Socket error: Exec read failed: -43"): libssh2's socket send (-7), disconnect (-13), timeout (-30)
 * and receive (-43) errors, a channel that could not be opened because the socket went (reset mid-open,
 * "Failed to open channel"), or the plain reset / broken pipe of the socket.
 */
const SOCKET_DROPPED_TEXT =
  /\bsocket error:.*\bfailed: -(?:7|13|30|43)\b|\bfailed to open channel\b|\bconnection reset by peer\b|\bbroken pipe\b/iu;

/** SQLite's busy errors as gxserver forwards them ("SQLite domain-state error: database is locked"). */
const DATABASE_BUSY_TEXT = /\bdatabase (?:table )?is (?:locked|busy)\b/iu;

/** "Connection timed out" / "Operation timed out" / "connect timed out"; never `--timeout` from a usage dump. */
const TIMED_OUT_TEXT = /\b(?:connection|operation|connect|read|dial|handshake)\s+timed out\b/iu;

function classifyFailure(error: unknown, hasPassword: boolean): Pick<FailureSummary, 'message' | 'reasonCode'> {
  let text = readablePowerShellError(unwrapNativeException(errorText(error).trim()));
  const cliError = extractCliError(text);
  if (cliError !== null) text = cliError;
  const lowerText = text.toLowerCase();
  const nativeCode = nativeReasonCode(error);
  const reason = (byText: FailureReasonCode): FailureReasonCode => nativeCode ?? byText;
  // Out of channels is not a dropped connection, whatever the words say (CDXC:RemoteMachines 2026-11-13 in
  // src/remote/channelBudget.ts): it must not start a reconnect.
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  // Not dialled: Tailscale is off on this phone (src/remote/tailscaleOff.ts). The computer's own line says so.
  if (code === 'E_TAILSCALE_OFF') return { message: FailureCopy.tailscaleOff, reasonCode: 'noRoute' };
  if (isChannelRefusal(error) || code === 'E_BUSY' || text === FailureCopy.channelsBusy) {
    return { message: FailureCopy.channelsBusy, reasonCode: 'channelsBusy' };
  }
  // CDXC:RemoteMachines 2026-11-29 DECISION: User (triage Q200, issue #720): when Windows is set to
  // WSL and `wsl.exe` fails over SSH, show its real decoded error under the WSL hint instead of
  // hiding it behind `FailureCopy.computerRefused` (Q1410/Q1411).
  if (code === WSL_PROBE_FAILED_CODE || text.startsWith(FailureCopy.wslUnavailable)) {
    return { message: text.length > 0 ? text : FailureCopy.wslUnavailable, reasonCode: 'unknown' };
  }

  if (
    nativeCode === 'hostKeyChanged' ||
    text.includes('Host key verification failed') ||
    text.includes('REMOTE HOST IDENTIFICATION HAS CHANGED')
  ) {
    return { message: FailureCopy.hostKey, reasonCode: 'hostKeyChanged' };
  }
  if (nativeCode === 'authFailed' || text.includes('Permission denied')) {
    return {
      message: hasPassword ? FailureCopy.permissionDeniedWithPassword : FailureCopy.permissionDeniedWithoutPassword,
      reasonCode: 'authFailed',
    };
  }
  // The CLI's own words when the computer's Ghostex service is not running or still starting
  // (`connection_error_for_target` in server/src/ghostex_cli/rpc.rs). Checked before the SSH
  // matchers: the computer was reached, only Ghostex on it was not.
  if (lowerText.includes('could not connect to local gxserver')) {
    // The sessions list swaps in its own line for this code (store.ts).
    return { message: FailureCopy.ghostexNotRunning, reasonCode: 'ghostexNotAnswering' };
  }
  // CDXC:Notices 2026-11-29 DECISION: User (via Arch PM, gxserver PR #854): a busy database on the
  // computer shows only the plain sentence, raw output only behind Details. Computers with #854 send
  // "Ghostex was busy and couldn't finish that." followed by the raw cause in brackets; older ones
  // send the raw "database is locked". Both read as busy, not as the computer refusing.
  if (text.includes("Ghostex was busy and couldn't finish that") || DATABASE_BUSY_TEXT.test(text)) {
    return { message: FailureCopy.computerBusy, reasonCode: reason('unknown') };
  }
  if (nativeCode === 'sshRefused' || text.includes('Connection refused')) {
    return { message: FailureCopy.refused, reasonCode: 'sshRefused' };
  }
  // CLI-side failures come as plain text (no native code) and can embed a usage
  // dump, so they are recognised before any substring match on the transport words.
  if (
    lowerText.includes('ghostex: command not found') ||
    lowerText.includes('command not found: ghostex') ||
    lowerText.includes('ghostex not found') ||
    lowerText.includes('ghostex cli not found')
  ) {
    return { message: FailureCopy.noCli, reasonCode: 'ghostexMissing' };
  }
  if (lowerText.includes('unknown command: android-check')) {
    return { message: FailureCopy.oldCli, reasonCode: 'ghostexMissing' };
  }
  if (isOutdatedMachineFailure(text)) {
    return { message: FailureCopy.outdatedForFeature, reasonCode: 'ghostexMissing' };
  }
  if (nativeCode === 'timeout' || TIMED_OUT_TEXT.test(text)) {
    return { message: FailureCopy.timedOut, reasonCode: 'timeout' };
  }
  // CDXC:RemoteMachines 2026-11-09 WHY: Discord (Jakey, iPhone over Tailscale): "Unrecognised computer
  // failure: Socket error: Exec read failed: -43" showed as "Ghostex on the computer couldn't do that", which
  // blamed Ghostex for a connection that had dropped. It reads as a dropped connection and counts as one, so
  // the automatic reconnect replaces it (autoReconnect.ts `CONNECTION_FAILURES`).
  // A channel that failed because its connection ended under it ("E_CHANNEL_FAILED: Disconnected", issue #632).
  if (SOCKET_DROPPED_TEXT.test(text) || (code === 'E_CHANNEL_FAILED' && /\bdisconnected\b/iu.test(text))) {
    return { message: FailureCopy.connectionDropped, reasonCode: reason('timeout') };
  }
  if (
    nativeCode === 'noRoute' ||
    text.includes('Could not resolve') ||
    text.includes('Name or service not known') ||
    text.includes('No address associated with hostname') ||
    text.includes('No route to host') ||
    lowerText.includes('network is unreachable')
  ) {
    return { message: FailureCopy.unreachable, reasonCode: 'noRoute' };
  }
  if (lowerText.includes('session persistence is set to') && !lowerText.includes('session persistence is set to zmx')) {
    return { message: FailureCopy.persistenceNotZmx, reasonCode: reason('unknown') };
  }
  if (lowerText.includes('zmx') && (lowerText.includes('not found') || lowerText.includes('not configured'))) {
    return { message: FailureCopy.zmxMissing, reasonCode: reason('unknown') };
  }
  const missingAgent = parseAgentNotInstalled(text);
  if (missingAgent !== null) {
    return {
      message: `${missingAgent.agentName} isn't installed on this computer. Open Agent CLIs to install it, or pick another agent.`,
      reasonCode: reason('unknown'),
    };
  }
  if (text.length === 0) return { message: FailureCopy.emptyOutput, reasonCode: reason('unknown') };
  // CDXC:Notices 2026-11-06 DECISION: User (Q1410, Q1411): raw command output was the whole alert
  // ("Rename Failed" over 220 characters of CLI text). The person reads a plain sentence; the raw
  // text goes to the app log (its logs sheet copies it).
  logAppEvent(`Unrecognised computer failure: ${text.slice(0, 2000)}`);
  return { message: FailureCopy.computerRefused, reasonCode: reason('unknown') };
}

/** Recovery matcher: summarized message asks for a password (sessions-drawer.md §4). */
export function shouldPromptForPassword(message: string): boolean {
  return message.includes('SSH needs a key or password') || message.includes('SSH rejected');
}

/** Recovery matcher: summarized message asks for a host-key reset. */
export function shouldPromptForHostKeyReset(message: string): boolean {
  return message.includes('SSH host key verification failed');
}
