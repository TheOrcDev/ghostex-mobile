/**
 * Bounded per-computer / per-coordinator in-memory cache, reachability-guarded prefetching,
 * direct HTTP RPC transport (with CLI fallback for older computers), and cross-surface cache sync
 * for Goal & Instructions, Memory, View Playbook, and the Control Panel.
 *
 * Matches desktop PR #2527 (`apps/desktop/src/app/gx_store/coordinator_actions.rs`):
 * - Opens Goal & Instructions, Memory, View Playbook, and Control Panel immediately with cached
 *   or prefetched data and quietly refreshes in place.
 * - Prefetches lightly on coordinator menu opens only when the computer already has a healthy
 *   warm link (never dials offline computers, never triggers reconnect storms, never wakes
 *   sleeping Cloud Boxes, never consumes SSH exec slots on legacy computers).
 * - Uses direct HTTP RPCs (`/api/readCoordinator`, `/api/updateCoordinator`,
 *   `/api/readCoordinatorGuide`) over the warm link, gracefully falling back to `runGhostexCli`
 *   on older computers or SSH-only routes.
 * - Guards against stale in-flight reads overwriting newer local saves via monotonic per-key
 *   mutation generations and pairing epochs, and cross-syncs Goal/Instructions/Memory/Standing
 *   Rules between Details sheets and the Control Panel.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import { sessionChatRpc } from '../chat/rust/transport';
import type { ChatRpcError } from '../chat/rust/events';
import { cloudBoxEntryOfMachine } from '../cloudBoxes/store';
import { isCloudBoxMachineId, isReachable } from '../cloudBoxes/types';
import { cloudBoxRequestGate } from '../cloudBoxes/wake';
import {
  coordinatorEditCommand,
  coordinatorGuideCommand,
  coordinatorStatusCommand,
} from '../commands/ghostexCli';
import { runGhostexCli } from '../components/sessions/cli';
import { isDemoMachine } from '../demo/identity';
import { useInventoryStore } from '../inventory/store';
import type { MachineConnectionTarget } from '../machines/credentials';
import { onPairingChanged, pairingEpoch, samePairing } from '../machines/pairingEpoch';

const MAX_CACHED_COORDINATORS = 64;
const MAX_CACHED_PLAYBOOKS = 32;
const MAX_CACHED_CONTROL_PANELS = 32;
const MAX_CONCURRENT_PREFETCHES = 4;
const DETAILS_PREFETCH_FRESH_WINDOW_MS = 5_000;
const PLAYBOOK_PREFETCH_FRESH_WINDOW_MS = 10_000;
const PREFETCH_TIMEOUT_MS = 10_000;
const EXPLICIT_RPC_TIMEOUT_MS = 20_000;
const MAX_STALE_READ_RESTARTS = 2;

export type StandingRuleTrigger =
  | 'always'
  | 'after-merge'
  | 'after-done'
  | 'after-approval'
  | 'before-done'
  | 'when-unowned';

export type StandingRule = {
  id: string;
  when: StandingRuleTrigger;
  text: string;
  confirmed: boolean;
  confirmTag?: string;
};

export const STANDING_TRIGGERS: { key: StandingRuleTrigger; label: string }[] = [
  { key: 'always', label: 'Always' },
  { key: 'after-merge', label: 'After merge to main' },
  { key: 'after-done', label: 'After any task finishes' },
  { key: 'after-approval', label: 'After your approval' },
  { key: 'before-done', label: 'Before marking done' },
  { key: 'when-unowned', label: 'When a task sits unowned' },
];

export function normalizeTrigger(raw: unknown): StandingRuleTrigger {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  const hit = STANDING_TRIGGERS.find((t) => t.key === s);
  return hit ? hit.key : 'always';
}

export type CoordinatorDetails = {
  title: string;
  goal: string;
  instructions: string;
  notes: string[];
  standingRules: StandingRule[];
  hasStandingRules: boolean;
};

export type CachedCoordinatorDetails = CoordinatorDetails & {
  /**
   * True once `standingRules` was observed from a full `/api/readCoordinator`, CLI status, or
   * Control Panel snapshot. False when seeded only from a fast `detailsOnly: true` read on a
   * server that omits `standingRules` from the fast path.
   */
  standingRulesKnown: boolean;
  fetchedAt: number;
};

export type CoordinatorDetailsEdit = {
  goal?: string;
  instructions?: string;
  notes?: string[];
  standingRules?: StandingRule[];
};

export type CoordinatorDetailsTarget = {
  projectId: string;
  sessionId: string;
  globalRef: string;
  title?: string;
};

export type CachedCoordinatorPlaybook = {
  guide: string;
  fetchedAt: number;
};

/**
 * Minimal structural view of a Control Panel snapshot stored in the shared cache so Details and
 * Control Panel stay synchronized without circular imports.
 */
export type ControlPanelDraftLike = {
  goal: string;
  instructions: string;
  memory: string[];
  standingRules?: StandingRule[];
  [key: string]: unknown;
};

export type ControlPanelPageLike = {
  draft: ControlPanelDraftLike;
  revision: string;
  stamp?: string;
  [key: string]: unknown;
};

type CachedControlPanel = {
  data: ControlPanelPageLike;
  fetchedAt: number;
};

type InFlightEntry<T> = {
  reqId: number;
  startedGen: number;
  startedPairing: number;
  promise: Promise<T>;
};

type PlaybookInFlightEntry = {
  reqId: number;
  startedPairing: number;
  promise: Promise<string | null>;
};

let nextInFlightId = 0;

const detailsCache = new Map<string, CachedCoordinatorDetails>();
const playbookCache = new Map<string, CachedCoordinatorPlaybook>();
const controlPanelCache = new Map<string, CachedControlPanel>();

/**
 * Monotonic local-mutation generation per coordinator key so an older in-flight read/prefetch
 * that started before a save can never overwrite newer saved data.
 */
const detailsMutationGen = new Map<string, number>();

/** Active in-flight reads keyed by target to deduplicate prefetch + explicit taps. */
const inFlightDetailsLight = new Map<string, InFlightEntry<CachedCoordinatorDetails | null>>();
const inFlightDetailsFull = new Map<string, InFlightEntry<CachedCoordinatorDetails | null>>();
const inFlightPlaybooks = new Map<string, PlaybookInFlightEntry>();

export function coordinatorCacheKey(machineId: string, projectId: string, sessionId: string): string {
  return `${machineId}\0${projectId}\0${sessionId}`;
}

export function playbookCacheKey(machineId: string, projectId: string): string {
  return `${machineId}\0${projectId}`;
}

function keyMatchesMachine(key: string, machineId: string): boolean {
  return key.startsWith(`${machineId}\0`);
}

function clearMachineCoordinatorCache(machineId: string): void {
  for (const key of Array.from(detailsCache.keys())) {
    if (keyMatchesMachine(key, machineId)) detailsCache.delete(key);
  }
  for (const key of Array.from(playbookCache.keys())) {
    if (keyMatchesMachine(key, machineId)) playbookCache.delete(key);
  }
  for (const key of Array.from(controlPanelCache.keys())) {
    if (keyMatchesMachine(key, machineId)) controlPanelCache.delete(key);
  }
  for (const key of Array.from(detailsMutationGen.keys())) {
    if (keyMatchesMachine(key, machineId)) detailsMutationGen.delete(key);
  }
  for (const key of Array.from(inFlightDetailsLight.keys())) {
    if (keyMatchesMachine(key, machineId)) inFlightDetailsLight.delete(key);
  }
  for (const key of Array.from(inFlightDetailsFull.keys())) {
    if (keyMatchesMachine(key, machineId)) inFlightDetailsFull.delete(key);
  }
  for (const key of Array.from(inFlightPlaybooks.keys())) {
    if (keyMatchesMachine(key, machineId)) inFlightPlaybooks.delete(key);
  }
}

onPairingChanged((machineId) => {
  clearMachineCoordinatorCache(machineId);
});

export function getDetailsMutationGen(machineId: string, projectId: string, sessionId: string): number {
  return detailsMutationGen.get(coordinatorCacheKey(machineId, projectId, sessionId)) ?? 0;
}

function getDetailsMutationGenByKey(key: string): number {
  return detailsMutationGen.get(key) ?? 0;
}

function bumpDetailsMutationGenByKey(key: string): number {
  const next = getDetailsMutationGenByKey(key) + 1;
  detailsMutationGen.set(key, next);
  return next;
}

function pruneDetailsMutationGenIfUnused(key: string): void {
  if (
    !detailsCache.has(key) &&
    !controlPanelCache.has(key) &&
    !inFlightDetailsLight.has(key) &&
    !inFlightDetailsFull.has(key)
  ) {
    detailsMutationGen.delete(key);
  }
}

function evictOldestIfNeeded<T extends { fetchedAt: number }>(
  map: Map<string, T>,
  key: string,
  maxSize: number,
): string | null {
  if (map.has(key) || map.size < maxSize) return null;
  let oldestKey: string | null = null;
  let oldestAt = Infinity;
  for (const [candidateKey, candidate] of map.entries()) {
    if (candidate.fetchedAt < oldestAt) {
      oldestAt = candidate.fetchedAt;
      oldestKey = candidateKey;
    }
  }
  if (oldestKey !== null) map.delete(oldestKey);
  return oldestKey;
}

export function parseStandingRules(raw: unknown): StandingRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const obj = entry as Record<string, unknown>;
    const body = typeof obj.text === 'string' ? obj.text.trim() : '';
    if (body.length === 0) return [];
    return [
      {
        id: typeof obj.id === 'string' ? obj.id : '',
        when: normalizeTrigger(obj.when),
        text: body,
        confirmed: obj.confirmed !== false,
        confirmTag: typeof obj.confirmTag === 'string' ? obj.confirmTag : undefined,
      },
    ];
  });
}

/** The `coordinator` object of `/api/readCoordinator` or `ghostex coordinator status --json`. */
export function parseCoordinatorDetails(json: unknown): CoordinatorDetails {
  const root = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
  const coordinator =
    typeof root.coordinator === 'object' && root.coordinator !== null
      ? (root.coordinator as Record<string, unknown>)
      : {};
  const text = (key: string): string => (typeof coordinator[key] === 'string' ? (coordinator[key] as string) : '');
  const memory = Array.isArray(coordinator.memory) ? coordinator.memory : [];
  const hasStandingRules = Array.isArray(coordinator.standingRules);
  const standingRules = hasStandingRules ? parseStandingRules(coordinator.standingRules) : [];
  return {
    title: text('title'),
    goal: text('goal'),
    instructions: text('instructions'),
    notes: memory.flatMap((note) => {
      const value = typeof note === 'object' && note !== null ? (note as Record<string, unknown>).text : undefined;
      return typeof value === 'string' ? [value] : [];
    }),
    standingRules,
    hasStandingRules,
  };
}

function storeDetails(key: string, parsed: CoordinatorDetails, standingRulesKnown: boolean): CachedCoordinatorDetails {
  const existing = detailsCache.get(key);
  // A fast `detailsOnly: true` response omits `standingRules`; preserve any previously loaded
  // standing rules so opening Goal & Instructions never wipes Memory's cached standing rules.
  const entry: CachedCoordinatorDetails =
    !standingRulesKnown && existing?.standingRulesKnown === true
      ? {
          ...parsed,
          title: parsed.title.trim().length > 0 ? parsed.title : existing.title,
          standingRules: existing.standingRules,
          hasStandingRules: existing.hasStandingRules,
          standingRulesKnown: true,
          fetchedAt: Date.now(),
        }
      : {
          ...parsed,
          title: parsed.title.trim().length > 0 ? parsed.title : (existing?.title ?? ''),
          standingRulesKnown,
          fetchedAt: Date.now(),
        };
  const evicted = evictOldestIfNeeded(detailsCache, key, MAX_CACHED_COORDINATORS);
  detailsCache.set(key, entry);
  if (evicted !== null) pruneDetailsMutationGenIfUnused(evicted);
  return entry;
}

function storePlaybook(key: string, guide: string): CachedCoordinatorPlaybook {
  const entry: CachedCoordinatorPlaybook = { guide, fetchedAt: Date.now() };
  evictOldestIfNeeded(playbookCache, key, MAX_CACHED_PLAYBOOKS);
  playbookCache.set(key, entry);
  return entry;
}

function storeControlPanel(key: string, data: ControlPanelPageLike): void {
  const evicted = evictOldestIfNeeded(controlPanelCache, key, MAX_CACHED_CONTROL_PANELS);
  controlPanelCache.set(key, { data, fetchedAt: Date.now() });
  if (evicted !== null) pruneDetailsMutationGenIfUnused(evicted);
}

export function getCachedCoordinatorDetails(
  machineId: string,
  projectId: string,
  sessionId: string,
): CachedCoordinatorDetails | null {
  return detailsCache.get(coordinatorCacheKey(machineId, projectId, sessionId)) ?? null;
}

export function getCachedCoordinatorPlaybook(machineId: string, projectId: string): CachedCoordinatorPlaybook | null {
  return playbookCache.get(playbookCacheKey(machineId, projectId)) ?? null;
}

export function getCachedControlPanel<T extends ControlPanelPageLike>(
  machineId: string,
  projectId: string,
  sessionId: string,
): T | null {
  const entry = controlPanelCache.get(coordinatorCacheKey(machineId, projectId, sessionId));
  return entry !== undefined ? (entry.data as T) : null;
}

/**
 * Updates cached coordinator details after a confirmed save and keeps any cached Control Panel
 * snapshot for the same coordinator in sync (clearing `revision`/`stamp` so Control Panel waits
 * for a fresh server revision before allowing Apply changes).
 */
export function recordSavedCoordinatorDetails(
  machineId: string,
  projectId: string,
  sessionId: string,
  update: {
    title?: string;
    goal?: string;
    instructions?: string;
    notes?: string[];
    standingRules?: StandingRule[];
  },
): void {
  const key = coordinatorCacheKey(machineId, projectId, sessionId);
  bumpDetailsMutationGenByKey(key);
  const now = Date.now();
  const existing = detailsCache.get(key);
  if (existing !== undefined) {
    const nextTitle =
      update.title !== undefined && update.title.trim().length > 0 ? update.title : existing.title;
    detailsCache.set(key, {
      ...existing,
      title: nextTitle,
      goal: update.goal !== undefined ? update.goal : existing.goal,
      instructions: update.instructions !== undefined ? update.instructions : existing.instructions,
      notes: update.notes !== undefined ? update.notes : existing.notes,
      standingRules: update.standingRules !== undefined ? update.standingRules : existing.standingRules,
      hasStandingRules: update.standingRules !== undefined ? true : existing.hasStandingRules,
      standingRulesKnown: update.standingRules !== undefined ? true : existing.standingRulesKnown,
      fetchedAt: now,
    });
  }
  const panel = controlPanelCache.get(key);
  if (panel !== undefined) {
    const nextDraft: ControlPanelDraftLike = {
      ...panel.data.draft,
      ...(update.goal !== undefined ? { goal: update.goal } : {}),
      ...(update.instructions !== undefined ? { instructions: update.instructions } : {}),
      ...(update.notes !== undefined ? { memory: [...update.notes] } : {}),
      ...(update.standingRules !== undefined ? { standingRules: [...update.standingRules] } : {}),
    };
    controlPanelCache.set(key, {
      data: {
        ...panel.data,
        draft: nextDraft,
        // Clear revision/stamp so the next Control Panel open refreshes them before saving.
        revision: '',
        stamp: undefined,
      },
      fetchedAt: now,
    });
  }
}

/**
 * Updates cached Control Panel snapshot and cross-syncs goal/instructions/memory/standingRules
 * into the Details cache. Drops non-save snapshots whose read started before a newer local save
 * (`startedDetailsGen`). Passing `data = null` with `fromSave = true` invalidates both caches
 * (used when an older server saves without returning canonical `draft` + `revision`).
 */
export function recordControlPanelSnapshot(
  machineId: string,
  projectId: string,
  sessionId: string,
  data: ControlPanelPageLike | null,
  options: { fromSave: boolean; startedDetailsGen?: number; startedPairing?: number },
): void {
  if (options.startedPairing !== undefined && !samePairing(machineId, options.startedPairing)) return;
  const key = coordinatorCacheKey(machineId, projectId, sessionId);
  if (
    !options.fromSave &&
    options.startedDetailsGen !== undefined &&
    options.startedDetailsGen !== getDetailsMutationGenByKey(key)
  ) {
    return;
  }
  if (options.fromSave) {
    bumpDetailsMutationGenByKey(key);
    if (data === null) {
      controlPanelCache.delete(key);
      detailsCache.delete(key);
      return;
    }
  }
  if (data === null) return;

  const draft = data.draft;
  if (typeof draft === 'object' && draft !== null) {
    const hasGoal = typeof draft.goal === 'string';
    const hasInstructions = typeof draft.instructions === 'string';
    const hasNotes = Array.isArray(draft.memory);
    const notes = hasNotes ? draft.memory.filter((entry): entry is string => typeof entry === 'string') : [];
    const hasStandingRules = Array.isArray(draft.standingRules);
    const standingRules = hasStandingRules ? parseStandingRules(draft.standingRules) : [];
    const existing = detailsCache.get(key);
    if (existing !== undefined) {
      detailsCache.set(key, {
        ...existing,
        goal: hasGoal ? draft.goal : existing.goal,
        instructions: hasInstructions ? draft.instructions : existing.instructions,
        notes: hasNotes ? notes : existing.notes,
        standingRules: hasStandingRules ? standingRules : existing.standingRules,
        hasStandingRules: hasStandingRules ? true : existing.hasStandingRules,
        standingRulesKnown: hasStandingRules ? true : existing.standingRulesKnown,
        fetchedAt: options.fromSave ? Date.now() : existing.fetchedAt,
      });
    } else if (options.fromSave && hasGoal && hasInstructions && hasNotes) {
      const evicted = evictOldestIfNeeded(detailsCache, key, MAX_CACHED_COORDINATORS);
      detailsCache.set(key, {
        title: '',
        goal: draft.goal,
        instructions: draft.instructions,
        notes,
        standingRules,
        hasStandingRules,
        standingRulesKnown: hasStandingRules,
        fetchedAt: Date.now(),
      });
      if (evicted !== null) pruneDetailsMutationGenIfUnused(evicted);
    }
  }
  storeControlPanel(key, data);
}

/**
 * Strict, zero-I/O reachability check for background prefetches: only prefetch when the computer
 * already has a live, healthy warm socket link and live inventory (never dials offline computers,
 * never triggers reconnect storms, never wakes sleeping Cloud Boxes, never spends legacy SSH
 * command slots).
 */
export function isMachineReachableForPrefetch(machine: MachineConnectionTarget): boolean {
  if (isDemoMachine(machine)) return false;
  if (isCloudBoxMachineId(machine.id)) {
    const entry = cloudBoxEntryOfMachine(machine.id);
    if (entry === null || !isReachable(entry.box.state)) return false;
  }
  const link = chatMachineLink(machine);
  if (link.current() !== 'socket' || link.silentSince() !== null) return false;
  const inv = useInventoryStore.getState().inventoriesByMachineId[machine.id];
  if (inv === undefined || inv.summary === null || inv.fromCache || inv.lastError !== null) return false;
  return true;
}

function isUnsupportedEndpointError(error: ChatRpcError): boolean {
  if (error.code === 'unsupportedClient') return true;
  return /no gxserver endpoint|is not a gxserver|unknown endpoint/i.test(error.message);
}

function hasCoordinatorObject(result: unknown): boolean {
  if (typeof result !== 'object' || result === null) return false;
  const coordinator = (result as Record<string, unknown>).coordinator;
  return typeof coordinator === 'object' && coordinator !== null;
}

async function httpCoordinatorRpc(
  machine: MachineConnectionTarget,
  method: string,
  params: Record<string, unknown>,
  timeoutMs: number,
  options: { allowDial: boolean },
): Promise<{ kind: 'ok'; result: unknown } | { kind: 'fallBack' } | { kind: 'error'; error: ChatRpcError }> {
  const link = chatMachineLink(machine);
  if (!options.allowDial) {
    if (link.current() !== 'socket') return { kind: 'fallBack' };
    const sent = await link.passiveRequest(method, params, timeoutMs);
    if (sent.kind !== 'answered') return { kind: 'fallBack' };
    if (sent.answer.error !== null) {
      if (isUnsupportedEndpointError(sent.answer.error)) return { kind: 'fallBack' };
      return { kind: 'error', error: sent.answer.error };
    }
    return { kind: 'ok', result: sent.answer.result };
  }
  if (isCloudBoxMachineId(machine.id)) {
    const refused = await cloudBoxRequestGate(machine.id, method);
    if (refused !== null) return { kind: 'error', error: refused };
  }
  const route = await link.route();
  if (route !== 'socket') return { kind: 'fallBack' };
  const sent = await link.request(method, params, timeoutMs);
  if (sent.kind !== 'answered') return { kind: 'fallBack' };
  if (sent.answer.error !== null) {
    if (isUnsupportedEndpointError(sent.answer.error)) return { kind: 'fallBack' };
    return { kind: 'error', error: sent.answer.error };
  }
  return { kind: 'ok', result: sent.answer.result };
}

/**
 * Bounded, deduplicated, reachability-guarded background prefetch of Goal & Instructions and
 * Memory details when a coordinator's menu opens.
 */
export function prefetchCoordinatorDetails(
  machine: MachineConnectionTarget,
  target: CoordinatorDetailsTarget,
  options: { includeStandingRules?: boolean } = {},
): void {
  if (!isMachineReachableForPrefetch(machine)) return;
  const includeStandingRules = options.includeStandingRules === true;
  const key = coordinatorCacheKey(machine.id, target.projectId, target.sessionId);

  // Deduplicate against an already-running compatible read.
  if (inFlightDetailsFull.has(key)) return;
  if (!includeStandingRules && inFlightDetailsLight.has(key)) return;

  const totalInFlight = inFlightDetailsLight.size + inFlightDetailsFull.size;
  if (totalInFlight >= MAX_CONCURRENT_PREFETCHES) return;

  const existing = detailsCache.get(key);
  if (
    existing !== undefined &&
    Date.now() - existing.fetchedAt < DETAILS_PREFETCH_FRESH_WINDOW_MS &&
    (!includeStandingRules || existing.standingRulesKnown)
  ) {
    return;
  }

  const reqId = ++nextInFlightId;
  const startedGen = getDetailsMutationGenByKey(key);
  const startedPairing = pairingEpoch(machine.id);
  const inFlightMap = includeStandingRules ? inFlightDetailsFull : inFlightDetailsLight;
  const params: Record<string, unknown> = {
    projectId: target.projectId,
    sessionId: target.sessionId,
    ...(!includeStandingRules ? { detailsOnly: true } : {}),
  };

  const promise = (async (): Promise<CachedCoordinatorDetails | null> => {
    try {
      const outcome = await httpCoordinatorRpc(machine, 'readCoordinator', params, PREFETCH_TIMEOUT_MS, {
        allowDial: false,
      });
      if (outcome.kind !== 'ok' || !hasCoordinatorObject(outcome.result)) return null;
      if (!samePairing(machine.id, startedPairing)) return null;
      if (getDetailsMutationGenByKey(key) !== startedGen) return null;
      const parsed = parseCoordinatorDetails(outcome.result);
      const standingRulesKnown = parsed.hasStandingRules || includeStandingRules;
      return storeDetails(key, parsed, standingRulesKnown);
    } catch {
      return null;
    } finally {
      if (inFlightMap.get(key)?.reqId === reqId) {
        inFlightMap.delete(key);
      }
    }
  })();

  inFlightMap.set(key, { reqId, startedGen, startedPairing, promise });
}

/**
 * Bounded, deduplicated, reachability-guarded background prefetch of View Playbook when a
 * coordinator's submenu opens.
 */
export function prefetchCoordinatorPlaybook(machine: MachineConnectionTarget, projectId: string): void {
  if (!isMachineReachableForPrefetch(machine)) return;
  const key = playbookCacheKey(machine.id, projectId);
  if (inFlightPlaybooks.has(key)) return;
  if (inFlightPlaybooks.size >= MAX_CONCURRENT_PREFETCHES) return;

  const existing = playbookCache.get(key);
  if (existing !== undefined && Date.now() - existing.fetchedAt < PLAYBOOK_PREFETCH_FRESH_WINDOW_MS) {
    return;
  }

  const reqId = ++nextInFlightId;
  const startedPairing = pairingEpoch(machine.id);
  const promise = (async (): Promise<string | null> => {
    try {
      const outcome = await httpCoordinatorRpc(
        machine,
        'readCoordinatorGuide',
        { projectId },
        PREFETCH_TIMEOUT_MS,
        { allowDial: false },
      );
      if (outcome.kind !== 'ok') return null;
      const guide =
        typeof outcome.result === 'object' &&
        outcome.result !== null &&
        typeof (outcome.result as Record<string, unknown>).guide === 'string'
          ? ((outcome.result as Record<string, unknown>).guide as string).trim()
          : null;
      if (guide === null) return null;
      if (!samePairing(machine.id, startedPairing)) return null;
      return storePlaybook(key, guide).guide;
    } catch {
      return null;
    } finally {
      if (inFlightPlaybooks.get(key)?.reqId === reqId) {
        inFlightPlaybooks.delete(key);
      }
    }
  })();

  inFlightPlaybooks.set(key, { reqId, startedPairing, promise });
}

/**
 * Explicit read of coordinator details for an open Goal & Instructions or Memory sheet.
 * - Joins any compatible in-flight prefetch on the happy path to avoid duplicate RPCs.
 * - Uses direct HTTP `/api/readCoordinator` (`detailsOnly: true` for Goal, full view for Memory
 *   so standing rules stay intact), falling back cleanly to `ghostex coordinator status --json`
 *   on older computers or SSH-only routes.
 * - Restarts automatically if a concurrent local save advanced `detailsMutationGen` mid-flight so
 *   an open sheet is never left unsynchronized with Save disabled.
 */
export async function fetchCoordinatorDetails(
  machine: MachineConnectionTarget,
  target: CoordinatorDetailsTarget,
  options: { includeStandingRules: boolean },
  restartDepth = 0,
): Promise<CachedCoordinatorDetails> {
  const key = coordinatorCacheKey(machine.id, target.projectId, target.sessionId);
  const startedGen = getDetailsMutationGenByKey(key);
  const startedPairing = pairingEpoch(machine.id);

  // Join a compatible in-flight read started under the same generation and pairing.
  const compatible =
    inFlightDetailsFull.get(key) ?? (!options.includeStandingRules ? inFlightDetailsLight.get(key) : undefined);
  if (
    compatible !== undefined &&
    compatible.startedGen === startedGen &&
    compatible.startedPairing === startedPairing
  ) {
    const joined = await compatible.promise;
    if (
      joined !== null &&
      samePairing(machine.id, startedPairing) &&
      getDetailsMutationGenByKey(key) === startedGen &&
      (!options.includeStandingRules || joined.standingRulesKnown)
    ) {
      return joined;
    }
    if (
      samePairing(machine.id, startedPairing) &&
      getDetailsMutationGenByKey(key) !== startedGen &&
      restartDepth < MAX_STALE_READ_RESTARTS
    ) {
      return fetchCoordinatorDetails(machine, target, options, restartDepth + 1);
    }
  }

  const reqId = ++nextInFlightId;
  const inFlightMap = options.includeStandingRules ? inFlightDetailsFull : inFlightDetailsLight;
  const params: Record<string, unknown> = {
    projectId: target.projectId,
    sessionId: target.sessionId,
    ...(!options.includeStandingRules ? { detailsOnly: true } : {}),
  };

  let rawError: Error | null = null;
  const promise = (async (): Promise<CachedCoordinatorDetails | null> => {
    try {
      const outcome = await httpCoordinatorRpc(machine, 'readCoordinator', params, EXPLICIT_RPC_TIMEOUT_MS, {
        allowDial: true,
      });
      let json: unknown = null;
      let usedDetailsOnly = !options.includeStandingRules;
      if (outcome.kind === 'ok' && hasCoordinatorObject(outcome.result)) {
        json = outcome.result;
      } else if (outcome.kind === 'error') {
        throw new Error(outcome.error.message);
      } else {
        if (isCloudBoxMachineId(machine.id)) {
          throw new Error("Couldn't reach the cloud box; try again in a moment.");
        }
        const cli = await runGhostexCli(machine, coordinatorStatusCommand(target.globalRef));
        json = cli.json;
        usedDetailsOnly = false;
      }
      if (!samePairing(machine.id, startedPairing)) {
        throw new Error('This computer was re-paired. Open this sheet again.');
      }
      if (getDetailsMutationGenByKey(key) !== startedGen) {
        return null;
      }
      const parsed = parseCoordinatorDetails(json);
      const standingRulesKnown = parsed.hasStandingRules || !usedDetailsOnly;
      return storeDetails(key, parsed, standingRulesKnown);
    } catch (error) {
      rawError = error instanceof Error ? error : new Error(String(error));
      return null;
    } finally {
      if (inFlightMap.get(key)?.reqId === reqId) {
        inFlightMap.delete(key);
      }
    }
  })();

  inFlightMap.set(key, { reqId, startedGen, startedPairing, promise });
  const result = await promise;
  if (result !== null) return result;
  if (rawError !== null) throw rawError;
  // A local save bumped `detailsMutationGen` mid-flight: restart so the open sheet syncs cleanly.
  if (samePairing(machine.id, startedPairing) && restartDepth < MAX_STALE_READ_RESTARTS) {
    return fetchCoordinatorDetails(machine, target, options, restartDepth + 1);
  }
  const latestCached = detailsCache.get(key);
  if (latestCached !== undefined) return latestCached;
  throw new Error("Couldn't read coordinator details. Try again.");
}

/**
 * Explicit read of the coordinator playbook for View Playbook.
 * - Joins any compatible in-flight prefetch on the happy path.
 * - Uses direct HTTP `/api/readCoordinatorGuide`, falling back cleanly to
 *   `ghostex coordinator guide --project-id` on older computers or SSH-only routes.
 */
export async function fetchCoordinatorPlaybook(
  machine: MachineConnectionTarget,
  projectId: string,
): Promise<string> {
  const key = playbookCacheKey(machine.id, projectId);
  const startedPairing = pairingEpoch(machine.id);

  const existing = inFlightPlaybooks.get(key);
  if (existing !== undefined && existing.startedPairing === startedPairing) {
    const joined = await existing.promise;
    if (joined !== null && samePairing(machine.id, startedPairing)) {
      return joined;
    }
  }

  const reqId = ++nextInFlightId;
  let rawError: Error | null = null;
  const promise = (async (): Promise<string | null> => {
    try {
      const outcome = await httpCoordinatorRpc(
        machine,
        'readCoordinatorGuide',
        { projectId },
        EXPLICIT_RPC_TIMEOUT_MS,
        { allowDial: true },
      );
      let guide: string | null = null;
      if (outcome.kind === 'ok') {
        if (
          typeof outcome.result === 'object' &&
          outcome.result !== null &&
          typeof (outcome.result as Record<string, unknown>).guide === 'string'
        ) {
          guide = ((outcome.result as Record<string, unknown>).guide as string).trim();
        }
      } else if (outcome.kind === 'error') {
        throw new Error(outcome.error.message);
      }
      if (guide === null) {
        if (isCloudBoxMachineId(machine.id)) {
          throw new Error("Couldn't reach the cloud box; try again in a moment.");
        }
        const { stdout } = await runGhostexCli(machine, coordinatorGuideCommand(projectId));
        guide = stdout.trim();
      }
      if (!samePairing(machine.id, startedPairing)) {
        throw new Error('This computer was re-paired. Open this sheet again.');
      }
      return storePlaybook(key, guide).guide;
    } catch (error) {
      rawError = error instanceof Error ? error : new Error(String(error));
      return null;
    } finally {
      if (inFlightPlaybooks.get(key)?.reqId === reqId) {
        inFlightPlaybooks.delete(key);
      }
    }
  })();

  inFlightPlaybooks.set(key, { reqId, startedPairing, promise });
  const result = await promise;
  if (result !== null) return result;
  if (rawError !== null) throw rawError;
  throw new Error("Couldn't read the playbook. Try again.");
}

/**
 * Saves edited Goal & Instructions, Memory notes, and/or Standing Rules, using direct HTTP
 * `/api/updateCoordinator` when available (falling back to `ghostex coordinator edit` on older
 * computers or SSH-only routes) and `coordinatorControlPanel` (`op: 'ruleSave'`) for standing
 * rules, then synchronizes both the Details cache and any cached Control Panel snapshot.
 */
export async function saveCoordinatorDetailsRpc(
  machine: MachineConnectionTarget,
  target: CoordinatorDetailsTarget,
  edit: CoordinatorDetailsEdit,
): Promise<void> {
  const key = coordinatorCacheKey(machine.id, target.projectId, target.sessionId);
  const startedPairing = pairingEpoch(machine.id);
  bumpDetailsMutationGenByKey(key);

  const hasCoordinatorFields =
    edit.goal !== undefined || edit.instructions !== undefined || edit.notes !== undefined;
  if (hasCoordinatorFields) {
    const params: Record<string, unknown> = {
      projectId: target.projectId,
      sessionId: target.sessionId,
      ...(edit.goal !== undefined ? { goal: edit.goal } : {}),
      ...(edit.instructions !== undefined ? { instructions: edit.instructions } : {}),
      ...(edit.notes !== undefined ? { memory: edit.notes } : {}),
    };
    const outcome = await httpCoordinatorRpc(machine, 'updateCoordinator', params, EXPLICIT_RPC_TIMEOUT_MS, {
      allowDial: true,
    });
    if (outcome.kind === 'error') {
      throw new Error(outcome.error.message);
    }
    if (outcome.kind === 'fallBack') {
      if (isCloudBoxMachineId(machine.id)) {
        throw new Error("Couldn't reach the cloud box; try again in a moment.");
      }
      await runGhostexCli(machine, coordinatorEditCommand(target.globalRef, edit));
    }
    if (samePairing(machine.id, startedPairing)) {
      recordSavedCoordinatorDetails(machine.id, target.projectId, target.sessionId, {
        title: target.title,
        goal: edit.goal,
        instructions: edit.instructions,
        notes: edit.notes,
      });
    }
  }

  if (edit.standingRules !== undefined) {
    if (!samePairing(machine.id, startedPairing)) {
      throw new Error('This computer was re-paired. Open this sheet again.');
    }
    const answer = await sessionChatRpc(
      machine,
      'coordinatorControlPanel',
      {
        projectId: target.projectId,
        sessionId: target.sessionId,
        op: 'ruleSave',
        rules: edit.standingRules,
      },
      15_000,
    );
    if (answer.error !== null) {
      throw new Error(answer.error.message);
    }
    const resultObj =
      typeof answer.result === 'object' && answer.result !== null
        ? (answer.result as Record<string, unknown>)
        : null;
    const savedRules =
      resultObj !== null && Array.isArray(resultObj.rules)
        ? parseStandingRules(resultObj.rules)
        : edit.standingRules;
    if (samePairing(machine.id, startedPairing)) {
      recordSavedCoordinatorDetails(machine.id, target.projectId, target.sessionId, {
        title: target.title,
        standingRules: savedRules,
      });
    }
  }
}
