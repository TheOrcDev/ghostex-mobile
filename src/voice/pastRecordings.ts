/**
 * The dictations a computer keeps (gxserver's `/api/listDictations` family), for Settings › Dictation › Past recordings.
 * SEE-ALSO: server/src/voice_agent/recordings_http.rs in the Ghostex repo (the routes), and
 * apps/desktop/src/app/window/settings_modal/tabs/voice_agent_history.rs, the same list on the computer.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import { isDemoMachine } from '../demo/identity';
import type { MachineConnectionTarget } from '../machines/credentials';
import { isUnknownRoute } from './dictateModel';
import type { ServerDictation } from './dictation';

const READ_TIMEOUT_MS = 15_000;
/** A long recording travels whole, over the phone's own link to the computer. */
const AUDIO_TIMEOUT_MS = 60_000;
/** The desktop's own wait for a transcription. */
const TRANSCRIBE_TIMEOUT_MS = 180_000;

export type PastRecordings = { dictations: ServerDictation[]; count: number };

/** `outdated`: that computer's Ghostex doesn't know the request. `message`: its own sentence, when it gave one. */
export type RecordingsFailure = { failed: true; outdated: boolean; message: string | null };

async function call<T>(
  machine: MachineConnectionTarget,
  method: string,
  params: unknown,
  timeoutMs: number,
): Promise<T | RecordingsFailure> {
  // The demo has no computer behind it.
  if (isDemoMachine(machine)) return { failed: true, outdated: false, message: null };
  try {
    const answer = await chatMachineLink(machine).rpc(method, params, timeoutMs);
    if (answer.error === null) return (answer.result ?? {}) as T;
    return { failed: true, outdated: isUnknownRoute(answer.error), message: answer.error.message };
  } catch {
    return { failed: true, outdated: false, message: null };
  }
}

export function hasFailed(answer: object): answer is RecordingsFailure {
  return 'failed' in answer;
}

/** The newest `limit` dictations, newest first, and how many the computer keeps in all. */
export async function readPastRecordings(
  machine: MachineConnectionTarget,
  limit: number,
): Promise<PastRecordings | RecordingsFailure> {
  const answer = await call<Partial<PastRecordings>>(machine, 'listDictations', { limit }, READ_TIMEOUT_MS);
  if (hasFailed(answer)) return answer;
  const dictations = Array.isArray(answer.dictations) ? answer.dictations : [];
  return { dictations, count: typeof answer.count === 'number' ? answer.count : dictations.length };
}

/** A dictation's sound, or null when it could not be read. */
export async function readRecordingAudio(
  machine: MachineConnectionTarget,
  id: string,
): Promise<{ mime: string; base64: string } | null> {
  const answer = await call<{ format?: string; audioBase64?: string }>(
    machine,
    'readDictationAudio',
    { id },
    AUDIO_TIMEOUT_MS,
  );
  if (hasFailed(answer) || typeof answer.audioBase64 !== 'string' || answer.audioBase64.length === 0) return null;
  return { mime: answer.format === 'wav' ? 'audio/wav' : 'audio/mp4', base64: answer.audioBase64 };
}

/** Has the computer transcribe the recording again: the dictation as it is now. */
export async function transcribeRecording(
  machine: MachineConnectionTarget,
  id: string,
): Promise<ServerDictation | RecordingsFailure> {
  const answer = await call<{ dictation?: ServerDictation }>(
    machine,
    'transcribeDictation',
    { id },
    TRANSCRIBE_TIMEOUT_MS,
  );
  if (hasFailed(answer)) return answer;
  return answer.dictation ?? { failed: true, outdated: false, message: null };
}
