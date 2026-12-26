/**
 * Settings › Voice Agent's reads and saves of the voice agent settings, per computer id: the one read or save in flight
 * (with its deadline), the writes not settled yet, the notice after a save whose outcome is unclear, the read-out
 * levels such a save may still write, and the last settings the phone really read from the computer. It lives here
 * rather than in the page (screens/settings/VoiceAgentPage.tsx), so closing and reopening Settings › Voice Agent or switching
 * computers never drops it; an app restart loses it. The page starts reads and saves here and draws what this holds.
 *
 * CDXC:VoiceMode 2026-11-26 DECISION: User: each computer's voice agent save state is kept in one place outside Settings › Voice: the read or save in flight and its deadline, the save the computer may still write, the notice after an unclear save, and the settings last read from the computer. An unclear save is recorded for its computer even when the page was closed or shows another computer meanwhile; reopening the page shows the notice, and a page reopened while a save or read is in flight stays locked, picker included, until that operation is answered or its deadline passes.
 * WHY: the page dropped what happened while it was closed, so leaving Settings › Voice Agent before a save's outcome lost the notice, and a reopened page let the user switch computers while the save was still in flight.
 */

import type { VoiceAgentLanguage, VoiceAgentReadOut, VoiceCallMode, VoiceReadOutKind } from './conversation';

/** What a read of the computer's voice agent settings returned (`readComputerCallMode` in conversation.ts). */
export type VoiceAgentRead = {
  mode: VoiceCallMode;
  /** `null`: an older gxserver without "Answer when I say …". */
  waitForReply: boolean | null;
  /** `null`: a computer too old to have a language setting and turn words per language. */
  agentLanguage: VoiceAgentLanguage | null;
  /** `null`: a computer without read-out settings. */
  readOut: VoiceAgentReadOut | null;
};

/**
 * The longest one read or save waits for its answer. The request's own time limit (`READ_TIMEOUT_MS`, 15 s, in
 * conversation.ts) covers only its HTTP exchange; reaching the computer before it (the connection, the forward, a
 * repair) has none, so this bounds the whole operation and with it the lock on the page and the computer picker.
 */
export const VOICE_AGENT_ANSWER_DEADLINE_MS = 20_000;

/**
 * The answers to a save that are not the computer's refusal, so the change may have been written or may still be
 * written: the phone's own sentences for a request that ran out of `READ_TIMEOUT_MS`, was lost, or got an answer it
 * could not read (`timeoutMessage`, `unreachableMessage` and `attemptOnce` in chat/rust/machine-link.ts; the catch in
 * conversation.ts's save helpers), and gxserver's for a desktop app that had the change and did not confirm it in
 * time or went away (`RendererCommandError::timeout` and `::disconnected`, server/src/events.rs). Every other answer is
 * gxserver's own refusal. The save helpers answer only a sentence, so these are matched by their text; a sentence
 * changed there makes that answer a refusal here again.
 */
const UNCLEAR_SAVE_ANSWERS: readonly RegExp[] = [
  /^Ghostex on .+ didn't answer in time\.$/,
  /^Couldn't reach Ghostex on .+; try again in a moment\.$/,
  /^Ghostex on .+ sent an answer the phone couldn't read\.$/,
  /^Ghostex on the computer didn't answer properly\./,
  /^Couldn't reach your computer\.$/,
  /^Timed out waiting \d+ms for renderer command /,
  /^The renderer disconnected before it answered renderer command /,
];

/** A read's outcome: the settings read, or why not (`null`: no answer within `VOICE_AGENT_ANSWER_DEADLINE_MS`). */
export type VoiceAgentReadOutcome = { read: VoiceAgentRead } | { error: string | null };

/**
 * A save's outcome: saved, refused by the computer (its reason), or unclear (`answer`: the answer that leaves it
 * unclear, `null` when none came within `VOICE_AGENT_ANSWER_DEADLINE_MS`).
 */
export type VoiceAgentSaveOutcome =
  | { kind: 'saved' }
  | { kind: 'refused'; error: string }
  | { kind: 'unclear'; answer: string | null };

/** The one read or save in flight on a computer; `outcome` settles with its answer or at its deadline. */
export type VoiceAgentOperation =
  | { kind: 'read'; outcome: Promise<VoiceAgentReadOutcome> }
  | { kind: 'save'; outcome: Promise<VoiceAgentSaveOutcome> };

/**
 * A save of the language or of turn words whose outcome is unclear. gxserver writes a language's turn words as the
 * whole list of every language, so such a save may have landed on another language's list, and the phone cannot know
 * where; the notice shows the lists to check. It stays until the user closes it.
 */
export type UnclearChange = {
  /** The language whose turn words the save sent, or for a language save the language calls speak with it. */
  target: string;
  /** The language settings last read from the computer before the save (`Last read`), never values the phone sent. */
  lastRead: VoiceAgentLanguage;
  /**
   * The settings read since the save (`Saved now`); null until the computer has been read again. The page presents
   * them as current only while its controls show this very read.
   */
  savedNow: VoiceAgentRead | null;
};

/**
 * One read-out kind's saves on a computer: the levels of saves whose outcome is unclear (`unclear`: gxserver may still
 * write them, in any order, at any time), the level the user chose last (`chosen`: the last save that was written or may
 * have been), and, once a read showed an unclear write landing on a level other than `chosen`, that level
 * (`overtaken`: an earlier change was applied after the user's).
 */
export type ReadOutWrites = { unclear: string[]; chosen?: string; overtaken?: string };

type ComputerSaves = {
  operation?: VoiceAgentOperation;
  /** The last save until the phone's request for it has ended (answered or failed), whatever the page did meanwhile. */
  unsettled?: Promise<void>;
  unclear?: UnclearChange;
  /** Per read-out kind, the writes whose outcome is unclear and what the user chose last (`ReadOutWrites`). */
  readOutWrites?: Partial<Record<VoiceReadOutKind, ReadOutWrites>>;
  /** What the last read within its deadline returned. */
  read?: VoiceAgentRead;
};

const computers = new Map<string, ComputerSaves>();

function savesOf(id: string): ComputerSaves {
  let saves = computers.get(id);
  if (saves === undefined) {
    saves = {};
    computers.set(id, saves);
  }
  return saves;
}

/** `answer`, or `undefined` when it has not come within `VOICE_AGENT_ANSWER_DEADLINE_MS` or failed without one. */
function withinDeadline<T>(answer: Promise<T>): Promise<T | undefined> {
  const { promise, resolve } = Promise.withResolvers<T | undefined>();
  const timer = setTimeout(() => resolve(undefined), VOICE_AGENT_ANSWER_DEADLINE_MS);
  void answer.then(
    (value) => {
      clearTimeout(timer);
      resolve(value);
    },
    () => {
      clearTimeout(timer);
      resolve(undefined);
    },
  );
  return promise;
}

/** Only one operation per computer, and none while a save may still be written: the page never starts another. */
function assertFree(id: string, saves: ComputerSaves): void {
  if (saves.operation !== undefined || saves.unsettled !== undefined) {
    throw new Error(`voiceAgentSaves: computer ${id} already has a read or save in flight`);
  }
}

/** The read or save in flight on computer `id`, until it is answered or its deadline passes. */
export function voiceAgentOperation(id: string): VoiceAgentOperation | undefined {
  return computers.get(id)?.operation;
}

/** Settles once computer `id`'s last save has really ended; `undefined` when none is pending. */
export function voiceAgentUnsettledWrite(id: string): Promise<void> | undefined {
  return computers.get(id)?.unsettled;
}

/** Computer `id`'s unclear change, until the user closes its notice. */
export function voiceAgentUnclearChange(id: string): UnclearChange | undefined {
  return computers.get(id)?.unclear;
}

/**
 * Computer `id`'s read-out saves by kind (`ReadOutWrites`), for this app run: an unclear write stays until a read shows
 * its level, whatever was saved or read meanwhile. The phone cannot tell when or whether gxserver writes it.
 *
 * CDXC:VoiceMode 2026-11-28 WHY: a save that ends with gxserver's renderer timeout (503) leaves the desktop's command queued, and the desktop applies it whenever it gets to it: after the read Try again makes, and after a later save of the same kind that succeeded, which it then overwrites. A read shows only the value saved at that moment and proves no write landed: the value can be the one from before. The page still ends its entry for a level when a read shows that level, so with the same level queued twice it can show that level as settled too early; that stays a known limit. Until a read shows the level the page never presents that kind's level as settled; if the late write landed on another level than the user's last choice, the page says an earlier change was applied after theirs, so they can set it again. Nothing is re-sent on the user's behalf. Only gxserver or the desktop settling the queued command could close this.
 */
export function voiceAgentReadOutWrites(id: string): Partial<Record<VoiceReadOutKind, ReadOutWrites>> {
  return computers.get(id)?.readOutWrites ?? {};
}

/** Closes computer `id`'s notice. */
export function closeVoiceAgentNotice(id: string): void {
  const saves = computers.get(id);
  if (saves !== undefined) saves.unclear = undefined;
}

/**
 * Reads computer `id`'s settings through `read`. An answer within the deadline becomes the computer's last read and
 * its unclear change's `Saved now`. Call it only while the computer has nothing in flight and no unsettled save.
 */
export function startVoiceAgentRead(
  id: string,
  read: () => Promise<VoiceAgentRead | { error: string }>,
): Promise<VoiceAgentReadOutcome> {
  const saves = savesOf(id);
  assertFree(id, saves);
  const outcome = withinDeadline(read()).then((answer): VoiceAgentReadOutcome => {
    saves.operation = undefined;
    if (answer === undefined) return { error: null };
    if ('error' in answer) return { error: answer.error };
    saves.read = answer;
    if (saves.unclear !== undefined) saves.unclear = { ...saves.unclear, savedNow: answer };
    const writes = saves.readOutWrites;
    const levels = answer.readOut?.levels;
    if (writes !== undefined && levels !== undefined) {
      for (const [kind, entry] of Object.entries(writes) as [VoiceReadOutKind, ReadOutWrites][]) {
        const level = levels[kind];
        if (entry.unclear.includes(level)) {
          // That write landed: everything saved later is ordered after it.
          entry.unclear = entry.unclear.filter((asked) => asked !== level);
          if (entry.chosen !== undefined && entry.chosen !== level) entry.overtaken = level;
        }
        if (level === entry.chosen) entry.overtaken = undefined;
      }
    }
    return { read: answer };
  });
  saves.operation = { kind: 'read', outcome };
  return outcome;
}

/**
 * Saves on computer `id` through `write`, which answers null when saved and a sentence otherwise. `turnWordsLanguage`
 * is set for a save of the language or of turn words: the language whose turn words it concerns. `readOut` is set for
 * a save of one read-out level. Its outcome is recorded here whether or not a page still waits for it: an unclear
 * outcome of a language or turn word save opens the notice, with the last read as `Last read`; a read-out save that
 * was written or may have been becomes that kind's `chosen` level, and an unclear one is added to its `unclear`
 * writes (`voiceAgentReadOutWrites`). Call it only while the computer has nothing in flight and no unsettled save.
 */
export function startVoiceAgentSave(
  id: string,
  write: () => Promise<string | null>,
  turnWordsLanguage?: string,
  readOut?: { kind: VoiceReadOutKind; level: string },
): Promise<VoiceAgentSaveOutcome> {
  const saves = savesOf(id);
  assertFree(id, saves);
  const lastRead = saves.read?.agentLanguage ?? null;
  const written = write();
  const ended = () => {
    if (saves.unsettled === unsettled) saves.unsettled = undefined;
  };
  const unsettled: Promise<void> = written.then(ended, ended);
  saves.unsettled = unsettled;
  const outcome = withinDeadline(written).then((answer): VoiceAgentSaveOutcome => {
    saves.operation = undefined;
    if (answer === null) {
      if (readOut !== undefined) readOutWritesOf(saves, readOut.kind).chosen = readOut.level;
      return { kind: 'saved' };
    }
    if (answer !== undefined && !UNCLEAR_SAVE_ANSWERS.some((pattern) => pattern.test(answer))) {
      return { kind: 'refused', error: answer };
    }
    if (turnWordsLanguage !== undefined && lastRead !== null) {
      saves.unclear = { target: turnWordsLanguage, lastRead, savedNow: null };
    }
    if (readOut !== undefined) {
      const entry = readOutWritesOf(saves, readOut.kind);
      entry.chosen = readOut.level;
      if (!entry.unclear.includes(readOut.level)) entry.unclear.push(readOut.level);
    }
    return { kind: 'unclear', answer: answer ?? null };
  });
  saves.operation = { kind: 'save', outcome };
  return outcome;
}

function readOutWritesOf(saves: ComputerSaves, kind: VoiceReadOutKind): ReadOutWrites {
  const writes = (saves.readOutWrites ??= {});
  return (writes[kind] ??= { unclear: [] });
}
