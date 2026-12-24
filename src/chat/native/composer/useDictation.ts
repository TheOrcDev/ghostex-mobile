/**
 * The composer's Dictate control: the microphone records to a file on the phone first and, after
 * Stop, the computer's gxserver keeps and transcribes it (`src/voice/dictation.ts`); the text is
 * typed into the draft at the caret. While it records or transcribes, a row above the box shows it
 * with an ✕ that cancels (the recording is kept as dismissed); a failure stays in that row with
 * Transcribe again; a long press on the microphone offers Transcribe previous.
 *
 * CDXC:SessionChat 2026-10-08 DECISION: User asked for voice input in the chat box, to the left of the Terminal View button, on the desktop and the phone (GPUI Kit's speech input, #3333, on the desktop). Pressing the microphone starts listening and pressing it again stops; recognized text is typed into the draft and never sent by itself.
 * CDXC:SessionChat 2026-10-08 SEE-ALSO: `apps/desktop/src/app/native_chat/dictation.rs` is the desktop's control.
 * CDXC:VoiceMode 2026-10-20 DECISION: User: "use grok bot's api for the dictation mic button" and "the one in the chat box just pastes whatever i say into the chat box". Dictate uses xAI speech-to-text through gxserver with the key kept on the computer, instead of the platform recognizer; the platform recognizer code was kept but unused (user: "keep but mark the old code as unused").
 * CDXC:Dictate 2026-12-03 DECISION: User (Q5444, Q5832 "sheet"): the platform recognizer is back as Settings › Voice › Dictate on this phone, off until the user turns it on (`voice/phoneDictation.ts` has the decision); while it is on, the microphone dictates on the phone. With it off, a computer that can't transcribe and has no Hex or Superwhisper gets the dictation choices sheet from the microphone (`PhoneDictationSheet.tsx`) in place of the Dictate card. Supersedes the unused `useSystemDictation` this file kept since 2026-10-20; the recognizer now lives in `voice/phoneDictation.ts`.
 * CDXC:VoiceMode 2026-11-05 DECISION: Each computer picks Dictate's engine (Local, OpenAI or xAI; Settings › Voice). The phone names what will transcribe wherever it shows Dictate, and on a missing local model offers its download and transcribes the kept recording once it is ready (the recording is never lost).
 * CDXC:VoiceMode 2026-10-20 SEE-ALSO: recording first and transcribing second, the Transcribing ✕, keeping cancelled recordings and Transcribe previous are the user's decision in the computer's `apps/desktop/src/app/voice_agent/dictation.rs`; the phone opens Transcribe previous on a long press (CDXC:SessionChat 2026-10-12 DECISION: actions open on a long press on the phone).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Share } from 'react-native';

import { GhostexNative, type LocalDictation } from '../../../../modules/ghostex-native/src';

import type { MachineConnectionTarget } from '../../../machines/credentials';
import { machineNameById } from '../../../machines/store';
import {
  dictationSupported,
  dismissDictation,
  dismissLocal,
  failureOf,
  forgetRecording,
  keptSentence,
  latestUntranscribed,
  localRecording,
  onWaitingChanged,
  readDictation,
  saveAndTranscribe,
  sendUnsent,
  startRecording,
  stopRecording,
  transcribeLatest,
  waitingRecordings,
  type DictationFailure,
  type Kept,
  type Transcription,
} from '../../../voice/dictation';
import { mightOfferDictationChoices, offersDictationChoices, type DictateEngine } from '../../../voice/dictateModel';
import { readDictateEngine, readDictateOverview } from '../../../voice/dictateSettings';
import { openHexSetup } from '../../../voice/hexSetup';
import {
  loadPhoneDictation,
  phoneRecognizerAvailable,
  setPhoneDictation,
  startPhoneRecognition,
  usePhoneDictationStore,
  type PhoneRecognition,
} from '../../../voice/phoneDictation';
import type { DictationTargets } from './dictationTarget';
import type { UserAction } from '../../rust/actions';
import { chatMachineLink } from '../../rust/machine-link';
import { setReadAloudDictating } from '../../../voice/readAloud';

/**
 * The switch for the Dictate control.
 *
 * CDXC:VoiceMode 2026-10-20 DECISION: The Dictate control is back on the phone, on Grok dictation (supersedes the 2026-10-09 decision that hid it on every OS until it was tested: the user asked for it to return with xAI speech-to-text). It shows only when the chat's computer lists the `voiceAgent` capability.
 * CDXC:SessionChat 2026-10-09 SEE-ALSO: the desktop's switch is `DICTATION_ENABLED` in `apps/desktop/src/app/native_chat/dictation.rs`.
 */
const DICTATION_ENABLED = true;

/**
 * `waiting`: a recording on this phone still waits for its words (offered with Transcribe).
 * `unavailable`: the computer said its engine can't transcribe yet, so nothing was recorded.
 */
export type DictationPhase =
  | 'idle'
  | 'starting'
  | 'recording'
  | 'transcribing'
  | 'failed'
  | 'waiting'
  | 'unavailable'
  /** Something no button retries: the microphone couldn't start, no words were heard, nothing waited. */
  | 'notice';

/** Why the computer's engine can't transcribe, as the unavailable card says it. */
export type DictationProblem = { code: string; message: string };

/** How long a press waits for the computer to confirm an engine it last said wasn't ready. */
const ENGINE_CHECK_MS = 3_000;
/** A recording this short is set aside when the engine turns out not ready; a longer one waits to be transcribed. */
const DISCARD_UNREADY_MS = 4_000;

/** `promise`'s answer, or `undefined` when it takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    void promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      },
    );
  });
}

/** How long a send the computer never answered waits before it goes again, try after try. */
const AUTO_RETRY_MS = [3_000, 6_000, 12_000, 20_000, 30_000, 60_000];
/** How often a recording the computer transcribes once Hex is ready is looked at while its card shows. */
const FOLLOW_MS = 3_000;

/** iOS's share sheet takes the audio file; React Native's Android share sends text only. */
const SHARE_AUDIO = Platform.OS === 'ios';

/**
 * Hex on the chat's computer isn't ready: the row's button opens Voice settings, where Install Hex
 * and the steps are.
 *
 * CDXC:Dictate 2026-11-08 DECISION: User (Q1709): our local engine is gone and Hex is the recommended engine, used for the phone's dictation too (the computer transcribes). Supersedes the Download (0.72 GB) button that fetched the local model.
 */
const SETTINGS_CODES: ReadonlySet<string> = new Set([
  'hexNotInstalled',
  'hexNotRunning',
  'hexNoModels',
  'hexModelNotReady',
  'hexVersion',
  'hexUnsupported',
  'superwhisperNotInstalled',
  'superwhisperUnsupported',
  'noKey',
  'keyUnreadable',
  'badKey',
]);

export type DictationFix = { kind: 'settings'; label: string };

/** `m:ss` for a recording's length. */
export function dictationClock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The chat a dictation is typed into: its core, and its question form boxes (`dictationTarget.ts`). */
export type DictationChat = {
  dispatch(action: UserAction): void;
  targets: DictationTargets | null;
};

/**
 * Dictate into a draft. The chat's core types the words (`insertDictation`): into the question
 * form box that had the keyboard when the recording started while that box still takes text, into
 * the chat box otherwise. `onError` gets a short message for a problem no row shows (no microphone
 * permission, nothing waiting for Transcribe previous).
 *
 * CDXC:VoiceMode 2026-11-09 WHY: A user lost recordings while the phone kept reconnecting ("not saving my audio is killer"). A recording the computer could not be reached for waits in the row as "Waiting for your computer" and goes again on its own (when the link comes back, and on a timer); leaving the chat keeps a recording (it is offered again, not dismissed); a recording still on the phone without its words is offered in the chat box ("Recording not transcribed") with Transcribe, Share (iPhone) and ✕ until its words are in a draft.
 * CDXC:Dictate 2026-11-10 WHY: "In a draft" is the core's answer (`dictationInserted`), not the request: the phone used to forget a recording as soon as it had asked for its words to be typed, so words the core then refused (their form had just been sent) left nothing to transcribe again. This hook only hands the words over. The chat's host takes the answer (it holds the chat box's text, and is there when no chat box is drawn) and a recording's one request is kept for the whole phone in `voice/dictation.ts`; the row hears from there when a request ended without the words in a draft, and the recording waits again.
 */
export function useDictation(
  machine: MachineConnectionTarget | null,
  onError: (message: string) => void,
  chat: DictationChat,
) {
  const { dispatch, targets } = chat;
  /** "Dictate on this phone" (Settings › Voice): the phone's recognizer types the words, not the computer. */
  const onPhone = usePhoneDictationStore((state) => state.enabled);
  const [available, setAvailable] = useState(
    () =>
      DICTATION_ENABLED &&
      (dictationSupported(machine) || (usePhoneDictationStore.getState().enabled && phoneRecognizerAvailable())),
  );
  /** The dictation choices sheet is open (the computer has no Hex or Superwhisper). */
  const [choices, setChoices] = useState(false);
  /** The phone's recognition while it listens (Dictate on this phone). */
  const phoneRun = useRef<PhoneRecognition | null>(null);
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [failure, setFailure] = useState<DictationFailure | null>(null);
  /** A recording on this phone still waiting for its words, offered while nothing else runs. */
  const [waiting, setWaiting] = useState<LocalDictation | null>(null);
  /** What will transcribe on the chat's computer (`/api/readDictateEngine`); null on older computers. */
  const [engine, setEngine] = useState<DictateEngine | null>(null);
  const engineRef = useRef<DictateEngine | null>(null);
  engineRef.current = engine;
  /** The engine answer that kept the microphone from recording (`unavailable`). */
  const [unavailable, setUnavailable] = useState<DictateEngine | null>(null);
  /**
   * What the `notice` card says.
   *
   * CDXC:Dictate 2026-11-13 DECISION: User (Q2916 "card"): a refused microphone and "nothing heard" show as the Dictate card above the chat box, which stays until dismissed, instead of a toast that is gone in seconds.
   */
  const [notice, setNotice] = useState<DictationProblem | null>(null);
  /** The recording the microphone is writing, for the waveform. */
  const [liveRecording, setLiveRecording] = useState<string | null>(null);
  /** The words heard so far, while the phone's recognizer or the computer's engine (Hex) gives them. */
  const [heard, setHeard] = useState('');
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const phaseRef = useRef<DictationPhase>('idle');
  phaseRef.current = phase;
  /** One per run: a cancel flips it and remembers the computer's id to dismiss. */
  const run = useRef<{ cancelled: boolean; serverId: string | null }>({ cancelled: false, serverId: null });
  /** False once the chat box is gone: results stop touching it, and nothing is dismissed for that. */
  const mounted = useRef(true);
  /** The recording the microphone is writing now. */
  const recordingId = useRef<string | null>(null);
  const callbacks = useRef({ onError });
  callbacks.current = { onError };
  /** How many times the recording in the row went again on its own, so the waits keep growing across tries. */
  const autoTries = useRef<{ id: string; count: number }>({ id: '', count: 0 });

  /** Asks the computer what will transcribe now; answers it too. `prepare`: the microphone was pressed. */
  const refreshEngine = useCallback(
    async (prepare = false): Promise<DictateEngine | null> => {
      if (machine === null) return null;
      const next = await readDictateEngine(machine, prepare);
      if (mounted.current) setEngine(next);
      return next;
    },
    [machine],
  );

  /** Looks for a recording on this phone still waiting for its words. */
  const refreshWaiting = useCallback(async () => {
    if (machine === null) return;
    const found = (await waitingRecordings())[0] ?? null;
    if (mounted.current) setWaiting(found);
  }, [machine]);

  useEffect(() => {
    setEngine(null);
    if (available) void refreshEngine();
  }, [available, refreshEngine]);

  useEffect(() => {
    void loadPhoneDictation();
  }, []);

  useEffect(() => {
    if (!DICTATION_ENABLED || machine === null) {
      setAvailable(false);
      return undefined;
    }
    const link = chatMachineLink(machine);
    // The phone's own recognizer needs no computer that dictates.
    const refresh = () => setAvailable(dictationSupported(machine) || (onPhone && phoneRecognizerAvailable()));
    refresh();
    void link.route().then(refresh, refresh);
    return link.onRouteChange(refresh);
  }, [machine, onPhone]);

  // A recording left from before (the chat closed, the app restarted, a send that never went) is offered while the row is free.
  useEffect(() => {
    if (available && phase === 'idle') void refreshWaiting();
  }, [available, phase, refreshWaiting]);

  // A recording waits again, or no longer does (`voice/dictation.ts`): whichever chat box is on
  // screen then shows it, not only the one that asked for its words.
  useEffect(() => {
    if (!available) return undefined;
    return onWaitingChanged(() => {
      if (phaseRef.current === 'idle') void refreshWaiting();
    });
  }, [available, refreshWaiting]);

  // Read aloud keeps quiet while the microphone records (the core's `setDictating`), so the
  // recording never takes in the phone's own voice; transcribing no longer listens.
  const recording = phase === 'starting' || phase === 'recording';
  useEffect(() => {
    if (!recording) return undefined;
    setReadAloudDictating(true);
    return () => setReadAloudDictating(false);
  }, [recording]);

  // The form box a recording was aimed at is its target until its first words are back; whatever
  // arrives after the row left that run (a failure, ✕, a later Transcribe) is the chat box's.
  const running = recording || phase === 'transcribing';
  useEffect(() => {
    if (!running) targets?.release();
  }, [running, targets]);

  // The recording row's clock.
  useEffect(() => {
    if (phase !== 'recording') return undefined;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [phase]);

  // Leaving the chat keeps a recording still running: it is closed and offered again in the chat box.
  // A transcription under way carries on; its recording stays on the phone until its words are in a draft.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // The phone's recognizer keeps no recording to offer again: it stops with the chat box.
      if (phoneRun.current !== null) {
        phoneRun.current.cancel();
        phoneRun.current = null;
      } else if (phaseRef.current === 'recording' || phaseRef.current === 'starting') void stopRecording(false);
    };
  }, []);

  // The box a run was aimed at is released with the chat box too (a question card takes its place
  // while the form stays), so no box stays marked for a run nothing shows any more.
  useEffect(() => () => targets?.release(), [targets]);

  /** Asks the core to type `dictated`, the words of recording `id`, into the run's target. */
  const insert = useCallback(
    (dictated: string, id: string) => {
      const words = dictated.trim();
      if (words.length === 0) {
        void forgetRecording(id);
        return;
      }
      // The question form box the recording started in; the core checks that it still takes text.
      // The host adds the chat box as it is now, which takes the words when the form box does not.
      const box = targets?.target() ?? null;
      const shown = box === null ? null : (targets?.placeIn(box) ?? null);
      dispatch({
        type: 'insertDictation',
        text: words,
        // Transcribe previous can come back without the recording's id: nothing is kept for it then.
        ...(id.length > 0 ? { id } : {}),
        ...(box === null ? {} : { form: box.form, slot: box.slot }),
        ...(shown === null ? {} : { shown: shown.text, shownStart: shown.start, shownEnd: shown.end }),
      });
    },
    [dispatch, targets],
  );

  const settle = useCallback(
    (current: { cancelled: boolean }, result: Transcription | null) => {
      if (current.cancelled || result === null) return;
      if (result.kind === 'nothing' && result.id) void forgetRecording(result.id);
      // Gone: the words wait on the computer and the recording on the phone, offered when the chat opens again.
      if (!mounted.current) return;
      if (result.kind === 'text') {
        setPhase('idle');
        insert(result.text, result.id);
      } else if (result.kind === 'nothing') {
        if (result.message) {
          const heard = result.message.startsWith('No words');
          setNotice({ code: heard ? 'nothingHeard' : 'nothingWaiting', message: result.message });
          setPhase('notice');
        } else setPhase('idle');
      } else {
        const { kind: _kind, ...failed } = result;
        setFailure(failed);
        setPhase('failed');
        // The engine line follows (Hex closed, a key missing).
        void refreshEngine();
      }
    },
    [insert, machine, refreshEngine],
  );

  const transcribeKept = useCallback(
    async (kept: Kept | null, quiet = false) => {
      if (machine === null) return;
      // Another recording than the one just made shows none of its words.
      if (phaseRef.current !== 'recording' && phaseRef.current !== 'transcribing') setHeard('');
      const current = { cancelled: false, serverId: kept?.kind === 'server' ? kept.id : null };
      run.current = current;
      if (!quiet) {
        setFailure(null);
        setWaiting(null);
        setPhase('transcribing');
      }
      const result =
        kept === null
          ? await transcribeLatest(machine, () => current.cancelled)
          : await saveAndTranscribe(
              machine,
              kept,
              () => current.cancelled,
              (id) => {
                current.serverId = id;
              },
            );
      // A tap (Transcribe again, ✕, a new recording) took over while a quiet retry ran.
      if (quiet && run.current !== current) return;
      settle(current, result);
    },
    [machine, settle],
  );

  // A send the computer never answered (a dropped link) goes again on its own: when the link comes back and on a timer.
  const retryable = phase === 'failed' && failure !== null && failure.code === null && failure.kept.kind === 'local';
  useEffect(() => {
    if (!retryable || machine === null || failure === null) return undefined;
    const kept = failure.kept;
    if (kept.kind !== 'local') return undefined;
    if (autoTries.current.id !== kept.recording.id) autoTries.current = { id: kept.recording.id, count: 0 };
    let timer: ReturnType<typeof setTimeout> | null = null;
    let busy = false;
    let live = true;
    const again = async () => {
      if (!live || busy || phaseRef.current !== 'failed') return;
      busy = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      await transcribeKept(kept, true);
      busy = false;
      // Still waiting with the same failure: the next try is a little later each time, at most a minute apart.
      if (live && phaseRef.current === 'failed') schedule();
    };
    const schedule = () => {
      const tries = autoTries.current;
      const delay = AUTO_RETRY_MS[Math.min(tries.count, AUTO_RETRY_MS.length - 1)];
      tries.count += 1;
      timer = setTimeout(() => void again(), delay);
    };
    schedule();
    const link = chatMachineLink(machine);
    const unsubscribe = link.onRouteChange(() => void again());
    const connected = GhostexNative.addListener('onConnectionState', (event) => {
      if (event.machineId === machine.id && event.state === 'connected') void again();
    });
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
      unsubscribe();
      connected.remove();
    };
    // The kept recording is the failure's; a new failure object restarts the ladder.
  }, [retryable, failure, machine, transcribeKept]);

  // Hex wasn't ready on the computer, which transcribes the recording by itself once it is: the
  // words are typed in then, while this card still shows (`follow` in the desktop's
  // voice_agent/dictation.rs).
  const followed = phase === 'failed' && failure !== null && failure.waitsForHex ? failure : null;
  useEffect(() => {
    if (followed === null || machine === null) return undefined;
    const { kept } = followed;
    const id = kept.kind === 'local' ? kept.recording.id : kept.id;
    let busy = false;
    let live = true;
    const look = async () => {
      if (busy) return;
      busy = true;
      const found = await readDictation(machine, id);
      busy = false;
      if (!live || found === null || phaseRef.current !== 'failed') return;
      if (found.status === 'transcribed') {
        clearInterval(timer);
        // Its text is there already, so this only fetches it and types it in.
        void transcribeKept(kept, true);
      } else if (found.status === 'failed') {
        const now = failureOf(found, kept);
        if (now.message !== followed.message || !now.waitsForHex) setFailure(now);
      }
    };
    const timer = setInterval(() => void look(), FOLLOW_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [followed, machine, transcribeKept]);

  /** Sets a phone recording aside as dismissed: the computer keeps it (Dictation history) once it can be sent. */
  const dismissKeptLocal = useCallback(
    async (local: LocalDictation) => {
      if (machine === null) return;
      const dismissed = await dismissLocal(local);
      void saveAndTranscribe(
        machine,
        { kind: 'local', recording: dismissed },
        () => true,
        () => undefined,
      );
    },
    [machine],
  );

  /** What the phone's recognizer heard: typed into the draft, or a Dictate card for why not. */
  const settlePhone = useCallback(
    (current: { cancelled: boolean }, result: { text: string } | { error: string }) => {
      phoneRun.current = null;
      if (current.cancelled || !mounted.current) return;
      if ('error' in result) {
        setNotice({ code: 'micUnavailable', message: result.error });
        setPhase('notice');
      } else if (result.text.trim().length === 0) {
        setNotice({ code: 'nothingHeard', message: 'No words were heard.' });
        setPhase('notice');
      } else {
        setPhase('idle');
        insert(result.text, '');
      }
    },
    [insert],
  );

  /** Dictate on this phone: the phone's recognizer listens until Stop (or until it stops by itself). */
  const startOnPhone = useCallback(
    async (current: { cancelled: boolean }) => {
      let endedEarly: { text: string } | { error: string } | null = null;
      let listening = false;
      const started = await startPhoneRecognition(
        (result) => {
          if (listening) settlePhone(current, result);
          else endedEarly = result;
        },
        (words) => {
          if (run.current === current && !current.cancelled && mounted.current) setHeard(words);
        },
      );
      if ('error' in started) {
        if (run.current !== current || current.cancelled) return;
        setNotice({ code: 'micUnavailable', message: started.error });
        setPhase('notice');
        return;
      }
      if (run.current !== current || current.cancelled) {
        started.cancel();
        return;
      }
      if (endedEarly !== null) {
        settlePhone(current, endedEarly);
        return;
      }
      listening = true;
      phoneRun.current = started;
      const began = Date.now();
      setStartedAt(began);
      setNow(began);
      setPhase('recording');
    },
    [settlePhone],
  );

  const stop = useCallback(async () => {
    // Shown at once, so a second tap while the file closes does not stop it twice.
    setPhase('transcribing');
    setLiveRecording(null);
    const phone = phoneRun.current;
    if (phone !== null) {
      const current = run.current;
      settlePhone(current, await phone.stop());
      return;
    }
    let recording = await stopRecording(false);
    // The recorder had already stopped (a microphone that went away, a reload): its file is still here.
    if (recording === null && recordingId.current !== null) recording = await localRecording(recordingId.current);
    recordingId.current = null;
    if (recording === null) {
      setPhase('idle');
      return;
    }
    await transcribeKept({ kind: 'local', recording });
  }, [transcribeKept, settlePhone]);

  /**
   * The computer can't transcribe and has no Hex or Superwhisper: the dictation choices sheet opens instead of the
   * Dictate card (true). Asks the computer where Hex and Superwhisper stand when the engine's answer alone can't say.
   */
  const offerChoices = useCallback(
    async (answer: DictateEngine, current: { cancelled: boolean }): Promise<boolean> => {
      if (machine === null) return false;
      // Ghostex is setting Hex up there: how far it is, instead of what to pick.
      if (typeof answer.setupPercent === 'number') {
        dispatch({ type: 'dictationAnchor', clear: true });
        setPhase('idle');
        void openHexSetup(machine);
        return true;
      }
      if (!mightOfferDictationChoices(answer)) return false;
      const overview = (await within(readDictateOverview(machine), ENGINE_CHECK_MS)) ?? null;
      // Another press or ✕ took over meanwhile: nothing more to show for this one.
      if (run.current !== current || current.cancelled) return true;
      if (!offersDictationChoices(answer, overview)) return false;
      dispatch({ type: 'dictationAnchor', clear: true });
      setPhase('idle');
      if (mounted.current) setChoices(true);
      return true;
    },
    [machine, dispatch],
  );

  const start = useCallback(async () => {
    if (machine === null) return;
    // Not while a private secret card's field has the keyboard (`SecretField` in dictationTarget.ts).
    if (targets?.secretFocused()) {
      setNotice({
        code: 'secretCard',
        message: 'Dictate is off while you type in a private card. Type or paste the secret instead.',
      });
      setPhase('notice');
      return;
    }
    const current = { cancelled: false, serverId: null };
    run.current = current;
    // Decided now, at the press: a box touched while it records does not move the words, and they
    // go over the selection (or at the caret) the box has now while its text stays the same.
    targets?.aimAtFocused();
    dispatch({ type: 'dictationAnchor' });
    setFailure(null);
    setWaiting(null);
    setUnavailable(null);
    setNotice(null);
    setChoices(false);
    setHeard('');
    setPhase('starting');
    if (usePhoneDictationStore.getState().enabled) {
      await startOnPhone(current);
      return;
    }
    // What transcribes may have changed on the computer since the chat opened; the press also lets
    // it open a closed Hex while the user speaks.
    const check = refreshEngine(true);
    // The computer last said it can't transcribe: nothing is recorded until it says otherwise.
    const known = engineRef.current;
    if (known !== null && !known.ready) {
      const fresh = await within(check, ENGINE_CHECK_MS);
      if (run.current !== current) return;
      if (fresh === undefined || (fresh !== null && !fresh.ready)) {
        const answer = fresh ?? known;
        if (await offerChoices(answer, current)) return;
        setUnavailable(answer);
        setPhase('unavailable');
        return;
      }
    }
    // A recording the phone was still writing when this chat box was made (the app reloaded) is closed and kept, not dismissed.
    await GhostexNative.dictationRecordStop(false).catch(() => null);
    // Recordings an earlier run could not hand over go now, off the path of this one.
    void sendUnsent(machine);
    const started = await startRecording(
      (message) => {
        // The microphone went away: what was recorded so far is transcribed.
        callbacks.current.onError(`${message} What was recorded so far is being transcribed.`);
        if (phaseRef.current === 'recording') void stop();
      },
      machine,
      (words) => {
        if (run.current === current && !current.cancelled && mounted.current) setHeard(words);
      },
    );
    if ('error' in started) {
      setNotice({ code: 'micUnavailable', message: started.error });
      setPhase('notice');
      return;
    }
    recordingId.current = started.id;
    if (current.cancelled) {
      const recording = await stopRecording(true);
      recordingId.current = null;
      if (recording !== null)
        void saveAndTranscribe(
          machine,
          { kind: 'local', recording },
          () => true,
          () => undefined,
        );
      return;
    }
    const began = Date.now();
    setStartedAt(began);
    setNow(began);
    setLiveRecording(started.id);
    setPhase('recording');
    // The answer came after the microphone opened and says the engine can't transcribe: a moment's
    // recording is set aside and the card says why; a longer one is kept to transcribe once it can.
    void check.then(async (fresh) => {
      if (fresh === null || fresh.ready || run.current !== current || phaseRef.current !== 'recording') return;
      const recording = await stopRecording(false);
      recordingId.current = null;
      setLiveRecording(null);
      if (!mounted.current) return;
      if (recording === null || Date.now() - began < DISCARD_UNREADY_MS) {
        if (recording !== null) await dismissKeptLocal(recording);
        if (await offerChoices(fresh, current)) return;
        setUnavailable(fresh);
        setPhase('unavailable');
        return;
      }
      // The computer takes it: it says what is missing, and transcribes it by itself once Hex is ready.
      await transcribeKept({ kind: 'local', recording });
    });
  }, [machine, stop, refreshEngine, targets, dismissKeptLocal, dispatch, startOnPhone, offerChoices, transcribeKept]);

  /** The microphone button: start, or stop and transcribe. */
  const toggle = useCallback(async () => {
    if (phaseRef.current === 'recording') await stop();
    else if (['idle', 'failed', 'unavailable', 'notice'].includes(phaseRef.current)) await start();
  }, [start, stop]);

  /** ✕: a recording stops and is kept as dismissed; a transcription is dismissed; a failure or waiting recording is set aside the same way. */
  const cancel = useCallback(async () => {
    const current = run.current;
    const was = phaseRef.current;
    const failed = failure;
    const offered = waiting;
    current.cancelled = true;
    dispatch({ type: 'dictationAnchor', clear: true });
    setPhase('idle');
    setFailure(null);
    setWaiting(null);
    setUnavailable(null);
    setNotice(null);
    setLiveRecording(null);
    // The phone's recognizer keeps nothing to set aside: it stops and its words are dropped.
    const phone = phoneRun.current;
    if (phone !== null) {
      phoneRun.current = null;
      phone.cancel();
      return;
    }
    if (machine === null) return;
    if (was === 'recording') {
      const recording = await stopRecording(true);
      recordingId.current = null;
      if (recording !== null) await dismissKeptLocal(recording);
    } else if (was === 'transcribing' && current.serverId !== null) {
      void dismissDictation(machine, current.serverId);
      void forgetRecording(current.serverId);
    } else if (was === 'failed' && failed !== null) {
      if (failed.kept.kind === 'local') await dismissKeptLocal(failed.kept.recording);
      else {
        void dismissDictation(machine, failed.kept.id);
        void forgetRecording(failed.kept.id);
      }
    } else if (offered !== null) {
      await dismissKeptLocal(offered);
    }
    // The row is free again: the next recording still waiting shows at once, not only when the chat opens again.
    await refreshWaiting();
  }, [machine, failure, waiting, dismissKeptLocal, refreshWaiting, dispatch]);

  const retry = useCallback(async () => {
    if (failure !== null) await transcribeKept(failure.kept);
    else if (waiting !== null) await transcribeKept({ kind: 'local', recording: waiting });
  }, [failure, waiting, transcribeKept]);

  const transcribePrevious = useCallback(async () => {
    if (!['idle', 'failed', 'notice', 'unavailable'].includes(phaseRef.current)) return;
    await transcribeKept(null);
  }, [transcribeKept]);

  /** The recording the row is about, when this phone has its audio (for Share). */
  const local: LocalDictation | null =
    phase === 'failed' && failure?.kept.kind === 'local' ? failure.kept.recording : phase === 'idle' ? waiting : null;

  /** Share: the recording's audio file, to save it or send it somewhere else (iPhone). */
  const share = useCallback(async () => {
    if (local === null) return;
    try {
      await Share.share({ url: `file://${local.path}`, title: 'Dictation recording' });
    } catch {
      callbacks.current.onError("Couldn't share the recording.");
    }
  }, [local]);

  const fix: DictationFix | null =
    failure !== null && failure.code !== null && (SETTINGS_CODES.has(failure.code) || failure.code === 'notReady')
      ? { kind: 'settings', label: 'Open settings' }
      : null;
  const failureText = failure?.message ?? null;

  /** What Transcribe previous would take, asked fresh (for the long-press menu). */
  const previous = useCallback(async () => (machine === null ? null : latestUntranscribed(machine)), [machine]);

  /** The sheet's Use this phone: Dictate on this phone goes on (Settings › Voice) and the microphone listens at once. */
  const dictateOnPhone = useCallback(async () => {
    setChoices(false);
    await setPhoneDictation(true);
    await start();
  }, [start]);

  const closeChoices = useCallback(() => setChoices(false), []);

  const shownPhase: DictationPhase = phase === 'idle' && waiting !== null ? 'waiting' : phase;
  return {
    available,
    /** Dictate on this phone is on: the phone's recognizer types the words. */
    onPhone,
    /** The dictation choices sheet is open. */
    choices,
    closeChoices,
    dictateOnPhone,
    phase: shownPhase,
    listening: phase === 'recording' || phase === 'starting',
    failure: failureText,
    /** The computer could not be reached; the row says it goes again on its own. */
    retrying: retryable,
    /** How long the recording offered in the row is. */
    waitingMs: shownPhase === 'waiting' ? (waiting?.durationMs ?? 0) : 0,
    /** Share shows for a recording this phone has (iPhone; Android's share sheet takes no files from here). */
    canShare: SHARE_AUDIO && local !== null,
    elapsedMs: phase === 'recording' ? Math.max(0, now - startedAt) : 0,
    /** What will transcribe ("Hex, Parakeet v3"), or null when the computer doesn't say. */
    engine,
    /** False when the computer said its engine can't transcribe yet: the microphone shows greyed. */
    ready: onPhone || engine === null || engine.ready,
    /** The answer that kept the microphone from recording, while the unavailable card shows. */
    unavailable: phase === 'unavailable' ? unavailable : null,
    notice: phase === 'notice' ? notice : null,
    /** The words heard so far, shown until the finished text is typed in; empty when nothing gives them. */
    heard: phase === 'recording' || phase === 'transcribing' ? heard : '',
    /** What became of the failed recording ("Your recording is safe in Past recordings."). */
    kept: failure === null ? null : keptSentence(failure),
    recordingId: phase === 'recording' ? liveRecording : null,
    fix,
    toggle,
    cancel,
    retry,
    share,
    transcribePrevious,
    previous,
  };
}
