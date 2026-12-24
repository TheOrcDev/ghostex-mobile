/**
 * Files: a project's file browser on the phone. The whole project folder, one folder at a
 * time as it is opened (gxserver's project-scope listing, `src/files/`), the Markdown and HTML files changed
 * last on top, a search over the whole project's file names or the words in them, with the desktop's file type
 * filter in the ⋯ menu, and per row a menu with Open and Copy Full Path, and for files Share… and, in a browser opened from an
 * agent session, Add to Session Context. Markdown and HTML open rendered in the Docs viewer, other text as source,
 * pictures, video, audio and Excalidraw drawings as a chat link opens them, and what the phone cannot show by name
 * and size in that same viewer. Nothing here changes the project.
 * Half folded like a laptop the list runs across the fold (`components/common/foldGap.tsx`): its rows, which take
 * their state from this screen, continue below the fold's band, and no row or section title is drawn on the knick, at
 * rest or while scrolling.
 * The same browser (`DocsBrowser`) fills a files pane on the iPhone Duo (`src/panes/PaneContentView.tsx`), without the
 * screen's header; a file opened there opens as from the screen, in the same full-screen viewer (a Ghostex page in
 * the Web preview).
 *
 * CDXC:Docs 2026-09-24 DECISION:
 * User: "i want also docs list in the app for folders and the docs and mds in them. implement this
 * with react native." The list is native React Native (not a bundled web page), reached from a
 * project's long-press menu and the terminal screen's menu. Its first form showed only Markdown and HTML;
 * the next decision widened it to the whole project.
 *
 * CDXC:Docs WHY:
 * Files becomes the project browser instead of a second entry, read-only: folder tree, preview, copy path and
 * search, no upload, edit or delete. It copies the desktop files list's ideas, so its labels, menu
 * and type filter are the desktop's where the phone has the same thing.
 * SEE-ALSO: apps/desktop/src/app/native_docs/files_list.rs, server/src/project_docs/project_scope.rs
 */

import { useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';

import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  BackHandler,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FoldListFrame } from '../components/common/foldGap';
import { NoticeCard } from '../components/common/NoticeCard';
import HeaderButton from '../components/common/HeaderButton';
import NoticeToast, { type Notice } from '../components/common/NoticeToast';
import NothingFound from '../components/common/NothingFound';
import { useLaptopFold } from '../components/common/verticalBar/laptopFold';
import { NO_BAR_INSETS } from '../components/common/verticalBar/layout';
import { useStackScreenRail } from '../components/common/verticalBar/stackRail';
import { useHeaderMenu, useHeaderPlacement, useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import ContextMenu, { type ContextMenuItem, type MenuAnchor } from '../components/sessions/ContextMenu';
import {
  CopyGlyph,
  EyeGlyph,
  EyeOffGlyph,
  MessagePlusGlyph,
  SearchGlyph,
  ShareGlyph,
} from '../components/sessions/icons';
import { EllipsisIcon, ExternalLinkIcon, RefreshIcon } from '../components/terminal/icons';
import { DocsCopy } from '../copy';
import { listProjectDocs, resolveDocsEntryPath } from '../docs/client';
import type { DocsEntry } from '../docs/entries';
import { FileRow, FileRowContent, FolderRow, FolderRowContent, type MeasureAnchor } from '../files/FileRows';
import {
  browserFile,
  isHiddenPath,
  recentDocsFiles,
  treeRows,
  type BrowserFile,
  type BrowserFolder,
  type TreeRow,
} from '../files/list';
import { currentMachine, useProjectDocsRpc } from '../files/machine';
import { openProjectFile } from '../files/openProjectFile';
import { failureMessage } from '../files/request';
import { rowMenuActions, type RowAction } from '../files/rowMenu';
import {
  filteredTreeRows,
  searchedFiles,
  searchProjectFiles,
  TYPE_FILTERS,
  type SearchAnswer,
  type TypeFilter,
} from '../files/search';
import { canShareFiles } from '../files/shareSheet';
import { FilesSearchBar, PickedTypes, SearchInSwitch } from '../files/FilesSearchBar';
import { MoreMatchesRow, TextMatchRow } from '../files/TextMatchRow';
import {
  searchProjectText,
  TEXT_MATCH_LIMIT,
  type SearchIn,
  type TextMatch,
  type TextSearchAnswer,
} from '../files/textSearch';
import { useProjectTree } from '../files/useProjectTree';
import { useAddToSessionContext } from '../files/useSessionContext';
import { useShareFile } from '../files/useShareFile';
import { UpdateComputerCard } from '../machines/UpdateComputerCard';
import type { RootStackParamList } from '../navigation/types';
import type { PaneBarInset } from '../panes/geometry';
import { useSettingsStore } from '../settings/store';
import { Masked } from '../broadcast/Masked';
import { useWasmMaskedText } from '../broadcast/wasmMask';


type Props = NativeStackScreenProps<RootStackParamList, 'Docs'>;

const RECENT_LIMIT = 6;
/** Typing pauses this long before the search goes out: one request per term, not per keystroke. */
const SEARCH_DELAY_MS = 300;
/** On a wide window (the unfolded iPhone Duo) the list stays one readable column, as in the design. */
const COLUMN_MAX_WIDTH = 720;
const MENU_ICON_SIZE = 14;
/** The matching lines a file first lists in a text search; the rest open under its last one. */
const LINES_PER_FILE = 5;

/** The last top level and Recently changed per project, so returning to Files shows them at once while they refresh. */
const browserCache = new Map<string, { root: readonly DocsEntry[] | null; recent: readonly BrowserFile[] }>();

type FileListRow = {
  kind: 'file';
  key: string;
  file: BrowserFile;
  depth: number;
  location: string | null;
  /** In a search for words: how many of its lines matched, on the top row of its card. */
  matchCount?: number;
};
type Row =
  | { kind: 'section'; key: string; title: string }
  | { kind: 'status'; key: string; text: string }
  /** How much a search for words found, under the switch. */
  | { kind: 'found'; key: string; text: string }
  | { kind: 'nothing'; key: string; title: string; detail: string }
  /** An empty project or a failed search, as a notice card with what to do about it. */
  | { kind: 'notice'; key: string; title: string; detail: string | null; then: 'searchAgain' | 'refresh' }
  /** The computer's Ghostex is too old to search the text in files. */
  | { kind: 'update'; key: string }
  | { kind: 'match'; key: string; file: BrowserFile; match: TextMatch; last: boolean }
  | { kind: 'moreMatches'; key: string; path: string; count: number }
  | Extract<TreeRow, { kind: 'folder' }>
  | FileListRow;

/**
 * The menu of a long-pressed row, kept while it fades out after closing; `measure` finds the row again, so the open
 * menu follows it when the window changes.
 */
type RowMenu =
  | {
      kind: 'file';
      file: BrowserFile;
      location: string | null;
      depth: number;
      anchor: MenuAnchor;
      measure: MeasureAnchor;
    }
  | {
      kind: 'folder';
      folder: BrowserFolder;
      depth: number;
      expanded: boolean;
      anchor: MenuAnchor;
      measure: MeasureAnchor;
    };

type SearchState = {
  key: string;
  names: SearchAnswer | null;
  text: TextSearchAnswer | 'tooOld' | null;
  error: string | null;
};

/** A file row outside the tree (Recently changed, search): it names its folder, or the project at the top level. */
function placedRow(key: string, file: BrowserFile, projectName: string): FileListRow {
  const slash = file.displayPath.lastIndexOf('/');
  return { kind: 'file', key, file, depth: 0, location: slash < 0 ? projectName : file.displayPath.slice(0, slash) };
}

function fileListRow(row: Extract<TreeRow, { kind: 'file' }>): FileListRow {
  return { ...row, location: null };
}

/** A text search's rows: each file with its first matching lines, and one row for the rest of them. */
function textSearchRows(
  { files, matchCount, capped }: TextSearchAnswer,
  words: string,
  projectName: string,
  showHidden: boolean,
  allLines: ReadonlySet<string>,
): Row[] {
  const shown = showHidden ? files : files.filter(({ file }) => !isHiddenPath(file.displayPath));
  if (shown.length === 0) {
    return [
      {
        kind: 'nothing',
        key: 'empty',
        title: DocsCopy.noTextMatches(words),
        detail: DocsCopy.noTextMatchesDetail,
      },
    ];
  }
  const count = showHidden ? matchCount : shown.reduce((sum, { matches }) => sum + matches.length, 0);
  const out: Row[] = [{ kind: 'found', key: 'matches', text: DocsCopy.textSearchSection(count, shown.length) }];
  for (const { file, matches } of shown) {
    out.push({ ...placedRow(`text:${file.path}`, file, projectName), matchCount: matches.length });
    // One line past the limit would cost as much room as the row that opens it.
    const listed =
      allLines.has(file.path) || matches.length <= LINES_PER_FILE + 1 ? matches : matches.slice(0, LINES_PER_FILE);
    listed.forEach((match, index) =>
      out.push({
        kind: 'match',
        key: `line:${file.path}:${index}`,
        file,
        match,
        last: index === matches.length - 1,
      }),
    );
    if (listed.length < matches.length) {
      out.push({
        kind: 'moreMatches',
        key: `more:${file.path}`,
        path: file.path,
        count: matches.length - listed.length,
      });
    }
  }
  if (capped) out.push({ kind: 'status', key: 'capped', text: DocsCopy.textSearchCapped(TEXT_MATCH_LIMIT) });
  return out;
}

export default function DocsScreen({ navigation, route }: Props) {
  return <DocsBrowser {...route.params} placement={{ kind: 'screen', navigation }} />;
}

export type DocsBrowserProps = RootStackParamList['Docs'] & {
  /**
   * The Files screen, whose header and side bar take Refresh and the Files menu, or a files pane on the iPhone Duo
   *, which pulls to refresh. Both open a file in the full-screen viewer, and a Ghostex page in the Web preview
   * (`openComputerPage`). A pane's search row and its failure card
   * keep off a book fold by `controlInset`; the file list may run across it.
   */
  placement:
    | { kind: 'screen'; navigation: Props['navigation'] }
    | {
        kind: 'pane';
        navigation: Pick<NativeStackNavigationProp<RootStackParamList>, 'push' | 'navigate'>;
        controlInset: PaneBarInset;
      };
};

/** The file browser: the Files screen's body, and a files pane's without the screen's chrome. */
export function DocsBrowser({ machineId, projectId, projectName, projectPath, session, placement }: DocsBrowserProps) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const inPane = placement.kind === 'pane';
  const { navigation } = placement;
  const controlColumn =
    placement.kind === 'pane'
      ? [styles.column, { paddingLeft: placement.controlInset.left, paddingRight: placement.controlInset.right }]
      : styles.column;
  const safeArea = useSafeAreaInsets();
  const bottomInset = inPane ? 0 : safeArea.bottom;
  // The list reaches under the iPhone Duo's side bar, its rows keep clear of it. A pane is clear of the
  // side bar, and half folded like a laptop it ends above the fold, so its rows need no fold gap.
  const listEdges = useScrollToBarEdges(styles.listContent, inPane ? NO_BAR_INSETS : null);
  const laptopFold = useLaptopFold();
  const rpc = useProjectDocsRpc(machineId);
  const cacheKey = `${machineId}\u0000${projectId}`;
  const [cached] = useState(() => browserCache.get(cacheKey) ?? null);
  const tree = useProjectTree(rpc, projectId, cached?.root ?? null);
  const { folders, expanded } = tree;
  const showHidden = useSettingsStore((state) => state.settings.showHiddenFiles);
  const [recent, setRecent] = useState<readonly BrowserFile[]>(cached?.recent ?? []);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [recentRun, setRecentRun] = useState(0);
  const [query, setQuery] = useState('');
  const [searchIn, setSearchIn] = useState<SearchIn>('names');
  const [searchFocused, setSearchFocused] = useState(false);
  // On a phone with its header on top, the search row takes the header's place while searching. In a pane, and where
  // the iPhone Duo keeps the header beside its status items, the field stands in the page instead.
  const headerOnTop = useHeaderPlacement().kind === 'top';
  const searchTakesHeader = !inPane && headerOnTop;
  const [searchOpen, setSearchOpen] = useState(false);
  const searchOnTop = searchTakesHeader && searchOpen;
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeSearch = useCallback(() => {
    setQuery('');
    setSearchIn('names');
    setSearchOpen(false);
  }, []);
  // Android's Back ends the search first, as the row's own arrow does.
  useFocusEffect(
    useCallback(() => {
      if (!searchOnTop) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        closeSearch();
        return true;
      });
      return () => subscription.remove();
    }, [closeSearch, searchOnTop]),
  );
  /** Text search: the files whose every matching line is listed. */
  const [allLines, setAllLines] = useState<ReadonlySet<string>>(() => new Set());
  const [types, setTypes] = useState<readonly TypeFilter[]>([]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [search, setSearch] = useState<SearchState | null>(null);
  const [searchRun, setSearchRun] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<{ menu: RowMenu; open: boolean } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeCounter = useRef(0);

  const showNotice = useCallback((message: string, error: boolean, title?: string, lasting = false) => {
    noticeCounter.current += 1;
    setNotice({
      id: noticeCounter.current,
      message,
      error,
      ...(title !== undefined ? { title } : {}),
      ...(lasting ? { lasting } : {}),
    });
  }, []);
  // Ends a lasting notice (a file being fetched); a notice shown meanwhile stays.
  const clearNotice = useCallback(() => setNotice((current) => (current?.lasting === true ? null : current)), []);
  // Share…: the file fetched under a progress notice, then the share sheet.
  const { share: shareFile, sharing } = useShareFile(rpc, projectId, { show: showNotice, clear: clearNotice });

  // Reference in Session: the file's context text into the input of the session Files was opened from, never sent.
  const addToSessionContext = useAddToSessionContext(rpc, machineId, projectId, session, showNotice);

  // Recently changed: the Markdown and HTML files the Docs listing names, newest first, as Files showed them before.
  // `recentRun` lists them again on Refresh.
  useEffect(() => {
    let ignore = false;
    void (async () => {
      try {
        const entries = await listProjectDocs(currentMachine(machineId), projectId);
        if (ignore) return;
        setRecent(recentDocsFiles(entries, RECENT_LIMIT));
        setRecentError(null);
      } catch (failure) {
        if (!ignore) setRecentError(failureMessage(failure));
      }
    })();
    return () => {
      ignore = true;
    };
  }, [machineId, projectId, recentRun]);

  const rootEntries = folders.get('')?.entries ?? null;
  useEffect(() => {
    browserCache.set(cacheKey, { root: rootEntries, recent });
  }, [cacheKey, recent, rootEntries]);

  // The project-wide search, and the type filter's listing when only types are picked.
  const trimmed = query.trim();
  // With nothing typed there is no text to look for: picked types then list their files, on either side of the switch.
  const searchingIn: SearchIn = trimmed.length === 0 ? 'names' : searchIn;
  const searchKey =
    trimmed.length === 0 && types.length === 0 ? null : `${trimmed}\u0000${types.join(',')}\u0000${searchingIn}`;
  useEffect(() => {
    if (searchKey === null) return undefined;
    const [term = '', picked = '', where = 'names'] = searchKey.split('\u0000');
    const pickedTypes = TYPE_FILTERS.map((filter) => filter.id).filter((id) => picked.split(',').includes(id));
    let ignore = false;
    // Waits until typing pauses (SEARCH_DELAY_MS), so a term goes out once rather than for every keystroke.
    const timer = setTimeout(() => {
      const request =
        where === 'text'
          ? searchProjectText(rpc, projectId, term, pickedTypes).then((text) => ({ names: null, text }))
          : searchProjectFiles(rpc, projectId, term, pickedTypes).then((names) => ({ names, text: null }));
      request.then(
        (answer) => {
          if (!ignore) setSearch({ key: searchKey, ...answer, error: null });
        },
        (failure: unknown) => {
          if (!ignore) setSearch({ key: searchKey, names: null, text: null, error: failureMessage(failure) });
        },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [projectId, rpc, searchKey, searchRun]);
  const searched = search !== null && search.key === searchKey ? search : null;

  const refreshTree = tree.refresh;
  const refresh = useCallback(() => {
    refreshTree();
    setRecentRun((run) => run + 1);
    setSearchRun((run) => run + 1);
  }, [refreshTree]);

  // Copy Full Path: the full path on the computer, not the path in the project.
  const copyPath = useCallback(
    (entryPath: string) => {
      void (async () => {
        try {
          const path = await resolveDocsEntryPath(currentMachine(machineId), projectId, projectPath, entryPath);
          await Clipboard.setStringAsync(path);
          showNotice(path, false, DocsCopy.pathCopied);
        } catch (failure) {
          showNotice(failureMessage(failure), true, DocsCopy.copyFailed);
        }
      })();
    },
    [machineId, projectId, projectPath, showNotice],
  );

  // Opens a file where the phone shows it (`openProjectFile`), at `line` for a line of a text search. A browser
  // opened from an agent session hands that session on, for the preview's Reference in Session.
  const openFile = useCallback(
    (file: BrowserFile, line?: number) => {
      if (opening !== null) return;
      setOpening(file.path);
      void (async () => {
        try {
          const path = await resolveDocsEntryPath(currentMachine(machineId), projectId, projectPath, file.path);
          await openProjectFile(navigation, {
            machineId,
            projectId,
            projectPath,
            entryPath: file.path,
            path,
            size: file.size,
            ...(session !== undefined ? { session } : {}),
            ...(line !== undefined ? { line } : {}),
          });
        } catch (failure) {
          showNotice(failureMessage(failure), true, DocsCopy.openFailed);
        } finally {
          setOpening(null);
        }
      })();
    },
    [machineId, navigation, opening, projectId, projectPath, session, showNotice],
  );

  const filtering = trimmed.length === 0 && types.length > 0;
  const toggleTreeFolder = tree.toggleFolder;
  const retryFolder = tree.retryFolder;
  const toggleFolder = useCallback(
    (path: string) => {
      if (!filtering) {
        toggleTreeFolder(path);
        return;
      }
      setCollapsed((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
    },
    [filtering, toggleTreeFolder],
  );

  const openFileMenu = useCallback(
    (file: BrowserFile, location: string | null, depth: number, anchor: MenuAnchor, measure: MeasureAnchor) =>
      setRowMenu({ menu: { kind: 'file', file, location, depth, anchor, measure }, open: true }),
    [],
  );
  const openFolderMenu = useCallback(
    (folder: BrowserFolder, depth: number, expanded: boolean, anchor: MenuAnchor, measure: MeasureAnchor) =>
      setRowMenu({ menu: { kind: 'folder', folder, depth, expanded, anchor, measure }, open: true }),
    [],
  );

  // An open row menu stays at its row when the window changes (the iPhone rotating, the Duo unfolding): the row is
  // measured again where it stands now, and the menu stays open. Measured in a layout effect when the window's new
  // size is committed (before that frame is painted), and again in the held row's own layout callback whenever the
  // list lays it out later; no timer guesses.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // The follow callback stays the same function (the effect below runs on window changes only) and reads the menu
  // committed last; set here, before that effect and before any layout callback of this commit.
  const openMenu = useRef(rowMenu);
  useLayoutEffect(() => {
    openMenu.current = rowMenu;
  }, [rowMenu]);
  const followRowMenu = useCallback(() => {
    const row = openMenu.current;
    if (row?.open !== true) return;
    row.menu.measure((anchor) =>
      setRowMenu((current) =>
        current?.open === true && current.menu.measure === row.menu.measure
          ? { ...current, menu: { ...current.menu, anchor } }
          : current,
      ),
    );
  }, []);
  // Prevents the visible jump of an open menu painted for one frame at its row's place in the old window.
  useLayoutEffect(() => {
    followRowMenu();
  }, [followRowMenu, windowHeight, windowWidth]);

  const rows = useMemo<Row[]>(() => {
    if (searchKey !== null) {
      if (searched === null) return [{ kind: 'status', key: 'searching', text: DocsCopy.searching }];
      if (searched.text === 'tooOld') return [{ kind: 'update', key: 'update' }];
      if (searched.text !== null) return textSearchRows(searched.text, trimmed, projectName, showHidden, allLines);
      if (searched.names === null) {
        return [
          {
            kind: 'notice',
            key: 'search-error',
            title: DocsCopy.searchFailed,
            detail: searched.error,
            then: 'searchAgain',
          },
        ];
      }
      const { entries, truncated, incomplete } = searched.names;
      const files = searchedFiles(entries, showHidden);
      const out: Row[] = [];
      const empty: Row | null =
        files.length === 0
          ? {
              kind: 'nothing',
              key: 'empty',
              title: filtering ? DocsCopy.noTypeMatches : DocsCopy.noMatches(trimmed),
              detail: incomplete
                ? DocsCopy.searchIncompleteDetail
                : filtering
                  ? DocsCopy.noTypeMatchesDetail
                  : DocsCopy.noMatchesDetail,
            }
          : null;
      if (filtering) {
        if (empty !== null) out.push(empty);
        else if (truncated) out.push({ kind: 'status', key: 'truncated', text: DocsCopy.filterTruncated });
        for (const row of filteredTreeRows(files, collapsed)) out.push(row.kind === 'file' ? fileListRow(row) : row);
        return out;
      }
      if (empty !== null) return [empty];
      out.push({ kind: 'found', key: 'matches', text: DocsCopy.searchSection(files.length) });
      for (const entry of files) out.push(placedRow(`match:${entry.path}`, browserFile(entry), projectName));
      if (truncated) out.push({ kind: 'status', key: 'truncated', text: DocsCopy.searchTruncated });
      return out;
    }
    const out: Row[] = [];
    const recentShown = showHidden ? recent : recent.filter((file) => !isHiddenPath(file.displayPath));
    if (recentShown.length > 0 || recentError !== null) {
      out.push({ kind: 'section', key: 'recent', title: DocsCopy.recentSection });
      for (const file of recentShown) out.push(placedRow(`recent:${file.path}`, file, projectName));
      if (recentError !== null) out.push({ kind: 'status', key: 'recent-error', text: recentError });
      out.push({ kind: 'section', key: 'folders', title: DocsCopy.allFiles });
    }
    const listed = treeRows(folders, expanded, showHidden);
    for (const row of listed) out.push(row.kind === 'file' ? fileListRow(row) : row);
    const root = folders.get('');
    if ((root?.entries ?? null) === null) {
      if ((root?.error ?? null) === null) out.push({ kind: 'status', key: 'loading', text: DocsCopy.loading });
    } else if (listed.length === 0) {
      out.push({
        kind: 'notice',
        key: 'no-files',
        title: DocsCopy.noFiles,
        detail: DocsCopy.noFilesDetail,
        then: 'refresh',
      });
    }
    return out;
  }, [
    allLines,
    collapsed,
    expanded,
    filtering,
    folders,
    projectName,
    recent,
    recentError,
    searchKey,
    searched,
    showHidden,
    trimmed,
  ]);

  const heldPath =
    rowMenu === null || !rowMenu.open
      ? null
      : rowMenu.menu.kind === 'file'
        ? rowMenu.menu.file.path
        : rowMenu.menu.folder.path;
  const renderRow = useCallback(
    ({ item }: { item: Row }) => {
      switch (item.kind) {
        case 'section':
          return (
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {item.title}
            </Text>
          );
        case 'status':
          return (
            <Text style={styles.status}>
              <Masked text={item.text} />
            </Text>
          );
        case 'found':
          return (
            <Text style={styles.found} accessibilityLiveRegion="polite">
              {item.text}
            </Text>
          );
        case 'nothing':
          return <NothingFound title={item.title} detail={item.detail} />;
        case 'notice':
          return (
            <NoticeCard
              icon={item.then === 'searchAgain' ? undefined : 'folder'}
              tone={item.then === 'searchAgain' ? 'error' : 'neutral'}
              title={item.title}
              detail={item.detail}
              action={
                item.then === 'searchAgain'
                  ? { label: DocsCopy.tryAgain, onPress: () => setSearchRun((run) => run + 1) }
                  : { label: DocsCopy.refresh, onPress: refresh }
              }
              style={styles.noticeCard}
            />
          );
        case 'update':
          return (
            <View style={styles.noticeCard}>
              <UpdateComputerCard machineId={machineId} detail={DocsCopy.textSearchOldDetail} />
            </View>
          );
        case 'match':
          return <TextMatchRow file={item.file} match={item.match} last={item.last} onOpen={openFile} />;
        case 'moreMatches':
          return (
            <MoreMatchesRow
              count={item.count}
              onPress={() => setAllLines((current) => new Set(current).add(item.path))}
            />
          );
        case 'folder':
          return (
            <FolderRow
              folder={item.folder}
              depth={item.depth}
              expanded={item.expanded}
              loading={item.loading}
              error={item.error}
              held={heldPath === item.folder.path}
              onToggle={toggleFolder}
              onRetry={retryFolder}
              onMenu={openFolderMenu}
              onHeldLayout={followRowMenu}
              onCopyPath={copyPath}
            />
          );
        case 'file':
          return (
            <FileRow
              file={item.file}
              depth={item.depth}
              location={item.location}
              matchCount={item.matchCount}
              opening={opening === item.file.path}
              held={heldPath === item.file.path}
              onOpen={openFile}
              onMenu={openFileMenu}
              onHeldLayout={followRowMenu}
              onCopyPath={copyPath}
            />
          );
      }
    },
    [
      copyPath,
      followRowMenu,
      heldPath,
      machineId,
      openFile,
      openFileMenu,
      openFolderMenu,
      opening,
      refresh,
      retryFolder,
      toggleFolder,
      styles,
    ],
  );

  const pickType = (type: TypeFilter | null) => {
    setTypes((current) =>
      type === null ? [] : current.includes(type) ? current.filter((id) => id !== type) : [...current, type],
    );
    setCollapsed(new Set());
  };
  const typeItems: ContextMenuItem[] = [
    { kind: 'heading', key: 'types', label: DocsCopy.filterByType },
    {
      kind: 'item',
      key: 'all',
      label: DocsCopy.allFiles,
      selected: types.length === 0,
      onPress: () => pickType(null),
    },
    ...TYPE_FILTERS.map((filter): ContextMenuItem => ({
      kind: 'item',
      key: filter.id,
      label: DocsCopy.typeFilterLabels[filter.id],
      selected: types.includes(filter.id),
      onPress: () => pickType(filter.id),
    })),
  ];
  const pickedLabels = types.map((type) => DocsCopy.typeFilterLabels[type]);

  const closeRowMenu = () => setRowMenu((current) => (current === null ? null : { ...current, open: false }));
  const menu = rowMenu?.menu ?? null;
  // Files: Open, Copy Full Path, Reference in Session, Share…; folders: Copy Full Path. Nothing that changes the
  // project.
  const rowMenuItem = (action: RowAction, row: RowMenu): ContextMenuItem => {
    const pick = (run: () => void) => () => {
      closeRowMenu();
      run();
    };
    switch (action) {
      case 'open':
        return {
          kind: 'item',
          key: action,
          label: DocsCopy.open,
          icon: <ExternalLinkIcon size={MENU_ICON_SIZE} color={appearance.foreground} />,
          onPress: pick(() => row.kind === 'file' && openFile(row.file)),
        };
      case 'copyPath':
        return {
          kind: 'item',
          key: action,
          label: DocsCopy.copyFullPath,
          icon: <CopyGlyph size={MENU_ICON_SIZE} color={appearance.foreground} />,
          onPress: pick(() => copyPath(row.kind === 'file' ? row.file.path : row.folder.path)),
        };
      case 'addToSessionContext':
        return {
          kind: 'item',
          key: action,
          label: DocsCopy.addToSessionContext,
          icon: <MessagePlusGlyph size={MENU_ICON_SIZE} color={appearance.foreground} />,
          onPress: pick(() => row.kind === 'file' && addToSessionContext?.(row.file)),
        };
      case 'share':
        return {
          kind: 'item',
          key: action,
          label: DocsCopy.share,
          icon: <ShareGlyph size={MENU_ICON_SIZE} color={appearance.foreground} />,
          disabled: sharing,
          onPress: pick(() => row.kind === 'file' && shareFile(row.file)),
        };
    }
  };
  const rowMenuItems: ContextMenuItem[] =
    menu === null
      ? []
      : rowMenuActions(menu.kind, { sessionContext: addToSessionContext !== null, share: canShareFiles }).map(
          (action) => rowMenuItem(action, menu),
        );
  const menuShownPath = menu === null ? '' : menu.kind === 'file' ? menu.file.displayPath : menu.folder.displayPath;
  const menuFolder = menuShownPath.includes('/') ? menuShownPath.slice(0, menuShownPath.lastIndexOf('/')) : '';
  // The pressed row, lifted above the dimmed list (the design): a tap on a file's opens it.
  const liftedRow =
    menu === null
      ? undefined
      : menu.kind === 'file'
        ? {
            content: <FileRowContent file={menu.file} depth={menu.depth} location={menu.location} opening={false} />,
            accessibilityLabel: DocsCopy.openFile(menu.file.name),
            onPress: () => {
              closeRowMenu();
              openFile(menu.file);
            },
          }
        : {
            content: (
              <FolderRowContent
                folder={menu.folder}
                depth={menu.depth}
                expanded={menu.expanded}
                loading={false}
                error={null}
              />
            ),
            accessibilityLabel: menu.folder.name,
            onPress: closeRowMenu,
          };

  const rootError = folders.get('')?.error ?? null;
  const rootLoading = folders.get('')?.loading ?? false;

  return (
    <View style={styles.screen}>
      <View style={[controlColumn, searchOnTop && { paddingTop: safeArea.top }]}>
        {searchOnTop ? (
          <FilesSearchBar query={query} onChange={setQuery} onBack={closeSearch} />
        ) : searchTakesHeader ? null : (
          <View style={styles.searchLine}>
            <View style={styles.searchField}>
              <FilesSearchBar query={query} onChange={setQuery} onFocusChange={setSearchFocused} />
            </View>
            {inPane ? <PaneMenuButton refresh={refresh} projectName={projectName} typeItems={typeItems} /> : null}
          </View>
        )}
        {searchOnTop || searchFocused || query.length > 0 || searchIn === 'text' ? (
          <SearchInSwitch value={searchIn} onChange={setSearchIn} />
        ) : null}
        {types.length > 0 ? (
          <PickedTypes text={DocsCopy.filterShowing(pickedLabels)} onClear={() => pickType(null)} />
        ) : null}
      </View>
      {rootError !== null && searchKey === null ? (
        <View style={controlColumn}>
          {failureMessage(rootError) === DocsCopy.oldCli ? (
            // A Ghostex too old to list files: an update card, not a read error whose Try again can't help.
            <View style={styles.errorCard}>
              <UpdateComputerCard machineId={machineId} detail={DocsCopy.oldCliDetail} />
            </View>
          ) : (
            <NoticeCard
              tone="error"
              title={DocsCopy.listFailed}
              detail={failureMessage(rootError)}
              action={{ label: DocsCopy.tryAgain, onPress: refresh }}
              style={styles.errorCard}
            />
          )}
        </View>
      ) : null}
      <FoldListFrame fold={inPane ? null : laptopFold}>
        <FlatList
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={renderRow}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          style={listEdges.scroll}
          contentContainerStyle={[
            styles.listContent,
            styles.column,
            listEdges.content,
            { paddingBottom: bottomInset + 24 },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={rootLoading && rootEntries !== null}
              onRefresh={refresh}
              tintColor={appearance.muted}
            />
          }
          initialNumToRender={30}
          windowSize={11}
        />
      </FoldListFrame>
      {placement.kind === 'screen' ? (
        <DocsScreenChrome
          navigation={placement.navigation}
          projectName={projectName}
          refresh={refresh}
          typeItems={typeItems}
          onSearch={searchTakesHeader ? openSearch : null}
          hidden={searchOnTop}
        />
      ) : null}
      <ContextMenu
        visible={rowMenu?.open === true}
        title={menu === null ? '' : menu.kind === 'file' ? menu.file.name : menu.folder.name}
        subtitle={menuFolder.length > 0 ? `${projectName}/${menuFolder}` : projectName}
        items={rowMenuItems}
        onClose={closeRowMenu}
        rowAnchor={menu?.anchor}
        lifted={liftedRow}
      />
      <NoticeToast notice={notice} bottom={bottomInset + 16} />
    </View>
  );
}

/** The Files menu's rows: Refresh, the hidden files switch and the file types to list. */
function useFilesMenuItems(refresh: () => void, typeItems: ContextMenuItem[], close: () => void): ContextMenuItem[] {
  const appearance = useAppearance();
  const showHidden = useSettingsStore((state) => state.settings.showHiddenFiles);
  const settingsHydrated = useSettingsStore((state) => state.hydrated);
  const setSetting = useSettingsStore((state) => state.setSetting);
  return [
    {
      kind: 'item',
      key: 'refresh',
      label: DocsCopy.refresh,
      icon: <RefreshIcon size={MENU_ICON_SIZE} color={appearance.foreground} />,
      onPress: () => {
        close();
        refresh();
      },
    },
    {
      kind: 'item',
      key: 'hidden',
      label: DocsCopy.showHiddenFiles,
      icon: showHidden ? (
        <EyeGlyph size={MENU_ICON_SIZE} color={appearance.foreground} />
      ) : (
        <EyeOffGlyph size={MENU_ICON_SIZE} color={appearance.foreground} />
      ),
      selected: showHidden,
      disabled: !settingsHydrated,
      onPress: () => {
        close();
        setSetting('showHiddenFiles', !showHidden);
      },
    },
    { kind: 'separator', key: 'before-types' },
    // Several types can be picked, so the menu stays open while they are.
    ...typeItems,
  ];
}

type FilesMenuProps = { projectName: string; refresh: () => void; typeItems: ContextMenuItem[] };

/** The Files menu of a files pane on the iPhone Duo, which has no header: a ⋯ beside the search field. */
function PaneMenuButton({ projectName, refresh, typeItems }: FilesMenuProps) {
  const appearance = useAppearance();
  const menu = useHeaderMenu();
  const close = () => menu.setVisible(false);
  const items = useFilesMenuItems(refresh, typeItems, close);
  return (
    <>
      <View style={paneStyles.menuButton}>
        <HeaderButton
          label={DocsCopy.filesMenu}
          onPress={() => menu.open()}
          buttonRef={menu.buttonRef}
          icon={<EllipsisIcon size={18} color={appearance.foreground} />}
        />
      </View>
      <ContextMenu
        visible={menu.visible}
        title={DocsCopy.listTitle}
        subtitle={projectName}
        items={items}
        onClose={close}
        anchor={menu.anchor}
      />
    </>
  );
}

/** The Files screen's title, Search and the Files menu, in its header or, on the iPhone Duo, in the side bar. */
function DocsScreenChrome({
  navigation,
  projectName,
  refresh,
  typeItems,
  onSearch,
  hidden,
}: FilesMenuProps & {
  navigation: Props['navigation'];
  /** Puts the search row in the header's place; null where the search field stands in the page. */
  onSearch: (() => void) | null;
  /** The search row stands in the header's place. */
  hidden: boolean;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const headerMenu = useHeaderMenu();
  const openHeaderMenu = headerMenu.open;
  // The native header draws the title as given: the project name is masked first in Broadcast mode.
  const shownProjectName = useWasmMaskedText(projectName);
  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: !hidden,
      title: projectName.length > 0 ? `${DocsCopy.listTitle} · ${shownProjectName}` : DocsCopy.listTitle,
      headerRight: () => (
        <View style={styles.headerButtons}>
          {onSearch === null ? null : (
            <HeaderButton
              label={DocsCopy.searchPlaceholder}
              onPress={onSearch}
              icon={<SearchGlyph size={19} color={appearance.foreground} />}
            />
          )}
          <HeaderButton
            label={DocsCopy.filesMenu}
            onPress={() => openHeaderMenu()}
            buttonRef={headerMenu.buttonRef}
            icon={<EllipsisIcon size={18} color={appearance.foreground} />}
          />
        </View>
      ),
    });
  }, [
    headerMenu.buttonRef,
    hidden,
    navigation,
    onSearch,
    openHeaderMenu,
    projectName,
    shownProjectName,
    styles,
    appearance,
  ]);
  // On the iPhone Duo the same menu stands in the side bar under Back; the search field takes the keyboard.
  useStackScreenRail(
    useMemo(
      () => ({
        entries: [
          {
            key: 'files-menu',
            label: DocsCopy.filesMenu,
            icon: (size: number) => <EllipsisIcon size={size} color={appearance.foreground} />,
            onPress: openHeaderMenu,
          },
        ],
        reserveKeyboard: true,
      }),
      [openHeaderMenu, appearance],
    ),
  );
  const close = () => headerMenu.setVisible(false);
  const items = useFilesMenuItems(refresh, typeItems, close);
  return (
    <ContextMenu
      visible={headerMenu.visible}
      title={DocsCopy.listTitle}
      subtitle={projectName}
      items={items}
      onClose={close}
      anchor={headerMenu.anchor}
    />
  );
}

const paneStyles = StyleSheet.create({ menuButton: { marginLeft: -4, marginRight: 8, marginTop: 4 } });

const createStyles = (appearance: Appearance) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: appearance.background },
  column: { width: '100%', maxWidth: COLUMN_MAX_WIDTH, alignSelf: 'center' },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  searchLine: { flexDirection: 'row', alignItems: 'center' },
  searchField: { flex: 1, minWidth: 0 },
  listContent: { paddingTop: 4 },
  sectionTitle: {
    color: appearance.muted,
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
  },
  found: { color: appearance.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 9 },
  status: { color: appearance.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 16, paddingVertical: 10 },
  errorCard: { margin: 12 },
  noticeCard: { marginHorizontal: 12, marginVertical: 8 },
});
