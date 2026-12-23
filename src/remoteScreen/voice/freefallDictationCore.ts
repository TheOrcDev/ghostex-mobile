/**
 * Framework-free state machine for Freefall hold-to-dictate recording (`useFreefallDictation.ts`).
 *
 * Guarantees:
 * - Releasing (`stop`), cancelling (`cancel`), leaving the active Freefall screen (`setActive(false)`),
 *   backgrounding the app (`handleAppStateChange`), or unmounting (`dispose`) while the microphone or
 *   speech recognizer is still opening immediately invalidates the in-flight start token and tears down
 *   the recorder the instant it resolves — the phone microphone can never be left recording in the
 *   background while the UI shows `idle`.
 * - A rapid press-release-press sequence serializes behind the previous start's teardown so an earlier
 *   cancellation cannot kill the newer recording.
 */

import type { FreefallDictationPhase } from './dockTypes';

export type DictationPhoneResult = { text: string } | { error: string };

export type DictationPhoneHandle = {
  stop: () => Promise<DictationPhoneResult>;
  cancel: () => void;
};

export type DictationLocalRecording = { id: string };

export type DictationTranscribeResult =
  | { kind: 'text'; text: string }
  | { kind: 'nothing'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'failed'; message: string };

export type FreefallDictationSnapshot = {
  phase: FreefallDictationPhase;
  partialText: string;
  lastTranscript: { id: number; text: string } | null;
  error: string | null;
};

export type FreefallDictationDeps<TRecording extends DictationLocalRecording = DictationLocalRecording> = {
  canPhoneDictate: () => boolean;
  canComputerDictate: () => boolean;
  startPhoneRecognition: (
    onFinal: (result: DictationPhoneResult) => void,
  ) => Promise<DictationPhoneHandle | { error: string }>;
  startComputerRecording: (
    onError: (message: string) => void,
  ) => Promise<{ ok: true } | { error: string }>;
  stopComputerRecording: (discard: boolean) => Promise<TRecording | null>;
  transcribeComputerRecording: (
    recording: TRecording,
    isCancelled: () => boolean,
  ) => Promise<DictationTranscribeResult | null>;
  forgetComputerRecording: (id: string) => Promise<void>;
  messages?: {
    nothingHeard?: string;
    unavailable?: string;
    saveFailed?: string;
  };
  onTranscript?: (text: string) => void;
  onStateChange?: (snapshot: FreefallDictationSnapshot) => void;
};

export type FreefallDictationCore = {
  getSnapshot: () => FreefallDictationSnapshot;
  setActive: (active: boolean) => void;
  handleAppStateChange: (nextState: string) => void;
  start: () => Promise<void>;
  stop: () => Promise<string | null>;
  cancel: () => Promise<void>;
  clearError: () => void;
  dispose: () => void;
};

export function createFreefallDictationCore<
  TRecording extends DictationLocalRecording = DictationLocalRecording,
>(deps: FreefallDictationDeps<TRecording>): FreefallDictationCore {
  let snapshot: FreefallDictationSnapshot = {
    phase: 'idle',
    partialText: '',
    lastTranscript: null,
    error: null,
  };

  let active = true;
  let disposed = false;
  let opToken = 0;
  let transcriptSeq = 0;
  let startingToken: number | null = null;
  let inFlightStart: Promise<void> = Promise.resolve();
  let phoneRec: DictationPhoneHandle | null = null;
  let computerRecording = false;
  let transcribing = false;

  function emit(patch: Partial<FreefallDictationSnapshot>): void {
    if (disposed) return;
    snapshot = { ...snapshot, ...patch };
    deps.onStateChange?.(snapshot);
  }

  function deliverText(raw: string): string | null {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      emit({
        phase: 'error',
        error: deps.messages?.nothingHeard ?? 'Nothing was heard. Try speaking again.',
      });
      return null;
    }
    transcriptSeq += 1;
    emit({
      phase: 'idle',
      partialText: '',
      error: null,
      lastTranscript: { id: transcriptSeq, text: trimmed },
    });
    deps.onTranscript?.(trimmed);
    return trimmed;
  }

  function abortInternal(resetUi: boolean): Promise<void> {
    opToken += 1;
    transcribing = false;

    if (phoneRec !== null) {
      const rec = phoneRec;
      phoneRec = null;
      rec.cancel();
    }

    let stopPromise: Promise<void> = Promise.resolve();
    if (computerRecording) {
      computerRecording = false;
      stopPromise = deps.stopComputerRecording(true).then(() => undefined);
    }

    if (resetUi) {
      emit({ phase: 'idle', partialText: '', error: null });
    }
    return stopPromise;
  }

  async function start(): Promise<void> {
    if (disposed || !active) return;
    if (
      startingToken !== null ||
      phoneRec !== null ||
      computerRecording ||
      transcribing
    ) {
      return;
    }

    const myToken = ++opToken;
    startingToken = myToken;
    emit({ error: null, partialText: '' });

    const usePhone = deps.canPhoneDictate();
    if (!usePhone && !deps.canComputerDictate()) {
      startingToken = null;
      emit({
        phase: 'error',
        error: deps.messages?.unavailable ?? 'Dictation is not available on this computer.',
      });
      return;
    }

    emit({ phase: 'recording' });

    const run = (async () => {
      // Wait for any previous start's teardown to finish so its discard cannot kill this recording.
      try {
        await inFlightStart;
      } catch {
        // Previous start error is already isolated.
      }
      if (disposed || !active || opToken !== myToken) {
        if (startingToken === myToken) startingToken = null;
        return;
      }

      if (usePhone) {
        const started = await deps.startPhoneRecognition((result) => {
          if (disposed || opToken !== myToken) return;
          phoneRec = null;
          if ('error' in result) {
            emit({ phase: 'error', error: result.error });
            return;
          }
          deliverText(result.text);
        });
        if (startingToken === myToken) startingToken = null;
        if (disposed || !active || opToken !== myToken) {
          if (!('error' in started)) started.cancel();
          return;
        }
        if ('error' in started) {
          emit({ phase: 'error', error: started.error });
          return;
        }
        phoneRec = started;
        return;
      }

      const started = await deps.startComputerRecording((micMessage) => {
        if (disposed || opToken !== myToken) return;
        computerRecording = false;
        emit({ phase: 'error', error: micMessage });
      });
      if (startingToken === myToken) startingToken = null;
      if (disposed || !active || opToken !== myToken) {
        if (!('error' in started)) {
          await deps.stopComputerRecording(true);
        }
        return;
      }
      if ('error' in started) {
        emit({ phase: 'error', error: started.error });
        return;
      }
      computerRecording = true;
    })();

    inFlightStart = run;
    await run;
  }

  async function stop(): Promise<string | null> {
    // Released while microphone / recognizer was still opening: cancel the in-flight start so it
    // tears down the moment it resolves, and leave the screen idle with no leaked recording.
    if (startingToken !== null) {
      startingToken = null;
      await abortInternal(true);
      return null;
    }

    if (phoneRec !== null) {
      const myToken = opToken;
      const rec = phoneRec;
      phoneRec = null;
      transcribing = true;
      emit({ phase: 'transcribing' });
      const result = await rec.stop();
      transcribing = false;
      if (disposed || opToken !== myToken) return null;
      if ('error' in result) {
        emit({ phase: 'error', error: result.error });
        return null;
      }
      return deliverText(result.text);
    }

    if (!computerRecording) {
      emit({ phase: 'idle' });
      return null;
    }

    const myToken = opToken;
    computerRecording = false;
    transcribing = true;
    emit({ phase: 'transcribing' });

    const local = await deps.stopComputerRecording(false);
    if (disposed || opToken !== myToken) {
      transcribing = false;
      return null;
    }
    if (local === null) {
      transcribing = false;
      emit({
        phase: 'error',
        error: deps.messages?.saveFailed ?? 'Could not save the recording. Try again.',
      });
      return null;
    }

    const result = await deps.transcribeComputerRecording(
      local,
      () => disposed || opToken !== myToken,
    );
    transcribing = false;
    if (disposed || opToken !== myToken || result === null) return null;
    if (result.kind === 'text') {
      await deps.forgetComputerRecording(local.id);
      return deliverText(result.text);
    }
    if (result.kind === 'nothing') {
      await deps.forgetComputerRecording(local.id);
      emit({ phase: 'error', error: result.message });
      return null;
    }
    emit({ phase: 'error', error: result.message });
    return null;
  }

  async function cancel(): Promise<void> {
    startingToken = null;
    await abortInternal(true);
  }

  function setActive(nextActive: boolean): void {
    active = nextActive;
    if (!nextActive && (startingToken !== null || phoneRec !== null || computerRecording || transcribing)) {
      startingToken = null;
      void abortInternal(true);
    }
  }

  function handleAppStateChange(nextState: string): void {
    if (
      nextState !== 'active' &&
      (startingToken !== null || phoneRec !== null || computerRecording || transcribing)
    ) {
      startingToken = null;
      void abortInternal(true);
    }
  }

  function clearError(): void {
    if (snapshot.error !== null || snapshot.phase === 'error') {
      emit({
        error: null,
        phase: snapshot.phase === 'error' ? 'idle' : snapshot.phase,
      });
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    startingToken = null;
    void abortInternal(false);
  }

  return {
    getSnapshot: () => snapshot,
    setActive,
    handleAppStateChange,
    start,
    stop,
    cancel,
    clearError,
    dispose,
  };
}
