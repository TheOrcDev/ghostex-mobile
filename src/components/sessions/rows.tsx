/**
 * Non-session drawer row renderers, cloned from the desktop gpui reference
 * sidebar (packages/core-ui/styles/hierarchy-panels.css + group-panels.css branched
 * skin): SECTION_LABEL ("Projects"), collection headers and their
 * colored rails, project headers with the identity icon plus the terminal /
 * agent split / actions buttons, empty rows, named-group headers, the
 * in-project Browser / Pinned / Sessions kind disclosures, and MACHINE_HEADER.
 *
 * Row text is weight 300 because the desktop reference layout forces
 * `font-weight: 300 !important` globally; the collection and project titles
 * are the documented exceptions (800 and 700 in hierarchy-panels.css), which
 * is the only thing separating them from a session title of the same size.
 */

import { useDiscoveredIconUri } from '../../inventory/projectIcons';
import { useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useShallow } from 'zustand/react/shallow';

import { AGENT_ICONS } from '../../assets/agentIcons.generated';
import { useWasmMaskedText } from '../../broadcast/wasmMask';
import { COMMAND_ICONS } from '../../assets/tablerIcons.generated';
import { computerIconDrawing, useComputerIconsStore } from '../../machines/computerIcons';
import { ComputerIconGlyph } from './ComputerIconGlyph';
import { HOME_LABEL } from '../../contract/chief';
import {
  agentIconTint,
  resolveAgentArtId,
  type GhostexAgentLauncher,
  type GhostexProjectIcon,
} from '../../contract/mobileSummary';
import { decodeBase64Utf8 } from '../../docs/remoteFiles';
import { GhostexPalette, GhostexUiScale, mixHexColors, SidebarPalette } from '../../theme/palette';
import { isLightBackground, readableSecondaryText } from '../../theme/sidebarAppearance';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import { measureInWindow as measurePress } from '../common/measureInWindow';
import StatusDotStack from './StatusDotStack';
import { useSettingsStore } from '../../settings/store';
import type { MenuAnchor } from './ContextMenu';
import {
  CaretRightGlyph,
  ChevronDownGlyph,
  ChevronRightGlyph,
  FlowerGlyph,
  MessageGlyph,
  FolderGlyph,
  MoreGlyph,
  PlusGlyph,
  TerminalGlyph,
  LaptopOffGlyph,
} from './icons';
import type { FolderProblemView } from '../../contract/folderProblem';

/**
 * The list's ink for one appearance: the desktop sidebar's `chrome_color(dark, light)` pairs, picked by the chrome's
 * light flag (apps/desktop/src/app/native_sidebar appearance.rs, sessions.rs, sections.rs, threads.rs,
 * decorations.rs). The dark values are the ones the phone's list has always drawn.
 *
 * CDXC:Theming DECISION: as the phone copies the Mac app's theme functions,
 * the Sessions list's ink flips with the appearance as the Mac sidebar's does, so a light colour draws dark text on
 * its light list. Status and other meaning-carrying colours keep their values in both appearances.
 */
export type SidebarInk = {
  light: boolean;
  /** Row and header text (appearance.rs `foreground`). */
  text: string;
  /** Secondary text and the row and header glyphs (appearance.rs `muted`). */
  muted: string;
  /** The open session's title (sessions.rs). */
  selectedText: string;
  /** A section heading's caps: the selected text at 34% (sections.rs). */
  sectionLabel: string;
  /** The relative time and timer, and the same on a sleeping session (sessions.rs). */
  time: string;
  timeSleeping: string;
  /** Coordinator and session-group tree lines (threads.rs, session_group_tree.rs). */
  threadLine: string;
  /** The hollow ring for the open session inside a folded part (sections.rs). */
  activeRing: string;
  /** A coordinator's crown (threads.rs `COORDINATOR_COLOR_*`). */
  crown: string;
  /**
   * A main coordinator's crown: the desktop's gold (threads.rs `MAIN_COORDINATOR_GOLD_*`).
   *
   * CDXC:Coordinators 2026-11-12 DECISION: user: "please dont' show Main for main coordinators, instead make the
   * color of their icon gold", then "Yes, both" to the phone following. The main coordinator's crown is gold
   * (#fbbf24 on dark, #d97706 on light) and the row has no "Main" tag, as on the desktop.
   */
  mainCrown: string;
  /** The session note dot (decorations.rs). */
  noteDot: string;
  /** The open session's card fill over the page (appearance.rs `session_selected`). */
  selected: string;
  /** Its outline and top highlight (appearance.rs `session_outline`, `selected_highlight`). */
  selectedOutline: string;
  selectedHighlight: string;
  /** The header chips (Space and workspace tiles): their card, border and the selected chip's card. */
  chipCard: string;
  chipBorder: string;
  chipSelected: string;
};

const DARK_INK: SidebarInk = {
  light: false,
  text: '#B4B8C0',
  muted: '#7C828C',
  selectedText: '#D8D8D8',
  sectionLabel: 'rgba(216,216,216,0.34)',
  time: SidebarPalette.ROW_TIME,
  timeSleeping: SidebarPalette.ROW_TIME_SLEEPING,
  threadLine: SidebarPalette.ROW_THREAD_LINE,
  activeRing: '#A3A3A3',
  crown: SidebarPalette.ROW_COORDINATOR_CROWN,
  mainCrown: '#fbbf24',
  noteDot: '#FFFFFF',
  selected: 'rgba(255,255,255,0.12)',
  selectedOutline: 'rgba(255,255,255,0.08)',
  selectedHighlight: 'rgba(255,255,255,0.04)',
  chipCard: SidebarPalette.HEADER_BUTTON_BG,
  chipBorder: SidebarPalette.HEADER_BUTTON_BORDER,
  chipSelected: SidebarPalette.HEADER_BUTTON_BG,
};

const LIGHT_INK: SidebarInk = {
  light: true,
  text: '#262626',
  muted: '#6B7280',
  selectedText: '#292929',
  sectionLabel: 'rgba(41,41,41,0.34)',
  time: '#424242',
  timeSleeping: '#959595',
  threadLine: '#C8C8C8',
  activeRing: '#858585',
  crown: '#000000',
  mainCrown: '#d97706',
  noteDot: '#262626',
  selected: '#E7E7E7',
  selectedOutline: 'rgba(0,0,0,0.22)',
  selectedHighlight: 'rgba(255,255,255,0.6)',
  // The desktop's light chrome card and border (`chrome_color(0x252525, 0xd4d4d4)`), and its white selected fill.
  chipCard: '#D4D4D4',
  chipBorder: 'rgba(0,0,0,0.10)',
  chipSelected: '#FFFFFF',
};

/** The ink of the appearance (light or dark). */
export function sidebarInk(light: boolean): SidebarInk {
  return light ? LIGHT_INK : DARK_INK;
}

const INK_BY_APPEARANCE = new WeakMap<Appearance, SidebarInk>();

/** List identities and chip surfaces from the same colour model as the page they stand on. */
export function useSidebarInk(): SidebarInk {
  const appearance = useAppearance();
  return useMemo(() => {
    const cached = INK_BY_APPEARANCE.get(appearance);
    if (cached !== undefined) return cached;
    const ink = sidebarInk(appearance.light);
    const surfaces = [appearance.background, appearance.card, appearance.cardActive];
    const text = (designed: string) => readableSecondaryText(designed, appearance.foreground, surfaces);
    const resolved: SidebarInk = {
      ...ink,
      text: text(ink.text),
      muted: text(ink.muted),
      selectedText: appearance.foreground,
      sectionLabel: appearance.muted,
      time: text(ink.time),
      timeSleeping: text(ink.timeSleeping),
      selected: appearance.cardActive,
      chipCard: appearance.card,
      chipBorder: appearance.border,
      chipSelected: appearance.cardActive,
    };
    INK_BY_APPEARANCE.set(appearance, resolved);
    return resolved;
  }, [appearance]);
}

/** Styles are cached by resolved ink, including its model-derived chip surfaces. */
export function inkStyleSheets<T>(make: (ink: SidebarInk) => T): (ink: SidebarInk) => T {
  const cache = new WeakMap<SidebarInk, T>();
  return (ink) => {
    let styles = cache.get(ink);
    if (styles === undefined) {
      styles = make(ink);
      cache.set(ink, styles);
    }
    return styles;
  };
}

/**
 * A wash of the chrome's ink (`chrome_ink`: white on dark, black on light) at `alpha`, as the desktop draws its
 * hover and pressed fills (sections.rs `chrome_ink().opacity(0.06)`).
 */
export function inkWash(ink: SidebarInk, alpha: number): string {
  return `rgba(${ink.light ? '0,0,0' : '255,255,255'},${alpha})`;
}

/**
 * The phone's touch height for a session row and a project or group header: the desktop's 34 and 30
 * times DRAWER_SCALE fall under the 44pt a finger needs, so both are raised to it (approved design
 * docs/2026-10-21/phone-sessions-screen/sessions-like-sidebar.html).
 */
export const TOUCH_ROW_HEIGHT = 44;

/** Sessions page base surface (the resolved sidebar appearance paints over it). */
export const SIDEBAR_BACKGROUND = '#0B0B0B';

/**
 * Sessions-list density scale: every font/control/spacing in the drawer list
 * renders 25% larger than the desktop pixel values (user preference). The
 * page header (Ghostex title row, status line) stays unscaled.
 */
export const DRAWER_SCALE = 1.25;

/** Scale a desktop dp value by DRAWER_SCALE, rounded to half-dp. */
export function ds(value: number): number {
  return Math.round(value * DRAWER_SCALE * 2) / 2;
}

/**
 * The corner of the sessions list's rows and cards, before the drawer scale: the UI scale's small corner, as on the
 * desktop.
 */
export const ROW_RADIUS = GhostexUiScale.small;

/**
 * CDXC:SessionStatus 2026-10-20 DECISION:
 * User: "make all the dots same size (pink one needs to be bigger a bit)". Every status dot is this size, the desktop's `STATUS_DOT_SIZE` (native_sidebar/status.rs): working, attention, question, background work and failed, on session rows, section headings and the overlapping tab stack.
 */
export const STATUS_DOT_SIZE = 8;

/** Neutral expanded-group fill: mix(sidebar bg 96%, black 4%). */
export function expandedGroupBackground(sidebarBackground: string): string {
  return mixHexColors(sidebarBackground, '#000000', 96);
}

// ---------------------------------------------------------------------------
// Branched project rails (desktop `[data-project-group-style="branched"]` in
// packages/core-ui/styles/hierarchy-panels.css). A collection is marked by a 2dp rail in
// its own color at 18%, with a short horizontal branch reaching from that rail
// to each member project's header; nested cards carry no border or fill of
// their own. A top-level project has no branch (the desktop's native sidebar
// draws none), so it starts at the list's left edge.
//
// The desktop draws both with negatively-offset ::before pseudo-elements. RN
// gives no reliable cross-platform guarantee for a child painted outside its
// parent's box, so the branch is real layout here: a fixed-width leading column
// beside the card, which lands on the same pixels without any overflow.
// ---------------------------------------------------------------------------

/** Rail + branch width, and the gutter each reserves. */
export const PROJECT_RAIL_WIDTH = ds(2);
export const COLLECTION_BRANCH_WIDTH = ds(18);
/** Vertical center of a project header row, where its branch meets the card. */
const PROJECT_HEADER_CENTER = ds(15);

/** Collection rail / branch color: the collection color at 18% over the page; with no color, the page's ink. */
export function projectRailColor(color: string, sidebarBackground: string): string {
  if (color === 'transparent') {
    const ink = isLightBackground(sidebarBackground) ? LIGHT_INK.text : SidebarPalette.FOREGROUND;
    return mixHexColors(ink, sidebarBackground, 18);
  }
  return mixHexColors(color, sidebarBackground, 18);
}

/** Collection header chip fill: the collection color at 18%. */
export function collectionHeaderTint(color: string, sidebarBackground: string): string {
  return projectRailColor(color, sidebarBackground);
}

/**
 * The leading column that carries one project's branch. `trailingGap` keeps the
 * line from touching the project icon, matching the desktop's 4px stop-short.
 */
export function ProjectBranch({ color, width }: { color: string; width: number }) {
  return (
    <View style={{ width }}>
      <View style={[branchStyles.line, { backgroundColor: color, right: ds(4), top: PROJECT_HEADER_CENTER - ds(1) }]} />
    </View>
  );
}

const branchStyles = StyleSheet.create({
  line: {
    position: 'absolute',
    left: 0,
    height: ds(2),
  },
});

// ---------------------------------------------------------------------------
// Project identity icon, mirroring SidebarV2ProjectIcon's resolution chain:
// a user-attached image, then the icon the project's own repository ships,
// then a typed Tabler glyph, then the folder / worktree fallback.
// ---------------------------------------------------------------------------

/**
 * The SVG markup inside an `image/svg+xml` data URL, or null for any other URL.
 *
 * CDXC:Icons 2026-10-05 WHY: gxserver publishes a repository's `favicon.svg` as an SVG data URL (the desktop sidebar draws it), but RN's Image cannot decode SVG on Android and drew an empty box for such projects (mastro_ed). SVG icons go through react-native-svg instead, and any icon that still fails to load falls back to the folder glyph.
 */
function svgXmlFromDataUrl(uri: string): string | null {
  const match = /^data:image\/svg\+xml(;[^,]*)?,/i.exec(uri);
  if (match === null) return null;
  const payload = uri.slice(match[0].length);
  try {
    return /;base64/i.test(match[1] ?? '') ? decodeBase64Utf8(payload) : decodeURIComponent(payload);
  } catch {
    return null;
  }
}

/** Default glyph tint: the same muted header color the desktop glyph uses (text 72%, muted 28%). */
const PROJECT_GLYPH_COLOR = {
  dark: mixHexColors(SidebarPalette.FOREGROUND, SidebarPalette.MUTED, 72),
  light: mixHexColors(LIGHT_INK.text, LIGHT_INK.muted, 72),
};

/**
 * The first letter of a name on a muted square, in the project icon's slot (desktop project_header.rs `letter_tile`: muted at 12%, the muted letter, 10px semibold, 3px corners).
 */
export function LetterTile({ title, size = ds(16) }: { title: string; size?: number }) {
  const letter = title.trim().charAt(0).toUpperCase() || '?';
  const styles = letterStyles(useSidebarInk());
  return (
    <View style={[styles.tile, { width: size, height: size }]}>
      <Text style={styles.letter}>{letter}</Text>
    </View>
  );
}

const letterStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    tile: {
      borderRadius: ds(3),
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: ink.light ? 'rgba(107,114,128,0.12)' : 'rgba(124,130,140,0.12)',
    },
    letter: {
      color: ink.muted,
      fontSize: ds(10),
      lineHeight: ds(16),
      fontWeight: '600',
    },
  }),
);

/**
 * A project's icon: its image, the icon its repository ships, a typed glyph, else the first letter of
 * its name (desktop CDXC:Icons 2026-09-24, which replaced the folder for a project with no icon).
 */
export function ProjectIcon({
  icon,
  title,
  size = ds(16),
}: {
  icon: GhostexProjectIcon;
  title: string;
  size?: number;
}) {
  const imageUri = useProjectPictureUri(icon);
  const ink = useSidebarInk();
  const Glyph = icon.glyph.length > 0 ? COMMAND_ICONS[icon.glyph] : undefined;
  const color = icon.glyphColor.length > 0 ? icon.glyphColor : PROJECT_GLYPH_COLOR[ink.light ? 'light' : 'dark'];
  const fallback =
    Glyph === undefined ? <LetterTile title={title} size={size} /> : <Glyph size={size} color={color} strokeWidth={1.8} />;
  return <ProjectPicture uri={imageUri} size={size} fallback={fallback} />;
}

/** The picture of a project's icon, attached or found in its repository; "" when it has none (yet). */
export function useProjectPictureUri(icon: GhostexProjectIcon | undefined): string {
  const discoveredUri = useDiscoveredIconUri(icon ?? { discoveredIconDataUrl: '', discoveredIconRef: '' });
  return icon !== undefined && icon.imageDataUrl.length > 0 ? icon.imageDataUrl : discoveredUri;
}

/** A project's picture, SVG ones too, or `fallback` while there is none or it does not load. */
export function ProjectPicture({ uri, size, fallback }: { uri: string; size: number; fallback: ReactElement }) {
  const [failedUri, setFailedUri] = useState('');
  const svgXml = useMemo(() => svgXmlFromDataUrl(uri), [uri]);
  if (uri.length === 0 || failedUri === uri) return fallback;
  if (svgXml !== null) {
    return (
      <View style={{ width: size, height: size, borderRadius: ds(3), overflow: 'hidden' }}>
        <SvgXml xml={svgXml} width={size} height={size} onError={() => setFailedUri(uri)} />
      </View>
    );
  }
  return (
    <Image
      accessibilityIgnoresInvertColors
      source={{ uri }}
      style={{ width: size, height: size, borderRadius: ds(3) }}
      resizeMode="contain"
      onError={() => setFailedUri(uri)}
    />
  );
}

/** Section label color: fg at 52%. */
const SECTION_LABEL_COLOR = 'rgba(200,205,213,0.52)';

// ---------------------------------------------------------------------------
// Collapsed header status, drawn as the desktop sidebar draws it
// (ProjectStatusCounts, CollectionStatusCounts; SectionStatusDots lives in SectionKindLabelRow.tsx).
// ---------------------------------------------------------------------------

export type HeaderStatusCounts = {
  workingCount: number;
  attentionCount: number;
  questionCount: number;
  /** Sessions waiting for approval: the red count (project_status.rs). */
  approvalCount: number;
  backgroundWorkCount: number;
  awakeCount: number;
};

/**
 * apps/desktop/src/app/native_sidebar/project_status.rs `project_status`, collapsed branch: the
 * overlapping status dots of a folded coordinator (`StatusDotStack`, status.rs
 * `folded_status_indicator`), with no counts. Machine, project, user-made group and Quick headers and
 * the section labels all draw it; nothing at all while no session has a dot. `active` is a header
 * holding the open session: its selected fill is then what the dots' 1dp ring matches.
 *
 * CDXC:SessionStatus 2026-12-03 DECISION:
 * User, of a collapsed project header's "dot 1 dot 1 dot 1": "pls make the dots on the right here look
 * like they do here [a coordinator row]. no need to show numbers etc", then (Q5953) "Yes, match the
 * phone". A collapsed header draws the coordinator's overlapping stack, as the desktop does since
 * Ghostex#1104: the same 8dp dots overlapping by half, the 1dp ring in the surface behind them, the
 * most urgent in front (`statusStackColors`), blue hidden while something works and grey only while
 * nothing works. The awake count with no dot is gone with the numbers. This supersedes the 2026-09-25
 * dot-and-number badges of the decision below for these headers; collection headers keep their
 * coloured numbers (collections.rs).
 *
 * CDXC:SessionStatus 2026-09-25 DECISION:
 * User: "Please make the indicators for sessions status in the RN session list match gpui one exactly". A collapsed header shows the desktop header's status in its order and sizes: project, user-made group and Quick headers use project_status.rs (a 6dp dot and the number in the sidebar text color: orange working, blue attention, pink question, grey background work when nothing works, then a dotless awake count when nothing works or waits); collection headers use collections.rs (the numbers alone, in those colors); in-project section headings use sections.rs (8dp dots: orange, blue, grey, pink question, a hollow ring when the selected session is inside, then the section's count at the right edge). The orange is the desktop's one working color. This supersedes the phone's haloed #F8AD07 and #95D7F6 count pills and the named group's "(count)".
 */
export function ProjectStatusCounts({
  workingCount,
  attentionCount,
  questionCount,
  approvalCount,
  backgroundWorkCount,
  active = false,
}: HeaderStatusCounts & { active?: boolean }) {
  const appearance = useAppearance();
  const ink = useSidebarInk();
  if (
    workingCount === 0 &&
    attentionCount === 0 &&
    questionCount === 0 &&
    approvalCount === 0 &&
    backgroundWorkCount === 0
  ) {
    return null;
  }
  // The surface the rows sit on (SessionsScreen.tsx `neutralExpandedGroupSurface`), or the selected
  // fill over it, as a session row's own stacks take it (SessionRow.tsx `activeBackground`).
  const surface = expandedGroupBackground(appearance.background);
  return (
    <View style={statusStyles.projectCluster}>
      <StatusDotStack
        workingCount={workingCount}
        attentionCount={attentionCount}
        questionCount={questionCount}
        approvalCount={approvalCount}
        backgroundWorkCount={backgroundWorkCount}
        ringColor={active ? selectedFill(surface, ink) : surface}
      />
    </View>
  );
}

/** apps/desktop/src/app/native_sidebar/collections.rs: a collapsed collection's colored numbers. */
function CollectionStatusCounts({
  workingCount,
  attentionCount,
  questionCount,
  approvalCount,
  backgroundWorkCount,
  awakeCount,
}: HeaderStatusCounts) {
  const ink = useSidebarInk();
  const counts: { key: string; count: number; color: string }[] = [];
  if (workingCount > 0) counts.push({ key: 'working', count: workingCount, color: SidebarPalette.ROW_WORKING });
  if (attentionCount > 0) {
    counts.push({ key: 'attention', count: attentionCount, color: SidebarPalette.ROW_ATTENTION });
  }
  if (questionCount > 0) counts.push({ key: 'question', count: questionCount, color: SidebarPalette.ROW_QUESTION });
  if (approvalCount > 0) counts.push({ key: 'approval', count: approvalCount, color: SidebarPalette.ROW_APPROVAL });
  if (workingCount === 0 && backgroundWorkCount > 0) {
    counts.push({ key: 'background', count: backgroundWorkCount, color: SidebarPalette.ROW_BACKGROUND_WORK });
  }
  if (workingCount === 0 && attentionCount === 0 && questionCount === 0 && approvalCount === 0 && awakeCount > 0) {
    counts.push({ key: 'awake', count: awakeCount, color: ink.text });
  }
  if (counts.length === 0) return null;
  return (
    <View style={statusStyles.collectionCluster}>
      {counts.map((entry) => (
        <Text key={entry.key} style={[statusStyles.count, { color: entry.color }]}>
          {entry.count}
        </Text>
      ))}
    </View>
  );
}

const statusStyles = StyleSheet.create({
  /* status.rs `folded_status_indicator`: the status dot's 19x16 slot, grown to fit a longer stack. */
  projectCluster: {
    minWidth: ds(19),
    height: ds(16),
    alignItems: 'center',
    justifyContent: 'center',
    marginStart: 'auto',
  },
  collectionCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ds(5),
  },
  count: {
    fontSize: ds(10),
    fontWeight: '300',
    fontVariant: ['tabular-nums'],
    lineHeight: ds(12),
  },
});

// ---------------------------------------------------------------------------
// Header buttons (desktop project_header.rs actions, times DRAWER_SCALE): 22×22
// faces 2px apart with 4px corners and 14px muted glyphs, no fill at rest; the
// desktop's hover fill (#808080 at 12%) is the phone's pressed state. The agent
// split is 24 + 17 with the chevron pulled 2px left so the halves touch. Each
// touch area is the header's full 44pt height but only as wide as its button.
// ---------------------------------------------------------------------------

type FaceShape = 'whole' | 'start' | 'end';

function faceRadius(shape: FaceShape) {
  return shape === 'start' ? buttonStyles.faceStart : shape === 'end' ? buttonStyles.faceEnd : buttonStyles.faceWhole;
}

function HeaderButton({
  accessibilityLabel,
  onPress,
  onAnchorPress,
  width = ds(22),
  shape = 'whole',
  children,
}: {
  accessibilityLabel: string;
  onPress?: () => void;
  /** When set, the press measures the button and reports its window frame. */
  onAnchorPress?: (anchor: MenuAnchor) => void;
  width?: number;
  shape?: FaceShape;
  children: ReactNode;
}) {
  const ref = useRef<ViewInstance | null>(null);
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[buttonStyles.touch, { width }, shape === 'end' ? buttonStyles.touchEnd : null]}
      onPress={() => {
        if (onAnchorPress !== undefined) measurePress(ref, onAnchorPress);
        else onPress?.();
      }}
    >
      {({ pressed }) => (
        <View style={[buttonStyles.face, faceRadius(shape), pressed ? buttonStyles.facePressed : null]}>
          {children}
        </View>
      )}
    </Pressable>
  );
}

function AgentSplitButton({
  primaryAgent,
  onLaunchPrimary,
  onOpenMenu,
}: {
  primaryAgent: GhostexAgentLauncher | null;
  onLaunchPrimary: () => void;
  onOpenMenu: (anchor: MenuAnchor) => void;
}) {
  const iconId =
    primaryAgent === null
      ? 'terminal'
      : resolveAgentArtId(primaryAgent.icon, primaryAgent.name ?? primaryAgent.agentId);
  const Icon = AGENT_ICONS[iconId] ?? AGENT_ICONS.terminal;
  const ink = useSidebarInk();
  return (
    <>
      <HeaderButton
        accessibilityLabel={
          primaryAgent !== null ? `Create ${primaryAgent.name ?? primaryAgent.agentId}` : 'Create agent'
        }
        width={ds(24)}
        shape="start"
        onPress={onLaunchPrimary}
      >
        {/* The agent's own colored logo, as gx-core `colored_agent_logo` gives the desktop's split. */}
        <Icon size={ds(14)} color={agentIconTint(iconId)} />
      </HeaderButton>
      <HeaderButton accessibilityLabel="Select agent" width={ds(17)} shape="end" onAnchorPress={onOpenMenu}>
        <ChevronDownGlyph size={ds(14)} color={ink.muted} />
      </HeaderButton>
    </>
  );
}

const buttonStyles = StyleSheet.create({
  touch: {
    height: TOUCH_ROW_HEIGHT,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  /* The chevron half reaches 2px back under the agent half so the two faces touch. */
  touchEnd: {
    marginLeft: -ds(2),
  },
  face: {
    height: ds(22),
    alignItems: 'center',
    justifyContent: 'center',
  },
  faceWhole: {
    borderRadius: ds(4),
  },
  faceStart: {
    borderTopLeftRadius: ds(4),
    borderBottomLeftRadius: ds(4),
  },
  faceEnd: {
    borderTopRightRadius: ds(4),
    borderBottomRightRadius: ds(4),
  },
  facePressed: {
    backgroundColor: 'rgba(128,128,128,0.12)',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ds(2),
    flexShrink: 0,
  },
});

// ---------------------------------------------------------------------------
// MACHINE_HEADER: muted 12dp ALL-CAPS; " …" suffix when collapsed, collapsed
// status counts, and an always-visible trailing overflow button (mobile-only
// multi-machine construct, kept from the previous drawer).
// ---------------------------------------------------------------------------

export function MachineHeaderRow({
  title,
  collapsed,
  workingCount,
  attentionCount,
  questionCount,
  approvalCount,
  backgroundWorkCount,
  awakeCount,
  onPress,
  onMenu,
}: {
  title: string;
  collapsed: boolean;
  workingCount: number;
  attentionCount: number;
  questionCount: number;
  approvalCount: number;
  backgroundWorkCount: number;
  awakeCount: number;
  onPress: () => void;
  onMenu: (anchor: MenuAnchor) => void;
}) {
  const ink = useSidebarInk();
  const rowRef = useRef<ViewInstance | null>(null);
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      style={machineHeaderStyles.row}
      onPress={onPress}
      onLongPress={() => measurePress(rowRef, onMenu)}
    >
      <Text style={[machineHeaderStyles.title, { color: ink.muted }]} numberOfLines={1}>
        {`${title.toUpperCase()}${collapsed ? ' …' : ''}`}
      </Text>
      <View style={machineHeaderStyles.trailing}>
        {collapsed ? (
          <ProjectStatusCounts
            workingCount={workingCount}
            attentionCount={attentionCount}
            questionCount={questionCount}
            approvalCount={approvalCount}
            backgroundWorkCount={backgroundWorkCount}
            awakeCount={awakeCount}
          />
        ) : null}
        <HeaderButton accessibilityLabel={`${title} options`} onAnchorPress={onMenu}>
          <MoreGlyph size={ds(14)} color={ink.muted} />
        </HeaderButton>
      </View>
    </Pressable>
  );
}

const machineHeaderStyles = StyleSheet.create({
  row: {
    paddingLeft: ds(8),
    paddingTop: ds(18),
    paddingRight: ds(8),
    paddingBottom: ds(4),
    minHeight: ds(36),
    alignItems: 'flex-end',
    flexDirection: 'row',
  },
  title: {
    color: GhostexPalette.MUTED,
    fontSize: ds(12),
    fontWeight: '300',
    letterSpacing: 0.9,
    minWidth: 0,
    flexShrink: 1,
  },
  trailing: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: ds(8),
    marginStart: 'auto',
  },
});

// ---------------------------------------------------------------------------
// SECTION_LABEL (desktop .reference-sidebar-section-row): "Projects",
// 15.5dp light label at fg 52%, filled caret that rotates when expanded.
// Long-press opens the section menu (desktop right-click).
// ---------------------------------------------------------------------------

export function SectionLabelRow({
  title,
  collapsed,
  workingCount,
  attentionCount,
  questionCount,
  approvalCount,
  backgroundWorkCount,
  awakeCount,
  first,
  onToggle,
  onMenu,
  onMoreMenu,
}: {
  title: string;
  collapsed: boolean;
  workingCount: number;
  attentionCount: number;
  questionCount: number;
  approvalCount: number;
  backgroundWorkCount: number;
  awakeCount: number;
  /** First section after the status header uses the tighter top margin. */
  first: boolean;
  /** Omitted by sections that are always open, which then draw no caret. */
  onToggle?: () => void;
  onMenu?: (anchor: MenuAnchor) => void;
  /** Trailing "⋮" button; the section's discoverable action menu. */
  onMoreMenu?: (anchor: MenuAnchor) => void;
}) {
  const ink = useSidebarInk();
  const rowRef = useRef<ViewInstance | null>(null);
  return (
    <View ref={rowRef} style={[sectionStyles.row, first ? sectionStyles.rowFirst : null]}>
      <Pressable
        accessibilityRole={onToggle === undefined ? 'header' : 'button'}
        accessibilityLabel={onToggle === undefined ? title : `${collapsed ? 'Expand' : 'Collapse'} ${title}`}
        style={sectionStyles.heading}
        onPress={onToggle}
        onLongPress={onMenu === undefined ? undefined : () => measurePress(rowRef, onMenu)}
      >
        <Text style={[sectionStyles.title, { color: ink.sectionLabel }]}>{title}</Text>
        {onToggle !== undefined ? <CaretRightGlyph size={ds(13)} color={ink.muted} rotated={!collapsed} /> : null}
      </Pressable>
      <View style={sectionStyles.trailing}>
        {collapsed ? (
          <ProjectStatusCounts
            workingCount={workingCount}
            attentionCount={attentionCount}
            questionCount={questionCount}
            approvalCount={approvalCount}
            backgroundWorkCount={backgroundWorkCount}
            awakeCount={awakeCount}
          />
        ) : null}
        <View style={sectionStyles.actions}>
          {onMoreMenu !== undefined ? (
            <HeaderButton accessibilityLabel={`${title} options`} onAnchorPress={onMoreMenu}>
              <MoreGlyph size={ds(14)} color={ink.muted} />
            </HeaderButton>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const sectionStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ds(26),
    marginTop: ds(8),
    marginBottom: ds(10),
    paddingLeft: ds(13),
    paddingRight: ds(8),
  },
  rowFirst: {
    marginTop: ds(6),
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ds(6),
    flexShrink: 1,
  },
  title: {
    color: SECTION_LABEL_COLOR,
    fontSize: ds(15.5),
    fontWeight: '300',
    lineHeight: ds(18),
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ds(2),
  },
  trailing: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: ds(8),
    marginStart: 'auto',
  },
});

// ---------------------------------------------------------------------------
// The selected card (desktop appearance.rs `session_selected` and decorations.rs
// `session_outline`): dark, a 12% white fill, a 1px white-8% hairline and a
// faint 1px highlight 5px in from each side at the top; light, #e7e7e7 with a
// black-22% hairline. A session row, and a collapsed project, group or project
// group holding the open session, carry it.
// ---------------------------------------------------------------------------

/** The selected fill over `surface`, solid so a dot's ring can match it. */
export function selectedFill(surface: string, ink: SidebarInk): string {
  return ink.light ? ink.selected : mixHexColors('#FFFFFF', surface, 12);
}

/** The hairline and top highlight drawn over a selected card; `radius` is the card's own. */
export function SelectedCardOutline({ radius = ds(ROW_RADIUS) }: { radius?: number }) {
  const styles = selectedStyles(useSidebarInk());
  return (
    <>
      <View pointerEvents="none" style={[styles.outline, { borderRadius: radius }]} />
      <View pointerEvents="none" style={styles.highlight} />
    </>
  );
}

const selectedStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    outline: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      borderWidth: 1,
      borderColor: ink.selectedOutline,
    },
    highlight: {
      position: 'absolute',
      top: 1,
      left: ds(5),
      right: ds(5),
      height: 1,
      backgroundColor: ink.selectedHighlight,
    },
  }),
);

// ---------------------------------------------------------------------------
// COLLECTION_HEADER (desktop native_sidebar/collections.rs): a full-width band
// in the project group's color at 18% (drawn by the screen with the rail), the
// light name and no chevron; closed, its numbers in their status colors.
//
// CDXC:Projects 2026-10-27 SEE-ALSO: the 2026-09-19 decision in apps/desktop/src/app/native_sidebar/collections.rs (no chevron on a project group's header); the phone follows it in the approved design docs/2026-10-21/phone-sessions-screen/sessions-like-sidebar.html.
// ---------------------------------------------------------------------------

export function CollectionHeaderRow({
  title,
  collapsed,
  containsActive,
  workingCount,
  attentionCount,
  questionCount,
  approvalCount,
  backgroundWorkCount,
  awakeCount,
  onPress,
  onMenu,
}: {
  title: string;
  collapsed: boolean;
  containsActive: boolean;
  workingCount: number;
  attentionCount: number;
  questionCount: number;
  approvalCount: number;
  backgroundWorkCount: number;
  awakeCount: number;
  onPress: () => void;
  onMenu: (anchor: MenuAnchor) => void;
}) {
  const rowRef = useRef<ViewInstance | null>(null);
  const collectionStyles = collectionInkStyles(useSidebarInk());
  const shownTitle = useWasmMaskedText(title);
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={shownTitle}
      style={({ pressed }) => [
        collectionStyles.header,
        containsActive ? collectionStyles.headerActive : null,
        pressed ? collectionStyles.headerPressed : null,
      ]}
      onPress={onPress}
      onLongPress={() => measurePress(rowRef, onMenu)}
    >
      {containsActive ? <SelectedCardOutline /> : null}
      <Text style={collectionStyles.title} numberOfLines={1}>
        {shownTitle}
      </Text>
      {collapsed ? (
        <CollectionStatusCounts
          workingCount={workingCount}
          attentionCount={attentionCount}
          questionCount={questionCount}
          approvalCount={approvalCount}
          backgroundWorkCount={backgroundWorkCount}
          awakeCount={awakeCount}
        />
      ) : null}
    </Pressable>
  );
}

const collectionInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: ds(5),
      height: TOUCH_ROW_HEIGHT,
      paddingHorizontal: ds(8),
    },
    headerActive: {
      backgroundColor: ink.selected,
      borderRadius: ds(ROW_RADIUS),
    },
    headerPressed: {
      backgroundColor: inkWash(ink, 0.04),
    },
    title: {
      flex: 1,
      minWidth: 0,
      color: ink.text,
      fontSize: ds(15.55),
      fontWeight: '300',
      lineHeight: ds(20),
    },
  }),
);

// ---------------------------------------------------------------------------
// The header box a project and a user-made session group share (desktop
// project_header.rs): 30px tall (44pt here), 5px corners, the chevron in an
// 18px slot inside the box's left edge (a tap on it is the row's tap), a 16px
// icon, a 10px gap and the light name. The box reaches 15px left of where its
// parent places rows, so its icon lines up with the rows' agent icons.
// ---------------------------------------------------------------------------

/** How far a header box reaches left of its block (desktop `PROJECT_HEADER_CHEVRON_INSET`). */
export const HEADER_CHEVRON_INSET = ds(15);

function SidebarHeaderBox({
  title,
  leading,
  collapsed,
  containsActive,
  onToggle,
  onMenu,
  children,
}: {
  title: string;
  /** Undefined takes no room, so the name starts right after the chevron; null keeps the icon's room empty. */
  leading: ReactNode | undefined;
  collapsed: boolean;
  containsActive: boolean;
  onToggle: () => void;
  onMenu: (anchor: MenuAnchor) => void;
  /** What sits after the name: closed, the counts; open, the buttons. */
  children: ReactNode;
}) {
  const rowRef = useRef<ViewInstance | null>(null);
  const ink = useSidebarInk();
  const headerBoxStyles = headerBoxInkStyles(ink);
  const shownTitle = useWasmMaskedText(title);
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityState={{ expanded: !collapsed }}
      accessibilityLabel={shownTitle}
      style={({ pressed }) => [
        headerBoxStyles.row,
        containsActive ? headerBoxStyles.rowActive : null,
        pressed && !containsActive ? headerBoxStyles.rowPressed : null,
      ]}
      onPress={onToggle}
      onLongPress={() => measurePress(rowRef, onMenu)}
    >
      {containsActive ? <SelectedCardOutline /> : null}
      <View pointerEvents="none" style={headerBoxStyles.chevron}>
        <ChevronRightGlyph size={ds(16)} color={ink.muted} rotated={!collapsed} />
      </View>
      {leading === undefined ? null : <View style={headerBoxStyles.icon}>{leading}</View>}
      <Text style={headerBoxStyles.title} numberOfLines={1}>
        {shownTitle}
      </Text>
      {children}
    </Pressable>
  );
}

const headerBoxInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      height: TOUCH_ROW_HEIGHT,
      marginLeft: -HEADER_CHEVRON_INSET,
      marginRight: ds(3),
      paddingLeft: ds(5 + 18),
      paddingRight: ds(6),
      gap: ds(10),
      borderRadius: ds(ROW_RADIUS),
    },
    rowActive: {
      backgroundColor: ink.selected,
    },
    rowPressed: {
      backgroundColor: inkWash(ink, 0.06),
    },
    chevron: {
      position: 'absolute',
      left: 0,
      top: (TOUCH_ROW_HEIGHT - ds(16)) / 2,
    },
    icon: {
      width: ds(16),
      height: ds(16),
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      flex: 1,
      minWidth: 0,
      color: ink.text,
      fontSize: ds(15.55),
      fontWeight: '300',
      lineHeight: ds(20),
    },
  }),
);

// ---------------------------------------------------------------------------
// PROJECT_HEADER (desktop native_sidebar/project_header.rs, gx-core
// sidebar_menu/header.rs). A phone can't hover, so an open project always
// shows the buttons the desktop shows on hover, in its order: ⋯ menu, New
// terminal, and the agent split (last-used agent plus its picker). A closed
// project shows only its counts, as the desktop does at rest; a long press
// opens the menu either way.
//
// CDXC:Sessions 2026-10-08 DECISION:
// User: "move almost all of the buttons that appear next to an expanded project into the 3 dots menu; just keep the agent picker one and the new agent one."
// CDXC:Sessions 2026-10-20 DECISION:
// User: "add to the left of the 'select agent' combined button a button to start a terminal in that project ... i want it back at top level for each project header", and the phone follows the desktop (confirmed Q356). New Terminal is a header button again, before the agent split; Create Terminal stays in the menu. This supersedes the 2026-10-08 decision for that one button.
// CDXC:Sessions 2026-10-27 DECISION:
// User approved the phone Sessions screen "drawn like the desktop sidebar" (design A, docs/2026-10-21/phone-sessions-screen/sessions-like-sidebar.html): the project name is light like a row, the header buttons have no fill or border at rest, and the ⋯ button shows only while the project is open, since a closed project shows its counts there.
// ---------------------------------------------------------------------------

export function ProjectHeaderRow({
  title,
  icon,
  collapsed,
  containsActive,
  workingCount,
  attentionCount,
  questionCount,
  approvalCount,
  backgroundWorkCount,
  awakeCount,
  primaryAgent,
  onToggle,
  onLaunchPrimary,
  onCreateTerminal,
  onOpenAgentMenu,
  onMenu,
  home,
  noProject = false,
  folderProblem,
  onFolderMark,
  foldersChip,
  hideIcon = false,
}: {
  title: string;
  /** The folder count chip of a project with extra folders (./ProjectFolders.tsx), right after the name. */
  foldersChip?: ReactNode;
  /** In a Space whose tile shows its first project's icon: no icon on any header, so the names line up. */
  hideIcon?: boolean;
  /**
   * The project's folder is missing: the slashed computer after its name, amber (grey while its drive is away), whose
   * tap opens the project's sheet (CDXC:Projects 2026-11-20 in contract/folderProblem.ts).
   */
  folderProblem?: FolderProblemView;
  onFolderMark?: () => void;
  /** Project identity, ranked by ProjectIcon like the desktop header does. */
  icon: GhostexProjectIcon;
  collapsed: boolean;
  /** Collapsed with the open session inside. */
  containsActive: boolean;
  workingCount: number;
  attentionCount: number;
  questionCount: number;
  approvalCount: number;
  backgroundWorkCount: number;
  awakeCount: number;
  primaryAgent: GhostexAgentLauncher | null;
  onToggle: () => void;
  onLaunchPrimary: () => void;
  onCreateTerminal: () => void;
  onOpenAgentMenu: (anchor: MenuAnchor) => void;
  onMenu: (anchor: MenuAnchor) => void;
  /**
   * The home project's header is Main Hub (CDXC:Chief 2026-11-08 in contract/chief.ts): the flower and "Main Hub"; a tap
   * folds it like any project, and a long press opens Main Hub's menu (what it is, then the project's options). Chief of
   * Staff is a row pinned first under it.
   *
   * CDXC:Chief 2026-11-27 DECISION:
   * User (Q5299): the Ghostex AI header keeps only what belongs to Ghostex AI: no New terminal button and no agent
   * split (New chat, Terminal, Coordinator); its ⋯ opens the same menu as the long press.
   */
  home?: { onMenu: () => void };
  /**
   * The No project project: the message icon (desktop project_header.rs) and no New terminal button, since its header
   * offers only New Chat (gx-core sidebar_menu/header.rs).
   */
  noProject?: boolean;
}) {
  const ink = useSidebarInk();
  const lightTheme = useAppearance().light;
  const shownTitle = useWasmMaskedText(home !== undefined ? HOME_LABEL : title);
  // Settings › Experience's Sessions list (src/settings/experience.ts): Chill draws no project icons.
  const showProjectIcons = useSettingsStore((state) => state.settings.sessionsShowProjectIcons);
  return (
    <SidebarHeaderBox
      title={home !== undefined ? HOME_LABEL : title}
      leading={
        hideIcon ? undefined : home !== undefined ? (
          <FlowerGlyph size={ds(16)} color={ink.muted} />
        ) : noProject ? (
          <MessageGlyph size={ds(16)} color={ink.muted} />
        ) : showProjectIcons ? (
          <ProjectIcon icon={icon} title={shownTitle} />
        ) : undefined
      }
      collapsed={collapsed}
      containsActive={containsActive}
      onToggle={onToggle}
      onMenu={home !== undefined ? () => home.onMenu() : onMenu}
    >
      {home === undefined && !noProject ? foldersChip : null}
      {folderProblem !== undefined && home === undefined ? (
        <HeaderButton
          accessibilityLabel={
            folderProblem.quiet ? `${shownTitle}: drive not connected` : `${shownTitle}: folder missing, fix it`
          }
          onPress={onFolderMark}
        >
          <LaptopOffGlyph size={ds(14)} color={folderProblem.quiet ? ink.muted : folderMarkAmber(lightTheme)} />
        </HeaderButton>
      ) : null}
      {collapsed ? (
        <ProjectStatusCounts
          workingCount={workingCount}
          attentionCount={attentionCount}
          questionCount={questionCount}
          approvalCount={approvalCount}
          backgroundWorkCount={backgroundWorkCount}
          awakeCount={awakeCount}
          active={containsActive}
        />
      ) : (
        <View style={buttonStyles.actions}>
          <HeaderButton
            accessibilityLabel={`${shownTitle} options`}
            onAnchorPress={home !== undefined ? () => home.onMenu() : onMenu}
          >
            <MoreGlyph size={ds(14)} color={ink.muted} />
          </HeaderButton>
          {noProject || home !== undefined ? null : (
            <HeaderButton accessibilityLabel={`New terminal in ${shownTitle}`} onPress={onCreateTerminal}>
              <TerminalGlyph size={ds(14)} color={ink.muted} />
            </HeaderButton>
          )}
          {primaryAgent !== null && home === undefined ? (
            <AgentSplitButton
              primaryAgent={primaryAgent}
              onLaunchPrimary={onLaunchPrimary}
              onOpenMenu={onOpenAgentMenu}
            />
          ) : null}
        </View>
      )}
    </SidebarHeaderBox>
  );
}

/** The missing folder mark's amber, kept apart from the soft red of an offline computer (desktop folder_mark.rs). */
function folderMarkAmber(light: boolean): string {
  return light ? '#b8650a' : '#e8a33d';
}

/**
 * The icons of a project's computers, shown in the header of the project's ⋯ menu where "Project" stood.
 *
 * CDXC:ProjectHeader 2026-11-26: The user asked to take the computer icons off the phone's project header row so the
 * name gets the room, and to show them only inside the project's ⋯ menu; session rows keep their own computer icon.
 */
export function ProjectMachineIcons({ machineIds }: { machineIds: readonly string[] }) {
  const ink = useSidebarInk();
  const drawings = useComputerIconsStore(
    useShallow((state) =>
      machineIds.map((machineId) => {
        const facts = state.facts[machineId];
        return facts === undefined ? null : computerIconDrawing(facts);
      }),
    ),
  );
  if (drawings.every((drawing) => drawing === null)) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: ds(3), marginRight: ds(4) }}>
      {drawings.map((drawing, index) =>
        drawing === null ? null : (
          <ComputerIconGlyph key={machineIds[index]} drawing={drawing} size={ds(12)} color={ink.muted} />
        ),
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// PROJECT_EMPTY: an open project with no sessions (desktop native_sidebar/rows.rs):
// a "New Session" row in the session-row geometry whose tap starts the project's remembered agent.
// ---------------------------------------------------------------------------

export function ProjectEmptyRow({ text, onPress }: { text: string; onPress?: () => void }) {
  const emptyStyles = emptyInkStyles(useSidebarInk());
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [emptyStyles.row, pressed ? emptyStyles.rowPressed : null]}
      onPress={onPress}
    >
      <Text style={emptyStyles.text} numberOfLines={1}>
        {text}
      </Text>
    </Pressable>
  );
}

const emptyInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    row: {
      height: TOUCH_ROW_HEIGHT,
      justifyContent: 'center',
      paddingLeft: ds(26),
      borderRadius: ds(ROW_RADIUS),
    },
    rowPressed: {
      backgroundColor: 'rgba(128,128,128,0.12)',
    },
    text: {
      color: ink.text,
      fontSize: ds(15.55),
      fontWeight: '300',
      lineHeight: ds(20),
    },
  }),
);

// ---------------------------------------------------------------------------
// GROUP_HEADER: a user-made session group, drawn with the project header box
// (desktop project_header.rs for a group with an owner): a folder in the icon
// slot, the light name, closed its counts, open its ⋯ menu and a "+" that opens
// a terminal in the group (gx-core header.rs "Create a Terminal").
//
// CDXC:Icons 2026-10-27 SEE-ALSO: the 2026-10-24 decision in apps/desktop/src/app/native_sidebar/project_header.rs ("Keep the folder" for a session group's header); the phone draws the same folder.
// ---------------------------------------------------------------------------

export function GroupHeaderRow({
  title,
  collapsed,
  containsActive,
  status,
  onPress,
  onMenu,
  onCreateTerminal,
}: {
  title: string;
  collapsed: boolean;
  containsActive: boolean;
  status: HeaderStatusCounts;
  onPress: () => void;
  onMenu: (anchor: MenuAnchor) => void;
  onCreateTerminal?: () => void;
}) {
  const ink = useSidebarInk();
  const shownTitle = useWasmMaskedText(title);
  return (
    <SidebarHeaderBox
      title={title}
      leading={<FolderGlyph size={ds(16)} color={ink.muted} />}
      collapsed={collapsed}
      containsActive={containsActive}
      onToggle={onPress}
      onMenu={onMenu}
    >
      {collapsed ? (
        <ProjectStatusCounts
          workingCount={status.workingCount}
          attentionCount={status.attentionCount}
          questionCount={status.questionCount}
          approvalCount={status.approvalCount}
          backgroundWorkCount={status.backgroundWorkCount}
          awakeCount={status.awakeCount}
          active={containsActive}
        />
      ) : (
        <View style={buttonStyles.actions}>
          <HeaderButton accessibilityLabel={`${shownTitle} options`} onAnchorPress={onMenu}>
            <MoreGlyph size={ds(14)} color={ink.muted} />
          </HeaderButton>
          {onCreateTerminal !== undefined ? (
            <HeaderButton accessibilityLabel={`New terminal in ${shownTitle}`} onPress={onCreateTerminal}>
              <PlusGlyph size={ds(14)} color={ink.muted} />
            </HeaderButton>
          ) : null}
        </View>
      )}
    </SidebarHeaderBox>
  );
}

// ---------------------------------------------------------------------------
// A quiet session-styled text row (a coordinator's "N older threads"): 15.5dp
// light title at 0.8 opacity, same 34dp geometry, no chevron.
// ---------------------------------------------------------------------------

/**
 * The pieces of the tree lines that run past a row (coordinatorTree.ts `RowNesting.passingLines`, one
 * bit per level), each straight down beside the row `height` tall; desktop
 * `native_sidebar/threads.rs` `passing_lines`. `levelLeft` places a level's line in the row.
 *
 * CDXC:Coordinators 2026-10-25 WHY: the row a line starts from can be far above the rows it passes, so
 * each row draws its own piece of every line passing it; a piece starts 1dp up inside the row above,
 * which draws the same line there, so two pieces meet without the seam rows drawn apart showed.
 */
export function PassingThreadLines({
  lines,
  levelLeft,
  height,
}: {
  lines: number;
  levelLeft: (level: number) => number;
  height: number;
}) {
  const passingStyles = passingInkStyles(useSidebarInk());
  if (lines === 0) return null;
  const pieces: ReactNode[] = [];
  for (let level = 1; 1 << level <= lines; level += 1) {
    if ((lines & (1 << level)) === 0) continue;
    pieces.push(
      <View
        key={level}
        pointerEvents="none"
        style={[passingStyles.piece, { left: levelLeft(level), height: height + ds(1) }]}
      />,
    );
  }
  return <>{pieces}</>;
}

const passingInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    piece: {
      position: 'absolute',
      top: -ds(1),
      width: ds(1),
      backgroundColor: ink.threadLine,
    },
  }),
);

export function SessionListToggleRow({
  label,
  threadDepth,
  passingLines = 0,
  onPress,
}: {
  label: string;
  /**
   * A coordinator's "N older threads" row: the tree level its title lines up with (the thread
   * rows' THREAD_INDENT in SessionRow.tsx), drawn smaller and quieter than "Show N more".
   */
  threadDepth?: number;
  /** On a coordinator's "N older threads" row: the tree lines that run past it. */
  passingLines?: number;
  onPress: () => void;
}) {
  const thread = threadDepth !== undefined;
  const toggleStyles = toggleInkStyles(useSidebarInk());
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [
        toggleStyles.row,
        toggleStyles.rowCard,
        threadDepth !== undefined ? [toggleStyles.rowThread, { paddingLeft: ds(26) + ds(threadDepth * 16) }] : null,
        pressed ? toggleStyles.rowPressed : null,
      ]}
      onPress={onPress}
    >
      {/* Where a thread row in a card places its line (SessionRow.tsx `ThreadConnector`), term by term. */}
      <PassingThreadLines
        lines={passingLines}
        levelLeft={(level) => ds(5) + ds(level * 16) - ds(16) + ds(7)}
        height={ds(26)}
      />
      <Text style={[toggleStyles.label, thread ? toggleStyles.labelThread : null]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const toggleInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    row: {
      height: ds(34),
      justifyContent: 'center',
      opacity: 0.8,
      borderRadius: ds(ROW_RADIUS),
    },
    rowCard: {
      paddingLeft: ds(26),
    },
    // The row text at 6%.
    rowPressed: {
      backgroundColor: ink.light ? 'rgba(38,38,38,0.06)' : 'rgba(200,205,213,0.06)',
    },
    rowThread: {
      height: ds(26),
    },
    label: {
      color: ink.text,
      fontSize: ds(15.5),
      fontWeight: '300',
      lineHeight: ds(20),
    },
    labelThread: {
      fontSize: ds(13),
      lineHeight: ds(17),
    },
  }),
);
