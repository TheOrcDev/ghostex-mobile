/**
 * The Session Tags list (`sidebarSessionTagListItems`): which tags the Tag As menu and the tag filter offer, in what
 * order. A port of packages/gx-core/src/sidebar_view/tags.rs (`normalize_tag_list_items`,
 * `enabled_visible_tag_sections`, `enabled_visible_tag_filters`, `matches_session_filters`), which the phone does
 * not run; the list itself arrives through Sidebar organization sync (settingsSync/sidebarOrganization.ts).
 *
 * CDXC:Sidebar 2026-11-12 SEE-ALSO: packages/gx-core/src/sidebar_view/tags.rs; the phone's Tag As menu, its tag
 * filter and Settings › Sessions › Session Tags read the synced list with the desktop's rules.
 *
 * The six status entries (`type: 'status'`, ids `status-…`) are worked out from each session's state, never stored
 * on a session: they order Group sessions by tags (contract/unified/sessionGroups.ts) and are never a Tag As choice
 * or a tag filter. SEE-ALSO: packages/shared/session-tags.ts, the desktop's TypeScript port of the same stored list.
 */

import type { GhostexCustomSessionTags } from './mobileSummary/model';
import { isCustomSessionTagId, SESSION_TAG_SECTIONS } from './sessionTags';

export const UNTAGGED_TAG_FILTER = 'untagged';

export type TagListItemKind = 'tag' | 'separator' | 'untagged' | 'status';

export type TagListItem = { id: string; kind: TagListItemKind; enabled: boolean; visible: boolean };

/** The status entries in their default order, the most urgent first; a list without them gets them at its top. */
export const STATUS_TAG_IDS = [
  'status-needs-you',
  'status-question',
  'status-error',
  'status-finished',
  'status-working',
  'status-idle',
] as const;

export type StatusTagId = (typeof STATUS_TAG_IDS)[number];

export function isStatusTagId(id: string): id is StatusTagId {
  return (STATUS_TAG_IDS as readonly string[]).includes(id);
}

const DEFAULT_OFF_TAGS: readonly string[] = ['high-priority', 'low-priority', 'todo', 'bug', 'feature'];

const SEPARATOR_IDS: readonly string[] = [
  'separator-priority-progress',
  'separator-progress-type',
  'separator-type-untagged',
];

const BUILTIN_TAGS: readonly string[] = SESSION_TAG_SECTIONS.flatMap((section) => section.options.map((o) => o.value));

function isSessionTag(value: string): boolean {
  return BUILTIN_TAGS.includes(value) || isCustomSessionTagId(value);
}

/** The desktop's first-run list: the status entries, then each section's tags and its separator, then No tag. */
export function defaultTagListItems(): TagListItem[] {
  const items: TagListItem[] = STATUS_TAG_IDS.map((id) => ({ id, kind: 'status', enabled: true, visible: true }));
  SESSION_TAG_SECTIONS.forEach((section, index) => {
    for (const option of section.options) {
      const off = DEFAULT_OFF_TAGS.includes(option.value);
      items.push({ id: option.value, kind: 'tag', enabled: !off, visible: !off });
    }
    items.push({ id: SEPARATOR_IDS[index] ?? `separator-${index}`, kind: 'separator', enabled: true, visible: true });
  });
  items.push({ id: UNTAGGED_TAG_FILTER, kind: 'untagged', enabled: true, visible: true });
  return items;
}

function normalizeItem(candidate: unknown): TagListItem | null {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return null;
  const object = candidate as Record<string, unknown>;
  const flag = (key: string) => (typeof object[key] === 'boolean' ? (object[key] as boolean) : true);
  const id = typeof object.id === 'string' ? object.id : '';
  if (isStatusTagId(id)) return { id, kind: 'status', enabled: flag('enabled'), visible: flag('visible') };
  const tagField = typeof object.tag === 'string' && isSessionTag(object.tag) ? object.tag : null;
  const tag = tagField ?? (isSessionTag(id) ? id : null);
  if (tag !== null) return { id: tag, kind: 'tag', enabled: flag('enabled'), visible: flag('visible') };
  if (id === UNTAGGED_TAG_FILTER || object.type === 'untagged') {
    return { id: UNTAGGED_TAG_FILTER, kind: 'untagged', enabled: flag('enabled'), visible: flag('visible') };
  }
  return SEPARATOR_IDS.includes(id) ? { id, kind: 'separator', enabled: flag('enabled'), visible: flag('visible') } : null;
}

/**
 * Each held entry as `normalizeTagListItems` reads it, or `null` where it leaves the entry out: one this phone does not
 * know, a custom tag the computer's catalog lacks, or a repeat of an entry already read.
 */
function readHeldItems(held: readonly unknown[], catalog: GhostexCustomSessionTags | null): (TagListItem | null)[] {
  const seen = new Set<string>();
  return held.map((raw) => {
    const item = normalizeItem(raw);
    if (item === null || seen.has(item.id)) return null;
    if (catalog !== null && item.kind === 'tag' && isCustomSessionTagId(item.id) && catalog.tags[item.id] === undefined) {
      return null;
    }
    seen.add(item.id);
    return item;
  });
}

/**
 * gx-core `normalize_tag_list_items`: known rows in the stored order, the status entries a list lacks put at its top
 * (in their default order), the other defaults appended for anything missing, custom tags the computer no longer
 * knows dropped and new ones inserted before the No tag separator.
 */
export function normalizeTagListItems(candidate: unknown, catalog: GhostexCustomSessionTags | null): TagListItem[] {
  const items = readHeldItems(Array.isArray(candidate) ? candidate : [], catalog).filter(
    (item): item is TagListItem => item !== null,
  );
  const seen = new Set(items.map((item) => item.id));
  const missingStatuses: TagListItem[] = [];
  for (const item of defaultTagListItems()) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.kind === 'status') missingStatuses.push(item);
    else items.push(item);
  }
  items.unshift(...missingStatuses);
  if (catalog !== null) {
    const missing = catalog.order.filter((tagId) => !seen.has(tagId) && catalog.tags[tagId] !== undefined);
    if (missing.length > 0) {
      let at = items.findIndex((item) => item.id === 'separator-type-untagged');
      if (at < 0) at = items.findIndex((item) => item.kind === 'untagged');
      if (at < 0) at = items.length;
      items.splice(at, 0, ...missing.map((id): TagListItem => ({ id, kind: 'tag', enabled: true, visible: true })));
    }
  }
  return items;
}

/** The list as the desktop saves it (`{ id, type, tag?, enabled, visible }`), for an edit made on the phone. */
export function storedTagListItems(items: readonly TagListItem[]): unknown[] {
  return items.map((item) =>
    item.kind === 'tag'
      ? { id: item.id, type: 'tag', tag: item.id, enabled: item.enabled, visible: item.visible }
      : { id: item.id, type: item.kind, enabled: item.enabled, visible: item.visible },
  );
}

/**
 * A held stored list with the status entries it lacks put at its top (in their default order, switched on), every held
 * entry kept exactly as it is: its place, its flags, and custom tags or separators this phone's catalog does not know.
 * Written when Group sessions by tags is switched on, so the switch never drops an entry another computer still knows.
 */
export function withStatusEntries(held: readonly unknown[]): unknown[] {
  const present = new Set(
    held.map((entry) =>
      typeof entry === 'object' && entry !== null && 'id' in entry && typeof entry.id === 'string' ? entry.id : '',
    ),
  );
  const missing = defaultTagListItems().filter((item) => item.kind === 'status' && !present.has(item.id));
  return [...storedTagListItems(missing), ...held];
}

/**
 * gx-core `enabled_visible_tag_sections`: the tags the Tag As menu offers, built-in sections then Custom, each
 * filtered to the enabled and visible tags; `include` puts back a tag a session already carries so it can be taken
 * off again. Empty sections are dropped.
 */
export function enabledVisibleTagIds(
  candidate: unknown,
  catalog: GhostexCustomSessionTags,
  include: readonly string[],
): { builtins: string[][]; custom: string[] } {
  const visible: string[] = [];
  for (const item of normalizeTagListItems(candidate, catalog)) {
    if (item.kind === 'tag' && item.enabled && item.visible && !visible.includes(item.id)) visible.push(item.id);
  }
  for (const tag of include) if (!visible.includes(tag)) visible.push(tag);
  return {
    builtins: SESSION_TAG_SECTIONS.map((section) =>
      section.options.map((option) => option.value).filter((value) => visible.includes(value)),
    ),
    custom: visible.filter((tag) => isCustomSessionTagId(tag) && catalog.tags[tag] !== undefined),
  };
}

/**
 * gx-core `enabled_visible_tag_filters`: the filters the tag filter offers, in list order (tags and No tag); a status
 * entry is never a filter.
 */
export function enabledVisibleTagFilters(candidate: unknown, catalog: GhostexCustomSessionTags | null): string[] {
  return normalizeTagListItems(candidate, catalog)
    .filter((item) => (item.kind === 'tag' || item.kind === 'untagged') && item.enabled && item.visible)
    .map((item) => item.id);
}

/** Whether the Session Tags settings list `item`: not a separator, and a status entry only while grouping is on. */
function isListedTagItem(item: TagListItem, grouping: boolean): boolean {
  return item.kind !== 'separator' && (grouping || item.kind !== 'status');
}

/**
 * The entries the Session Tags settings list, in the stored order: every entry but the separators, and the status
 * entries only while Group sessions by tags is on.
 */
export function listedTagItems(items: readonly TagListItem[], grouping: boolean): TagListItem[] {
  return items.filter((item) => isListedTagItem(item, grouping));
}

/**
 * A move in Session Tags: Move Up or Move Down (`'up'`, `'down'`), Move to top (`'top'`), a drop on a listed row
 * (`{ before }`, that row's entry id) or on the lower half of the last row (`'end'`).
 */
export type TagListMove = 'up' | 'down' | 'top' | 'end' | { before: string };

/**
 * `entries` (a stored list, each entry read by `itemOf`, `null` for one this phone does not read) with only the listed
 * entry `id` taken out and put back where `move` puts it; every other entry keeps its order. A section is the run of
 * entries between two separators. Move Up puts it just before the listed entry above it, Move Down just after the one
 * below it; when a separator stands between the two, the entry crosses only the nearest separator instead and joins the
 * next section, as its last entry (Up) or its first (Down). At the list's ends the same holds when no listed entry lies
 * beyond the separator: Move Up on the first listed entry puts it just before the nearest separator above it, Move Down
 * on the last just after the nearest one below it, into the section there that lists nothing. Move to top puts it just
 * before the first listed entry, a drop just before the row's entry, in that row's section, and `'end'` just after the
 * last listed entry; `'end'` of the last listed entry itself moves it as Move Down does. `null` when the entry is not
 * listed, there is neither a listed entry nor a separator to move past, or it would stay where it is.
 */
function movedEntries<T>(
  entries: readonly T[],
  itemOf: (entry: T) => TagListItem | null,
  id: string,
  move: TagListMove,
  grouping: boolean,
): T[] | null {
  const from = entries.findIndex((entry) => {
    const item = itemOf(entry);
    return item !== null && item.id === id && isListedTagItem(item, grouping);
  });
  if (from < 0) return null;
  // Indexes below are those of `rest`, the list with the moved entry taken out.
  const rest = entries.filter((_, index) => index !== from);
  const items = rest.map(itemOf);
  const listed = items.flatMap((item, index) => (item !== null && isListedTagItem(item, grouping) ? [index] : []));
  const isEdge = (index: number) => items[index]?.kind === 'separator';
  const above = listed.filter((index) => index < from);
  const below = listed.filter((index) => index >= from);
  let to: number | undefined;
  if (move === 'up') {
    const neighbour = above.at(-1);
    const edges = items.flatMap((_, index) =>
      index > (neighbour ?? -1) && index < from && isEdge(index) ? [index] : [],
    );
    to = edges.at(-1) ?? neighbour;
  } else if (move === 'down' || (move === 'end' && below.length === 0)) {
    const neighbour = below[0];
    const edges = items.flatMap((_, index) =>
      index >= from && index < (neighbour ?? items.length) && isEdge(index) ? [index] : [],
    );
    const past = edges[0] ?? neighbour;
    to = past === undefined ? undefined : past + 1;
  } else if (move === 'top') {
    to = above[0];
  } else if (move === 'end') {
    const last = below.at(-1);
    to = last === undefined ? undefined : last + 1;
  } else {
    to = listed.find((index) => items[index]?.id === move.before);
  }
  if (to === undefined || to === from) return null;
  return [...rest.slice(0, to), ...entries.slice(from, from + 1), ...rest.slice(to)];
}

/**
 * The whole list as read with the listed entry `id` moved by `move` (`movedEntries`), every entry keeping its switches
 * and every other entry its order: the separators, the status entries while grouping is off, and the other listed
 * entries. `null` when nothing moves. Settings saves a move through `moveHeldTagItem`, which moves the entry the same
 * way in the held list.
 */
export function moveListedTagItem(
  items: readonly TagListItem[],
  id: string,
  move: TagListMove,
  grouping: boolean,
): TagListItem[] | null {
  return movedEntries(items, (item) => item, id, move, grouping);
}

/**
 * A move in Settings (a drop, Move Up, Move Down or Move to top) as the list to save: the held list as
 * `normalizeTagListItems` reads it, with the held entries that reading leaves out in their places (`heldPlaces`), and
 * the entry moved by `move` (`movedEntries`), so every other held entry keeps its order, also one the selected
 * computer's catalog lacks. `null` when nothing moves.
 */
export function moveHeldTagItem(
  held: readonly unknown[] | null,
  catalog: GhostexCustomSessionTags | null,
  id: string,
  move: TagListMove,
  grouping: boolean,
): unknown[] | null {
  const places = heldPlaces(held, catalog, normalizeTagListItems(held, catalog));
  const moved = movedEntries(places, (place) => ('item' in place ? place.item : null), id, move, grouping);
  if (moved === null) return null;
  const stored = storedTagListItems(moved.flatMap((place) => ('item' in place ? [place.item] : [])));
  let next = 0;
  return moved.map((place) => ('raw' in place ? place.raw : stored[next++]));
}

/**
 * The 0-based place of entry `id` among the listed entries of the stored list `stored` as Settings reads and lists it,
 * which is where its row stands after a move is saved; -1 when it is not listed.
 */
export function listedPosition(
  stored: readonly unknown[],
  catalog: GhostexCustomSessionTags | null,
  id: string,
  grouping: boolean,
): number {
  return listedTagItems(normalizeTagListItems(stored, catalog), grouping).findIndex((item) => item.id === id);
}

/**
 * A Session Tags switch in Settings as the list to save: the held list as `normalizeTagListItems` reads it with entry
 * `id` shown or hidden (both of its switches, as the desktop's two buttons together), written back by
 * `withHeldEntriesKept`, so every other entry keeps its place and switches.
 */
export function switchHeldTagItem(
  held: readonly unknown[] | null,
  catalog: GhostexCustomSessionTags | null,
  id: string,
  shown: boolean,
): unknown[] {
  const items = normalizeTagListItems(held, catalog);
  const switched = items.map((item) => (item.id === id ? { ...item, enabled: shown, visible: shown } : item));
  return withHeldEntriesKept(held, catalog, items, switched);
}

/**
 * An edit of the held list as read that keeps every entry in its place (`items`, as `normalizeTagListItems` reads
 * `held`; `edited`, the same entries in the same order with their new switches) as the list to save, with every held
 * entry that reading leaves out in its place (`heldPlaces`).
 */
function withHeldEntriesKept(
  held: readonly unknown[] | null,
  catalog: GhostexCustomSessionTags | null,
  items: readonly TagListItem[],
  edited: readonly TagListItem[],
): unknown[] {
  const stored = storedTagListItems(edited);
  if (held === null) return stored;
  let next = 0;
  return heldPlaces(held, catalog, items).map((place) => ('raw' in place ? place.raw : stored[next++]));
}

/** A place in the held list: an entry as `normalizeTagListItems` reads it, or a held entry that reading leaves out. */
type HeldPlace = { item: TagListItem } | { raw: unknown };

/**
 * The held list as read (`items`, as `normalizeTagListItems` reads `held`) with every held entry that reading leaves
 * out (a custom tag or separator the selected computer's catalog lacks) kept as it is held, after the read entry held
 * before it, like a separator. The list syncs to every computer, and another one may still know such an entry; a
 * repeat of an entry already read is not kept, since it would stand before an edited entry for a computer that reads
 * the first of two.
 */
function heldPlaces(
  held: readonly unknown[] | null,
  catalog: GhostexCustomSessionTags | null,
  items: readonly TagListItem[],
): HeldPlace[] {
  const placed = items.map((item) => ({ item }));
  if (held === null) return placed;
  const read = readHeldItems(held, catalog);
  const readIds = new Set(read.flatMap((item) => (item === null ? [] : [item.id])));
  const firstRead = read.find((item) => item !== null)?.id;
  // Each left-out entry after the read entry held before it ('' before the first one).
  const leftOut = new Map<string, unknown[]>();
  const leftOutIds = new Set<string>();
  let previous = '';
  held.forEach((raw, index) => {
    const item = read[index];
    if (item !== null && item !== undefined) {
      previous = item.id;
      return;
    }
    const heldId = typeof raw === 'object' && raw !== null && 'id' in raw && typeof raw.id === 'string' ? raw.id : null;
    if (heldId !== null && (readIds.has(heldId) || leftOutIds.has(heldId))) return;
    if (heldId !== null) leftOutIds.add(heldId);
    leftOut.set(previous, [...(leftOut.get(previous) ?? []), raw]);
  });
  if (leftOut.size === 0) return placed;
  const places: HeldPlace[] = [];
  const keep = (anchor: string) => places.push(...(leftOut.get(anchor) ?? []).map((raw) => ({ raw })));
  for (const item of items) {
    if (item.id === firstRead) keep('');
    places.push({ item });
    if (readIds.has(item.id)) keep(item.id);
  }
  if (firstRead === undefined) keep('');
  return places;
}

/** gx-core `matches_session_filters` without the Cloud Box filter: no filter keeps every row. */
export function matchesTagFilters(tag: string | undefined, filters: readonly string[]): boolean {
  if (filters.length === 0) return true;
  return filters.includes(tag ?? UNTAGGED_TAG_FILTER);
}
