/**
 * Catch up through the Inbox of every project: which item comes next, what is skipped, put off or done, what an Undo
 * brings back, and the counts at the end. `runStore.ts` holds one and sends its answers, `screens/inbox/` draws it.
 *
 * CDXC:Inbox 2026-12-24 SEE-ALSO: the user's decisions ("Beside the list", "Stopped agents first", "just call it
 * Urgent") and the same rules are in the main repo's packages/gx-core/src/inbox_run.rs (the computer's copy). The two
 * change together.
 *
 * There are two of them, each with its own count: the main one over everything that asks something (what an agent has
 * stopped for, then project by project the pings and what waits for a review, then the suggestions), and a quieter one over
 * only what is finished (`InboxRunKind`).
 */

import { inboxItemKey, itemsOf, secretsFirst, type InboxItem, type InboxList, type InboxProject } from './list';

/** What an item asks for, and the parts the start offers alone. */
export type InboxPart = 'quick' | 'page' | 'review' | 'suggestion' | 'finished';
export const INBOX_PARTS: readonly InboxPart[] = ['quick', 'page', 'review', 'suggestion', 'finished'];

/** Which Catch up it is: the main one, or the one over what is finished. */
export type InboxRunKind = 'main' | 'finished';

/** What became of an item in this run; every one but `later` takes it out of the Inbox. */
export type InboxMark = 'answered' | 'approved' | 'read' | 'snoozed' | 'notNeeded' | 'later';

export type InboxRunPhase = 'start' | 'item' | 'end';

export type InboxRunProject = Pick<InboxProject, 'key' | 'machineId' | 'projectId' | 'name'>;

export type InboxRunEntry = {
  key: string;
  /** Its project's key. */
  project: string;
  /** The item as the list last had it: an answered one is gone from there. */
  item: InboxItem;
  part: InboxPart;
  /** An agent has stopped until it is answered. */
  urgent: boolean;
  mark: InboxMark | null;
  /** It left the Inbox without an answer from here. */
  gone: boolean;
  /** It came in while the run was on. */
  fresh: boolean;
  /** Its page was sent, which the list can show a moment longer. */
  leaving: boolean;
  /** Its answer was taken back, which the list can miss a moment longer. */
  returning: boolean;
};

/** What is on screen. */
export type InboxStepId = { item: string };

/** The Urgent group and the suggestions, which are every project's, or a project. */
export type InboxRunSection = {
  group: 'urgent' | 'suggestions' | 'project';
  project: InboxRunProject | null;
  entries: InboxRunEntry[];
};

/** How a section's head reads while the run is on; `done` with its words ("Done", "Later", "2 for later"). */
export type InboxSectionState = { kind: 'open' } | { kind: 'skipped' } | { kind: 'done'; words: string };

export type InboxRunStep = { id: InboxStepId; entries: InboxRunEntry[]; urgent: boolean };

type Before = {
  marks: Map<string, InboxMark | null>;
  phase: InboxRunPhase;
  current: InboxStepId | null;
  off: ReadonlySet<string>;
  only: InboxPart | null;
  below: boolean;
  back: boolean;
  /** What was never on screen yet. */
  fresh: readonly string[];
};

/**
 * Something done in the run. The newest stays named under the item as long as the run is open.
 *
 * CDXC:Inbox 2026-12-26 DECISION: User (W1076), of the Undo that went away: "it should be always there. Shouldn't go
 * away, basically, so I can undo". No countdown, and after an Undo the one before it is offered. What went out for good
 * is only named.
 */
export type InboxRunUndo = {
  /** "Allow: Send the test order". */
  words: string;
  /** The host's name for what it sent, if it sent something. */
  sent: string | null;
  mark: InboxMark | null;
  /** It went out and cannot be taken back. */
  over: boolean;
  before: Before;
};

/** Where the reader was before they opened a done item to look at it. */
type LookedFrom = { phase: InboxRunPhase; current: InboxStepId | null; below: boolean; back: boolean };

export type InboxTally = Record<InboxMark | 'skipped', number>;

const settles = (mark: InboxMark | null): boolean => mark !== null && mark !== 'later';
/** An item is only opened again after Later. */
const canOpen = (entry: InboxRunEntry): boolean => !entry.gone && !settles(entry.mark);

export function partOf(item: InboxItem): InboxPart {
  if (item.kind === 'suggestion') return 'suggestion';
  if (item.review !== null) return 'review';
  if (item.finished) return 'finished';
  return item.page !== null ? 'page' : 'quick';
}

const RANK: Record<InboxPart, number> = { quick: 0, page: 0, suggestion: 0, review: 1, finished: 2 };

export const sameStep = (left: InboxStepId | null, right: InboxStepId | null): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

const things = (count: number): string => `${count} ${count === 1 ? 'thing' : 'things'}`;

export class InboxRun {
  phase: InboxRunPhase = 'start';
  projects: InboxRunProject[] = [];
  entries: InboxRunEntry[] = [];
  current: InboxStepId | null = null;
  /** What was done, newest last. */
  private done: InboxRunUndo[] = [];
  private lookedFrom: LookedFrom | null = null;
  readonly kind: InboxRunKind;
  /** The one project it goes through, by key; null for all of them. */
  readonly within: string | null;
  /** It was opened from a row of the Inbox, and is over once nothing is left below it. */
  fromList = false;
  /** The projects tapped off at the start or skipped since. */
  private off = new Set<string>();
  private only: InboxPart | null = null;
  /** It goes on from a row that was tapped, only downwards. */
  private below = false;
  /** It is through with what was below, and back at what came in above. */
  private back = false;
  /** Every item it ever had, by key: one that comes back is not new. */
  private known = new Set<string>();

  constructor(kind: InboxRunKind = 'main', within: string | null = null) {
    this.kind = kind;
    this.within = within;
  }

  /** A run over what `list` shows. One thing to go through opens right away, and so does what is finished. */
  static over(list: InboxList, kind: InboxRunKind = 'main', within: string | null = null): InboxRun {
    const run = new InboxRun(kind, within);
    run.sync(list);
    if (run.entries.length === 1 || (kind === 'finished' && run.entries.length > 0)) run.begin(null);
    return run;
  }

  /** A copy to change, so what is drawn never changes under it. */
  copy(): InboxRun {
    const run = new InboxRun(this.kind, this.within);
    run.phase = this.phase;
    run.projects = [...this.projects];
    run.entries = this.entries.map((entry) => ({ ...entry }));
    run.current = this.current;
    run.done = this.done.map((one) => ({ ...one }));
    run.lookedFrom = this.lookedFrom;
    run.fromList = this.fromList;
    run.off = new Set(this.off);
    run.only = this.only;
    run.below = this.below;
    run.back = this.back;
    run.known = new Set(this.known);
    return run;
  }

  /**
   * Takes in the list as it is now. What is read stays in place: one answered somewhere else leaves, and one whose
   * answer did not go through is open again.
   *
   * CDXC:Inbox 2026-12-26 DECISION: User: "When I'm in catchup and new inbox items come in, please show them in their
   * correct spot. Don't keep them hidden from me until I close it ... add them to the top of the list of the particular
   * thing that they are a part of. When I go through everything, I go back to them in case I didn't see them". A new
   * item stands on top of its own group at once, and `ahead` comes back to the ones that were never on screen before
   * the end.
   */
  sync(list: InboxList): void {
    const going = this.phase !== 'start';
    const current = this.currentKeys();
    const listed = new Set<string>();
    const came: InboxRunEntry[] = [];
    let last = -1;
    for (const project of list.shown) {
      if (this.within !== null && project.key !== this.within) continue;
      const items = itemsOf(project).filter(
        (item) => item.kind !== 'savedAnswer' && (partOf(item) === 'finished') === (this.kind === 'finished'),
      );
      if (items.length === 0) continue;
      const { key, machineId, projectId, name } = project;
      let at = this.projects.findIndex((own) => own.key === key);
      if (at < 0) {
        at = last + 1;
        this.projects.splice(at, 0, { key, machineId, projectId, name });
      } else {
        this.projects[at] = { key, machineId, projectId, name };
      }
      last = at;
      for (const item of items) {
        const id = inboxItemKey(machineId, item);
        listed.add(id);
        const entry = this.entries.find((own) => own.key === id);
        if (entry === undefined) {
          came.push({
            key: id,
            project: key,
            item,
            part: partOf(item),
            urgent: item.urgent,
            mark: null,
            gone: false,
            fresh: going && !this.known.has(id),
            leaving: false,
            returning: false,
          });
          continue;
        }
        entry.item = item;
        entry.part = partOf(item);
        entry.gone = false;
        entry.returning = false;
        if (settles(entry.mark) && !entry.leaving) entry.mark = null;
      }
    }
    // The sections keep this order, so what just came stands first in its own.
    this.entries = [...came, ...this.entries].filter((entry) => {
      if (listed.has(entry.key) || entry.returning) return true;
      // Its computer is out of reach for now, which says nothing about the item.
      if (!list.machines.includes(this.project(entry.project)?.machineId ?? '')) return true;
      entry.leaving = false;
      if (settles(entry.mark)) return true;
      entry.mark = null;
      entry.gone = true;
      return current.includes(entry.key) || this.lookedFrom?.current?.item === entry.key;
    });
    // The done one being looked at is open again: Restore, or an answer that did not go through.
    if (this.lookedFrom !== null && this.step()?.entries.some(canOpen) === true) this.lookedFrom = null;
    for (const { key } of this.entries) this.known.add(key);
    this.projects = this.projects.filter((project) => this.entries.some((entry) => entry.project === project.key));
    // Everything was answered elsewhere before Start was pressed.
    if (this.phase === 'start' && this.entries.length === 0) this.phase = 'end';
    else if (this.phase === 'end') this.showNew();
  }

  /**
   * CDXC:Inbox 2026-12-26 DECISION: User: "if all is done already and a new one comes in, it shows it instead of
   * staying on the finished screen".
   */
  private showNew(): void {
    const next = this.steps().find(({ entries }) => entries.some((entry) => entry.fresh && this.isLeft(entry)));
    if (next === undefined) return;
    this.phase = 'item';
    this.current = next.id;
    this.back = this.below;
    for (const entry of next.entries) entry.fresh = false;
  }

  project(key: string): InboxRunProject | undefined {
    return this.projects.find((project) => project.key === key);
  }

  entry(key: string): InboxRunEntry | undefined {
    return this.entries.find((entry) => entry.key === key);
  }

  /** The list as it stands beside the item: Urgent, the projects in the Sessions list's order, then the suggestions. */
  sections(): InboxRunSection[] {
    // A project left out takes its urgent items with it, under its own row.
    const urgent = (entry: InboxRunEntry): boolean =>
      entry.urgent && this.entries.length > 1 && !this.isOff(entry.project);
    const sections: InboxRunSection[] = [];
    const stopped = this.entries.filter(urgent).sort((left, right) => secretsFirst(left.item, right.item));
    if (stopped.length > 0) sections.push({ group: 'urgent', project: null, entries: stopped });
    const suggestion = (entry: InboxRunEntry): boolean =>
      entry.part === 'suggestion' && !urgent(entry) && !this.isOff(entry.project);
    for (const project of this.projects) {
      const entries = this.entries
        .filter((entry) => entry.project === project.key && !urgent(entry) && !suggestion(entry))
        .sort((left, right) => RANK[left.part] - RANK[right.part]);
      if (entries.length > 0) sections.push({ group: 'project', project, entries });
    }
    const suggestions = this.projects.flatMap(({ key }) =>
      this.entries.filter((entry) => entry.project === key && suggestion(entry)),
    );
    if (suggestions.length > 0) sections.push({ group: 'suggestions', project: null, entries: suggestions });
    return sections;
  }

  sectionState({ project, entries }: InboxRunSection): InboxSectionState {
    if (project !== null && this.off.has(project.key)) return { kind: 'skipped' };
    if (entries.some((entry) => entry.mark === null)) return { kind: 'open' };
    const later = entries.filter((entry) => entry.mark === 'later').length;
    return { kind: 'done', words: later === 0 ? 'Done' : later === entries.length ? 'Later' : `${later} for later` };
  }

  isOff(project: string): boolean {
    return this.off.has(project);
  }

  /** Whether the run goes through this entry at all. */
  inScope(entry: InboxRunEntry): boolean {
    return !this.off.has(entry.project) && (this.only === null || this.only === entry.part);
  }

  private isLeft(entry: InboxRunEntry): boolean {
    return entry.mark === null && !entry.gone && this.inScope(entry);
  }

  /** How many are still to go through. */
  left(): number {
    return this.entries.filter((entry) => this.isLeft(entry)).length;
  }

  private projectsLeft(): InboxRunProject[] {
    return this.projects.filter((project) =>
      this.entries.some((entry) => entry.project === project.key && this.isLeft(entry)),
    );
  }

  /** How many cards are still to come after the one on screen. */
  toCome(): number {
    return this.ahead().filter((step) => this.current === null || !sameStep(this.current, step.id)).length;
  }

  /**
   * What is left, in the order it comes, starting where the reader is.
   *
   * CDXC:Inbox 2026-12-26 DECISION: User, sent up to the first review by Seen on a finished item: "This is wrong. It
   * should just keep me where I am and show me the next one after". From a row that was tapped it only goes down the
   * list; what is above it waits for a tap, for Go on or for Catch up, which start at the top. Only what came in
   * meanwhile and was never on screen follows after the last one (see `sync`).
   */
  private ahead(): InboxRunStep[] {
    const steps = this.steps();
    const on = this.currentKeys();
    const at = Math.max(
      0,
      steps.findIndex((step) => step.entries.some((entry) => on.includes(entry.key))),
    );
    const left = ({ entries }: InboxRunStep): boolean => entries.some((entry) => this.isLeft(entry));
    const above = steps.slice(0, at).filter(left);
    const under = steps.slice(at).filter(left);
    if (!this.below) return [...under, ...above];
    const unseen = ({ entries }: InboxRunStep): boolean => entries.some(({ fresh }) => fresh);
    return [...(this.back ? under.filter(unseen) : under), ...above.filter(unseen)];
  }

  private steps(): InboxRunStep[] {
    return this.sections().flatMap(({ group, entries }) =>
      entries.map((entry) => ({ id: { item: entry.key }, entries: [entry], urgent: group === 'urgent' })),
    );
  }

  /** What is on screen. */
  step(): InboxRunStep | null {
    const id = this.current;
    if (id === null) return null;
    const entries = this.entriesOf(id);
    const first = entries[0];
    return first === undefined ? null : { id, entries, urgent: first.urgent && this.entries.length > 1 };
  }

  private entriesOf(id: InboxStepId): InboxRunEntry[] {
    return this.entries.filter((entry) => entry.key === id.item);
  }

  private currentKeys(): string[] {
    return this.step()?.entries.map((entry) => entry.key) ?? [];
  }

  /** Whether the entry is done, so tapping its row shows it as it was. */
  isDone(id: InboxStepId): boolean {
    return this.entriesOf(id).some(({ mark }) => settles(mark));
  }

  /** Whether the item on screen is a done one that is only looked at. */
  looking(): boolean {
    return this.lookedFrom !== null;
  }

  /**
   * Shows a done item again: it stays done, and the reader keeps their place.
   *
   * CDXC:Inbox 2026-12-26 DECISION: User (W1073), of the done rows: "I should see a button to restore them. And if I
   * click on them, it doesn't restore, it just shows them". SEE-ALSO: packages/gx-core/src/inbox_run.rs in the main
   * repo.
   */
  look(id: InboxStepId): void {
    if (!this.isDone(id)) return;
    this.lookedFrom ??= { phase: this.phase, current: this.current, below: this.below, back: this.back };
    this.phase = 'item';
    this.current = id;
  }

  /** Back from a done item to where the reader was. */
  lookBack(): void {
    const from = this.lookedFrom;
    if (from === null) return;
    this.lookedFrom = null;
    this.phase = from.phase;
    this.current = from.current;
    this.below = from.below;
    this.back = from.back;
    if (this.phase === 'end') this.showNew();
    this.forgetGone();
  }

  /** Makes a done item open again. The reader stays where they are, or on the item when they were looking at it. */
  restore(key: string): void {
    const entry = this.entry(key);
    if (entry === undefined || entry.mark === null) return;
    entry.returning = settles(entry.mark);
    entry.mark = null;
    if (this.current?.item === key) {
      this.lookedFrom = null;
      this.below = true;
      this.back = false;
    }
    // Undo has nothing left to take back of it.
    this.done = this.done.flatMap((one) => {
      if (!one.before.marks.has(key)) return [one];
      const marks = new Map(one.before.marks);
      marks.delete(key);
      return marks.size === 0 ? [] : [{ ...one, before: { ...one.before, marks } }];
    });
  }

  /** The computer did not make it open again. */
  restoreFailed(key: string, mark: InboxMark): void {
    const entry = this.entry(key);
    if (entry === undefined) return;
    entry.returning = false;
    entry.mark ??= mark;
    if (this.current?.item === key) this.advance();
  }

  /** What is on screen was answered, or taken back, somewhere else. */
  answeredElsewhere(): boolean {
    return this.step()?.entries.every((entry) => entry.gone) ?? false;
  }

  /** Whether tapping the entry's row opens something. */
  opens(id: InboxStepId): boolean {
    return this.entriesOf(id).some(canOpen);
  }

  /** A project tapped on or off at the start. */
  toggleProject(key: string): void {
    if (!this.off.delete(key)) this.off.add(key);
  }

  /** Start, or one part of it alone. */
  begin(only: InboxPart | null): void {
    this.only = only;
    this.fromTop();
    this.advance();
  }

  /** The end's Go on: whatever is left, in every part. */
  goOn(): void {
    this.only = null;
    this.fromTop();
    this.advance();
  }

  private fromTop(): void {
    this.current = null;
    this.below = false;
    this.back = false;
    this.lookedFrom = null;
  }

  /** Opens the item of a row, wherever it is, and goes on below it. */
  open(id: InboxStepId): void {
    if (!this.opens(id)) return;
    for (const entry of this.entriesOf(id)) {
      if (entry.mark === 'later') entry.mark = null;
      entry.fresh = false;
      this.off.delete(entry.project);
      if (this.only !== entry.part) this.only = null;
    }
    this.below = true;
    this.back = false;
    this.lookedFrom = null;
    this.phase = 'item';
    this.current = id;
    this.forgetGone();
  }

  /** Goes on to the next thing that is left, starting where the reader is. */
  advance(): void {
    const steps = this.steps();
    const placeOf = (id: InboxStepId | null): number => steps.findIndex((step) => sameStep(step.id, id));
    const [next] = this.ahead();
    if (next !== undefined && placeOf(next.id) < placeOf(this.current)) this.back = this.below;
    this.phase = next === undefined ? 'end' : 'item';
    this.current = next?.id ?? null;
    for (const entry of this.step()?.entries ?? []) entry.fresh = false;
    this.forgetGone();
  }

  /** An item answered elsewhere leaves the list once the reader has moved on. */
  private forgetGone(): void {
    const on = this.currentKeys();
    const from = this.lookedFrom?.current?.item;
    this.entries = this.entries.filter((entry) => !entry.gone || on.includes(entry.key) || entry.key === from);
  }

  private before(entries: readonly InboxRunEntry[]): Before {
    return {
      marks: new Map(entries.map((entry) => [entry.key, entry.mark])),
      phase: this.phase,
      current: this.current,
      off: new Set(this.off),
      only: this.only,
      below: this.below,
      back: this.back,
      fresh: this.entries.filter(({ fresh }) => fresh).map(({ key }) => key),
    };
  }

  /** The newest thing done. */
  get lastDone(): InboxRunUndo | null {
    return this.done[this.done.length - 1] ?? null;
  }

  /** The newest thing done, when it can be taken back. */
  get undoable(): InboxRunUndo | null {
    const last = this.lastDone;
    return last === null || last.over ? null : last;
  }

  /** The entries of what is on screen that a press on it is for. */
  taken(): InboxRunEntry[] {
    return this.step()?.entries.filter(canOpen) ?? [];
  }

  /** Marks what is on screen and goes on. `label` is what was pressed; `sent` names what the host sends for it. */
  take(mark: InboxMark, label: string, sent: string | null): void {
    this.takeEach(this.taken(), mark, label, sent);
  }

  /** What Clear all takes: everything finished that is still to go through, the one on screen with it. */
  clearable(): InboxRunEntry[] {
    if (this.kind !== 'finished') return [];
    const on = this.currentKeys();
    return this.entries.filter(
      (entry) =>
        this.inScope(entry) && canOpen(entry) && entry.item.read !== null && (entry.mark === null || on.includes(entry.key)),
    );
  }

  /** Clear all: everything left is seen at once, behind one Undo. */
  clear(label: string, sent: string | null): void {
    this.lookBack();
    this.takeEach(this.clearable(), 'read', label, sent);
  }

  private takeEach(taken: readonly InboxRunEntry[], mark: InboxMark, label: string, sent: string | null): void {
    const only = taken[0];
    if (only === undefined) return;
    const words = `${label}: ${taken.length === 1 ? only.item.title : `${taken.length} finished`}`;
    const before = this.before(taken);
    for (const entry of taken) entry.mark = mark;
    this.done.push({ words, sent, mark, over: false, before });
    this.advance();
  }

  /** Leaves a project out of the rest of the run. */
  skip(key: string): void {
    const project = this.project(key);
    if (project === undefined) return;
    const before = this.before([]);
    this.off.add(key);
    this.done.push({ words: `Skipped ${project.name}`, sent: null, mark: null, over: false, before });
    const here = this.step()?.entries.some((entry) => entry.project === key) ?? false;
    if (here || this.phase === 'end') this.advance();
  }

  /** A skipped project's row tapped: it is back in the run. */
  unskip(key: string): void {
    this.off.delete(key);
    if (this.phase !== 'end') return;
    const first = this.steps().find(({ entries }) =>
      entries.some((entry) => entry.project === key && this.isLeft(entry)),
    );
    if (first === undefined) this.advance();
    else this.open(first.id);
  }

  /** The project Skip leaves out from here, when another one is left to go on with. */
  canSkip(): InboxRunProject | null {
    const step = this.step();
    const first = step?.entries[0];
    if (step === null || first === undefined || step.urgent || this.looking() || this.answeredElsewhere()) return null;
    return this.projectsLeft().length > 1 ? (this.project(first.project) ?? null) : null;
  }

  /** A Live page was sent, or a change to it was asked for: it goes at once and has no Undo. */
  pageSent(pageId: string): void {
    const on = this.currentKeys();
    // With the item itself, so its notice goes when the answer is taken back (`restore`).
    const before = this.before(this.entries.filter((entry) => on.includes(entry.key)));
    let here: string | null = null;
    for (const entry of this.entries) {
      if (entry.item.page?.id !== pageId || !canOpen(entry)) continue;
      if (on.includes(entry.key)) here = entry.item.title;
      entry.mark = entry.part === 'finished' ? 'read' : 'answered';
      entry.leaving = true;
    }
    if (here === null) return;
    this.noteSent(`Sent: ${here}`, before);
    this.advance();
  }

  /** The page was sent as it was before, so nothing went out: its "Sent" goes. */
  pageUnchanged(pageId: string): void {
    const ofPage = (key: string) => this.entry(key)?.item.page?.id === pageId;
    this.done = this.done.filter((one) => !(one.over && [...one.before.marks.keys()].some(ofPage)));
  }

  /** Something that went at once, for good. */
  private noteSent(words: string, before: Before): void {
    this.done.push({ words, sent: null, mark: null, over: true, before });
  }

  /** What was sent as `sent` is past its Undo. `comesBack` says whether its computers can still bring that back. */
  undoOver(sent: string, comesBack: (mark: InboxMark | null) => boolean): void {
    for (const one of this.done) if (one.sent === sent && !comesBack(one.mark)) one.over = true;
  }

  /** `sent` did not go through: its item is open again and there is nothing to take back. */
  undoFailed(sent: string): void {
    this.done = this.done.filter((one) => one.sent !== sent);
  }

  /** A secret request was saved or declined: for good, so it has no Undo. */
  secretSettled(key: string): void {
    const entry = this.entry(key);
    // Later can have been pressed while it was on its way.
    if (entry === undefined || settles(entry.mark)) return;
    const here = this.currentKeys().includes(key);
    const before = this.before([]);
    entry.mark = 'answered';
    entry.gone = false;
    entry.leaving = true;
    if (!here) return;
    this.noteSent(`Answered: ${entry.item.title}`, before);
    this.advance();
  }

  /** It did not go through after all. */
  pageNotSent(pageId: string): void {
    for (const entry of this.entries) {
      if (entry.item.page?.id !== pageId || !entry.leaving) continue;
      entry.mark = null;
      entry.leaving = false;
    }
  }

  /**
   * Takes the newest thing back, and gives what the host has to take back with it. The one before it is offered next;
   * when that one is past taking back, nothing is.
   */
  undo(): string | null {
    const undo = this.undoable;
    if (undo === null) return null;
    this.done.pop();
    if (this.lastDone?.over === true) this.done = [];
    this.lookBack();
    for (const entry of this.entries) {
      entry.fresh ||= undo.before.fresh.includes(entry.key);
      const mark = undo.before.marks.get(entry.key);
      if (mark === undefined) continue;
      entry.mark = mark;
      entry.returning = undo.sent !== null;
    }
    this.phase = undo.before.phase;
    this.off = new Set(undo.before.off);
    this.only = undo.before.only;
    this.below = undo.before.below;
    this.back = undo.before.back;
    this.current = undo.before.current;
    // What was on screen then may have been answered elsewhere since.
    if (this.phase === 'item' && this.step() === null) this.advance();
    return undo.sent;
  }

  /** The Undo of what was sent has been answered: the next list has everything again. */
  undoLanded(): void {
    for (const entry of this.entries) entry.returning = false;
  }

  /** How far the run is, from 0 to 1. */
  progress(): number {
    const all = this.entries.filter((entry) => !entry.gone && (entry.mark !== null || this.inScope(entry))).length;
    return all === 0 ? 0 : this.entries.filter((entry) => entry.mark !== null).length / all;
  }

  /** "22 things in 4 projects", "3 things in Cake orders". */
  startTitle(): string {
    // What is urgent or suggested is every project's, and counts with its own.
    const projects = this.projectsLeft();
    const [only] = projects;
    if (only === undefined) return things(this.left());
    return `${things(this.left())} in ${projects.length === 1 ? only.name : `${projects.length} projects`}`;
  }

  /** What comes first, under the title. */
  startLine(): string {
    if (this.left() === 0) return 'Tap a project to go through it.';
    const urgent = this.entries.filter((entry) => entry.urgent && this.isLeft(entry)).length;
    const many = this.projectsLeft().length > 1;
    const suggested = this.entries.some((entry) => entry.part === 'suggestion' && !entry.urgent && this.isLeft(entry));
    const rest = `${many ? 'project by project' : 'in the list’s order'}${suggested ? ', suggestions last' : ''}.`;
    if (urgent === 0) {
      if (suggested) return rest.charAt(0).toUpperCase() + rest.slice(1);
      return many ? 'Project by project, from the top of the list.' : 'In the list’s order.';
    }
    return `First the ${urgent === 1 ? 'agent that waits' : `${urgent} agents that wait`} for you, then ${rest}`;
  }

  /** The parts with something in them and how much, when there is more than one to choose from. */
  parts(): { part: InboxPart; count: number }[] {
    const parts = INBOX_PARTS.map((part) => ({
      part,
      count: this.entries.filter(
        (entry) => entry.part === part && entry.mark === null && !entry.gone && !this.off.has(entry.project),
      ).length,
    })).filter(({ count }) => count > 0);
    return parts.length > 1 ? parts : [];
  }

  tally(): InboxTally {
    const tally: InboxTally = { answered: 0, approved: 0, read: 0, snoozed: 0, notNeeded: 0, later: 0, skipped: 0 };
    for (const entry of this.entries) {
      if (entry.mark !== null) tally[entry.mark] += 1;
      else if (this.off.has(entry.project) && !entry.gone) tally.skipped += 1;
    }
    return tally;
  }

  /** What the run did not go through and nobody put off: the other parts, and what came in since. */
  rest(): number {
    return this.entries.filter((entry) => entry.mark === null && !entry.gone && !this.off.has(entry.project)).length;
  }

  /** The end's title, what was done, and what stays. */
  endWords(): { title: string; done: string; kept: string } {
    const tally = this.tally();
    const stays = tally.later + tally.skipped;
    const rest = this.rest();
    const title =
      rest > 0
        ? this.only !== null
          ? 'That part is done'
          : this.below
            ? 'That was the end of the list'
            : 'Something new came in'
        : stays > 0
          ? 'That was everything'
          : 'All caught up';
    const done = (
      [
        [tally.answered, 'answered'],
        [tally.approved, 'approved'],
        [tally.read, 'seen'],
        [tally.snoozed, 'snoozed'],
        [tally.notNeeded, 'dismissed'],
      ] as const
    )
      .filter(([count]) => count > 0)
      .map(([count, word]) => `${count} ${word}`)
      .join(', ');
    const why =
      tally.later > 0 && tally.skipped > 0
        ? 'skipped or kept for later'
        : tally.skipped > 0
          ? 'skipped'
          : 'kept for later';
    const kept =
      rest > 0
        ? rest === 1
          ? '1 more waits in your Inbox'
          : `${rest} more wait in your Inbox`
        : stays > 0
          ? `${stays} ${stays === 1 ? 'stays' : 'stay'} in your Inbox, ${why}`
          : '';
    return { title, done, kept };
  }

  /** Where the item is in this Catch up: 2 of 6. */
  place(): { at: number; of: number } | null {
    const first = this.step()?.entries[0];
    if (first === undefined) return null;
    const all = this.sections()
      .flatMap(({ entries }) => entries)
      .filter((entry) => entry.mark !== null || this.inScope(entry));
    const at = all.indexOf(first);
    return at < 0 ? null : { at: at + 1, of: all.length };
  }

  /**
   * The items with a Live page that come after the one on screen, in the order `take` goes on to them;
   * before the start, from the first on. Twin of `InboxRun::pages_to_come` in `packages/gx-core/src/inbox_run.rs`.
   */
  pagesToCome(most: number): InboxRunEntry[] {
    const FAR = 8;
    const run = this.copy();
    // A done item that is only looked at is not where the run goes on from.
    let onScreen = !run.looking();
    run.lookBack();
    if (run.phase === 'start') {
      onScreen = false;
      run.begin(null);
    }
    const pages: InboxRunEntry[] = [];
    for (let step = 0; step < FAR; step += 1) {
      if (pages.length >= most || run.phase !== 'item') break;
      const on = run.current;
      if (on === null) break;
      const entry = run.entry(on.item);
      if (entry === undefined) break;
      const skip = onScreen;
      onScreen = false;
      if (!skip && entry.item.page !== null) pages.push({ ...entry });
      entry.mark ??= 'later';
      run.advance();
    }
    return pages;
  }

  /** The pages a run over `list` starts with. Twin of `InboxRun::first_pages` in `packages/gx-core/src/inbox_run.rs`. */
  static firstPages(
    list: InboxList,
    most: number,
    kind: InboxRunKind = 'main',
  ): { run: InboxRun; pages: InboxRunEntry[] } {
    const run = new InboxRun(kind);
    run.sync(list);
    run.phase = 'start';
    const pages = run.pagesToCome(most);
    return { run, pages };
  }
}
