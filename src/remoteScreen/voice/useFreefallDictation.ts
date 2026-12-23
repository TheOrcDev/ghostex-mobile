/**
 * Headless dictation hook for speaking instructions into the Remote Screen Freefall tab.
 * Reuses the phone's existing dictation pipeline (`src/voice/dictation.ts` for computer-side Hex /
 * Grok / OpenAI transcription, or `src/voice/phoneDictation.ts` when "Dictate on this phone" is on).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { RemoteScreenVoiceCopy } from '../../copy/remoteScreen';
import type { MachineConnectionTarget } from '../../machines/credentials';
import {
  dictationSupported,
  forgetRecording,
  saveAndTranscribe,
  startRecording,
  stopRecording,
} from '../../voice/dictation';
import {
  loadPhoneDictation,
  phoneRecognizerAvailable,
  startPhoneRecognition,
  usePhoneDictationStore,
} from '../../voice/phoneDictation';
import type { FreefallDictationController } from './dockTypes';
import {
  createFreefallDictationCore,
  type FreefallDictationCore,
  type FreefallDictationSnapshot,
} from './freefallDictationCore';

export type UseFreefallDictationOptions = {
  machine: MachineConnectionTarget | null;
  /**
   * When false (e.g. drawer closed, different tab, or view-only), any in-flight or active
   * dictation recording is stopped immediately and new starts are ignored. Defaults to true.
   */
  active?: boolean;
  /** Called with the transcribed text once dictation succeeds. */
  onTranscript?: (text: string) => void;
};

export function useFreefallDictation({
  machine,
  active = true,
  onTranscript,
}: UseFreefallDictationOptions): FreefallDictationController {
  const phoneDictationOn = usePhoneDictationStore((s) => s.enabled);
  const phoneDictationLoaded = usePhoneDictationStore((s) => s.loaded);

  const canPhoneDictate = phoneDictationOn && phoneRecognizerAvailable();
  const canComputerDictate = dictationSupported(machine);
  const available = canPhoneDictate || canComputerDictate;

  const machineRef = useRef(machine);
  machineRef.current = machine;
  const canPhoneRef = useRef(canPhoneDictate);
  canPhoneRef.current = canPhoneDictate;
  const canComputerRef = useRef(canComputerDictate);
  canComputerRef.current = canComputerDictate;
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const [snapshot, setSnapshot] = useState<FreefallDictationSnapshot>({
    phase: 'idle',
    partialText: '',
    lastTranscript: null,
    error: null,
  });

  const coreRef = useRef<FreefallDictationCore | null>(null);
  if (coreRef.current === null) {
    coreRef.current = createFreefallDictationCore({
      canPhoneDictate: () => canPhoneRef.current,
      canComputerDictate: () => canComputerRef.current && machineRef.current !== null,
      startPhoneRecognition: (onFinal) => startPhoneRecognition(onFinal),
      startComputerRecording: async (onError) => {
        const target = machineRef.current;
        if (target === null) {
          return { error: RemoteScreenVoiceCopy.dictationUnavailable };
        }
        const started = await startRecording(onError, target);
        if ('error' in started) return { error: started.error };
        return { ok: true };
      },
      stopComputerRecording: (discard) => stopRecording(discard),
      transcribeComputerRecording: (recording, isCancelled) => {
        const target = machineRef.current;
        if (target === null) return Promise.resolve(null);
        return saveAndTranscribe(
          target,
          { kind: 'local', recording },
          isCancelled,
          () => undefined,
        );
      },
      forgetComputerRecording: (id) => forgetRecording(id),
      messages: {
        nothingHeard: RemoteScreenVoiceCopy.dictationNothingHeard,
        unavailable: RemoteScreenVoiceCopy.dictationUnavailable,
        saveFailed: RemoteScreenVoiceCopy.dictationSaveFailed,
      },
      onTranscript: (text) => onTranscriptRef.current?.(text),
      onStateChange: (next) => setSnapshot(next),
    });
  }

  useEffect(() => {
    if (!phoneDictationLoaded) {
      void loadPhoneDictation();
    }
  }, [phoneDictationLoaded]);

  useEffect(() => {
    coreRef.current?.setActive(active);
  }, [active]);

  useEffect(() => {
    const core = coreRef.current;
    if (core === null) return undefined;
    return () => {
      core.dispose();
    };
  }, []);

  const start = useCallback(async () => {
    await coreRef.current?.start();
  }, []);

  const stop = useCallback(async (): Promise<string | null> => {
    if (coreRef.current === null) return null;
    return coreRef.current.stop();
  }, []);

  const cancel = useCallback(async () => {
    await coreRef.current?.cancel();
  }, []);

  const clearError = useCallback(() => {
    coreRef.current?.clearError();
  }, []);

  return {
    available,
    phase: snapshot.phase,
    partialText: snapshot.partialText,
    lastTranscript: snapshot.lastTranscript,
    error: snapshot.error,
    start,
    stop,
    cancel,
    clearError,
  };
}
