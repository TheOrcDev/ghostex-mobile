/**
 * SessionsScreen StyleSheet, moved verbatim from src/screens/SessionsScreen.tsx.
 */

import { StyleSheet } from 'react-native';

import { SIDEBAR_BACKGROUND } from '../../components/sessions/rows';
import { GhostexPalette, GhostexRadii } from '../../theme/palette';

/** The header row's height: its title and buttons are 48 pt tall. */
export const SESSIONS_HEADER_HEIGHT = 48;

const BAND_ROW_PADDING = 12;

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: SIDEBAR_BACKGROUND,
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  /**
   * In the iPhone Duo's status band the row floats there (VerticalBarArea), with the screen's side padding. Out of the
   * screen's flow, a taller row would stand over the content, so it keeps its height at every text size.
   */
  bandRow: {
    position: 'absolute',
    height: SESSIONS_HEADER_HEIGHT,
    paddingHorizontal: BAND_ROW_PADDING,
  },
  /** Owns the header row's leading space so the title can be long-pressed. */
  titlePressable: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    justifyContent: 'center',
  },
  title: {
    color: GhostexPalette.FOREGROUND,
    fontSize: 18,
    fontWeight: 'bold',
  },
  /* Option E keeps only the menu up top, a ghost button with no fill (top-bar-buttons.html `.tb-ghost`). */
  headerButton: {
    width: 44,
    height: 48,
    marginRight: -6,
    borderRadius: GhostexRadii.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  bottomItemPressed: {
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  bottomIconColor: {
    color: '#C8CDD5',
  },
  bottomLabel: {
    color: '#9BA1A9',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  statusPressable: {
    flex: 1,
    minWidth: 0,
    // Keeps the Show logs tap target while the notice says the state and the line is empty.
    minHeight: 16,
  },
  statusLine: {
    color: GhostexPalette.MUTED,
    fontSize: 12,
  },
  /*
   * The list owns every point the header, the machine strip, and the Space row
   * do not. A ScrollView (which a FlatList is) ships
   * `flexGrow: 1, flexShrink: 1` with a content-sized basis, so without an
   * explicit `flex: 1` a long session list overflows the column and Yoga takes
   * the difference back out of its shrinkable siblings — which is what used to
   * squeeze the Space row flat.
   */
  /** The list and the machine notice floating over its top. */
  /* The list reaches 6pt closer to the screen's edges than the rest of the body (sessions-like-sidebar.html `.sb-list`). */
  listArea: {
    flex: 1,
    marginTop: 12,
    marginHorizontal: -6,
  },
  list: {
    flex: 1,
  },
  /** The workspace tile, then the Space row; fixed height so the list cannot squeeze it. */
  listContent: {
    paddingBottom: 24,
  },
  longPressHint: {
    color: GhostexPalette.MUTED,
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
    marginTop: 14,
    paddingHorizontal: 12,
    opacity: 0.72,
  },
  showAllProjects: { paddingHorizontal: 14, paddingVertical: 10 },
  showAllProjectsText: { color: 'rgba(255,255,255,0.55)', fontSize: 13 },
});
