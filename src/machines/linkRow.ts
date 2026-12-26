/** What one row of "Connect to another computer" says and offers, from the run between the two computers and what each
 * says about itself. */

import { LinkComputersCopy } from '../copy';
import type { LinkRun } from './linkRuns';
import { sameComputer, type LinkDirection, type LinkIdentity, type LinkProgress } from './linkRun';

export type LinkRow = {
  text: string | null;
  tone: 'plain' | 'bad';
  running: boolean;
  /** The main button; null when nothing is left to do. */
  action: { label: string; direction: LinkDirection } | null;
  /** The one direction the last run made can be taken back. */
  canUndo: boolean;
  /** Under Advanced: only the return, for two computers that can't say whether they open each other. */
  returnOnly: boolean;
};

/** Whether `one` has `other` saved; null when it can't say. */
export function opens(one: LinkIdentity | null | undefined, other: LinkIdentity | null | undefined): boolean | null {
  if (!one?.saved || !other?.serverId) return null;
  return one.saved.includes(other.serverId);
}

export function progressLine(progress: LinkProgress | null): string {
  if (progress === null) return LinkComputersCopy.starting;
  const { added, to } = progress;
  switch (progress.step) {
    case 'asking':
      return LinkComputersCopy.asking(added, to);
    case 'approving':
      return LinkComputersCopy.approving(added, to);
    case 'waitingThere':
      return LinkComputersCopy.waitingThere(added);
    case 'adding':
      return LinkComputersCopy.adding(added, to);
    case 'reaching':
      return LinkComputersCopy.reaching(added);
  }
}

export function linkRow(input: {
  /** The computer whose page this is, and the row's. */
  machine: { id: string; name: string };
  other: { id: string; name: string };
  run: LinkRun | undefined;
  identities: Readonly<Record<string, LinkIdentity | null>>;
  /** Another shown row that is the same computer as this one. */
  double: string | null;
  both: boolean;
}): LinkRow {
  const { machine, other, run, both } = input;
  const mine = input.identities[machine.id];
  const theirs = input.identities[other.id];
  const row: LinkRow = { text: null, tone: 'plain', running: false, action: null, canUndo: false, returnOnly: false };
  if (run?.state.kind === 'running') return { ...row, running: true, text: progressLine(run.state.progress) };
  if (mine && theirs && sameComputer(mine, theirs)) {
    return { ...row, text: LinkComputersCopy.isItself(other.name, machine.name) };
  }
  if (input.double !== null) return { ...row, text: LinkComputersCopy.isDouble(input.double) };

  if (run?.state.kind === 'undone') {
    return {
      ...row,
      text: LinkComputersCopy.undone(run.state.off, run.state.on),
      action: {
        label: both ? LinkComputersCopy.confirmLabel : LinkComputersCopy.connectOneWay,
        direction: both ? 'both' : 'one',
      },
    };
  }

  const made = (added: string) => run?.made.some((entry) => entry.added === added) === true;
  // A computer writes a new one's id once it has connected to it, so what this run made counts first.
  const opensIt = made(other.id) || opens(mine, theirs);
  const opensBack = made(machine.id) || opens(theirs, mine);
  const oneWay =
    opensIt === true && opensBack !== true
      ? LinkComputersCopy.oneWay(machine.name, other.name)
      : opensBack === true && opensIt !== true
        ? LinkComputersCopy.oneWay(other.name, machine.name)
        : null;
  const canUndo = oneWay !== null && run?.made.some((entry) => entry.deviceId !== null) === true;
  if (opensIt === true && opensBack === true) {
    const asked = run?.asked;
    return { ...row, text: asked ? LinkComputersCopy.doneAsked(asked.name, asked.on) : LinkComputersCopy.done };
  }

  const direction: LinkDirection = opensIt === true ? 'return' : opensBack === true ? 'one' : both ? 'both' : 'one';
  if (run?.state.kind === 'failed') {
    return {
      ...row,
      tone: 'bad',
      text: oneWay === null ? run.state.message : `${run.state.message}\n${oneWay}`,
      action: run.state.ending === 'sameComputer' ? null : { label: LinkComputersCopy.tryAgain, direction },
      canUndo,
    };
  }
  if (oneWay !== null) {
    return {
      ...row,
      text: oneWay,
      action: {
        label:
          opensIt === true
            ? LinkComputersCopy.finish(other.name, machine.name)
            : LinkComputersCopy.finish(machine.name, other.name),
        direction,
      },
      canUndo,
    };
  }
  return {
    ...row,
    action: { label: both ? LinkComputersCopy.confirmLabel : LinkComputersCopy.connectOneWay, direction },
    returnOnly: opensIt === null,
  };
}
