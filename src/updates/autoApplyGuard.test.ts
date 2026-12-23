import {
  autoReloadEditVersion,
  chatHostsBlockReason,
  flushAllStrictly,
  noteAutoReloadEdit,
  remoteScreenBlockReason,
  runAutoApplyUpdate,
  saveWithStrictTimeout,
  terminalDraftsBlockReason,
  type AutoApplyDeps,
  type ChatHostGuardSnapshot,
  type SaveOutcome,
} from './autoApplyGuard';

declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  rejects: { toThrow(expected?: string | RegExp): Promise<void> };
};

function idleHost(overrides: Partial<ChatHostGuardSnapshot> = {}): ChatHostGuardSnapshot {
  return {
    composer: {
      text: '',
      ready: true,
      pendingSend: false,
      heldSend: null,
      failedPictures: [],
      uploadTokens: {},
    },
    document: {
      working: false,
      transcriptWorking: false,
      sessionWorking: false,
      status: 'ready',
      draftKeptOnDevice: false,
      resourceModal: null,
      prompt: null,
      questionCard: null,
      questionForms: {},
    },
    ...overrides,
  };
}

function makeDeps(overrides: Partial<AutoApplyDeps> = {}) {
  const calls: string[] = [];
  let version = 1;
  const deps: AutoApplyDeps = {
    blockReason: () => null,
    editVersion: () => version,
    readLastAutoAppliedId: async () => {
      calls.push('readLast');
      return null;
    },
    saveSnapshot: async (): Promise<SaveOutcome> => {
      calls.push('saveSnapshot');
      return { ok: true };
    },
    clearSnapshot: async () => {
      calls.push('clearSnapshot');
    },
    markAutoAppliedId: async (id) => {
      calls.push(`mark:${id}`);
      return true;
    },
    clearLastAutoAppliedId: async (id) => {
      calls.push(`clearMark:${id}`);
    },
    reload: async () => {
      calls.push('reload');
    },
    ...overrides,
  };
  return {
    deps,
    calls,
    bumpVersion: () => {
      version += 1;
    },
  };
}

// ---- 1. Save timeout and error deferral -----------------------------------------------------------

test('saveWithStrictTimeout returns timeout instead of success when storage hangs', async () => {
  const never = () => new Promise<void>(() => undefined);
  const result = await saveWithStrictTimeout(never, 20);
  expect(result).toEqual({ ok: false, reason: 'timeout' });
});

test('saveWithStrictTimeout returns error when storage rejects', async () => {
  const result = await saveWithStrictTimeout(async () => {
    throw new Error('SQLITE_FULL');
  }, 500);
  expect(result).toEqual({ ok: false, reason: 'error', message: 'SQLITE_FULL' });
});

test('flushAllStrictly rejects if any draft flush fails instead of swallowing via Promise.allSettled', async () => {
  const ok = Promise.resolve();
  const fail = Promise.reject(new Error('disk full'));
  await expect(flushAllStrictly([ok, fail])).rejects.toThrow('disk full');
});

test('automatic reload defers on save timeout and never calls reload', async () => {
  const { deps, calls } = makeDeps({
    saveSnapshot: async () => {
      calls.push('saveSnapshot');
      return saveWithStrictTimeout(() => new Promise<void>(() => undefined), 15);
    },
  });
  const outcome = await runAutoApplyUpdate('upd-timeout', deps);
  expect(outcome).toEqual({ applied: false, reason: 'save-timeout' });
  expect(calls).toEqual(['readLast', 'saveSnapshot']);
});

test('automatic reload defers on draft flush or snapshot write error and never calls reload', async () => {
  const { deps, calls } = makeDeps({
    saveSnapshot: async () => {
      calls.push('saveSnapshot');
      return saveWithStrictTimeout(
        () => flushAllStrictly([Promise.resolve(), Promise.reject(new Error('write refused'))]),
        500,
      );
    },
  });
  const outcome = await runAutoApplyUpdate('upd-error', deps);
  expect(outcome).toEqual({ applied: false, reason: 'save-error' });
  expect(calls).toEqual(['readLast', 'saveSnapshot']);
});

test('automatic reload defers if circuit-breaker mark write fails and cleans up snapshot', async () => {
  const { deps, calls } = makeDeps({
    markAutoAppliedId: async () => {
      calls.push('mark-fail');
      return false;
    },
  });
  const outcome = await runAutoApplyUpdate('upd-mark-fail', deps);
  expect(outcome).toEqual({ applied: false, reason: 'mark-failed' });
  expect(calls).toEqual(['readLast', 'saveSnapshot', 'mark-fail', 'clearSnapshot']);
});

// ---- 2. Re-checking for edits after EVERY await ---------------------------------------------------

test('re-checks after readLastAutoAppliedId await and defers if user starts typing', async () => {
  let draft = '';
  const { deps, calls } = makeDeps({
    blockReason: () => (draft.length > 0 ? 'chat-draft' : null),
    readLastAutoAppliedId: async () => {
      calls.push('readLast');
      draft = 'hi';
      return null;
    },
  });
  const outcome = await runAutoApplyUpdate('upd-edit-1', deps);
  expect(outcome).toEqual({ applied: false, reason: 'chat-draft' });
  expect(calls).toEqual(['readLast']);
});

test('re-checks after saveSnapshot await and defers + clears snapshot if user starts typing', async () => {
  let draft = '';
  const { deps, calls } = makeDeps({
    blockReason: () => (draft.length > 0 ? 'chat-draft' : null),
    saveSnapshot: async () => {
      calls.push('saveSnapshot');
      draft = 'typed during save';
      return { ok: true };
    },
  });
  const outcome = await runAutoApplyUpdate('upd-edit-2', deps);
  expect(outcome).toEqual({ applied: false, reason: 'chat-draft' });
  expect(calls).toEqual(['readLast', 'saveSnapshot', 'clearSnapshot']);
});

test('re-checks after markAutoAppliedId await and rolls back mark + snapshot before reload', async () => {
  let draft = '';
  const { deps, calls } = makeDeps({
    blockReason: () => (draft.length > 0 ? 'chat-draft' : null),
    markAutoAppliedId: async (id) => {
      calls.push(`mark:${id}`);
      draft = 'typed right before reload';
      return true;
    },
  });
  const outcome = await runAutoApplyUpdate('upd-edit-3', deps);
  expect(outcome).toEqual({ applied: false, reason: 'chat-draft' });
  expect(calls).toEqual(['readLast', 'saveSnapshot', 'mark:upd-edit-3', 'clearMark:upd-edit-3', 'clearSnapshot']);
});

test('defers when editVersion changes during an await even if text was cleared again', async () => {
  const { deps, calls, bumpVersion } = makeDeps({
    saveSnapshot: async () => {
      calls.push('saveSnapshot');
      bumpVersion();
      return { ok: true };
    },
  });
  const outcome = await runAutoApplyUpdate('upd-transient-edit', deps);
  expect(outcome).toEqual({ applied: false, reason: 'edited-during-prepare' });
  expect(calls).toEqual(['readLast', 'saveSnapshot', 'clearSnapshot']);
});

// ---- 3. Never auto-reloads while ANY unsent text exists -------------------------------------------

test('never auto-reloads while any unsent chat composer text exists (even whitespace or booting)', async () => {
  const readyDraft = idleHost();
  readyDraft.composer.text = 'unsent chat message';
  expect(chatHostsBlockReason([readyDraft])).toBe('chat-draft');

  const bootingDraft = idleHost();
  bootingDraft.composer.ready = false;
  bootingDraft.composer.text = ' ';
  expect(chatHostsBlockReason([bootingDraft])).toBe('chat-draft');

  const { deps, calls } = makeDeps({
    blockReason: () => chatHostsBlockReason([readyDraft]),
  });
  const outcome = await runAutoApplyUpdate('upd-chat-draft', deps);
  expect(outcome).toEqual({ applied: false, reason: 'chat-draft' });
  expect(calls).toEqual([]);
});

test('never auto-reloads while an inline form or question card has typed answers or picks', () => {
  const dirtyFormNotes = idleHost({
    document: {
      questionForms: {
        f1: { state: 'open', notes: 'unsent note', drafts: [] },
      },
    },
  });
  expect(chatHostsBlockReason([dirtyFormNotes])).toBe('dirty-form');

  const dirtyFormPick = idleHost({
    document: {
      questionForms: {
        f1: { state: 'open', notes: '', drafts: [{ indices: [0], other: '' }] },
      },
    },
  });
  expect(chatHostsBlockReason([dirtyFormPick])).toBe('dirty-form');

  const dirtyQuestionCard = idleHost({
    document: {
      questionCard: { drafts: [{ indices: [], other: 'custom answer' }] },
    },
  });
  expect(chatHostsBlockReason([dirtyQuestionCard])).toBe('dirty-question-card');
});

test('never auto-reloads while any terminal text-editor draft exists', async () => {
  expect(terminalDraftsBlockReason({})).toBe(null);
  expect(terminalDraftsBlockReason({ 'm1:s1': '' })).toBe(null);
  expect(terminalDraftsBlockReason({ 'm1:s1': 'echo hello' })).toBe('terminal-draft');
  expect(terminalDraftsBlockReason({ 'm1:s1': ' ' })).toBe('terminal-draft');

  const { deps, calls } = makeDeps({
    blockReason: () => terminalDraftsBlockReason({ 'm1:s1': 'git status' }),
  });
  const outcome = await runAutoApplyUpdate('upd-term-draft', deps);
  expect(outcome).toEqual({ applied: false, reason: 'terminal-draft' });
  expect(calls).toEqual([]);
});

test('never auto-reloads while a chat is streaming or working', () => {
  const streaming = idleHost({ document: { working: true, status: 'working' } });
  expect(chatHostsBlockReason([streaming])).toBe('streaming');

  const transcriptWorking = idleHost({ document: { transcriptWorking: true, status: 'ready' } });
  expect(chatHostsBlockReason([transcriptWorking])).toBe('streaming');
});

// ---- 4. Clean idle path + circuit breaker + edit version counter ----------------------------------

test('applies silently and calls reload only when completely idle and all saves succeed', async () => {
  const cleanHost = idleHost();
  expect(chatHostsBlockReason([cleanHost])).toBe(null);
  const { deps, calls } = makeDeps({
    blockReason: () => chatHostsBlockReason([cleanHost]),
  });
  const outcome = await runAutoApplyUpdate('upd-clean', deps);
  expect(outcome).toEqual({ applied: true });
  expect(calls).toEqual(['readLast', 'saveSnapshot', 'mark:upd-clean', 'reload']);
});

test('skips update already tried once by circuit breaker', async () => {
  const { deps, calls } = makeDeps({
    readLastAutoAppliedId: async () => {
      calls.push('readLast');
      return 'upd-loop';
    },
  });
  const outcome = await runAutoApplyUpdate('upd-loop', deps);
  expect(outcome).toEqual({ applied: false, reason: 'already-tried' });
  expect(calls).toEqual(['readLast']);
});

test('noteAutoReloadEdit monotonically increments autoReloadEditVersion', () => {
  const before = autoReloadEditVersion();
  noteAutoReloadEdit();
  expect(autoReloadEditVersion()).toBe(before + 1);
});

test('never auto-reloads while Remote screen is open, phone holds control, or snapshot/mic/dictation is active', async () => {
  const idle = {
    open: false,
    hasControl: false,
    snapshotOpen: false,
    micActive: false,
    freefallDictating: false,
  };
  expect(remoteScreenBlockReason(idle)).toBe(null);
  expect(remoteScreenBlockReason({ ...idle, open: true })).toBe('remote-screen-open');
  expect(remoteScreenBlockReason({ ...idle, open: true, hasControl: true })).toBe('remote-screen-control');
  expect(remoteScreenBlockReason({ ...idle, snapshotOpen: true })).toBe('remote-screen-snapshot');
  expect(remoteScreenBlockReason({ ...idle, open: true, micActive: true })).toBe('remote-screen-mic');
  expect(remoteScreenBlockReason({ ...idle, open: true, freefallDictating: true })).toBe('remote-screen-dictation');

  for (const state of [
    { ...idle, open: true },
    { ...idle, open: true, hasControl: true },
    { ...idle, snapshotOpen: true },
  ]) {
    const { deps, calls } = makeDeps({
      blockReason: () => remoteScreenBlockReason(state),
    });
    const outcome = await runAutoApplyUpdate('upd-remote-screen', deps);
    expect(outcome.applied).toBe(false);
    expect(calls).toEqual([]);
  }
});
