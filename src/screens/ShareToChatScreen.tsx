/**
 * Send to a chat: the chat picker another app's share opens (`share/shareTarget.ts`). The chats of every computer,
 * newest first, with a search field; a tap opens that chat as a tap in the Sessions list does, in its Chat View, with
 * the shared items in its chat box (`share/shareInbox.ts`, where the user's pick is). Cancel drops the share.
 * "New chat in…" on top picks a project and starts a chat there for the share; the picker stays, share and all, until
 * that chat exists, so one that could not start loses nothing.
 * Only sessions with a Chat View are listed: a terminal has no chat box to put a picture in.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { sessionDeepLink } from '../app/deepLinkHandler';
import { openDeepLink } from '../app/deepLinks';
import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { ProjectPickerSheet } from '../chat/native/composer/ProjectPickerSheet';
import { useSheetPage } from '../components/common/AppModal';
import { AlertOutlet } from '../components/common/dialog/AlertHost';
import { PlusGlyph } from '../components/sessions/icons';
import { machineShortName } from '../components/sessions/machineNotice';
import { ShareCopy } from '../copy';
import { ShareNewChatCopy } from '../copy/share';
import { useInventoryStore } from '../inventory/store';
import { useMachinesStore } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { settleShared, sharedSummary, useShareInbox } from '../share/shareInbox';
import { attachSessionKey, useTerminalStore } from '../terminal/sessions';
import type { Appearance } from '../theme/useAppearance';
import { newSessionSheetChoicesNow } from './sessions-screen/new-session-place';
import { newChatOpener, type NewChatPlace } from './sessions-screen/newChatOpener';
import { sessionHasChatView } from './terminal-screen/session-lookups';
import { useAppearanceHeader } from './settings/useAppearanceHeader';
import { Masked } from '../broadcast/Masked';

type Props = NativeStackScreenProps<RootStackParamList, 'ShareToChat'>;

/** One chat the share can go to. */
type ChatRow = {
  key: string;
  machineId: string;
  sessionId: string;
  title: string;
  projectName: string;
  /** Computer name; stays real under Broadcast mode. */
  computer: string;
  /** When it was last used, for the newest-first order (milliseconds, 0 when unknown). */
  lastUsed: number;
  /** Lower-case words the search looks in. */
  searchText: string;
};

function lastUsedOf(...stamps: string[]): number {
  for (const stamp of stamps) {
    const time = Date.parse(stamp);
    if (Number.isFinite(time)) return time;
  }
  return 0;
}

function useChatRows(): ChatRow[] {
  const machines = useMachinesStore((state) => state.machines);
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  return useMemo(() => {
    const rows: ChatRow[] = [];
    for (const machine of machines) {
      if (machine.disabled === true) continue;
      const sessions = inventories[machine.id]?.summary?.sessions ?? [];
      const computer = machineShortName(machine);
      for (const session of sessions) {
        if (!sessionHasChatView(session)) continue;
        const title =
          [session.displayTitle, session.primaryTitle, session.terminalTitle]
            .map((value) => value.trim())
            .find((value) => value.length > 0) ?? session.alias;
        const place = session.projectName.length > 0 ? `${session.projectName} · ${computer}` : computer;
        rows.push({
          key: attachSessionKey(machine.id, session.sessionId),
          machineId: machine.id,
          sessionId: session.sessionId,
          title,
          projectName: session.projectName,
          computer,
          lastUsed: lastUsedOf(session.lastInteractionAt, session.lastActiveAt, session.updatedAt, session.createdAt),
          searchText: `${title} ${session.alias} ${place}`.toLowerCase(),
        });
      }
    }
    return rows.sort((a, b) => b.lastUsed - a.lastUsed);
  }, [inventories, machines]);
}

/** The New chat row's state: idle, a chat being created, or why the last one did not start. */
type NewChatState = { kind: 'idle' } | { kind: 'starting' } | { kind: 'failed'; message: string };

export default function ShareToChatScreen({ navigation }: Props) {
  useSheetPage();
  const appearance = useAppearanceHeader();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const arrived = useShareInbox((state) => state.arrived);
  const rows = useChatRows();
  const [query, setQuery] = useState('');
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
  const shown = words.length === 0 ? rows : rows.filter((row) => words.every((word) => row.searchText.includes(word)));
  const maskInputs = useMemo(() => shown.flatMap((row) => [row.title, row.projectName]), [shown]);
  const maskText = useWasmMaskedTexts(maskInputs);

  const leave = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('Sessions');
  }, [navigation]);

  const request = useRef(0);
  const cancel = useCallback(() => {
    request.current = 0;
    settleShared(null);
    leave();
  }, [leave]);

  // "New chat in…": the projects of every computer, and the request a tap made (0: none, or this screen is done with).
  const selectedMachineId = useMachinesStore((state) => state.selectedMachineId ?? '');
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  const machines = useMachinesStore((state) => state.machines);
  const places = useMemo(
    () => newSessionSheetChoicesNow(selectedMachineId),
    // The choices are read from both stores as they are now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inventories, machines, selectedMachineId],
  );
  const canStartNew = places.newChat !== null || places.projects.length > 0;
  const [choosing, setChoosing] = useState(false);
  const [newChat, setNewChat] = useState<NewChatState>({ kind: 'idle' });
  useEffect(
    () => () => {
      request.current = 0;
    },
    [],
  );
  const afterPicker = useRef<(() => void) | null>(null);

  const startNew = useCallback(
    async (place: NewChatPlace): Promise<void> => {
      const open = newChatOpener();
      if (open === null) {
        setNewChat({ kind: 'failed', message: ShareNewChatCopy.failed });
        return;
      }
      const mine = Date.now();
      request.current = mine;
      setNewChat({ kind: 'starting' });
      const problem = await open(place, {
        stillWanted: () => request.current === mine,
        onCreated: (sessionId) => {
          request.current = 0;
          settleShared(attachSessionKey(place.machineId, sessionId));
          leave();
        },
      });
      if (request.current !== mine) return;
      setNewChat(problem === null ? { kind: 'idle' } : { kind: 'failed', message: problem });
    },
    [leave],
  );

  // Leaving another way (Back, a swipe) is Cancel too: a share the picker left behind would wait for nothing.
  useEffect(() => navigation.addListener('beforeRemove', () => settleShared(null)), [navigation]);

  const pick = useCallback(
    (row: ChatRow) => {
      request.current = 0;
      settleShared(row.key);
      // A session the person keeps in its terminal opens in its Chat View for this, where the chat box is.
      useTerminalStore.getState().setSessionViewMode(row.key, 'chat');
      leave();
      openDeepLink(sessionDeepLink({ machineId: row.machineId, sessionId: row.sessionId, title: row.title }));
    },
    [leave],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: ShareCopy.title,
      headerLeft: () => (
        <Pressable accessibilityRole="button" onPress={cancel} hitSlop={8}>
          <Text style={styles.cancel}>{ShareCopy.cancel}</Text>
        </Pressable>
      ),
    });
  }, [cancel, navigation, styles.cancel]);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      {arrived !== null ? (
        <Text style={styles.summary}>
          <Masked text={ShareCopy.sharing(sharedSummary(arrived))} />
        </Text>
      ) : null}
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={ShareCopy.search}
        placeholderTextColor={appearance.muted}
        style={styles.search}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        returnKeyType="search"
        accessibilityLabel={ShareCopy.search}
      />
      <FlatList
        data={shown}
        keyExtractor={(row) => row.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          canStartNew ? (
            <View>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ busy: newChat.kind === 'starting', disabled: newChat.kind === 'starting' }}
                disabled={newChat.kind === 'starting'}
                onPress={() => setChoosing(true)}
                style={({ pressed }) => [styles.row, styles.newRow, pressed && styles.rowPressed]}
              >
                <View style={styles.newWords}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {newChat.kind === 'starting' ? ShareNewChatCopy.starting : ShareNewChatCopy.row}
                  </Text>
                  <Text style={styles.rowPlace}>{ShareNewChatCopy.rowDetail}</Text>
                </View>
                {/* At the end, so the words start where the chats' do. */}
                {newChat.kind === 'starting' ? (
                  <ActivityIndicator size="small" color={appearance.muted} />
                ) : (
                  <PlusGlyph size={18} color={appearance.foreground} />
                )}
              </Pressable>
              {newChat.kind === 'failed' ? (
                <Text style={styles.problem} accessibilityRole="alert">
                  <Masked text={newChat.message} />
                </Text>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {rows.length > 0 ? ShareCopy.noMatch : canStartNew ? ShareNewChatCopy.noChats : ShareCopy.noChats}
          </Text>
        }
        renderItem={({ item }) => {
          const shownTitle = maskText(item.title);
          const shownProject = item.projectName.length > 0 ? maskText(item.projectName) : '';
          const shownPlace = shownProject.length > 0 ? `${shownProject} · ${item.computer}` : item.computer;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={ShareCopy.sendTo(shownTitle)}
              onPress={() => pick(item)}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <Text style={styles.rowTitle} numberOfLines={1}>
                {shownTitle}
              </Text>
              <Text style={styles.rowPlace} numberOfLines={1}>
                {shownPlace}
              </Text>
            </Pressable>
          );
        }}
      />
      <ProjectPickerSheet
        visible={choosing}
        allComputers
        title={ShareNewChatCopy.pickProject}
        choices={places.projects}
        newChat={places.newChat}
        onClose={() => setChoosing(false)}
        onDismissed={() => {
          const work = afterPicker.current;
          afterPicker.current = null;
          work?.();
        }}
        onPick={(choice, machineIndex) => {
          const place = choice.machines[machineIndex];
          setChoosing(false);
          if (place === undefined) return;
          const work = (): void => void startNew(place);
          // iOS closes this screen only once the sheet is gone.
          if (Platform.OS === 'ios') afterPicker.current = work;
          else work();
        }}
      />
      {/* iOS: the app's root can show nothing over this page, so what a new chat asks or says is drawn here. */}
      {Platform.OS === 'ios' ? <AlertOutlet active /> : null}
    </SafeAreaView>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: appearance.background },
    cancel: { color: appearance.foreground, fontSize: 16 },
    summary: { color: appearance.muted, fontSize: 13, paddingHorizontal: 16, paddingTop: 12 },
    search: {
      marginHorizontal: 16,
      marginTop: 12,
      marginBottom: 4,
      minHeight: 40,
      paddingHorizontal: 12,
      borderRadius: 10,
      color: appearance.foreground,
      backgroundColor: appearance.input,
      fontSize: 15,
    },
    list: { paddingHorizontal: 8, paddingVertical: 8 },
    row: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, gap: 2 },
    rowPressed: { backgroundColor: appearance.cardActive },
    rowTitle: { color: appearance.foreground, fontSize: 15, fontWeight: '600' },
    rowPlace: { color: appearance.muted, fontSize: 13 },
    newRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    newWords: { flex: 1, minWidth: 0, gap: 2 },
    problem: { color: appearance.danger, fontSize: 13, paddingHorizontal: 12, paddingBottom: 8 },
    empty: { color: appearance.muted, fontSize: 14, textAlign: 'center', paddingTop: 32, paddingHorizontal: 24 },
  });
