/**
 * The filled Open screen row at the top of a computer's menu, shown only while that computer has
 * Remote screen on (`useRemoteScreenEnabled`).
 *
 * CDXC:RemoteScreen 2026-12-14 DECISION: the user picked option A of the Remote screen access page
 * (Q1562, "Click the computer tile you're on: its card opens"): tapping the computer tab you are
 * already on opens its menu with Open screen as its main row, as the desktop's computer tile does
 * (apps/desktop/src/app/native_sidebar/machines.rs `native_machine_card_menu`). A phone cannot turn
 * another computer's Remote screen on (server/src/remote_screen/switch.rs), so nothing shows while
 * it is off.
 */
import { Pressable, StyleSheet, Text } from 'react-native';

import { ComputerPageCopy } from '../copy/machines';
import type { MachineConnectionTarget } from '../machines/credentials';
import { useAppearance } from '../theme/useAppearance';
import { useRemoteScreenEnabled } from './api';

export function OpenScreenMenuRow({
  machine,
  onOpen,
}: {
  machine: MachineConnectionTarget;
  onOpen: () => void;
}) {
  const appearance = useAppearance();
  const enabled = useRemoteScreenEnabled(machine);
  if (!enabled) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={ComputerPageCopy.rows.screen}
      accessibilityHint={ComputerPageCopy.rows.screenDetail}
      onPress={onOpen}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: appearance.foreground, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.label, { color: appearance.card }]}>{ComputerPageCopy.rows.screen}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 44,
    marginHorizontal: 8,
    marginTop: 4,
    marginBottom: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  label: { fontSize: 16, fontWeight: '600' },
});
