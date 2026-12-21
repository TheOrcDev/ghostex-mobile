/**
 * The `@` files, `/` (or `$`) skills, `+` sessions and `/` commands popup above the composer
 * (`suggestions/render.rs`). A row's `section` is the heading of a new section that starts at it
 * (the `/` list's skills, custom commands and the agent's built-in commands, the `*` list's tabs).
 * A `+` row with a `serverId` ends with that computer's icon, named by `computer` for screen readers
 * and, on a long press, in place of the row's detail (CDXC:SessionChat 2026-12-03 in gx-chat-core
 * `session_mentions.rs` `session_choices`: the core sets it only while the list spans computers).
 * Trigger detection, filtering, the rows and their order all come from the core's `suggestions`;
 * this draws them and reports a pick (`suggestionPick`) or a retry (`suggestionRetry`).
 */

import { Fragment, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import type { UserAction } from '../../rust/actions';
import { FindPromptsCopy } from '../../../copy';
import { Glyph } from './icons';
import { arr, isTrue, num, obj, str } from './json';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { AgentMark } from '../cards/agentMark';
import { CoordinatorGlyph } from '../../../components/sessions/icons';
import { sidebarInk } from '../../../components/sessions/rows';
import { SidebarPalette } from '../../../theme/palette';
import { ComputerIconGlyph } from '../../../components/sessions/ComputerIconGlyph';
import { useServerComputerDrawing } from '../transcript/mentionedSession';

/** A working session's state in the `+` list: the working amber of the chat's pills. */
const WORKING_COLOR = '#f5a524';

export function Suggestions({ data, dispatch }: { data: unknown; dispatch: (action: UserAction) => void }) {
  const popup = obj(data);
  return popup ? <SuggestionList key={str(popup, 'kind')} popup={popup} dispatch={dispatch} /> : null;
}

type Project = { key: string; label: string; current: boolean; indices: number[] };

function SuggestionList({
  popup,
  dispatch,
}: {
  popup: Record<string, unknown>;
  dispatch: (action: UserAction) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const rows = arr(popup.rows);
  const files = str(popup, 'kind') === 'file';
  // The `+` list (gx-chat-core `session_mentions.rs`): each row leads with its agent's logo.
  const sessions = str(popup, 'kind') === 'session';
  const selected = num(popup, 'selected') ?? -1;
  // The core supplies the groups in search order. Keep its row indices for both tap and Enter.
  const projects = arr(popup.projects) as Project[];
  const [filter, setFilter] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  const active = projects.find((project) => (filter === undefined ? project.current : project.key === filter));
  const grouped = projects.length > 0;
  const visible = grouped
    ? (active ? [active] : projects).flatMap((project) =>
        project.indices.map((index, position) => ({
          index,
          section: !active && position === 0 ? project.label : '',
        })),
      )
    : rows.map((row, index) => ({ index, section: str(row, 'section').toUpperCase() }));
  const highlighted = grouped && !visible.some((item) => item.index === selected) ? visible[0]?.index : selected;
  useEffect(() => {
    if (highlighted !== undefined && highlighted !== selected)
      dispatch({ type: 'suggestionHighlight', index: highlighted });
  }, [dispatch, highlighted, selected]);
  const status = str(popup, 'status');
  const heading = str(popup, 'heading');
  // The `+` row whose computer's name a long press shows in place of its detail, for a moment.
  const [peek, setPeek] = useState<{ index: number; label: string } | null>(null);
  useEffect(() => {
    if (peek === null) return;
    const timer = setTimeout(() => setPeek(null), 2500);
    return () => clearTimeout(timer);
  }, [peek]);
  return (
    <View style={styles.popup} accessibilityRole="menu" accessibilityLabel={heading}>
      {grouped ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: choosing }}
          onPress={() => setChoosing(!choosing)}
          style={({ pressed }) => [styles.projectBar, pressed && styles.rowSelected]}
        >
          <Text style={styles.caption}>{heading.toUpperCase()}</Text>
          <Glyph name="folder" size={16} color={P.muted} />
          <Text style={styles.project}>{active?.label ?? FindPromptsCopy.allProjects}</Text>
          <Glyph name={choosing ? 'chevron-up' : 'chevron-down'} size={16} color={P.muted} />
        </Pressable>
      ) : null}
      <ScrollView
        key={choosing ? 'choose' : (active?.key ?? 'all')}
        keyboardShouldPersistTaps="always"
        style={grouped ? styles.projectScroll : styles.scroll}
        contentContainerStyle={styles.content}
      >
        {choosing ? (
          [{ key: '', label: FindPromptsCopy.allProjects }, ...projects].map((project) => {
            const checked = project.key === (active?.key ?? '');
            return (
              <Pressable
                key={project.key}
                accessibilityRole="menuitem"
                accessibilityState={{ selected: checked }}
                onPress={() => {
                  setFilter(project.key);
                  setChoosing(false);
                  setPeek(null);
                }}
                style={({ pressed }) => [styles.row, (pressed || checked) && styles.rowSelected]}
              >
                <Text style={styles.project}>{project.label}</Text>
                {checked ? <Glyph name="check" color={P.primary} size={17} /> : null}
              </Pressable>
            );
          })
        ) : (
          <>
            {!grouped && heading.length > 0 ? <Text style={styles.heading}>{heading.toUpperCase()}</Text> : null}
            {status.length > 0 ? (
              <View style={styles.status}>
                {isTrue(popup, 'loading') ? <ActivityIndicator size="small" color={P.muted} /> : null}
                <Text style={styles.statusText}>{status}</Text>
                {isTrue(popup, 'retry') ? (
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={8}
                    onPress={() => dispatch({ type: 'suggestionRetry' })}
                    style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}
                  >
                    <Text style={styles.retry}>Retry</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {visible.map(({ index, section }) => {
              const row = rows[index];
              const serverId = sessions ? str(row, 'serverId') : '';
              const computer = str(row, 'computer');
              const peeking = peek !== null && peek.index === index && peek.label === str(row, 'label');
              return (
                <Fragment key={`${index}:${str(row, 'label')}`}>
                  {section.length > 0 ? (
                    <Text style={styles.heading} accessibilityRole="header">
                      {section}
                    </Text>
                  ) : null}
                  <Pressable
                    accessibilityRole="menuitem"
                    accessibilityState={{ selected: index === highlighted }}
                    {...(serverId.length > 0 && computer.length > 0
                      ? {
                          accessibilityHint: `On ${computer}`,
                          onLongPress: () => setPeek({ index, label: str(row, 'label') }),
                        }
                      : {})}
                    onPress={() => dispatch({ type: 'suggestionPick', index })}
                    style={({ pressed }) => [styles.row, index === highlighted || pressed ? styles.rowSelected : null]}
                  >
                    {/* A folder row (gx-chat-core `project_folders`) leads with the folder and ends with "Folder". */}
                    {files ? (
                      <Glyph
                        name={isTrue(row, 'folder') ? 'folder' : 'file'}
                        size={16}
                        color={P.muted}
                        strokeWidth={1.6}
                      />
                    ) : null}
                    {/* A Boost (the `*` list) leads with the sparkles in the Boosts' gold (cards/Boosts.tsx). */}
                    {str(popup, 'kind') === 'boost' ? (
                      <Glyph name="sparkles" size={16} color={P.link.boost} strokeWidth={1.6} />
                    ) : null}
                    {sessions ? (
                      isTrue(row, 'coordinator') ? (
                        /* A main coordinator's crown is gold (the core's `mainCoordinator`; CDXC:Coordinators 2026-11-12 in gx-chat-core session_mentions.rs). */
                        <CoordinatorGlyph
                          size={16}
                          color={
                            isTrue(row, 'mainCoordinator')
                              ? sidebarInk(P.light).mainCrown
                              : P.light
                                ? '#000000'
                                : SidebarPalette.ROW_COORDINATOR_CROWN
                          }
                        />
                      ) : (
                        <AgentMark icon={str(row, 'agentIcon') || null} size={16} />
                      )
                    ) : null}
                    <Text
                      style={[styles.label, grouped ? styles.groupedLabel : sessions ? styles.sessionLabel : null]}
                      numberOfLines={1}
                    >
                      {str(row, 'label')}
                    </Text>
                    <Text
                      style={[
                        grouped ? styles.state : styles.detail,
                        sessions && isTrue(row, 'working') ? { color: WORKING_COLOR } : null,
                      ]}
                      numberOfLines={1}
                    >
                      {peeking ? computer : str(row, grouped ? 'stateLabel' : 'detail')}
                    </Text>
                    {files && isTrue(row, 'folder') ? <Text style={styles.folderWord}>Folder</Text> : null}
                    {serverId.length > 0 ? <RowComputer serverId={serverId} name={computer} /> : null}
                  </Pressable>
                </Fragment>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** A `+` row's computer: that computer's own icon, the plain computer while it is unknown. */
function RowComputer({ serverId, name }: { serverId: string; name: string }) {
  const P = useTranscriptTheme();
  const drawing = useServerComputerDrawing(serverId);
  return (
    <View accessible={name.length > 0} accessibilityLabel={name} style={{ flexShrink: 0 }}>
      <ComputerIconGlyph drawing={drawing} size={16} color={P.muted} />
    </View>
  );
}

const useStyles = themedStyles((P) => ({
  popup: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.composerBorder,
    backgroundColor: P.menu,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  scroll: { maxHeight: 264 },
  projectScroll: { maxHeight: 218 },
  projectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: P.border,
  },
  caption: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4, color: P.muted, marginRight: 6 },
  project: { flex: 1, fontSize: 14, fontWeight: '500', color: P.foreground, paddingVertical: 5 },
  groupedLabel: { flex: 1, maxWidth: '100%' },
  state: { color: P.muted, fontSize: 12, maxWidth: '36%' },
  content: { padding: 6 },
  heading: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
    color: P.muted,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1.4,
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  statusText: { flex: 1, color: P.muted, fontSize: 14 },
  // React's outline Retry, now the chat's neutral fill (CDXC:AppModal 2026-10-14 on the desktop's `neutral_button_fills`).
  retryButton: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 6,
    justifyContent: 'center',
    backgroundColor: P.neutralFill,
  },
  retryButtonPressed: { backgroundColor: P.neutralFillPressed },
  retry: { color: P.foreground, fontSize: 14, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingHorizontal: 12, borderRadius: 10 },
  rowSelected: { backgroundColor: P.border },
  label: { color: P.foreground, fontSize: 14, flexShrink: 0, maxWidth: '60%' },
  sessionLabel: { flexShrink: 1, maxWidth: '70%' },
  detail: { flex: 1, color: P.muted, fontSize: 13 },
  folderWord: { flexShrink: 0, color: P.muted, fontSize: 12 },
}));
