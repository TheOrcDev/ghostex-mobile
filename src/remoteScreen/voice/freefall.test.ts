declare const test: (name: string, body: () => void | Promise<void>) => void;
declare const expect: (value: unknown) => {
  toEqual(expected: unknown): void;
  toBe(expected: unknown): void;
  toBeGreaterThanOrEqual(expected: number): void;
  not: {
    toBeNull(): void;
    toBe(expected: unknown): void;
  };
};

import type { GxserverLink } from '../../chat/rust/machine-link';
import type { RpcAnswer } from '../../chat/rust/transport';
import {
  FREEFALL_REMOTE_CAPABILITY,
  FREEFALL_STATE_CHANGED_EVENT,
  freefallErrorMessage,
  hasFreefallRemoteCapability,
  openFreefallStream,
  parseFreefallState,
  sendFreefallCommand,
  type FreefallSocketLike,
  type FreefallTransport,
} from './freefallApi';
import { deriveFreefallOverlay } from './freefallOverlayModel';
import { createFreefallDictationCore } from './freefallDictationCore';
import { createFreefallStore } from './freefallStore';

class FakeSocket implements FreefallSocketLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  closed = false;

  constructor(
    readonly url: string,
    readonly headers: Record<string, string>,
  ) {}

  emitJson(frame: object): void {
    this.onmessage?.({ data: `${JSON.stringify(frame)}\n` });
  }

  emitRaw(data: string): void {
    this.onmessage?.({ data });
  }

  drop(withError = false): void {
    if (this.closed) return;
    this.closed = true;
    if (withError) this.onerror?.(new Error('socket dropped'));
    this.onclose?.({});
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onclose?.({});
  }
}

function sampleState(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    enabled: true,
    supported: true,
    appConnected: true,
    install: { state: 'installed', version: '0.1.0 (73a42cc)' },
    keys: { openrouter: { configured: true, reference: null } },
    brain: { running: true, model: 'openrouter:google/gemini-3.1-flash-lite' },
    revision: 1,
    updatedAtMs: 1_766_284_800_000,
    phase: 'on',
    active: true,
    statusText: 'Ready',
    live: false,
    muted: false,
    listening: false,
    inputMode: 'background',
    allowDrive: false,
    backgroundAvailable: true,
    liveKeyMissing: null,
    label: null,
    missingPermissions: [],
    rows: [],
    partial: null,
    confirm: null,
    error: null,
    installVersion: null,
    installStep: null,
    ...overrides,
  };
}

function createHarness(options: {
  link?: GxserverLink | null;
  rpcHandler?: (method: string, params: unknown) => Promise<RpcAnswer> | RpcAnswer;
} = {}) {
  let currentLink: GxserverLink | null =
    options.link !== undefined
      ? options.link
      : { localPort: 58900, authToken: 'tok-test', capabilities: [FREEFALL_REMOTE_CAPABILITY] };
  const sockets: FakeSocket[] = [];
  const rpcCalls: { method: string; params: unknown }[] = [];
  const linkCalls: { repair?: boolean }[] = [];

  const transport: FreefallTransport = {
    id: 'mac-1',
    label: 'MacBook Pro',
    async gxserverLink(opts) {
      linkCalls.push({ repair: opts?.repair });
      return currentLink;
    },
    async rpc(method, params) {
      rpcCalls.push({ method, params });
      if (options.rpcHandler) {
        return await options.rpcHandler(method, params);
      }
      return { result: sampleState(), error: null };
    },
    openSocket(url, headers) {
      const sock = new FakeSocket(url, headers);
      sockets.push(sock);
      return sock;
    },
  };

  return {
    transport,
    sockets,
    rpcCalls,
    linkCalls,
    setLink(next: GxserverLink | null) {
      currentLink = next;
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('parseFreefallState parses live rows/confirm and drops confirm/partial when not on', () => {
  const active = parseFreefallState(
    sampleState({
      rows: [
        { kind: 'you', text: 'Open Safari' },
        { kind: 'step', text: 'click 120 80', ok: true },
        { kind: 'note', text: '   ' },
      ],
      partial: { kind: 'you', text: 'Open' },
      confirm: { id: 'c-1', summary: 'Send email' },
    }),
  );
  expect(active?.phase).toEqual('on');
  expect(active?.rows).toEqual([
    { kind: 'you', text: 'Open Safari' },
    { kind: 'step', text: 'click 120 80', ok: true },
  ]);
  expect(active?.partial).toEqual({ kind: 'you', text: 'Open' });
  expect(active?.confirm).toEqual({ id: 'c-1', summary: 'Send email' });

  const off = parseFreefallState(
    sampleState({
      phase: 'off',
      active: false,
      partial: { kind: 'you', text: 'stale' },
      confirm: { id: 'c-1', summary: 'stale confirm' },
    }),
  );
  expect(off?.phase).toEqual('off');
  expect(off?.partial).toEqual(null);
  expect(off?.confirm).toEqual(null);
  expect(parseFreefallState('not-an-object')).toEqual(null);
});

test('openFreefallStream sends auth headers and parses newline-delimited frames', () => {
  const link: GxserverLink = {
    localPort: 58911,
    authToken: 'secret-token',
    capabilities: [FREEFALL_REMOTE_CAPABILITY],
  };
  let sock: FakeSocket | null = null;
  let opened = 0;
  let stopping = 0;
  let started = 0;
  let closedReason: string | null = null;
  const states: number[] = [];

  const close = openFreefallStream(
    link,
    {
      onOpen: () => {
        opened += 1;
      },
      onState: (s) => states.push(s.revision),
      onStopping: () => {
        stopping += 1;
      },
      onStarted: () => {
        started += 1;
      },
      onClosed: (reason) => {
        closedReason = reason;
      },
    },
    (url, headers) => {
      sock = new FakeSocket(url, headers);
      return sock;
    },
  );

  expect(sock).not.toBeNull();
  expect(sock!.url).toEqual('ws://127.0.0.1:58911/api/events?protocolVersion=1&stream=freefall');
  expect(sock!.headers).toEqual({
    Authorization: 'Bearer secret-token',
    'x-gxserver-protocol-version': '1',
  });

  sock!.emitRaw(
    `${JSON.stringify({ type: 'eventStreamReady' })}\n${JSON.stringify({
      type: FREEFALL_STATE_CHANGED_EVENT,
      ...sampleState({ revision: 7 }),
    })}\n`,
  );
  sock!.emitJson({ type: 'serverStopping' });
  sock!.emitJson({ type: 'serverStarted' });

  expect(opened).toEqual(1);
  expect(states).toEqual([7]);
  expect(stopping).toEqual(1);
  expect(started).toEqual(1);

  close();
  // Explicit close is idempotent and does not trigger an unexpected disconnect callback.
  expect(closedReason).toEqual(null);
  expect(sock!.closed).toEqual(true);
});

test('store subscribes to stream=freefall ONLY while open and tears down immediately on close', async () => {
  const harness = createHarness();
  const controller = createFreefallStore({ reconnectDelaysMs: [10, 20] });

  // Closed by default: zero sockets created.
  expect(controller.store.getState().open).toEqual(false);
  expect(controller.store.getState().connection).toEqual('closed');
  expect(harness.sockets.length).toEqual(0);

  controller.openSession(harness.transport);
  await flushMicrotasks();

  expect(harness.sockets.length).toEqual(1);
  const sock = harness.sockets[0]!;
  sock.emitJson({ type: 'eventStreamReady' });
  sock.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({ revision: 3, statusText: 'Working', rows: [{ kind: 'you', text: 'Open Safari' }] }),
  });

  expect(controller.store.getState().connection).toEqual('live');
  expect(controller.store.getState().state?.revision).toEqual(3);
  expect(controller.store.getState().state?.rows[0]?.text).toEqual('Open Safari');

  // Stale lower revision frame is ignored while connected.
  sock.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({ revision: 2, statusText: 'Stale' }),
  });
  expect(controller.store.getState().state?.revision).toEqual(3);
  expect(controller.store.getState().state?.statusText).toEqual('Working');

  // Closing the drawer immediately closes the socket and stops any future subscriptions.
  controller.closeSession();
  expect(sock.closed).toEqual(true);
  expect(controller.store.getState().open).toEqual(false);
  expect(controller.store.getState().connection).toEqual('closed');
  await wait(30);
  expect(harness.sockets.length).toEqual(1);
});

test('older server without freefallRemote marks unsupported without opening stream=freefall', async () => {
  const link: GxserverLink = { localPort: 58900, authToken: 'tok', capabilities: ['remoteScreen'] };
  expect(hasFreefallRemoteCapability(link)).toEqual(false);

  const harness = createHarness({ link });
  const controller = createFreefallStore();
  controller.openSession(harness.transport);
  await flushMicrotasks();

  expect(controller.store.getState().connection).toEqual('unsupported');
  expect(controller.store.getState().lastError?.code).toEqual('unsupported');
  expect(harness.sockets.length).toEqual(0);
});

test('one-tap confirm checks confirm.id, debounces duplicates, and refreshes on mismatch', async () => {
  let pendingResolve: ((answer: RpcAnswer) => void) | null = null;
  const harness = createHarness({
    rpcHandler: (_method, params) => {
      const p = params as { action: string; id?: string; approved?: boolean };
      if (p.action === 'answerConfirm' && p.id === 'c-42') {
        return new Promise<RpcAnswer>((resolve) => {
          pendingResolve = resolve;
        });
      }
      if (p.action === 'answerConfirm' && p.id === 'c-stale-server') {
        return { error: { code: 'confirmMismatch', message: 'A different confirmation is waiting now.' } };
      }
      return {
        result: sampleState({ revision: 9, confirm: { id: 'c-99', summary: 'Newer action' } }),
        error: null,
      };
    },
  });

  const controller = createFreefallStore();
  controller.openSession(harness.transport);
  await flushMicrotasks();
  harness.sockets[0]!.emitJson({ type: 'eventStreamReady' });
  harness.sockets[0]!.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({ revision: 5, confirm: { id: 'c-42', summary: 'Send email to Alex' } }),
  });

  // Wrong id is rejected locally without touching the server.
  const wrong = await controller.answerConfirm('c-wrong', true);
  expect(wrong.ok).toEqual(false);
  expect(harness.rpcCalls.length).toEqual(0);

  // Valid id sends once; duplicate tap while in flight is debounced.
  const firstPromise = controller.answerConfirm('c-42', true);
  const dup = await controller.answerConfirm('c-42', true);
  expect(dup.ok).toEqual(false);
  expect(harness.rpcCalls.length).toEqual(1);
  expect(controller.store.getState().pendingConfirmId).toEqual('c-42');

  pendingResolve!({ result: sampleState({ revision: 6, confirm: null }), error: null });
  const first = await firstPromise;
  expect(first.ok).toEqual(true);
  expect(controller.store.getState().state?.confirm).toEqual(null);
  expect(controller.store.getState().pendingConfirmId).toEqual(null);

  // Server confirmMismatch triggers an automatic refresh to fetch the newer confirm.
  harness.sockets[0]!.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({ revision: 7, confirm: { id: 'c-stale-server', summary: 'Old action' } }),
  });
  const mismatch = await controller.answerConfirm('c-stale-server', true);
  expect(mismatch.ok).toEqual(false);
  await flushMicrotasks();
  expect(controller.store.getState().state?.confirm?.id).toEqual('c-99');
  controller.closeSession();
});

test('sendText, live toggle, mute, talk, inputMode, stopTask, and error surfacing work end to end', async () => {
  const harness = createHarness({
    rpcHandler: (_method, params) => {
      const p = params as Record<string, unknown>;
      switch (p.action) {
        case 'sendText':
          return {
            result: sampleState({
              revision: 2,
              statusText: 'Working',
              rows: [{ kind: 'you', text: String(p.text) }],
            }),
            error: null,
          };
        case 'setLive':
          return { result: sampleState({ revision: 3, live: Boolean(p.live) }), error: null };
        case 'setMuted':
          return { result: sampleState({ revision: 4, live: true, muted: Boolean(p.muted) }), error: null };
        case 'setTalking':
          return { result: sampleState({ revision: 5, live: false, listening: Boolean(p.down) }), error: null };
        case 'setInputMode':
          if (p.inputMode === 'drive') {
            return { error: { code: 'driveNotAllowed', message: 'Drive mode is off.' } };
          }
          return { result: sampleState({ revision: 6, inputMode: String(p.inputMode) }), error: null };
        case 'stop':
          return { result: sampleState({ revision: 7, statusText: 'Ready' }), error: null };
        default:
          return { result: sampleState({ revision: 8 }), error: null };
      }
    },
  });

  const controller = createFreefallStore();
  controller.openSession(harness.transport);
  await flushMicrotasks();

  const empty = await controller.sendText('   ');
  expect(empty.ok).toEqual(false);

  const sent = await controller.sendText('Open Safari', { autoStart: true });
  expect(sent.ok).toEqual(true);
  expect(controller.store.getState().state?.rows[0]?.text).toEqual('Open Safari');

  expect((await controller.setLive(true)).ok).toEqual(true);
  expect(controller.store.getState().state?.live).toEqual(true);

  expect((await controller.setMuted(true)).ok).toEqual(true);
  expect(controller.store.getState().state?.muted).toEqual(true);

  expect((await controller.setTalking(true)).ok).toEqual(true);
  expect(controller.store.getState().state?.listening).toEqual(true);

  const deniedDrive = await controller.setInputMode('drive');
  expect(deniedDrive.ok).toEqual(false);
  expect(controller.store.getState().lastError?.code).toEqual('driveNotAllowed');

  expect((await controller.setInputMode('dry-run')).ok).toEqual(true);
  expect(controller.store.getState().state?.inputMode).toEqual('dry-run');
  expect(controller.store.getState().lastError).toEqual(null);

  expect((await controller.stopTask()).ok).toEqual(true);
  controller.closeSession();
});

test('offline and socket drop reconnect with backoff and recover live state', async () => {
  const harness = createHarness({ link: null });
  const controller = createFreefallStore({ reconnectDelaysMs: [15, 15, 15] });

  controller.openSession(harness.transport);
  await flushMicrotasks();
  expect(controller.store.getState().connection).toEqual('reconnecting');

  // Second failure escalates to offline.
  await wait(25);
  expect(controller.store.getState().connection).toEqual('offline');

  // Computer comes back online; next retry connects with repair=true and reaches live.
  harness.setLink({
    localPort: 58900,
    authToken: 'tok-recovered',
    capabilities: [FREEFALL_REMOTE_CAPABILITY],
  });
  await wait(35);
  expect(harness.sockets.length).toBeGreaterThanOrEqual(1);
  expect(harness.linkCalls.some((c) => c.repair === true)).toEqual(true);

  const sock1 = harness.sockets[harness.sockets.length - 1]!;
  sock1.emitJson({ type: 'eventStreamReady' });
  sock1.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({ revision: 10, statusText: 'Listening' }),
  });
  expect(controller.store.getState().connection).toEqual('live');
  expect(controller.store.getState().state?.revision).toEqual(10);

  // Unexpected socket drop reconnects and accepts a restarted server's revision 0 snapshot.
  sock1.drop(true);
  expect(controller.store.getState().connection).toEqual('reconnecting');
  await wait(35);
  const sock2 = harness.sockets[harness.sockets.length - 1]!;
  expect(sock2).not.toBe(sock1);
  sock2.emitJson({ type: 'eventStreamReady' });
  sock2.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({ revision: 0, phase: 'off', active: false }),
  });
  expect(controller.store.getState().connection).toEqual('live');
  expect(controller.store.getState().state?.revision).toEqual(0);
  expect(controller.store.getState().state?.phase).toEqual('off');

  controller.closeSession();
});

test('sendFreefallCommand surfaces rpc error cleanly without throwing', async () => {
  const harness = createHarness({
    rpcHandler: () => ({ error: { code: 'turnedOff', message: 'Freefall is off.' } }),
  });
  const res = await sendFreefallCommand(harness.transport, { action: 'start' });
  expect(res).toEqual({
    ok: false,
    error: { code: 'turnedOff', message: 'Freefall is off.' },
  });
});

test('deriveFreefallOverlay hides when idle, shows working step, and prioritizes orange confirm', () => {
  expect(deriveFreefallOverlay(null)).toEqual({ kind: 'hidden' });
  expect(deriveFreefallOverlay(parseFreefallState(sampleState({ phase: 'off', active: false })))).toEqual({
    kind: 'hidden',
  });
  expect(deriveFreefallOverlay(parseFreefallState(sampleState({ phase: 'on', statusText: 'Ready' })))).toEqual({
    kind: 'hidden',
  });

  const working = parseFreefallState(
    sampleState({
      phase: 'on',
      statusText: 'Working',
      rows: [
        { kind: 'you', text: 'Put dates in notes' },
        { kind: 'step', text: 'Typing them in Launch notes', ok: true },
      ],
    }),
  );
  expect(deriveFreefallOverlay(working)).toEqual({
    kind: 'working',
    text: 'Typing them in Launch notes',
  });

  const checking = parseFreefallState(
    sampleState({ phase: 'checking', active: true, statusText: '', rows: [] }),
  );
  expect(deriveFreefallOverlay(checking)).toEqual({
    kind: 'working',
    text: 'Checking Freefall…',
  });

  const starting = parseFreefallState(
    sampleState({ phase: 'starting', active: true, statusText: '', rows: [] }),
  );
  expect(deriveFreefallOverlay(starting)).toEqual({
    kind: 'working',
    text: 'Starting Freefall…',
  });

  const asking = parseFreefallState(
    sampleState({
      phase: 'on',
      statusText: 'Waiting for you',
      confirm: { id: 'c-12', summary: 'Send Launch notes to Team in Mail' },
    }),
  );
  expect(deriveFreefallOverlay(asking)).toEqual({
    kind: 'confirm',
    text: 'Freefall asks first',
    confirmId: 'c-12',
  });
});

test('view-only mode blocks Freefall control and confirmations locally while allowing status, stop, and turnOff', async () => {
  expect(
    freefallErrorMessage({ code: 'remoteScreenViewOnly', message: '' }, 'MacBook Pro'),
  ).toEqual(
    'This phone only has view-only access on MacBook Pro. Ask for control to drive Freefall.',
  );

  const harness = createHarness({
    rpcHandler: (_method, params) => {
      const p = params as { action: string };
      if (p.action === 'turnOff') {
        return { result: sampleState({ revision: 6, phase: 'off', active: false }), error: null };
      }
      return { result: sampleState({ revision: 5, statusText: 'Ready', confirm: null }), error: null };
    },
  });

  const controller = createFreefallStore({ viewOnly: true });
  controller.openSession(harness.transport);
  await flushMicrotasks();
  harness.sockets[0]!.emitJson({ type: 'eventStreamReady' });
  harness.sockets[0]!.emitJson({
    type: FREEFALL_STATE_CHANGED_EVENT,
    ...sampleState({
      revision: 4,
      statusText: 'Waiting for you',
      confirm: { id: 'c-view', summary: 'Send email' },
    }),
  });

  // Control and approval commands are refused locally without sending any RPC.
  const startRes = await controller.start({ startIn: 'ask' });
  const textRes = await controller.sendText('Open Mail');
  const confirmRes = await controller.answerConfirm('c-view', true);
  const modeRes = await controller.setInputMode('drive');
  const liveRes = await controller.setLive(true);
  const muteRes = await controller.setMuted(false);
  const talkRes = await controller.setTalking(true);
  const installRes = await controller.install();
  const retryRes = await controller.retry();

  for (const res of [
    startRes,
    textRes,
    confirmRes,
    modeRes,
    liveRes,
    muteRes,
    talkRes,
    installRes,
    retryRes,
  ]) {
    expect(res.ok).toEqual(false);
    if (!res.ok) {
      expect(res.error.code).toEqual('remoteScreenViewOnly');
    }
  }
  expect(harness.rpcCalls.length).toEqual(0);

  // Safe inspection and emergency stop actions still work while view-only.
  expect((await controller.refresh()).ok).toEqual(true);
  expect((await controller.stopTask()).ok).toEqual(true);
  expect((await controller.turnOff()).ok).toEqual(true);
  expect(harness.rpcCalls.map((c) => (c.params as { action: string }).action)).toEqual([
    'status',
    'stop',
    'turnOff',
  ]);

  // Switching to control lifts the local guard cleanly.
  controller.setViewOnly(false);
  expect((await controller.sendText('Open Notes')).ok).toEqual(true);
  expect(harness.rpcCalls.length).toEqual(4);
});

test('Freefall dictation stops recorder when released during opening, deactivated, backgrounded, or disposed', async () => {
  // 1) Quick press (release before async startComputerRecording finishes) tears down immediately.
  let computerRecording = false;
  let computerDiscardCount = 0;
  let phoneRecOpen = false;
  let phoneCancelCount = 0;
  let usePhone = false;
  let transcribeCalled = 0;
  const delivered: string[] = [];

  const core = createFreefallDictationCore({
    canPhoneDictate: () => usePhone,
    canComputerDictate: () => !usePhone,
    startPhoneRecognition: async () => {
      await wait(40);
      phoneRecOpen = true;
      return {
        stop: async () => {
          phoneRecOpen = false;
          return { text: 'Phone text' };
        },
        cancel: () => {
          phoneRecOpen = false;
          phoneCancelCount += 1;
        },
      };
    },
    startComputerRecording: async () => {
      await wait(40);
      computerRecording = true;
      return { ok: true };
    },
    stopComputerRecording: async (discard) => {
      computerRecording = false;
      if (discard) computerDiscardCount += 1;
      return discard ? null : { id: 'rec-1' };
    },
    transcribeComputerRecording: async () => {
      transcribeCalled += 1;
      return { kind: 'text', text: 'Open Notes' };
    },
    forgetComputerRecording: async () => undefined,
    onTranscript: (text) => delivered.push(text),
  });

  // Quick tap on computer recorder: stop arrives at 10 ms while start takes 40 ms.
  const quickStart = core.start();
  expect(core.getSnapshot().phase).toEqual('recording');
  await wait(10);
  await core.stop();
  expect(core.getSnapshot().phase).toEqual('idle');
  await quickStart;
  expect(computerRecording).toEqual(false);
  expect(computerDiscardCount).toEqual(1);
  expect(transcribeCalled).toEqual(0);
  expect(core.getSnapshot().phase).toEqual('idle');

  // 2) Quick tap on phone recognizer cancels handle the instant start resolves.
  usePhone = true;
  const quickPhone = core.start();
  await wait(10);
  await core.stop();
  await quickPhone;
  expect(phoneRecOpen).toEqual(false);
  expect(phoneCancelCount).toEqual(1);
  expect(core.getSnapshot().phase).toEqual('idle');

  // 3) Leaving screen (setActive(false)) while start is still opening stops recorder.
  usePhone = false;
  const leaveOpening = core.start();
  await wait(10);
  core.setActive(false);
  await leaveOpening;
  expect(computerRecording).toEqual(false);
  expect(computerDiscardCount).toEqual(2);
  expect(core.getSnapshot().phase).toEqual('idle');

  // Start while inactive is ignored completely.
  await core.start();
  expect(computerRecording).toEqual(false);
  expect(core.getSnapshot().phase).toEqual('idle');

  // 4) Backgrounding app (AppState != active) while actively recording stops recorder.
  core.setActive(true);
  await core.start();
  expect(computerRecording).toEqual(true);
  core.handleAppStateChange('background');
  expect(computerRecording).toEqual(false);
  expect(computerDiscardCount).toEqual(3);
  expect(core.getSnapshot().phase).toEqual('idle');

  // 5) Normal hold -> release -> transcribe delivers text cleanly.
  await core.start();
  expect(computerRecording).toEqual(true);
  const text = await core.stop();
  expect(text).toEqual('Open Notes');
  expect(delivered).toEqual(['Open Notes']);
  expect(computerRecording).toEqual(false);
  expect(transcribeCalled).toEqual(1);
  expect(core.getSnapshot().lastTranscript?.text).toEqual('Open Notes');

  // 6) Unmount (dispose) while opening stops recorder immediately once resolved.
  const unmountOpening = core.start();
  await wait(10);
  core.dispose();
  await unmountOpening;
  expect(computerRecording).toEqual(false);
  expect(computerDiscardCount).toEqual(4);
});
