/**
 * Settings › Chat › No project: the folder new No project chats start in on the picked computer, matching the
 * desktop's Settings › Projects › Global settings › No project chats start in (settings/noProjectChatsFolder.ts).
 * The folder saves when Return is pressed or the field is left.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import ActionSheet from '../../components/common/ActionSheet';
import { isDemoMachine } from '../../demo/identity';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import {
  readNoProjectChatsFolder,
  saveNoProjectChatsFolder,
  type NoProjectChatsFolderReading,
} from '../../settings/noProjectChatsFolder';
import { useAppearance } from '../../theme/useAppearance';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { Caption, NoticeCard, RowWithCard, SectionHeader, useRowStyle, useSettingsStyles } from './SettingsControls';

type Loaded = { kind: 'loading' } | NoProjectChatsFolderReading;

function usePickedComputer(pickedId: string | null): { machine: MachineRecord | null; machines: MachineRecord[] } {
  const all = useMachinesStore((state) => state.machines);
  const selectedId = useMachinesStore((state) => state.selectedMachineId);
  return useMemo(() => {
    const machines = all.filter((entry) => isMachineEnabled(entry) && !isDemoMachine(entry));
    const machine =
      machines.find((entry) => entry.id === pickedId) ??
      machines.find((entry) => entry.id === selectedId) ??
      machines[0] ??
      null;
    return { machine, machines };
  }, [all, pickedId, selectedId]);
}

export function NoProjectFolderRows() {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const { machine, machines } = usePickedComputer(pickedId);
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [draft, setDraft] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const machineId = machine?.id ?? null;

  const load = useCallback(() => {
    if (machine === null) return () => undefined;
    let live = true;
    setLoaded({ kind: 'loading' });
    setSaveError(null);
    void readNoProjectChatsFolder(machine).then((next) => {
      if (!live) return;
      setLoaded(next);
      if (next.kind === 'value') setDraft(next.folder);
    });
    return () => {
      live = false;
    };
    // Reload when the picked computer changes, not on every store update of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  useEffect(() => load(), [load]);

  if (machine === null) return null;

  const save = () => {
    if (loaded.kind !== 'value') return;
    const next = draft.trim();
    if (next === loaded.folder.trim()) return;
    const before = loaded.folder;
    setLoaded({ kind: 'value', folder: next });
    setSaveError(null);
    void saveNoProjectChatsFolder(machine, next).then((error) => {
      if (error === null) return;
      setLoaded({ kind: 'value', folder: before });
      setSaveError(`Couldn't save it on ${machineDisplayLabel(machine)}: ${error}`);
    });
  };

  return (
    <>
      <SettingsSearchAnchor label="No project chats start in">
        <SectionHeader title="No project" />
      </SettingsSearchAnchor>
      {machines.length > 1 ? <ComputerRow machine={machine} machines={machines} onPick={setPickedId} /> : null}
      {loaded.kind === 'loading' ? <Caption>Reading {machineDisplayLabel(machine)}'s settings…</Caption> : null}
      {loaded.kind === 'unsupported' ? (
        <UpdateComputerCard
          machineId={machine.id}
          detail={`Update Ghostex on ${machineName(machine)} to pick where its No project chats start.`}
        />
      ) : null}
      {loaded.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title="Couldn't read the folder"
          detail={loaded.message}
          action={{ label: 'Try again', onPress: () => load() }}
        />
      ) : null}
      {loaded.kind === 'value' ? (
        <>
          <RowWithCard
            card={saveError === null ? null : { tone: 'error', title: "Couldn't save the folder", detail: saveError }}
          >
            <View style={[row, local.field]}>
              <Text style={styles.rowLabel}>No project chats start in</Text>
              <TextInput
                keyboardAppearance={appearance.light ? 'light' : 'dark'}
                accessibilityLabel="No project chats folder"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                placeholder="Home folder"
                placeholderTextColor={appearance.muted}
                style={[styles.rowLabel, local.input]}
                value={draft}
                onChangeText={setDraft}
                onSubmitEditing={save}
                onBlur={save}
              />
            </View>
          </RowWithCard>
          <Caption>
            {`Folder new No project chats start in on ${machineName(machine)}, so the files they make stay together, like ~/Scratch. Made if it's missing. Leave blank to start them in the home folder. Chats you already started keep their folder.`}
          </Caption>
        </>
      ) : null}
    </>
  );
}

function ComputerRow({
  machine,
  machines,
  onPick,
}: {
  machine: MachineRecord;
  machines: MachineRecord[];
  onPick: (id: string) => void;
}) {
  const settingsStyles = useSettingsStyles();
  const appearance = useAppearance();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`No project folder for ${machineDisplayLabel(machine)}`}
        accessibilityHint="Picks another computer"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [settingsStyles.row, local.computer, pressed && settingsStyles.rowPressed]}
      >
        <View style={settingsStyles.linkText}>
          <Text style={settingsStyles.linkTitle}>{machineDisplayLabel(machine)}</Text>
          <Text style={settingsStyles.linkDescription}>{`The folder below is saved on ${machineName(machine)}`}</Text>
        </View>
        <Text style={[settingsStyles.chevron, { color: appearance.muted }]}>⌄</Text>
      </Pressable>
      <ActionSheet
        visible={open}
        title="No project folder on"
        onClose={() => setOpen(false)}
        items={machines.map((entry) => ({
          key: entry.id,
          label: machineDisplayLabel(entry),
          selected: entry.id === machine.id,
          onPress: () => {
            setOpen(false);
            onPick(entry.id);
          },
        }))}
      />
    </>
  );
}

const local = StyleSheet.create({
  computer: { minHeight: 56 },
  field: { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
  input: { minHeight: 32, paddingVertical: 4 },
});
