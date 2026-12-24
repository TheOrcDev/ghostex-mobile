/**
 * edit the per-computer voice-app shortcuts
 * (up to 4) inside adaptive `ViewerSheet`.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import type { Appearance } from '../../theme/useAppearance';
import {
  DeckButton,
  KeyBadgeRow,
  RemoteScreenIcon,
  SectionList,
  ViewerSheet,
  useRemoteScreenAppearance,
  viewerFg55,
  viewerFg74,
} from '../ui';
import { SkydiveShortcutIcon } from './MicIcons';
import {
  MAX_MIC_SHORTCUTS,
  createEmptyMicShortcut,
  createFnMicShortcut,
  isMacPlatform,
  micShortcutKeyPresetsForPlatform,
  takeOverShortcut,
  type MicComputerPlatform,
  type MicShortcut,
  type MicShortcutIconKind,
  type MicShortcutKeyPreset,
} from './micShortcutsModel';

export type MicShortcutsSheetProps = {
  visible: boolean;
  computerName: string;
  /** Host platform (`macos`, `windows`, `linux`) so macOS-only `fn` / Dictation choices appear only on Mac. */
  computerPlatform?: MicComputerPlatform | null;
  /** Whether the connected computer announces `remoteScreenFnKey` (defaults true for standalone/tests). */
  supportsFnKey?: boolean;
  shortcuts: readonly MicShortcut[];
  onSave: (next: MicShortcut[]) => void;
  onClose: () => void;
  /**
   * Optional hook into All keys panel to capture a custom key sequence.
   * When omitted, tapping a shortcut's keys opens an inline preset picker inside the sheet.
   */
  onPickKeys?: (shortcut: MicShortcut, applyKeys: (nextKeys: string[]) => void) => void;
  testID?: string;
};

export function renderShortcutIcon(icon: MicShortcutIconKind, size: number, color: string) {
  switch (icon) {
    case 'skydive':
      return <SkydiveShortcutIcon size={size} color={color} />;
    case 'stop':
      return <RemoteScreenIcon name="player-stop" size={Math.max(16, size - 2)} color={color} />;
    case 'dictation':
      return <RemoteScreenIcon name="microphone" size={Math.max(16, size - 2)} color={color} />;
    case 'custom':
      return <RemoteScreenIcon name="command" size={Math.max(16, size - 2)} color={color} />;
  }
}

export function MicShortcutsSheet({
  visible,
  computerName,
  computerPlatform,
  supportsFnKey = true,
  shortcuts,
  onSave,
  onClose,
  onPickKeys,
  testID = 'mic-shortcuts-sheet',
}: MicShortcutsSheetProps) {
  const appearance = useRemoteScreenAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  const isMac = isMacPlatform(computerPlatform);
  const presets = useMemo(
    () => micShortcutKeyPresetsForPlatform(computerPlatform, supportsFnKey),
    [computerPlatform, supportsFnKey],
  );

  const [draft, setDraft] = useState<MicShortcut[]>(() => [...shortcuts]);
  const [pickingId, setPickingId] = useState<string | null>(null);

  // Copied once as the sheet opens: the computer's status, polled every 3 s, must not throw away
  // what the user is typing.
  const wasVisible = useRef(false);
  useEffect(() => {
    if (visible && !wasVisible.current) {
      setDraft(shortcuts.map((item) => ({ ...item, keys: [...item.keys] })));
      setPickingId(null);
    }
    wasVisible.current = visible;
  }, [visible, shortcuts]);

  const handleDone = () => {
    const cleaned = draft
      .map((item) => ({
        ...item,
        label: item.label.trim() || item.keys.join(' ') || RemoteScreenMicCopy.shortcutFallback,
      }))
      .slice(0, MAX_MIC_SHORTCUTS);
    onSave(cleaned);
    onClose();
  };

  const handleLabelChange = (id: string, label: string) => {
    setDraft((prev) => prev.map((item) => (item.id === id ? { ...item, label } : item)));
  };

  const handleKeysChange = (id: string, keys: string[], preset?: MicShortcutKeyPreset) => {
    // Keys picked here make the button the user's own: it stops following the computer.
    setDraft((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = takeOverShortcut(item, keys);
        const isUntitled =
          next.label.trim() === '' || next.label.trim() === RemoteScreenMicCopy.shortcutFallback;
        if (isUntitled && preset?.suggestedTitle !== undefined) {
          next.label = preset.suggestedTitle;
        }
        if (next.icon === 'custom' && preset?.suggestedIcon !== undefined) {
          next.icon = preset.suggestedIcon;
        }
        return next;
      }),
    );
    setPickingId(null);
  };

  const handleDelete = (id: string) => {
    setDraft((prev) => prev.filter((item) => item.id !== id));
    if (pickingId === id) setPickingId(null);
  };

  const handleAdd = () => {
    setDraft((prev) => {
      if (prev.length >= MAX_MIC_SHORTCUTS) return prev;
      return [...prev, createEmptyMicShortcut(prev)];
    });
  };

  const handleAddFn = () => {
    setDraft((prev) => {
      if (prev.length >= MAX_MIC_SHORTCUTS) return prev;
      if (prev.some((item) => item.keys.length === 1 && item.keys[0] === 'fn')) {
        return prev;
      }
      return [...prev, createFnMicShortcut(prev)];
    });
  };

  const showAddFn =
    isMac &&
    supportsFnKey &&
    draft.length < MAX_MIC_SHORTCUTS &&
    !draft.some((item) => item.keys.length === 1 && item.keys[0] === 'fn');

  const handleTapKeys = (shortcut: MicShortcut) => {
    if (onPickKeys) {
      onPickKeys(shortcut, (nextKeys) => handleKeysChange(shortcut.id, nextKeys));
      return;
    }
    setPickingId((prev) => (prev === shortcut.id ? null : shortcut.id));
  };

  /** Where a shortcut's keys came from when they follow the computer; none once picked here. */
  const keysOriginLine = (item: MicShortcut): string | null => {
    if (item.follows === undefined || item.app === undefined) return null;
    switch (item.keysSource) {
      case 'setting':
        return RemoteScreenMicCopy.keysFromApp(item.app);
      case 'default':
        return RemoteScreenMicCopy.keysAppDefault(item.app);
      case 'unreadable':
        return RemoteScreenMicCopy.keysAppUnreadable(item.app);
      default:
        return null;
    }
  };

  const doneButton = (
    <Pressable
      testID="mic-shortcuts-done"
      accessibilityRole="button"
      accessibilityLabel={RemoteScreenMicCopy.done}
      onPress={handleDone}
      style={({ pressed }) => [styles.donePill, pressed && styles.donePillPressed]}
    >
      <Text style={styles.doneLabel}>{RemoteScreenMicCopy.done}</Text>
    </Pressable>
  );

  return (
    <ViewerSheet
      visible={visible}
      onClose={handleDone}
      title={RemoteScreenMicCopy.shortcutsTitle}
      headerRight={doneButton}
      testID={testID}
    >
      {draft.length > 0 ? (
        <SectionList flush style={styles.list}>
          {draft.map((item) => {
            const isPicking = pickingId === item.id;
            return (
              <View key={item.id}>
                <View style={styles.editRow} testID={`mic-shortcut-row-${item.id}`}>
                  <View style={styles.iconWrap}>
                    {renderShortcutIcon(item.icon, 22, appearance.foreground)}
                  </View>
                  <TextInput
                    testID={`mic-shortcut-name-${item.id}`}
                    value={item.label}
                    onChangeText={(text) => handleLabelChange(item.id, text)}
                    placeholder={RemoteScreenMicCopy.namePlaceholder}
                    placeholderTextColor={fg55}
                    maxLength={28}
                    returnKeyType="done"
                    style={styles.nameField}
                    accessibilityLabel={RemoteScreenMicCopy.shortcutNameLabel(item.label)}
                  />
                  <Pressable
                    testID={`mic-shortcut-keys-${item.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={RemoteScreenMicCopy.changeKeysLabel(item.label)}
                    onPress={() => handleTapKeys(item)}
                    style={({ pressed }) => [
                      styles.keysField,
                      isPicking && styles.keysFieldActive,
                      pressed && styles.keysFieldPressed,
                    ]}
                  >
                    {item.keys.length > 0 ? (
                      <KeyBadgeRow keys={item.keys} />
                    ) : (
                      <Text style={styles.keysPlaceholder}>{RemoteScreenMicCopy.keysPlaceholder}</Text>
                    )}
                  </Pressable>
                  <Pressable
                    testID={`mic-shortcut-delete-${item.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={RemoteScreenMicCopy.removeShortcutLabel(item.label)}
                    onPress={() => handleDelete(item.id)}
                    hitSlop={6}
                    style={({ pressed }) => [styles.trashBtn, pressed && styles.trashBtnPressed]}
                  >
                    <RemoteScreenIcon name="trash" size={18} color={fg74} />
                  </Pressable>
                </View>

                {keysOriginLine(item) !== null ? (
                  <Text style={styles.keysOrigin} testID={`mic-shortcut-origin-${item.id}`}>
                    {keysOriginLine(item)}
                  </Text>
                ) : null}

                {isPicking ? (
                  <View style={styles.presetWrap}>
                    {presets.map((preset) => (
                      <Pressable
                        key={preset.label}
                        testID={`mic-shortcut-preset-${preset.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                        accessibilityRole="button"
                        accessibilityLabel={preset.label}
                        onPress={() => handleKeysChange(item.id, [...preset.keys], preset)}
                        style={({ pressed }) => [
                          styles.presetChip,
                          pressed && styles.presetChipPressed,
                        ]}
                      >
                        {preset.caption !== undefined ? (
                          <Text style={styles.presetCaption}>{preset.caption}</Text>
                        ) : null}
                        <KeyBadgeRow keys={preset.keys} />
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </SectionList>
      ) : null}

      {showAddFn ? (
        <Pressable
          testID="mic-shortcuts-add-fn"
          accessibilityRole="button"
          accessibilityLabel={RemoteScreenMicCopy.addFnShortcutLabel}
          onPress={handleAddFn}
          style={({ pressed }) => [styles.quickAddRow, pressed && styles.quickAddRowPressed]}
        >
          <RemoteScreenIcon name="world" size={18} color={appearance.foreground} />
          <Text style={styles.quickAddLabel}>{RemoteScreenMicCopy.fnOncePreset}</Text>
          <KeyBadgeRow keys={['fn']} />
          <RemoteScreenIcon name="plus" size={16} color={fg74} strokeWidth={2} />
        </Pressable>
      ) : null}

      {draft.length < MAX_MIC_SHORTCUTS ? (
        <DeckButton
          testID="mic-shortcuts-add"
          label={RemoteScreenMicCopy.addShortcut}
          iconNode={<RemoteScreenIcon name="plus" size={18} color={appearance.foreground} strokeWidth={2} />}
          radius={12}
          onPress={handleAdd}
        />
      ) : null}

      <Text style={styles.hint}>
        {RemoteScreenMicCopy.shortcutsHint(computerName)}
      </Text>
    </ViewerSheet>
  );
}

const createStyles = (appearance: Appearance) => {
  const fg74 = viewerFg74(appearance);
  const fg55 = viewerFg55(appearance);
  return StyleSheet.create({
    list: {
      marginBottom: 10,
    },
    donePill: {
      height: 34,
      paddingHorizontal: 14,
      borderRadius: 9,
      backgroundColor: appearance.mainButton,
      alignItems: 'center',
      justifyContent: 'center',
    },
    donePillPressed: {
      backgroundColor: appearance.mainButtonPressed,
    },
    doneLabel: {
      color: appearance.mainButtonText,
      fontSize: 13,
      lineHeight: 16,
      fontWeight: '600',
    },
    editRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 58,
      paddingTop: 8,
      paddingBottom: 8,
      paddingLeft: 14,
      paddingRight: 8,
      gap: 9,
    },
    iconWrap: {
      width: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nameField: {
      flex: 1,
      minWidth: 0,
      height: 40,
      paddingHorizontal: 11,
      borderRadius: 9,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: appearance.border,
      color: appearance.foreground,
      fontSize: 15,
      fontWeight: '500',
    },
    keysField: {
      height: 40,
      paddingHorizontal: 10,
      borderRadius: 9,
      backgroundColor: 'rgba(255,255,255,0.07)',
      borderWidth: 1,
      borderColor: appearance.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
    },
    keysFieldActive: {
      borderColor: appearance.accent,
      backgroundColor: 'rgba(255,255,255,0.12)',
    },
    keysFieldPressed: {
      backgroundColor: 'rgba(255,255,255,0.13)',
    },
    keysPlaceholder: {
      color: fg55,
      fontSize: 13,
      fontWeight: '500',
    },
    keysOrigin: {
      color: fg55,
      fontSize: 12,
      lineHeight: 16,
      paddingLeft: 14 + 22 + 9,
      paddingRight: 14,
      paddingBottom: 8,
      marginTop: -2,
    },
    trashBtn: {
      width: 34,
      height: 40,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    trashBtnPressed: {
      backgroundColor: appearance.neutralFill,
    },
    presetWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      paddingHorizontal: 14,
      paddingBottom: 10,
    },
    presetChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 8,
      backgroundColor: 'rgba(255,255,255,0.06)',
      borderWidth: 1,
      borderColor: appearance.border,
    },
    presetChipPressed: {
      backgroundColor: 'rgba(255,255,255,0.14)',
    },
    presetCaption: {
      color: fg74,
      fontSize: 12.5,
      lineHeight: 16,
      fontWeight: '600',
    },
    quickAddRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      height: 46,
      paddingHorizontal: 14,
      marginBottom: 8,
      borderRadius: 12,
      backgroundColor: appearance.neutralFill,
      borderWidth: 1,
      borderColor: appearance.border,
    },
    quickAddRowPressed: {
      backgroundColor: appearance.neutralFillPressed,
    },
    quickAddLabel: {
      flex: 1,
      color: appearance.foreground,
      fontSize: 15,
      lineHeight: 18,
      fontWeight: '600',
    },
    hint: {
      color: fg74,
      fontSize: 13,
      lineHeight: 18,
      paddingTop: 12,
      paddingHorizontal: 2,
    },
  });
};
