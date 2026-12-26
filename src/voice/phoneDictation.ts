/**
 * Dictate on this phone: the phone's own speech recognizer (`expo-speech-recognition`, Apple's Speech framework on an
 * iPhone and Android's SpeechRecognizer) turns what you say into text, on the phone, instead of the chat's computer
 * transcribing a recording (`dictation.ts`). This file keeps the "Dictate on this phone" switch (Settings › Dictation ›
 * This phone, saved on this phone) and runs one recognition at a time; `useDictation.ts` types its words into the
 * draft as it does the computer's.
 *
 * CDXC:Dictate 2026-12-03 DECISION: User (Q5444 note): "Build same one they have but not enabled unless user enables
 * it and no hex/superwhisper on pc when he clicks we give him the options but say it's faster but less accurate to do
 * the on device one vs on pc one or an app like wispr flow or hex on mobile (recommend those mobile apps for
 * transcription on phone)". Then (Q5832 "sheet"): the phone offers the choices in a sheet. So the phone's recognizer
 * is back behind a switch that starts off, and the computer still transcribes unless it is on. The sheet
 * (`PhoneDictationSheet.tsx`) opens from the microphone when the chat's computer has no Hex or Superwhisper; its
 * "Use this phone" turns the switch on. The recognizer works on the phone itself where the phone can (Works offline),
 * and over the phone's own speech service otherwise. Supersedes the 2026-10-20 decision that left it unused
 * (`useDictation.ts`).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import type {
  ExpoSpeechRecognitionErrorEvent,
  ExpoSpeechRecognitionOptions,
  ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition';
import { create } from 'zustand';

type Subscription = { remove(): void };
type SpeechNative = {
  isRecognitionAvailable(): boolean;
  supportsOnDeviceRecognition(): boolean;
  requestPermissionsAsync(): Promise<{ granted: boolean }>;
  start(options: ExpoSpeechRecognitionOptions): void;
  stop(): void;
  abort(): void;
  addListener(event: 'start' | 'end', listener: () => void): Subscription;
  addListener(event: 'result', listener: (event: ExpoSpeechRecognitionResultEvent) => void): Subscription;
  addListener(event: 'error', listener: (event: ExpoSpeechRecognitionErrorEvent) => void): Subscription;
};

/** The recognizer's native module; null in an app build without it. */
const speech = requireOptionalNativeModule<SpeechNative>('ExpoSpeechRecognition');

const STORAGE_KEY = 'voice.phoneDictation';

type PhoneDictationState = {
  /** "Dictate on this phone": off until the user turns it on (the switch, or the sheet's Use this phone). */
  enabled: boolean;
  /** The saved setting was read (until then `enabled` is the default, off). */
  loaded: boolean;
};

export const usePhoneDictationStore = create<PhoneDictationState>(() => ({ enabled: false, loaded: false }));

let loading: Promise<boolean> | null = null;

/** Reads the saved switch once per app run; off when nothing was saved or it can't be read. */
export function loadPhoneDictation(): Promise<boolean> {
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((saved) => saved !== null && (JSON.parse(saved) as { enabled?: unknown }).enabled === true)
    .catch(() => false)
    .then((enabled) => {
      usePhoneDictationStore.setState({ enabled, loaded: true });
      return enabled;
    });
  return loading;
}

/** Turns "Dictate on this phone" on or off and saves it on this phone. */
export async function setPhoneDictation(enabled: boolean): Promise<void> {
  usePhoneDictationStore.setState({ enabled, loaded: true });
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ enabled })).catch(() => undefined);
}

/** Whether this phone has a speech recognizer Ghostex can use (the app build has the module and the phone a service). */
export function phoneRecognizerAvailable(): boolean {
  try {
    return speech?.isRecognitionAvailable() ?? false;
  } catch {
    return false;
  }
}

/** Whether the phone can recognize speech without the network (on-device models for its language). */
export function phoneRecognizesOffline(): boolean {
  try {
    return speech?.supportsOnDeviceRecognition() ?? false;
  } catch {
    return false;
  }
}

/** The device's language for the recognizer ("en-US"), or the recognizer's own default. */
function deviceLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || undefined;
  } catch {
    return undefined;
  }
}

/** A recognition on its way: Stop ends it and answers every phrase heard, or why it failed. */
export type PhoneRecognition = {
  /** Stops listening; answers the words heard (maybe empty), or the failure. */
  stop(): Promise<{ text: string } | { error: string }>;
  /** Stops without words (✕, or the chat box went away). */
  cancel(): void;
};

/** The one recognition running on the phone, so a second start ends the first. */
let active: { cancel(): void } | null = null;

/** Whether the phone's own speech recognizer is actively listening right now. */
export function isPhoneRecognitionActive(): boolean {
  return active !== null;
}

/**
 * Starts the phone's recognizer. `onHeard` hears the words so far each time they change; the last ones may still change
 * until the phrase is over. `onEnded` hears when it stops by itself (a pause the recognizer took as the end, or an
 * error) with what it heard so far; Stop then answers the same words. Answers the recognition, or why it didn't start.
 */
export async function startPhoneRecognition(
  onEnded: (result: { text: string } | { error: string }) => void,
  onHeard: (words: string) => void = () => undefined,
): Promise<PhoneRecognition | { error: string }> {
  if (speech === null || !phoneRecognizerAvailable())
    return {
      error:
        'This phone has no speech recognizer Ghostex can use. Turn off Dictate on this phone in Settings › This phone › Dictation.',
    };
  active?.cancel();
  active = null;
  let permission: { granted: boolean };
  try {
    permission = await speech.requestPermissionsAsync();
  } catch {
    permission = { granted: false };
  }
  if (!permission.granted)
    return {
      error:
        "Ghostex needs the microphone and speech recognition to dictate on this phone. Allow them in the phone's settings.",
    };

  const finals: string[] = [];
  let interim = '';
  let failure: string | null = null;
  let ended = false;
  let cancelled = false;
  let settle: ((result: { text: string } | { error: string }) => void) | null = null;
  const heard = () =>
    [...finals, interim]
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .join(' ');
  const answer = (): { text: string } | { error: string } => {
    const text = heard();
    // Words heard before an error still count; an error with nothing heard is the answer.
    return failure !== null && text.length === 0 ? { error: failure } : { text };
  };
  const subscriptions: Subscription[] = [];
  const finish = () => {
    if (ended) return;
    ended = true;
    subscriptions.forEach((subscription) => subscription.remove());
    if (active === recognition) active = null;
    // A Stop still waiting hears nothing was kept; the caller ignores a cancelled run's answer.
    if (cancelled) {
      settle?.({ text: '' });
      return;
    }
    const result = answer();
    if (settle !== null) settle(result);
    else onEnded(result);
  };
  subscriptions.push(
    speech.addListener('result', (event) => {
      const text = event.results[0]?.transcript ?? '';
      if (event.isFinal) {
        if (text.trim().length > 0) finals.push(text);
        interim = '';
      } else interim = text;
      if (!ended) onHeard(heard());
    }),
    speech.addListener('error', (event) => {
      // Stopping, or a pause with nothing said, is not a failure the reader needs to hear about.
      if (event.error !== 'aborted' && event.error !== 'no-speech' && event.error !== 'speech-timeout')
        failure = event.message || "The phone's recognizer stopped.";
      finish();
    }),
    speech.addListener('end', finish),
  );
  const recognition = {
    cancel: () => {
      cancelled = true;
      try {
        speech.abort();
      } catch {
        // Already stopped.
      }
      finish();
    },
  };
  active = recognition;
  try {
    speech.start({
      lang: deviceLocale(),
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      // On the phone itself where it can (Works offline); the phone's speech service otherwise.
      requiresOnDeviceRecognition: phoneRecognizesOffline(),
    });
  } catch (error) {
    recognition.cancel();
    return { error: error instanceof Error ? error.message : "Couldn't start the phone's recognizer." };
  }
  return {
    stop: () =>
      new Promise((resolve) => {
        if (ended) {
          resolve(answer());
          return;
        }
        settle = resolve;
        try {
          speech.stop();
        } catch {
          finish();
        }
      }),
    cancel: recognition.cancel,
  };
}
