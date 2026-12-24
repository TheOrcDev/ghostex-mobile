/**
 * The project file browser's rows: folders with their open state, files with their kind's icon, name, folder
 * (in Recently changed and search results) and last change. A tap opens a file or opens and closes a folder; a
 * long press opens the row's menu at the row, with a way to measure the row again; while its menu is open
 * the row reports each new layout of its own (`onHeldLayout`), so the open menu follows it when the window changes
 * and the list lays its rows out again; VoiceOver offers Copy Full Path on every row.
 * Metrics are the phone's Files list's (44 pt rows, 15 pt names, 16 pt per level) as in the design.
 */

import { useMemo, memo, useRef } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { REMOTE_SCREEN_ICONS } from '../assets/tablerIcons.generated';
import { useWasmMaskedText } from '../broadcast/wasmMask';
import { DocsCopy } from '../copy';
import { extensionOf } from '../docs/paths';
import { measureInWindow } from '../components/common/measureInWindow';
import type { MenuAnchor } from '../components/sessions/ContextMenu';
import {
  BinaryGlyph,
  ChevronRightGlyph,
  FileCodeGlyph,
  FileGlyph,
  FolderGlyph,
  FolderOpenGlyph,
  NoteGlyph,
  PhotoGlyph,
  WorldGlyph,
} from '../components/sessions/icons';
import { FILE_LIST_DETAIL_SIZE, FILE_LIST_NAME_SIZE } from '../docs/textSizes';

import { GhostexStrokeWidth } from '../theme/palette';
import type { BrowserFile, BrowserFolder } from './list';
import { fileKind } from './preview';
import { MATCH_CARD_RADIUS } from './TextMatchRow';

const INDENT = 16;
/** A file in the tree sits past its folders' arrow, so its icon lines up with theirs. */
const ARROW_SPACE = 20;
const ICON_SIZE = 16;
const COPY_PATH_ACTION = 'copyPath';
const ROW_ACTIONS = [{ name: COPY_PATH_ACTION, label: DocsCopy.copyFullPath }];

/** When a file last changed, as the Files list has always said it. */
export function relativeTime(timestamp: number | null): string {
  if (timestamp === null) return '';
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000);
  if (seconds < 60) return DocsCopy.justNow;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return DocsCopy.minutesAgo(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return DocsCopy.hoursAgo(hours);
  const days = Math.floor(hours / 24);
  if (days < 30) return DocsCopy.daysAgo(days);
  return new Date(timestamp).toLocaleDateString();
}

const PRESENTATION_EXTENSIONS = new Set(['key', 'ppt', 'pptx', 'odp']);
const SPREADSHEET_EXTENSIONS = new Set(['xlsx', 'xls', 'csv', 'tsv', 'numbers', 'ods']);
const ARCHIVE_EXTENSIONS = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', '7z', 'rar']);
const PLAIN_TEXT_EXTENSIONS = new Set(['txt', 'text', 'rtf', 'log', 'pages', 'doc', 'docx', 'odt']);

/**
 * A file's icon by its kind, shared by the project Files view and Remote screen's Files sheet:
 * PDF, presentation, spreadsheet, video, archive, plain text, Markdown, HTML, picture, code, binary.
 */
export function FileKindIcon({ name, size, color }: { name: string; size: number; color?: string }) {
  const appearance = useAppearance();
  const ink = color ?? appearance.foreground;
  const ext = extensionOf(name);
  if (ext === 'pdf') {
    const Icon = REMOTE_SCREEN_ICONS['file-type-pdf'];
    return Icon !== undefined ? <Icon size={size} color={ink} strokeWidth={1.7} /> : <BinaryGlyph size={size} color={ink} />;
  }
  if (PRESENTATION_EXTENSIONS.has(ext)) {
    const Icon = REMOTE_SCREEN_ICONS.presentation;
    return Icon !== undefined ? <Icon size={size} color={ink} strokeWidth={1.7} /> : <BinaryGlyph size={size} color={ink} />;
  }
  if (SPREADSHEET_EXTENSIONS.has(ext)) {
    const Icon = REMOTE_SCREEN_ICONS['file-spreadsheet'];
    return Icon !== undefined ? <Icon size={size} color={ink} strokeWidth={1.7} /> : <BinaryGlyph size={size} color={ink} />;
  }
  if (ARCHIVE_EXTENSIONS.has(ext)) {
    const Icon = REMOTE_SCREEN_ICONS['file-zip'];
    return Icon !== undefined ? <Icon size={size} color={ink} strokeWidth={1.7} /> : <BinaryGlyph size={size} color={ink} />;
  }
  if (PLAIN_TEXT_EXTENSIONS.has(ext)) {
    const Icon = REMOTE_SCREEN_ICONS['file-text'];
    return Icon !== undefined ? <Icon size={size} color={ink} strokeWidth={1.7} /> : <FileGlyph size={size} color={ink} />;
  }
  switch (fileKind(name)) {
    case 'markdown':
      return <NoteGlyph size={size} color={ink} />;
    case 'html':
      return <WorldGlyph size={size} color={color ?? appearance.accent} />;
    case 'image':
      return <PhotoGlyph size={size} color={ink} />;
    case 'video': {
      const Icon = REMOTE_SCREEN_ICONS.movie;
      return Icon !== undefined ? <Icon size={size} color={ink} strokeWidth={1.7} /> : <BinaryGlyph size={size} color={ink} />;
    }
    case 'audio': {
      const Icon = REMOTE_SCREEN_ICONS.music;
      return <Icon size={size} color={ink} strokeWidth={1.7} />;
    }
    case 'binary':
      return <BinaryGlyph size={size} color={ink} />;
    case 'source':
      return <FileCodeGlyph size={size} color={ink} />;
    case 'other':
      return <FileGlyph size={size} color={ink} />;
  }
}

/** A file row's content; drawn again, lifted, above its menu. */
export function FileRowContent({
  file,
  depth,
  location,
  opening,
}: {
  file: BrowserFile;
  depth: number;
  /** Its folder, where the row stands outside the tree (Recently changed, search); null in the tree. */
  location: string | null;
  opening: boolean;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const shownName = useWasmMaskedText(file.name);
  const shownLocation = useWasmMaskedText(location ?? '');
  return (
    <View style={[styles.row, { paddingLeft: 12 + depth * INDENT + (location === null ? ARROW_SPACE : 0) }]}>
      <FileKindIcon name={file.name} size={ICON_SIZE} />
      <View style={styles.text}>
        <Text style={styles.fileName} numberOfLines={1}>
          {shownName}
        </Text>
        {location !== null && shownLocation.length > 0 ? (
          <Text style={styles.location} numberOfLines={1}>
            {shownLocation}
          </Text>
        ) : null}
      </View>
      {opening ? (
        <ActivityIndicator size="small" color={appearance.muted} accessibilityLabel={DocsCopy.opening} />
      ) : (
        <Text style={styles.meta}>{relativeTime(file.modifiedAt)}</Text>
      )}
    </View>
  );
}

/** The top of a found file's card in a search for words: its icon, name, folder and how many of its lines matched. */
function MatchedFileContent({ file, location, count, opening }: { file: BrowserFile; location: string; count: number; opening: boolean }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const shownName = useWasmMaskedText(file.name);
  const shownLocation = useWasmMaskedText(location);
  return (
    <View style={styles.cardRow}>
      <View style={styles.tile}>
        <FileKindIcon name={file.name} size={15} />
      </View>
      <Text style={styles.cardNames} numberOfLines={1}>
        <Text style={styles.cardName}>{shownName}</Text>
        <Text style={styles.cardFolder}>{`  ${shownLocation}`}</Text>
      </Text>
      {opening ? (
        <ActivityIndicator size="small" color={appearance.muted} accessibilityLabel={DocsCopy.opening} />
      ) : (
        <Text style={styles.count}>{count}</Text>
      )}
    </View>
  );
}

/** A folder row's content; drawn again, lifted, above its menu. */
export function FolderRowContent({
  folder,
  depth,
  expanded,
  loading,
  error,
  onRetry,
}: {
  folder: BrowserFolder;
  depth: number;
  expanded: boolean;
  loading: boolean;
  error: string | null;
  /** A failed folder's small Try again at the row's end (a full notice card would not fit in the tree). */
  onRetry?: (path: string) => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const shownFolderName = useWasmMaskedText(folder.name);
  const shownError = useWasmMaskedText(error ?? '');
  return (
    <View style={[styles.row, { paddingLeft: 12 + depth * INDENT }]}>
      <ChevronRightGlyph size={14} color={appearance.muted} rotated={expanded} />
      {expanded ? (
        <FolderOpenGlyph size={ICON_SIZE} color={appearance.muted} />
      ) : (
        <FolderGlyph size={ICON_SIZE} color={appearance.muted} />
      )}
      <View style={styles.text}>
        <Text style={styles.folderName} numberOfLines={1}>
          {shownFolderName}
        </Text>
        {error !== null ? (
          <Text style={styles.error} numberOfLines={2}>
            {DocsCopy.folderFailed(shownError)}
          </Text>
        ) : null}
      </View>
      {loading ? (
        <ActivityIndicator size="small" color={appearance.muted} accessibilityLabel={DocsCopy.folderLoading} />
      ) : error !== null && onRetry !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={DocsCopy.tryAgain}
          hitSlop={6}
          onPress={() => onRetry(folder.path)}
          style={({ pressed }) => [
            styles.retry,
            { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
          ]}
        >
          <Text style={styles.retryLabel}>{DocsCopy.tryAgain}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Measures a row (or a control) where it stands now in the window; nothing once it is no longer mounted. */
export type MeasureAnchor = (onFrame: (frame: MenuAnchor) => void) => void;

/** A file row: a tap opens the file, a long press its menu (memoized as a list row). */
export const FileRow = memo(function FileRow({
  file,
  depth,
  location,
  matchCount,
  opening,
  held,
  onOpen,
  onMenu,
  onHeldLayout,
  onCopyPath,
}: {
  file: BrowserFile;
  depth: number;
  location: string | null;
  /** In a search for words: how many of its lines matched. The row is then the top of the file's card (TextMatchRow.tsx). */
  matchCount?: number;
  opening: boolean;
  /** Its menu is open: the row shows pressed underneath its lifted copy. */
  held: boolean;
  onOpen: (file: BrowserFile) => void;
  onMenu: (
    file: BrowserFile,
    location: string | null,
    depth: number,
    anchor: MenuAnchor,
    measure: MeasureAnchor,
  ) => void;
  /** The row was laid out again while its menu is open (the native layout callback, not a timer). */
  onHeldLayout: () => void;
  onCopyPath: (path: string) => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const rowRef = useRef<ViewInstance | null>(null);
  const shownName = useWasmMaskedText(file.name);
  const shownLocation = useWasmMaskedText(location ?? '');
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityLabel={location !== null && location.length > 0 ? `${shownName}, ${shownLocation}` : shownName}
      accessibilityActions={ROW_ACTIONS}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === COPY_PATH_ACTION) onCopyPath(file.path);
      }}
      onPress={() => onOpen(file)}
      onLayout={held ? onHeldLayout : undefined}
      onLongPress={() => {
        const measure: MeasureAnchor = (onFrame) => measureInWindow(rowRef, onFrame);
        measure((frame) => onMenu(file, location, depth, frame, measure));
      }}
      style={({ pressed }) => [matchCount === undefined ? null : styles.cardTop, pressed || held ? styles.pressed : null]}
    >
      {matchCount === undefined ? (
        <FileRowContent file={file} depth={depth} location={location} opening={opening} />
      ) : (
        <MatchedFileContent file={file} location={location ?? ''} count={matchCount} opening={opening} />
      )}
    </Pressable>
  );
});

/** A folder row: a tap opens or closes it, a long press its menu (memoized as a list row). */
export const FolderRow = memo(function FolderRow({
  folder,
  depth,
  expanded,
  loading,
  error,
  held,
  onToggle,
  onRetry,
  onMenu,
  onHeldLayout,
  onCopyPath,
}: {
  folder: BrowserFolder;
  depth: number;
  expanded: boolean;
  loading: boolean;
  error: string | null;
  held: boolean;
  onToggle: (path: string) => void;
  onRetry: (path: string) => void;
  onMenu: (folder: BrowserFolder, depth: number, expanded: boolean, anchor: MenuAnchor, measure: MeasureAnchor) => void;
  /** The row was laid out again while its menu is open (the native layout callback, not a timer). */
  onHeldLayout: () => void;
  onCopyPath: (path: string) => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const rowRef = useRef<ViewInstance | null>(null);
  const shownFolderName = useWasmMaskedText(folder.name);
  const shownError = useWasmMaskedText(error ?? '');
  return (
    <Pressable
      ref={rowRef}
      accessibilityRole="button"
      accessibilityLabel={error === null ? shownFolderName : `${shownFolderName}, ${DocsCopy.folderFailed(shownError)}`}
      accessibilityState={{ expanded, busy: loading }}
      accessibilityActions={ROW_ACTIONS}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === COPY_PATH_ACTION) onCopyPath(folder.path);
      }}
      onPress={() => onToggle(folder.path)}
      onLayout={held ? onHeldLayout : undefined}
      onLongPress={() => {
        const measure: MeasureAnchor = (onFrame) => measureInWindow(rowRef, onFrame);
        measure((frame) => onMenu(folder, depth, expanded, frame, measure));
      }}
      style={({ pressed }) => (pressed || held ? styles.pressed : null)}
    >
      <FolderRowContent
        folder={folder}
        depth={depth}
        expanded={expanded}
        loading={loading}
        error={error}
        onRetry={onRetry}
      />
    </Pressable>
  );
});

const createStyles = (appearance: Appearance) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingRight: 14, paddingVertical: 6 },
  pressed: { backgroundColor: appearance.cardActive },
  text: { flex: 1, minWidth: 0 },
  cardTop: {
    marginHorizontal: 12,
    paddingHorizontal: 12,
    borderWidth: GhostexStrokeWidth,
    borderBottomWidth: 0,
    borderColor: appearance.border,
    borderTopLeftRadius: MATCH_CARD_RADIUS,
    borderTopRightRadius: MATCH_CARD_RADIUS,
    backgroundColor: appearance.card,
    overflow: 'hidden',
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  tile: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: appearance.neutralFill,
  },
  cardNames: { flex: 1, minWidth: 0 },
  cardName: { color: appearance.foreground, fontSize: FILE_LIST_NAME_SIZE, fontWeight: '600' },
  cardFolder: { color: appearance.muted, fontSize: 13 },
  count: { color: appearance.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  folderName: { color: appearance.foreground, fontSize: FILE_LIST_NAME_SIZE, fontWeight: '500' },
  fileName: { color: appearance.foreground, fontSize: FILE_LIST_NAME_SIZE },
  location: { color: appearance.muted, fontSize: FILE_LIST_DETAIL_SIZE, marginTop: 1 },
  meta: { color: appearance.muted, fontSize: FILE_LIST_DETAIL_SIZE },
  error: { color: appearance.danger, fontSize: FILE_LIST_DETAIL_SIZE, marginTop: 1 },
  retry: { minHeight: 30, paddingHorizontal: 12, borderRadius: 8, justifyContent: 'center' },
  retryLabel: { color: appearance.foreground, fontSize: 13, fontWeight: '600' },
});
