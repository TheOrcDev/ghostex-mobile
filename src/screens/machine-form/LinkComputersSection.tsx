/**
 * Connect to another computer: one row for each other computer on this phone, with Connect, behind an "are you
 * sure?" (CDXC:RemotePairing 2026-11-14 DECISION in machines/linkComputers.ts). Shown on its own page
 * (`LinkComputersScreen`), opened from the last More row of a computer's page.
 *
 * CDXC:RemotePairing 2026-12-01 DECISION:
 * The user, on the computer page: "Please move this "Connect to another computer" to be under one of the sections
 * below, so it's like the last one. I need to click to see the computers I can connect this machine to." The list
 * left the computer page for a page of its own, behind a More row after Advanced; the rows and their states are
 * unchanged. The row shows only where the section showed (another computer on this phone, not the demo computer).
 */

import { useState } from 'react';
import { Masked } from '../../broadcast/Masked';
import { Text, View, Switch, Pressable } from 'react-native';

import { SwitchRow } from '../../components/common/SwitchRow';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { NoticeCard } from '../../components/common/NoticeCard';
import { SetupButton } from '../../components/onboarding/SetupPrimitives';
import { LinkComputersCopy } from '../../copy';
import { isDemoMachine } from '../../demo/identity';
import { linkComputers, type LinkProgress, type LinkDirection } from '../../machines/linkComputers';
import { isMachineEnabled, useMachinesStore, type MachineRecord } from '../../machines/store';
import { machineCardTitle } from '../machines-screen/machineCardModel';
import { openAddComputer } from '../settings/openAddComputer';
import { useFormStyles } from './styles';

type RowState =
  | { kind: 'running'; progress: LinkProgress | null }
  | { kind: 'one' }
  | { kind: 'done' }
  | { kind: 'failed'; message: string; reverse: boolean };

function progressLine(progress: LinkProgress | null, fallback: string): string {
  if (progress === null) return fallback;
  if (progress.step === 'asking') return LinkComputersCopy.asking(progress.added, progress.to);
  if (progress.step === 'approving') return LinkComputersCopy.approving(progress.added, progress.to);
  return LinkComputersCopy.adding(progress.added, progress.to);
}

/** The computers `machine` can be connected to: this phone's other shown computers, none for the demo computer. */
export function linkableComputers(machines: readonly MachineRecord[], machine: MachineRecord): MachineRecord[] {
  if (isDemoMachine(machine)) return [];
  return machines.filter((other) => other.id !== machine.id && !isDemoMachine(other) && isMachineEnabled(other));
}

export default function LinkComputersSection({ machine, name }: { machine: MachineRecord; name: string }) {
  const formStyles = useFormStyles();
  const machines = useMachinesStore((state) => state.machines);
  const others = linkableComputers(machines, machine);
  const [states, setStates] = useState<Record<string, RowState>>({});
  const [advanced, setAdvanced] = useState(false);
  const [info, setInfo] = useState(false);
  const [both, setBoth] = useState(true);
  const [asking, setAsking] = useState<{ other: MachineRecord; direction: LinkDirection } | null>(null);
  if (others.length === 0) {
    return (
      <NoticeCard
        icon="device-desktop"
        title={LinkComputersCopy.empty}
        detail={LinkComputersCopy.emptyDetail(name)}
        action={{ label: LinkComputersCopy.addComputer, onPress: openAddComputer }}
      />
    );
  }
  const running = Object.values(states).some((state) => state.kind === 'running');

  const start = (other: MachineRecord, direction: LinkDirection) => {
    const otherName = machineCardTitle(other);
    const set = (state: RowState) => setStates((current) => ({ ...current, [other.id]: state }));
    let reverse = direction === 'return';
    set({ kind: 'running', progress: null });
    linkComputers(
      { ...machine, name },
      { ...other, name: otherName },
      (progress) => set({ kind: 'running', progress }),
      direction,
      () => {
        reverse = true;
      },
    )
      .then(() => set({ kind: direction === 'one' ? 'one' : 'done' }))
      .catch((error: unknown) =>
        set({ kind: 'failed', reverse, message: error instanceof Error ? error.message : String(error) }),
      );
  };
  const otherName = asking ? machineCardTitle(asking.other) : '';
  const back = asking?.direction === 'return';
  const one = asking?.direction === 'one';
  const why = one
    ? `Only ${name} will add ${otherName}. Existing connections stay as they are.`
    : back
      ? `Only ask ${otherName} to add ${name}. This will let ${otherName} open ${name}’s chats and terminals.`
      : LinkComputersCopy.confirmBody(name, otherName);
  return (
    <>
      <View style={formStyles.rowsCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: advanced }}
          onPress={() => {
            setAdvanced(!advanced);
            setInfo(false);
          }}
          style={[formStyles.row, formStyles.rowFirst]}
        >
          <Text style={[formStyles.rowLabel, { flex: 1 }]}>Advanced</Text>
          <Text style={formStyles.rowDetail}>{advanced ? 'Hide' : 'Show'}</Text>
        </Pressable>
        {advanced ? (
          <>
            <View style={formStyles.row}>
              <Text style={formStyles.rowLabel}>Connect both ways</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="What Connect both ways does"
                accessibilityState={{ expanded: info }}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => setInfo(!info)}
              >
                <Text
                  style={[
                    formStyles.rowLabel,
                    {
                      width: 21,
                      height: 21,
                      lineHeight: 19,
                      textAlign: 'center',
                      fontSize: 14,
                      borderWidth: 1,
                      borderColor: formStyles.rowLabel.color,
                      borderRadius: 11,
                    },
                  ]}
                >
                  i
                </Text>
              </Pressable>
              <SwitchRow
                value={both}
                label="Connect both ways"
                onValueChange={setBoth}
                disabled={running}
                style={{ flex: 1, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' }}
              >
                <Switch pointerEvents="none" accessible={false} value={both} disabled={running} />
              </SwitchRow>
            </View>
            {info ? (
              <Text style={[formStyles.rowDetail, { padding: 12 }]}>
                {both
                  ? 'Each computer can open the other’s chats and terminals. Both may ask for approval. New computers normally have Agent access on.'
                  : `Only ${name} adds the other computer. Add the return later.`}
              </Text>
            ) : null}
          </>
        ) : null}
        {others.map((other) => {
          const title = machineCardTitle(other);
          const state = states[other.id];
          const needsBack = state?.kind === 'one' || (state?.kind === 'failed' && state.reverse);
          const detail =
            state?.kind === 'running'
              ? progressLine(state.progress, LinkComputersCopy.idle(name, title))
              : state?.kind === 'done'
                ? LinkComputersCopy.done
                : state?.kind === 'one'
                  ? `${name} added ${title}. You can add the return connection now or later.`
                  : state?.kind === 'failed'
                    ? (state.reverse ? 'The first direction was left alone. ' : '') + state.message
                    : '';
          return (
            <View key={other.id} style={[formStyles.row, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
              <Text style={formStyles.rowLabel}>{title}</Text>
              {detail ? (
                <Text style={[formStyles.rowDetail, state?.kind === 'failed' ? formStyles.danger : null]}>
                  <Masked text={detail} />
                </Text>
              ) : null}
              {state?.kind !== 'done' ? (
                <SetupButton
                  small
                  label={
                    needsBack
                      ? state?.kind === 'failed'
                        ? 'Retry return'
                        : 'Connect both ways'
                      : both
                        ? 'Connect both ways'
                        : 'Connect one way'
                  }
                  busy={state?.kind === 'running'}
                  disabled={running}
                  onPress={() => setAsking({ other, direction: needsBack ? 'return' : both ? 'both' : 'one' })}
                />
              ) : null}
              {advanced && !state ? (
                <>
                  <Text style={formStyles.rowDetail}>
                    Already open {title} from {name}?
                  </Text>
                  <SetupButton
                    small
                    label="Add return only"
                    disabled={running}
                    onPress={() => setAsking({ other, direction: 'return' })}
                  />
                </>
              ) : null}
            </View>
          );
        })}
      </View>
      <ConfirmDialog
        visible={asking !== null}
        title={
          asking === null
            ? ''
            : one
              ? `Add ${otherName} on ${name}?`
              : back
                ? `Add ${name} on ${otherName}?`
                : LinkComputersCopy.confirmTitle(name, otherName)
        }
        body={
          asking
            ? `${why} Approve only the computers you recognize. Existing Agent access settings stay as they are.`
            : ''
        }
        confirmLabel={one ? 'Connect one way' : back ? 'Add return only' : LinkComputersCopy.confirmLabel}
        onConfirm={() => {
          const request = asking;
          setAsking(null);
          if (request && !running) start(request.other, request.direction);
        }}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
