/**
 * The phone's project list (`draft_project_picker.rs` and the New thread picker's project list on
 * desktop): Move to Project, the composer's tray and the Sessions list's agent menu open it. With
 * one computer it is the list of projects, Recent first; a project with no open session says so.
 * Each opening starts with an empty search.
 *
 * CDXC:Sidebar 2026-12-06 DECISION:
 * User (phone menus survey, Q668 B): "pick the computer first". With more than one computer a compact picker under the
 * search picks the computer (the chat's own, else the one the most recent project starts on), and the list shows that computer's projects
 * only, one line each, with no computer names in the rows. A computer that isn't connected stays in the picker and says
 * so instead of a list. Searching looks on every computer: matches on the picked computer first, then "On other
 * computers" with the computer's name at the right of each row; tapping one takes the project on that computer.
 * Supersedes 2026-11-04 (Q1224), the computers as chips under each project's name, which made rows tall.
 * SEE-ALSO: CDXC:Sidebar 2026-11-03 in components/sessions/NewSessionPlace.tsx (why the computers
 * moved here).
 *
 * CDXC:Worktrees 2026-12-08 DECISION:
 * User (decision page "Worktrees: hard to find", picked "List worktrees under each project in the picker"): with
 * `onPickWorktree` (the composer's Choose a project) each project's worktrees are listed under it, indented, with the
 * branch at the right, and the search finds them by name or branch (gx-core `project_picker_rows`, the desktop tray's
 * `draft_project_picker.rs`).
 */

import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Keyboard, Pressable, Text, TextInput, View } from 'react-native';

import { useWasmMaskedTexts } from '../../../broadcast/wasmMask';
import { type Computer, ProjectComputer, useProjectComputers } from './ProjectComputer';
import { MessageGlyph } from '../../../components/sessions/icons';
import { type UnifiedChoiceWorktree, type UnifiedProjectChoice } from '../../../contract/unified/choices';
import { projectPickerRows } from '../../../contract/unified/projectList';
import { themedStyles, useTranscriptTheme } from '../transcript/theme';
import { Sheet } from './Sheet';

type PickerRow =
  | { kind: 'heading'; key: string; label: string }
  /** `place`: the computer's name at the row's right, for a match on another computer. */
  | { kind: 'project'; key: string; choice: UnifiedProjectChoice; place?: string }
  /** A worktree under its project's row. */
  | { kind: 'worktree'; key: string; choice: UnifiedProjectChoice; worktree: UnifiedChoiceWorktree };

/** Every word of the search is in the project's name or its `owner/repo`. */
function nameMatches(choice: UnifiedProjectChoice, query: string): boolean {
  const name = `${choice.label}\n${choice.detail ?? ''}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word.length > 0)
    .every((word) => name.includes(word));
}

/** The choice on `machineId` (that computer selected), or null when the project isn't there. */
function onComputer(choice: UnifiedProjectChoice, machineId: string): UnifiedProjectChoice | null {
  const index = choice.machines.findIndex((machine) => machine.machineId === machineId);
  return index < 0 ? null : { ...choice, selected: index };
}

export function ProjectPickerSheet({
  visible,
  allComputers = false,
  choices,
  title = 'Move to Project',
  newChat = null,
  computer: startComputer = null,
  accessory,
  onClose,
  onDismissed,
  onPick,
  onPickWorktree,
}: {
  visible: boolean;
  allComputers?: boolean;
  choices: UnifiedProjectChoice[];
  title?: string;
  /**
   * The New session sheet's first row, "New Chat" (new-session-place.ts `newSessionSheetChoicesNow`): drawn above the
   * projects with the message icon, on the picked computer like a project.
   */
  newChat?: UnifiedProjectChoice | null;
  /** The computer the picker starts on (the chat's own), when it is one of the choices' computers. */
  computer?: string | null;
  /** Drawn at the right of the title (`Sheet`). */
  accessory?: ReactNode;
  onClose: () => void;
  /** iOS: the sheet finished going away (`Sheet`). */
  onDismissed?: () => void;
  /** The picked project and the index of its computer in `choice.machines`. */
  onPick: (choice: UnifiedProjectChoice, machineIndex: number) => void;
  /** A worktree row under `choice`'s row, on its picked computer; with it, the list shows each project's worktrees. */
  onPickWorktree?: (choice: UnifiedProjectChoice, worktree: UnifiedChoiceWorktree) => void;
}) {
  const styles = useStyles();
  const P = useTranscriptTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pickedComputer, setPickedComputer] = useState<string | null>(null);
  // Each opening starts with an empty search (issue #558: the last search stayed typed in) on the default computer.
  // Reset while rendering the opening, so the old filter never shows for a frame.
  const [shownOpen, setShownOpen] = useState(visible);
  if (visible !== shownOpen) {
    setShownOpen(visible);
    if (visible) {
      setOpen(false);
      setQuery('');
      setPickedComputer(null);
    }
  }
  const available = useMemo(() => {
    const seen = new Map<string, Computer>();
    for (const choice of newChat === null ? choices : [newChat, ...choices]) {
      for (const machine of choice.machines) {
        if (!seen.has(machine.machineId)) {
          seen.set(machine.machineId, {
            machineId: machine.machineId,
            label: machine.label,
            connected: machine.connected,
          });
        }
      }
    }
    return [...seen.values()];
  }, [choices, newChat]);
  const computers = useProjectComputers(available, visible && allComputers);
  // The chat's own computer, else the one the most recent project starts on, else the first connected one.
  const defaultComputer = useMemo(() => {
    if (startComputer !== null && computers.some((item) => item.machineId === startComputer)) return startComputer;
    const first = choices[0]?.machines[choices[0].selected];
    if (first !== undefined) return first.machineId;
    return (computers.find((computer) => computer.connected) ?? computers[0])?.machineId ?? null;
  }, [choices, computers, startComputer]);
  const several = computers.length > 1;
  const shownComputer = several
    ? computers.some((item) => item.machineId === pickedComputer)
      ? pickedComputer
      : defaultComputer
    : null;
  const computer = computers.find((item) => item.machineId === shownComputer) ?? null;
  const withWorktrees = onPickWorktree !== undefined;
  const rows = useMemo((): PickerRow[] => {
    if (shownComputer === null) {
      const projects: PickerRow[] = projectPickerRows(choices, query, withWorktrees);
      if (newChat === null || !nameMatches(newChat, query)) return projects;
      return [{ kind: 'project', key: newChat.repoKey, choice: newChat }, ...projects];
    }
    if (computer !== null && !computer.connected && !query.trim()) return [];
    const here =
      computer && !computer.connected ? [] : choices.flatMap((choice) => onComputer(choice, shownComputer) ?? []);
    const newChatHere = newChat === null || !computer?.connected ? null : onComputer(newChat, shownComputer);
    const lead: PickerRow[] =
      newChatHere !== null && nameMatches(newChatHere, query)
        ? [{ kind: 'project', key: newChatHere.repoKey, choice: newChatHere }]
        : [];
    if (query.trim().length === 0) return [...lead, ...projectPickerRows(here, '', withWorktrees)];
    const found: PickerRow[] = withWorktrees
      ? projectPickerRows(here, query, true)
      : here
          .filter((choice) => nameMatches(choice, query))
          .map((choice) => ({ kind: 'project', key: choice.repoKey, choice }));
    const byId = new Map(computers.map((item) => [item.machineId, item]));
    const elsewhere: PickerRow[] = choices.flatMap((choice) =>
      nameMatches(choice, query)
        ? choice.machines.flatMap((machine, index): PickerRow[] => {
            if (machine.machineId === shownComputer) return [];
            const target = byId.get(machine.machineId);
            const label = target?.short ?? machine.label;
            return [
              {
                kind: 'project',
                key: `${choice.repoKey}@${machine.machineId}`,
                choice: { ...choice, selected: index },
                place: machine.connected && target?.connected !== false ? label : `${label}, not connected`,
              },
            ];
          })
        : [],
    );
    return [
      ...lead,
      ...found,
      ...(elsewhere.length > 0
        ? [{ kind: 'heading' as const, key: 'heading:elsewhere', label: 'On other computers' }, ...elsewhere]
        : []),
    ];
  }, [choices, computer, computers, newChat, query, shownComputer, withWorktrees]);
  const away = computer !== null && !computer.connected;
  // Project names, notes (`detail`), and worktree names/branches come from the sidebar unmasked;
  // mask them where drawn while keeping search on the real names and computer names unmasked.
  const maskInputs = useMemo(() => {
    const out: string[] = [];
    for (const row of rows) {
      if (row.kind === 'project') {
        out.push(row.choice.label);
        if (row.choice.detail !== null) out.push(row.choice.detail);
      } else if (row.kind === 'worktree') {
        out.push(row.choice.label, row.worktree.label);
        if (row.worktree.branch !== null) out.push(row.worktree.branch);
      }
    }
    return out;
  }, [rows]);
  const maskText = useWasmMaskedTexts(maskInputs);
  const choosing = open && several;
  return (
    <Sheet
      onBack={choosing ? () => setOpen(false) : undefined}
      visible={visible}
      onClose={onClose}
      onDismissed={onDismissed}
      title={title}
      accessory={accessory}
      maxHeight="70%"
    >
      <View style={styles.search}>
        <TextInput
          accessibilityLabel="Search projects"
          placeholder="Search projects"
          placeholderTextColor={P.muted}
          value={query}
          onPressIn={() => setOpen(false)}
          onFocus={() => setOpen(false)}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          style={styles.searchInput}
        />
      </View>
      {computer ? (
        <ProjectComputer
          item={computer}
          count={computers.length}
          selected={choosing}
          onPress={() => {
            Keyboard.dismiss();
            setOpen(!choosing);
          }}
        />
      ) : null}
      {choosing ? (
        <FlatList
          key="computers"
          data={computers}
          keyExtractor={(item) => item.machineId}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <ProjectComputer
              item={item}
              selected={item.machineId === shownComputer}
              onPress={() => {
                setPickedComputer(item.machineId);
                setOpen(false);
              }}
            />
          )}
        />
      ) : (
        <FlatList
          data={rows}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(row) => row.key}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {away && query.trim().length === 0
                ? `${computer.short} isn't connected. Choose another computer or search all.`
                : 'No projects match'}
            </Text>
          }
          renderItem={({ item }) => {
            if (item.kind === 'heading') return <Text style={styles.heading}>{item.label}</Text>;
            if (item.kind === 'worktree') {
              const { worktree } = item;
              const machine = item.choice.machines[item.choice.selected];
              const away = machine !== undefined && !machine.connected;
              const shownWorktree = maskText(worktree.label);
              const shownChoice = maskText(item.choice.label);
              const shownBranch = worktree.branch !== null ? maskText(worktree.branch) : null;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    shownBranch !== null
                      ? `${shownWorktree}, worktree of ${shownChoice}, on ${shownBranch}`
                      : `${shownWorktree}, worktree of ${shownChoice}`
                  }
                  accessibilityState={{ disabled: away }}
                  disabled={away}
                  onPress={() => onPickWorktree?.(item.choice, worktree)}
                  style={({ pressed }) => [
                    styles.row,
                    styles.worktreeRow,
                    pressed ? styles.pressed : null,
                    away ? styles.away : null,
                  ]}
                >
                  <Text numberOfLines={1} style={styles.label}>
                    {shownWorktree}
                  </Text>
                  {shownBranch !== null ? (
                    <Text numberOfLines={1} ellipsizeMode="middle" style={styles.place}>
                      {shownBranch}
                    </Text>
                  ) : null}
                </Pressable>
              );
            }
            const machine = item.choice.machines[item.choice.selected];
            const disabled =
              machine !== undefined &&
              (!machine.connected ||
                computers.some((entry) => entry.machineId === machine.machineId && !entry.connected));
            const shownLabel = maskText(item.choice.label);
            const shownDetail = item.choice.detail !== null ? maskText(item.choice.detail) : null;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={item.place !== undefined ? `${shownLabel} on ${item.place}` : shownLabel}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => onPick(item.choice, item.choice.selected)}
                style={({ pressed }) => [styles.row, pressed ? styles.pressed : null, disabled ? styles.away : null]}
              >
                {item.choice === newChat || item.choice.repoKey === newChat?.repoKey ? (
                  <View style={styles.iconTile}>
                    <MessageGlyph size={16} color={P.muted} />
                  </View>
                ) : (
                  <View style={styles.tile}>
                    <Text style={styles.tileText}>{shownLabel.slice(0, 1).toUpperCase()}</Text>
                  </View>
                )}
                <Text numberOfLines={1} style={styles.label}>
                  {shownLabel}
                  {shownDetail !== null ? <Text style={styles.detail}>{`  ${shownDetail}`}</Text> : null}
                </Text>
                {item.place !== undefined ? (
                  <Text numberOfLines={1} style={styles.place}>
                    {item.place}
                  </Text>
                ) : item.choice.hasSessions ? null : (
                  <Text style={styles.note}>No sessions</Text>
                )}
              </Pressable>
            );
          }}
        />
      )}
    </Sheet>
  );
}

const useStyles = themedStyles((P) => ({
  /**
   * CDXC:Sidebar 2026-12-06 WHY: on Android a text field that carries its own border (and no background colour) keeps
   * the system's dark underline, and its own top and bottom padding pushed the placeholder out of a 36pt field (user's
   * Android screenshot of Move to Project). So the border lives on this wrapper and the field inside is bare with no
   * vertical padding, as the Sessions and Settings search fields do. `underlineColorAndroid="transparent"` alone was
   * tried on the emulator and the line stayed.
   */
  search: {
    marginHorizontal: 12,
    marginBottom: 8,
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.border,
    justifyContent: 'center',
  },
  searchInput: { flex: 1, paddingVertical: 0, color: P.primary, fontSize: 14 },
  row: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },

  /** Under its project's name, past the project's letter tile (20 wide, 2 margin, 10 gap). */
  worktreeRow: { minHeight: 40, paddingLeft: 12 + 32 },
  detail: { color: P.muted, fontSize: 12 },
  place: { color: P.muted, fontSize: 12, maxWidth: 160 },
  away: { opacity: 0.45 },
  pressed: { backgroundColor: P.border },
  label: { flex: 1, minWidth: 0, color: P.primary, fontSize: 14 },
  tile: {
    width: 20,
    height: 20,
    marginRight: 2,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.border,
  },
  tileText: { color: P.muted, fontSize: 11, fontWeight: '600' },
  iconTile: { width: 20, height: 20, marginRight: 2, alignItems: 'center', justifyContent: 'center' },
  note: { color: P.muted, fontSize: 12 },
  heading: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
    color: P.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  empty: { paddingHorizontal: 12, paddingVertical: 14, color: P.muted, fontSize: 14 },
}));
