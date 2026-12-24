/**
 * The letters on a computer's icon, in its edit form: the icon with what is typed on it, the field, and a button that
 * takes the letters suggested while another computer wears the same icon (machines/computerLook.ts). Saved on that
 * computer with Save, as its short name is.
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ComputerIconGlyph } from '../../components/sessions/ComputerIconGlyph';
import { EditMachineCopy } from '../../copy/machines';
import { computerLook, useComputerIconsStore, useComputerLook } from '../../machines/computerIcons';
import { lettersForSameIcons } from '../../machines/computerLook';
import { enabledMachines, machineName, useMachinesStore } from '../../machines/store';
import { GhostexRadii, GhostexStrokeWidth } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { FormField } from './TailscaleFields';

const BOX_SIZE = 44;

export function LettersField({
  machineId,
  value,
  onChangeText,
}: {
  machineId: string;
  value: string;
  onChangeText: (value: string) => void;
}) {
  const appearance = useAppearance();
  const look = useComputerLook(machineId);
  const facts = useComputerIconsStore((state) => state.facts);
  const machines = useMachinesStore((state) => state.machines);
  const suggested = useMemo(() => {
    const computers = enabledMachines({ machines }).flatMap((machine) => {
      const known = facts[machine.id];
      return known === undefined ? [] : [{ id: machine.id, name: machineName(machine), look: computerLook(known) }];
    });
    return lettersForSameIcons(computers)[machineId];
  }, [machines, facts, machineId]);
  const typed = value.trim();
  return (
    <View>
      <FormField
        label={EditMachineCopy.letters.label}
        value={value}
        onChangeText={onChangeText}
        placeholder={suggested}
        hint={EditMachineCopy.letters.hint}
      />
      <View style={styles.row}>
        <View style={[styles.box, { borderColor: appearance.border }]}>
          <ComputerIconGlyph look={{ drawing: look.drawing, letters: typed }} size={22} color={appearance.foreground} />
        </View>
        {suggested !== undefined && typed.length === 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => onChangeText(suggested)}
            style={({ pressed }) => [
              styles.use,
              { borderColor: appearance.border, backgroundColor: pressed ? appearance.border : 'transparent' },
            ]}
          >
            <Text style={[styles.useText, { color: appearance.foreground }]}>
              {EditMachineCopy.letters.use(suggested)}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  box: {
    width: BOX_SIZE,
    height: BOX_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: GhostexStrokeWidth,
    borderRadius: GhostexRadii.control,
  },
  use: {
    minHeight: BOX_SIZE,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderWidth: GhostexStrokeWidth,
    borderRadius: GhostexRadii.control,
  },
  useText: { fontSize: 15, fontWeight: '500' },
});
