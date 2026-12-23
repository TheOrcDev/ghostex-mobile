/**
 * Focused-only live subscriber for `remoteScreenStateChanged` frames from a computer.
 *
 * - On modern computers advertising `remoteScreenStatePush` alongside `notificationStream`,
 *   reuses the narrow `/api/events?stream=notifications` socket already owned by `feedStore`
 *   (no second socket, zero chat/presentation traffic downloaded).
 * - On older computers without `remoteScreenStatePush`, leaves the stream closed so the
 *   existing 10-second check runs only while the Devices or Computer page is visible.
 *
 * Triggers a catch-up read every time the shared notification socket opens (first open as well as
 * reconnects) so a failed initial read recovers automatically without leaving the page.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import { isDemoMachine } from '../demo/identity';
import type { MachineConnectionTarget } from '../machines/credentials';
import { REMOTE_SCREEN_CAPABILITY } from './api';

const NOTIFICATION_STREAM_CAPABILITY = 'notificationStream';
/** Server capability promising `remoteScreenStateChanged` on `/api/events?stream=notifications`. */
export const REMOTE_SCREEN_STATE_PUSH_CAPABILITY = 'remoteScreenStatePush';
const RETRY_DELAYS_MS = [2_000, 5_000, 10_000] as const;

export type RemoteScreenStateListener = {
  /** Fired whenever `remoteScreenStateChanged`, `serverStarted`, or any socket open occurs. */
  onChanged: (frame?: Record<string, unknown>) => void;
  /** Fired when the live event stream opens (`true`) or closes (`false`). */
  onStreamStateChange?: (open: boolean) => void;
};

type MachineChannel = {
  machine: MachineConnectionTarget;
  listeners: Set<RemoteScreenStateListener>;
  shared: boolean;
  connecting: boolean;
  open: boolean;
  failedAttempts: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  generation: number;
};

const channels = new Map<string, MachineChannel>();
const openNotificationStreams = new Set<string>();
let ensureNotificationStreamFn: ((machineId: string) => void) | null = null;

/** Registered once by `feedStore.ts` to avoid a circular import while sharing its narrow socket. */
export function registerNotificationStreamEnsurer(fn: (machineId: string) => void): void {
  ensureNotificationStreamFn = fn;
}

function notifyOpenState(channel: MachineChannel, open: boolean): void {
  if (channel.open === open) return;
  channel.open = open;
  for (const listener of [...channel.listeners]) {
    listener.onStreamStateChange?.(open);
  }
}

function notifyChanged(channel: MachineChannel, frame?: Record<string, unknown>): void {
  for (const listener of [...channel.listeners]) {
    listener.onChanged(frame);
  }
}

function scheduleRetry(channel: MachineChannel): void {
  if (channel.listeners.size === 0 || channel.retryTimer !== null) return;
  const delay = RETRY_DELAYS_MS[Math.min(channel.failedAttempts, RETRY_DELAYS_MS.length - 1)]!;
  channel.failedAttempts += 1;
  const gen = channel.generation;
  channel.retryTimer = setTimeout(() => {
    channel.retryTimer = null;
    if (channel.generation !== gen || channel.listeners.size === 0) return;
    if (channel.shared) {
      if (openNotificationStreams.has(channel.machine.id)) {
        channel.failedAttempts = 0;
        notifyOpenState(channel, true);
        notifyChanged(channel);
      } else {
        ensureNotificationStreamFn?.(channel.machine.id);
        scheduleRetry(channel);
      }
      return;
    }
    void connectChannel(channel);
  }, delay);
}

/** True when `capabilities` promise `remoteScreenStateChanged` on the shared notification stream. */
export function usesSharedNotificationStateStream(capabilities: readonly string[] | null | undefined): boolean {
  if (!Array.isArray(capabilities)) return false;
  return (
    capabilities.includes(NOTIFICATION_STREAM_CAPABILITY) &&
    capabilities.includes(REMOTE_SCREEN_STATE_PUSH_CAPABILITY)
  );
}

async function connectChannel(channel: MachineChannel): Promise<void> {
  if (channel.connecting || channel.shared || channel.listeners.size === 0) return;
  if (isDemoMachine(channel.machine)) return;

  const gen = channel.generation;
  channel.connecting = true;
  try {
    const link = chatMachineLink(channel.machine);
    if ((await link.route()) !== 'socket') {
      if (channel.generation === gen && channel.listeners.size > 0) {
        notifyOpenState(channel, false);
        scheduleRetry(channel);
      }
      return;
    }
    if (channel.generation !== gen || channel.listeners.size === 0) return;
    const capabilities = link.capabilities();
    if (capabilities?.includes(REMOTE_SCREEN_CAPABILITY) !== true) return;
    if (!usesSharedNotificationStateStream(capabilities)) {
      notifyOpenState(channel, false);
      return;
    }

    channel.shared = true;
    if (openNotificationStreams.has(channel.machine.id)) {
      channel.failedAttempts = 0;
      notifyOpenState(channel, true);
      notifyChanged(channel);
    } else {
      notifyOpenState(channel, false);
      ensureNotificationStreamFn?.(channel.machine.id);
      scheduleRetry(channel);
    }
  } catch {
    if (channel.generation === gen && channel.listeners.size > 0) {
      notifyOpenState(channel, false);
      scheduleRetry(channel);
    }
  } finally {
    if (channel.generation === gen) {
      channel.connecting = false;
    }
  }
}

/**
 * Called by `feedStore.ts` when a computer's narrow `stream=notifications` socket opens or closes.
 * On open, refreshes any visible Remote screen subscribers so a failed initial read recovers.
 */
export function noteNotificationStreamOpen(machineId: string, open: boolean): void {
  if (open) openNotificationStreams.add(machineId);
  else openNotificationStreams.delete(machineId);

  const channel = channels.get(machineId);
  if (channel === undefined || !channel.shared) return;
  if (open) {
    if (channel.retryTimer !== null) {
      clearTimeout(channel.retryTimer);
      channel.retryTimer = null;
    }
    channel.failedAttempts = 0;
    notifyOpenState(channel, true);
    notifyChanged(channel);
  } else {
    notifyOpenState(channel, false);
    scheduleRetry(channel);
  }
}

/**
 * Forwards a `remoteScreenStateChanged` (or `serverStarted`) frame received on the shared
 * `stream=notifications` socket to any visible Remote screen subscribers.
 */
export function notifyRemoteScreenStateEvent(machineId: string, frame?: Record<string, unknown>): void {
  const channel = channels.get(machineId);
  if (channel !== undefined && channel.listeners.size > 0) {
    notifyChanged(channel, frame);
  }
}

/**
 * Ref-counted subscription to live `remoteScreenStateChanged` events for `machine` over the
 * shared `stream=notifications` socket when supported.
 */
export function subscribeRemoteScreenState(
  machine: MachineConnectionTarget,
  listener: RemoteScreenStateListener,
): () => void {
  if (isDemoMachine(machine)) {
    return () => undefined;
  }
  let channel = channels.get(machine.id);
  if (channel === undefined) {
    channel = {
      machine,
      listeners: new Set(),
      shared: false,
      connecting: false,
      open: false,
      failedAttempts: 0,
      retryTimer: null,
      generation: 0,
    };
    channels.set(machine.id, channel);
  } else {
    channel.machine = machine;
  }
  channel.listeners.add(listener);
  listener.onStreamStateChange?.(channel.open);
  if (!channel.shared && !channel.connecting && channel.retryTimer === null) {
    void connectChannel(channel);
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const current = channels.get(machine.id);
    if (current === undefined) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      current.generation += 1;
      if (current.retryTimer !== null) {
        clearTimeout(current.retryTimer);
        current.retryTimer = null;
      }
      channels.delete(machine.id);
    }
  };
}
