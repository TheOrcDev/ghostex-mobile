import { beforeEach, expect, mock, test } from 'bun:test';

/** The recording's file on the phone, which grows while it records, and what the computer was sent. */
let file = Buffer.alloc(0);
let sent = [];
let answer = () => ({});

const local = (dismissed) => ({
  id: 'p1-abc',
  path: '/p1-abc.wav',
  bytes: file.length,
  createdAt: 1,
  durationMs: 1000,
  dismissed,
});

mock.module('../../modules/ghostex-native/src', () => ({
  GhostexNative: {
    dictationRecordStart: async () => 'p1-abc',
    dictationRecordStop: async (dismissed) => local(dismissed),
    dictationReadPiece: async (_path, offset, length) =>
      file.subarray(offset, offset + length).toString('base64'),
    dictationUnsent: async () => [],
    dictationForget: async () => undefined,
    addListener: () => ({ remove: () => undefined }),
  },
}));
mock.module('../chat/rust/machine-link', () => ({
  chatMachineLink: () => ({
    capabilities: () => ['voiceAgent'],
    rpc: async (method, params) => {
      sent.push({ method, ...params });
      return { result: answer(method, params) };
    },
  }),
}));
mock.module('./conversation', () => ({ VOICE_SUPPORTED: true }));
mock.module('./dictationLevel', () => ({ recordingPath: (id) => `/${id}.wav` }));
mock.module('./microphone', () => ({ microphoneAllowed: async () => true, microphoneDeniedMessage: () => '' }));

const { saveAndTranscribe, startRecording, stopRecording } = await import('./dictation');

const machine = { id: 'pc' };
const size = (params) => Buffer.from(String(params.chunk), 'base64').length;

/** Records `first` bytes until they are sent, stops with `total`, and hands the recording over. */
async function dictate(first, total, cancelled, onHeard) {
  file = Buffer.alloc(first, 1);
  await startRecording(() => undefined, machine, onHeard);
  while (sent.length === 0) await Bun.sleep(20);
  file = Buffer.alloc(total, 1);
  const recording = await stopRecording(cancelled);
  if (recording === null) throw new Error('no recording');
  return saveAndTranscribe(
    machine,
    { kind: 'local', recording },
    () => cancelled,
    () => undefined,
  );
}

beforeEach(() => {
  sent = [];
});

test('the words so far are heard while it records, and the last piece starts the transcription', async () => {
  answer = (method, params) => {
    if (method === 'transcribeDictation') return { dictation: { id: 'p1-abc', status: 'transcribed', text: 'Hello there.' } };
    if (params.done) return { received: 50_000, dictation: { id: 'p1-abc', status: 'recorded' } };
    return { received: Number(params.offset) + size(params), partialText: 'Hello' };
  };
  const heard = [];
  const result = await dictate(40_000, 50_000, false, (words) => heard.push(words));
  expect(heard).toEqual(['Hello']);
  expect(result).toEqual({ kind: 'text', id: 'p1-abc', text: 'Hello there.' });
  expect(sent.map((params) => [params.method, params.offset, params.done, params.transcribe])).toEqual([
    ['saveDictationRecording', 0, false, undefined],
    ['saveDictationRecording', 40_000, true, true],
    ['transcribeDictation', undefined, undefined, undefined],
  ]);
});

test('a computer that gives no words shows none, and a cancelled recording is not transcribed', async () => {
  answer = (_method, params) =>
    params.done
      ? { received: 50_000, dictation: { id: 'p1-abc', status: 'dismissed' } }
      : { received: Number(params.offset ?? 0) + (params.chunk === undefined ? 0 : size(params)) };
  const heard = [];
  const result = await dictate(40_000, 50_000, true, (words) => heard.push(words));
  expect(heard).toEqual([]);
  expect(result).toBeNull();
  expect(sent.some((params) => params.transcribe !== undefined || params.method === 'transcribeDictation')).toBe(false);
});
