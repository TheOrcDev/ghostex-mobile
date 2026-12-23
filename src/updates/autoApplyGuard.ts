/**
 * Pure safety gates and strict async orchestration for automatic over-the-air updates.
 *
 * Kept free of React Native / Expo runtime imports so every guard, timeout, flush failure, and
 * edit-during-await race is directly unit-testable under `bun test`.
 *
 * Rules enforced for automatic reload (never relaxed):
 * 1. Never auto-reload while ANY unsent text exists anywhere (chat composer drafts, inline forms,
 *    question cards, terminal drafts, or pending reply draft saves).
 * 2. Never treat a save timeout or failed draft/snapshot write as success: defer the reload.
 * 3. Re-check both the live block reason and a monotonic edit counter after EVERY `await`, with
 *    zero awaits between the final synchronous gate and `reload()`.
 */

export type ComposerGuardSnapshot = {
  text: string;
  ready: boolean;
  pendingSend: boolean;
  heldSend: unknown;
  failedPictures: readonly unknown[];
  uploadTokens: Readonly<Record<string, unknown>>;
};

export type DocumentGuardSnapshot = {
  working?: unknown;
  transcriptWorking?: unknown;
  sessionWorking?: unknown;
  status?: unknown;
  draftKeptOnDevice?: unknown;
  availableAgents?: unknown;
  resourceModal?: unknown;
  prompt?: unknown;
  questionCard?: unknown;
  questionForms?: unknown;
};

export type ChatHostGuardSnapshot = {
  composer: ComposerGuardSnapshot;
  document: DocumentGuardSnapshot | null;
};

export type SaveOutcome =
  | { ok: true }
  | { ok: false; reason: 'timeout' }
  | { ok: false; reason: 'error'; message: string };

export type AutoApplyResult =
  | { applied: true }
  | { applied: false; reason: string };

export type AutoApplyDeps = {
  /** Synchronous safety check: returns null only when it is completely safe to reload right now. */
  blockReason: () => string | null;
  /** Monotonic counter bumped on any user draft/form/terminal edit or overlay open. */
  editVersion: () => number;
  /** Reads the circuit-breaker update id last attempted by auto-apply. */
  readLastAutoAppliedId: () => Promise<string | null>;
  /** Saves restore snapshot (and flushes any pending state) with strict error & timeout reporting. */
  saveSnapshot: () => Promise<SaveOutcome>;
  /** Clears a restore snapshot written right before a late edit cancelled auto-apply. */
  clearSnapshot: () => Promise<void>;
  /** Persists the circuit-breaker update id right before reloading; returns false on failure. */
  markAutoAppliedId: (updateId: string) => Promise<boolean>;
  /** Rolls back the circuit-breaker id if a final edit cancelled reload right before `reload()`. */
  clearLastAutoAppliedId: (updateId: string) => Promise<void>;
  /** Performs the actual `Updates.reloadAsync(...)` call (must contain no pre-save awaits). */
  reload: () => Promise<void>;
};

let editGeneration = 0;

/** Active surfaces (open Live page sheets, bottom sheets, Remote Screen, Snapshot, form modals) that block auto-reload. */
const autoReloadHolds = new Map<string, string>();

/** Bumps the global edit counter whenever user input or an overlay changes. */
export function noteAutoReloadEdit(): void {
  editGeneration += 1;
}

/** Blocks automatic OTA reload until the returned release function is called. */
export function holdAutoReload(token: string, reason: string): () => void {
  noteAutoReloadEdit();
  autoReloadHolds.set(token, reason);
  return () => {
    autoReloadHolds.delete(token);
  };
}

/** Returns the first active auto-reload hold reason, or `null` when no surface holds a lock. */
export function activeAutoReloadHoldReason(): string | null {
  if (autoReloadHolds.size === 0) return null;
  const first = autoReloadHolds.values().next().value;
  return first ?? 'open-overlay';
}

/** Current monotonic edit generation; compared before and after every await during auto-apply. */
export function autoReloadEditVersion(): number {
  return editGeneration;
}

function hasDirtyQuestionDrafts(drafts: unknown): boolean {
  if (!Array.isArray(drafts)) return false;
  for (const item of drafts) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as { other?: unknown; indices?: unknown };
    if (typeof record.other === 'string' && record.other.length > 0) return true;
    if (Array.isArray(record.indices) && record.indices.length > 0) return true;
  }
  return false;
}

/**
 * Pure check for whether any open chat host should block automatic OTA reload.
 * Blocks on ANY unsent composer text (`composer.text.length > 0`), in-flight sends/uploads,
 * failed pictures, streaming/working turns, secret drafts, open modals/prompts, and any dirty
 * inline form or question card.
 */
export function chatHostsBlockReason(hosts: Iterable<ChatHostGuardSnapshot>): string | null {
  for (const state of hosts) {
    const { composer, document: doc } = state;
    if (composer.pendingSend || composer.heldSend !== null) return 'pending-send';
    if (composer.text.length > 0) return 'chat-draft';
    if (composer.failedPictures.length > 0) return 'failed-picture';
    for (const token of Object.values(composer.uploadTokens)) {
      if (token === 'uploading') return 'uploading';
    }
    if (doc === null) continue;
    if (
      doc.working === true ||
      doc.transcriptWorking === true ||
      doc.sessionWorking === true ||
      doc.status === 'working' ||
      doc.status === 'starting'
    ) {
      return 'streaming';
    }
    if (doc.draftKeptOnDevice === true) return 'secret-draft';
    if (doc.resourceModal !== null && doc.resourceModal !== undefined) return 'resource-modal';
    if (doc.prompt !== null && doc.prompt !== undefined) return 'blocking-prompt';
    const card = doc.questionCard as { drafts?: unknown } | null | undefined;
    if (card !== null && card !== undefined && typeof card === 'object' && hasDirtyQuestionDrafts(card.drafts)) {
      return 'dirty-question-card';
    }
    if (doc.questionForms && typeof doc.questionForms === 'object') {
      for (const rawForm of Object.values(doc.questionForms as Record<string, unknown>)) {
        if (typeof rawForm !== 'object' || rawForm === null) continue;
        const form = rawForm as { state?: unknown; sendInFlight?: unknown; notes?: unknown; drafts?: unknown };
        if (form.state === 'sending' || form.sendInFlight === true) return 'sending-form';
        if (form.state === 'open') {
          if (typeof form.notes === 'string' && form.notes.length > 0) return 'dirty-form';
          if (hasDirtyQuestionDrafts(form.drafts)) return 'dirty-form';
        }
      }
    }
  }
  return null;
}

export type RemoteScreenAutoReloadGuardState = {
  /** Remote screen viewer is mounted / visible. */
  open: boolean;
  /** This phone currently holds control of the computer's screen. */
  hasControl: boolean;
  /** Notification snapshot viewer is mounted / visible (even over chat). */
  snapshotOpen: boolean;
  /** Phone-to-computer microphone is arming or streaming live audio. */
  micActive: boolean;
  /** Remote screen Freefall voice dictation is recording or transcribing. */
  freefallDictating: boolean;
};

/**
 * Pure check for whether Remote screen state must block automatic OTA reload after a background
 * break (never interrupts an open Remote screen, active control lease, snapshot viewer, mic, or
 * Freefall dictation).
 */
export function remoteScreenBlockReason(state: RemoteScreenAutoReloadGuardState): string | null {
  if (state.hasControl) return 'remote-screen-control';
  if (state.micActive) return 'remote-screen-mic';
  if (state.freefallDictating) return 'remote-screen-dictation';
  if (state.snapshotOpen) return 'remote-screen-snapshot';
  if (state.open) return 'remote-screen-open';
  return null;
}

/** Pure check for whether any terminal session holds an unsent text-editor draft. */
export function terminalDraftsBlockReason(draftsBySessionKey: Readonly<Record<string, string>>): string | null {
  for (const draft of Object.values(draftsBySessionKey)) {
    if (draft.length > 0) return 'terminal-draft';
  }
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' ? message : String(error);
}

/**
 * Awaits every flush promise and rejects if ANY flush failed (never swallows storage errors).
 * Uses `Promise.allSettled` so all flushes settle cleanly without unhandled rejections, then
 * throws the first rejection if one occurred.
 */
export async function flushAllStrictly(tasks: readonly Promise<void>[]): Promise<void> {
  if (tasks.length === 0) return;
  const settled = await Promise.allSettled(tasks);
  for (const result of settled) {
    if (result.status === 'rejected') {
      throw result.reason instanceof Error ? result.reason : new Error(errorMessage(result.reason));
    }
  }
}

/**
 * Runs `work()` with a strict deadline. Unlike a bare `Promise.race([work, delay])`, both a
 * timeout and a rejection return `{ ok: false, ... }` so callers defer automatic reload instead
 * of proceeding after an incomplete or failed save.
 */
export async function saveWithStrictTimeout(work: () => Promise<void>, timeoutMs: number): Promise<SaveOutcome> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<SaveOutcome>((resolve) => {
    timer = setTimeout(() => {
      timer = null;
      resolve({ ok: false, reason: 'timeout' });
    }, timeoutMs);
  });
  const attempt = Promise.resolve()
    .then(work)
    .then(
      (): SaveOutcome => ({ ok: true }),
      (error: unknown): SaveOutcome => ({ ok: false, reason: 'error', message: errorMessage(error) }),
    );
  try {
    return await Promise.race([attempt, timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function postAwaitBlockReason(deps: Pick<AutoApplyDeps, 'blockReason' | 'editVersion'>, startVersion: number): string | null {
  const blocked = deps.blockReason();
  if (blocked !== null) return blocked;
  if (deps.editVersion() !== startVersion) return 'edited-during-prepare';
  return null;
}

/**
 * Executes automatic OTA reload with strict failure deferral and post-await re-verification.
 * Re-checks `blockReason()` and `editVersion()` after EVERY `await`, leaving zero awaits between
 * the final check and `deps.reload()`.
 */
export async function runAutoApplyUpdate(updateId: string, deps: AutoApplyDeps): Promise<AutoApplyResult> {
  const initialBlock = deps.blockReason();
  if (initialBlock !== null) return { applied: false, reason: initialBlock };

  const startVersion = deps.editVersion();

  let lastApplied: string | null;
  try {
    lastApplied = await deps.readLastAutoAppliedId();
  } catch {
    return { applied: false, reason: 'read-state-failed' };
  }
  if (lastApplied === updateId) return { applied: false, reason: 'already-tried' };

  const afterRead = postAwaitBlockReason(deps, startVersion);
  if (afterRead !== null) return { applied: false, reason: afterRead };

  let saved: SaveOutcome;
  try {
    saved = await deps.saveSnapshot();
  } catch {
    return { applied: false, reason: 'save-error' };
  }
  if (!saved.ok) {
    return { applied: false, reason: saved.reason === 'timeout' ? 'save-timeout' : 'save-error' };
  }

  const afterSave = postAwaitBlockReason(deps, startVersion);
  if (afterSave !== null) {
    await deps.clearSnapshot().catch(() => undefined);
    return { applied: false, reason: afterSave };
  }

  let marked = false;
  try {
    marked = await deps.markAutoAppliedId(updateId);
  } catch {
    marked = false;
  }
  if (!marked) {
    await deps.clearSnapshot().catch(() => undefined);
    return { applied: false, reason: 'mark-failed' };
  }

  // Final synchronous gate immediately before reloadAsync(): zero awaits follow this check.
  const finalCheck = postAwaitBlockReason(deps, startVersion);
  if (finalCheck !== null) {
    await Promise.allSettled([
      deps.clearLastAutoAppliedId(updateId),
      deps.clearSnapshot(),
    ]);
    return { applied: false, reason: finalCheck };
  }

  await deps.reload();
  return { applied: true };
}
