/**
 * Which rows of each group show, and in what order, while answers are still coming in.
 *
 * Typing or picking another kind starts the list over, best match first. After that a row on screen keeps its place: a
 * slower computer's rows go under the ones of their group that are there. Once the list has been touched nothing on
 * screen moves at all, and rows that arrive later get a place of their own at the end, so a tap always lands on the
 * row under the finger.
 */

import type { GroupKey, SearchGroup } from './groups';
import type { SearchKind } from './kinds';
import type { SearchRow } from './rows';

export type ShownGroup = {
  key: string;
  /** The group it is, also for the part whose rows came late. */
  group: GroupKey;
  heading: string;
  /** The kind that lists all of it; null when the rest opens in place. */
  kind: SearchKind | null;
  /** How many more it has than it shows. */
  more: number;
  rows: SearchRow[];
};

/** A stretch of the list: some rows of one group, by their keys. */
type Part = { group: GroupKey; late: boolean; keys: string[] };

const LATE = '\u001flate';

export class SearchOrder {
  private scope = '';
  /** What later answers must not move. */
  private held: Part[] = [];
  /** What is on screen. */
  private last: Part[] = [];
  private touched = false;

  /** The list was touched or scrolled. */
  touch(): void {
    if (this.touched) return;
    this.touched = true;
    this.held = this.last;
  }

  /** `groups` as they show now; `scope` is the words and kind they are for. */
  arrange(scope: string, groups: readonly SearchGroup[]): ShownGroup[] {
    if (scope !== this.scope) {
      this.scope = scope;
      this.held = [];
      this.touched = false;
    }
    const placed = this.touched ? this.placedAfterTouch(groups) : this.placedInGroups(groups);
    const settled = new Set(groups.filter((group) => group.settled).map((group) => group.key));
    // The rows an older answer still stands for may change place once the first answer is there.
    this.last = placed;
    this.held = placed.filter((part) => this.touched || settled.has(part.group));
    return this.shown(placed, groups);
  }

  private keysOf(group: GroupKey): string[] {
    return this.held.flatMap((part) => (part.group === group ? part.keys : []));
  }

  private placedInGroups(groups: readonly SearchGroup[]): Part[] {
    return groups.map((group) => {
      const there = new Set(group.found.map((found) => found.key));
      const kept = this.keysOf(group.key).filter((key) => there.has(key));
      const known = new Set(kept);
      const rest = group.found.filter((found) => !known.has(found.key)).map((found) => found.key);
      return { group: group.key, late: false, keys: [...kept, ...rest].slice(0, Math.max(group.cap, kept.length)) };
    });
  }

  private placedAfterTouch(groups: readonly SearchGroup[]): Part[] {
    const there = new Set(groups.flatMap((group) => group.found.map((found) => found.key)));
    const placed = this.held.map((part) => ({ ...part, keys: part.keys.filter((key) => there.has(key)) }));
    const known = new Set(placed.flatMap((part) => part.keys));
    for (const group of groups) {
      const late = group.found
        .slice(0, group.cap)
        .map((found) => found.key)
        .filter((key) => !known.has(key));
      const last = placed[placed.length - 1];
      if (last?.group === group.key) last.keys.push(...late);
      else if (late.length > 0) {
        placed.push({ group: group.key, late: placed.some((part) => part.group === group.key), keys: late });
      }
    }
    return placed;
  }

  private shown(placed: Part[], groups: readonly SearchGroup[]): ShownGroup[] {
    const byKey = new Map(groups.map((group) => [group.key, group]));
    const shownOf = new Map<string, number>();
    for (const part of placed) shownOf.set(part.group, (shownOf.get(part.group) ?? 0) + part.keys.length);
    return placed.flatMap((part) => {
      const group = byKey.get(part.group);
      if (group === undefined || part.keys.length === 0) return [];
      const makers = new Map(group.found.map((found) => [found.key, found.row]));
      return [
        {
          key: part.late ? `${part.group}${LATE}` : part.group,
          group: part.group,
          heading: group.heading,
          kind: group.kind,
          more: part.late ? 0 : Math.max(0, group.total - (shownOf.get(part.group) ?? 0)),
          rows: part.keys.map((key) => makers.get(key)!()),
        },
      ];
    });
  }
}
