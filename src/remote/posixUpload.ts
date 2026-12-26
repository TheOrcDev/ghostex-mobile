/**
 * The iPhone's side of a large file's upload to a Mac or Linux computer (`IN_PIECES_ABOVE_BYTES`): the file goes in
 * pieces, each one command fed base64 on its stdin (`posixReceive.ts` is the computer's side), over the exec-with-input
 * route the uploads to Windows take.
 *
 * Why not the native upload: it is one long transfer that tells JavaScript nothing until it ends. So it had to be given
 * up by the clock (ten minutes, too short for a large file on a slow line), it could not go on after a drop, it held a
 * command slot all along, and it read the whole file into memory. In pieces:
 * - Only what the computer confirmed counts. After a missing answer the phone first asks how much is there and goes on
 *   from that, so a drop costs one piece at most.
 * - It is given up once nothing was confirmed for 60 s with the app in front, however long the whole file takes.
 * - The slot is free between two pieces, so the sessions list and messages get their turn.
 * - Each piece is a heavy transfer of its own (`linkActivity.ts`), so a connection that stopped answering is found and
 *   replaced by the stall watch as it is for any other command.
 * - It belongs to the pairing the user picked the file under: once the computer is paired again, nothing more goes out.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { FileMode, type FileHandle } from 'expo-file-system';

import { GhostexNative, type ExecResult } from '../../modules/ghostex-native/src';
import { logAppEvent } from '../app/appLog';
import { inFrontCountdown, isInFront } from '../app/foregroundClock';
import { onPairingChanged, samePairing } from '../machines/pairingEpoch';
import { enabledMachines, useMachinesStore } from '../machines/store';
import { MAX_ADMISSION_WAIT_MS, withCommandChannel } from './channelBudget';
import { resetAfterAbandonedUpload } from './channelPressure';
import { localFile, OwnUploadError } from './commands';
import { ensureConnected } from './connection';
import { dialWaitMs } from './dialBackoff';
import { beginLinkTransfer, noteLinkProgress, TRANSFER_SILENCE_MS } from './linkActivity';
import { RECEIVE_EXIT, receiveCommand, receivedState, type ReceiveCommand, type ReceiveFolder } from './posixReceive';
import { mayRecoverConnection } from './stallWatch';
import { base64Bytes } from './pieceUpload';

/** The first piece; with a larger one a very slow line was lost before the first answer. */
const FIRST_PIECE_BYTES = 16 * 1024;
/** The largest piece, which also bounds the memory an upload takes. */
const MAX_PIECE_BYTES = 1024 * 1024;
/** The smallest piece; chosen, not measured. */
const MIN_PIECE_BYTES = 1024;
/**
 * The largest piece after one that got no answer. With it and a new connection, uploads went on after 20 to 40 s in
 * all 12 runs measured on a line that fell to 5 or 10 KB/s; with it alone, 5 of 12 took longer than 60 s. That such a
 * piece is also at most a quarter of the lost one is chosen, not measured.
 */
const PIECE_AFTER_FAILURE_BYTES = 8 * 1024;
/** Pieces are sized so that their bytes take about this long: the sessions list and messages wait for them. */
const PIECE_TARGET_MS = 4_000;
/** The bytes get less when the whole command would pass this, well inside `COMMAND_DEADLINE_MS` … */
const COMMAND_TARGET_MS = 10_000;
/** … but never less than this, or a computer that is slow to start a command would get hardly any bytes per command. */
const PIECE_LEAST_MS = 1_500;
/** How long one command may take: as long as a quiet link may stay unjudged. */
const COMMAND_DEADLINE_MS = TRANSFER_SILENCE_MS;
/** An upload is given up after this long in front with nothing confirmed. */
const NO_PROGRESS_MS = 60_000;
/**
 * After this long with nothing confirmed the upload dials once by itself, inside the wait after unanswered dials
 * (`dialBackoff.ts`), which would outlast it. Until then it only looks whether the connection is back: dials of its own
 * would use up the two quick ones and leave the whole app waiting longer than without an upload. Once per silence, for
 * the reason given there; this late because a dial to a silent computer runs for `DIAL_RUNS_MS` and connects when it
 * comes back meanwhile.
 */
const OWN_DIAL_MS = 45_000;
/** What must be left of the wait: a dial still running at its end would stand in for the app's own next one. */
const DIAL_RUNS_MS = 20_000;
/** The pause between two tries; chosen, not measured. */
const RETRY_MS = 500;
/** A receiver on the computer that holds the state this long is replaced; chosen, not measured. */
const STEAL_AFTER_MS = 5_000;
/**
 * CDXC:RemoteMachines 2026-12-26 DECISION:
 * User (phone #566, Q3070): "if possible pleas make it use this new way only for bigger files so we keep current code for most cases". A file larger than this goes in pieces; every other one takes the native upload, as before.
 * Why 10 MB: measured over SSH to a Linux computer with a slowed line, pieces took 1.5 to 1.9 times as long at every size on 10 Mbit/s and slower (10 MB at 10 Mbit/s: 18 s, natively 10 s), and 5 to 6 times where the computer needs 5 s to start a command (10 MB: 96 s, natively 17 s). Photos are nearly all smaller. Below it a drop costs little (10 MB is about 85 s at 1 Mbit/s, calculated), and the native upload's deadline (`uploadDeadlineMs` in commands.ts) is far away: 10 MB has about 6 minutes, which only a line under about 0.25 Mbit/s misses. At 1 Mbit/s that deadline ends files from about 70 MB, at 0.25 Mbit/s from about 17 MB, so all of those go in pieces.
 */
export const IN_PIECES_ABOVE_BYTES = 10_000_000;

const FILE_GONE = 'the file is no longer on this phone';

export type FileInPieces = {
  machineId: string;
  /** The entry's pairing when the user picked the file (`pairingEpoch`). */
  epoch: number;
  localPath: string;
  folder: ReceiveFolder;
  /** The file's name on the computer is `<head><tail>`, both made of `[A-Za-z0-9._-]`. */
  head: string;
  tail: string;
};

/** The computer could not make the file's folder or name; `stderr` is its reason. */
export class NoRoomError extends Error {
  constructor(readonly stderr: string) {
    super(stderr.length > 0 ? stderr : 'Remote path creation failed.');
    this.name = 'NoRoomError';
  }
}

/** The first piece's command did not run as POSIX sh runs it: the computer may no longer be a Mac or Linux one. */
export class NotReceivedError extends Error {
  constructor(readonly exitCode: number) {
    super(`exit ${exitCode}`);
    this.name = 'NotReceivedError';
  }
}

/** The native layer's own error for a computer that has no connection. */
export function connectionGone(machineId: string): Error {
  return Object.assign(new Error(`No connection for machine ${machineId}`), { code: 'E_NOT_CONNECTED' });
}

/** The computer ended the transfer; in the native upload's words, so every reader of its errors knows it. */
export function uploadRefused(exitCode: number): Error {
  return Object.assign(new Error(`Upload failed with exit status ${exitCode}`), { code: 'E_SFTP_FAILED' });
}

const randomHex = (bytes: number): string =>
  Array.from({ length: bytes * 2 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

// ---- what this phone began and did not finish ------------------------------------------------------------------------

/*
 * Every upload is noted before its first piece, as `<folder>:<id>`, and stays noted until its computer confirmed that
 * its hidden folder is gone, also over an end of the app. The next upload to that computer hands the notes over and the
 * computer clears them away. One that is still under way is never handed over. The notes outlast a new pairing, which
 * is mostly the same computer again; on another one a random id meets nothing.
 */
const UNFINISHED_KEY = 'uploads.unfinished.v1';
/** How many notes stay per computer; chosen, not measured. */
const UNFINISHED_KEPT = 20;
const UNFINISHED_NOTE = /^[ift]:[0-9a-f]{32}$/u;
const underWay = new Set<string>();
let unfinished: Promise<Map<string, string[]>> | null = null;

function loadUnfinished(): Promise<Map<string, string[]>> {
  unfinished ??= AsyncStorage.getItem(UNFINISHED_KEY)
    .then((raw) => {
      const stored: unknown = raw === null ? null : JSON.parse(raw);
      const notes = new Map<string, string[]>();
      if (typeof stored !== 'object' || stored === null) return notes;
      for (const [machineId, list] of Object.entries(stored)) {
        if (!Array.isArray(list)) continue;
        // They go into a command, so nothing but what was written here is taken back.
        notes.set(
          machineId,
          list.filter((note): note is string => typeof note === 'string' && UNFINISHED_NOTE.test(note)),
        );
      }
      return notes;
    })
    .catch(() => {
      logAppEvent('Upload: this phone could not read which uploads are unfinished');
      return new Map<string, string[]>();
    });
  return unfinished;
}

async function changeUnfinished(machineId: string, change: (notes: string[]) => string[]): Promise<void> {
  const all = await loadUnfinished();
  all.set(machineId, change(all.get(machineId) ?? []).slice(-UNFINISHED_KEPT));
  await AsyncStorage.setItem(UNFINISHED_KEY, JSON.stringify(Object.fromEntries(all))).catch(() =>
    logAppEvent(`Upload: ${machineId}: this phone could not store which uploads are unfinished`),
  );
}

// ---- whose turn it is ------------------------------------------------------------------------------------------------

/** Files in pieces to one computer go one after the other; smaller ones take the native upload past them. */
const lanes = new Map<string, Promise<unknown>>();

/** A place in `lane`'s queue: `turn` settles once every upload before it has left. */
function queueIn(lane: string): { turn: Promise<unknown>; leave: () => void } {
  const turn = lanes.get(lane) ?? Promise.resolve();
  let leave!: () => void;
  const left = new Promise<void>((resolve) => {
    leave = resolve;
  });
  const next = turn.then(() => left);
  lanes.set(lane, next);
  void next.then(() => {
    if (lanes.get(lane) === next) lanes.delete(lane);
  });
  return { turn, leave };
}

// ---- one upload ------------------------------------------------------------------------------------------------------

/** Sends the file and answers its path on the computer; it is there whole or not at all. */
export function sendFileInPieces(file: FileInPieces): Promise<string> {
  return new PieceUpload(file).run();
}

class PieceUpload {
  private readonly id = randomHex(16);
  private readonly note: string;
  /** Rejects when the upload ends before the file is whole; every wait below ends with it. */
  private readonly ended: Promise<never>;
  private fail!: (error: Error) => void;
  private over = false;

  private size = 0;
  private confirmed = 0;
  private piece = FIRST_PIECE_BYTES;
  /** What one more byte takes, from the latest two pieces that differed in size, and the later one of them. */
  private msPerByte = 0;
  private measured = { count: 0, ms: 0 };
  /** When the latest piece left the phone. */
  private sentAt = 0;
  /** Earlier uploads the first piece's command clears away. */
  private dead: string[] = [];
  /** Since when another receiver holds the state on the computer. */
  private busySince: number | null = null;

  /** Whether the connection was there when it was last looked at. */
  private linked = true;
  private mayDialNow = false;
  private stopLimits: () => void = () => undefined;
  /** Whether the latest command left the phone, and how many are still running natively. */
  private left = false;
  private running = 0;
  private endTransfer: (delivered: boolean) => void = () => undefined;

  constructor(private readonly file: FileInPieces) {
    this.note = `${file.folder}:${this.id}`;
    this.ended = new Promise<never>((_, reject) => {
      this.fail = reject;
    });
  }

  async run(): Promise<string> {
    const { machineId, epoch } = this.file;
    if (!samePairing(machineId, epoch)) throw connectionGone(machineId);
    const source = localFile(this.file.localPath);
    if (source === null) throw new OwnUploadError('other', FILE_GONE);
    const stopListening = onPairingChanged((changed) => {
      if (changed === machineId) this.end(connectionGone(machineId));
    });
    const place = queueIn(machineId);
    try {
      await this.orEnd(place.turn);
      if (!source.exists) throw new OwnUploadError('other', FILE_GONE);
      const handle = source.open(FileMode.ReadOnly);
      try {
        return await this.sendPieces(handle);
      } finally {
        handle.close();
      }
    } finally {
      this.over = true;
      this.stopLimits();
      stopListening();
      place.leave();
      if (underWay.delete(this.note)) this.clearAway();
    }
  }

  private end(error: Error): void {
    if (this.over) return;
    this.over = true;
    this.fail(error);
  }

  /** `work`, unless the upload ends first. */
  private orEnd<T>(work: Promise<T>): Promise<T> {
    return Promise.race([this.ended, work]);
  }

  private pause(ms: number): Promise<void> {
    return this.orEnd(new Promise<void>((resolve) => setTimeout(resolve, ms)));
  }

  /** The computer confirmed something: the time without progress starts over. */
  private restartLimits(): void {
    this.stopLimits();
    this.mayDialNow = false;
    const stopGivingUp = inFrontCountdown(NO_PROGRESS_MS, () =>
      this.end(
        this.linked
          ? new OwnUploadError('noProgress', 'it made no progress for 60 seconds')
          : connectionGone(this.file.machineId),
      ),
    );
    const stopDialing = inFrontCountdown(OWN_DIAL_MS, () => {
      this.mayDialNow = true;
    });
    this.stopLimits = () => {
      stopGivingUp();
      stopDialing();
    };
  }

  private async sendPieces(handle: FileHandle): Promise<string> {
    const { machineId } = this.file;
    // Not `File.size`, which is 0 for a file that cannot be read.
    if (handle.size === null) throw new OwnUploadError('other', FILE_GONE);
    this.size = handle.size;
    this.restartLimits();
    underWay.add(this.note);
    await this.orEnd(changeUnfinished(machineId, (notes) => [...notes, this.note]));

    /** The last piece got no answer, so the computer is asked how much is there before anything else is sent. */
    let asking = false;
    for (;;) {
      const attempt = randomHex(8);
      const count = asking ? 0 : Math.min(this.piece, this.size - this.confirmed);
      let input = '';
      if (!asking) {
        if (this.confirmed === 0) {
          const notes = (await loadUnfinished()).get(machineId) ?? [];
          this.dead = notes.filter((note) => !underWay.has(note));
        }
        input = `${attempt}\n${await this.read(handle, count)}`;
      }

      let result: ExecResult;
      try {
        result = await this.ask(asking ? 'state' : 'put', attempt, input);
      } catch (error) {
        // A command that never left the phone changed nothing: it goes again as it was.
        if (!asking && this.left) {
          this.logStop(`piece of ${kilobytes(count)} got no answer (${String(error).slice(0, 80)})`);
          this.piece = pieceOf(Math.min(PIECE_AFTER_FAILURE_BYTES, count / 4));
          asking = true;
        }
        await this.reconnect();
        continue;
      }

      const { exitCode } = result;
      if (exitCode === RECEIVE_EXIT.busy) {
        this.busySince ??= performance.now();
        asking = true;
        await this.pause(RETRY_MS);
        continue;
      }
      if (exitCode === RECEIVE_EXIT.gone && this.confirmed === 0) {
        // The first piece never got there.
        asking = false;
        await this.pause(RETRY_MS);
        continue;
      }
      if (exitCode === RECEIVE_EXIT.gone || exitCode === RECEIVE_EXIT.damaged) {
        this.logStop(`exit ${exitCode}`);
        throw new OwnUploadError('other', 'only part of the file arrived');
      }
      if (exitCode === RECEIVE_EXIT.noRoom) throw new NoRoomError(result.stderr.trim());
      if (exitCode === RECEIVE_EXIT.notWritten) throw uploadRefused(exitCode);
      const state = exitCode === 0 ? receivedState(result) : null;
      if (state === null) {
        if (!asking && this.confirmed === 0) throw new NotReceivedError(exitCode);
        // The command ended without its answer (the computer could not start it): what is there is asked again.
        this.logStop(`exit ${exitCode} without an answer`);
        asking = true;
        await this.reconnect();
        continue;
      }

      this.busySince = null;
      if (this.dead.length > 0) {
        const cleared = new Set(this.dead);
        this.dead = [];
        void changeUnfinished(machineId, (notes) => notes.filter((note) => !cleared.has(note)));
      }
      const gained = state.length - this.confirmed;
      if (gained > 0) {
        this.confirmed = state.length;
        this.restartLimits();
      }
      if (state.path !== null) return this.orEnd(Promise.resolve(state.path));
      // A full disk can end a piece without an error.
      if (!asking && gained <= 0) throw uploadRefused(exitCode);
      if (gained > 0) {
        const ms = performance.now() - this.sentAt;
        // After an unanswered piece: that much of it fitted into the time since it was sent.
        this.piece = pieceOf(asking ? (gained / Math.max(1_000, ms)) * PIECE_TARGET_MS : this.nextPiece(count, ms));
      }
      asking = false;
    }
  }

  /**
   * The size after a piece of `count` bytes that was confirmed in `ms`. A command also takes time that is not the
   * line's: a busy computer needs seconds to start one, whatever its size. Sized by the whole time, pieces shrank to
   * 1 KB there, and an upload took hours. Two pieces of different size show what the bytes alone take.
   * The shares (15 %, a fifth, twice) and the 50 ms are chosen; the rule was calculated for slow lines and slow
   * computers, not measured.
   */
  private nextPiece(count: number, ms: number): number {
    const last = this.measured;
    if (count > last.count * 1.15 || count < last.count / 1.15) {
      this.msPerByte = (ms - last.ms) / (count - last.count);
      this.measured = { count, ms };
      // A smaller piece that was hardly faster: the line became slower, or the computer takes most of the time. Taken
      // as bytes that cost nothing, the next piece doubled, and a line that had become slow was busy with it for a minute.
      // Not right after the first piece: there it is how a slow computer shows, and the pieces are still small.
      if (count < last.count && ms > last.ms * 0.8 && last.count > FIRST_PIECE_BYTES) return count;
    } else if (ms > last.ms * 2) {
      // The same size took twice as long: taken as a slower line; the next, smaller piece shows whether it was that.
      this.msPerByte = ms / count;
      this.measured = { count, ms };
    } else {
      // Pieces of one size show nothing new, so they grow until they do.
      this.msPerByte *= 0.8;
    }
    const bytesMs = Math.max(50, this.msPerByte * count);
    const room = Math.min(PIECE_TARGET_MS, Math.max(COMMAND_TARGET_MS - (ms - bytesMs), PIECE_LEAST_MS));
    // The larger step only while even four times the whole command stays inside its deadline.
    return count * Math.min(ms < 3_500 ? 4 : 2, room / bytesMs);
  }

  /** `count` bytes of the file from the confirmed length on, as base64. */
  private async read(handle: FileHandle, count: number): Promise<string> {
    if (count === 0) return '';
    handle.offset = this.confirmed;
    const bytes = await handle.readBytes(count);
    if (bytes.length !== count) throw new OwnUploadError('other', FILE_GONE);
    return base64Bytes(bytes);
  }

  /** Runs one command of this upload; ends early when the upload does. */
  private async ask(verb: 'put' | 'state', attempt: string, input: string): Promise<ExecResult> {
    this.left = false;
    try {
      const result = await this.orEnd(this.command(verb, attempt, input));
      noteLinkProgress(this.file.machineId);
      return result;
    } finally {
      this.endTransfer(false);
    }
  }

  private command(verb: ReceiveCommand['verb'], attempt: string, input: string): Promise<ExecResult> {
    const { machineId, epoch, folder, head, tail } = this.file;
    return withCommandChannel(machineId, MAX_ADMISSION_WAIT_MS, () => {
      // Asked again here, right before the native call: this may have waited for its slot.
      if (!samePairing(machineId, epoch) || (this.over && verb !== 'drop')) throw connectionGone(machineId);
      this.left = true;
      if (verb === 'put') {
        this.sentAt = performance.now();
        this.endTransfer = beginLinkTransfer(machineId, COMMAND_DEADLINE_MS);
      }
      const command = receiveCommand({
        verb,
        id: this.id,
        attempt,
        folder,
        offset: this.confirmed,
        size: this.size,
        head,
        tail,
        dead: this.dead,
        steal: this.busySince !== null && performance.now() - this.busySince > STEAL_AFTER_MS,
      });
      this.running += 1;
      return GhostexNative.execWithInput(machineId, command, input, COMMAND_DEADLINE_MS).finally(() => {
        this.running -= 1;
      });
    });
  }

  /** Waits until the app is in front and the connection is there. */
  private async reconnect(): Promise<void> {
    for (;;) {
      await this.pause(RETRY_MS);
      if (!isInFront()) continue;
      try {
        await this.orEnd(this.connect());
        return;
      } catch {
        // Tried again until the time without progress is up, which ends the pause above.
      }
    }
  }

  /** Resolves when the connection is there. The reconnect ladder and the sessions poll dial it (`OWN_DIAL_MS`). */
  private async connect(): Promise<void> {
    const { machineId } = this.file;
    if (await GhostexNative.isConnected(machineId)) {
      if (!this.linked) this.logStop('connected again, going on');
      this.linked = true;
      return;
    }
    this.linked = false;
    const machine = enabledMachines(useMachinesStore.getState()).find((entry) => entry.id === machineId);
    const room = dialWaitMs(machineId) >= DIAL_RUNS_MS;
    if (!this.mayDialNow || !room || machine === undefined || !mayRecoverConnection(machineId)) {
      throw connectionGone(machineId);
    }
    this.mayDialNow = false;
    await ensureConnected(machine, { withinWait: true, reason: 'sending a file' });
    this.linked = true;
  }

  /** Removes the hidden folder: what is left of a failed upload, or of a finished one, whose file has its name. */
  private clearAway(): void {
    const { machineId } = this.file;
    if (this.running > 0) {
      // The computer does not answer: the next upload clears it away, and only a new connection frees the slot.
      if (samePairing(machineId, this.file.epoch)) void resetAfterAbandonedUpload(machineId);
      return;
    }
    void this.command('drop', randomHex(8), '')
      .then(async ({ exitCode }) => {
        if (exitCode === 0) await changeUnfinished(machineId, (notes) => notes.filter((note) => note !== this.note));
        else this.logStop(`exit ${exitCode} while its hidden folder was cleared away`);
      })
      .catch(() => this.logStop('its hidden folder could not be cleared away'));
  }

  private logStop(what: string): void {
    logAppEvent(
      `Upload: ${this.file.machineId}: ${what}; ${kilobytes(this.confirmed)} of ${kilobytes(this.size)} confirmed`,
    );
  }
}

const kilobytes = (bytes: number): string => `${Math.round(bytes / 1024)} KB`;

const pieceOf = (bytes: number): number => Math.round(Math.max(MIN_PIECE_BYTES, Math.min(MAX_PIECE_BYTES, bytes)));
