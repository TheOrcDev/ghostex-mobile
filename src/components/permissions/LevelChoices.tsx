/**
 * The three permission levels as radio cards, and Skip permissions' notice: shared by Settings › Permissions
 * and the level sheet after pairing (settings/permissionLevel.ts has the user's decision).
 */

import { useMemo, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { PermissionsCopy } from '../../copy/permissions';
import { PERMISSION_LEVELS, type PermissionLevel } from '../../settings/permissionLevel';
import { useAppearance, type Appearance } from '../../theme/useAppearance';
import BottomSheet from '../common/BottomSheet';
import { GhostexUiScale } from '../../theme/palette';

export function LevelChoices({
  level,
  disabled,
  onPick,
  notice,
}: {
  /** The level shown as picked; null while nothing is known yet. */
  level: PermissionLevel | null;
  disabled?: boolean;
  onPick: (level: PermissionLevel) => void;
  /** A card drawn inside one level's choice, under its words (Settings › Permissions' "Level not changed"). */
  notice?: { level: PermissionLevel; node: ReactNode } | null;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  return (
    <View style={styles.list} accessibilityRole="radiogroup">
      {PERMISSION_LEVELS.map((choice) => {
        const selected = choice === level;
        const words = PermissionsCopy.levels[choice];
        return (
          <Pressable
            key={choice}
            testID={`permission-level-${choice}`}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: disabled === true }}
            accessibilityLabel={words.label}
            accessibilityHint={words.detail}
            disabled={disabled}
            onPress={() => onPick(choice)}
            style={({ pressed }) => [
              styles.card,
              selected && styles.cardSelected,
              pressed && styles.cardPressed,
              disabled === true && styles.cardDisabled,
            ]}
          >
            <View style={[styles.radio, selected && styles.radioSelected]}>
              {selected ? <View style={styles.radioDot} /> : null}
            </View>
            <View style={styles.text}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>{words.label}</Text>
                {choice === 'ask-risky' ? (
                  <View style={styles.pill}>
                    <Text style={styles.pillText}>{PermissionsCopy.recommended}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.detail}>{words.detail}</Text>
              {notice?.level === choice ? <View style={styles.notice}>{notice.node}</View> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Skip permissions' notice: what agents will do, whose responsibility it is, and what still asks. */
export function SkipNoticeSheet({
  computer,
  visible,
  busy,
  onCancel,
  onConfirm,
}: {
  computer: string;
  visible: boolean;
  /** The Face ID or fingerprint check, or the save, is running. */
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const appearance = useAppearance();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const words = PermissionsCopy.notice;
  const line = (label: string, text: string) => (
    <View style={styles.noticeLine}>
      <Text style={styles.noticeLabel}>{label}</Text>
      <Text style={styles.detail}>{text}</Text>
    </View>
  );
  return (
    <BottomSheet visible={visible} onClose={busy ? () => {} : onCancel}>
      <View style={styles.sheet} testID="skip-permissions-notice">
        <Text style={styles.sheetTitle}>{words.title}</Text>
        <Text style={styles.noticeLabel}>{computer}</Text>
        <Text style={styles.body}>{words.body}</Text>
        <View style={styles.noticeBox}>
          {line(words.responsibilityLabel, words.responsibility)}
          {line(words.checkedLabel, words.checked)}
          {line(words.asksLabel, words.asks)}
        </View>
        <Text style={styles.detail}>{words.presence(Platform.OS === 'ios')}</Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onCancel}
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          >
            <Text style={styles.buttonLabel}>{words.cancel}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy }}
            disabled={busy}
            onPress={onConfirm}
            style={({ pressed }) => [
              styles.button,
              styles.buttonStrong,
              pressed && styles.buttonPressed,
              busy && styles.cardDisabled,
            ]}
          >
            <Text style={styles.buttonLabel}>{busy ? PermissionsCopy.saving : words.confirm}</Text>
          </Pressable>
        </View>
      </View>
    </BottomSheet>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    list: { gap: 8 },
    card: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      padding: 14,
      borderRadius: GhostexUiScale.chat,
      borderWidth: 1,
      borderColor: 'transparent',
      backgroundColor: appearance.panel,
    },
    cardSelected: { borderColor: appearance.foreground },
    cardPressed: { backgroundColor: appearance.neutralFillPressed },
    cardDisabled: { opacity: 0.5 },
    radio: {
      marginTop: 2,
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: appearance.muted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioSelected: { borderColor: appearance.foreground },
    radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: appearance.foreground },
    text: { flex: 1, gap: 4 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    title: { fontSize: 15, fontWeight: '600', color: appearance.foreground },
    pill: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: appearance.border,
      backgroundColor: appearance.neutralFill,
    },
    pillText: { fontSize: 11.5, color: appearance.muted },
    detail: { fontSize: 13, lineHeight: 18.5, color: appearance.muted },
    /** With the text's own gap, the card stands the card's padding below the words. */
    notice: { marginTop: 8 },
    body: { fontSize: 13.5, lineHeight: 19.5, color: appearance.foreground },
    sheet: { gap: 12, paddingTop: 2 },
    sheetTitle: { fontSize: 16.5, fontWeight: '600', color: appearance.foreground },
    noticeBox: {
      gap: 10,
      padding: 12,
      borderRadius: GhostexUiScale.chat,
      borderWidth: 1,
      borderColor: 'transparent',
      backgroundColor: appearance.panel,
    },
    noticeLine: { gap: 2 },
    noticeLabel: { fontSize: 13, fontWeight: '600', color: appearance.foreground },
    actions: { flexDirection: 'row', gap: 8, paddingTop: 4 },
    button: {
      flex: 1,
      height: 40,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 14,
      backgroundColor: appearance.neutralFill,
    },
    buttonStrong: { borderWidth: 1, borderColor: appearance.border },
    buttonPressed: { backgroundColor: appearance.neutralFillPressed },
    buttonLabel: { fontSize: 14, fontWeight: '600', color: appearance.foreground },
  });
