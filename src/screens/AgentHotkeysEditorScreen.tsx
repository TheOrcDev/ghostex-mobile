import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AGENT_HOTKEY_LABEL_MAX_LENGTH,
  AGENT_HOTKEYS_MAX_PER_AGENT,
  AGENT_NAMES,
  CONFIGURABLE_AGENT_IDS,
  formatAgentHotkeySteps,
  parseAgentHotkey,
  useAgentHotkeysStore,
  type AgentHotkey,
  type ConfigurableAgentId,
} from '../settings/agentHotkeys';
import {
  destructiveButtonFills,
  GhostexPalette,
  GhostexRadii,
  GhostexStrokeWidth,
  mixHexColors,
} from '../theme/palette';
import { readableSecondaryText } from '../theme/sidebarAppearance';
import type { Appearance } from '../theme/useAppearance';
import { useFoldCardPlacement } from '../components/common/foldAvoidance';
import { useModalSafeArea } from '../components/common/modalSafeArea';
import { SettingsCopy } from '../copy';
import { SettingsColumnsFrame } from './settings/SettingsColumns';
import { SettingsPageScrollView } from './settings/SettingsControls';
import { useAppearanceHeader } from './settings/useAppearanceHeader';
import { showAlert } from '../components/common/dialog/alert';
import { useConfirmInPlace } from '../components/common/confirmInPlace';

function makeHotkeyId(agentId: ConfigurableAgentId): string {
  return `${agentId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function AgentHotkeysEditorScreen() {
  const appearance = useAppearanceHeader();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const safe = useModalSafeArea();
  const profiles = useAgentHotkeysStore((state) => state.profiles);
  const saveProfile = useAgentHotkeysStore((state) => state.saveProfile);
  const resetAgent = useAgentHotkeysStore((state) => state.resetAgent);
  const [agentId, setAgentId] = useState<ConfigurableAgentId>('codex');
  const [agentPickerVisible, setAgentPickerVisible] = useState(false);
  // Half folded like a laptop the agent picker stands below the fold, or above it when it does not fit.
  const pickerPlacement = useFoldCardPlacement({ avoidsKeyboard: false });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [hotkey, setHotkey] = useState('');

  const agentHotkeys = profiles[agentId];
  const editingIndex = useMemo(
    () => agentHotkeys.findIndex((item) => item.id === editingId),
    [agentHotkeys, editingId],
  );

  const clearEditor = (): void => {
    setEditingId(null);
    setLabel('');
    setHotkey('');
  };

  const chooseAgent = (nextAgentId: ConfigurableAgentId): void => {
    setAgentId(nextAgentId);
    setAgentPickerVisible(false);
    clearEditor();
  };

  const editHotkey = (item: AgentHotkey): void => {
    setEditingId(item.id);
    setLabel(item.label);
    setHotkey(formatAgentHotkeySteps(item.steps));
  };

  const submitHotkey = (): void => {
    const normalizedLabel = label.trim();
    if (normalizedLabel.length === 0) {
      showAlert('Missing Label', 'Enter the short label shown on the agent key.');
      return;
    }
    const parsed = parseAgentHotkey(hotkey);
    if (typeof parsed === 'string') {
      showAlert('Invalid Hotkey', parsed);
      return;
    }
    if (editingIndex < 0 && agentHotkeys.length >= AGENT_HOTKEYS_MAX_PER_AGENT) {
      showAlert(
        'Hotkey Limit Reached',
        `${AGENT_NAMES[agentId]} can have at most ${AGENT_HOTKEYS_MAX_PER_AGENT} hotkeys.`,
      );
      return;
    }
    const next = agentHotkeys.map((item) => ({
      ...item,
      steps: item.steps.map((itemStep) => ({ ...itemStep, mods: { ...itemStep.mods } })),
    }));
    const item: AgentHotkey = {
      id: editingIndex >= 0 ? next[editingIndex].id : makeHotkeyId(agentId),
      label: normalizedLabel,
      steps: parsed,
    };
    if (editingIndex >= 0) next[editingIndex] = item;
    else next.push(item);
    const error = saveProfile(agentId, next);
    if (error !== null) {
      showAlert('Cannot Save Hotkey', error);
      return;
    }
    clearEditor();
  };

  const removeHotkey = (id: string): void => {
    const next = agentHotkeys.filter((item) => item.id !== id);
    const error = saveProfile(agentId, next);
    if (error !== null) {
      showAlert('Cannot Remove Hotkey', error);
      return;
    }
    if (editingId === id) clearEditor();
  };

  const moveHotkey = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= agentHotkeys.length) return;
    const next = [...agentHotkeys];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    const error = saveProfile(agentId, next);
    if (error !== null) showAlert('Cannot Move Hotkey', error);
  };

  // Restore defaults asks "Are you sure?" on its own button first (components/common/confirmInPlace.ts); the key
  // names the agent, so picking another agent does not carry the question over.
  const confirm = useConfirmInPlace();
  const handleReset = (): void => {
    confirm.press(`reset:${agentId}`, () => {
      resetAgent(agentId);
      clearEditor();
    });
  };

  return (
    <SettingsColumnsFrame title={SettingsCopy.agentHotkeysTitle}>
      <SafeAreaView style={styles.container} edges={['bottom']}>
        <SettingsPageScrollView keyboardAware contentContainerStyle={styles.list}>
          <Text style={styles.status}>{SettingsCopy.agentHotkeysIntro}</Text>

          <Text style={styles.fieldLabel}>Agent</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select agent"
            accessibilityValue={{ text: AGENT_NAMES[agentId] }}
            style={styles.dropdown}
            onPress={() => setAgentPickerVisible(true)}
          >
            <Text style={styles.dropdownLabel}>{AGENT_NAMES[agentId]}</Text>
            <Text style={styles.dropdownChevron}>⌄</Text>
          </Pressable>

          <Text style={styles.sectionHeader}>Current hotkeys</Text>
          {agentHotkeys.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>No agent hotkeys configured.</Text>
            </View>
          ) : (
            agentHotkeys.map((item, index) => (
              <View key={item.id} style={styles.hotkeyRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${item.label}`}
                  style={styles.hotkeyMain}
                  onPress={() => editHotkey(item)}
                >
                  <Text style={styles.hotkeyLabel}>{item.label}</Text>
                  <Text style={styles.hotkeyChord}>{formatAgentHotkeySteps(item.steps)}</Text>
                </Pressable>
                <View style={styles.rowActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Move ${item.label} earlier`}
                    disabled={index === 0}
                    style={({ pressed }) => [
                      styles.smallButton,
                      pressed && styles.smallButtonPressed,
                      index === 0 && styles.disabled,
                    ]}
                    onPress={() => moveHotkey(index, -1)}
                  >
                    <Text style={styles.smallButtonLabel}>↑</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Move ${item.label} later`}
                    disabled={index === agentHotkeys.length - 1}
                    style={({ pressed }) => [
                      styles.smallButton,
                      pressed && styles.smallButtonPressed,
                      index === agentHotkeys.length - 1 && styles.disabled,
                    ]}
                    onPress={() => moveHotkey(index, 1)}
                  >
                    <Text style={styles.smallButtonLabel}>↓</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item.label}`}
                    style={({ pressed }) => [styles.smallButton, pressed && styles.smallButtonPressed]}
                    onPress={() => removeHotkey(item.id)}
                  >
                    <Text style={styles.removeLabel}>×</Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}

          <Text style={styles.sectionHeader}>{editingIndex >= 0 ? 'Edit hotkey' : 'Add hotkey'}</Text>
          <Text style={styles.fieldLabel}>Label</Text>
          <TextInput
            keyboardAppearance={appearance.light ? 'light' : 'dark'}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={AGENT_HOTKEY_LABEL_MAX_LENGTH}
            placeholder="e.g. HISTORY"
            placeholderTextColor={appearance.muted}
            style={styles.input}
            value={label}
            onChangeText={setLabel}
          />
          <Text style={styles.fieldLabel}>Hotkey</Text>
          <TextInput
            keyboardAppearance={appearance.light ? 'light' : 'dark'}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="e.g. Ctrl+R"
            placeholderTextColor={appearance.muted}
            style={styles.input}
            value={hotkey}
            onChangeText={setHotkey}
          />
          <Text style={styles.help}>
            Use Ctrl, Option, or Shift with a character or named key. For a sequence, use “then”: Ctrl+C then Ctrl+C.
          </Text>

          <View style={styles.editorActions}>
            <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={submitHotkey}>
              <Text style={styles.primaryButtonLabel}>{editingIndex >= 0 ? 'Update hotkey' : 'Add hotkey'}</Text>
            </Pressable>
            {editingIndex >= 0 ? (
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.secondaryButtonPressed]}
                onPress={clearEditor}
              >
                <Text style={styles.secondaryButtonLabel}>Cancel edit</Text>
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.resetButton, pressed && styles.resetButtonPressed]}
            onPress={handleReset}
          >
            <Text style={styles.resetButtonLabel}>
              {confirm.label(`reset:${agentId}`, `Restore ${AGENT_NAMES[agentId]} defaults`)}
            </Text>
          </Pressable>
        </SettingsPageScrollView>

        <Modal
          animationType="fade"
          transparent
          visible={agentPickerVisible}
          onRequestClose={() => setAgentPickerVisible(false)}
        >
          <Pressable
            style={[styles.backdrop, safe.cardPadding(24), pickerPlacement.style]}
            onPress={() => setAgentPickerVisible(false)}
          >
            <ScrollView style={styles.pickerCard} onLayout={pickerPlacement.onCardLayout} contentContainerStyle={{ padding: 14, gap: 6 }}>
              <Text style={styles.pickerTitle}>Select agent</Text>
              {CONFIGURABLE_AGENT_IDS.map((option) => (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: option === agentId }}
                  style={styles.pickerRow}
                  onPress={() => chooseAgent(option)}
                >
                  <Text style={styles.pickerRowLabel}>{AGENT_NAMES[option]}</Text>
                  {option === agentId ? <Text style={styles.selectedMark}>✓</Text> : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </SettingsColumnsFrame>
  );
}

/** The Restore defaults label, and the destructive fill under it. */
const RESET_COLOR = '#FF7B72';

function createStyles(appearance: Appearance) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: appearance.background,
    },
    list: {
      padding: 12,
      paddingBottom: 28,
      gap: 8,
    },
    status: {
      color: appearance.muted,
      fontSize: 12,
      lineHeight: 18,
      marginBottom: 4,
    },
    sectionHeader: {
      color: appearance.muted,
      fontSize: 12,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginTop: 14,
      paddingHorizontal: 4,
    },
    fieldLabel: {
      color: appearance.muted,
      fontSize: 12,
      paddingHorizontal: 4,
      marginTop: 4,
    },
    dropdown: {
      minHeight: 46,
      paddingHorizontal: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    dropdownLabel: {
      color: appearance.foreground,
      fontSize: 15,
      fontWeight: '600',
    },
    dropdownChevron: {
      color: appearance.mutedGlyph,
      fontSize: 20,
    },
    hotkeyRow: {
      minHeight: 54,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      overflow: 'hidden',
    },
    hotkeyMain: {
      flex: 1,
      paddingHorizontal: 12,
      paddingVertical: 8,
      gap: 3,
    },
    hotkeyLabel: {
      color: appearance.foreground,
      fontSize: 14,
      fontWeight: '600',
    },
    hotkeyChord: {
      color: appearance.muted,
      fontSize: 11,
    },
    rowActions: {
      flexDirection: 'row',
      gap: 4,
      paddingRight: 7,
    },
    smallButton: {
      width: 30,
      height: 32,
      borderRadius: GhostexRadii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: appearance.neutralFill,
    },
    smallButtonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    smallButtonLabel: {
      color: appearance.foreground,
      fontSize: 15,
    },
    removeLabel: {
      color: readableSecondaryText(RESET_COLOR, appearance.foreground, [
        mixHexColors(appearance.light ? '#000000' : '#ffffff', appearance.card, appearance.light ? 7 : 10),
        mixHexColors(appearance.light ? '#000000' : '#ffffff', appearance.card, appearance.light ? 15 : 18),
      ]),
      fontSize: 19,
      lineHeight: 20,
    },
    disabled: {
      opacity: 0.3,
    },
    emptyCard: {
      minHeight: 52,
      paddingHorizontal: 12,
      justifyContent: 'center',
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    emptyText: {
      color: appearance.muted,
      fontSize: 13,
    },
    input: {
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.input,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
      color: appearance.foreground,
      fontSize: 14,
    },
    help: {
      color: appearance.muted,
      fontSize: 11,
      lineHeight: 16,
      paddingHorizontal: 4,
    },
    editorActions: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 4,
    },
    primaryButton: {
      minHeight: 44,
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.primaryFill,
    },
    primaryButtonLabel: {
      color: appearance.foreground,
      fontSize: 14,
      fontWeight: '700',
    },
    secondaryButton: {
      minHeight: 44,
      paddingHorizontal: 15,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.neutralFill,
    },
    secondaryButtonPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    secondaryButtonLabel: {
      color: appearance.foreground,
      fontSize: 14,
    },
    resetButton: {
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
      borderRadius: GhostexRadii.row,
      backgroundColor: destructiveButtonFills(RESET_COLOR, appearance.light).rest,
    },
    resetButtonPressed: {
      backgroundColor: destructiveButtonFills(RESET_COLOR, appearance.light).pressed,
    },
    resetButtonLabel: {
      color: readableSecondaryText(RESET_COLOR, appearance.foreground, [
        mixHexColors(RESET_COLOR, appearance.background, appearance.light ? 10 : 18),
        mixHexColors(RESET_COLOR, appearance.background, appearance.light ? 22 : 32),
      ]),
      fontSize: 14,
      fontWeight: '600',
    },
    backdrop: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      backgroundColor: 'rgba(0,0,0,0.72)',
    },
    pickerCard: {
      width: '100%',
      maxWidth: 420,
      flexGrow: 0,
      borderRadius: GhostexRadii.card,
      backgroundColor: appearance.card,
      borderWidth: GhostexStrokeWidth,
      borderColor: appearance.border,
    },
    pickerTitle: {
      color: appearance.foreground,
      fontSize: 17,
      fontWeight: '700',
      paddingHorizontal: 8,
      paddingVertical: 6,
    },
    pickerRow: {
      minHeight: 46,
      paddingHorizontal: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: GhostexRadii.row,
      backgroundColor: appearance.background,
    },
    pickerRowLabel: {
      color: appearance.foreground,
      fontSize: 15,
    },
    selectedMark: {
      color: appearance.accent,
      fontSize: 17,
      fontWeight: '700',
    },
  });
}
