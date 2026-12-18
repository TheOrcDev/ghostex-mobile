/**
 * Remote screen: this computer's screen on the phone, through its gxserver (`/api/remoteScreenStart`
 * starts the computer's screen helper and answers a viewer path holding a fresh ticket).
 *
 * CDXC:RemoteScreen 2026-11-26 DECISION: the user chose a remote screen built on voxl, kept behind
 * an off-by-default setting (Q5110 to Q5115). The switch is the computer's own `remoteScreenEnabled`:
 * the phone shows Open screen only when that computer advertises `remoteScreen` and
 * `/api/remoteScreenStatus` says it is on, so there is one switch, never a second one on the phone.
 *
 * CDXC:RemoteScreen 2026-11-26 WHY: the phone asks for about 1080p (`maxPixels`). A 4K PC otherwise
 * streams 3840x2160 H.264 (level 5.2), which a phone decodes slowly or not at all; the computer's
 * helper scales its picture down and maps touches back to the full screen.
 */
import { useEffect, useState } from 'react';

import { logAppEvent } from '../app/appLog';
import type { ChatRpcProblem } from '../chat/rust/core-types';
import { chatMachineLink, readRpcProblem } from '../chat/rust/machine-link';
import type { MachineConnectionTarget } from '../machines/credentials';
import { pairingDeviceName } from '../machines/pairing';

/** gxserver's capability for the remote screen calls. */
export const REMOTE_SCREEN_CAPABILITY = 'remoteScreen';
/** About 1080p: a 16:9 screen streams 1920x1080, other shapes the same number of pixels. */
export const PHONE_MAX_PIXELS = 1920 * 1080;
const STATUS_TIMEOUT_MS = 15_000;
/**
 * CDXC:RemoteScreen 2026-12-06 WHY: a phone the computer has not allowed yet waits in
 * `/api/remoteScreenStart` for its ask-once prompt (up to 60 s, server/src/remote_screen/approvals.rs),
 * then up to 15 s for the helper's first frame. The request keeps waiting (`waitForApproval` stays on)
 * because an Allow once answer reaches only a request that is still waiting.
 */
const START_TIMEOUT_MS = 80_000;
const DISPLAYS_TIMEOUT_MS = 15_000;

/**
 * CDXC:RemoteScreen 2026-12-17 DECISION: the user asked to always learn why a screen is not
 * connecting, with steps or a text to give an agent on that computer. The computer works it out
 * (server/src/remote_screen/diagnose.rs) and answers a `problem` (title, steps, fixSteps): a failed
 * start shows it in place of the screen, and an open screen that works only in part (watch without
 * control) shows it over the screen. The desktop viewer shows the same (apps/desktop
 * src/app/window/remote_screen/window.rs in the main repo).
 */
export type RemoteScreenStart =
  | { kind: 'ready'; uri: string; problem: ChatRpcProblem | null; startedAtMs: number | null }
  | { kind: 'failed'; code: string; message: string; problem: ChatRpcProblem | null };

/** What the computer's `/api/remoteScreenStatus` says, as far as the viewer cares. */
export type RemoteScreenStatus = {
  /** The computer's lock screen is up, so the stream shows nothing until it is unlocked. */
  locked: boolean;
  /** Screen requests that wait on the computer's ask-once prompt (any device's). */
  pendingApprovals: number;
  /** When the running stream started (the start's `startedAtMs`); null while none runs. */
  startedAtMs: number | null;
  /**
   * What works only in part on the running stream now (the first one), or null when nothing
   * does; `undefined` from a computer that doesn't say. CDXC:RemoteScreen 2026-12-18 in the main
   * repo's server/src/remote_screen/watch.rs: the computer takes the Accessibility problem off once
   * it is allowed, and the open screen drops its notice.
   */
  problem: ChatRpcProblem | null | undefined;
};

/** The first problem that still lets the screen show (watch without control) of a `problems` list. */
function readPartialProblem(value: unknown): ChatRpcProblem | null {
  if (!Array.isArray(value)) return null;
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (record.blocking === true) continue;
    const problem = readRpcProblem(record);
    if (problem !== null) return problem;
  }
  return null;
}

export type RemoteScreenDisplay = { id: number; name: string };
export type RemoteScreenDisplays = { selected: number | null; available: RemoteScreenDisplay[] };

/** Whether this computer has the remote screen switched on (false while unknown or unreachable). */
/**
 * Whether Remote screen is on there, and what that Mac still has to allow first: a newer computer
 * answers `permissions` (GhostexScreen's Screen Recording and Accessibility, macOS only; CDXC:RemoteScreen
 * 2026-12-17 in the main repo's server/src/remote_screen/permissions.rs).
 */
export type RemoteScreenAvailability = { enabled: boolean; missing: string | null; canSee: boolean };

const UNAVAILABLE: RemoteScreenAvailability = { enabled: false, missing: null, canSee: true };

export async function readRemoteScreenAvailability(
  machine: MachineConnectionTarget,
): Promise<RemoteScreenAvailability> {
  const link = chatMachineLink(machine);
  if ((await link.route()) !== 'socket') return UNAVAILABLE;
  if (link.capabilities()?.includes(REMOTE_SCREEN_CAPABILITY) !== true) return UNAVAILABLE;
  const answer = await link.rpc('remoteScreenStatus', {}, STATUS_TIMEOUT_MS);
  if (answer.error !== null) return UNAVAILABLE;
  const result = (answer.result ?? {}) as { enabled?: unknown; permissions?: unknown };
  const permissions = (result.permissions ?? null) as { screenRecording?: unknown; accessibility?: unknown } | null;
  const screen = permissions === null || permissions.screenRecording !== false;
  const input = permissions === null || permissions.accessibility !== false;
  const missing =
    !screen && !input
      ? 'Screen & System Audio Recording and Accessibility'
      : !screen
        ? 'Screen & System Audio Recording'
        : !input
          ? 'Accessibility'
          : null;
  return { enabled: result.enabled === true, missing, canSee: screen };
}

export async function readRemoteScreenEnabled(machine: MachineConnectionTarget): Promise<boolean> {
  return (await readRemoteScreenAvailability(machine)).enabled;
}

/** `readRemoteScreenAvailability` for a page: off until it answers. */
export function useRemoteScreenAvailability(machine: MachineConnectionTarget | null): RemoteScreenAvailability {
  const [availability, setAvailability] = useState<RemoteScreenAvailability>(UNAVAILABLE);
  const machineId = machine?.id ?? null;
  useEffect(() => {
    if (machine === null) return;
    let live = true;
    void readRemoteScreenAvailability(machine).then((value) => {
      if (live) setAvailability(value);
    });
    return () => {
      live = false;
    };
    // The machine record changes identity on every store write; its id is what matters here.
  }, [machineId]);
  return availability;
}

/** `readRemoteScreenEnabled` for a page: false until it answers. */
export function useRemoteScreenEnabled(machine: MachineConnectionTarget | null): boolean {
  return useRemoteScreenAvailability(machine).enabled;
}

/** Starts (or joins) the computer's screen at phone size and answers the viewer's address on this phone. */
export async function startRemoteScreen(machine: MachineConnectionTarget): Promise<RemoteScreenStart> {
  const link = chatMachineLink(machine);
  const gxserver = await link.gxserverLink();
  if (gxserver === null) return { kind: 'failed', code: 'unreachable', message: '', problem: null };
  const answer = await link.rpc(
    'remoteScreenStart',
    { maxPixels: PHONE_MAX_PIXELS, deviceName: pairingDeviceName(), waitForApproval: true },
    START_TIMEOUT_MS,
  );
  if (answer.error !== null) {
    const code = answer.error.code ?? 'failed';
    logAppEvent(`Remote screen did not open: ${code}: ${answer.error.message}`);
    return { kind: 'failed', code, message: answer.error.message, problem: answer.error.problem ?? null };
  }
  const result = (answer.result ?? {}) as { path?: unknown; problems?: unknown; startedAtMs?: unknown };
  const path = result.path;
  if (typeof path !== 'string' || !path.startsWith('/api/remoteScreen/')) {
    return { kind: 'failed', code: 'badAnswer', message: '', problem: null };
  }
  const first = Array.isArray(result.problems) ? (result.problems[0] as unknown) : null;
  const problem = typeof first === 'object' && first !== null ? readRpcProblem(first as Record<string, unknown>) : null;
  if (problem !== null) logAppEvent(`Remote screen opened in part: ${problem.title}`);
  const startedAtMs = typeof result.startedAtMs === 'number' ? result.startedAtMs : null;
  return { kind: 'ready', uri: `http://127.0.0.1:${gxserver.localPort}${path}`, problem, startedAtMs };
}

/** Ends the computer's screen session; the stream stops for every viewer. */
export async function stopRemoteScreen(machine: MachineConnectionTarget): Promise<void> {
  await chatMachineLink(machine).rpc('remoteScreenStop', {}, STATUS_TIMEOUT_MS);
}

/** The computer's screen status, `null` when it doesn't answer (an older computer answers no `locked`). */
export async function readRemoteScreenStatus(machine: MachineConnectionTarget): Promise<RemoteScreenStatus | null> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenStatus', {}, STATUS_TIMEOUT_MS);
  if (answer.error !== null) return null;
  const result = (answer.result ?? {}) as {
    locked?: unknown;
    pendingApprovals?: unknown;
    startedAtMs?: unknown;
    problems?: unknown;
  };
  return {
    locked: result.locked === true,
    pendingApprovals: Array.isArray(result.pendingApprovals) ? result.pendingApprovals.length : 0,
    startedAtMs: typeof result.startedAtMs === 'number' ? result.startedAtMs : null,
    problem: Array.isArray(result.problems) ? readPartialProblem(result.problems) : undefined,
  };
}

function readDisplays(value: unknown): RemoteScreenDisplays {
  const result = (value ?? {}) as { selected?: unknown; available?: unknown };
  const available = Array.isArray(result.available)
    ? result.available.flatMap((entry: unknown) => {
        const display = (entry ?? {}) as { id?: unknown; name?: unknown };
        if (typeof display.id !== 'number' || !Number.isInteger(display.id) || display.id < 0) return [];
        return [{ id: display.id, name: typeof display.name === 'string' ? display.name : '' }];
      })
    : [];
  return { selected: typeof result.selected === 'number' ? result.selected : null, available };
}

/** The computer's displays while its screen is open; empty when it can't say (one display, or an older computer). */
export async function listRemoteScreenDisplays(machine: MachineConnectionTarget): Promise<RemoteScreenDisplays> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenDisplays', {}, DISPLAYS_TIMEOUT_MS);
  if (answer.error !== null) return { selected: null, available: [] };
  return readDisplays(answer.result);
}

/** Shows display `id` to every viewer; `false` when the computer refused. */
export async function switchRemoteScreenDisplay(machine: MachineConnectionTarget, id: number): Promise<boolean> {
  const answer = await chatMachineLink(machine).rpc('remoteScreenDisplays', { id }, DISPLAYS_TIMEOUT_MS);
  return answer.error === null;
}
