/**
 * The Agents Hub's editor on the phone: one file from the computer (an AGENTS.md, Rules for every project, a skill's
 * SKILL.md, an agent's settings file) as plain text, with Save in the header. A strip says which agents read it.
 * Saving sends the revision the phone read; when the file changed on the computer meanwhile, both versions show and
 * the person keeps theirs or takes the computer's. Leaving with unsaved changes asks first (the page does that).
 */

import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { create } from 'zustand';

import { Glyph } from '../../../chat/native/cards/icons';
import { showToast } from '../../../components/common/appToast';
import BroadcastCover from '../../../components/common/BroadcastCover';
import { useTwoColumns } from '../../../components/common/verticalBar/VerticalBarArea';
import { AgentsHubCopy } from '../../../copy/agentsHub';
import { t } from '../../../i18n';
import type { RootStackParamList } from '../../../navigation/types';
import { readAgentsHubFile, saveAgentsHubFile } from '../../../settings/agentsHub';
import { useBroadcastMode } from '../../../settingsSync/broadcastMode';
import { GhostexRadii, GhostexStrokeWidth } from '../../../theme/palette';
import { useAppearance } from '../../../theme/useAppearance';
import { Caption, NoticeCard } from '../SettingsControls';
import { HubButton, MONOSPACE, TextBox, useHub, ViewTitle } from './parts';

type HeaderSave = { disabled: boolean; busy: boolean; onPress: () => void } | null;

/** The editor's Save, which the page's header draws (its `headerRight`, or its title row in two columns). */
const useHubHeader = create<{ save: HeaderSave }>(() => ({ save: null }));

/** Settings › Agents Hub's header button: Save while the editor is open, nothing otherwise. */
export function AgentsHubHeaderButton() {
  const appearance = useAppearance();
  const save = useHubHeader((state) => state.save);
  if (save === null) return null;
  const off = save.disabled || save.busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(AgentsHubCopy.save)}
      accessibilityState={{ disabled: off, busy: save.busy }}
      disabled={off}
      hitSlop={8}
      onPress={save.onPress}
      style={({ pressed }) => [
        styles.headerButton,
        { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
        off ? styles.dim : null,
      ]}
    >
      {save.busy ? <ActivityIndicator size="small" color={appearance.muted} /> : null}
      <Text style={[styles.headerLabel, { color: appearance.foreground }]}>{AgentsHubCopy.save}</Text>
    </Pressable>
  );
}

type EditorState =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'tooBig' }
  | {
      kind: 'ready';
      /** What the computer had when it was read or last saved. */
      base: string;
      revision: string;
      exists: boolean;
      /** The computer's version when a save found the file changed there. */
      conflict: { content: string; revision: string } | null;
    };

export function EditorView({ path, title, strip }: { path: string; title: string; strip: string | null }) {
  const { machine, projectPath, reload, setDirty } = useHub();
  const appearance = useAppearance();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute();
  const twoColumns = useTwoColumns();
  const [state, setState] = useState<EditorState>({ kind: 'loading' });
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  /*
   * CDXC:ScreenshotMode 2026-12-22 WHY: agents' settings files, MCP configs and hooks often hold API keys, and an
   * editable field draws its own text, which no mask reaches. Broadcast mode covers the file until Show this file, as
   * the Docs viewer covers a computer's file (DocViewerScreen.tsx); the desktop's Agents Hub covers its editor too
   * (apps/desktop/src/app/window/agents_hub/library_file.rs). Showing it lasts one broadcast. The draft is kept.
   */
  const broadcastMode = useBroadcastMode();
  const [shownInBroadcast, setShownInBroadcast] = useState(false);
  const [shownBroadcastMode, setShownBroadcastMode] = useState(broadcastMode);
  if (shownBroadcastMode !== broadcastMode) {
    setShownBroadcastMode(broadcastMode);
    setShownInBroadcast(false);
  }
  const covered = broadcastMode && (!shownInBroadcast || shownBroadcastMode !== broadcastMode);

  const read = useCallback(async () => {
    setState({ kind: 'loading' });
    const answer = await readAgentsHubFile(machine, path, projectPath);
    if (answer.kind === 'ok' && answer.value.kind === 'text') {
      setDraft(answer.value.content);
      setState({
        kind: 'ready',
        base: answer.value.content,
        revision: answer.value.revision,
        exists: answer.value.exists,
        conflict: null,
      });
    } else if (answer.kind === 'ok') setState({ kind: 'tooBig' });
    else setState({ kind: 'failed', message: answer.kind === 'failed' ? answer.message : AgentsHubCopy.readFailed });
  }, [machine, path, projectPath]);

  useEffect(() => {
    void read();
  }, [read]);

  const dirty = state.kind === 'ready' && (draft !== state.base || state.conflict !== null);
  useEffect(() => {
    setDirty(dirty);
  }, [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  const save = useCallback(
    async (content: string, revision: string) => {
      setSaving(true);
      const answer = await saveAgentsHubFile(machine, path, content, revision, projectPath);
      setSaving(false);
      if (answer.kind !== 'ok') {
        showToast(answer.kind === 'failed' ? answer.message : AgentsHubCopy.readFailed, { error: true });
        return;
      }
      const result = answer.value;
      if (result.kind === 'conflict') {
        setState((was) =>
          was.kind === 'ready' ? { ...was, conflict: { content: result.content, revision: result.revision } } : was,
        );
        return;
      }
      setState({ kind: 'ready', base: content, revision: result.revision, exists: true, conflict: null });
      showToast(AgentsHubCopy.saved);
      reload();
    },
    [machine, path, projectPath, reload],
  );

  // The header's Save reads the latest draft through this ref, so the button never saves an old one.
  const saveNow = useRef<() => void>(() => undefined);
  saveNow.current = () => {
    if (state.kind === 'ready' && state.conflict === null) void save(draft, state.revision);
  };
  const canSave = state.kind === 'ready' && state.conflict === null && (draft !== state.base || !state.exists);
  useEffect(() => {
    useHubHeader.setState({ save: { disabled: !canSave, busy: saving, onPress: () => saveNow.current() } });
  }, [canSave, saving]);
  useEffect(() => () => useHubHeader.setState({ save: null }), []);

  // One column: the stack header carries Save. Two columns draw it in the page's title row (SettingsPageScreen).
  useLayoutEffect(() => {
    if (route.name !== 'SettingsPage' || twoColumns) return undefined;
    navigation.setOptions({ headerRight: () => <AgentsHubHeaderButton /> });
    return () => navigation.setOptions({ headerRight: undefined });
  }, [navigation, route.name, twoColumns]);

  return (
    <>
      <ViewTitle title={title} />
      {strip !== null ? (
        <View style={[styles.strip, { borderColor: appearance.border, backgroundColor: appearance.card }]}>
          <Glyph name="info-circle" size={16} color={appearance.mutedGlyph} />
          <Text style={[styles.stripText, { color: appearance.muted }]}>{strip}</Text>
        </View>
      ) : null}
      {state.kind === 'loading' ? <ActivityIndicator color={appearance.muted} style={{ marginTop: 16 }} /> : null}
      {state.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title={AgentsHubCopy.readFailed}
          detail={state.message}
          action={{ label: AgentsHubCopy.tryAgain, onPress: () => void read() }}
        />
      ) : null}
      {state.kind === 'tooBig' ? (
        <NoticeCard title={AgentsHubCopy.tooBigTitle} detail={AgentsHubCopy.tooBigDetail} />
      ) : null}
      {state.kind === 'ready' && state.conflict !== null ? (
        <>
          <NoticeCard
            icon="alert-triangle"
            iconColor={appearance.attention}
            title={AgentsHubCopy.conflictTitle}
            detail={AgentsHubCopy.conflictDetail}
          />
          <TextBox label={AgentsHubCopy.onComputer} text={state.conflict.content} maxHeight={260} />
          <TextBox label={AgentsHubCopy.yours} text={draft} maxHeight={260} />
          <View style={styles.buttons}>
            <HubButton
              label={AgentsHubCopy.keepYours}
              primary
              busy={saving}
              onPress={() => {
                const theirs = state.conflict;
                if (theirs !== null) void save(draft, theirs.revision);
              }}
            />
            <HubButton
              label={AgentsHubCopy.takeComputers}
              disabled={saving}
              onPress={() => {
                const theirs = state.conflict;
                if (theirs === null) return;
                setDraft(theirs.content);
                setState({
                  kind: 'ready',
                  base: theirs.content,
                  revision: theirs.revision,
                  exists: true,
                  conflict: null,
                });
              }}
            />
          </View>
        </>
      ) : null}
      {state.kind === 'ready' && state.conflict === null ? (
        <>
          {!state.exists ? <Caption>{AgentsHubCopy.newFile}</Caption> : null}
          {covered ? (
            <View style={styles.cover}>
              <BroadcastCover kind="doc" onAllow={() => setShownInBroadcast(true)} />
            </View>
          ) : (
            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              scrollEnabled={false}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              textAlignVertical="top"
              accessibilityLabel={title}
              style={[
                styles.editor,
                { color: appearance.foreground, backgroundColor: appearance.input, borderColor: appearance.border },
              ]}
            />
          )}
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  headerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  headerLabel: { fontSize: 13, fontWeight: '600' },
  dim: { opacity: 0.5 },
  strip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: GhostexRadii.row,
    borderWidth: GhostexStrokeWidth,
  },
  stripText: { flex: 1, fontSize: 13, lineHeight: 18 },
  buttons: { gap: 8, marginTop: 4 },
  /** Room for the cover's card, which fills it. */
  cover: { minHeight: 320 },
  editor: {
    minHeight: 320,
    padding: 10,
    borderRadius: GhostexRadii.row,
    borderWidth: GhostexStrokeWidth,
    fontFamily: MONOSPACE,
    fontSize: 13,
    lineHeight: 19,
  },
});
