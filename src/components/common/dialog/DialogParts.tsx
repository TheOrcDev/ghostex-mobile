/**
 * What goes inside a `DialogSheet`: the title, the message, full-width buttons stacked with the action on top and
 * Cancel under it, and choice rows for three or more choices. Shared by `showAlert()`, `ConfirmDialog`, `PromptDialog`
 * and `ActionSheet`, so every dialog in the app reads the same.
 *
 * CDXC:PhoneDialogs 2026-11-28 DECISION:
 * User, picking from the dialogs page: buttons always stacked, full width (never side by side), the main action one
 * step brighter than the neutral fill and never the accent colour.
 *
 * CDXC:PhoneDialogs 2026-12-01 DECISION:
 * Issue #969: in dark mode the red Close Session button was nearly unreadable (white on near white before the dialog
 * sheet, then a pink label on a red tint). User brief for the fix: "Buttons are never accent coloured, no coloured
 * tints." A destructive button is the neutral fill (as Cancel) with a red label, readable on that fill at rest and
 * pressed in every theme (`dialogDangerLabel`). Not the brighter main-action fill: no red reaches 4.5:1 on it in the
 * dark themes, so the label washed to grey. Supersedes the soft red tint of 2026-11-28.
 */

import { useMemo, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAppearance, type Appearance } from '../../../theme/useAppearance';
import { colorOver, colorWithOpacity, GhostexPalette, GhostexRadii, SidebarPalette } from '../../../theme/palette';
import { readableSecondaryText } from '../../../theme/sidebarAppearance';
import { dialogSolidFill } from './DialogSheet';
import { ComputerNameText } from '../../../broadcast/ComputerName';

export function useDialogStyles() {
  const appearance = useAppearance();
  return useMemo(() => createDialogStyles(appearance), [appearance]);
}

export function DialogTitle({ children }: { children: string }) {
  const styles = useDialogStyles();
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

/**
 * The message under the title. It scrolls between the title and the buttons when it is too long for the sheet.
 * `selectable`: monospace text that can be selected and copied (a command to run by hand).
 */
export function DialogMessage({ children, selectable = false }: { children: ReactNode; selectable?: boolean }) {
  const styles = useDialogStyles();
  return (
    <ScrollView style={styles.messageScroll} bounces={false}>
      <Text selectable={selectable} style={[styles.message, selectable && styles.messageMono]}>
        {children}
      </Text>
    </ScrollView>
  );
}

export type DialogButtonKind = 'primary' | 'neutral' | 'destructive';

export function DialogButton({
  label,
  kind,
  onPress,
  disabled = false,
}: {
  label: string;
  kind: DialogButtonKind;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useDialogStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.buttonPrimary,
        pressed && (kind === 'primary' ? styles.buttonPrimaryPressed : styles.buttonPressed),
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonLabel, kind === 'destructive' && styles.buttonLabelDestructive]}>{label}</Text>
    </Pressable>
  );
}

/** The stacked buttons at the bottom of a dialog: pass them action first, Cancel last. */
export function DialogButtons({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useDialogStyles();
  return <View style={[styles.buttons, style]}>{children}</View>;
}

/**
 * One choice of three or more: a row with an optional muted detail, a red destructive label, or a radio mark.
 * `recommended` adds the quiet muted "Recommended" after the label: plain text, no pill, fill or border, like the
 * chat's question cards (`RecommendedMark` in chat/native/cards/askCard.tsx, CDXC:SessionChat 2026-11-02).
 */
export function DialogRow({
  label,
  detail,
  destructive = false,
  disabled = false,
  recommended = false,
  detailOneLine = false,
  selected,
  machineId,
  onPress,
}: {
  label: string;
  /** The saved computer a row names: its own name stays readable in Broadcast mode (src/broadcast/ComputerName.tsx). */
  machineId?: string;
  detail?: string;
  /** Keeps the detail on one line, cut with an ellipsis (a name that can run long). */
  detailOneLine?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  recommended?: boolean;
  /** Set on every row of a list that picks one: the row is a radio button, on when true. */
  selected?: boolean;
  onPress: () => void;
}) {
  const styles = useDialogStyles();
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityLabel={recommended ? `${label}, Recommended` : undefined}
      accessibilityState={selected === undefined ? { disabled } : { selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.buttonPressed, disabled && styles.disabled]}
    >
      <View style={styles.rowText}>
        {recommended ? (
          <View style={styles.rowLine}>
            <Text style={[styles.rowLabel, styles.rowLabelShrink, destructive && styles.buttonLabelDestructive]}>
              {label}
            </Text>
            <Text style={styles.rowRecommended}>Recommended</Text>
          </View>
        ) : (
          machineId !== undefined ? (
            <ComputerNameText machineId={machineId} style={[styles.rowLabel, destructive && styles.buttonLabelDestructive]}>
              {label}
            </ComputerNameText>
          ) : (
            <Text style={[styles.rowLabel, destructive && styles.buttonLabelDestructive]}>{label}</Text>
          )
        )}
        {detail !== undefined && detail.length > 0 ? (
          <Text style={styles.rowDetail} {...(detailOneLine ? { numberOfLines: 1 } : {})}>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected !== undefined ? (
        <View style={[styles.radio, selected && styles.radioOn]}>
          {selected ? <View style={styles.radioDot} /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

/** The rows of a choice dialog; they scroll when there are more than fit. */
export function DialogRows({ children }: { children: ReactNode }) {
  const styles = useDialogStyles();
  return (
    <ScrollView style={styles.rowsScroll} contentContainerStyle={styles.rows} bounces={false}>
      {children}
    </ScrollView>
  );
}

/** The chat's light destructive red (`transcript/theme.ts`), deep enough to stay red on a light grey fill. */
const LIGHT_DIALOG_DANGER = '#c53030';

/**
 * The destructive label: the theme's red, made readable only on the neutral fill it sits on in a dialog (a
 * destructive button or row, at rest and pressed). The app-wide `danger` is readable on every fill (bright pressed
 * ones too), which washes it almost white in the dark themes.
 */
export function dialogDangerLabel(appearance: Appearance): string {
  const panel = dialogSolidFill(appearance);
  // The default red is too light for a grey fill on a light sheet and just short on a dark one (mixing it toward the
  // text turns it pink): the chat's deeper light destructive red and the desktop's brighter danger-row red
  // (`MENU_DANGER`) read as red there. A light theme's own red darkens toward black, not toward its warm grey ink,
  // which would turn it brown.
  const hue = appearance.dangerHue ?? GhostexPalette.DANGER;
  const designed =
    hue === GhostexPalette.DANGER ? (appearance.light ? LIGHT_DIALOG_DANGER : SidebarPalette.MENU_DANGER) : hue;
  return readableSecondaryText(designed, appearance.light ? '#000000' : appearance.foreground, [
    colorOver(appearance.neutralFill, panel),
    colorOver(appearance.neutralFillPressed, panel),
  ]);
}

const createDialogStyles = (appearance: Appearance) =>
  StyleSheet.create({
    title: { color: appearance.foreground, fontSize: 17, lineHeight: 22, fontWeight: '600' },
    messageScroll: { flexGrow: 0, flexShrink: 1, marginTop: 6 },
    message: { color: colorWithOpacity(appearance.foreground, 74), fontSize: 14, lineHeight: 20 },
    messageMono: {
      color: appearance.foreground,
      fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
      fontSize: 13,
      backgroundColor: appearance.input,
      borderRadius: GhostexRadii.input,
      padding: 10,
      overflow: 'hidden',
    },
    buttons: { gap: 8, marginTop: 20 },
    button: {
      minHeight: 46,
      borderRadius: GhostexRadii.control,
      paddingHorizontal: 14,
      paddingVertical: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: appearance.neutralFill,
    },
    buttonPressed: { backgroundColor: appearance.neutralFillPressed },
    buttonPrimary: { backgroundColor: appearance.primaryFill },
    buttonPrimaryPressed: { backgroundColor: appearance.primaryFillPressed },
    buttonLabel: { color: appearance.foreground, fontSize: 15, fontWeight: '600', textAlign: 'center' },
    buttonLabelDestructive: { color: dialogDangerLabel(appearance) },
    disabled: { opacity: 0.4 },
    rowsScroll: { flexGrow: 0, flexShrink: 1, marginTop: 14 },
    rows: { gap: 6 },
    row: {
      minHeight: 48,
      borderRadius: GhostexRadii.control,
      paddingHorizontal: 14,
      paddingVertical: 9,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: appearance.neutralFill,
    },
    rowText: { flex: 1, minWidth: 0 },
    rowLabel: { color: appearance.foreground, fontSize: 15, fontWeight: '600' },
    rowLine: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8 },
    rowLabelShrink: { flexShrink: 1 },
    rowRecommended: { color: appearance.muted, fontSize: 12, fontWeight: '500' },
    rowDetail: { color: appearance.muted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
    radio: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: appearance.control,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioOn: { borderColor: appearance.accent },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: appearance.accent },
  });
