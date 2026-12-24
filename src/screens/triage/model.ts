/**
 * The triage's rules (the triage design): the sessions that wait for the user, each with the quick answer that fits it
 * ("Waiting for you"), on a card above the Sessions screen's bottom bar (`TriageDock.tsx`), on every phone and in every
 * pose of the iPhone Duo. Free of React Native.
 *
 * - Waiting is what the list's dots say, less the finished turns: the blue attention dot of a wait for the
 *   user (a finished turn stays in the normal list only; an attention whose kind the computer does not send still
 *   counts, since it cannot tell the two apart), the red approval dot, and a pending question (an open question card
 *   from a computer that announces `awaitingAnswer`, or a counted question, the "has a question" rule of
 *   notifications and the Live Activity). A finished turn that still holds an approval or a question waits. The one
 *   waiting longest comes first.
 * - Which sessions: the list's own. The Project list as One list holds every connected computer's, with A tab each the
 *   selected computer's, either way in the shown workspace and Space and narrowed by the list's tag filter; the Unified
 *   list shows every computer the phone holds, narrowed by its filter and search. Where the list spans computers the
 *   triage does too, each session read by its own computer's rules and answered on it. A coordinator's
 *   worker or a lead's linked session counts by the same rule as any other, in the list or folded under its supervisor.
 * - What an entry offers comes from the session's chat: a stored approval card gets Allow and Deny; a permission
 *   notice gets its folded rows, labels and answers from the core. A question with options a single choice can answer
 *   gets its options. Questions buttons cannot answer completely (several choices, several questions, a written
 *   answer) and questions without a card offer to open the session; one a Live page asks opens that page. Approvals
 *   with neither a stored card nor folded rows are answered in the session, and so is every other wait.
 */

import { arr, asJson, isTrue, obj, str } from '../../chat/native/cards/json';
import {
  APPROVAL_ASK_FALLBACK,
  APPROVAL_TITLE_FALLBACK,
  approvalAnswer,
  foldedNoticeChoices,
} from '../../chat/native/cards/answers';
import type { UserAction } from '../../chat/rust/actions';
import type { ChatDocument } from '../../chat/rust/document';
import { TriageCopy } from '../../copy';
import type { SessionOrigin } from '../../contract/mergedComputers';
import {
  hasQuestion,
  isCoordinatorWorker,
  type GhostexMobileSummary,
  type GhostexSession,
  type GhostexSummaryCapabilities,
} from '../../contract/mobileSummary';
import type { InboxList } from '../../inbox/list';
import type { UnifiedView } from '../../contract/unified/build';
import { rowsInTree } from '../../contract/unified/tree';

/** The newest unanswered question form or Live page the chat holds (`chatAsk`). */
export type TriageAsk = { id: string; kind: 'form' | 'page'; title: string };

/** The blocking prompt and the stored card or notice the session's chat draws, and what else it asks. */
export type TriageDocument = Pick<ChatDocument, 'prompt' | 'questionCard' | 'terminalNotice' | 'noticeVisible'> & {
  ask?: TriageAsk | null;
};

/** The newest form or Live page that still waits for an answer, from the chat's own list of questions. */
export function chatAsk(document: Pick<ChatDocument, 'openQuestions'> | null): TriageAsk | null {
  const unanswered = document?.openQuestions?.sections?.find((section) => section.id === 'unanswered');
  const row = unanswered?.rows[0];
  if (row === undefined || row.kind === 'chart') return null;
  return { id: row.id, kind: row.kind, title: row.title };
}

export type TriageEntry =
  | {
      kind: 'approval';
      /** The request the answers are for, with its answers: it differs once the card asks something else. */
      request: string;
      title: string;
      detail: string;
      /** The command the approval runs; empty when the chat shows the question `ask` instead. */
      command: string;
      /**
       * The chat core's display of the command (`ApprovalDisplay`: hidden characters as markers, a long one as its start, a
       * counted gap and its end), drawn the way the chat's approval cards draw it; `command` is the fallback.
       */
      commandDisplay: unknown;
      /** What the computer left out of the command before it reached the phone, said under it. */
      commandCut: string;
      ask: string;
      tool: string;
      busy: boolean;
      reconnecting: boolean;
      approve: { label: string; action: UserAction };
      deny: { label: string; action: UserAction };
    }
  | { kind: 'approvalInSession' }
  | {
      kind: 'question';
      /** As the approval's. */
      request: string;
      header: string;
      text: string;
      options: string[];
      busy: boolean;
      reconnecting: boolean;
    }
  | {
      kind: 'openQuestion';
      /** Why buttons cannot answer it; null when the chat shows no card for it. */
      reason: 'multiSelect' | 'steps' | 'text' | null;
      header: string;
      text: string;
      /** How many questions the card asks in a row. */
      steps: number;
      /** The Live page that asks it, by id; null when the chat itself does. */
      page: string | null;
    }
  | { kind: 'reply' };

/**
 * Waits for the user: an approval, a question, or an attention that is not a finished turn. An attention
 * without a kind (a computer that does not send it) cannot be told from a finished turn and keeps counting.
 */
export function waitsForUser(session: GhostexSession, capabilities: GhostexSummaryCapabilities): boolean {
  return (
    session.awaitingApproval ||
    hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer) ||
    (session.activity === 'attention' && session.attentionKind !== 'finished')
  );
}

/** A waiting session with the computer it is on, read by that computer's capabilities. */
export type TriageWait<M> = { machine: M; session: GhostexSession; capabilities: GhostexSummaryCapabilities };

/**
 * The waiting ones of `candidates`, the one waiting longest first; a wait without a known start after them. The
 * attention list's Needs you section orders by it as well.
 */
export function longestWaitFirst<T extends { session: GhostexSession; capabilities: GhostexSummaryCapabilities }>(
  candidates: readonly T[],
): T[] {
  return candidates
    .filter(({ session, capabilities }) => waitsForUser(session, capabilities))
    .map((candidate, index) => {
      const since = Date.parse(candidate.session.attentionEnteredAt);
      return { candidate, index, since: Number.isNaN(since) ? Number.POSITIVE_INFINITY : since };
    })
    .sort((a, b) => (a.since === b.since ? a.index - b.index : a.since - b.since))
    .map(({ candidate }) => candidate);
}

/** The summary's waiting sessions (the classic list's), the one waiting longest first. */
export function triageSessions(summary: GhostexMobileSummary): GhostexSession[] {
  return longestWaitFirst(summary.sessions.map((session) => ({ session, capabilities: summary.capabilities }))).map(
    ({ session }) => session,
  );
}

/**
 * The Unified list's waiting sessions: every row its `view` holds that its filter and search match (on any shelf, a card
 * or a thread nested under one, open or folded), each by its own computer's capabilities, the one waiting longest first
 * across computers. A supervisor kept only because a thread under it matches is no match itself.
 */
export function unifiedTriageWaits<M extends { id: string }>(
  view: UnifiedView<GhostexSession>,
  machines: readonly M[],
  summaryOf: (machineId: string) => GhostexMobileSummary | null,
): TriageWait<M>[] {
  const candidates: TriageWait<M>[] = [];
  const cards = [...view.drafts, ...view.pinned, ...view.active, ...view.working, ...view.snoozed, ...view.parked];
  for (const row of cards.flatMap(rowsInTree)) {
    if (!row.matched) continue;
    const machine = machines.find((entry) => entry.id === row.machine);
    const summary = summaryOf(row.machine);
    if (machine === undefined || summary === null || row.session.source === undefined) continue;
    candidates.push({ machine, session: row.session.source, capabilities: summary.capabilities });
  }
  return longestWaitFirst(candidates);
}

/**
 * The waiting sessions of the one list of every computer (`everyComputerSessions`), each with its own computer and
 * capabilities, the one waiting longest first across computers.
 */
export function mergedTriageWaits<M extends { id: string }>(
  sessions: readonly SessionOrigin[],
  machines: readonly M[],
): TriageWait<M>[] {
  const candidates: TriageWait<M>[] = [];
  for (const { machineId, session, capabilities } of sessions) {
    const machine = machines.find((entry) => entry.id === machineId);
    if (machine !== undefined) candidates.push({ machine, session, capabilities });
  }
  return longestWaitFirst(candidates);
}

/** The last wait of a session the Inbox had a ping for, by computer and session (`waitSignature`). */
const inboxWaits = new Map<string, string>();

/**
 * The waits the Inbox does not speak for: of `waits`, those of a session with no ping in it, open or snoozed, in a
 * project that is neither muted nor left out of it. What a coordinator's thread needs is in its coordinator's Inbox.
 * What stays needs a written reply, or its computer's Ghostex has no Inbox. A wait the Inbox once had stays the Inbox's:
 * an answer given there waits out its Undo while the session still says that it waits.
 */
export function withoutInbox<M extends { id: string }>(
  waits: readonly TriageWait<M>[],
  inbox: InboxList,
): TriageWait<M>[] {
  return waits.filter(({ machine, session, capabilities }) => {
    if (isCoordinatorWorker(session) && inbox.machines.includes(machine.id)) return false;
    const project = inbox.projects.find(
      (entry) => entry.machineId === machine.id && entry.projectId === session.projectId,
    );
    if (project?.muted === true || project?.leftOut === true) return false;
    const key = `${machine.id}:${session.sessionId}`;
    const signature = waitSignature(session, capabilities);
    const held = [...(project?.pings ?? []), ...(project?.snoozed ?? [])];
    if (held.some(({ sessionId }) => sessionId === session.sessionId)) {
      inboxWaits.set(key, signature);
      return false;
    }
    return inboxWaits.get(key) !== signature;
  });
}

/** A field's real words, only for telling requests apart: Broadcast mode masks the field and puts them beside it. */
function realWords(value: unknown, key: string): string {
  return str(value, `real${key.charAt(0).toUpperCase()}${key.slice(1)}`) || str(value, key);
}

/** What the session's chat asks on its card or permission notice; null when it shows neither. */
export function chatEntry(document: TriageDocument | null): TriageEntry | null {
  const card = document?.questionCard;
  const prompt = obj(document?.prompt);
  // While the card restores an answer it draws no question (`QuestionCard`'s loading state).
  if (card?.visible === true && card.loading !== true) {
    const kind = str(prompt, 'kind');
    if (kind === 'approval') {
      const command = str(prompt, 'summary');
      return {
        kind: 'approval',
        request: JSON.stringify([str(prompt, 'toolUseId'), str(prompt, 'tool'), realWords(prompt, 'summary')]),
        title: card.approvalTitle || APPROVAL_TITLE_FALLBACK,
        // Drawn as plain text, so it takes the core's text with its markers written out, as the notice path does.
        detail: card.approvalDisplay?.detail?.fullText || (card.approvalDetail ?? ''),
        command,
        commandDisplay: card.approvalDisplay?.command,
        commandCut: card.approvalDisplay?.commandCut ?? '',
        ask: command.length > 0 ? '' : card.approvalAsk || APPROVAL_ASK_FALLBACK,
        tool: str(prompt, 'tool'),
        busy: card.busy,
        reconnecting: card.reconnecting === true,
        approve: { label: TriageCopy.allow, action: approvalAnswer(true) },
        deny: { label: TriageCopy.deny, action: approvalAnswer(false) },
      };
    }
    if (kind === 'question') {
      const questions = arr(prompt?.questions);
      const question = questions[card.questionIndex ?? 0];
      const header = str(question, 'header');
      const text = str(question, 'question');
      const options = arr(obj(question)?.options).map((option) => str(option, 'label'));
      // A single-select option with optional free text answers the question; the card's free text stays in the chat.
      const reason =
        questions.length > 1
          ? 'steps'
          : isTrue(question, 'multiSelect')
            ? 'multiSelect'
            : options.length === 0
              ? 'text'
              : null;
      if (reason !== null) return { kind: 'openQuestion', reason, header, text, steps: questions.length, page: null };
      return {
        kind: 'question',
        request: JSON.stringify([
          str(prompt, 'toolUseId'),
          realWords(question, 'header'),
          realWords(question, 'question'),
          arr(obj(question)?.options).map((option) => realWords(option, 'label')),
        ]),
        header,
        text,
        options,
        busy: card.busy,
        reconnecting: card.reconnecting === true,
      };
    }
  }
  const notice = obj(document?.terminalNotice);
  if (document?.noticeVisible === true && notice !== null && str(notice, 'kind') === 'permissionPrompt') {
    const rows = foldedNoticeChoices(notice);
    const approve = obj(rows?.[0]);
    const deny = obj(rows?.[1]);
    if (rows?.length === 2 && approve !== null && deny !== null) {
      const approval = obj(notice.approval);
      const code = str(approval, 'code');
      const command = code || str(notice, 'collapsedDetail');
      // Titles and sources are drawn as plain text, so they take the core's text with its markers written out.
      const visible = (display: unknown, fallback: string) => str(obj(display), 'fullText') || fallback;
      return {
        kind: 'approval',
        request: JSON.stringify([
          str(notice, 'detectedAt'),
          realWords(notice, 'title'),
          realWords(approval, 'code') || realWords(notice, 'collapsedDetail'),
          [approve, deny].map((row) => [realWords(row, 'label'), realWords(row, 'collapsedLabel'), row.answer]),
        ]),
        title:
          approval !== null
            ? visible(approval.titleDisplay, str(approval, 'title'))
            : visible(notice.titleDisplay, str(notice, 'title')),
        detail: visible(approval?.sourceDisplay, str(approval, 'source')),
        command,
        commandDisplay: code.length > 0 ? approval?.codeDisplay : notice.collapsedDetailDisplay,
        commandCut: code.length > 0 ? str(approval, 'codeCut') : '',
        ask: command.length > 0 ? '' : str(notice, 'detail'),
        tool: '',
        busy: card?.busy === true,
        reconnecting: card?.reconnecting === true,
        approve: { label: str(approve, 'collapsedLabel'), action: { type: 'answer', answer: asJson(approve.answer) } },
        deny: { label: str(deny, 'collapsedLabel'), action: { type: 'answer', answer: asJson(deny.answer) } },
      };
    }
  }
  return null;
}

export function triageEntry(
  session: GhostexSession,
  capabilities: GhostexSummaryCapabilities,
  document: TriageDocument | null,
): TriageEntry {
  const asked = chatEntry(document);
  if (asked !== null) return asked;
  if (session.awaitingApproval) return { kind: 'approvalInSession' };
  if (hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer)) {
    const ask = document?.ask ?? null;
    return {
      kind: 'openQuestion',
      reason: null,
      header: '',
      text: ask?.title ?? '',
      steps: 1,
      page: ask?.kind === 'page' ? ask.id : null,
    };
  }
  return { kind: 'reply' };
}

/**
 * What the computer says about a session's wait. An entry answered from the triage stays away while this is
 * unchanged (the computer's list follows the answer only on its next read) and its chat shows no new card. The attention's kind is part of it: the computer keeps
 * the attention's id when a wait for the user turns into a finished turn (its question answered, the turn done); a
 * finished turn alone leaves the triage, one that still holds an approval or a question stays as a new wait.
 */
export function waitSignature(session: GhostexSession, capabilities: GhostexSummaryCapabilities): string {
  return [
    session.attentionEventId || session.attentionEnteredAt,
    session.attentionKind,
    session.activity,
    session.awaitingApproval,
    hasQuestion(session.pendingQuestionCount, capabilities.awaitingAnswer && session.awaitingAnswer),
  ].join('|');
}
