/**
 * The bar on top of a new chat's message box (`worktree_tray.rs` on desktop), from the document's
 * `worktreeTray` key: the project, where the chat starts and its branch at the left, the computer at
 * the right end. gx-chat-core decides when it shows, what it offers and what is picked, and builds the
 * where and detail parts with their menus; `trayLayout.ts` decides how wide each part is; this measures
 * the parts, draws them and opens their menus in the composer's menu sheet. A part cut short or down to
 * its icon shows its full words on a long press. The Cloud Box boot card is `BoxPicker.tsx`.
 *
 * CDXC:Worktrees 2026-12-26 DECISION: User picked "B. Full bar, computer on the right" (Q2955) for the
 * bar of a new chat on every app: a small arrow on each part, no border of its own (a pressed wash shows
 * the press), a computer left alone reads "Starts on m7-arch", and on a narrow bar the computer, then the
 * folder, go down to their icons. It replaces the › line of 2026-11-04 (Q1227) and its two rows.
 */

import { useWasmMaskedTexts } from '../../../broadcast/wasmMask';
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';

import type { WorktreeTray as Tray } from '../../rust/document';
import { CloudBoxCardView } from './BoxPicker';
import { Glyph, type GlyphName } from './icons';
import { menuRows, type MenuRow, type MenuSearch } from './MenuSheet';
import { fitBar, type BarPart } from './trayLayout';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { GhostexUiScale } from '../../../theme/palette';

const STAR = '#f5b301';
/** A part's inset at each side, its icon and the gap after it, its arrow, the least a cut part keeps of its words. */
const PART_PADDING = 6;
const ICON = 13;
const GAP = 5;
const ARROW = 11;
const MIN_WORDS = 36;
/** How long a long press shows a part's full words. */
const PEEK_MS = 2500;
/** What a computer that is all the bar has to say reads. */
const ALONE = 'Starts on';

type Part = {
  id: string;
  glyph: GlyphName;
  star: boolean;
  prefix: string | null;
  label: string;
  muted: boolean;
  /** The part's full words, for a long press and the screen reader. */
  full: string;
  onPress: (() => void) | null;
};

/** The search the detail part's list gets: branches and worktrees can run long. */
function detailSearch(detail: NonNullable<Tray['detail']>): MenuSearch | null {
  switch (detail.kind) {
    case 'folderBranch':
      return { placeholder: 'Search branches', create: detail.create ?? null };
    case 'baseBranch':
      return { placeholder: 'Search branches' };
    case 'worktree':
      return { placeholder: 'Search worktrees' };
    default:
      return null;
  }
}

function glyphName(name: string | undefined, fallback: GlyphName): GlyphName {
  const known: GlyphName[] = ['folder-open', 'git-fork', 'stack', 'cloud', 'star-filled', 'git-branch', 'folder', 'folders'];
  return known.find((glyph) => glyph === name) ?? fallback;
}

export function WorktreeTray({
  tray,
  openRows,
  runCommand,
  retry,
  projectLabel,
  openProjects,
  machineLabel,
  machineShortName,
  openMachines,
  noProject = false,
}: {
  tray: Tray;
  /** Opens the composer's menu sheet with these rows, and a search over them. */
  openRows: (title: string, rows: MenuRow[], search?: MenuSearch | null) => void;
  /** Runs a core command (the folder switch prompt's buttons). */
  runCommand: (command: MenuRow) => void;
  /** Sends the box's text again (Try again after a failure). */
  retry: () => void;
  /** The project part's words, or null while the tray can't offer one. */
  projectLabel: string | null;
  /** Opens the project list. */
  openProjects: () => void;
  /** The computer part's words, or null while there is one computer to run on. */
  machineLabel: string | null;
  /** What the bar calls that computer: its short name. */
  machineShortName: string;
  /** Opens the machines that have the project. */
  openMachines: () => void;
  /** No project pill is toggled on: hides project/where/detail, leaving only the computer picker. */
  noProject?: boolean;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const status = tray.status;
  const busy = tray.busy;
  const [available, setAvailable] = useState(0);
  const [sizes, setSizes] = useState<Record<string, { part: number; words: number }>>({});
  const [peek, setPeek] = useState<string | null>(null);
  useEffect(() => {
    if (peek === null) return;
    const timer = setTimeout(() => setPeek(null), PEEK_MS);
    return () => clearTimeout(timer);
  }, [peek]);

  // From left to right, the computer last.
  const parts: Part[] = [];
  if (!noProject && projectLabel !== null) {
    parts.push({
      id: 'project',
      glyph: 'folder',
      star: false,
      prefix: null,
      label: projectLabel,
      muted: false,
      full: `Project: ${projectLabel}`,
      onPress: openProjects,
    });
  }
  const where = noProject ? null : tray.where;
  if (where) {
    parts.push({
      id: 'where',
      glyph: glyphName(where.glyph, 'folder-open'),
      star: false,
      prefix: null,
      label: where.label,
      muted: false,
      full: `Where it runs: ${where.label}`,
      onPress: () => openRows('Where it runs', menuRows(where.menu)),
    });
  }
  const detail = noProject ? null : tray.detail;
  if (detail) {
    const menu = detail.menu;
    parts.push({
      id: 'detail',
      glyph: glyphName(detail.glyph, 'git-branch'),
      star: detail.star === true,
      prefix: detail.prefix ?? null,
      label: detail.label,
      muted: menu === null || detail.placeholder === true,
      full: detail.tooltip ?? detail.label,
      onPress:
        menu === null ? null : () => openRows(detail.menuTitle ?? detail.label, menuRows(menu), detailSearch(detail)),
    });
  }
  // CDXC:Worktrees 2026-11-27 DECISION: User picked "The phone gets the same" (Q5270): a new
  // worktree in a project that spans several repos shows the repos part after the base branch,
  // "2 of 3 repos", whose menu picks the repos the worktree session gets.
  const repos = noProject ? null : tray.repos;
  if (repos) {
    parts.push({
      id: 'repos',
      glyph: glyphName(repos.glyph, 'folders'),
      star: false,
      prefix: null,
      label: repos.label,
      muted: false,
      full: repos.tooltip ?? repos.label,
      onPress: () => openRows(repos.menuTitle ?? 'Repos', menuRows(repos.menu)),
    });
  }
  if (machineLabel !== null && (noProject || projectLabel !== null)) {
    parts.push({
      id: 'machine',
      glyph: 'device-desktop',
      star: false,
      prefix: parts.length === 0 ? ALONE : null,
      label: machineShortName,
      muted: false,
      full: `Computer: ${machineLabel}`,
      onPress: openMachines,
    });
  }
  // Project, worktree and branch names come from the phone's lists, not the masked chat document: masked in Broadcast
  // mode, in the drawn parts and in the measured ones alike.
  const masked = useWasmMaskedTexts([...parts.flatMap((part) => [part.label, part.full]), peek ?? '']);
  const keyOf = (part: Part): string => `${part.id}\u0000${part.prefix ?? ''}\u0000${part.label}`;
  const measuredAll = parts.every((part) => (sizes[keyOf(part)]?.part ?? 0) > 0);
  const partSizes = parts.map((part): BarPart => {
    const size = sizes[keyOf(part)] ?? { part: 0, words: 0 };
    const chrome = size.part - size.words;
    return { natural: size.part, min: chrome + Math.min(size.words, MIN_WORDS), iconOnly: chrome - GAP };
  });
  // The computer says the least by its name, then the folder.
  const iconsFirst = ['machine', 'where'].map((id) => parts.findIndex((part) => part.id === id)).filter((at) => at >= 0);
  const widths = fitBar(partSizes, iconsFirst, measuredAll ? available : 0);
  const note = (key: string, field: 'part' | 'words', width: number): void =>
    setSizes((before) => {
      const current = before[key] ?? { part: 0, words: 0 };
      const rounded = Math.ceil(width);
      return current[field] === rounded ? before : { ...before, [key]: { ...current, [field]: rounded } };
    });

  const glyph = (part: Part): ReactElement => (
    <Glyph name={part.glyph} size={ICON} color={part.star ? STAR : P.muted} />
  );
  /** "Starts on" comes before the computer's icon, "from" after the branch's. */
  const lead = (part: Part): ReactElement => (
    <>
      {part.id === 'machine' ? null : glyph(part)}
      {part.prefix !== null ? <Text style={styles.prefix}>{part.prefix}</Text> : null}
      {part.id === 'machine' ? glyph(part) : null}
    </>
  );
  const arrow = (part: Part): ReactElement | null =>
    part.onPress === null ? null : <Glyph name="chevron-down" size={ARROW} color={P.muted} />;
  const drawPart = (part: Part, index: number): ReactElement => {
    const { natural, min } = partSizes[index]!;
    const width = widths[index]!;
    const cut = measuredAll && width + 0.5 < natural;
    return (
      <Pressable
        key={part.id}
        accessibilityRole="button"
        accessibilityLabel={masked(part.full)}
        accessibilityState={{ disabled: busy || part.onPress === null }}
        disabled={busy}
        onPress={part.onPress ?? (() => setPeek(part.full))}
        onLongPress={() => setPeek(part.full)}
        style={({ pressed }) => [styles.part, cut ? { width } : null, pressed ? styles.pressed : null]}
      >
        {lead(part)}
        {cut && width < min ? null : (
          <Text style={[styles.label, part.muted ? styles.labelMuted : null]} numberOfLines={1} ellipsizeMode="tail">
            {masked(part.label)}
          </Text>
        )}
        {arrow(part)}
      </Pressable>
    );
  };
  const drawn = parts.map(drawPart);
  const right = parts.length > 1 && parts[parts.length - 1]!.id === 'machine' ? drawn.pop() : null;
  const bar =
    parts.length === 0 ? null : (
      <View style={[styles.row, styles.ends]}>
        <View style={styles.row}>{drawn}</View>
        {right}
      </View>
    );

  const hasStatusLine = status?.state === 'creating' || status?.state === 'opened' || status?.state === 'failed';
  const hasCloudCard = status !== null && status.state !== 'failed' && Boolean(status.card);
  if (bar === null && peek === null && !hasStatusLine && !tray.folderPrompt && !hasCloudCard) {
    return null;
  }

  return (
    <View style={styles.tray}>
      <View
        accessibilityLabel="Where this chat runs"
        style={[styles.content, busy ? styles.busy : null]}
        onLayout={(event: LayoutChangeEvent) => setAvailable(Math.floor(event.nativeEvent.layout.width))}
      >
        {bar}
        {/* Each part measured whole, off screen, for the layout. */}
        <View style={styles.measure} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {parts.map((part) => (
            <View
              key={keyOf(part)}
              style={styles.part}
              onLayout={(event: LayoutChangeEvent) => note(keyOf(part), 'part', event.nativeEvent.layout.width)}
            >
              {lead(part)}
              <Text
                style={styles.label}
                numberOfLines={1}
                onLayout={(event: LayoutChangeEvent) => note(keyOf(part), 'words', event.nativeEvent.layout.width)}
              >
                {masked(part.label)}
              </Text>
              {arrow(part)}
            </View>
          ))}
        </View>
      </View>
      {peek !== null ? (
        <Text style={styles.peek} numberOfLines={3}>
          {masked(peek)}
        </Text>
      ) : null}
      {status?.state === 'creating' || status?.state === 'opened' ? (
        <View style={styles.status}>
          <Glyph name="loader" size={13} color={P.muted} />
          <Text style={styles.statusText} numberOfLines={1}>
            {status.label}
          </Text>
        </View>
      ) : null}
      {status?.state === 'failed' ? (
        <View style={styles.status}>
          <Glyph name="alert-triangle" size={13} color={P.error} />
          <Text style={[styles.statusText, { color: P.error }]} numberOfLines={2}>
            {status.message}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            onPress={retry}
            style={({ pressed }) => [styles.part, pressed ? styles.pressed : null]}
          >
            <Text style={styles.label}>Try again</Text>
          </Pressable>
        </View>
      ) : null}
      {tray.folderPrompt ? (
        <View style={styles.prompt}>
          <View style={styles.promptLine}>
            <Glyph
              name={tray.folderPrompt.tone === 'busy' ? 'loader' : tray.folderPrompt.tone === 'done' ? 'check' : 'alert-triangle'}
              size={13}
              color={tray.folderPrompt.tone === 'error' ? P.error : P.muted}
            />
            <Text style={[styles.statusText, tray.folderPrompt.tone === 'error' ? { color: P.error } : null]} numberOfLines={3}>
              {tray.folderPrompt.message}
            </Text>
          </View>
          {tray.folderPrompt.actions.length > 0 ? (
            <View style={styles.promptActions}>
              {tray.folderPrompt.actions.map((action, index) => (
                <Pressable
                  key={action.label}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  onPress={() => runCommand(action.command)}
                  style={({ pressed }) => [styles.part, pressed ? styles.pressed : null]}
                >
                  <Text style={[styles.label, index === 0 ? styles.promptFirst : null]}>{action.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      {status !== null && status.state !== 'failed' && status.card ? <CloudBoxCardView card={status.card} /> : null}
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  /**
   * Part of the message box, like desktop's `worktree_tray.rs`: the box's own fill and border, ending
   * exactly on its top edge (the root's 8pt gap) so the two fills never stack, inset by the box's 22pt
   * corner radius so its sides meet the straight part of that edge.
   */
  tray: {
    gap: 2,
    marginHorizontal: 2,
    paddingHorizontal: 8,
    paddingTop: 5,
    paddingBottom: 6,
    borderRadius: GhostexUiScale.chat,
    backgroundColor: P.panel,
  },
  content: { alignSelf: 'stretch' },
  busy: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  /** What starts a chat at the left, the computer at the right end. */
  ends: { justifyContent: 'space-between' },
  part: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    height: 28,
    paddingHorizontal: PART_PADDING,
    borderRadius: 6,
    flexShrink: 0,
  },
  pressed: { backgroundColor: P.border },
  prefix: { color: P.muted, fontSize: 13 },
  label: { color: P.primary, fontSize: 13, flexShrink: 1 },
  labelMuted: { color: P.muted },
  /** Laid out at full size but never seen or touched: only its widths are read. */
  measure: { position: 'absolute', top: 0, left: 0, flexDirection: 'row', opacity: 0, width: 4000 },
  peek: { color: P.primary, fontSize: 12.5, paddingHorizontal: PART_PADDING },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: PART_PADDING },
  statusText: { color: P.muted, fontSize: 12.5, flexShrink: 1 },
  prompt: { gap: 2, paddingHorizontal: PART_PADDING },
  promptLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingTop: 2 },
  promptActions: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -PART_PADDING },
  promptFirst: { fontWeight: '600' },
}));
