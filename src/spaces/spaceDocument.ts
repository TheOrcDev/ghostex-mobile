/**
 * What the phone's Space form changes in a computer's Spaces document, by the desktop's rules
 * (packages/gx-core/src/project_docs/space_editor.rs and space_edits.rs in the Ghostex main repo): a new Space goes
 * last, a project or group is in one Space at most, and deleting a Space only drops the Space.
 *
 * The document is the one the computer just sent (`readSidebarSpaces`), so what this phone has no field for stays as
 * it is: other Spaces, members the phone can't resolve, and fields a newer computer added.
 */

/** The icon id of a Space drawn as a plain square of its colour (gx-protocol `SPACE_COLOR_TILE_ICON`). */
export const SPACE_COLOR_TILE_ICON = 'colorTile';
export const DEFAULT_SPACE_ICON = 'stack';

/** The desktop editor's colours in its order (space_editor_modal.rs `SPACE_EDITOR_COLORS`); the first is its Gray. */
export const SPACE_COLORS = [
  ['#4f5663', 'Gray'],
  ['#7c6df2', 'Violet'],
  ['#3aa675', 'Green'],
  ['#d6873f', 'Orange'],
  ['#d75b72', 'Pink'],
  ['#3f8fc7', 'Blue'],
  ['#b36ad4', 'Purple'],
  ['#8c9b45', 'Lime'],
  ['#c95353', 'Red'],
  ['#c4a23d', 'Gold'],
  ['#2f9b95', 'Teal'],
  ['#596fd1', 'Indigo'],
] as const;

export type SpaceMemberKey = { readonly kind: 'project' | 'collection'; readonly id: string };

export type SpaceEdit = {
  readonly name: string;
  readonly color: string;
  /** The icon the person picked, or null while they picked none: the Space keeps the look it has. */
  readonly icon: string | null;
  readonly added: readonly SpaceMemberKey[];
  readonly removed: readonly SpaceMemberKey[];
};

type JsonObject = Record<string, unknown>;

export type SpacesDocument = {
  readonly order: readonly string[];
  readonly spaces: Readonly<Record<string, JsonObject>>;
};

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const textList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

/** The document in an answer's `sidebarSpaces`; null when it holds none. */
export function spacesDocumentOf(value: unknown): SpacesDocument | null {
  if (!isObject(value) || !isObject(value.spaces)) return null;
  const spaces = Object.fromEntries(
    Object.entries(value.spaces).filter((entry): entry is [string, JsonObject] => isObject(entry[1])),
  );
  const order = textList(value.order).filter((id) => id in spaces);
  return { order: [...order, ...Object.keys(spaces).filter((id) => !order.includes(id))], spaces };
}

const memberField = (kind: SpaceMemberKey['kind']): string =>
  kind === 'project' ? 'memberProjectIds' : 'memberCollectionIds';

function withMembers(document: SpacesDocument, spaceId: string, edit: SpaceEdit): SpacesDocument {
  const spaces = Object.fromEntries(
    Object.entries(document.spaces).map(([id, space]) => {
      const next = { ...space };
      for (const kind of ['project', 'collection'] as const) {
        const field = memberField(kind);
        const ids = (keys: readonly SpaceMemberKey[]) => keys.filter((key) => key.kind === kind).map((key) => key.id);
        const added = ids(edit.added);
        const removed = ids(edit.removed);
        if (added.length === 0 && removed.length === 0) continue;
        const members = textList(space[field]);
        next[field] =
          id === spaceId
            ? [
                ...members.filter((member) => !removed.includes(member)),
                ...added.filter((member) => !members.includes(member)),
              ]
            : members.filter((member) => !added.includes(member));
      }
      return [id, next];
    }),
  );
  return { order: document.order, spaces };
}

/** `iconSource` for a picked icon: only a Space that keeps an uploaded logo has to say it (space_icon.rs `stored`). */
function pickedIconFields(icon: string, space: JsonObject | undefined): JsonObject {
  const hasLogo = typeof space?.logo === 'string' && space.logo.length > 0;
  return { icon, iconSource: hasLogo ? (icon === SPACE_COLOR_TILE_ICON ? 'color' : 'icon') : null };
}

/** The document with a new Space at the end, in `workspaceId` (null: the default one). */
export function withNewSpace(
  document: SpacesDocument,
  edit: SpaceEdit,
  workspaceId: string | null,
  nowMs: number,
): { spaceId: string; document: SpacesDocument } {
  const spaceId = `space-${document.order.length + 1}-${nowMs.toString(36)}`;
  const space: JsonObject = {
    spaceId,
    name: edit.name.trim(),
    icon: edit.icon ?? DEFAULT_SPACE_ICON,
    color: edit.color,
    memberCollectionIds: [],
    memberProjectIds: [],
    ...(workspaceId === null ? {} : { workspaceId }),
  };
  const next = { order: [...document.order, spaceId], spaces: { ...document.spaces, [spaceId]: space } };
  return { spaceId, document: withMembers(next, spaceId, edit) };
}

/** The document with the Space changed; null when the computer no longer has it. */
export function withEditedSpace(document: SpacesDocument, spaceId: string, edit: SpaceEdit): SpacesDocument | null {
  const space = document.spaces[spaceId];
  if (space === undefined) return null;
  const next: JsonObject = {
    ...space,
    name: edit.name.trim(),
    color: edit.color,
    ...(edit.icon === null ? {} : pickedIconFields(edit.icon, space)),
  };
  return withMembers({ order: document.order, spaces: { ...document.spaces, [spaceId]: next } }, spaceId, edit);
}

export function withoutSpace(document: SpacesDocument, spaceId: string): SpacesDocument {
  const spaces = { ...document.spaces };
  delete spaces[spaceId];
  return { order: document.order.filter((id) => id !== spaceId), spaces };
}

/**
 * What goes to the computer. A logo is left out: the phone never changes one, the computer keeps the logo of a Space
 * written without it (server/src/sidebar_spaces.rs), and a few of them are too long for a command over SSH.
 */
export function spacesDocumentToSend(document: SpacesDocument): {
  order: string[];
  spaces: Record<string, JsonObject>;
} {
  return {
    order: [...document.order],
    spaces: Object.fromEntries(
      Object.entries(document.spaces).map(([id, space]) => {
        const sent = { ...space };
        delete sent.logo;
        return [id, sent];
      }),
    ),
  };
}
