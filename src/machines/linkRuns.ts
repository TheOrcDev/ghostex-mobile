/**
 * The connecting of two computers that runs now, and how the last one ended, kept apart from the screen that shows it:
 * closing "Connect to another computer" doesn't stop it, and opening it again shows where it stands.
 */

import { create } from 'zustand';

import { askToBringIn, type BringIn, type EasyTurn } from './bringIn';
import {
  identifyComputer,
  linkComputers,
  LinkError,
  takeBackAccess,
  type LinkComputer,
  type LinkDirection,
  type LinkEnding,
  type LinkIdentity,
  type LinkProgress,
} from './linkComputers';

/** `added` is opened by `to` since this run; `deviceId` is `to`'s entry on `added` (null when it wasn't named). */
export type LinkMade = { added: string; to: string; deviceId: string | null };

export type LinkRun = {
  /** The computer whose page it was started from, and the other one. */
  first: LinkComputer;
  second: LinkComputer;
  direction: LinkDirection;
  /** What this run finished, by the ids of the computers. */
  made: LinkMade[];
  /** What was asked for after it, so all the person's computers can use the new one. */
  asked?: BringIn | null;
  state:
    | { kind: 'running'; progress: LinkProgress | null }
    | { kind: 'done' }
    /** What it had made was taken back; `on` still lists `off`. */
    | { kind: 'undone'; off: string; on: string }
    | { kind: 'failed'; ending: LinkEnding; message: string };
};

type LinkRunsState = {
  /** By `linkPairKey`. */
  runs: Readonly<Record<string, LinkRun>>;
  /** What each computer last said about itself, by the phone's machine id; null when it didn't answer. */
  identities: Readonly<Record<string, LinkIdentity | null>>;
};

export const useLinkRuns = create<LinkRunsState>(() => ({ runs: {}, identities: {} }));

/** One key for two computers, whichever page shows them. */
export function linkPairKey(one: string, other: string): string {
  return [one, other].sort().join('|');
}

let stopping: AbortController | null = null;

function setRun(key: string, change: (run: LinkRun) => LinkRun): void {
  useLinkRuns.setState((state) => {
    const run = state.runs[key];
    return run === undefined ? state : { runs: { ...state.runs, [key]: change(run) } };
  });
}

/** The run going on now, if any. Only one at a time: each one asks for the person's fingerprint. */
export function runningLink(runs: Readonly<Record<string, LinkRun>>): LinkRun | null {
  return Object.values(runs).find((run) => run.state.kind === 'running') ?? null;
}

/** `easy` is Fall back to Easy Connect as the person turned it; null when they left it as it was. */
export function startLink(
  first: LinkComputer,
  second: LinkComputer,
  direction: LinkDirection,
  easy: EasyTurn | null = null,
): void {
  if (runningLink(useLinkRuns.getState().runs) !== null) return;
  const key = linkPairKey(first.id, second.id);
  // What the last try between them already made still stands.
  const made = useLinkRuns.getState().runs[key]?.made ?? [];
  const run: LinkRun = { first, second, direction, made, state: { kind: 'running', progress: null } };
  useLinkRuns.setState((state) => ({ runs: { ...state.runs, [key]: run } }));
  const stop = new AbortController();
  stopping = stop;
  let returning = direction === 'return';
  linkComputers(
    first,
    second,
    (progress) => setRun(key, (now) => ({ ...now, state: { kind: 'running', progress } })),
    direction,
    {
      signal: stop.signal,
      onAdded: (_name, deviceId) => {
        const now = returning
          ? { added: first.id, to: second.id, deviceId }
          : { added: second.id, to: first.id, deviceId };
        returning = true;
        setRun(key, (current) => ({
          ...current,
          made: [...current.made.filter((entry) => entry.added !== now.added), now],
        }));
      },
    },
  )
    .then(() => {
      setRun(key, (now) => ({ ...now, state: { kind: 'done' } }));
      // The two are connected either way, and Your computers lists what is left to connect.
      if (direction !== 'one') {
        askToBringIn(first, second, easy)
          .then((asked) => setRun(key, (now) => ({ ...now, asked })))
          .catch(() => undefined);
      }
    })
    .catch((error: unknown) =>
      setRun(key, (now) => ({
        ...now,
        state: {
          kind: 'failed',
          ending: error instanceof LinkError ? error.ending : 'refused',
          message: error instanceof Error ? error.message : String(error),
        },
      })),
    )
    .finally(() => {
      if (stopping === stop) stopping = null;
      void readLinkIdentities([first, second]);
    });
}

/** Ends the run going on now at its next step; what it already made stays. */
export function stopLink(): void {
  stopping?.abort();
}

/** Undoes the one direction a run made: `host` stops letting the other computer in. */
export async function undoLink(run: LinkRun): Promise<void> {
  const made = run.made.find((entry) => entry.deviceId !== null);
  if (made === undefined || made.deviceId === null) return;
  const [host, joiner] = made.added === run.first.id ? [run.first, run.second] : [run.second, run.first];
  await takeBackAccess(host, made.deviceId);
  setRun(linkPairKey(run.first.id, run.second.id), (now) => ({
    ...now,
    made: [],
    state: { kind: 'undone', off: host.name, on: joiner.name },
  }));
}

const READ_LIMIT_MS = 15_000;

/** Asks each of `computers` who it is and which computers it has saved, all at once. */
export async function readLinkIdentities(computers: readonly LinkComputer[]): Promise<void> {
  await Promise.all(
    computers.map(async (computer) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), READ_LIMIT_MS);
      });
      const identity = await Promise.race([identifyComputer(computer).catch(() => null), late]);
      clearTimeout(timer);
      useLinkRuns.setState((state) => ({ identities: { ...state.identities, [computer.id]: identity } }));
    }),
  );
}
