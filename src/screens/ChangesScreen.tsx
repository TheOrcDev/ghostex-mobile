/**
 * A project's Changes on the phone, read-only: the same diff the desktop Changes tab shows
 * (gxserver's `changesDiff`, `src/changes/client.ts`) against main or against HEAD, as a file list
 * with +/− counts and one unified stream with pinned file headers that fold, old and new line
 * numbers, word-level highlights and the unchanged lines between hunks folded into a count.
 * The same view (`ChangesView`) fills a Git changes pane on the iPhone Duo (`src/panes/PaneContentView.tsx`), without
 * the screen's header: a tap on a changed file shows its diff in the pane.
 *
 * CDXC:Changes 2026-10-25 DECISION:
 * The user chose "phone read-only" for the Changes view: the phone shows the diff, switches between
 * Whole branch and Uncommitted only, and copies a held line, but has no line comments, revert or commit
 * bar. It opens from the session screen's ⋯ menu and a session row's long-press menu, for that
 * session's project.
 *
 * CDXC:Changes 2026-10-27 DECISION: User: "i don't like "Uncommited" and "Against main" being shown as 2 buttons, should just be a toggle button on the right side that toggles these 2 states and should be clearer name". They picked the dropdown-style button (Q650 "dropdown") named "Whole branch & Uncommitted only" (Q651), and the phone gets the same as the desktop (Q652 "same").
 *
 * CDXC:Changes 2026-12-03 DECISION:
 * User (3 Dec Q5914 "In the scope menu", Q5915 "Same on the phone now"). The scope menu adds Against
 * a branch and One commit; each opens a page of the menu with a filter and the branches or this
 * branch's commits (gxserver `changesRefs`), as on the desktop. The button then reads "vs <branch>"
 * or the commit's short hash. One commit shows the commit alone, so the commit bar is hidden there.
 * SEE-ALSO: apps/desktop/src/app/native_changes/view.rs, src/changes/model.ts
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Glyph } from '../chat/native/transcript/icons';
import { MONO_FONT, themedStyles, useTranscriptTheme, type TranscriptTheme } from '../chat/native/transcript/theme';
import { sessionChatRpc } from '../chat/rust/transport';
import { ChangesUnsupportedError, readChanges, readChangesRefs } from '../changes/client';
import {
  buildRows,
  expandFile,
  fileName,
  folderOf,
  lineSegments,
  repoCount,
  repoIndexOf,
  ROW_HEIGHTS,
  rowOffsets,
  sliceSegments,
  withoutTestFiles,
  type ChangedFile,
  type ChangesAnswer,
  type ChangesCompare,
  type ChangesData,
  type ChangesRefCommit,
  type ChangesRefs,
  type ChangesRow,
  type ChangesScope,
  type FileStatus,
  type HunkLine,
  type LineSegment,
  type TokenKind,
} from '../changes/model';
import { NoticeCard } from '../components/common/NoticeCard';
import { GitBranchGlyph, PencilGlyph } from '../components/sessions/icons';
import { NO_BAR_INSETS } from '../components/common/verticalBar/layout';
import { useStackScreenRail } from '../components/common/verticalBar/stackRail';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import { RefreshIcon } from '../components/terminal/icons';
import { ChangesCopy } from '../copy';
import { FILE_LIST_DETAIL_SIZE, FILE_LIST_NAME_SIZE, FILE_VIEWER_CODE_SIZE } from '../docs/textSizes';
import { useInventoryStore } from '../inventory/store';
import { useMachinesStore } from '../machines/store';
import { UpdateComputerCard } from '../machines/UpdateComputerCard';
import type { RootStackParamList } from '../navigation/types';
import type { PaneBarInset } from '../panes/geometry';
import { Masked } from '../broadcast/Masked';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { useBroadcastMode } from '../settingsSync/broadcastMode';

type Props = NativeStackScreenProps<RootStackParamList, 'Changes'>;

/** Up to four small answers by project and scope, so reopening Changes shows it at once while it refreshes. */
const answerCache = new Map<string, ChangesAnswer>();

function cacheAnswer(key: string, answer: ChangesAnswer) {
  answerCache.delete(key);
  if (answer.kind === 'repo' && answer.data.paged) return;
  const oldest = answerCache.keys().next();
  if (answerCache.size >= 4 && !oldest.done) answerCache.delete(oldest.value);
  answerCache.set(key, answer);
}

const COPIED_NOTICE_MS = 1_400;
/**
 * The diff text's size, and everything left of and right of the code on a line row. The diff uses
 * the file viewer's code size and its file headers the Files list's sizes (`docs/textSizes.ts`).
 */
const CODE_SIZE = FILE_VIEWER_CODE_SIZE;
const NUMBER_WIDTH = 34;
const SIGN_WIDTH = 16;
const LINE_END_PADDING = 10;
const CODE_INSET = NUMBER_WIDTH * 2 + SIGN_WIDTH + LINE_END_PADDING;
const MEASURE_SAMPLE = '0'.repeat(40);

/** The desktop Changes tab's hues (`native_changes/style.rs`), by theme. */
function palette(theme: TranscriptTheme) {
  const pick = (dark: string, light: string) => (theme.light ? light : dark);
  const rgba = (hex: number, alpha: number) => `rgba(${hex >> 16},${(hex >> 8) & 0xff},${hex & 0xff},${alpha})`;
  return {
    hairline: theme.ink(theme.light ? 0.08 : 0.06),
    header: theme.light ? '#f4f4f5' : '#151515',
    /** A held file header: opaque, since it may be pinned over the lines scrolling under it. */
    headerPressed: theme.light ? '#e4e4e7' : '#222222',
    addedRow: rgba(0x16a34a, theme.light ? 0.12 : 0.14),
    addedGutter: rgba(0x16a34a, theme.light ? 0.2 : 0.22),
    addedWord: rgba(0x22c55e, theme.light ? 0.3 : 0.34),
    removedRow: rgba(0xef4444, theme.light ? 0.1 : 0.13),
    removedGutter: rgba(0xef4444, theme.light ? 0.18 : 0.2),
    removedWord: rgba(0xf87171, theme.light ? 0.3 : 0.34),
    gapRow: rgba(0x3b82f6, theme.light ? 0.08 : 0.1),
    gapText: pick('#7f9cbc', '#4a6a8c'),
    plus: pick('#26b36a', '#15803d'),
    minus: pick('#e05656', '#be123c'),
    badge: {
      added: pick('#86efac', '#15803d'),
      modified: pick('#e2c08d', '#a16207'),
      deleted: pick('#fda4af', '#be123c'),
    } satisfies Record<FileStatus, string>,
    lineNumber: theme.mutedInk(0.5),
    warning: pick('#e2c08d', '#a16207'),
    token: {
      keyword: pick('#ff7b72', '#cf222e'),
      type: pick('#79c0ff', '#0550ae'),
      literal: pick('#79c0ff', '#0550ae'),
      function: pick('#d2a8ff', '#8250df'),
      attribute: pick('#d2a8ff', '#8250df'),
      string: pick('#a5d6ff', '#0a3069'),
      number: pick('#79c0ff', '#0550ae'),
      comment: pick('#8b949e', '#6e7781'),
    } as Partial<Record<TokenKind, string>>,
  };
}
type Palette = ReturnType<typeof palette>;

const STATUS_LETTER: Record<FileStatus, string> = { added: 'A', deleted: 'D', modified: 'M' };

function Counts({ file, colors }: { file: Pick<ChangedFile, 'additions' | 'deletions'>; colors: Palette }) {
  const styles = useStyles();
  return (
    <View style={styles.counts}>
      <Text style={[styles.count, { color: colors.plus }]}>{`+${file.additions}`}</Text>
      <Text style={[styles.count, { color: colors.minus }]}>{`−${file.deletions}`}</Text>
    </View>
  );
}

/** Each line's runs, computed once however many wrapped rows draw it. */
const segmentCache = new WeakMap<HunkLine, LineSegment[]>();

function segmentsOf(line: HunkLine): LineSegment[] {
  let segments = segmentCache.get(line);
  if (segments === undefined) {
    segments = lineSegments(line);
    segmentCache.set(line, segments);
  }
  return segments;
}

/** One screen row of a diff line; only its first row shows the line numbers and the marker. */
const DiffLine = memo(function DiffLine({
  line,
  part,
  start,
  end,
  colors,
  onCopy,
}: {
  line: HunkLine;
  part: number;
  start: number;
  end: number;
  colors: Palette;
  onCopy: (text: string) => void;
}) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  const segments = useMemo(() => sliceSegments(segmentsOf(line), start, end), [line, start, end]);
  /*
   * CDXC:ScreenshotMode 2026-12-20 WHY: diff lines drew keys and emails the code holds. In Broadcast mode a line the mask
   * changes (or one whose answer is still pending) is drawn masked and whole on its first row, without highlighting;
   * its other rows are blank, since the masked line no longer lines up with the wrapped pieces. A hold still copies it.
   */
  const broadcastMode = useBroadcastMode();
  const maskedLine = useWasmMaskedText(line.text);
  const masked = broadcastMode && maskedLine !== line.text;
  const added = line.kind === 'added';
  const removed = line.kind === 'removed';
  const first = part === 0;
  const word = added ? colors.addedWord : removed ? colors.removedWord : undefined;
  return (
    <Pressable
      onLongPress={() => onCopy(line.text)}
      delayLongPress={350}
      style={[
        styles.line,
        added && { backgroundColor: colors.addedRow },
        removed && { backgroundColor: colors.removedRow },
      ]}
    >
      <View
        style={[
          styles.gutter,
          added && { backgroundColor: colors.addedGutter },
          removed && { backgroundColor: colors.removedGutter },
        ]}
      >
        <Text style={[styles.number, { color: colors.lineNumber }]}>{first ? (line.old ?? '') : ''}</Text>
        <Text style={[styles.number, { color: colors.lineNumber }]}>{first ? (line.new ?? '') : ''}</Text>
      </View>
      <Text style={[styles.sign, { color: added ? colors.plus : removed ? colors.minus : colors.lineNumber }]}>
        {first && added ? '+' : first && removed ? '−' : ' '}
      </Text>
      <Text numberOfLines={1} style={[styles.code, { color: theme.prose }]}>
        {masked
          ? first && maskedLine.length > 0
            ? maskedLine
            : ' '
          : segments.length === 0
          ? ' '
          : segments.map((segment, index) => (
              <Text
                key={index}
                style={[
                  colors.token[segment.kind] !== undefined && { color: colors.token[segment.kind] },
                  segment.kind === 'comment' && styles.italic,
                  segment.changed && word !== undefined && { backgroundColor: word },
                ]}
              >
                {segment.text}
              </Text>
            ))}
      </Text>
    </Pressable>
  );
});

/** A lab flask, crossed out while test files are hidden (the desktop toolbar's flask.svg and flask-off.svg). */
function FlaskGlyph({ off, size, color }: { off: boolean; size: number; color: string }) {
  const stroke = {
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9 3h6" {...stroke} />
      {off ? (
        <>
          <Path d="M10 3v5.3" {...stroke} />
          <Path d="M14 3v6l2.4 6.6" {...stroke} />
          <Path d="M17.3 18.1l.7 1.9a.7 .7 0 0 1 -.5 1h-11a.7 .7 0 0 1 -.5 -1l3.27 -9" {...stroke} />
          <Path d="M3.5 3.5l17 17" {...stroke} />
        </>
      ) : (
        <>
          <Path d="M10 9h4" {...stroke} />
          <Path d="M10 3v6l-4 11a.7 .7 0 0 0 .5 1h11a.7 .7 0 0 0 .5 -1l-4 -11v-6" {...stroke} />
        </>
      )}
    </Svg>
  );
}

/**
 * The toolbar's Hide test files toggle.
 *
 * CDXC:Changes 2026-11-07 SEE-ALSO: the desktop toolbar's Hide test files
 * (apps/desktop/src/app/native_changes/render.rs). The phone starts from the computer's
 * `changesHideTestFiles` and its switch lasts while the screen is open; which files are tests comes
 * from gxserver (`testPaths`), so the phone and the computer hide the same files.
 */
function TestFilesButton({ hidden, onPress }: { hidden: boolean; onPress: () => void }) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hidden ? ChangesCopy.showTestFiles : ChangesCopy.hideTestFiles}
      accessibilityState={{ selected: hidden }}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, (hidden || pressed) && { backgroundColor: theme.selectedFill }]}
    >
      <FlaskGlyph off={hidden} size={18} color={hidden ? theme.foreground : theme.muted} />
    </Pressable>
  );
}

/** "3 test files hidden · Show": a tap shows them. */
function HiddenTestsLine({ count, onShow }: { count: number; onShow: () => void }) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onShow} style={styles.hiddenTests}>
      <FlaskGlyph off size={14} color={theme.muted} />
      <Text style={styles.hiddenTestsText}>{ChangesCopy.testFilesHidden(count)}</Text>
      <Text style={styles.hiddenTestsShow}>{ChangesCopy.showTests}</Text>
    </Pressable>
  );
}

const SCOPES: ChangesScope[] = ['main', 'uncommitted', 'branch', 'commit'];
const scopeLabel = (scope: ChangesScope) =>
  scope === 'main'
    ? ChangesCopy.scopeMain
    : scope === 'uncommitted'
      ? ChangesCopy.scopeUncommitted
      : scope === 'branch'
        ? ChangesCopy.scopeBranch
        : ChangesCopy.scopeCommit;
const scopeDetail = (scope: ChangesScope, base: string) =>
  scope === 'main'
    ? ChangesCopy.scopeMainDetail(base)
    : scope === 'uncommitted'
      ? ChangesCopy.scopeUncommittedDetail
      : scope === 'branch'
        ? ChangesCopy.scopeBranchDetail
        : ChangesCopy.scopeCommitDetail;
/** The button's words: the scope's name, or "vs <branch>" and the commit's short hash once picked. */
const scopeButtonLabel = (scope: ChangesScope, compare: ChangesCompare) =>
  scope === 'branch' && compare.branch !== null
    ? ChangesCopy.scopeAgainst(compare.branch)
    : scope === 'commit' && compare.commit !== null
      ? compare.commit.short
      : scopeLabel(scope);
/** Which cached answer a scope's read is (`answerCache`): a branch's and a commit's are their own. */
const compareKey = (scope: ChangesScope, compare: ChangesCompare) =>
  scope === 'branch' ? `branch:${compare.branch ?? ''}` : scope === 'commit' ? `commit:${compare.commit?.sha ?? ''}` : scope;

function BackChevron({ color }: { color: string }) {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
      <Path d="M15 6l-6 6l6 6" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** The scope's dropdown button at the right of the toolbar (the desktop's scope button). */
function ScopeButton({
  scope,
  label,
  open,
  onPress,
}: {
  scope: ChangesScope;
  label: string;
  open: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  // Branch names and commit subjects are masked in Broadcast mode.
  const shownLabel = useWasmMaskedText(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${ChangesCopy.scopeMenu}: ${shownLabel}`}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={({ pressed }) => [styles.scopeButton, (open || pressed) && { backgroundColor: theme.selectedFill }]}
    >
      {scope === 'uncommitted' ? (
        <PencilGlyph size={15} color={theme.muted} />
      ) : (
        <GitBranchGlyph size={15} color={theme.muted} />
      )}
      <Text style={styles.scopeButtonText} numberOfLines={1}>
        {shownLabel}
      </Text>
      <Glyph name="chevron-down" size={13} color={theme.muted} />
    </Pressable>
  );
}

/**
 * The scope button's menu: every scope with a line on what it shows, the current one ticked.
 * Against a branch and One commit open a page of the menu listing what to pick, with a filter.
 */
function ScopeMenu({
  scope,
  base,
  top,
  controlInset,
  compare,
  refs,
  refsError,
  onLoadRefs,
  onPick,
  onPickBranch,
  onPickCommit,
  onClose,
}: {
  scope: ChangesScope;
  base: string;
  top: number;
  /** In a pane: under its button, off a book fold. */
  controlInset: PaneBarInset | undefined;
  compare: ChangesCompare;
  /** The branches and commits to pick from; null until read. */
  refs: ChangesRefs | null;
  refsError: string | null;
  onLoadRefs: () => void;
  onPick: (scope: ChangesScope) => void;
  onPickBranch: (branch: string) => void;
  onPickCommit: (commit: ChangesRefCommit) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  const [page, setPage] = useState<'scopes' | 'branches' | 'commits'>('scopes');
  const [filter, setFilter] = useState('');
  const openPage = (next: 'branches' | 'commits') => {
    setFilter('');
    setPage(next);
    onLoadRefs();
  };
  if (page !== 'scopes') {
    const needle = filter.trim().toLowerCase();
    const branches = page === 'branches' ? (refs?.branches ?? []).filter((branch) => branch.name.toLowerCase().includes(needle)) : [];
    const commits =
      page === 'commits'
        ? (refs?.commits ?? []).filter(
            (commit) =>
              commit.subject.toLowerCase().includes(needle) ||
              commit.short.toLowerCase().includes(needle) ||
              commit.author.toLowerCase().includes(needle),
          )
        : [];
    const nothing = refs !== null && branches.length === 0 && commits.length === 0;
    return (
      <>
        <Pressable accessibilityLabel={ChangesCopy.scopeMenu} onPress={onClose} style={StyleSheet.absoluteFill} />
        <View
          style={[
            styles.scopeMenu,
            { top },
            controlInset !== undefined && { right: styles.scopeMenu.right + controlInset.right },
          ]}
          accessibilityRole="menu"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={ChangesCopy.scopeBack}
            onPress={() => setPage('scopes')}
            style={({ pressed }) => [styles.scopeBack, pressed && { backgroundColor: theme.controlPressed }]}
          >
            <BackChevron color={theme.muted} />
            <Text style={styles.scopeItemTitle}>{page === 'branches' ? ChangesCopy.pickBranch : ChangesCopy.pickCommit}</Text>
          </Pressable>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={page === 'branches' ? ChangesCopy.filterBranches : ChangesCopy.filterCommits}
            placeholderTextColor={theme.muted}
            value={filter}
            onChangeText={setFilter}
            style={styles.scopeFilter}
          />
          <ScrollView style={styles.scopeList} keyboardShouldPersistTaps="handled">
            {refsError !== null ? (
              <Text style={styles.scopeListNote}>
                <Masked text={refsError} />
              </Text>
            ) : null}
            {refs === null && refsError === null ? <Text style={styles.scopeListNote}>{ChangesCopy.refsLoading}</Text> : null}
            {nothing ? <Text style={styles.scopeListNote}>{ChangesCopy.refsNoMatch}</Text> : null}
            {branches.map((branch) => {
              const selected = scope === 'branch' && compare.branch === branch.name;
              return (
                <Pressable
                  key={branch.name}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected }}
                  onPress={() => onPickBranch(branch.name)}
                  style={({ pressed }) => [
                    styles.scopeRefRow,
                    (selected || pressed) && { backgroundColor: pressed ? theme.controlPressed : theme.selectedFill },
                  ]}
                >
                  <Text style={styles.scopeRefTitle} numberOfLines={1}>
                    <Masked text={branch.name} />
                  </Text>
                </Pressable>
              );
            })}
            {commits.map((commit) => {
              const selected = scope === 'commit' && compare.commit?.sha === commit.sha;
              return (
                <Pressable
                  key={commit.sha}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected }}
                  onPress={() => onPickCommit(commit)}
                  style={({ pressed }) => [
                    styles.scopeRefRow,
                    (selected || pressed) && { backgroundColor: pressed ? theme.controlPressed : theme.selectedFill },
                  ]}
                >
                  <Text style={styles.scopeRefTitle} numberOfLines={1}>
                    <Masked text={commit.subject} />
                  </Text>
                  <Text style={styles.scopeItemDetail} numberOfLines={1}>
                    <Masked text={[commit.short, commit.author].filter((part) => part.length > 0).join(' · ')} />
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </>
    );
  }
  return (
    <>
      <Pressable accessibilityLabel={ChangesCopy.scopeMenu} onPress={onClose} style={StyleSheet.absoluteFill} />
      <View
        style={[
          styles.scopeMenu,
          { top },
          controlInset !== undefined && { right: styles.scopeMenu.right + controlInset.right },
        ]}
        accessibilityRole="menu"
      >
        {SCOPES.map((value) => {
          const selected = value === scope;
          return (
            <Pressable
              key={value}
              accessibilityRole="menuitem"
              accessibilityState={{ selected }}
              onPress={() => (value === 'branch' ? openPage('branches') : value === 'commit' ? openPage('commits') : onPick(value))}
              style={({ pressed }) => [
                styles.scopeItem,
                (selected || pressed) && { backgroundColor: pressed ? theme.controlPressed : theme.selectedFill },
              ]}
            >
              <View style={styles.scopeCheck}>
                {selected ? (
                  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="M5 12l5 5l10 -10"
                      stroke={theme.accent}
                      strokeWidth={2.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                ) : null}
              </View>
              <View style={styles.scopeItemText}>
                <Text style={styles.scopeItemTitle}>{scopeLabel(value)}</Text>
                <Text style={styles.scopeItemDetail}>
                  <Masked text={scopeDetail(value, base)} />
                </Text>
              </View>
              {value === 'branch' || value === 'commit' ? (
                <View style={styles.scopeCheck}>
                  <Glyph name="chevron-right" size={13} color={theme.muted} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

/** What one repo did on the last Commit: what it did, or git's reason it failed. */
type RepoOutcome = { name: string; rel: string; failed: boolean; text: string };
type RepoResults = { rows: RepoOutcome[]; message: string } | { error: string; message: string };

function repoResultsFrom(result: unknown, message: string): RepoResults {
  const record = typeof result === 'object' && result !== null ? (result as Record<string, unknown>) : {};
  const repos = Array.isArray(record.repos) ? record.repos : [];
  return {
    message,
    rows: repos.map((repo) => {
      const item = typeof repo === 'object' && repo !== null ? (repo as Record<string, unknown>) : {};
      const error = typeof item.error === 'string' ? item.error : null;
      return {
        name: typeof item.name === 'string' ? item.name : '',
        rel: typeof item.rel === 'string' ? item.rel : '',
        failed: error !== null,
        text: error ?? ChangesCopy.committed,
      };
    }),
  };
}

/**
 * The commit bar of a project that spans several repos: one Commit makes a commit in each repo with
 * changes ("Commit 2 repos"), and the list after it says what each repo did; a failed repo keeps its
 * files and offers Try again with the same message.
 *
 * CDXC:Changes 2026-11-27 DECISION: User picked "The phone gets the same" (Q5270) for projects that
 * span several repos, so the phone's Changes, otherwise read-only (CDXC:Changes 2026-10-25), shows the
 * repo headers and this commit bar for them. It commits every uncommitted file; picking files and
 * Commit & Push stay on the desktop.
 */
function RepoCommitBar({
  data,
  commit,
  bottomInset,
}: {
  data: ChangesData;
  commit: (message: string, filePaths: string[] | null) => Promise<RepoResults>;
  bottomInset: number;
}) {
  const styles = useStyles();
  const theme = useTranscriptTheme();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<RepoResults | null>(null);
  const count = repoCount(data.repos, data.uncommittedPaths);
  const run = (sent: string, filePaths: string[] | null): void => {
    setBusy(true);
    setResults(null);
    void commit(sent, filePaths)
      .then((next) => {
        setResults(next);
        if (!('error' in next)) setMessage('');
      })
      .finally(() => setBusy(false));
  };
  /** A repo's uncommitted files, what its Try again commits. */
  const filesOf = (rel: string): string[] => {
    const repo = data.repos.findIndex((candidate) => candidate.rel === rel);
    return data.uncommittedPaths.filter((path) => repoIndexOf(data.repos, path) === repo);
  };
  const retry = (rel: string, sent: string): void => {
    const paths = filesOf(rel);
    if (paths.length > 0) run(sent, paths);
  };
  if (count === 0 && results === null) return null;
  const failed = results !== null && !('error' in results) ? results.rows.filter((row) => row.failed).length : 0;
  return (
    <View style={[styles.commitBar, { paddingBottom: bottomInset + 10 }]}>
      {results !== null ? (
        <View style={styles.resultsCard}>
          <View style={styles.resultsTitleRow}>
            <Text style={styles.resultsTitle}>
              {'error' in results
                ? ChangesCopy.commitCouldNot
                : failed > 0
                  ? ChangesCopy.commitFailed(failed, results.rows.length)
                  : ChangesCopy.commitDone(results.rows.length)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={ChangesCopy.close}
              onPress={() => setResults(null)}
              hitSlop={10}
            >
              <Glyph name="x" size={14} color={theme.muted} />
            </Pressable>
          </View>
          {'error' in results ? (
            <Text style={[styles.resultText, { color: theme.error }]}>
              <Masked text={results.error} />
            </Text>
          ) : (
            results.rows.map((row) => (
              <View key={row.rel} style={styles.resultRow}>
                <Glyph name={row.failed ? 'x' : 'check'} size={12} color={row.failed ? theme.error : theme.muted} />
                <Text style={styles.resultName}>
                  <Masked text={row.name} />
                </Text>
                <Text style={[styles.resultText, { color: row.failed ? theme.error : theme.muted }]}>
                  <Masked text={row.text} />
                </Text>
                {row.failed && filesOf(row.rel).length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => retry(row.rel, results.message)}
                    style={({ pressed }) => [styles.smallButton, pressed && { backgroundColor: theme.neutralFillPressed }]}
                  >
                    <Text style={styles.smallButtonText}>{ChangesCopy.tryAgain}</Text>
                  </Pressable>
                ) : null}
              </View>
            ))
          )}
        </View>
      ) : null}
      {count > 0 ? (
        <View style={styles.commitRow}>
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder={ChangesCopy.commitMessage}
            placeholderTextColor={theme.muted}
            editable={!busy}
            multiline
            style={styles.commitInput}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => run(message.trim(), null)}
            style={({ pressed }) => [
              styles.commitButton,
              (pressed || busy) && { backgroundColor: theme.neutralFillPressed },
            ]}
          >
            {busy ? <ActivityIndicator size="small" color={theme.muted} /> : null}
            <Text style={styles.commitButtonText}>
              {busy ? ChangesCopy.committing : ChangesCopy.commitRepos(count)}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export default function ChangesScreen({ navigation, route }: Props) {
  const { machineId, projectId, projectName } = route.params;
  return <ChangesView machineId={machineId} projectId={projectId} projectName={projectName} navigation={navigation} />;
}

export type ChangesViewProps = {
  machineId: string;
  projectId: string;
  projectName: string;
  /** The Changes screen's: its header and the side bar take Reload. Absent in a pane, which pulls to refresh. */
  navigation?: Props['navigation'];
  /** A pane's: how far its scope row, menu and failure card stay off the body's edges to keep off a book fold. */
  controlInset?: PaneBarInset;
};

/** The Changes view: the screen's body, and a Git changes pane's without the screen's chrome. */
export function ChangesView({ machineId, projectId, projectName, navigation, controlInset }: ChangesViewProps) {
  const inPane = navigation === undefined;
  const safeArea = useSafeAreaInsets();
  const bottomInset = inPane ? 0 : safeArea.bottom;
  // The list reaches under the iPhone Duo's side bar, its rows keep clear of it; a pane is clear of it.
  const listEdges = useScrollToBarEdges(undefined, inPane ? NO_BAR_INSETS : null);
  const theme = useTranscriptTheme();
  const styles = useStyles();
  const colors = useMemo(() => palette(theme), [theme]);
  const machine = useMachinesStore((state) => state.machines.find((candidate) => candidate.id === machineId));
  const machineRef = useRef(machine);
  machineRef.current = machine;
  const [scope, setScope] = useState<ChangesScope>('main');
  const [compare, setCompare] = useState<ChangesCompare>({ branch: null, commit: null });
  /** What Against a branch and One commit list, read when either page first opens. */
  const [refs, setRefs] = useState<ChangesRefs | null>(null);
  const [refsError, setRefsError] = useState<string | null>(null);
  const savedHideTests = useInventoryStore(
    (state) => state.inventoriesByMachineId[machineId]?.summary?.changesHideTestFiles === true,
  );
  const [hideTests, setHideTests] = useState(savedHideTests);
  // A change on the computer (its Settings or its Changes toolbar) reaches the screen.
  useEffect(() => setHideTests(savedHideTests), [savedHideTests]);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [toolbarBottom, setToolbarBottom] = useState(50);
  const cacheKey = `${machineId}\u0000${projectId}\u0000${compareKey(scope, compare)}`;
  const [answer, setAnswer] = useState<ChangesAnswer | null>(() => answerCache.get(cacheKey) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<{ path: string; page: number; columns: number } | null>(null);
  const [pendingJump, setPendingJump] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const inFlight = useRef<string | null>(null);
  const listRef = useRef<FlatList<ChangesRow>>(null);
  const [listWidth, setListWidth] = useState(0);
  /** The code font's advance, measured once from a run of zeros (Menlo and Android's monospace). */
  const [charWidth, setCharWidth] = useState(CODE_SIZE * 0.6);

  const refresh = useCallback(() => {
    const target = machineRef.current;
    if (target === undefined) {
      setError(ChangesCopy.machineMissing);
      return;
    }
    if (inFlight.current === cacheKey) return;
    inFlight.current = cacheKey;
    generation.current += 1;
    const current = generation.current;
    setLoading(true);
    setError(null);
    readChanges(target, projectId, scope, compare)
      .then((next) => {
        if (current !== generation.current) return;
        cacheAnswer(cacheKey, next);
        setSelected(null);
        setAnswer(next);
      })
      .catch((failure: unknown) => {
        if (current !== generation.current) return;
        setError(
          failure instanceof ChangesUnsupportedError
            ? ChangesCopy.oldCli
            : failure instanceof Error
              ? failure.message
              : String(failure),
        );
      })
      .finally(() => {
        if (current !== generation.current) return;
        inFlight.current = null;
        setLoading(false);
      });
  }, [cacheKey, projectId, scope, compare]);

  useEffect(() => {
    refresh();
    return () => {
      generation.current += 1;
      inFlight.current = null;
    };
  }, [refresh]);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    },
    [],
  );

  const changeScope = useCallback(
    (next: ChangesScope, nextCompare: ChangesCompare = compare) => {
      if (next === scope && compareKey(next, nextCompare) === compareKey(scope, compare)) return;
      setSelected(null);
      setPendingJump(null);
      setAnswer(answerCache.get(`${machineId}\u0000${projectId}\u0000${compareKey(next, nextCompare)}`) ?? null);
      setError(null);
      setCompare(nextCompare);
      setScope(next);
    },
    [machineId, projectId, scope, compare],
  );
  /** Reads the branches and commits to pick from, once per opening of the screen (again after a failure). */
  const loadRefs = useCallback(() => {
    const target = machineRef.current;
    if (target === undefined || refs !== null) return;
    setRefsError(null);
    readChangesRefs(target, projectId)
      .then(setRefs)
      .catch((failure: unknown) =>
        setRefsError(
          failure instanceof ChangesUnsupportedError
            ? ChangesCopy.oldCli
            : failure instanceof Error
              ? failure.message
              : String(failure),
        ),
      );
  }, [projectId, refs]);

  const allData: ChangesData | null = answer?.kind === 'repo' ? answer.data : null;
  const visible = useMemo(
    () => (allData === null || !hideTests ? allData : withoutTestFiles(allData)),
    [allData, hideTests],
  );
  const selectedPath = listOpen ? selected?.path : undefined;
  const data = useMemo(
    () => (visible && selectedPath !== undefined ? expandFile(visible, selectedPath) : visible),
    [visible, selectedPath],
  );
  const columns = listWidth > 0 ? Math.floor((listWidth - CODE_INSET) / charWidth) : 0;
  const rows = useMemo(
    () => (data === null || columns === 0 ? [] : buildRows(data, listOpen, folded, columns, selected)),
    [columns, data, listOpen, folded, selected],
  );
  const offsets = useMemo(() => rowOffsets(rows), [rows]);
  const getItemLayout = useCallback(
    (_: ArrayLike<ChangesRow> | null | undefined, index: number) => ({
      length: rows[index] === undefined ? 0 : ROW_HEIGHTS[rows[index].kind],
      offset: offsets[index] ?? 0,
      index,
    }),
    [offsets, rows],
  );
  const stickyIndices = useMemo(
    () => rows.flatMap((row, index) => (row.kind === 'file' && !row.folded ? [index] : [])),
    [rows],
  );

  /** Folding a file whose lines were on screen brings its header back to the top, where it was pinned. */
  const toggleFold = useCallback(
    (path: string) => {
      if (data?.paged) {
        setSelected(selected?.path === path ? null : { path, page: 0, columns });
        setPendingJump(path);
        return;
      }
      const folding = !folded.has(path);
      setFolded((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      if (folding) setPendingJump(path);
    },
    [columns, data, folded, selected],
  );

  /** Opens a folded file first, then scrolls to it once the rows have been rebuilt. */
  const jumpToFile = useCallback((path: string) => {
    setFolded((current) => {
      if (!current.has(path)) return current;
      const next = new Set(current);
      next.delete(path);
      return next;
    });
    setPendingJump(path);
  }, []);

  useEffect(() => {
    if (pendingJump === null || data === null) return;
    setPendingJump(null);
    const index = rows.findIndex((row) => row.kind === 'file' && data.files[row.fileIndex]?.path === pendingJump);
    if (index >= 0) {
      listRef.current?.scrollToOffset({ offset: offsets[index], animated: !data.paged });
    }
  }, [data, offsets, pendingJump, rows]);

  /** One commit per repo with changes (`runGitShipWorkflow`), then a fresh read of the diff. */
  const commitRepos = useCallback(
    async (message: string, filePaths: string[] | null): Promise<RepoResults> => {
      const target = machineRef.current;
      if (target === undefined) return { error: ChangesCopy.machineMissing, message };
      const answer = await sessionChatRpc(
        target,
        'runGitShipWorkflow',
        { projectId, commit: { message, filePaths } },
        180_000,
      );
      refresh();
      if (answer.error !== null) return { error: answer.error.message, message };
      return repoResultsFrom(answer.result, message);
    },
    [projectId, refresh],
  );

  const copyLine = useCallback((text: string) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    void Clipboard.setStringAsync(text);
    setCopied(true);
    if (copiedTimer.current !== null) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), COPIED_NOTICE_MS);
  }, []);

  const renderRow = useCallback(
    ({ item }: { item: ChangesRow }) => {
      if (data === null) return null;
      switch (item.kind) {
        case 'listHeading':
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: item.open }}
              onPress={() => setListOpen((open) => !open)}
              style={({ pressed }) => [styles.listHeading, pressed && { backgroundColor: theme.pressed }]}
            >
              <Glyph name={item.open ? 'chevron-down' : 'chevron-right'} size={13} color={theme.muted} />
              <Text style={styles.listHeadingText}>{ChangesCopy.filesChanged(data.files.length)}</Text>
              <Text numberOfLines={1} style={styles.baseText}>
                <Masked text={ChangesCopy.against(data.baseLabel)} />
              </Text>
              <View style={styles.spacer} />
              <Counts file={data} colors={colors} />
            </Pressable>
          );
        case 'repo': {
          const repo = data.repos[item.repoIndex];
          const files = data.files.filter((file) => repoIndexOf(data.repos, file.path) === item.repoIndex);
          return (
            <View style={styles.repoHeader}>
              <Glyph name="folders" size={14} color={theme.muted} />
              <Text numberOfLines={1} style={styles.repoName}>
                <Masked text={repo.name} />
              </Text>
              {repo.branch !== null ? (
                <Text numberOfLines={1} style={styles.repoBranch}>
                  <Masked text={ChangesCopy.onBranch(repo.branch)} />
                </Text>
              ) : null}
              <Text style={styles.repoCount}>{ChangesCopy.repoFiles(files.length)}</Text>
              <View style={styles.spacer} />
              <Counts
                file={{
                  additions: files.reduce((sum, file) => sum + file.additions, 0),
                  deletions: files.reduce((sum, file) => sum + file.deletions, 0),
                }}
                colors={colors}
              />
            </View>
          );
        }
        case 'listItem': {
          const file = data.files[item.fileIndex];
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => jumpToFile(file.path)}
              style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: theme.pressed }]}
            >
              <Text style={[styles.badge, { color: colors.badge[file.status] }]}>{STATUS_LETTER[file.status]}</Text>
              <Text numberOfLines={1} style={styles.listName}>
                <Masked text={fileName(file.path)} />
              </Text>
              <Text numberOfLines={1} ellipsizeMode="head" style={styles.listFolder}>
                <Masked text={folderOf(file.path)} />
              </Text>
              <View style={styles.spacer} />
              <Counts file={file} colors={colors} />
            </Pressable>
          );
        }
        case 'file': {
          const file = data.files[item.fileIndex];
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: !item.folded }}
              accessibilityHint={item.folded ? ChangesCopy.unfoldFile : ChangesCopy.foldFile}
              onPress={() => toggleFold(file.path)}
              style={({ pressed }) => [
                styles.fileHeader,
                { backgroundColor: pressed ? colors.headerPressed : colors.header, borderColor: colors.hairline },
              ]}
            >
              <Glyph name={item.folded ? 'chevron-right' : 'chevron-down'} size={13} color={theme.muted} />
              <Text style={[styles.badge, { color: colors.badge[file.status] }]}>{STATUS_LETTER[file.status]}</Text>
              <View style={styles.fileTitle}>
                <Text numberOfLines={1} style={styles.fileName}>
                  <Masked text={fileName(file.path)} />
                </Text>
                {folderOf(file.path).length > 0 ? (
                  <Text numberOfLines={1} ellipsizeMode="head" style={styles.fileFolder}>
                    <Masked text={folderOf(file.path)} />
                  </Text>
                ) : null}
              </View>
              <Counts file={file} colors={colors} />
            </Pressable>
          );
        }
        case 'page':
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const path = data.files[item.fileIndex].path;
                setSelected({ path, page: item.page, columns });
                setPendingJump(path);
              }}
              style={({ pressed }) => [styles.page, pressed && { backgroundColor: theme.pressed }]}
            >
              <Glyph name={item.forward ? 'chevron-down' : 'chevron-up'} size={15} color={theme.foreground} />
              <Text style={styles.fileName}>{item.forward ? ChangesCopy.nextPage : ChangesCopy.previousPage}</Text>
            </Pressable>
          );
        case 'gap':
          return (
            <View style={[styles.gap, { backgroundColor: colors.gapRow }]}>
              <Text numberOfLines={1} style={[styles.gapText, { color: colors.gapText }]}>
                {item.count > 0 ? ChangesCopy.unchangedLines(item.count) : ''}
                {item.count > 0 && item.context.length > 0 ? '  ·  ' : ''}
                <Masked text={item.context} />
                {item.count === 0 && item.context.length === 0 ? '⋯' : ''}
              </Text>
            </View>
          );
        case 'line': {
          const line = data.files[item.fileIndex].hunks[item.hunkIndex].lines[item.lineIndex];
          return (
            <DiffLine
              line={line}
              part={item.part}
              start={item.start}
              end={item.end}
              colors={colors}
              onCopy={copyLine}
            />
          );
        }
        case 'note':
          return (
            <Text numberOfLines={1} style={styles.note}>
              <Masked text={item.text} />
            </Text>
          );
      }
    },
    [colors, columns, copyLine, data, jumpToFile, styles, theme, toggleFold],
  );

  const noticeInset =
    controlInset === undefined
      ? null
      : {
          marginLeft: styles.emptyCard.marginHorizontal + controlInset.left,
          marginRight: styles.emptyCard.marginHorizontal + controlInset.right,
        };

  const empty = (() => {
    if (error !== null) return null;
    if (answer === null) {
      return loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.muted} />
          <Text style={styles.muted}>{ChangesCopy.loading}</Text>
        </View>
      ) : null;
    }
    if (answer.kind === 'notRepo') {
      return (
        <NoticeCard
          icon="git-branch"
          title={ChangesCopy.notRepoTitle}
          detail={ChangesCopy.notRepo}
          style={styles.emptyCard}
        />
      );
    }
    if (data !== null && data.files.length === 0 && data.hiddenTests > 0) {
      return (
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>{ChangesCopy.onlyTestFiles}</Text>
          <HiddenTestsLine count={data.hiddenTests} onShow={() => setHideTests(false)} />
        </View>
      );
    }
    if (answer.data.files.length === 0) {
      const uncommittedOnly = scope === 'uncommitted' || (scope === 'main' && answer.data.onDefaultBranch);
      return (
        <NoticeCard
          icon={uncommittedOnly ? 'circle-check' : 'git-branch'}
          title={
            scope === 'commit'
              ? ChangesCopy.emptyCommitTitle
              : uncommittedOnly
                ? ChangesCopy.noUncommittedTitle
                : ChangesCopy.noChangesTitle
          }
          detail={
            scope === 'commit'
              ? ChangesCopy.emptyCommit
              : scope === 'branch' && compare.branch !== null
                ? ChangesCopy.noChangesAgainstBranch(compare.branch)
                : uncommittedOnly
                  ? ChangesCopy.noUncommitted
                  : ChangesCopy.noChangesAgainstBase
          }
          // Only uncommitted changes were asked for: the whole branch may still differ from its base.
          action={
            scope === 'uncommitted' && !answer.data.onDefaultBranch
              ? { label: ChangesCopy.showWholeBranch, onPress: () => changeScope('main') }
              : null
          }
          style={styles.emptyCard}
        />
      );
    }
    return null;
  })();

  return (
    <View style={styles.screen} onLayout={(event) => setListWidth(event.nativeEvent.layout.width)}>
      <Text
        style={[styles.code, styles.measure]}
        onTextLayout={(event) => {
          const measured = event.nativeEvent.lines[0]?.width ?? 0;
          if (measured > 0) setCharWidth(measured / MEASURE_SAMPLE.length);
        }}
      >
        {MEASURE_SAMPLE}
      </Text>
      <View
        style={[
          styles.toolbar,
          controlInset !== undefined && { marginLeft: controlInset.left, marginRight: controlInset.right },
        ]}
        onLayout={(event) => setToolbarBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)}
      >
        {allData?.testPaths != null ? (
          <TestFilesButton hidden={hideTests} onPress={() => setHideTests((hidden) => !hidden)} />
        ) : null}
        <ScopeButton
          scope={scope}
          label={scopeButtonLabel(scope, compare)}
          open={scopeOpen}
          onPress={() => setScopeOpen((open) => !open)}
        />
      </View>
      {error === ChangesCopy.oldCli ? (
        // A Ghostex too old to read changes: an update card, not a read error whose Try again can't help.
        <View style={[styles.errorCard, noticeInset]}>
          <UpdateComputerCard machineId={machineId} detail={ChangesCopy.oldCliDetail} />
        </View>
      ) : error !== null ? (
        <NoticeCard
          tone="error"
          title={ChangesCopy.loadFailed}
          detail={error}
          action={{ label: ChangesCopy.tryAgain, onPress: refresh }}
          style={[styles.errorCard, noticeInset]}
        />
      ) : null}
      {data !== null && data.hiddenTests > 0 && data.files.length > 0 ? (
        <HiddenTestsLine count={data.hiddenTests} onShow={() => setHideTests(false)} />
      ) : null}
      {data?.truncated === true ? (
        <Text style={[styles.truncated, { color: colors.warning }]}>{ChangesCopy.truncated}</Text>
      ) : null}
      <FlatList
        ref={listRef}
        // CDXC:Changes 2026-12-21 WHY: On Android, ScrollView turns clipping off as
        // soon as the first sticky header mounts. Switching mid-batch leaves Fabric
        // inserting at index 79 with only 40 children (#1972). Keep it off from mount.
        removeClippedSubviews={false}
        data={empty === null ? rows : []}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        stickyHeaderIndices={empty === null ? stickyIndices : undefined}
        getItemLayout={getItemLayout}
        style={listEdges.scroll}
        contentContainerStyle={[listEdges.content, { paddingBottom: bottomInset + 24 }]}
        ListEmptyComponent={empty ?? undefined}
        refreshControl={
          <RefreshControl refreshing={loading && answer !== null} onRefresh={refresh} tintColor={theme.muted} />
        }
        initialNumToRender={20}
        maxToRenderPerBatch={10}
        windowSize={5}
      />
      {allData !== null && allData.repos.length > 0 && error === null && scope !== 'commit' ? (
        <RepoCommitBar data={allData} commit={commitRepos} bottomInset={bottomInset} />
      ) : null}
      {scopeOpen ? (
        <ScopeMenu
          scope={scope}
          base={data?.baseLabel ?? 'main'}
          top={toolbarBottom}
          controlInset={controlInset}
          compare={compare}
          refs={refs}
          refsError={refsError}
          onLoadRefs={loadRefs}
          onPick={(next) => {
            setScopeOpen(false);
            changeScope(next);
          }}
          onPickBranch={(branch) => {
            setScopeOpen(false);
            changeScope('branch', { ...compare, branch });
          }}
          onPickCommit={(commit) => {
            setScopeOpen(false);
            changeScope('commit', { ...compare, commit });
          }}
          onClose={() => setScopeOpen(false)}
        />
      ) : null}
      {copied ? (
        <View pointerEvents="none" style={[styles.toast, { bottom: bottomInset + 24 }]}>
          <Text style={styles.toastText}>{ChangesCopy.lineCopied}</Text>
        </View>
      ) : null}
      {navigation !== undefined ? (
        <ChangesScreenChrome navigation={navigation} projectName={projectName} refresh={refresh} />
      ) : null}
    </View>
  );
}

/** The Changes screen's title and Reload, in its header or, on the iPhone Duo, in the side bar under Back. */
function ChangesScreenChrome({
  navigation,
  projectName,
  refresh,
}: {
  navigation: Props['navigation'];
  projectName: string;
  refresh: () => void;
}) {
  const theme = useTranscriptTheme();
  const styles = useStyles();
  // The native header draws the title as given: the project name is masked first in Broadcast mode.
  const shownProjectName = useWasmMaskedText(projectName);
  useLayoutEffect(() => {
    navigation.setOptions({
      title: projectName.length > 0 ? `${ChangesCopy.title} · ${shownProjectName}` : ChangesCopy.title,
      headerStyle: { backgroundColor: theme.background },
      headerTintColor: theme.foreground,
      contentStyle: { backgroundColor: theme.background },
      headerRight: () => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ChangesCopy.reload}
          hitSlop={6}
          onPress={refresh}
          style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
        >
          <RefreshIcon size={18} color={theme.foreground} />
        </Pressable>
      ),
    });
  }, [navigation, projectName, shownProjectName, refresh, styles, theme]);
  // On the iPhone Duo, Reload stands in the side bar under Back; nothing here takes the keyboard.
  useStackScreenRail(
    useMemo(
      () => ({
        entries: [
          {
            key: 'reload',
            label: ChangesCopy.reload,
            icon: (size: number) => <RefreshIcon size={size} color={theme.foreground} />,
            onPress: refresh,
          },
        ],
        reserveKeyboard: false,
      }),
      [refresh, theme.foreground],
    ),
  );
  return null;
}

const useStyles = themedStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.background },
  headerButton: { width: 36, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 8,
  },
  iconButton: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  hiddenTests: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 6 },
  hiddenTestsText: { color: t.muted, fontSize: 13 },
  hiddenTestsShow: { color: t.accent, fontSize: 13, fontWeight: '500' },
  scopeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingLeft: 11,
    paddingRight: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: t.controlBorder,
  },
  scopeButtonText: { color: t.foreground, fontSize: 13.5, fontWeight: '500' },
  scopeMenu: {
    position: 'absolute',
    right: 12,
    width: 290,
    maxWidth: '92%',
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.menuBorder,
    backgroundColor: t.menu,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  scopeItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
  },
  scopeCheck: { width: 14, paddingTop: 2 },
  scopeItemText: { flex: 1, minWidth: 0, gap: 2 },
  scopeItemTitle: { color: t.menuForeground, fontSize: 14, fontWeight: '500' },
  scopeItemDetail: { color: t.muted, fontSize: 12.5, lineHeight: 17 },
  // Against a branch's and One commit's page: a back row, the filter and the list.
  scopeBack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },
  scopeFilter: {
    height: 34,
    marginHorizontal: 6,
    marginBottom: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: t.controlBorder,
    color: t.foreground,
    fontSize: 14,
  },
  scopeList: { maxHeight: 320 },
  scopeListNote: { color: t.muted, fontSize: 13, paddingHorizontal: 10, paddingVertical: 8 },
  scopeRefRow: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, gap: 2 },
  scopeRefTitle: { color: t.menuForeground, fontSize: 14 },
  listHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: ROW_HEIGHTS.listHeading,
    minWidth: 0,
  },
  listHeadingText: { color: t.foreground, fontSize: 14, fontWeight: '600' },
  baseText: { color: t.muted, fontSize: 12.5, flexShrink: 1, minWidth: 0 },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 35,
    paddingRight: 14,
    height: ROW_HEIGHTS.listItem,
    minWidth: 0,
  },
  listName: { color: t.foreground, fontSize: FILE_LIST_NAME_SIZE, flexShrink: 0, maxWidth: '50%' },
  listFolder: { color: t.muted, fontSize: FILE_LIST_DETAIL_SIZE, flexShrink: 1, minWidth: 0 },
  badge: { fontFamily: MONO_FONT, fontSize: 12, fontWeight: '700', width: 12, textAlign: 'center' },
  spacer: { flex: 1 },
  counts: { flexDirection: 'row', gap: 5 },
  count: { fontFamily: MONO_FONT, fontSize: FILE_LIST_DETAIL_SIZE },
  fileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: ROW_HEIGHTS.file,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  page: { height: ROW_HEIGHTS.page, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  fileTitle: { flex: 1, minWidth: 0 },
  fileName: { color: t.foreground, fontSize: FILE_LIST_NAME_SIZE, fontWeight: '600' },
  fileFolder: { color: t.muted, fontSize: FILE_LIST_DETAIL_SIZE, marginTop: 1 },
  gap: { paddingHorizontal: 14, height: ROW_HEIGHTS.gap, justifyContent: 'center' },
  gapText: { fontFamily: MONO_FONT, fontSize: CODE_SIZE - 0.5, lineHeight: 18 },
  line: { flexDirection: 'row', alignItems: 'stretch', height: ROW_HEIGHTS.line, paddingRight: LINE_END_PADDING },
  gutter: { flexDirection: 'row' },
  number: {
    fontFamily: MONO_FONT,
    fontSize: CODE_SIZE - 1,
    lineHeight: 19,
    width: NUMBER_WIDTH,
    paddingRight: 5,
    textAlign: 'right',
  },
  sign: { fontFamily: MONO_FONT, fontSize: CODE_SIZE, lineHeight: 19, width: SIGN_WIDTH, textAlign: 'center' },
  code: { flex: 1, fontFamily: MONO_FONT, fontSize: CODE_SIZE, lineHeight: 19, minWidth: 0 },
  measure: { position: 'absolute', top: 0, left: 0, flex: 0, opacity: 0 },
  italic: { fontStyle: 'italic' },
  note: { color: t.muted, fontSize: 13, lineHeight: ROW_HEIGHTS.note, height: ROW_HEIGHTS.note, paddingHorizontal: 16 },
  truncated: { fontSize: 12, lineHeight: 17, paddingHorizontal: 14, paddingBottom: 6 },
  centered: { alignItems: 'center', gap: 10, paddingHorizontal: 28, paddingTop: 56 },
  emptyTitle: { color: t.foreground, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  muted: { color: t.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  errorCard: { marginHorizontal: 12, marginBottom: 8 },
  emptyCard: { marginHorizontal: 12, marginTop: 12 },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: t.menu,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.menuBorder,
  },
  toastText: { color: t.menuForeground, fontSize: 13, fontWeight: '500' },
  repoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    height: ROW_HEIGHTS.repo,
    minWidth: 0,
  },
  repoName: { color: t.foreground, fontSize: 14, fontWeight: '600', flexShrink: 0 },
  repoBranch: { color: t.muted, fontSize: 12.5, flexShrink: 1, minWidth: 0 },
  repoCount: { color: t.muted, fontSize: 12.5 },
  commitBar: {
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: t.border,
    backgroundColor: t.background,
  },
  commitRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  commitInput: {
    flex: 1,
    minHeight: 38,
    maxHeight: 110,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.border,
    color: t.foreground,
    fontSize: 14,
  },
  commitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: t.neutralFill,
  },
  commitButtonText: { color: t.foreground, fontSize: 14, fontWeight: '600' },
  resultsCard: {
    padding: 10,
    gap: 6,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.border,
  },
  resultsTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultsTitle: { color: t.foreground, fontSize: 13.5, fontWeight: '600' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  resultName: { color: t.foreground, fontSize: 13, fontWeight: '600' },
  resultText: { flex: 1, fontSize: 13, lineHeight: 18 },
  smallButton: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 7,
    backgroundColor: t.neutralFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: { color: t.foreground, fontSize: 12.5, fontWeight: '600' },
}));
