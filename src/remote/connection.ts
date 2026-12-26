import { Platform } from 'react-native';

import { GhostexNative, type SshConfig } from '../../modules/ghostex-native/src';
import { getTailcatToken, resolveSshConfig, type MachineConnectionTarget } from '../machines/credentials';
import { machineNameById } from '../machines/store';
import { forgetRemoteEnvironment } from './commands';
import { isCloudBoxMachineId } from '../cloudBoxes/types';
import { isDemoMachine } from '../demo/identity';
import {
  checkEasyConnectOn,
  easyConnectDialCandidates,
  noteEasyConnectDial,
  refreshEasyConnectAddressesSoon,
} from '../machines/easyConnectDial';
import type { DialCandidate } from '../machines/easyConnectAddresses';
import { sshProofScope } from '../machines/computerIdentity';
import { noteConnectedThrough, setDuplicateDisconnectHandler } from '../machines/duplicateComputers';
import { applyEasyConnectLinkKey } from '../machines/easyConnectLinkKeyState';
import { linkTransferring, noteLinkProgress, waitForLinkProgressOrIdle } from './linkActivity';
import { onPairingChanged, pairingEpoch, samePairing } from '../machines/pairingEpoch';
import {
  easyConnectConfig,
  fallbackChoice,
  hasEasyConnectRoute,
  knownEasyConnectOn,
  setActiveRoute,
  tailscaleOnPhone,
  withTailscaleHeadStart,
} from '../machines/easyConnectRoute';
import { routeDialOrder, triesOtherRoute } from '../machines/routeChoice';
import { logAppEvent } from '../app/appLog';
import { GXSERVER_FORWARD_HOST, knownGxserverPort } from '../chat/rust/serverEndpoint';
import {
  connectionGeneration,
  endConnectionBudget,
  isChannelRefusal,
  reportChannelRefused,
  withProbeChannel,
} from './channelBudget';
import { nativeProbeLane } from './probeLane';
import {
  isSlowOpenFailure,
  offerResetInstead,
  plainShellsOpen,
  STALL_SUSPECT_MS,
  type StallCheckOutcome,
} from './stallWatch';
import { channelSnapshot } from './channelPressure';
import {
  clearDialBackoff,
  dialWaitError,
  dialWaitMs,
  noteDialFailure,
  noteDialSuccess,
  unansweredDialCode,
} from './dialBackoff';
import { noteConnected } from './connectionTrace';
import { refuseWhileTailscaleOff, tailscaleOffFor, tailscaleOffNote } from './tailscaleOff';
import { whereTheAppIs } from '../app/foregroundClock';

type Attempt = { promise: Promise<void>; reset: boolean; verify: boolean; dialed: boolean; withinWait: boolean };
const attempts = new Map<string, Attempt>();
const revisions = new Map<string, number>();
/** Machines whose SSH connection this JS run has already initiated a dial for (not inherited from before an OTA reload). */
const dialedInThisRun = new Set<string>();

/** True once this JS process has started dialing `machineId` (so a native socket cannot be an inherited pre-reload one). */
export function wasDialedInThisRun(machineId: string): boolean {
  return dialedInThisRun.has(machineId);
}

export function cancelConnectionAttempt(machineId: string): void {
  revisions.set(machineId, (revisions.get(machineId) ?? 0) + 1);
  attempts.delete(machineId);
  unansweredChecks.delete(machineId);
}

/** Whether an attempt is dialling `machineId` now (its tunnel included), past any check of the old connection. */
export function isDialling(machineId: string): boolean {
  return attempts.get(machineId)?.dialed === true;
}

/** Ends a computer's connection and its Easy Connect tunnel; never throws. */
async function dropConnection(machineId: string): Promise<void> {
  unansweredChecks.delete(machineId);
  endConnectionBudget(machineId);
  await GhostexNative.disconnect(machineId).catch(() => undefined);
  await GhostexNative.stopTailcatForward(machineId).catch(() => undefined);
}

/** On iOS: each computer's native connect or disconnect in flight, with its attempt's drop of a result not kept. */
const changing = new Map<string, Promise<void>>();

/**
 * How long a newer attempt waits for that; a chosen value, not a measured connect time. A shorter wait lets an
 * explicit retry dial sooner behind a connect that hangs; a longer one lets fewer late connects land on a newer
 * connection. iOS has no deadline over a whole connect, only per stage: the tunnel bridge's 4 s check of a reused Easy
 * Connect tunnel and 20 s rendezvous (a start that waits on another caller's start has none of its own), 30 s for
 * dialling an accepted peer, and 20 s for each TCP connect and each blocking libssh2 call.
 */
const CHANGE_WAIT_MS = 30_000;

/**
 * Runs one native connect or disconnect of a connection attempt, after the computer's change in flight.
 *
 * CDXC:RemoteMachines 2026-11-12 WHY:
 * On iOS a native connect that comes up replaces the computer's connection and closes the one before it, and an attempt replaced meanwhile drops what it connected by the computer's id, so a connect still running when a newer attempt began (Reconnect, a restart redial, the move back to Tailscale, the reset of a computer that kept refusing channels) closed the newer attempt's connection and its terminals.
 * So a newer attempt's connect or disconnect waits for the one in flight and that drop; what an attempt does before or between them (credentials, route checks, the connection check) is not waited for.
 * The wait ends after CHANGE_WAIT_MS because iOS sets no deadline over a whole connect and a direct SSH connect in flight cannot be called off (stopping a registered Easy Connect forward can abort only its tunnel phase): past it the newer attempt goes ahead, and an older connect that lands later still replaces the newer connection, which under today's native registry contract only a native change can prevent.
 * Android registers a connect before it dials and a disconnect aborts it, so there nothing waits.
 */
async function changeConnection(
  machineId: string,
  assertCurrent: () => void,
  change: () => Promise<void>,
): Promise<void> {
  const earlier = changing.get(machineId);
  if (earlier !== undefined) await settledWithin(earlier, CHANGE_WAIT_MS);
  assertCurrent();
  if (Platform.OS !== 'ios') return change();
  const running = change();
  const settled = running.then(
    () => undefined,
    () => undefined,
  );
  changing.set(machineId, settled);
  try {
    await running;
  } finally {
    if (changing.get(machineId) === settled) changing.delete(machineId);
  }
}

/** Resolves once `promise` settled or `ms` passed, whichever is first. */
function settledWithin(promise: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([promise, elapsed]).finally(() => clearTimeout(timer));
}

/** What a connection attempt's dialling helpers use: its currency check and its native changes. */
type AttemptSteps = {
  assertCurrent: () => void;
  connect: (config: SshConfig) => Promise<void>;
  disconnect: () => Promise<void>;
};

/*
 * CDXC:RemotePairing 2026-11-11 WHY:
 * An entry paired again or given another address is another pairing, maybe another computer: the
 * connect running under the address before is ended with its connection and tunnel, so nothing of
 * the computer before is dialled, reused or saved under the entry (machines/pairingEpoch.ts).
 */
onPairingChanged((machineId) => {
  cancelConnectionAttempt(machineId);
  forgetRemoteEnvironment(machineId);
  clearDialBackoff(machineId, 'paired again');
  void dropConnection(machineId);
});

setDuplicateDisconnectHandler((staleMachineId) => {
  cancelConnectionAttempt(staleMachineId);
  forgetRemoteEnvironment(staleMachineId);
  void GhostexNative.disconnect(staleMachineId).catch(() => undefined);
  void GhostexNative.stopTailcatForward(staleMachineId).catch(() => undefined);
});

/** When the phone last ended a computer's connection itself to dial it again (a Retry, a check, a move back). */
const phoneReplacedAt = new Map<string, number>();

/**
 * Whether the phone ended `machineId`'s connection itself at or after `since`: a read that failed since then was
 * cut off by the phone, not the computer, and is read again (inventory/store.ts).
 */
export function replacedByPhoneSince(machineId: string, since: number): boolean {
  return (phoneReplacedAt.get(machineId) ?? -1) >= since;
}

/**
 * CDXC:RemoteMachines 2026-09-14 WHY:
 * Inventory, chat and terminal opens share one connection attempt per computer.
 * Explicit Retry supersedes old work so a hung request cannot hold the recovery path hostage.
 */
export function ensureConnected(
  machine: MachineConnectionTarget,
  options: {
    verify?: boolean;
    reset?: boolean;
    /** Why the caller asks, for the log line written when this replaces a connection. */
    reason?: string;
    /** The person asked for this: it dials even while the computer waits after unanswered dials (dialBackoff.ts). */
    dialNow?: boolean;
    /**
     * One dial inside that wait, for an upload that would end before it (`posixUpload.ts`). Without an answer the wait
     * goes on as it was, and other callers meanwhile get the wait's answer. Once the wait is cleared while it runs (the
     * app back in front, a terminal opened), they join this dial, as any other one. A network change or Retry calls it
     * off, but on iOS the next dial still waits until it has ended, 30 s at most (`changeConnection`).
     */
    withinWait?: boolean;
  } = {},
): Promise<void> {
  // A Cloud Box has no SSH: its chat link reaches it through `cloudBoxes/boxLink.ts`.
  // The demo computer has no SSH either: its inventory is bundled on the phone.
  if (isCloudBoxMachineId(machine.id) || isDemoMachine(machine)) return Promise.resolve();
  if (options.reset === true || options.dialNow === true)
    clearDialBackoff(machine.id, options.reason ?? 'asked by the person');
  const existing = attempts.get(machine.id);
  const refused = existing?.withinWait === true ? dialWaitError(machine.id) : null;
  if (existing !== undefined && refused !== null) {
    // Joined to that dial, the reconnect ladder would start its next delay only when it ends, and connect later.
    return GhostexNative.isConnected(machine.id).then((connected) => {
      if (!connected) throw refused;
      return existing.promise;
    });
  }
  if (existing && (!options.reset || existing.reset)) {
    return options.verify && !existing.verify && !existing.reset
      ? existing.promise.then(() =>
          // If the in-flight attempt actually dialed a brand new connection, verifying it 1 ms later with `echo` is redundant.
          existing.dialed
            ? undefined
            : ensureConnected(machine, { verify: true, ...(options.reason ? { reason: options.reason } : {}) }),
        )
      : existing.promise;
  }
  const revision = (revisions.get(machine.id) ?? 0) + 1;
  revisions.set(machine.id, revision);
  const epoch = pairingEpoch(machine.id);
  const assertCurrent = (): void => {
    if (revisions.get(machine.id) !== revision) {
      throw new Error('Connection attempt was replaced by a newer retry.');
    }
    if (!samePairing(machine.id, epoch)) {
      throw new Error('The computer was paired again while this connection attempt ran.');
    }
  };
  // A connection that came up after its attempt was replaced or the entry paired again is not kept:
  // the next ensureConnected would otherwise find it connected and use it (pairingEpoch.ts).
  const assertKept = async (): Promise<void> => {
    try {
      assertCurrent();
    } catch (error) {
      await dropConnection(machine.id);
      throw error;
    }
  };
  const steps: AttemptSteps = {
    assertCurrent,
    // A connection that comes up after the attempt was replaced is dropped before the next attempt's change.
    connect: (config) =>
      changeConnection(machine.id, assertCurrent, async () => {
        dialedInThisRun.add(machine.id);
        await GhostexNative.connect(machine.id, config);
        await assertKept();
      }),
    disconnect: () => changeConnection(machine.id, assertCurrent, () => GhostexNative.disconnect(machine.id)),
  };
  const attempt: Attempt = {
    promise: Promise.resolve(),
    reset: options.reset === true,
    verify: options.verify === true,
    dialed: false,
    withinWait: options.withinWait === true,
  };
  const dialing = (async () => {
    let replaceExisting = options.reset === true;
    let replacedBecause = options.reason ?? 'reset';
    if (!replaceExisting && (await GhostexNative.isConnected(machine.id))) {
      assertCurrent();
      if (!options.verify) return;
      const startedAt = Date.now();
      const checked = await probeConnection(machine.id, startedAt);
      // A late check of an attempt that was replaced meanwhile says nothing about the current connection.
      assertCurrent();
      const probe = judgeUnanswered(machine.id, checked);
      logAppEvent(`Connection: ${machine.id} check ${probe} in ${Date.now() - startedAt}ms`);
      // Busy or out of channels is a working connection: replacing it would only end what runs on it
      // (CDXC:RemoteMachines 2026-11-13 in src/remote/channelBudget.ts).
      if (probe === 'answered' || probe === 'busy' || probe === 'capacity' || probe === 'unknown') return;
      assertCurrent();
      /**
       * CDXC:RemoteMachines 2026-11-13 WHY:
       * The check's echo has its own lane now (src/remote/stallWatch.ts), so a stuck iPhone connection reaches
       * `stalled` here where it used to come back `busy` and be kept. Replacing it ends every plain shell's program,
       * so an automatic check (resume, network change, a failed read) follows the stall watch's rule: with a plain
       * shell open the connection is kept and the computer's Reset connection button shows. That holds for Easy
       * Connect too: it runs the same libssh2 session, and an echo that timed out does not prove its tunnel died. A
       * check that failed outright (`failed`: the socket is gone) still replaces it, and the user's Retry or Reset
       * (`reset: true`) never gets here and still replaces it.
       */
      const shells = plainShellsOpen(machine.id);
      if (probe === 'stalled' && shells > 0) {
        offerResetInstead(machine.id, `check ${probe}; ${shells} plain terminals open would end`);
        return;
      }
      if (probe === 'stalled' && machine.transport === 'tailcat') {
        /**
         * CDXC:RemotePairing 2026-11-07 WHY:
         * A probe that got no answer at all means the Easy Connect tunnel under SSH stalled (iOS
         * suspended the app, the network changed). Kept, the bridge would spend its own reuse check
         * (a disco ping of up to 4 s) finding the same thing before it builds a new tunnel, so the
         * phone waited about 9 s before it even began to reconnect (#490). A probe that failed at
         * once (the SSH socket closed) leaves the tunnel for the bridge to reuse.
         */
        await GhostexNative.stopTailcatForward(machine.id).catch(() => undefined);
        assertCurrent();
      }
      /**
       * CDXC:RemoteMachines 2026-09-22 WHY:
       * A connection that fails the probe is dead and must be torn down before the
       * replacement is dialed, not left in place until a new one lands. Native
       * isConnected keeps answering true for it, so if the reconnect fails (an
       * Easy Connect tunnel that died while iOS had the app suspended, a computer
       * that is briefly offline) every scheduled retry, which does not probe,
       * would return here as "connected" and the phone would never reconnect
       * until the app was killed.
       */
      replaceExisting = true;
      replacedBecause = `its check ${probe}${options.reason ? `, asked by ${options.reason}` : ''}`;
    }
    // A computer that did not answer its last dials is not dialled again before its wait ends (dialBackoff.ts).
    const waiting = dialWaitError(machine.id);
    if (waiting !== null && !attempt.withinWait) throw waiting;
    const dialStartedAt = Date.now();
    if (replaceExisting) {
      if (await GhostexNative.isConnected(machine.id).catch(() => false)) {
        // Before `endConnectionBudget` below refuses what waits on the old connection.
        logAppEvent(
          `Connection: ${machine.id} replaced by the phone (${replacedBecause}; app ${whereTheAppIs()}). ${channelSnapshot(machine.id)}`,
        );
      }
      phoneReplacedAt.set(machine.id, Date.now());
      endConnectionBudget(machine.id);
      await steps.disconnect();
    }
    assertCurrent();
    const config = await resolveSshConfig(machine);
    assertCurrent();
    attempt.dialed = true;
    dialedInThisRun.add(machine.id);
    try {
      await dial(machine, config, epoch, steps, assertKept);
    } catch (error) {
      const code = unansweredDialCode(error);
      const unnoticed = attempt.withinWait && dialWaitMs(machine.id) > 0;
      if (code !== null && !unnoticed && samePairing(machine.id, epoch)) {
        noteDialFailure(
          machine.id,
          code,
          error instanceof Error ? error.message : String(error),
          tailscaleOffNote(machine),
        );
      }
      throw error;
    }
    noteDialSuccess(machine.id);
    unansweredChecks.delete(machine.id);
    noteConnected(machine, Date.now() - dialStartedAt);
  })();
  const promise = withAttemptDeadline(machine.id, revision, dialing);
  attempt.promise = promise;
  attempts.set(machine.id, attempt);
  const clear = (): void => {
    if (attempts.get(machine.id) === attempt) attempts.delete(machine.id);
  };
  void promise.then(clear, clear);
  return promise;
}

/** Checks in a row that got no answer (`busy`, `unknown`) over at least this long count as a stalled connection. */
const UNANSWERED_CHECKS_TO_STALL = 3;
const UNANSWERED_SPAN_MS = 60_000;
/** A check this long after the run's last one starts a new run: checks far apart say nothing about one stall. */
const UNANSWERED_GAP_MS = 90_000;
const unansweredChecks = new Map<string, { checks: number; since: number; last: number }>();

/**
 * `outcome`, or `stalled` when it ends a run of checks that got no answer for a minute.
 *
 * CDXC:RemoteMachines 2026-12-04 WHY:
 * `busy` and `unknown` keep the connection, which is right for one check: another check holds the probe lane, or a
 * transfer is under way. But the lane is given back only when its native echo ends, so an echo that never ends made
 * every later check `busy` and kept a dead connection until the app was force-quit (issue #1163). Three such checks
 * over a minute, each within `UNANSWERED_GAP_MS` of the one before, with no transfer running, are treated as the
 * stall they are; an answer, any other outcome, a long gap, or the connection being called off or ended starts the
 * count again.
 */
function judgeUnanswered(machineId: string, outcome: ProbeOutcome): ProbeOutcome {
  if (outcome !== 'busy' && outcome !== 'unknown') {
    unansweredChecks.delete(machineId);
    return outcome;
  }
  if (linkTransferring(machineId)) return outcome;
  const now = Date.now();
  const earlier = unansweredChecks.get(machineId);
  const run =
    earlier !== undefined && now - earlier.last <= UNANSWERED_GAP_MS ? earlier : { checks: 0, since: now, last: now };
  run.checks += 1;
  run.last = now;
  unansweredChecks.set(machineId, run);
  if (run.checks < UNANSWERED_CHECKS_TO_STALL || now - run.since < UNANSWERED_SPAN_MS) return outcome;
  unansweredChecks.delete(machineId);
  logAppEvent(
    `Connection: ${machineId} ${run.checks} checks in ${Math.round((now - run.since) / 1000)} s got no answer (last ${outcome}); counted as stalled`,
  );
  return 'stalled';
}

/**
 * The longest one connection attempt may take, past the slowest dial that still ends by itself: every Easy Connect
 * address in turn, each with its rendezvous, dial, TCP and SSH stages (CHANGE_WAIT_MS above lists them).
 */
const ATTEMPT_DEADLINE_MS = 150_000;
/** How long each native call of a called-off attempt's teardown (disconnect, tunnel stop) may take. */
const TEARDOWN_STEP_MS = 10_000;

/**
 * `dialing`, or an `E_TIMEOUT` failure once it has run `ATTEMPT_DEADLINE_MS` while still the computer's attempt.
 *
 * CDXC:RemoteMachines 2026-12-04 WHY:
 * Every chat request, picture upload, retry and return to the app joins the computer's one attempt
 * (`ensureConnected`), and only a Reset replaced it. A native call that never answered (a connect, a disconnect or
 * an `isConnected` with no deadline of its own) left that attempt pending for good: "Reconnecting…" stayed, pictures
 * spun, and only a force-quit started over (issue #1163). Past the deadline the attempt is called off: its revision
 * moves on, so nothing it still does is kept, and its connection and tunnel are ended. The teardown is one more native
 * change (`changeConnection`), and each of its native calls is skipped once a newer attempt began, so it cannot end a
 * newer attempt's connection or tunnel. Each of those calls gets `TEARDOWN_STEP_MS` of its own, apart from the wait
 * for the change already in flight, so a disconnect that hangs too still ends the teardown and frees the computer's
 * change slot, and the tunnel is still stopped after it. Until the teardown has ended the attempt stays the computer's
 * attempt, so a caller that asks meanwhile waits for it, and only then do its callers get `E_TIMEOUT` and the next
 * caller dials again. A Reset during the teardown is the only newer attempt that can begin before it ends.
 */
function withAttemptDeadline(machineId: string, revision: number, dialing: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const timedOut = Object.assign(new Error(`${machineNameById(machineId)} did not connect in time.`), {
        code: 'E_TIMEOUT',
      });
      // A newer attempt already replaced this one: only the callers still waiting on it are let go.
      if (revisions.get(machineId) !== revision) {
        reject(timedOut);
        return;
      }
      logAppEvent(
        `Connection: ${machineId} attempt not finished after ${ATTEMPT_DEADLINE_MS / 1000} s (app ${whereTheAppIs()}); called off so the next try dials again`,
      );
      const teardownRevision = revision + 1;
      revisions.set(machineId, teardownRevision);
      unansweredChecks.delete(machineId);
      const ours = (): boolean => revisions.get(machineId) === teardownRevision;
      const teardown = changeConnection(
        machineId,
        () => {
          if (!ours()) throw new Error('A newer connection attempt began before the teardown.');
        },
        async () => {
          endConnectionBudget(machineId);
          const disconnected = await withinDeadline(
            GhostexNative.disconnect(machineId).then(
              () => true,
              () => true,
            ),
            TEARDOWN_STEP_MS,
          );
          if (disconnected === 'late') {
            logAppEvent(`Connection: ${machineId} disconnect still running after ${TEARDOWN_STEP_MS / 1000} s`);
          }
          if (!ours()) return;
          await withinDeadline(
            GhostexNative.stopTailcatForward(machineId).catch(() => undefined),
            TEARDOWN_STEP_MS,
          );
        },
      ).catch(() => undefined);
      void teardown.then(() => reject(timedOut));
    }, ATTEMPT_DEADLINE_MS);
  });
  return Promise.race([dialing, late]).finally(() => clearTimeout(timer));
}

/** Dials `machine` over the route it is set up for; throws the dial's failure. */
async function dial(
  machine: MachineConnectionTarget,
  config: SshConfig,
  epoch: number,
  steps: AttemptSteps,
  assertKept: () => Promise<void>,
): Promise<void> {
  if (machine.transport === 'tailcat') {
    const pairedAddress = await connectEasyConnect(machine, config, steps);
    await assertKept();
    refreshEasyConnectAddressesSoon(machine, { epoch, pairedAddress });
  } else if (hasEasyConnectRoute(machine)) {
    await connectEitherRoute(machine, config, steps);
    await assertKept();
    refreshEasyConnectAddressesSoon(machine, { epoch, pairedAddress: null, secondRoute: true });
    // Whether Easy Connect is still on there, so a computer that turned it off is not dialled
    // through it next time (CDXC:RemotePairing 2026-11-13 in machines/routeChoice.ts).
    setTimeout(() => {
      // Paired again or edited meanwhile: the answer would be another computer's.
      if (samePairing(machine.id, epoch)) void checkEasyConnectOn(machine);
    }, EASY_CONNECT_CHECK_DELAY_MS);
  } else {
    // A Tailscale computer is not dialled while Tailscale is off on this phone (tailscaleOff.ts).
    await refuseWhileTailscaleOff(machine);
    steps.assertCurrent();
    await steps.connect(config);
  }
  await assertKept();
}

/** Waits after a connect before asking whether Easy Connect is on there, so the connect's own work goes first. */
const EASY_CONNECT_CHECK_DELAY_MS = 3_000;

/**
 * Dials a Tailscale or SSH computer that also has Easy Connect: Tailscale first, Easy Connect when
 * it doesn't answer, or Easy Connect first when Tailscale is off on this phone (routeChoice.ts,
 * CDXC:RemotePairing 2026-11-12). Throws the first route's failure when neither connects.
 */
async function connectEitherRoute(
  machine: MachineConnectionTarget,
  config: SshConfig,
  steps: AttemptSteps,
): Promise<void> {
  // Easy Connect only where the person chose to fall back to it (CDXC:RemotePairing 2026-11-13 in
  // machines/easyConnectRoute.ts) and the computer said its switch is on; otherwise only the route
  // the person set up, with its full time (CDXC:RemotePairing 2026-11-13 in machines/routeChoice.ts).
  // Do not read Easy Connect credentials or dial candidates before attempting Tailscale.
  const [choice, ecOn] = await Promise.all([fallbackChoice(machine.id), knownEasyConnectOn(machine.id)]);
  steps.assertCurrent();
  const easyConnectAllowed = choice === 'yes' && ecOn === true;
  if (!easyConnectAllowed) {
    await refuseWhileTailscaleOff(machine);
    steps.assertCurrent();
    await steps.connect(config);
    await GhostexNative.stopTailcatForward(machine.id).catch(() => undefined);
    setActiveRoute(machine.id, 'tailscale');
    return;
  }
  const order = routeDialOrder(await tailscaleOnPhone());
  steps.assertCurrent();
  let firstError: unknown = null;
  let fallbackError: { error: unknown } | null = null;
  for (const [index, route] of order.entries()) {
    const startedAt = Date.now();
    // Easy Connect went first and failed; Tailscale, off on this phone, would only run out its time (tailscaleOff.ts).
    if (route === 'tailscale' && firstError !== null && (await tailscaleOffFor(machine))) continue;
    try {
      if (route === 'tailscale') {
        // A short head start only when Easy Connect is next; as the last try it keeps its full time.
        await steps.connect(index === 0 ? withTailscaleHeadStart(config) : config);
        // The Easy Connect tunnel of an earlier connect is not needed on Tailscale.
        await GhostexNative.stopTailcatForward(machine.id).catch(() => undefined);
      } else {
        const [routeConfig, candidates] = await Promise.all([
          easyConnectConfig(machine, config),
          easyConnectDialCandidates(machine.id),
        ]);
        steps.assertCurrent();
        if (routeConfig === null || candidates.length === 0) {
          // No saved Easy Connect key/candidates: fall back to the Tailscale-only path once with its
          // full connect timeout so Tailscale-first attempts (2s head start) and Easy-Connect-first
          // attempts both preserve prior Tailscale-only behavior without dialing Tailscale twice.
          try {
            await refuseWhileTailscaleOff(machine);
            steps.assertCurrent();
            await steps.connect(config);
            await GhostexNative.stopTailcatForward(machine.id).catch(() => undefined);
            setActiveRoute(machine.id, 'tailscale');
            logAppEvent(`Connection: ${machine.id} connected over tailscale in ${Date.now() - startedAt}ms`);
            return;
          } catch (error) {
            steps.assertCurrent();
            fallbackError = { error };
            break;
          }
        }
        await connectEasyConnect(machine, routeConfig, steps, candidates);
      }
      setActiveRoute(machine.id, route);
      logAppEvent(`Connection: ${machine.id} connected over ${route} in ${Date.now() - startedAt}ms`);
      return;
    } catch (error) {
      // Replaced or paired again: the attempt ends here, and its failure is not reported as the route's.
      steps.assertCurrent();
      firstError ??= error;
      const code = (error as { code?: unknown } | null)?.code;
      logAppEvent(
        `Connection: ${machine.id} could not connect over ${route} (${typeof code === 'string' ? code : 'error'})`,
      );
      if (!triesOtherRoute(code)) throw error;
      // A half-built connection must not be what the other route's connect finds.
      await steps.disconnect().catch(() => undefined);
    }
  }
  setActiveRoute(machine.id, null);
  throw fallbackError !== null ? fallbackError.error : firstError;
}

/**
 * Dials an Easy Connect machine at each of its addresses in turn (ours first, then the public
 * relays; CDXC:RemotePairing 2026-11-06 in machines/easyConnectAddresses.ts) until one connects,
 * and throws the last failure when none does.
 */
async function connectEasyConnect(
  machine: MachineConnectionTarget,
  config: SshConfig,
  steps: AttemptSteps,
  preloadedCandidates?: DialCandidate[],
): Promise<string | null> {
  // What a connect proves counts for the pairing it began under (machines/provenComputer.ts): the
  // paired tailcat address for Easy Connect, or host:port for a Tailscale/SSH fallback route.
  const pairedAddress =
    machine.transport === 'tailcat' ? await getTailcatToken(machine.id) : sshProofScope(machine);
  const candidates = preloadedCandidates ?? (await easyConnectDialCandidates(machine.id));
  steps.assertCurrent();
  // This computer's own key once it accepted one, the phone's shared key otherwise (easyConnectLinkKeyState.ts).
  await applyEasyConnectLinkKey(machine.id);
  steps.assertCurrent();
  if (candidates.length === 0) {
    await steps.connect(config);
    return pairedAddress;
  }
  for (let index = 0; ; index += 1) {
    const candidate = candidates[index]!;
    const next = candidates[index + 1] ?? null;
    const startedAt = Date.now();
    try {
      // A connection that came up after the computer was paired again is dropped here (`steps.connect`).
      await steps.connect({ ...config, tailcatToken: candidate.address });
    } catch (error) {
      // Replaced or paired again: the attempt ends here, and its failure is not reported as the address's.
      steps.assertCurrent();
      noteEasyConnectDial(machine.id, candidate, { ok: false, elapsedMs: Date.now() - startedAt, next, error });
      if (next === null) throw error;
      // A half-built connection must not be what the next address's connect finds.
      await steps.disconnect().catch(() => undefined);
      continue;
    }
    noteEasyConnectDial(machine.id, candidate, { ok: true, elapsedMs: Date.now() - startedAt });
    // This record reached the computer behind this address: an older record of the same computer stops now.
    noteConnectedThrough(machine.id, pairedAddress, candidate.address, (staleMachineId) => {
      cancelConnectionAttempt(staleMachineId);
      void GhostexNative.disconnect(staleMachineId).catch(() => undefined);
      void GhostexNative.stopTailcatForward(staleMachineId).catch(() => undefined);
    });
    return pairedAddress;
  }
}

/**
 * Whether the shared connection still answers, in order of precedence:
 * - `answered`: the echo came back (or, while a heavy transfer is under way, anything came back after `since`: the
 *   probe would only queue behind it; CDXC:RemoteMachines 2026-11-10 in src/remote/linkActivity.ts).
 * - `busy`: another check holds the probe lane (`E_BUSY`); this echo never left, so it says nothing. The echo runs in
 *   its own lane, never behind the command slots: three slow commands used to make every check `busy`, which kept an
 *   iPhone connection whose opens were stuck (src/remote/stallWatch.ts).
 * - `capacity`: the computer refused the echo's channel while the connection is up. A known gxserver forward is asked
 *   for the log only: its answer proves the link alive, and its silence (gxserver down, forwarding off) proves
 *   nothing about SSH. The refusal itself already went to the escape path (`channelPressure.ts`).
 * - `stalled`: the echo went out and got no answer in time, or its channel failed to open only after
 *   `STALL_SUSPECT_MS` (the iPhone's stuck open, not the computer refusing).
 * - `failed`: any other error, a wrong answer, or a channel refused on a connection that is gone or was replaced
 *   while the echo waited (that refusal is the old connection's and is reported against nothing).
 * - `unknown`: the check found nothing by its own deadline (`PROBE_GRACE_MS` past the echo's), or the echo got no
 *   answer while a heavy transfer was under way. It never replaces a connection by itself.
 * It never runs the chat handshake or dials: it asks only what already exists, so it cannot wait on the
 * `ensureConnected` it runs inside.
 */
export type ProbeOutcome = 'answered' | 'busy' | 'capacity' | 'stalled' | 'failed' | 'unknown';

/**
 * How long past the echo's own bound the whole check may take before it answers `unknown`.
 *
 * CDXC:RemoteMachines 2026-11-14 WHY:
 * The check had no deadline of its own: it waited for heavy transfers to end, and on the iPhone the echo's native
 * timeout needs the connection's actor, which a terminal's start can hold for up to 20 s. Exports showed a 5 s check
 * answering after 30 to 50 s. Now the check settles by its deadline whatever native does; `unknown` keeps the
 * connection, and the echo keeps the probe lane until its native call really ends, so a check that follows meanwhile
 * answers `busy` at once.
 */
const PROBE_GRACE_MS = 2_000;

async function probeConnection(machineId: string, since: number, timeoutMs = PROBE_TIMEOUT_MS): Promise<ProbeOutcome> {
  const startedAt = Date.now();
  // Set once the deadline answered: a check still waiting for a transfer then sends no echo, so it cannot take the
  // probe lane of a connection that replaced this one meanwhile.
  const expired = { value: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'unknown'>((resolve) => {
    timer = setTimeout(() => {
      expired.value = true;
      resolve('unknown');
    }, timeoutMs + PROBE_GRACE_MS);
  });
  const checked = runProbe(machineId, since, timeoutMs, expired);
  // What the abandoned check finds later is no longer anyone's answer.
  checked.catch(() => undefined);
  try {
    const outcome = await Promise.race([checked, late]);
    if (outcome === 'unknown') {
      logAppEvent(
        `Connection: ${machineId} check unknown after ${Date.now() - startedAt}ms (${linkTransferring(machineId) ? 'a large transfer is under way' : 'no answer by its deadline'}). ${channelSnapshot(machineId)}`,
      );
    }
    return outcome;
  } finally {
    clearTimeout(timer);
  }
}

async function runProbe(
  machineId: string,
  since: number,
  timeoutMs: number,
  expired: { value: boolean },
): Promise<ProbeOutcome> {
  const generation = connectionGeneration(machineId);
  if ((await waitForLinkProgressOrIdle(machineId, since)) === 'progress') return 'answered';
  if (expired.value || connectionGeneration(machineId) !== generation) return 'unknown';
  const outcome = await echoProbe(machineId, timeoutMs);
  // An upload tells JavaScript nothing until it (or its piece) ends, so an echo queued behind one proves nothing stuck.
  return outcome === 'stalled' && linkTransferring(machineId) ? 'unknown' : outcome;
}

async function echoProbe(machineId: string, timeoutMs: number): Promise<ProbeOutcome> {
  const startedAt = Date.now();
  const generation = connectionGeneration(machineId);
  try {
    // echo is understood by POSIX shells, Windows cmd and PowerShell.
    const probe = await withProbeChannel(machineId, () =>
      // Android builds with the native lane run the check outside the command slots (src/remote/probeLane.ts).
      nativeProbeLane()
        ? GhostexNative.exec(machineId, 'echo __GHOSTEX_CONNECTED__', timeoutMs, 'probe')
        : GhostexNative.exec(machineId, 'echo __GHOSTEX_CONNECTED__', timeoutMs),
    );
    const answered = probe.exitCode === 0 && probe.stdout.includes('__GHOSTEX_CONNECTED__');
    if (answered) noteLinkProgress(machineId);
    return answered ? 'answered' : 'failed';
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'E_BUSY') return 'busy';
    if (isChannelRefusal(error) && isSlowOpenFailure(startedAt)) return 'stalled';
    if (isChannelRefusal(error)) {
      // Native isConnected names the computer, not the connection: a replacement that came up while the echo waited
      // answers true, so the generation is compared before and after asking.
      if (connectionGeneration(machineId) !== generation) return 'failed';
      if (!(await GhostexNative.isConnected(machineId).catch(() => false))) return 'failed';
      if (connectionGeneration(machineId) !== generation) return 'failed';
      // The echo's lane is outside the command budget, which reported refusals for it before; the escape path
      // (src/remote/channelPressure.ts) still needs to hear a fast one.
      reportChannelRefused(machineId);
      const http = await askKnownGxserver(machineId);
      logAppEvent(`Connection: ${machineId} refused the check's channel; gxserver over the forward: ${http}`);
      return 'capacity';
    }
    return code === 'E_TIMEOUT' ? 'stalled' : 'failed';
  }
}

/**
 * `GET /api/health` over the gxserver port a handshake already learned, or `no forward` when none did. It may open a
 * local listener for that port (never a new SSH connection or a handshake), and the whole question, the native
 * listener included, is bounded by `PROBE_TIMEOUT_MS`. It only feeds the log.
 */
async function askKnownGxserver(machineId: string): Promise<'answered' | 'no answer' | 'no forward'> {
  const port = knownGxserverPort(machineId);
  if (port === null) return 'no forward';
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<'no answer'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve('no answer');
    }, PROBE_TIMEOUT_MS);
  });
  const asked = (async (): Promise<'answered'> => {
    const { localPort } = await GhostexNative.startPortForward(machineId, port, GXSERVER_FORWARD_HOST);
    const response = await fetch(`http://127.0.0.1:${localPort}/api/health`, { signal: controller.signal });
    await response.text();
    return 'answered';
  })().catch((): 'no answer' => 'no answer');
  try {
    return await Promise.race([asked, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

const PROBE_TIMEOUT_MS = 5_000;

/**
 * The stall watch's check (src/remote/stallWatch.ts): the same echo, bounded by `STALL_SUSPECT_MS`. A `failed` check
 * whose connection native now reports closed, with no newer connection since, is `lost`: the iPhone's SSH marks a
 * dead socket without sending a disconnect event, so nothing else would replace it.
 */
export async function checkStalledConnection(machineId: string): Promise<StallCheckOutcome> {
  const generation = connectionGeneration(machineId);
  const deadline = Date.now() + STALL_SUSPECT_MS + PROBE_GRACE_MS;
  const outcome = await probeConnection(machineId, Date.now(), STALL_SUSPECT_MS);
  if (outcome !== 'failed' || connectionGeneration(machineId) !== generation) return outcome;
  // The same deadline covers asking native whether the socket closed: on the iPhone that call waits for the
  // connection's actor, which a terminal's start can hold for 20 s (CDXC:RemoteMachines 2026-11-14 at PROBE_GRACE_MS).
  const connected = await withinDeadline(
    GhostexNative.isConnected(machineId).catch(() => null),
    deadline - Date.now(),
  );
  if (connected === 'late') {
    logAppEvent(`Connection: ${machineId} check unknown: no answer from the phone's SSH by the check's deadline`);
    return 'unknown';
  }
  if (connected !== false || connectionGeneration(machineId) !== generation) return outcome;
  return 'lost';
}

/** `task`'s answer, or `late` when it has none within `ms` (what it answers later is dropped). */
async function withinDeadline<T>(task: Promise<T>, ms: number): Promise<T | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), Math.max(0, ms));
  });
  try {
    return await Promise.race([task, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function reconnectMachine(machine: MachineConnectionTarget, reason = 'Retry'): Promise<void> {
  return ensureConnected(machine, { reset: true, reason });
}
