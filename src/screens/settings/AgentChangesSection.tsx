/** Settings › Agent Permissions › Changes by agents: what agents changed on this computer, each with Undo. */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useWasmMaskedTexts } from '../../broadcast/wasmMask';
import { PermissionsCopy } from '../../copy/permissions';
import type { MachineConnectionTarget } from '../../machines/credentials';
import { readAgentChanges, undoAgentChange, type AgentChange } from '../../settings/agentChanges';
import { useAppearance } from '../../theme/useAppearance';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  SectionHeader,
  SettingsGroup,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';

const copy = PermissionsCopy.agentChanges;
const FIRST_SHOWN = 6;

function when(atMs: number): string {
  return new Date(atMs).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AgentChangesSection({ machine }: { machine: MachineConnectionTarget }) {
  const [changes, setChanges] = useState<AgentChange[] | null>(null);
  const [allShown, setAllShown] = useState(false);
  const [undoing, setUndoing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Counts the reads, so one that started before an Undo never puts its older list back.
  const reads = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const read = ++reads.current;
      void readAgentChanges(machine).then((next) => read === reads.current && setChanges(next));
      return () => {
        reads.current++;
      };
    }, [machine]),
  );

  if (changes === null) return null;

  const undo = async (id: number) => {
    setUndoing(id);
    setError(await undoAgentChange(machine, id));
    const read = ++reads.current;
    const next = await readAgentChanges(machine);
    if (read === reads.current && next !== null) setChanges(next);
    setUndoing(null);
  };

  const shown = allShown ? changes : changes.slice(0, FIRST_SHOWN);
  return (
    <SettingsSection name="settings:permissions:agent-changes">
      <SectionHeader title={copy.title} help={copy.intro} />
      {changes.length === 0 ? <Caption>{copy.empty}</Caption> : null}
      {error !== null ? <NoticeCard tone="error" title={copy.failed} detail={error} /> : null}
      {changes.length > 0 ? (
        <SettingsGroup>
          <ChangeRows changes={shown} undoing={undoing} onUndo={(id) => void undo(id)} />
          {changes.length > FIRST_SHOWN ? (
            <LinkRow
              title={allShown ? copy.fewer : copy.more(changes.length - FIRST_SHOWN)}
              choices
              onPress={() => setAllShown(!allShown)}
            />
          ) : null}
        </SettingsGroup>
      ) : null}
    </SettingsSection>
  );
}

function ChangeRows({
  changes,
  undoing,
  onUndo,
}: {
  changes: AgentChange[];
  undoing: number | null;
  onUndo: (id: number) => void;
}) {
  const styles = useSettingsStyles();
  const appearance = useAppearance();
  const row = useRowStyle();
  const details = changes.map((change) =>
    [
      change.detail,
      copy.by(change.who),
      when(change.atMs),
      change.undoneBy === null ? '' : copy.undoneBy(change.undoneBy),
    ]
      .filter((part) => part.length > 0)
      .join(' · '),
  );
  const masked = useWasmMaskedTexts([...changes.map((change) => change.title), ...details]);
  return (
    <>
      {changes.map((change, index) => (
        <View key={change.id} style={row}>
          <View style={local.words}>
            <Text style={styles.rowLabel}>{masked(change.title)}</Text>
            <Text style={[local.detail, { color: appearance.muted }]}>{masked(details[index] ?? '')}</Text>
          </View>
          {change.canUndo ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${copy.undo}: ${masked(change.title)}`}
              disabled={undoing !== null}
              hitSlop={8}
              style={({ pressed }) => [local.undo, { opacity: pressed || undoing !== null ? 0.5 : 1 }]}
              onPress={() => onUndo(change.id)}
            >
              <Text style={[local.undoLabel, { color: appearance.foreground }]}>
                {undoing === change.id ? copy.undoing : copy.undo}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </>
  );
}

const local = StyleSheet.create({
  words: { flex: 1, gap: 2 },
  detail: { fontSize: 12, lineHeight: 16 },
  undo: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  undoLabel: { fontSize: 14, fontWeight: '600' },
});
