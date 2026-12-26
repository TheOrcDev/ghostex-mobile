/**
 * Why the phone could not reach a computer, for that computer's usage analytics (`reliability.error`).
 *
 * CDXC:Telemetry 2026-12-06 DECISION: the user approved (Q6 `phone_reliability_telemetry`) a
 * phone-side connection-failure signal, since nothing measured phone reliability. When a computer's
 * session list goes from working (or never loaded) to failing, the phone remembers one closed-enum
 * reason for it and sends `{"event": "reliability.error", "properties": {"category":
 * "mobile_connect_failed", "reason": "<reason>"}}` to that same computer the next
 * time its link comes up (the failure itself means it can't be told now). Never a host name, address,
 * user, token or error text: only the fixed `reason` names below. Off when the phone's or that
 * computer's analytics are off. A gxserver that does not know the `reason` property records
 * the category alone; one without `/api/recordClientEvent` answers 404 and the reason is dropped, with
 * nothing shown to the user.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { onChatLinkHandshake } from '../chat/rust/machine-link';
import { useInventoryStore } from '../inventory/store';
import type { FailureReasonCode } from '../inventory/client';
import { useMachinesStore } from '../machines/store';
import { isMobileAnalyticsAllowed } from './privacy';
import { lookupMachineTarget, sendMobileClientEvent } from './recordEvent';

export type MobileConnectFailureReason =
  | 'timeout'
  | 'dropped'
  | 'unreachable'
  | 'auth_failed'
  | 'ssh_failed'
  | 'relay_failed'
  | 'unknown';

const STORAGE_KEY = 'analytics.pendingConnectFailures.v1';
/** One reason per computer per hour, as gxserver deduplicates its own reliability events. */
const SAME_REASON_INTERVAL_MS = 60 * 60 * 1000;
/** A reason the computer never took after this many links is dropped. */
const MAX_ATTEMPTS = 3;
/** A reason older than this is no longer worth sending. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDING = 20;
const SEND_TIMEOUT_MS = 10_000;

type Pending = { reason: MobileConnectFailureReason; at: number; attempts: number };

const pending = new Map<string, Pending>();
const lastSent = new Map<string, number>();
const sending = new Set<string>();
let installed = false;

/**
 * The closed reason for a failed read of a computer, or null when it is not a connection failure (the
 * phone's own channels were busy). `tailcat` is Easy Connect, so no route there means its relay failed.
 */
export function connectFailureReason(
  code: FailureReasonCode,
  transport: string | undefined,
): MobileConnectFailureReason | null {
  switch (code) {
    case 'timeout':
      return 'timeout';
    case 'connectionDropped':
      return 'dropped';
    case 'noRoute':
      return transport === 'tailcat' ? 'relay_failed' : 'unreachable';
    case 'authFailed':
      return 'auth_failed';
    case 'sshRefused':
    case 'hostKeyChanged':
      return 'ssh_failed';
    case 'channelsBusy':
      return null;
    case 'ghostexMissing':
    case 'ghostexNotAnswering':
    case 'unknown':
      return 'unknown';
  }
}

function persist(): void {
  const entries = [...pending.entries()].slice(-MAX_PENDING);
  void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries)).catch(() => undefined);
}

async function restore(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (raw === null) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const entry of parsed) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
      const value = entry[1] as Partial<Pending> | null;
      if (value === null || typeof value !== 'object') continue;
      if (typeof value.reason !== 'string' || typeof value.at !== 'number' || now - value.at > MAX_AGE_MS) continue;
      if (connectFailureReasonNames.has(value.reason) && !pending.has(entry[0])) {
        pending.set(entry[0], {
          reason: value.reason as MobileConnectFailureReason,
          at: value.at,
          attempts: typeof value.attempts === 'number' ? value.attempts : 0,
        });
      }
    }
  } catch {
    // A broken saved list only loses reasons that were waiting.
  }
}

const connectFailureReasonNames = new Set<string>([
  'timeout',
  'dropped',
  'unreachable',
  'auth_failed',
  'ssh_failed',
  'relay_failed',
  'unknown',
]);

function remember(machineId: string, reason: MobileConnectFailureReason): void {
  const sentAt = lastSent.get(`${machineId}\u0000${reason}`);
  if (sentAt !== undefined && Date.now() - sentAt < SAME_REASON_INTERVAL_MS) return;
  pending.delete(machineId);
  pending.set(machineId, { reason, at: Date.now(), attempts: 0 });
  while (pending.size > MAX_PENDING) {
    const oldest = pending.keys().next().value;
    if (oldest === undefined) break;
    pending.delete(oldest);
  }
  persist();
}

/** Send the reason waiting for `machineId`, now that its link is up. Never throws. */
function flush(machineId: string): void {
  const waiting = pending.get(machineId);
  if (waiting === undefined || sending.has(machineId)) return;
  if (Date.now() - waiting.at > MAX_AGE_MS || !isMobileAnalyticsAllowed(machineId)) {
    pending.delete(machineId);
    persist();
    return;
  }
  const target = lookupMachineTarget(machineId);
  if (target === null) {
    pending.delete(machineId);
    persist();
    return;
  }
  sending.add(machineId);
  void sendMobileClientEvent(
    target,
    {
      event: 'reliability.error',
      properties: { category: 'mobile_connect_failed', reason: waiting.reason },
    },
    // No `ghostex` CLI verb carries this event, so a computer without the HTTP forward is skipped.
    null,
    SEND_TIMEOUT_MS,
  )
    .then((outcome) => {
      const current = pending.get(machineId);
      if (current !== waiting) return;
      if (outcome === 'sent') lastSent.set(`${machineId}\u0000${waiting.reason}`, Date.now());
      if (outcome === 'failed' && waiting.attempts + 1 < MAX_ATTEMPTS) {
        pending.set(machineId, { ...waiting, attempts: waiting.attempts + 1 });
      } else {
        pending.delete(machineId);
      }
      persist();
    })
    .catch(() => undefined)
    .finally(() => sending.delete(machineId));
}

/** Install once at app startup (from `initMobileAnalytics`). */
export function initConnectFailureTelemetry(): void {
  if (installed) return;
  installed = true;
  void restore();
  useInventoryStore.subscribe((state, previous) => {
    for (const [machineId, inventory] of Object.entries(state.inventoriesByMachineId)) {
      const code = inventory.lastErrorCode;
      if (code === null) continue;
      const before = previous.inventoriesByMachineId[machineId]?.lastErrorCode ?? null;
      if (before !== null) continue;
      const record = useMachinesStore.getState().machines.find((machine) => machine.id === machineId);
      if (record === undefined || lookupMachineTarget(machineId) === null) continue;
      const reason = connectFailureReason(code, record.transport);
      if (reason !== null && isMobileAnalyticsAllowed(machineId)) remember(machineId, reason);
    }
  });
  onChatLinkHandshake((machine) => flush(machine.id));
}
