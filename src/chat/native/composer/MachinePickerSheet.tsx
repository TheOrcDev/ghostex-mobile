/**
 * The tray's machine chip list: the computers that have the draft's project. One that can't be
 * reached keeps its row, dimmed and not pressable (gx-core `default_machine` never starts there). A
 * started chat's list (the where pill's sheet, `chatMove.ts`) also names the computers without the
 * project, dimmed the same way.
 */

import { FlatList, Pressable, Text } from 'react-native';

import type { UnifiedChoiceMachine } from '../../../contract/unified/choices';
import { themedStyles } from '../transcript/theme';
import { Sheet } from './Sheet';
import { ComputerNameText } from '../../../broadcast/ComputerName';

export function MachinePickerSheet({
  visible,
  machines,
  currentMachineId,
  title = 'Run on',
  onClose,
  onPick,
}: {
  visible: boolean;
  machines: UnifiedChoiceMachine[];
  currentMachineId: string | null;
  title?: string;
  onClose: () => void;
  onPick: (machine: UnifiedChoiceMachine) => void;
}) {
  const styles = useStyles();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} maxHeight="50%">
      <FlatList
        data={machines}
        keyExtractor={(machine) => machine.machineId}
        renderItem={({ item }) => {
          const on = item.machineId === currentMachineId;
          const missing = item.projectId.length === 0;
          const away = missing || !item.connected;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ disabled: away, selected: on }}
              disabled={away}
              onPress={() => onPick(item)}
              style={({ pressed }) => [styles.row, pressed ? styles.pressed : null, away ? styles.away : null]}
            >
              <ComputerNameText machineId={item.machineId} numberOfLines={1} style={[styles.label, on ? styles.labelOn : null]}>
                {item.label}
              </ComputerNameText>
              {away ? <Text style={styles.note}>{missing ? "Project isn't there" : 'Not connected'}</Text> : null}
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}

const useStyles = themedStyles((P) => ({
  row: { minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  pressed: { backgroundColor: P.border },
  away: { opacity: 0.45 },
  label: { flex: 1, minWidth: 0, color: P.muted, fontSize: 14 },
  labelOn: { color: P.primary, fontWeight: '600' },
  note: { color: P.muted, fontSize: 12 },
}));
