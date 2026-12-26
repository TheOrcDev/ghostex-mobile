/**
 * The search's panel (SessionSearchSheet.tsx): the field, the chips of kinds and the list. Half folded like a laptop
 * the panel stays in the upper half, off the fold: above the keyboard's cover while it is up
 * (`KeyboardAvoidingContainer`), and above the fold with the keyboard dismissed, so it does not jump between the
 * halves. It is made anew each time the search opens, so it starts empty.
 */

import * as Haptics from 'expo-haptics';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Keyboard,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputInstance,
} from 'react-native';

import { useWasmMaskedTexts } from '../../../broadcast/wasmMask';
import { SessionSearchCopy } from '../../../copy';
import { SearchCopy } from '../../../copy/search';
import { useInventoryStore } from '../../../inventory/store';
import type { GroupKey } from '../../../search/groups';
import type { SearchKind } from '../../../search/kinds';
import { canOpen, rowOfSession, type SearchRow } from '../../../search/rows';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import { GhostexStrokeWidth, SetupPalette } from '../../../theme/palette';
import { useAppearance, type Appearance } from '../../../theme/useAppearance';
import KeyboardAvoidingContainer from '../../common/keyboard/KeyboardAvoidingContainer';
import { useKeyboardTop } from '../../common/keyboard/keyboardFrame';
import { useModalSafeArea } from '../../common/modalSafeArea';
import { NoticeCard } from '../../common/NoticeCard';
import NothingFound from '../../common/NothingFound';
import { useLaptopFold } from '../../common/verticalBar/laptopFold';
import { FOLD_CLEARANCE } from '../../common/verticalBar/layout';
import type { SessionSearchSheetProps } from '../SessionSearchSheet';
import { ChevronLeftGlyph, SearchGlyph, XGlyph } from '../icons';
import ChatPreviewSheet from './ChatPreviewSheet';
import KindChips from './KindChips';
import SearchResultRow, { createRowStyles } from './SearchResultRow';
import { useClosedChats } from './useClosedChats';
import { useSearchGroups } from './useSearchGroups';

/** What the sheet asks of its panel: to take the keyboard once it shows, and to close as its Back arrow does. */
export type SearchPanelHandle = { focus: () => void; close: () => void };

type Section = {
  key: string;
  heading: string;
  /** How many more rows there are, and what shows them. */
  more: number;
  kind: SearchKind | null;
  group: GroupKey | null;
  data: SearchRow[];
};

export default function SearchPanel({
  visible,
  machines,
  projectHistory = null,
  onOpen,
  onRestore,
  onOpenTarget,
  onClose,
  handle,
}: SessionSearchSheetProps & { handle: RefObject<SearchPanelHandle | null> }) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const rowStyles = useMemo(() => createRowStyles(appearance), [appearance]);
  const safe = useModalSafeArea();
  const inputRef = useRef<TextInputInstance | null>(null);
  const listRef = useRef<SectionList<SearchRow, Section> | null>(null);
  const [typed, setTyped] = useState('');
  // The field never waits for the list.
  const query = useDeferredValue(typed);
  const [kind, setKind] = useState<SearchKind>('all');
  const inventoriesByMachineId = useInventoryStore((state) => state.inventoriesByMachineId);
  // The navigation bar's inset is under the keyboard while it is open; the panel ends 8 pt above it. Half folded like
  // a laptop with the keyboard dismissed, it ends `FOLD_CLEARANCE` above the fold, where the keyboard's cover (from
  // the fold's top) leaves it while the keyboard is up.
  const keyboardUp = useKeyboardTop() !== null;
  const fold = useLaptopFold();
  const { height: windowHeight } = useWindowDimensions();
  const panelBottom = keyboardUp ? 8 : fold !== null ? windowHeight - fold.top + FOLD_CLEARANCE : safe.bottom + 8;
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [previewed, setPreviewed] = useState<SearchRow | null>(null);
  const history = projectHistory !== null;
  const historyMachineId = projectHistory?.machineId ?? null;

  // The computers that answered the inventory: only those can be reached for the search too.
  const reporting = useMemo(
    () =>
      machines.filter((machine) => {
        const inventory = inventoriesByMachineId[machine.id];
        return (
          inventory !== undefined &&
          inventory.hasLoaded &&
          !inventory.fromCache &&
          inventory.summary !== null &&
          (historyMachineId === null || machine.id === historyMachineId)
        );
      }),
    [machines, inventoriesByMachineId, historyMachineId],
  );
  const empty = query.trim().length === 0;
  const chats = useClosedChats({
    machines: reporting,
    query: history ? query : '',
    projectId: projectHistory?.projectId ?? null,
  });
  const search = useSearchGroups({ machines: reporting, query, kind, open: visible && !history });
  /** The chats by day, in place of the groups. */
  const byDay = history || (empty && (kind === 'all' || kind === 'chats'));

  const sections = useMemo(
    (): Section[] =>
      byDay
        ? chats.groups.map((group) => ({
            key: `day:${group.heading}`,
            heading: group.heading,
            more: 0,
            kind: null,
            group: null,
            data: group.rows.map((row) => rowOfSession(row, history ? query : '', !history)),
          }))
        : search.groups.map((group) => ({ ...group, data: group.rows })),
    [byDay, chats.groups, history, query, search.groups],
  );

  const broadcastMode = useBroadcastMode();
  const maskInputs = useMemo(() => {
    const values: string[] = [];
    if (projectHistory !== null) values.push(projectHistory.title);
    if (restoreError !== null) values.push(restoreError);
    for (const { data } of sections) {
      for (const row of data) {
        values.push(row.title, row.detail);
        if (row.line !== null) values.push(row.line.text);
      }
    }
    return values;
  }, [projectHistory, restoreError, sections]);
  const maskText = useWasmMaskedTexts(maskInputs);

  // Other words or another kind start at the top.
  const scope = `${kind}\n${query.trim()}`;
  useEffect(() => {
    listRef.current?.getScrollResponder()?.scrollTo({ y: 0, animated: false });
  }, [scope]);

  const close = (): void => {
    if (restoringKey === null) onClose();
  };
  handle.current = { focus: () => (history ? undefined : inputRef.current?.focus()), close };

  const openRow = (row: SearchRow): void => {
    if (restoringKey !== null) return;
    const { target } = row;
    setRestoreError(null);
    if (target.kind !== 'chat') {
      onOpenTarget(target);
      return;
    }
    const machine = machines.find((entry) => entry.id === target.machineId);
    if (machine === undefined) return;
    if ('open' in target.chat) {
      onOpen(machine, target.chat.open, target.find);
      return;
    }
    const { closed } = target.chat;
    if (!canOpen(row)) {
      const reason = closed.restoreUnavailableReason;
      setRestoreError(reason.length > 0 ? reason : SessionSearchCopy.notRestorable);
      return;
    }
    setRestoringKey(row.key);
    void onRestore(machine, closed, target.find).then(
      () => setRestoringKey(null),
      (error: unknown) => {
        setRestoringKey(null);
        setRestoreError(SessionSearchCopy.restoreFailed(error instanceof Error ? error.message : String(error)));
      },
    );
  };

  const first = sections[0]?.data[0];
  /** Search was pressed before the list had the last letters: the first row opens once it does. */
  const [submitted, setSubmitted] = useState<string | null>(null);
  useEffect(() => {
    if (submitted === null) return;
    if (submitted !== typed) setSubmitted(null);
    else if (query === typed) {
      setSubmitted(null);
      if (first !== undefined) openRow(first);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitted, typed, query]);

  const showPreview = useCallback((row: SearchRow) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    Keyboard.dismiss();
    setPreviewed(row);
  }, []);
  const showMore = (section: Section): void => {
    if (section.kind !== null) setKind(section.kind);
    else if (section.group !== null) search.openGroup(section.group);
  };

  const nowMs = Date.now();
  const loading = byDay ? chats.loading : search.loading;
  const failures = byDay ? chats.failures : search.unanswered;
  const footer = loading ? (
    <Text style={styles.footer}>{byDay ? SessionSearchCopy.loadingClosed : SearchCopy.searching}</Text>
  ) : failures.length > 0 ? (
    <NoticeCard
      tone="error"
      style={styles.notice}
      title={byDay ? SessionSearchCopy.closedFailedTitle : SearchCopy.notSearchedTitle}
      detail={
        byDay ? SessionSearchCopy.closedUnavailable(failures.join(', ')) : SearchCopy.notSearched(failures.join(', '))
      }
      action={{ label: 'Try again', onPress: byDay ? chats.retry : search.retry }}
    />
  ) : !byDay && search.building !== null ? (
    <Text style={styles.footer}>{SearchCopy.building(search.building.checked, search.building.total)}</Text>
  ) : undefined;

  const historyTitle = projectHistory === null ? '' : maskText(projectHistory.title);
  const nothing = loading ? undefined : !empty ? (
    <NothingFound title={SessionSearchCopy.nothingFound(query.trim())} detail={SessionSearchCopy.nothingFoundDetail} />
  ) : byDay ? (
    <NoticeCard
      icon="inbox"
      style={styles.notice}
      title={history ? SessionSearchCopy.noClosedTitle : SessionSearchCopy.noSessionsTitle}
      detail={history ? `No closed sessions in ${historyTitle} yet.` : SessionSearchCopy.noSessions}
    />
  ) : (
    <Text style={styles.footer}>{kind === 'files' ? SearchCopy.filesHint : SearchCopy.emptyKind}</Text>
  );

  return (
    <KeyboardAvoidingContainer
      style={[styles.fill, { paddingTop: safe.frame.paddingTop + 8, paddingBottom: panelBottom }]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      <Pressable
        style={styles.backdrop}
        accessibilityRole="button"
        accessibilityLabel={SessionSearchCopy.close}
        onPress={close}
      />
      <View style={[styles.panel, safe.sideMargins]}>
        <View style={[styles.header, history ? styles.headerAlone : null]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={SessionSearchCopy.close}
            hitSlop={8}
            style={styles.headerButton}
            onPress={close}
          >
            <ChevronLeftGlyph size={22} color={appearance.foreground} />
          </Pressable>
          <View style={styles.field}>
            <SearchGlyph size={16} color={appearance.muted} />
            <TextInput
              keyboardAppearance={appearance.light ? 'light' : 'dark'}
              ref={inputRef}
              autoFocus={!history}
              value={typed}
              onChangeText={(next) => {
                setTyped(next);
                setRestoreError(null);
              }}
              editable={restoringKey === null}
              placeholder={history ? `Search ${historyTitle} history...` : SearchCopy.placeholders[kind]}
              placeholderTextColor={appearance.muted}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="search"
              submitBehavior="blurAndSubmit"
              // CDXC:Sessions 2026-12-24 DECISION: User picked "No row looks chosen before you touch it": the first row has no highlight, though the keyboard's Search key still opens it.
              onSubmitEditing={() => setSubmitted(typed)}
            />
            {typed.length > 0 && restoringKey === null ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={SessionSearchCopy.clear}
                hitSlop={8}
                onPress={() => {
                  setTyped('');
                  inputRef.current?.focus();
                }}
              >
                <XGlyph size={16} color={appearance.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
        {history ? null : <KindChips kind={kind} onPick={setKind} />}
        {restoreError !== null ? (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {maskText(restoreError)}
          </Text>
        ) : null}
        <SectionList
          ref={listRef}
          sections={sections}
          keyExtractor={(row) => row.key}
          renderItem={({ item }) => (
            <SearchResultRow
              row={item}
              shown={maskText}
              marked={!broadcastMode}
              nowMs={nowMs}
              restoring={restoringKey === item.key}
              appearance={appearance}
              styles={rowStyles}
              onPress={openRow}
              onPreview={item.target.kind === 'chat' ? showPreview : null}
            />
          )}
          renderSectionHeader={({ section }) =>
            // A project's History is one list with no heading while it is searched (sessionSearch.ts `searchSessions`).
            section.heading.length === 0 ? null : (
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionHeading} numberOfLines={1} accessibilityRole="header">
                  {section.heading}
                </Text>
                {section.more > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={SearchCopy.moreLabel(section.more, section.heading)}
                    hitSlop={{ top: 10, bottom: 8, left: 12, right: 10 }}
                    onPress={() => showMore(section)}
                  >
                    <Text style={styles.more}>{SearchCopy.more(section.more)}</Text>
                  </Pressable>
                ) : null}
              </View>
            )
          }
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onTouchStart={search.touch}
          style={styles.list}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={nothing}
          ListFooterComponent={footer}
        />
      </View>
      <ChatPreviewSheet
        row={previewed}
        machine={
          previewed?.target.kind === 'chat'
            ? (machines.find((entry) => entry.id === (previewed.target as { machineId: string }).machineId) ?? null)
            : null
        }
        shown={maskText}
        onClose={() => setPreviewed(null)}
        onOpen={(row) => {
          setPreviewed(null);
          openRow(row);
        }}
      />
    </KeyboardAvoidingContainer>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    fill: { flex: 1, paddingHorizontal: 10 },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: SetupPalette.BACKDROP },
    panel: {
      flexShrink: 1,
      maxHeight: '100%',
      backgroundColor: appearance.input,
      borderRadius: 12,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      overflow: 'hidden',
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingTop: 8 },
    headerAlone: {
      paddingBottom: 8,
      borderBottomWidth: GhostexStrokeWidth,
      borderBottomColor: appearance.border,
    },
    headerButton: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
    field: {
      flex: 1,
      minWidth: 0,
      height: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: appearance.panel,
    },
    input: { flex: 1, minWidth: 0, paddingVertical: 0, color: appearance.foreground, fontSize: 15 },
    list: { flexGrow: 0 },
    listContent: { paddingHorizontal: 6, paddingBottom: 8 },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 10,
      paddingTop: 12,
      paddingBottom: 4,
    },
    sectionHeading: { flex: 1, color: appearance.muted, fontSize: 12, fontWeight: '600' },
    more: { color: appearance.muted, fontSize: 12 },
    footer: {
      color: appearance.muted,
      fontSize: 12,
      textAlign: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    error: { color: appearance.danger, fontSize: 13, paddingHorizontal: 14, paddingTop: 10 },
    notice: { marginHorizontal: 12, marginVertical: 12 },
  });
