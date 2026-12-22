/**
 * CDXC:Projects 2026-12-15 DECISION: user (Q1584 to Q1586, "Projects with several folders"): a project keeps a main folder plus extra folders, shown behind a folder count chip on the project header that unfolds the folder rows ("Count chip, folders on expand"), on the desktop and the phone. SEE-ALSO: server/src/domain/project_folders.rs, packages/gx-core/src/sidebar_menu/project_folders.rs, apps/desktop/src/app/native_sidebar/project_folders.rs.
 *
 * The chip shows only on a project with extra folders and counts every folder (the main one too). Its tap folds or
 * unfolds the folder rows above the project's chats (on a closed project it opens the project with the rows shown);
 * which projects show their rows is kept per computer with the list's other folds (./collapseStore.ts). A folder row
 * opens its menu (screens/sessions-screen/sidebar-menus.ts `projectFolderMenu`) on a press or a long press; the phone
 * has no Open Folder and no Add Folder…, since it can neither open nor pick a folder on the computer.
 */

import { useMemo, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedTexts } from '../../broadcast/wasmMask';

import type { ProjectHeaderItem } from '../../contract/grouping';
import { projectFolderLabels } from '../../screens/sessions-screen/sidebar-menus';
import { FoldersGlyph } from '../../session-menu/glyphs';
import { useCollapseStore } from './collapseStore';
import { FolderGlyph, StarGlyph } from './icons';
import { ds, inkStyleSheets, inkWash, ROW_RADIUS, TOUCH_ROW_HEIGHT, useSidebarInk } from './rows';

/** The extra folders the header's chip and rows list; empty for a one-folder project. */
function extraFoldersOf(header: ProjectHeaderItem): readonly string[] {
  return header.extraFolders ?? [];
}

/** Whether the project's folder rows are unfolded on this computer's list. */
function useProjectFoldersExpanded(machineId: string, projectKey: string): boolean {
  return useCollapseStore((state) => (state.expandedProjectFoldersByMachine[machineId] ?? []).includes(projectKey));
}

/** A folder's name as its row and its menu's title show it; `folder` null is the main folder. */
export function projectFolderLabel(header: ProjectHeaderItem, folder: string | null): string {
  const extras = extraFoldersOf(header);
  const labels = projectFolderLabels({ main: header.projectPath, extras });
  if (folder === null) return labels[0];
  const index = extras.indexOf(folder);
  return index >= 0 ? labels[index + 1] : header.title;
}

/** The project header's folder count chip: a folders icon and the number of folders, main folder included. */
export function ProjectFoldersChip({
  machineId,
  header,
}: {
  machineId: string;
  header: ProjectHeaderItem;
}): ReactElement | null {
  const ink = useSidebarInk();
  const styles = chipInkStyles(ink);
  const expanded = useProjectFoldersExpanded(machineId, header.projectKey);
  const extras = extraFoldersOf(header);
  if (extras.length === 0) return null;
  const shown = expanded && !header.collapsed;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shown ? 'Hide folders' : 'Show folders'}
      accessibilityState={{ expanded: shown }}
      hitSlop={{ top: ds(10), bottom: ds(10), left: ds(4), right: ds(4) }}
      onPress={() => {
        const collapse = useCollapseStore.getState();
        if (header.collapsed) collapse.openProjectFolders(machineId, header.projectKey);
        else collapse.toggleProjectFolders(machineId, header.projectKey);
      }}
      style={({ pressed }) => [styles.chip, shown ? styles.chipOpen : null, pressed ? styles.chipPressed : null]}
    >
      <FoldersGlyph size={ds(12)} color={ink.muted} />
      <Text style={styles.count}>{extras.length + 1}</Text>
    </Pressable>
  );
}

/** The folder rows the chip unfolds: the starred main folder, then each extra folder, in the session rows' indent. */
export function ProjectFolderRows({
  machineId,
  header,
  onMenu,
}: {
  machineId: string;
  header: ProjectHeaderItem;
  /** Opens the folder's menu; null is the main folder. */
  onMenu: (folder: string | null) => void;
}): ReactElement | null {
  const ink = useSidebarInk();
  const styles = rowInkStyles(ink);
  const expanded = useProjectFoldersExpanded(machineId, header.projectKey);
  const extras = extraFoldersOf(header);
  const shown = extras.length > 0 && !header.collapsed && expanded;
  const labels = useMemo(
    () => (shown ? projectFolderLabels({ main: header.projectPath, extras }) : []),
    [extras, header.projectPath, shown],
  );
  const maskText = useWasmMaskedTexts(labels);
  if (!shown) return null;
  const folders: (string | null)[] = [null, ...extras];
  return (
    <View style={styles.rows}>
      {folders.map((folder, index) => {
        const shownLabel = maskText(labels[index] ?? '');
        return (
          <Pressable
            key={folder ?? ':main'}
            accessibilityRole="button"
            accessibilityLabel={folder === null ? `${shownLabel}, main folder` : shownLabel}
            accessibilityHint="Opens the folder's options"
            style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
            onPress={() => onMenu(folder)}
            onLongPress={() => onMenu(folder)}
          >
            <View style={styles.icon}>
              {folder === null ? (
                <StarGlyph size={ds(14)} color={ink.muted} />
              ) : (
                <FolderGlyph size={ds(14)} color={ink.muted} />
              )}
            </View>
            <Text style={styles.name} numberOfLines={1}>
              {shownLabel}
            </Text>
            {folder === null ? <Text style={styles.mainLabel}>main</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The header chips' card and border (the Space and workspace tiles' `chipCard` / `chipBorder`). */
const chipInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 0,
      gap: ds(3),
      height: ds(18),
      paddingHorizontal: ds(5),
      borderRadius: ds(9),
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: ink.chipBorder,
      backgroundColor: ink.chipCard,
    },
    chipOpen: {
      backgroundColor: ink.chipSelected,
    },
    chipPressed: {
      backgroundColor: inkWash(ink, 0.12),
    },
    count: {
      color: ink.muted,
      fontSize: ds(11),
      lineHeight: ds(14),
      fontVariant: ['tabular-nums'],
    },
  }),
);

/** A session row's geometry in a project's fold (SessionRow.tsx `inCard`: the icon 5dp in, the name 26dp in). */
const rowInkStyles = inkStyleSheets((ink) =>
  StyleSheet.create({
    rows: {
      paddingHorizontal: ds(3),
    },
    row: {
      height: TOUCH_ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: ds(26),
      paddingRight: ds(6),
      gap: ds(6),
      borderRadius: ds(ROW_RADIUS),
    },
    rowPressed: {
      backgroundColor: inkWash(ink, 0.06),
    },
    icon: {
      position: 'absolute',
      left: ds(5),
      top: (TOUCH_ROW_HEIGHT - ds(15)) / 2,
      width: ds(15),
      height: ds(15),
      alignItems: 'center',
      justifyContent: 'center',
    },
    name: {
      flexShrink: 1,
      color: ink.text,
      fontSize: ds(15.5),
      fontWeight: '300',
      lineHeight: ds(20),
    },
    mainLabel: {
      flexShrink: 0,
      color: ink.muted,
      fontSize: ds(11),
      lineHeight: ds(14),
    },
  }),
);
