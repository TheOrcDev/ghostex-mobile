/**
 * Moves a chat to another project or computer for the chat core (`moveChat`,
 * packages/gx-chat-core/src/extras/chat_move.rs, where the user's decision lives), and the lists the where pill's
 * sheet offers for it.
 *
 * On the chat's own computer gxserver does it in one call, after answering what to ask first
 * (`/api/checkProjectMove`), and can take it back. To another one this phone carries it, because only it is
 * connected to both: packed where it is, unpacked where it goes, and closed where it was once it is there
 * (server/src/joined_chat/computer.rs). Anything that fails before the chat is there gives it back.
 * SEE-ALSO: apps/desktop/src/app/gx_store/chat_move.rs (the desktop's).
 */

import type { UnifiedChoiceMachine, UnifiedProjectChoice } from '../../contract/unified/choices';
import { moveSessionToProjectCommand } from '../../commands/ghostexCli';
import { clearToast, showToast } from '../../components/common/appToast';
import { runGhostexCli } from '../../components/sessions/cli';
import { branchDifferenceLine } from '../../contract/handoff/handoff';
import { homeProjectIdIn, noProjectIdIn } from '../../contract/chief';
import { useInventoryStore } from '../../inventory/store';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { projectChoicesNow, repoKeyOfProject } from '../../screens/sessions-screen/new-session-place';
import { machineTargetFor } from '../../screens/terminal-screen/session-lookups';
import { attachSessionKey, useTerminalStore } from '../../terminal/sessions';
import type { ChatRpcError } from '../rust/events';
import { chatMachineLink } from '../rust/machine-link';
import { sessionChatRpc } from '../rust/transport';
import { isHomeProject, mainHubMachineChoice } from './composer/draftProjectChoices';
import { openSessionTab, projectBranch } from './sessionShell';

/** Stopping the agent, reading a long chat and carrying its files take a while. */
const STEP_TIMEOUT_MS = 180_000;

/** The projects a started chat can go to, without No project and home (a chat there leaves, none arrives). */
export function chatMoveProjects(machineId: string): UnifiedProjectChoice[] {
  const inventories = useInventoryStore.getState().inventoriesByMachineId;
  return projectChoicesNow(machineId).flatMap((choice) => {
    const machines = choice.machines.filter((machine) => {
      const summary = inventories[machine.machineId]?.summary ?? null;
      return machine.projectId !== noProjectIdIn(summary) && machine.projectId !== homeProjectIdIn(summary);
    });
    if (machines.length === 0) return [];
    const picked = choice.machines[choice.selected]?.machineId;
    return [{ ...choice, machines, selected: Math.max(0, machines.findIndex((entry) => entry.machineId === picked)) }];
  });
}

/** A computer of the sheet's list; one without the project (`projectId` empty) says so and can't be picked. */
export type ChatMoveComputers = { project: string; machines: UnifiedChoiceMachine[] };

/** The computers a started chat can go to with its project, then the ones that don't have the project. */
export function chatMoveComputers(machineId: string, projectId: string): ChatMoveComputers | null {
  // A chat in No project goes to No project there.
  if (isHomeProject(machineId, projectId)) {
    const home = mainHubMachineChoice();
    return home === null ? null : { project: home.label, machines: home.machines };
  }
  const choices = projectChoicesNow(machineId);
  const repoKey = repoKeyOfProject(machineId, projectId);
  const own = choices.find((choice) => choice.repoKey === repoKey);
  if (own === undefined) return null;
  // The chat's own row stands for the project it is in, which can be a worktree of the repository.
  const machines = own.machines.map((machine) =>
    machine.machineId === machineId ? { ...machine, projectId } : machine,
  );
  for (const machine of choices.flatMap((choice) => choice.machines)) {
    if (!machines.some((known) => known.machineId === machine.machineId)) {
      machines.push({ machineId: machine.machineId, label: machine.label, connected: machine.connected, projectId: '' });
    }
  }
  return { project: own.label, machines };
}

/** The core's `moveChat` params. */
export type ChatMoveRequest = {
  machineId: string;
  projectId: string;
  /** The project's name. */
  project: string;
  computer: string;
  fromComputer: string;
  stopWorking: boolean;
  branchesSeen: boolean;
  /** Answer with the question (`askFirst`) instead of moving. */
  askFirst: boolean;
};

export function chatMoveRequest(params: unknown): ChatMoveRequest | null {
  const fields = (typeof params === 'object' && params !== null ? params : {}) as Record<string, unknown>;
  const text = (key: string): string => (typeof fields[key] === 'string' ? (fields[key] as string).trim() : '');
  if (text('machineId').length === 0 || text('projectId').length === 0) return null;
  return {
    machineId: text('machineId'),
    projectId: text('projectId'),
    project: text('project'),
    computer: text('computer'),
    fromComputer: text('fromComputer'),
    stopWorking: fields.stopWorking === true,
    branchesSeen: fields.branchesSeen === true,
    askFirst: fields.askFirst === true,
  };
}

/** What a move to another project asks before it goes (gx-chat-core `MoveQuestion`). */
export type MoveQuestion = { title: string; body: string; go: string; stopsWork: boolean };

/** Why the chat did not go: gxserver's code and its sentence, for the core's `moveStopped`. */
export class ChatMoveStopped extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly question: MoveQuestion | null = null,
  ) {
    super(message);
  }
}

/** The question for an agent that works, from gxserver's refusal; the words are gx-chat-core's `MoveQuestion::working`. */
export function workingQuestion(message: string): MoveQuestion {
  const stops = 'Moving stops it. Anything it was in the middle of stays unfinished.';
  const jobs = message.trim();
  return {
    title: 'The agent is still working',
    body: jobs === '' || jobs === 'The agent is still working.' ? stops : `${jobs} ${stops}`,
    go: 'Stop and move',
    stopsWork: true,
  };
}

/** A gxserver from before the endpoint. Over SSH that is `unsupportedClient`, whose message names no endpoint. */
function isUnknownEndpoint(error: ChatRpcError): boolean {
  return (
    error.code === 'unsupportedClient' ||
    (['notFound', 'unknownEndpoint', 'unsupportedOperation'].includes(error.code ?? '') &&
      /\/api\/|unknown/iu.test(error.message))
  );
}

function stopped(error: ChatRpcError, computer: string): ChatMoveStopped {
  return isUnknownEndpoint(error)
    ? new ChatMoveStopped('', `Update Ghostex on ${computer} first.`)
    : new ChatMoveStopped(error.code ?? '', error.message);
}

type Place = { projectId: string; sessionId: string };

/** What to ask before the chat goes to a project on its computer. An older computer gets the plain question. */
export async function readMoveQuestion(
  from: MachineConnectionTarget,
  chat: Place,
  targetProjectId: string,
  targetName: string,
): Promise<MoveQuestion> {
  const answer = await sessionChatRpc(from, 'checkProjectMove', { ...chat, targetProjectId });
  if (answer.error !== null && !isUnknownEndpoint(answer.error)) throw stopped(answer.error, '');
  const question = (answer.error === null ? (answer.result as { question?: MoveQuestion } | null) : null)?.question;
  return (
    question ?? {
      title: `Move this chat to ${targetName}?`,
      body: 'The agent works there from now on. Its files stay where they are.',
      go: 'Move',
      stopsWork: false,
    }
  );
}

/** "Moved to shop-website" with Undo, from a computer that can take the chat back. */
function offerUndo(from: MachineConnectionTarget, chat: Place, moved: Place, result: unknown): void {
  const answer = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>;
  if (answer.canUndo !== true || typeof answer.projectName !== 'string') return;
  const undo = async (): Promise<void> => {
    const back = await sessionChatRpc(
      from,
      'moveSessionToProject',
      { ...moved, targetProjectId: chat.projectId, stopWorking: false, undo: true },
      STEP_TIMEOUT_MS,
    );
    if (back.error !== null) {
      showToast(back.error.message, { title: "Couldn't move the chat", error: true });
      return;
    }
    await openMoved(from, moved, from, placeOf(back.result, chat));
  };
  const notice = showToast(`Moved to ${answer.projectName}`, {
    action: {
      label: 'Undo',
      onPress: () => {
        clearToast(notice);
        void undo();
      },
    },
  });
}

function placeOf(result: unknown, fallback: Place): Place {
  const answer = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>;
  const session = (
    typeof answer.session === 'object' && answer.session !== null ? answer.session : answer
  ) as Record<string, unknown>;
  const text = (key: string, or: string): string =>
    typeof session[key] === 'string' && (session[key] as string).length > 0 ? (session[key] as string) : or;
  return { projectId: text('projectId', fallback.projectId), sessionId: text('sessionId', fallback.sessionId) };
}

function projectPath(machineId: string, projectId: string): string | null {
  const summary = useInventoryStore.getState().inventoriesByMachineId[machineId]?.summary;
  return summary?.projects.find((project) => project.projectId === projectId)?.path ?? null;
}

async function branchesLine(
  from: MachineConnectionTarget,
  chat: Place,
  to: MachineConnectionTarget,
  request: ChatMoveRequest,
): Promise<string | null> {
  const here = projectPath(from.id, chat.projectId);
  const there = projectPath(to.id, request.projectId);
  if (here === null || there === null) return null;
  const [source, target] = await Promise.all([projectBranch(from, here), projectBranch(to, there)]);
  return branchDifferenceLine(source, target, request.computer);
}

/** Whether something in the chat still waits for its person on the computer it is leaving. */
async function waitsForItsPerson(from: MachineConnectionTarget, chat: Place): Promise<boolean> {
  const inbox = await sessionChatRpc(from, 'readInbox', { fresh: true });
  // Not known, so not risked.
  if (inbox.error !== null) return true;
  type Listed = { projectId?: string; pings?: Array<{ sessionId?: string }> };
  const projects = (inbox.result as { projects?: Listed[] } | null)?.projects ?? [];
  return projects.some(
    (project) =>
      project.projectId === chat.projectId && (project.pings ?? []).some((ping) => ping.sessionId === chat.sessionId),
  );
}

/** Where the chat is now, and gxserver's answer when it moved on its own computer. */
type Moved = { place: Place; answer: unknown };

async function carry(from: MachineConnectionTarget, chat: Place, request: ChatMoveRequest): Promise<Moved> {
  const to = machineTargetFor(request.machineId);
  if (to === null) throw new ChatMoveStopped('', "That computer isn't connected.");
  if (to.id === from.id) {
    if (request.askFirst) {
      throw new ChatMoveStopped('askFirst', '', await readMoveQuestion(from, chat, request.projectId, request.project));
    }
    const fallback = { projectId: request.projectId, sessionId: chat.sessionId };
    const answer = await sessionChatRpc(
      from,
      'moveSessionToProject',
      { ...chat, targetProjectId: request.projectId, stopWorking: request.stopWorking },
      STEP_TIMEOUT_MS,
    );
    if (answer.error !== null && isUnknownEndpoint(answer.error)) {
      // Its `ghostex session-chat-rpc` doesn't pass this on yet, but its own command moves a chat out of No project.
      const command = moveSessionToProjectCommand(chat.sessionId, chat.projectId, request.projectId);
      return { place: placeOf((await runGhostexCli(from, command)).json, fallback), answer: null };
    }
    if (answer.error !== null) throw stopped(answer.error, request.fromComputer);
    return { place: placeOf(answer.result, fallback), answer: answer.result };
  }
  // A whole chat is too long for a command line, which is what a request without the chat link is.
  for (const [machine, name] of [[from, request.fromComputer], [to, request.computer]] as const) {
    if ((await chatMachineLink(machine).routeOrRepair()) !== 'socket') {
      throw new ChatMoveStopped('', `${name.length > 0 ? name : 'That computer'} can't be reached right now.`);
    }
  }
  if (!request.branchesSeen) {
    const line = await branchesLine(from, chat, to, request);
    if (line !== null) throw new ChatMoveStopped('branchesDiffer', line);
  }
  // Read before the chat is packed: its row leaves that computer's Inbox while it moves.
  const waited = await waitsForItsPerson(from, chat);
  const packed = await sessionChatRpc(
    from,
    'packChatMove',
    { ...chat, fromName: request.fromComputer, toName: request.computer, stopWorking: request.stopWorking },
    STEP_TIMEOUT_MS,
  );
  if (packed.error !== null) throw stopped(packed.error, request.fromComputer);
  const { moveId, pack, whyUpdate } = packed.result as {
    moveId: string;
    pack: { asks?: unknown };
    whyUpdate?: string;
  };
  // A gxserver from before open questions went along (14.2.0) leaves them behind without a word.
  if (waited && pack.asks === undefined) {
    await sessionChatRpc(from, 'cancelChatMove', { ...chat, moveId });
    throw new ChatMoveStopped(
      '',
      `Something in this chat still waits for you, and the older Ghostex on ${request.fromComputer} would leave it behind. Answer it first, or update Ghostex on ${request.fromComputer}.`,
    );
  }
  const unpack = () =>
    sessionChatRpc(to, 'unpackChatMove', { projectId: request.projectId, pack }, STEP_TIMEOUT_MS);
  let unpacked = await unpack();
  // A lost answer: the same pack makes the chat once, so asking again says how it went.
  if (unpacked.error?.code === 'unreachable') unpacked = await unpack();
  if (unpacked.error !== null) {
    await sessionChatRpc(from, 'cancelChatMove', { ...chat, moveId });
    const refusal = stopped(unpacked.error, request.computer);
    if (whyUpdate !== undefined && refusal.message.startsWith('Update Ghostex on ')) {
      throw new ChatMoveStopped(refusal.code, `${refusal.message} ${whyUpdate}`);
    }
    throw refusal;
  }
  const moved = unpacked.result as { serverId: string; projectId: string; sessionId: string };
  // The chat is there now. A row that could not close here is only a leftover.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const finished = await sessionChatRpc(
      from,
      'finishChatMove',
      {
        ...chat,
        moveId,
        to: {
          serverId: moved.serverId,
          projectId: moved.projectId,
          sessionId: moved.sessionId,
          computer: request.computer,
        },
      },
      STEP_TIMEOUT_MS,
    );
    if (finished.error === null) break;
  }
  return { place: { projectId: moved.projectId, sessionId: moved.sessionId }, answer: null };
}

/** Resolves once the tab is the one on screen, or `opening` is over. */
function tabOnScreen(sessionKey: string, opening: Promise<void>): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = useTerminalStore.subscribe((state) => {
      if (state.selectedSessionKey === sessionKey) done();
    });
    const done = (): void => {
      unsubscribe();
      resolve();
    };
    if (useTerminalStore.getState().selectedSessionKey === sessionKey) done();
    void opening.then(done);
  });
}

/**
 * Moves the chat and opens it where it is now, after `onMoved`. Throws {@link ChatMoveStopped} when it did not go.
 */
export async function moveChat(
  from: MachineConnectionTarget,
  chat: Place,
  request: ChatMoveRequest,
  onMoved?: () => void,
): Promise<void> {
  const { place, answer } = await carry(from, chat, request);
  onMoved?.();
  await openMoved(from, chat, machineTargetFor(request.machineId) ?? from, place);
  offerUndo(from, chat, place, answer);
}

async function openMoved(
  from: MachineConnectionTarget,
  chat: Place,
  to: MachineConnectionTarget,
  moved: Place,
): Promise<void> {
  // The chat is there now, whatever its tab's terminal does: a failed connection shows on that tab.
  const opening = openSessionTab(to, moved.sessionId, moved.projectId).catch(() => undefined);
  if (to.id !== from.id || moved.sessionId !== chat.sessionId) {
    await tabOnScreen(attachSessionKey(to.id, moved.sessionId), opening);
    await useTerminalStore.getState().closeWarmSessionFor(from.id, chat.sessionId);
  }
}
