/**
 * Connect two of this phone's computers to each other, so each can open the other's chats and terminals.
 *
 * CDXC:RemotePairing 2026-11-14 DECISION:
 * User, on the Easy Connect page (Q5: "let a phone paired with both computers link them to each other", and "make this
 * require an are you sure?"): after the person confirms on the phone, the phone runs, for each direction, what the
 * desktop's Connect both ways runs. It asks the first computer for its code (`remotePairingCode` with `openTunnel`,
 * which answers a paired phone), hands it to the second (`connectBackToComputer`, where this phone's own sign-in
 * proves who asks), approves the second computer's request on the first with this phone's usual Approve (Face ID when
 * that computer asks for it), and waits until the second has added the first. A computer from before this answers the
 * route as unknown, and the phone says to update Ghostex there. JavaScript only, so it ships over the air.
 * The steps and their ends are in `linkRun.ts`; this file makes the calls.
 * SEE-ALSO: server/src/remote_access/connect_back.rs in the Ghostex repo (the computers' side).
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import { GhostexNative } from '../../modules/ghostex-native/src';
import { ensureConnected, replacedByPhoneSince } from '../remote/connection';
import { approveRequest, denyRequest, listApprovals } from '../security/approvals';
import type { MachineConnectionTarget } from './credentials';
import {
  LINK_LIMITS,
  LinkError,
  NoAnswer,
  runLink,
  type LinkDirection,
  type LinkIdentity,
  type LinkIo,
  type LinkProgress,
} from './linkRun';

export { LinkError, sameComputer } from './linkRun';
export type { LinkDirection, LinkEnding, LinkIdentity, LinkProgress } from './linkRun';

export type LinkComputer = MachineConnectionTarget & { name: string };

/** A computer's own refusal, with its code. */
class RefusedCall extends LinkError {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message, code === 'sameComputer' ? 'sameComputer' : 'refused');
  }
}

async function call(
  machine: MachineConnectionTarget,
  method: string,
  params: Record<string, unknown>,
  timeoutMs: number,
) {
  const link = chatMachineLink(machine);
  await link.routeOrRepair();
  const answer = await link.rpc(method, params, timeoutMs);
  if (answer.error === null) return answer.result;
  if (answer.error.code === 'unreachable') throw new NoAnswer(answer.error.message);
  throw new RefusedCall(answer.error.message, answer.error.code ?? null);
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** A route an older Ghostex doesn't have ("No gxserver endpoint for POST …", `notFound`). */
function unknownRoute(error: unknown): boolean {
  if (!(error instanceof RefusedCall)) return false;
  return error.code === 'notFound' || /no gxserver endpoint|not found/i.test(error.message);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** What `computer` says about itself and the computers saved there (`savedServerIds`, Ghostex after 14.2.0). */
export async function identifyComputer(computer: MachineConnectionTarget): Promise<LinkIdentity> {
  const answer = record(await call(computer, 'listConnectedComputers', {}, LINK_LIMITS.identify));
  const saved = answer?.savedServerIds;
  return {
    serverId: text(answer?.serverId),
    name: text(answer?.name),
    saved: Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : null,
  };
}

/** `host` no longer accepts the computer it knows as `deviceId`. */
export async function takeBackAccess(host: LinkComputer, deviceId: string): Promise<void> {
  try {
    await call(host, 'removePairedDevice', { deviceId }, LINK_LIMITS.identify);
  } catch (error) {
    if (error instanceof NoAnswer) throw new LinkError(`This phone can't reach ${host.name}. Try again.`, 'unreachable');
    throw error;
  }
}

const ASK_TIMEOUT_MS = 20_000;
const START_TIMEOUT_MS = 30_000;

/** `host`'s one-time code, as `connectBackToComputer` takes it. Auto-enables Easy Connect on managed hosts when off. */
async function codeOf(host: LinkComputer): Promise<Record<string, unknown>> {
  const readCode = async () => {
    // `linking`: this phone answers the request the code makes, so the computer's own card waits for it.
    const answer = record(
      await call(host, 'remotePairingCode', { openTunnel: true, linking: true }, ASK_TIMEOUT_MS),
    );
    const code = record(record(answer?.easyConnect)?.code);
    return {
      address: text(code?.address),
      port: typeof code?.port === 'number' ? code.port : null,
      secret: text(code?.secret),
      name: text(code?.name) ?? host.name,
      user: text(code?.user),
      sshPort: typeof code?.sshPort === 'number' ? code.sshPort : 22,
    };
  };
  let fields = await readCode();
  if (fields.address === null || fields.port === null || fields.user === null) {
    // Headless linking (W593): auto-enable Easy Connect on managed hosts and wait for startup.
    let enabled = false;
    try {
      await call(host, 'updateTailcatState', { kind: 'setEnabled', enabled: true }, START_TIMEOUT_MS);
      enabled = true;
    } catch {
      // Fall through to the disabled message below.
    }
    if (enabled) {
      const deadline = Date.now() + 8_000;
      while (Date.now() < deadline) {
        try {
          fields = await readCode();
          if (fields.address !== null && fields.port !== null && fields.user !== null) {
            break;
          }
        } catch {
          // Keep polling until the helper finishes starting or the deadline lapses.
        }
        await sleep(500);
      }
      if (fields.address === null || fields.port === null || fields.user === null) {
        throw new LinkError(
          `Easy Connect was turned on on ${host.name} but is still starting. Wait a moment and try again.`,
          'refused',
        );
      }
    }
  }
  if (fields.address === null || fields.port === null || fields.user === null) {
    throw new LinkError(`Easy Connect is off on ${host.name}. Turn it on there, then try again.`, 'refused');
  }
  if (fields.secret === null) {
    throw new LinkError(`${host.name} didn't give this phone a code. Update Ghostex there, then try again.`, 'refused');
  }
  return fields;
}

const linkIo: LinkIo<LinkComputer> = {
  identify: identifyComputer,
  code: codeOf,
  async start(joiner, code) {
    let started: Record<string, unknown> | null;
    try {
      started = record(await call(joiner, 'connectBackToComputer', code, LINK_LIMITS.start));
    } catch (error) {
      if (unknownRoute(error)) throw new LinkError(`Update Ghostex on ${joiner.name} first, then try again.`, 'refused');
      throw error;
    }
    const pendingId = text(started?.pendingId);
    if (pendingId === null) {
      throw new LinkError(`${joiner.name} sent an answer this phone can't read. Try again.`, 'refused');
    }
    return pendingId;
  },
  async request(host, pendingId) {
    return (await listApprovals(host)).find((candidate) => candidate.target === pendingId);
  },
  approve: approveRequest,
  deny: (host, request) => denyRequest(host, request.id),
  async status(joiner, pendingId) {
    const status = record(await call(joiner, 'computerPairingStatus', { pendingId }, LINK_LIMITS.status));
    return {
      status: text(status?.status),
      machineAdded: status?.machineAdded === true,
      sshKeyInstalled: status?.sshKeyInstalled === true,
      deviceId: text(status?.deviceId),
    };
  },
  async cancel(joiner, pendingId) {
    await call(joiner, 'cancelComputerPairing', { pendingId }, LINK_LIMITS.cleanUp);
  },
  async reach(computer) {
    const since = Date.now();
    const wasUp = await GhostexNative.isConnected(computer.id).catch(() => false);
    // The person is waiting for this computer now, so it is dialled even inside a wait after unanswered dials.
    await ensureConnected(computer, { verify: true, dialNow: true, reason: 'connecting two computers' });
    const renewed = !wasUp || replacedByPhoneSince(computer.id, since);
    if (renewed) chatMachineLink(computer).forgetRoute();
    return renewed;
  },
};

/** Connects two of this phone's computers; throws a `LinkError` that says how it ended. */
export async function linkComputers(
  first: LinkComputer,
  second: LinkComputer,
  onProgress: (progress: LinkProgress) => void,
  direction: LinkDirection = 'both',
  options: { signal?: AbortSignal; onAdded?: (added: string, deviceId: string | null) => void } = {},
): Promise<void> {
  try {
    await runLink(linkIo, first, second, { direction, onProgress, ...options });
  } catch (error) {
    if (error instanceof LinkError) throw error;
    const message = error instanceof Error && error.message.length > 0 ? error.message : 'Something went wrong.';
    throw new LinkError(message, error instanceof NoAnswer ? 'unreachable' : 'refused');
  }
}
