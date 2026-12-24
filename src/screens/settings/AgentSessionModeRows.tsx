/**
 * Settings › Chat › Session mode: per-agent Terminal / Native mode (`agentSessionMode`) for Claude
 * Code, Codex, and Antigravity on the picked computer, matching desktop's Settings › Agents ›
 * Session mode (`agentSessionMode`).
 *
 * CDXC:AgentProviders 2026-11-24 SEE-ALSO:
 * apps/mobile/app/src/settings/agentSessionMode.ts,
 * apps/mobile/app/src/screens/settings/ClaudeCompactionRows.tsx (same picked-computer pattern),
 * apps/mobile/app/src/screens/machine-form/MachineToolsSection.tsx (inline per-agent toggle).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ComputerNameText } from '../../broadcast/ComputerName';
import ActionSheet from '../../components/common/ActionSheet';
import { isDemoMachine } from '../../demo/identity';
import {
  isMachineEnabled,
  machineDisplayLabel,
  machineName,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import {
  modeForFamily,
  NATIVE_MODE_AGENTS,
  readAgentSessionModes,
  saveAgentSessionMode,
  SESSION_MODE_OPTIONS,
  TERMINAL_MODE_LEGACY_WARNING,
  type AgentSessionMode,
  type NativeModeFamily,
  type ReadSessionModesResult,
} from '../../settings/agentSessionMode';
import { SetupPalette } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { Caption, NoticeCard, RowCard, SectionHeader, SegmentedRow, useSettingsStyles } from './SettingsControls';
import { UpdateComputerCard } from '../../machines/UpdateComputerCard';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';

type Loaded = { kind: 'loading' } | ReadSessionModesResult;

function useSessionModeComputer(pickedId: string | null): {
  machine: MachineRecord | null;
  machines: MachineRecord[];
} {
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

export function AgentSessionModeRows() {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const { machine, machines } = useSessionModeComputer(pickedId);
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  // The agent whose save failed, and why: its error card sits under that agent's control.
  const [saveError, setSaveError] = useState<{ family: NativeModeFamily; message: string } | null>(null);
  const [openLegacyTip, setOpenLegacyTip] = useState<NativeModeFamily | null>(null);
  const appearance = useAppearance();
  const machineId = machine?.id ?? null;

  const load = useCallback(() => {
    if (machine === null) return () => undefined;
    let live = true;
    setLoaded({ kind: 'loading' });
    setSaveError(null);
    void readAgentSessionModes(machine).then((next) => {
      if (live) setLoaded(next);
    });
    return () => {
      live = false;
    };
    // Reload when the picked computer changes, not on every store update of the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineId]);

  useEffect(() => load(), [load]);

  if (machine === null) return null;

  const change = (family: NativeModeFamily, mode: AgentSessionMode) => {
    if (loaded.kind !== 'values') return;
    if (mode !== 'agent-cli' && openLegacyTip === family) {
      setOpenLegacyTip(null);
    }
    const before = loaded.modes;
    const next = { ...before, [family]: mode };
    setLoaded({ kind: 'values', modes: next });
    setSaveError(null);
    void saveAgentSessionMode(machine, family, mode, before).then((error) => {
      if (error === null) return;
      setLoaded({ kind: 'values', modes: before });
      setSaveError({ family, message: `Couldn't save it on ${machineDisplayLabel(machine)}: ${error}` });
    });
  };

  return (
    <>
      <SettingsSearchAnchor label="Session mode">
        <SectionHeader title="Session mode" />
      </SettingsSearchAnchor>
      {machines.length > 1 ? <ComputerRow machine={machine} machines={machines} onPick={setPickedId} /> : null}
      {loaded.kind === 'loading' ? <Caption>Reading {machineDisplayLabel(machine)}'s settings…</Caption> : null}
      {loaded.kind === 'unsupported' ? (
        <UpdateComputerCard
          machineId={machine.id}
          detail={`Ghostex on ${machineName(machine)} is too old to change Session mode from the phone.`}
        />
      ) : null}
      {loaded.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title="Couldn't read Session mode"
          detail={loaded.message}
          action={{ label: 'Try again', onPress: () => load() }}
        />
      ) : null}
      {loaded.kind === 'values' ? (
        <>
          {NATIVE_MODE_AGENTS.map((agent) => {
            const currentMode = modeForFamily(loaded.modes, agent.family);
            const tipOpen = currentMode === 'agent-cli' && openLegacyTip === agent.family;
            return (
              <View key={agent.family} style={styles.agentGroup}>
                <Text style={[styles.agentLabel, { color: appearance.foreground }]}>{agent.label}</Text>
                <View style={styles.controlRow}>
                  <View style={styles.controlGrow}>
                    <SegmentedRow
                      label={`${agent.label} session mode`}
                      options={SESSION_MODE_OPTIONS}
                      value={currentMode}
                      onChange={(next) => change(agent.family, next)}
                    />
                  </View>
                  {currentMode === 'agent-cli' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${agent.label} Terminal-based mode info`}
                      accessibilityHint="Shows why Terminal-based mode is legacy"
                      accessibilityState={{ expanded: tipOpen }}
                      hitSlop={8}
                      onPress={() => setOpenLegacyTip((prev) => (prev === agent.family ? null : agent.family))}
                      style={({ pressed }) => [styles.legacyDotButton, pressed ? { opacity: 0.7 } : null]}
                    >
                      <View style={[styles.legacyDot, { backgroundColor: SetupPalette.WARN }]} />
                    </Pressable>
                  ) : null}
                </View>
                {tipOpen ? (
                  <Pressable
                    onPress={() => setOpenLegacyTip(null)}
                    style={[
                      styles.legacyTooltip,
                      {
                        backgroundColor: appearance.card,
                        borderColor: appearance.border,
                      },
                    ]}
                  >
                    <Text style={[styles.legacyTooltipText, { color: appearance.foreground }]}>
                      {TERMINAL_MODE_LEGACY_WARNING}
                    </Text>
                  </Pressable>
                ) : null}
                {saveError?.family === agent.family ? (
                  <View style={styles.rowCard}>
                    <RowCard
                      card={{ tone: 'error', title: 'Could not save Session mode', detail: saveError.message }}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
          <Caption>
            Native is best for most people. Ghostex talks to the agent directly, so it's more stable. Native
            Antigravity needs Antigravity CLI 1.5.1 or newer.
          </Caption>
          <Caption>
            Terminal-based is best if you prefer the terminal. It runs the agent's own CLI with all its options, and you
            can switch between Chat and Terminal at any time. Applies to new or resumed sessions.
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
    <SettingsSearchAnchor label="Session mode computer">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Session mode settings for ${machineDisplayLabel(machine)}`}
        accessibilityHint="Picks another computer"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [settingsStyles.row, local.computer, pressed && settingsStyles.rowPressed]}
      >
        <View style={settingsStyles.linkText}>
          <ComputerNameText machineId={machine.id} style={settingsStyles.linkTitle}>
            {machineDisplayLabel(machine)}
          </ComputerNameText>
          <Text style={settingsStyles.linkDescription}>
            {`The Session mode settings below are saved on ${machineName(machine)}`}
          </Text>
        </View>
        <Text style={[settingsStyles.chevron, { color: appearance.muted }]}>⌄</Text>
      </Pressable>
      <ActionSheet
        visible={open}
        title="Change Session mode on"
        onClose={() => setOpen(false)}
        items={machines.map((entry) => ({
          key: entry.id,
          label: machineDisplayLabel(entry),
          machineId: entry.id,
          selected: entry.id === machine.id,
          onPress: () => {
            setOpen(false);
            onPick(entry.id);
          },
        }))}
      />
    </SettingsSearchAnchor>
  );
}

const local = StyleSheet.create({
  computer: { minHeight: 56 },
});

const styles = StyleSheet.create({
  agentGroup: {
    gap: 6,
    marginBottom: 4,
  },
  agentLabel: {
    fontSize: 13.5,
    fontWeight: '500',
    paddingHorizontal: 2,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  controlGrow: {
    flex: 1,
  },
  legacyDotButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legacyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legacyTooltip: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  legacyTooltipText: {
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  /** The gap above an agent's error card matches the gap between the agent's label and its control plus a row's padding. */
  rowCard: {
    marginTop: 6,
  },
});
