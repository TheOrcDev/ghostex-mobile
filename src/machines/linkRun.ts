/**
 * The steps of connecting two computers from the phone, each with an end of its own. `linkComputers.ts` gives them the
 * real calls; the tests give them pretend ones.
 *
 * CDXC:RemotePairing 2026-12-25 DECISION:
 * User, connecting two Macs from the phone: "This got stuck in this state when I tried to connect two machines through
 * my phone. Please let's fix this." The first direction had gone through. Approving it changed the list of devices the
 * approving computer lets in, which restarts its Easy Connect helpers and cuts every connection through them, this
 * phone's own included; the return ask then waited on that dead connection, and it never reached the computer. So the
 * phone now reaches the computer again before it asks it anything more, checks the connection under an ask that stays
 * unanswered, and asks again with a new code when the connection was replaced. Every wait has a limit, whatever the
 * call under it does, and every end is one of `LinkEnding`.
 * SEE-ALSO: server/src/remote_access/connect_back.rs in the Ghostex repo (the computers' side).
 */

import type { ApprovalRequest } from '../security/approvalPayload';

/** Why connecting stopped. */
export type LinkEnding =
  | 'declined'
  | 'timedOut'
  | 'unreachable'
  | 'sameComputer'
  /** The person pressed Stop. */
  | 'stopped'
  /** A computer answered with a reason of its own (an older Ghostex, Easy Connect off). */
  | 'refused';

export class LinkError extends Error {
  constructor(
    message: string,
    readonly ending: LinkEnding,
  ) {
    super(message);
    this.name = 'LinkError';
  }
}

/** The system prompt on this phone was cancelled or did not recognise the person. */
export class NotConfirmedHere extends Error {}
/** A call got no answer: the connection to the computer is gone or stuck. */
export class NoAnswer extends Error {}
/** The connection was made again while an ask waited on the old one, which took the ask with it. */
class Replaced extends NoAnswer {}

/** Where connecting stands: which computer is being added to which, and the step. */
export type LinkProgress = {
  /** The computer being added. */
  added: string;
  /** The computer it is added to. */
  to: string;
  /** `waitingThere`: an older Ghostex on `added` wants a click there before this phone may approve. */
  step: 'asking' | 'approving' | 'waitingThere' | 'adding' | 'reaching';
};

/** What a computer says about itself; null fields when its Ghostex is too old to say. */
export type LinkIdentity = {
  serverId: string | null;
  name: string | null;
  /** The server ids of the computers saved there, over Easy Connect or SSH. */
  saved: readonly string[] | null;
};

export type PairingAnswer = {
  status: string | null;
  machineAdded: boolean;
  sshKeyInstalled: boolean;
  /** `to`'s entry on the computer that let it in, for taking the connection back. */
  deviceId: string | null;
};

/** One computer, as the calls need it. */
export type LinkIo<Computer extends { name: string }> = {
  identify(computer: Computer): Promise<LinkIdentity>;
  /** `host`'s one-time code. */
  code(host: Computer): Promise<Record<string, unknown>>;
  /** Asks `joiner` to pair with the computer behind `code`; the pending id. */
  start(joiner: Computer, code: Record<string, unknown>): Promise<string>;
  /** The request `pendingId` made on `host`, once it waits there. */
  request(host: Computer, pendingId: string): Promise<ApprovalRequest | undefined>;
  approve(host: Computer, request: ApprovalRequest, onWaitingThere: () => void): Promise<void>;
  deny(host: Computer, request: ApprovalRequest): Promise<void>;
  status(joiner: Computer, pendingId: string): Promise<PairingAnswer>;
  cancel(joiner: Computer, pendingId: string): Promise<void>;
  /** Checks this phone's connection to `computer`, making a new one when it is dead; true when it did. */
  reach(computer: Computer): Promise<boolean>;
};

export type LinkLimits = {
  identify: number;
  code: number;
  start: number;
  request: number;
  approve: number;
  status: number;
  finish: number;
  reach: number;
  cleanUp: number;
  /** An ask unanswered this long has its connection checked. */
  checkAfter: number;
  /** How long a computer's helpers take to settle after it let a new computer in. */
  settle: number;
  poll: number;
};

export const LINK_LIMITS: LinkLimits = {
  identify: 15_000,
  code: 40_000,
  // The computer opens a tunnel to the other one and waits up to 30 s for its answer.
  start: 60_000,
  request: 45_000,
  // The request itself waits longer on the computer; the prompt here is answered well within this.
  approve: 100_000,
  status: 45_000,
  // Letting a computer in can wait on an administrator prompt on Windows.
  finish: 200_000,
  reach: 45_000,
  cleanUp: 15_000,
  checkAfter: 6_000,
  settle: 2_500,
  poll: 1_000,
};

const START_TRIES = 3;

/** Which of the two directions a run makes. */
export type LinkDirection = 'both' | 'one' | 'return';

export type LinkOptions = {
  direction: LinkDirection;
  signal?: AbortSignal;
  onProgress(progress: LinkProgress): void;
  /** One direction is finished: `to` opens `added`; `deviceId` is `to`'s entry on `added`. */
  onAdded?(added: string, deviceId: string | null): void;
};

function stopped(): LinkError {
  return new LinkError('Stopped.', 'stopped');
}

/** `work`, or `late()` once `ms` have passed or the person pressed Stop. What `work` does later is ignored. */
function within<T>(work: Promise<T>, ms: number, signal: AbortSignal | undefined, late: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => end(() => reject(stopped()));
    const timer = setTimeout(() => end(() => reject(late())), ms);
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      settle();
    };
    if (signal?.aborted === true) {
      stop();
      work.catch(() => undefined);
      return;
    }
    signal?.addEventListener('abort', stop);
    work.then(
      (value) => end(() => resolve(value)),
      (error: unknown) => end(() => reject(error as Error)),
    );
  });
}

export function sameComputer(one: LinkIdentity, other: LinkIdentity): boolean {
  // The id alone is three characters, and two computers can draw the same one.
  return one.serverId !== null && one.serverId === other.serverId && one.name !== null && one.name === other.name;
}

/** `joiner` knows nothing of the pairing any more: it ran out of time, or its last answer was lost on the way here. */
class Lapsed extends LinkError {}

class Leg<Computer extends { name: string }> {
  private request: ApprovalRequest | null = null;
  private pendingId: string | null = null;
  private approved = false;

  constructor(
    private readonly io: LinkIo<Computer>,
    private readonly limits: LinkLimits,
    /** The computer being added, which approves. */
    private readonly host: Computer,
    /** The computer it is added to. */
    private readonly joiner: Computer,
    private readonly options: LinkOptions,
    /** `host`'s server id when `joiner` hadn't saved it before this run; null when that says nothing. */
    private readonly newThere: string | null,
  ) {}

  private step(step: LinkProgress['step']): void {
    this.options.onProgress({ added: this.host.name, to: this.joiner.name, step });
  }

  private wait<T>(work: Promise<T>, ms: number, late: () => Error): Promise<T> {
    return within(work, ms, this.options.signal, late);
  }

  private sleep(ms: number): Promise<void> {
    return this.wait(new Promise((resolve) => setTimeout(resolve, ms)), ms + 1_000, stopped);
  }

  private unreachable(computer: Computer): LinkError {
    return new LinkError(
      `This phone can't reach ${computer.name}. Check that it is on and online, then try again.`,
      'unreachable',
    );
  }

  private reach(computer: Computer): Promise<boolean> {
    return this.wait(this.io.reach(computer), this.limits.reach, () => this.unreachable(computer)).catch(
      (error: unknown) => {
        throw error instanceof LinkError ? error : this.unreachable(computer);
      },
    );
  }

  /**
   * `ask` of `computer`, with the connection under it checked while it stays unanswered: one that had to be replaced
   * took the ask with it, which is `Replaced`.
   */
  private async alive<T>(computer: Computer, ask: () => Promise<T>, ms: number): Promise<T> {
    let over = false;
    const lost = (async () => {
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, this.limits.checkAfter));
        if (over || this.options.signal?.aborted === true) return new Promise<never>(() => undefined);
        if (await this.reach(computer)) throw new Replaced();
      }
    })();
    lost.catch(() => undefined);
    return this.wait(Promise.race([ask(), lost]), ms, () => new NoAnswer()).finally(() => {
      over = true;
    });
  }

  /**
   * `host`'s code handed to `joiner`, again with a new code when the connection died under it. A computer that is
   * connected and still doesn't answer is not asked again: that would only make the wait longer.
   */
  private async start(): Promise<string> {
    for (let tries = 1; ; tries += 1) {
      let asking = this.host;
      let askedAt = Date.now();
      try {
        const code = await this.alive(this.host, () => this.io.code(this.host), this.limits.code);
        asking = this.joiner;
        askedAt = Date.now();
        return await this.alive(this.joiner, () => this.io.start(this.joiner, code), this.limits.start);
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
        const waited = Date.now() - askedAt;
        if (tries >= START_TRIES) throw this.unreachable(asking);
        await this.reach(asking);
        if (!(error instanceof Replaced) && waited >= this.limits.checkAfter) {
          throw new LinkError(`${asking.name} didn't answer in time. Try again.`, 'timedOut');
        }
      }
    }
  }

  /** The end `answer` says, null while it still waits. */
  private ended(answer: PairingAnswer): PairingAnswer | null {
    const { host, joiner } = this;
    switch (answer.status) {
      case 'approved':
        this.approved = true;
        if (!answer.machineAdded) {
          throw new LinkError(
            `${host.name} let ${joiner.name} in, but ${joiner.name} couldn't save it. Open Ghostex there, then try again.`,
            'refused',
          );
        }
        // An older host didn't keep the joiner's key: the joiner can only sign in there with a password.
        if (!answer.sshKeyInstalled) {
          throw new LinkError(
            `${joiner.name} added ${host.name}, but ${host.name} runs an older Ghostex. Update Ghostex there, or enter its password on ${joiner.name}.`,
            'refused',
          );
        }
        return answer;
      case 'pending':
        return null;
      case 'denied':
        throw new LinkError(`${host.name} said no to ${joiner.name}.`, 'declined');
      case 'unreachable':
        throw new LinkError(
          `${joiner.name} lost its connection to ${host.name}. Check that both are online, then try again.`,
          'unreachable',
        );
      case 'expired':
        throw new Lapsed(`The request on ${host.name} ran out of time. Try again.`, 'timedOut');
      default:
        throw new LinkError(`The request on ${host.name} ran out of time. Try again.`, 'timedOut');
    }
  }

  private async status(): Promise<PairingAnswer | null> {
    const pendingId = this.pendingId as string;
    return this.ended(
      await this.alive(this.joiner, () => this.io.status(this.joiner, pendingId), this.limits.status),
    );
  }

  /** Finds the request on `host` and approves it here; an answer when it was already settled on the computer. */
  private async approve(): Promise<PairingAnswer | null> {
    const { host, joiner } = this;
    const pendingId = this.pendingId as string;
    const until = Date.now() + this.limits.request;
    for (let asks = 1; this.request === null; asks += 1) {
      try {
        this.request =
          (await this.alive(host, () => this.io.request(host, pendingId), this.limits.status)) ?? null;
      } catch (error) {
        if (!(error instanceof NoAnswer)) throw error;
      }
      if (this.request !== null) break;
      // It isn't waiting there: somebody may have answered it on the computer already.
      if (asks % 4 === 0) {
        const settled = await this.status().catch((error: unknown) => {
          if (error instanceof NoAnswer) return null;
          throw error;
        });
        if (settled !== null) return settled;
      }
      if (Date.now() >= until) {
        throw new LinkError(
          `${joiner.name}'s request didn't reach ${host.name}. Check that both are online, then try again.`,
          'timedOut',
        );
      }
      await this.sleep(this.limits.poll);
    }
    let where = 'this phone';
    try {
      await this.wait(
        this.io.approve(host, this.request, () => {
          where = host.name;
          this.step('waitingThere');
        }),
        this.limits.approve,
        () => new LinkError(`Nobody approved ${joiner.name} on ${where} in time. Try again.`, 'timedOut'),
      );
      this.approved = true;
      return null;
    } catch (error) {
      if (error instanceof NotConfirmedHere) {
        throw new LinkError(`You didn't confirm on this phone, so ${joiner.name} wasn't let in.`, 'declined');
      }
      if (error instanceof LinkError) throw error;
      // Answered on the computer while the prompt was up here, or the answer was lost on the way back.
      const settled = await this.status().catch((problem: unknown) => {
        if (problem instanceof NoAnswer) return null;
        throw problem;
      });
      if (settled !== null) return settled;
      if (error instanceof NoAnswer) throw this.unreachable(host);
      throw error;
    }
  }

  /** Whether `joiner` has saved `host` since this run began: its "approved" answer was lost, not missing. */
  private async savedAfterAll(): Promise<boolean> {
    if (this.newThere === null) return false;
    for (let looks = 0; looks < 5; looks += 1) {
      const now = await this.wait(this.io.identify(this.joiner), this.limits.identify, () => new NoAnswer()).catch(
        (error: unknown) => {
          if (error instanceof LinkError) throw error;
          return null;
        },
      );
      if (now?.saved?.includes(this.newThere) === true) return true;
      await this.sleep(this.limits.settle);
    }
    return false;
  }

  private async finish(): Promise<PairingAnswer> {
    const until = Date.now() + this.limits.finish;
    let unanswered = 0;
    for (;;) {
      try {
        const answer = await this.status();
        if (answer !== null) return answer;
        unanswered = 0;
      } catch (error) {
        if (error instanceof Lapsed && (await this.savedAfterAll())) {
          return { status: 'approved', machineAdded: true, sshKeyInstalled: true, deviceId: null };
        }
        if (!(error instanceof NoAnswer)) throw error;
        unanswered += 1;
        if (unanswered >= START_TRIES) throw this.unreachable(this.joiner);
      }
      if (Date.now() >= until) {
        throw new LinkError(`${this.joiner.name} didn't finish in time. Try again.`, 'timedOut');
      }
      await this.sleep(this.limits.poll);
    }
  }

  /** Ends what this leg left waiting, so no card stays on a computer for a request nobody follows. */
  private cleanUp(): void {
    const { host, joiner, request, pendingId } = this;
    const quietly = (work: Promise<unknown>) =>
      void within(work, this.limits.cleanUp, undefined, stopped).catch(() => undefined);
    if (request !== null && !this.approved) quietly(this.io.deny(host, request));
    if (pendingId !== null) quietly(this.io.cancel(joiner, pendingId));
  }

  async run(): Promise<PairingAnswer> {
    try {
      this.step('asking');
      this.pendingId = await this.start();
      this.step('approving');
      const settled = await this.approve();
      if (settled !== null) return settled;
      this.step('adding');
      return await this.finish();
    } catch (error) {
      this.cleanUp();
      throw error;
    }
  }

  /** Makes sure this phone still reaches `host`, which just restarted what its devices connect through. */
  async settle(): Promise<void> {
    this.step('reaching');
    await this.sleep(this.limits.settle);
    await this.reach(this.host);
  }
}

/**
 * Connects two computers: `first` adds `second` (`one`), `second` adds `first` (`return`), or both in that order.
 *
 * CDXC:RemotePairing 2026-12-13: the selected computer opens the other first. A return-only action must never recreate
 * the working direction. Use the existing paired-device authorization and approval for each leg.
 */
export async function runLink<Computer extends { name: string }>(
  io: LinkIo<Computer>,
  first: Computer,
  second: Computer,
  options: LinkOptions,
  limits: LinkLimits = LINK_LIMITS,
): Promise<void> {
  const who = (computer: Computer): Promise<LinkIdentity> =>
    within(io.identify(computer), limits.identify, options.signal, () => new NoAnswer()).catch((error: unknown) => {
      if (error instanceof LinkError) throw error;
      // The next step says it can't be reached, if it can't.
      return { serverId: null, name: null, saved: null };
    });
  const newThere = (added: LinkIdentity, to: LinkIdentity): string | null =>
    added.serverId !== null && to.saved !== null && !to.saved.includes(added.serverId) ? added.serverId : null;
  const adds = options.direction === 'return' ? { added: first, to: second } : { added: second, to: first };
  options.onProgress({ added: adds.added.name, to: adds.to.name, step: 'asking' });
  const [one, other] = await Promise.all([who(first), who(second)]);
  if (sameComputer(one, other)) {
    throw new LinkError(
      `${first.name} and ${second.name} are the same computer, saved twice on this phone. Pick another computer.`,
      'sameComputer',
    );
  }
  if (options.direction !== 'return') {
    const leg = new Leg(io, limits, second, first, options, newThere(other, one));
    const { deviceId } = await leg.run();
    options.onAdded?.(second.name, deviceId);
    if (options.direction === 'both') await leg.settle();
  }
  if (options.direction !== 'one') {
    const { deviceId } = await new Leg(io, limits, first, second, options, newThere(one, other)).run();
    options.onAdded?.(first.name, deviceId);
  }
}
