/**
 * What a section of the Inbox does with all of its rows at once, beside Dismiss all for the pings (`dismissAll.ts`):
 * Clear all for what is finished, Approve all for what waits for a review, Dismiss all for the suggestions, and
 * Remove for answers to chats that were deleted. Every one takes its rows away behind one Undo (`takeMany.ts`). Which
 * ones a place offers is `sectionActions`, so the whole Inbox, a project and a group read the same everywhere.
 */

import { showToast } from '../components/common/appToast';
import type { GlyphName } from '../chat/native/cards/icons';
import { InboxCopy } from '../copy';
import { canDismissAll, dismissAllPings } from './dismissAll';
import type { InboxEntry, InboxItem, InboxProject } from './list';
import { keepChanging, markPingsRead } from './store';
import { takeMany } from './takeMany';

const entriesIn = (projects: readonly InboxProject[], of: (project: InboxProject) => readonly InboxItem[]): InboxEntry[] =>
  projects.flatMap((project) => of(project).map((item) => ({ project, item })));

const finishedIn = (projects: readonly InboxProject[]): InboxEntry[] =>
  entriesIn(projects, (project) => project.finished.filter((item) => item.read !== null && !item.busy));
const approvable = (projects: readonly InboxProject[]): InboxEntry[] =>
  entriesIn(projects, (project) =>
    project.review.filter((item) => item.review !== null && item.review.approve !== null && !item.busy),
  );
const suggested = (projects: readonly InboxProject[]): InboxEntry[] =>
  entriesIn(projects, (project) => project.suggestions.filter((item) => item.read !== null && !item.busy));
const removable = (projects: readonly InboxProject[]): InboxEntry[] =>
  entriesIn(projects, (project) => project.pings.filter((item) => item.removable));

/**
 * CDXC:Inbox 2026-12-26 DECISION: User, of the "Clear all" button on a Finished line: "dismiss all/clear all has to be
 * under 3 dots not shown directly even in inbox / or in some cases it can be just 2 checkmarks button icon but have to
 * have undo if i click it by mistake". No heading has a button in words that takes all of its rows: Finished has two
 * check marks, the others have theirs in the ⋯, in the chat's Inbox too. Supersedes the same day's buttons in words.
 * SEE-ALSO: `clear_button` in the main repo's apps/desktop/src/app/native_inbox/parts.rs.
 */
export const canClearFinished = (projects: readonly InboxProject[]): boolean => finishedIn(projects).length > 0;

/** Everything finished is seen: it leaves the Inbox on every device. */
export function clearFinished(projects: readonly InboxProject[]): void {
  const going = finishedIn(projects);
  takeMany(going, {
    command: (item) => item.read,
    words: InboxCopy.finishedCleared(going.length),
    failed: InboxCopy.finishedNotCleared,
  });
}

function approveAll(projects: readonly InboxProject[]): void {
  const going = approvable(projects);
  takeMany(going, {
    command: (item) => item.review?.approve ?? null,
    words: InboxCopy.allApproved(going.length),
    failed: InboxCopy.notApproved,
  });
}

function dismissSuggestions(projects: readonly InboxProject[]): void {
  const going = suggested(projects);
  takeMany(going, {
    command: (item) => item.read,
    words: InboxCopy.suggestionsDismissed(going.length),
    failed: InboxCopy.suggestionsNotDismissed,
  });
}

/** Takes answers to deleted chats out of the list. Their computer keeps the words. */
export function removeAnswers(going: readonly InboxEntry[]): void {
  takeMany(going, {
    command: () => null,
    words: InboxCopy.answersRemoved(going.length),
    failed: InboxCopy.answersNotRemoved,
    together: async (machineId, items) => {
      const params = { op: 'removeAnswers', items: items.map(({ id }) => id), removed: true };
      const answer = await keepChanging(machineId, params, () => true);
      return answer.ok ? { ok: true, message: '' } : { ok: false, message: answer.message };
    },
  });
}

/** The ⋯ of Suggestions, which are every project's. */
export function suggestionActions(projects: readonly InboxProject[]): SectionAction[] {
  if (suggested(projects).length === 0) return [];
  const run = (): void => dismissSuggestions(projects);
  return [{ key: 'dismiss-suggestions', label: InboxCopy.dismissSuggestions, icon: 'x', run }];
}

async function readAllPings(projects: readonly InboxProject[]): Promise<void> {
  const unread = projects.filter(({ marksPingsRead, unread }) => marksPingsRead && unread > 0);
  const sent = await Promise.all(unread.map(markPingsRead));
  const read = unread.reduce((sum, project, at) => sum + (sent[at] === true ? project.unread : 0), 0);
  if (read > 0) showToast(InboxCopy.pingsRead(read));
}

/**
 * `note` says what it does, as hovering does on the computer. Only the two the user asked about have one ("Mark all as
 * read" and "Dismiss all" of the pings); one under every row made the menu a page of text.
 */
export type SectionAction = { key: string; label: string; note?: string; icon: GlyphName; run: () => void };

/** The rows of the ⋯ of `projects`: what there is something for, in the order the list shows it. */
export function sectionActions(projects: readonly InboxProject[]): SectionAction[] {
  const actions: (SectionAction & { shown: boolean })[] = [
    {
      key: 'read-pings',
      label: InboxCopy.readAllPings,
      note: InboxCopy.readAllPingsNote,
      icon: 'mail-opened',
      shown: projects.some(({ marksPingsRead, unread }) => marksPingsRead && unread > 0),
      run: () => void readAllPings(projects),
    },
    {
      key: 'dismiss-all',
      label: InboxCopy.dismissAll,
      note: InboxCopy.dismissAllNote,
      icon: 'x',
      shown: canDismissAll(projects),
      run: () => dismissAllPings(projects),
    },
    {
      key: 'approve-all',
      label: InboxCopy.approveAll,
      icon: 'checks',
      shown: approvable(projects).length > 0,
      run: () => approveAll(projects),
    },
    {
      key: 'clear-finished',
      label: InboxCopy.clearFinished,
      icon: 'circle-check',
      shown: canClearFinished(projects),
      run: () => clearFinished(projects),
    },
    {
      key: 'remove-answers',
      label: InboxCopy.removeAnswers,
      icon: 'trash',
      shown: removable(projects).length > 0,
      run: () => removeAnswers(removable(projects)),
    },
  ];
  return actions.filter(({ shown }) => shown);
}
