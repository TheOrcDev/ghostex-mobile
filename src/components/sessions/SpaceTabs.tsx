/**
 * Space row, the phone's counterpart to the desktop sidebar's Spaces row
 * (apps/desktop/src/app/native_sidebar/selectors.rs `render_native_sidebar_space_row`): the
 * Active projects star first, then the selected machine's Spaces in their manual order (Sidebar
 * organization sync), then the built-in "Other" view last.
 *
 * There is no "All Projects" view any more — Other shows exactly what no Space
 * claims (src/spaces/otherSpace.ts) — so the row is always a complete cover of
 * the machine's projects.
 *
 * CDXC:Spaces 2026-11-12 DECISION: User: the phone's Space chips match the desktop's Spaces row:
 * icon-only tiles (no names), bigger icons, the desktop's tile style and order. Each tile is a
 * rounded square with a hairline outline and no fill, the Space's icon in the Space's own color
 * (the Gray Space in the list's muted ink, like the desktop's header grey), and the selected tile
 * is filled and outlined (dark: white at 12% and 16%; light: a raised white tile). The tiles share
 * the row's whole width as the desktop's do; when they cannot fit at their minimum width the row
 * scrolls instead. With no names on the tiles, a long press opens the Space's menu, titled with its
 * name, and each tile's accessibility label carries the name.
 *
 * Each tile shows the status of the sessions it holds with the desktop Space's one dot, the most
 * urgent state's colour (TileCornerDot; selectors.rs, CDXC:Spaces 2026-11-20 in grouping.ts), a
 * small dot inside the tile's top-right corner as on the desktop since 2026-11-21, the icon dimmed
 * to 80% while it shows.
 * The long-press menu lists the counts under the Space's name.
 *
 * CDXC:Workspaces 2026-11-26 SEE-ALSO: the DECISION at `SidebarWorkspace::show_spaces_from` in
 * packages/gx-protocol/src/side_state.rs. Another workspace's Spaces this one shows follow Other
 * after a hairline, as on the desktop; their tiles carry no label, and their accessibility label
 * and long-press menu name the workspace.
 */

import { Fragment, useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { COMMAND_ICONS } from '../../assets/tablerIcons.generated';
import { useDiscoveredIconUri } from '../../inventory/projectIcons';
import { ACTIVE_SPACE_COLOR, ACTIVE_SPACE_ICON, ACTIVE_SPACE_ID } from '../../spaces/activeProjects';
import { OTHER_SIDEBAR_SPACE_ICON, OTHER_SIDEBAR_SPACE_ID, OTHER_SIDEBAR_SPACE_LABEL } from '../../spaces/otherSpace';
import { tileStatusLines, type TileStatusCounts } from '../../contract/grouping';
import { SessionCopy } from '../../copy';
import type { SpaceRowItem } from '../../spaces/spaceFilter';
import { GhostexStrokeWidth } from '../../theme/palette';
import {
  inkStyleSheets,
  hasChosenTile,
  ProjectIcon,
  ProjectPicture,
  SIDEBAR_BACKGROUND,
  useProjectPictureUri,
  useSidebarInk,
  type SidebarInk,
} from './rows';
import { StarGlyph } from './icons';
import { TileCornerDot, tileStatusColor } from './StatusDotStack';

/** The Active projects star, first in the row (src/spaces/activeProjects.ts), in the desktop star's yellow. */
export const ACTIVE_ROW_ITEM: SpaceRowItem = {
  spaceId: ACTIVE_SPACE_ID,
  name: 'Active projects',
  icon: ACTIVE_SPACE_ICON,
  color: ACTIVE_SPACE_COLOR,
};

const OTHER_ROW_ITEM: SpaceRowItem = {
  spaceId: OTHER_SIDEBAR_SPACE_ID,
  name: OTHER_SIDEBAR_SPACE_LABEL,
  icon: OTHER_SIDEBAR_SPACE_ICON,
  color: '#4f5663',
};

/** The desktop's Gray Space, in either of its stored values (space_editor_modal.rs `is_space_gray`). */
function isSpaceGray(color: string): boolean {
  const value = color.trim().toLowerCase();
  return value === '#4f5663' || value === '#808080';
}

/** The color a Space's icon draws in (selectors.rs): its own, the Gray Space in the list's muted ink. */
export function spaceIconColor(color: string, ink: SidebarInk): string {
  return isSpaceGray(color) ? ink.muted : color;
}

/** A Space's icon at a menu row's 14 (the Space menu's Show Space row). */
export function spaceMenuIcon(item: SpaceRowItem, ink: SidebarInk): ReactElement {
  if (item.spaceId === ACTIVE_SPACE_ID) return <StarGlyph size={14} color={ACTIVE_SPACE_COLOR} filled />;
  if (item.icon === SPACE_COLOR_TILE_ICON) return <SpaceColorTile size={14} color={spaceIconColor(item.color, ink)} />;
  const Icon = COMMAND_ICONS[item.icon] ?? COMMAND_ICONS.stack;
  return <Icon size={14} color={spaceIconColor(item.color, ink)} />;
}

/**
 * The icon id of a Space drawn as a plain square of its colour, with no icon (the Space editor's Color only).
 *
 * CDXC:Spaces 2026-12-09 SEE-ALSO: the DECISION at `SPACE_COLOR_TILE_ICON` in packages/gx-protocol/src/side_state.rs.
 */
const SPACE_COLOR_TILE_ICON = 'colorTile';

/** A square of the Space's colour, the desktop tile's 20pt square at 5pt corners (native_sidebar/space_drag.rs). */
function SpaceColorTile({ size, color }: { size: number; color: string }): ReactElement {
  return <View style={{ width: size, height: size, borderRadius: size / 4, backgroundColor: color }} />;
}

/**
 * The row's tiles in order: the star (while on), the workspace's own Spaces, Other, then the Spaces
 * of the other workspaces it shows. A swipe on the list steps through it (SpaceSwipe.tsx).
 */
export function spaceRowOrder(spaces: readonly SpaceRowItem[], activeProjects: boolean): SpaceRowItem[] {
  const own = spaces.filter((space) => space.joinedWorkspaceName === undefined);
  const joined = spaces.filter((space) => space.joinedWorkspaceName !== undefined);
  return [...(activeProjects ? [ACTIVE_ROW_ITEM] : []), ...own, OTHER_ROW_ITEM, ...joined];
}

export default function SpaceTabs({
  spaces,
  selectedSpaceId,
  countsBySpaceId,
  onSelect,
  activeProjects = false,
  onSpaceMenu,
  leading,
  spacesShown = true,
  autopilot,
  style,
}: {
  /** The machine's own Spaces, in order; the star leads them and Other is appended here. */
  spaces: readonly SpaceRowItem[];
  selectedSpaceId: string;
  /** spaceSessionCounts: what each tile's status dot draws. */
  countsBySpaceId: Readonly<Record<string, TileStatusCounts>>;
  onSelect: (spaceId: string) => void;
  /** The computer shows the Active projects star (its `sidebarActiveProjects`); it leads the row. */
  activeProjects?: boolean;
  /** A long press on a tile: that Space's menu (the star's has Remove Active projects), as the desktop's right click. */
  onSpaceMenu?: (item: SpaceRowItem) => void;
  /**
   * The workspace tile (WorkspaceTile.tsx), drawn first with a hairline after it while Spaces
   * follow, as the desktop's row leads with it (CDXC:Workspaces 2026-11-20).
   */
  leading?: ReactNode;
  /** False when the computer has no Spaces and the row is there only for `leading` or `autopilot`. */
  spacesShown?: boolean;
  /**
   * The Autopilot tile, after `leading` (drawerModel.ts `autopilotBlocks`, CDXC:Autopilot 2026-12-05 there): absent
   * while no computer has an Autopilot row. `counts` is what its rows wait on the user for.
   */
  autopilot?: { shown: boolean; counts: TileStatusCounts; onPress: () => void };
  /** Overrides for the row's own box. */
  style?: StyleProp<ViewStyle>;
}) {
  const items = spacesShown ? spaceRowOrder(spaces, activeProjects) : [];
  // Space and workspace names are the user's own: masked in Broadcast mode (they are read out only).
  const maskName = useWasmMaskedTexts(items.flatMap((item) => [item.name, item.joinedWorkspaceName ?? '']));
  const ink = useSidebarInk();
  const styles = spaceStyles(ink);
  // When the row scrolls, a Space picked off screen (a swipe on the list) is scrolled into view.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const tileFrames = useRef(new Map<string, { x: number; width: number }>());
  const rowWidth = useRef(0);
  const scrollX = useRef(0);
  useEffect(() => {
    const frame = tileFrames.current.get(selectedSpaceId);
    if (frame === undefined || rowWidth.current === 0) return;
    if (frame.x < scrollX.current) scrollRef.current?.scrollTo({ x: frame.x, animated: true });
    else if (frame.x + frame.width > scrollX.current + rowWidth.current)
      scrollRef.current?.scrollTo({ x: frame.x + frame.width - rowWidth.current, animated: true });
  }, [selectedSpaceId]);
  return (
    <ScrollView
      ref={scrollRef}
      onLayout={(event) => {
        rowWidth.current = event.nativeEvent.layout.width;
      }}
      onScroll={(event) => {
        scrollX.current = event.nativeEvent.contentOffset.x;
      }}
      scrollEventThrottle={64}
      contentContainerStyle={styles.row}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.scroll, style]}
    >
      {leading}
      {leading !== undefined && (autopilot !== undefined || items.length > 0) ? <View style={styles.divider} /> : null}
      {autopilot !== undefined ? <AutopilotTile autopilot={autopilot} styles={styles} ink={ink} /> : null}
      {autopilot !== undefined && items.length > 0 ? <View style={styles.divider} /> : null}
      {items.map((item, index) => {
        const selected = item.spaceId === selectedSpaceId;
        // The hairline before the first of another workspace's Spaces (the desktop's 1x16 between the groups).
        const joinedStart =
          item.joinedWorkspaceName !== undefined && items[index - 1]?.joinedWorkspaceName === undefined;
        const star = item.spaceId === ACTIVE_SPACE_ID;
        const Icon = COMMAND_ICONS[item.icon] ?? COMMAND_ICONS.stack;
        const sessionCounts = countsBySpaceId[item.spaceId];
        // The Space being shown has its sessions on screen, so only the other tiles carry a status dot (desktop `assemble.rs`).
        const counts = sessionCounts === undefined || selected ? undefined : sessionCounts;
        const hasStatus = counts !== undefined && tileStatusColor(counts) !== null;
        const name = star
          ? maskName(item.name)
          : item.joinedWorkspaceName === undefined
            ? `Space ${maskName(item.name)}`
            : `Space ${maskName(item.name)}, ${maskName(item.joinedWorkspaceName)} workspace`;
        const tile = (
          <Pressable
            accessibilityRole="tab"
            accessibilityLabel={hasStatus ? [name, ...tileStatusLines(counts)].join(', ') : name}
            accessibilityHint="Long press for the Space's menu"
            accessibilityState={{ selected }}
            key={item.spaceId}
            onPress={() => onSelect(item.spaceId)}
            onLongPress={onSpaceMenu === undefined ? undefined : () => onSpaceMenu(item)}
            onLayout={(event) => {
              const { x, width } = event.nativeEvent.layout;
              tileFrames.current.set(item.spaceId, { x, width });
            }}
            style={({ pressed }) => [
              styles.tile,
              selected ? styles.tileSelected : null,
              pressed && !selected ? styles.tilePressed : null,
            ]}
          >
            <View style={hasStatus ? styles.iconWithStatus : null}>
              {star ? (
                <StarGlyph size={SPACE_ICON_SIZE} color={ACTIVE_SPACE_COLOR} filled />
              ) : (
                <SpaceGlyph
                  item={item}
                  fallback={
                    item.icon === SPACE_COLOR_TILE_ICON ? (
                      <SpaceColorTile size={SPACE_LOGO_SIZE} color={spaceIconColor(item.color, ink)} />
                    ) : (
                      <Icon size={SPACE_ICON_SIZE} color={spaceIconColor(item.color, ink)} />
                    )
                  }
                />
              )}
            </View>
            {hasStatus ? (
              <TileCornerDot
                counts={counts}
                ringColor={ink.light ? '#FFFFFF' : SIDEBAR_BACKGROUND}
                border={GhostexStrokeWidth}
              />
            ) : null}
          </Pressable>
        );
        return joinedStart ? (
          <Fragment key={item.spaceId}>
            <View style={styles.divider} />
            {tile}
          </Fragment>
        ) : (
          tile
        );
      })}
    </ScrollView>
  );
}

/** The Autopilot tile: a Space tile with the plane (the desktop rail's Autopilot icon), selected while it is shown. */
function AutopilotTile({
  autopilot,
  styles,
  ink,
}: {
  autopilot: NonNullable<Parameters<typeof SpaceTabs>[0]['autopilot']>;
  styles: ReturnType<typeof spaceStyles>;
  ink: SidebarInk;
}): ReactElement {
  const Icon = COMMAND_ICONS.plane ?? COMMAND_ICONS.stack;
  // Like a Space tile, its dot shows only while its rows are not on screen.
  const hasStatus = !autopilot.shown && tileStatusColor(autopilot.counts) !== null;
  const name = SessionCopy.autopilotKindLabel;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={hasStatus ? [name, ...tileStatusLines(autopilot.counts)].join(', ') : name}
      accessibilityHint={SessionCopy.autopilotTileHint}
      accessibilityState={{ selected: autopilot.shown }}
      onPress={autopilot.onPress}
      style={({ pressed }) => [
        styles.tile,
        autopilot.shown ? styles.tileSelected : null,
        pressed && !autopilot.shown ? styles.tilePressed : null,
      ]}
    >
      <View style={hasStatus ? styles.iconWithStatus : null}>
        <Icon size={SPACE_ICON_SIZE} color={ink.muted} />
      </View>
      {hasStatus ? (
        <TileCornerDot
          counts={autopilot.counts}
          ringColor={ink.light ? '#FFFFFF' : SIDEBAR_BACKGROUND}
          border={GhostexStrokeWidth}
        />
      ) : null}
    </Pressable>
  );
}

/**
 * Tile height, and with it the row's: fixed so content cannot resize it. The desktop's 28pt tile
 * and 16pt icon, grown for a finger.
 */
export const SPACE_CHIP_HEIGHT = 34;
const SPACE_ICON_SIZE = 20;
/** The logo's side, a little larger than the desktop tile's 20pt logo (native_sidebar/space_drag.rs). */
const SPACE_LOGO_SIZE = 22;

/**
 * The icon of the Space's first project while its tile follows it, else its uploaded logo in its own colours, else
 * `fallback` (its icon): also while a picture's ref is still being fetched.
 *
 * CDXC:Spaces 2026-12-07 SEE-ALSO: the DECISION at `is_space_logo` in packages/gx-protocol/src/side_state.rs.
 */
function SpaceGlyph({ item, fallback }: { item: SpaceRowItem; fallback: ReactElement }): ReactElement {
  const uri = useDiscoveredIconUri({ discoveredIconDataUrl: item.logo ?? '', discoveredIconRef: item.logoRef ?? '' });
  const projectUri = useProjectPictureUri(item.projectIcon);
  const own =
    uri.length === 0 ? fallback : <Image accessibilityIgnoresInvertColors source={{ uri }} style={logoStyles.logo} />;
  if (item.projectIcon !== undefined && hasChosenTile(item.projectIcon)) {
    return <ProjectIcon icon={item.projectIcon} title={item.name} size={SPACE_LOGO_SIZE} />;
  }
  return <ProjectPicture uri={projectUri} size={SPACE_LOGO_SIZE} fallback={own} />;
}

const logoStyles = StyleSheet.create({
  logo: { width: SPACE_LOGO_SIZE, height: SPACE_LOGO_SIZE, borderRadius: 4 },
});

/** The narrowest a tile gets before the row scrolls instead (the desktop's 28, grown with the tile). */
const SPACE_TILE_MIN_WIDTH = 40;

const spaceStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    /*
     * A horizontal ScrollView takes its height from its content and inherits
     * `flexShrink: 1` from ScrollView's base style, so in a column beside a
     * filling list it is the first thing Yoga squeezes. The row is one tile tall
     * by definition, so it says so and opts out of shrinking.
     */
    scroll: {
      marginTop: 6,
      height: SPACE_CHIP_HEIGHT,
      flexGrow: 0,
      flexShrink: 0,
    },
    /** At least the row's width, so the tiles stretch across it; wider, and the row scrolls. */
    row: {
      flexGrow: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    tile: {
      flexGrow: 1,
      flexBasis: SPACE_TILE_MIN_WIDTH,
      minWidth: SPACE_TILE_MIN_WIDTH,
      height: SPACE_CHIP_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 8,
      borderWidth: GhostexStrokeWidth,
      borderColor: ink.light ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)',
    },
    /** selectors.rs `space_tile_selected_colors`. */
    tileSelected: ink.light
      ? {
          backgroundColor: '#FFFFFF',
          borderColor: 'rgba(0,0,0,0.16)',
          shadowColor: '#000000',
          shadowOpacity: 0.08,
          shadowRadius: 2,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
        }
      : {
          backgroundColor: 'rgba(255,255,255,0.12)',
          borderColor: 'rgba(255,255,255,0.16)',
        },
    tilePressed: {
      backgroundColor: ink.light ? 'rgba(38,38,38,0.08)' : 'rgba(200,205,213,0.08)',
    },
    /** The hairline after the workspace tile and before another workspace's Spaces (the desktop's 1×16 at the sidebar's foreground 12%). */
    divider: {
      width: 1,
      height: 18,
      flexShrink: 0,
      backgroundColor: ink.light ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)',
    },
    iconWithStatus: {
      opacity: 0.8,
    },
  }),
);
