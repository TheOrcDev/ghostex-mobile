/**
 * Where a coordinator's thread rule starts its work: a row with the choice, and a sheet with two groups to pick from.
 * In the first Ghostex chooses the computer (any free one, or whichever is the default or the main one), in the second
 * the person names one.
 *
 * CDXC:Coordinators 2026-12-24 DECISION:
 * User picked "One list in two parts" for the phone's computer choice: the choices Ghostex makes, then "Always the same
 * computer" with the computers by name, in place of one long list of "Default computer · Studio", "Main machine ·
 * Studio" and "Pin to Studio" with a line of explanation under it.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ComputerNameText } from '../../../broadcast/ComputerName';
import { Masked } from '../../../broadcast/Masked';
import { HostedDialogSheet } from '../../../components/common/dialog/AlertHost';
import { DialogTitle } from '../../../components/common/dialog/DialogParts';
import { CoordinatorComputerCopy } from '../../../copy/coordinatorComputer';
import { useSettingsStyles } from '../../../screens/settings/SettingsControls';
import { useAppearance, type Appearance } from '../../../theme/useAppearance';
import { Glyph } from '../cards/icons';

export type ComputerChoices = {
  host: string;
  main: string | null;
  rows: readonly { id: string; name: string; available: boolean }[];
  /** Whether that computer can start work on whichever computer is free. */
  anyFree: boolean;
};

function computerName(choices: ComputerChoices, id: string | null): string {
  const row = choices.rows.find((entry) => entry.id === id);
  if (row === undefined) return CoordinatorComputerCopy.unavailable;
  return row.available ? row.name : CoordinatorComputerCopy.unavailableNow(row.name);
}

/** A choice in one line: "Any free computer", "Default computer · Studio", "Always Studio". */
export function computerChoiceLabel(choices: ComputerChoices, value: string): string {
  const copy = CoordinatorComputerCopy;
  switch (value) {
    case '':
      return copy.sameAsElse;
    case 'auto':
      return copy.anyFree;
    case 'default':
      return copy.withName(copy.default, computerName(choices, choices.host));
    case 'main':
      return copy.withName(copy.main, computerName(choices, choices.main));
    default:
      return choices.rows.some((row) => row.id === value)
        ? copy.always(computerName(choices, value))
        : copy.unavailable;
  }
}

export function ComputerChoiceRow({
  choices,
  value,
  offersElse,
  onChange,
}: {
  choices: ComputerChoices;
  /** `auto`, `default`, `main`, a computer's id, or empty for the Everything else rule's. */
  value: string;
  /** The rule is not Everything else itself, so it may follow that one. */
  offersElse: boolean;
  onChange: (value: string) => void;
}) {
  const appearance = useAppearance();
  const row = useSettingsStyles();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const copy = CoordinatorComputerCopy;
  const [open, setOpen] = useState(false);
  const label = computerChoiceLabel(choices, value);
  const pick = (next: string) => {
    setOpen(false);
    if (next !== value) onChange(next);
  };
  const chosen = [
    ...(choices.anyFree || value === 'auto' ? [{ value: 'auto', label: copy.anyFree, detail: '' }] : []),
    { value: 'default', label: copy.default, detail: computerName(choices, choices.host) },
    { value: 'main', label: copy.main, detail: computerName(choices, choices.main) },
    ...(offersElse ? [{ value: '', label: copy.sameAsElse, detail: '' }] : []),
  ];
  const choice = (key: string, first: boolean, body: ReactNode) => (
    <Pressable
      key={key}
      accessibilityRole="radio"
      accessibilityState={{ selected: key === value }}
      onPress={() => pick(key)}
      style={({ pressed }) => [styles.choice, pressed && styles.pressed]}
    >
      <View style={[styles.choiceBody, !first && styles.line]}>
        {body}
        {key === value ? <Glyph name="check" size={21} color={appearance.foreground} /> : null}
      </View>
    </Pressable>
  );
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${copy.title}: ${label}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [row.row, pressed && row.rowPressed]}
      >
        <Text style={row.rowLabel}>{copy.title}</Text>
        <Text style={[row.value, styles.value]} numberOfLines={1}>
          <Masked text={label} />
        </Text>
        <Text style={[row.chevron, styles.chevron]}>›</Text>
      </Pressable>
      <HostedDialogSheet visible={open} onDismiss={() => setOpen(false)} accessibilityLabel={copy.title}>
        <DialogTitle>{copy.title}</DialogTitle>
        <ScrollView style={styles.scroll} bounces={false}>
          <View style={styles.group} accessibilityRole="radiogroup">
            {chosen.map((entry, index) =>
              choice(
                entry.value,
                index === 0,
                <View style={styles.words}>
                  <Text style={styles.name}>{entry.label}</Text>
                  {entry.detail.length > 0 ? (
                    <Text style={styles.detail} numberOfLines={1}>
                      <Masked text={entry.detail} />
                    </Text>
                  ) : null}
                </View>,
              ),
            )}
          </View>
          {choices.rows.length > 0 ? (
            <>
              <Text style={styles.heading} accessibilityRole="header">
                {copy.alwaysHeading}
              </Text>
              <View style={styles.group} accessibilityRole="radiogroup">
                {choices.rows.map((entry, index) =>
                  choice(
                    entry.id,
                    index === 0,
                    <>
                      <Glyph name="device-desktop" size={19} color={appearance.muted} />
                      <ComputerNameText machineId={entry.id} style={[styles.name, styles.words]}>
                        {computerName(choices, entry.id)}
                      </ComputerNameText>
                    </>,
                  ),
                )}
              </View>
            </>
          ) : null}
        </ScrollView>
      </HostedDialogSheet>
    </>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    /** A long computer's name gives way to the label, never the other way round. */
    value: { flexShrink: 1 },
    chevron: { transform: [{ rotate: '90deg' }] },
    scroll: { flexGrow: 0, flexShrink: 1, marginTop: 12 },
    group: { borderRadius: 14, overflow: 'hidden', backgroundColor: appearance.neutralFill },
    heading: {
      color: appearance.muted,
      fontSize: 13,
      fontWeight: '600',
      paddingTop: 16,
      paddingBottom: 8,
      paddingHorizontal: 4,
    },
    choice: { paddingLeft: 14 },
    pressed: { backgroundColor: appearance.neutralFillPressed },
    choiceBody: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 14, paddingVertical: 7 },
    line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: appearance.border },
    words: { flex: 1, minWidth: 0 },
    name: { color: appearance.foreground, fontSize: 15, lineHeight: 20 },
    detail: { color: appearance.muted, fontSize: 12, lineHeight: 16, marginTop: 1 },
  });
