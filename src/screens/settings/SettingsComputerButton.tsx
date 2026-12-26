/**
 * The button beside the title of a page that saves on a computer (settings/settingsComputer.ts has the user's
 * decision): the computer it changes, and a tap picks another for every page. Nothing shows while there is only one.
 */

import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { ComputerNameText } from '../../broadcast/ComputerName';
import ActionSheet from '../../components/common/ActionSheet';
import Chevron from '../../components/common/Chevron';
import { usePermissionLabels } from '../../components/permissions/usePermissionLabels';
import { t } from '../../i18n';
import type { MachineRecord } from '../../machines/store';
import { useConnectorsComputer } from '../../settings/connectors';
import { useMacPermissionsComputer } from '../../settings/macPermissions';
import { pickSettingsComputer, useSettingsComputer, useSettingsComputerLocked } from '../../settings/settingsComputer';
import { useAppearance } from '../../theme/useAppearance';
import { SettingsIcon } from './settingsIcons';

export function SettingsComputerButton({
  machine,
  machines,
}: {
  machine: MachineRecord | null;
  machines: readonly MachineRecord[];
}) {
  const appearance = useAppearance();
  const locked = useSettingsComputerLocked();
  // Windows and WSL on one computer can share a name (CDXC:Permissions 2026-12-12 on usePermissionLabels).
  const label = usePermissionLabels();
  const [open, setOpen] = useState(false);
  if (machine === null || machines.length < 2) return null;
  const name = label(machine, false, undefined, true);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('Computer')}: ${name}`}
        accessibilityHint="Opens the choices"
        accessibilityState={{ disabled: locked, expanded: open }}
        disabled={locked}
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: pressed ? appearance.neutralFillPressed : appearance.neutralFill },
          locked && styles.locked,
        ]}
      >
        <SettingsIcon name="device-desktop" size={15} color={appearance.muted} />
        <ComputerNameText
          machineId={machine.id}
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          style={[styles.name, { color: appearance.foreground }]}
        >
          {name}
        </ComputerNameText>
        <Chevron down size={14} color={appearance.muted} />
      </Pressable>
      <ActionSheet
        visible={open}
        title="Computer"
        subtitle="Every page that saves on a computer uses the one you pick."
        items={machines.map((entry) => ({
          key: entry.id,
          machineId: entry.id,
          label: label(entry, true),
          selected: entry.id === machine.id,
          onPress: () => {
            setOpen(false);
            pickSettingsComputer(entry.id);
          },
        }))}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** The button for the pages that list every computer. */
export function SharedComputerButton() {
  return <SettingsComputerButton {...useSettingsComputer()} />;
}

/** Settings › Connectors' button: only the computers that have Connectors on. */
export function ConnectorsComputerButton() {
  return <SettingsComputerButton {...useConnectorsComputer()} />;
}

/** Settings › macOS Permissions' button: only the Macs with a list. */
export function MacPermissionsComputerButton() {
  return <SettingsComputerButton {...useMacPermissionsComputer()} />;
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 170,
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
  },
  name: { flexShrink: 1, fontSize: 13, fontWeight: '500' },
  locked: { opacity: 0.4 },
});
