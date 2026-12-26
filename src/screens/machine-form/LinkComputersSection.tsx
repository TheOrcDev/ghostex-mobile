/**
 * Connect to another computer: one row for each other computer on this phone, with Connect, behind an "are you
 * sure?" (CDXC:RemotePairing 2026-11-14 DECISION in machines/linkComputers.ts). Shown on its own page
 * (`LinkComputersScreen`), opened from the last More row of a computer's page.
 *
 * CDXC:RemotePairing 2026-12-01 DECISION:
 * The user, on the computer page: "Please move this "Connect to another computer" to be under one of the sections
 * below, so it's like the last one. I need to click to see the computers I can connect this machine to." The list
 * left the computer page for a page of its own, behind a More row after Advanced; the rows and their states are
 * unchanged. A row's words and buttons come from `machines/linkRow.ts`, and connecting goes on in
 * `machines/linkRuns.ts` while this page is closed. The row shows only where the section showed (another computer on this phone, not the demo computer).
 */

import { useEffect, useState } from 'react';
import { Masked } from '../../broadcast/Masked';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';

import { SwitchRow } from '../../components/common/SwitchRow';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { NoticeCard } from '../../components/common/NoticeCard';
import { SetupButton } from '../../components/onboarding/SetupPrimitives';
import { LinkComputersCopy } from '../../copy';
import { isDemoMachine } from '../../demo/identity';
import { easyForBoth, type EasyTurn } from '../../machines/bringIn';
import { sameComputer, type LinkDirection } from '../../machines/linkComputers';
import { linkRow } from '../../machines/linkRow';
import {
  linkPairKey,
  readLinkIdentities,
  runningLink,
  startLink,
  stopLink,
  undoLink,
  useLinkRuns,
  type LinkRun,
} from '../../machines/linkRuns';
import { isMachineEnabled, useMachinesStore, type MachineRecord } from '../../machines/store';
import { readMesh, type MeshView } from '../../security/meshRequests';
import { machineCardTitle } from '../machines-screen/machineCardModel';
import { openAddComputer } from '../settings/openAddComputer';
import { ComputersEasySwitch } from './ComputersEasySwitch';
import { useFormStyles } from './styles';

/** The computers `machine` can be connected to: this phone's other shown computers, none for the demo computer. */
export function linkableComputers(machines: readonly MachineRecord[], machine: MachineRecord): MachineRecord[] {
  if (isDemoMachine(machine)) return [];
  return machines.filter((other) => other.id !== machine.id && !isDemoMachine(other) && isMachineEnabled(other));
}

export default function LinkComputersSection({ machine, name }: { machine: MachineRecord; name: string }) {
  const formStyles = useFormStyles();
  const machines = useMachinesStore((state) => state.machines);
  const others = linkableComputers(machines, machine);
  const runs = useLinkRuns((state) => state.runs);
  const identities = useLinkRuns((state) => state.identities);
  const [undoing, setUndoing] = useState<LinkRun | null>(null);
  const [undoError, setUndoError] = useState<{ key: string; message: string } | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [info, setInfo] = useState(false);
  const [both, setBoth] = useState(true);
  const [asking, setAsking] = useState<{ other: MachineRecord; direction: LinkDirection } | null>(null);
  /** What each computer says about the ones it is with, for the switch in the question. */
  const [meshes, setMeshes] = useState<Readonly<Record<string, MeshView>>>({});
  /** Fall back to Easy Connect, once the person flipped it in the question. */
  const [easyPick, setEasyPick] = useState<boolean | null>(null);
  // Who each computer is and what it has saved, read as the page opens: a double and a direction made earlier show.
  const shownIds = [machine.id, ...others.map((other) => other.id)].join('|');
  useEffect(() => {
    const { machines: saved } = useMachinesStore.getState();
    const shown = saved.filter((entry) => shownIds.split('|').includes(entry.id));
    if (shown.length > 1) void readLinkIdentities(shown.map((entry) => ({ ...entry, name: machineCardTitle(entry) })));
    for (const entry of shown) {
      readMesh(entry)
        .then((view) => setMeshes((now) => ({ ...now, [entry.id]: view })))
        .catch(() => undefined);
    }
  }, [shownIds]);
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
  const going = runningLink(runs);
  const running = going !== null;
  const undone = undoing?.made.find((entry) => entry.deviceId !== null);
  const undoNames =
    undoing === null || undone === undefined
      ? null
      : undone.added === undoing.first.id
        ? { opener: undoing.second.name, opened: undoing.first.name }
        : { opener: undoing.first.name, opened: undoing.second.name };

  const start = (other: MachineRecord, direction: LinkDirection, easy: EasyTurn | null) => {
    setUndoError(null);
    startLink({ ...machine, name }, { ...other, name: machineCardTitle(other) }, direction, easy);
  };
  const otherName = asking ? machineCardTitle(asking.other) : '';
  const back = asking?.direction === 'return';
  const one = asking?.direction === 'one';
  // Connecting one way brings no computer in, so there is nothing to choose.
  const easyIs = asking !== null && !one ? easyForBoth(meshes[machine.id], meshes[asking.other.id]) : null;
  const easy = easyIs === null ? null : (easyPick ?? easyIs);
  const ask = (question: typeof asking) => {
    setEasyPick(null);
    setAsking(question);
  };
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
        {others.map((other, index) => {
          const title = machineCardTitle(other);
          const key = linkPairKey(machine.id, other.id);
          const itself = identities[other.id];
          const double = others.slice(0, index).find((earlier) => {
            const theirs = identities[earlier.id];
            return itself && theirs ? sameComputer(itself, theirs) : false;
          });
          const run = runs[key];
          const row = linkRow({
            machine: { id: machine.id, name },
            other: { id: other.id, name: title },
            run,
            identities,
            double: double === undefined ? null : machineCardTitle(double),
            both,
          });
          const waits = running && !row.running && row.action !== null;
          return (
            <View key={other.id} style={[formStyles.row, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
              <Text style={formStyles.rowLabel}>{title}</Text>
              {row.text !== null ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {row.running ? <ActivityIndicator size="small" color={formStyles.rowDetail.color} /> : null}
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[formStyles.rowDetail, { flex: 1 }, row.tone === 'bad' ? formStyles.danger : null]}
                  >
                    <Masked text={row.text} />
                  </Text>
                </View>
              ) : null}
              {undoError?.key === key ? (
                <Text style={[formStyles.rowDetail, formStyles.danger]}>
                  <Masked text={undoError.message} />
                </Text>
              ) : null}
              {waits ? (
                <Text style={formStyles.rowDetail}>
                  <Masked text={LinkComputersCopy.busyElsewhere(going.first.name, going.second.name)} />
                </Text>
              ) : null}
              {row.running ? <SetupButton small label={LinkComputersCopy.stop} onPress={stopLink} /> : null}
              {row.action !== null && !waits ? (
                <SetupButton
                  small
                  label={row.action.label}
                  onPress={() => row.action && ask({ other, direction: row.action.direction })}
                />
              ) : null}
              {row.canUndo && !running && run !== undefined ? (
                <SetupButton small label={LinkComputersCopy.undo} onPress={() => setUndoing(run)} />
              ) : null}
              {advanced && row.returnOnly && !waits ? (
                <>
                  <Text style={formStyles.rowDetail}>
                    Already open {title} from {name}?
                  </Text>
                  <SetupButton
                    small
                    label={LinkComputersCopy.returnOnlyLabel}
                    onPress={() => ask({ other, direction: 'return' })}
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
        confirmLabel={one ? LinkComputersCopy.connectOneWay : back ? LinkComputersCopy.returnOnlyLabel : LinkComputersCopy.confirmLabel}
        onConfirm={() => {
          const request = asking;
          setAsking(null);
          const turned = easyIs !== null && easyPick !== null && easyPick !== easyIs;
          if (request && !running)
            start(request.other, request.direction, turned ? { on: easyPick, was: easyIs } : null);
        }}
        onCancel={() => setAsking(null)}
      >
        {easy !== null ? (
          <ComputersEasySwitch inQuestion value={easy} onValueChange={setEasyPick} style={{ marginTop: 16 }} />
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        visible={undoNames !== null}
        title={undoNames === null ? '' : LinkComputersCopy.undoTitle(undoNames.opener, undoNames.opened)}
        body={undoNames === null ? '' : LinkComputersCopy.undoBody(undoNames.opener, undoNames.opened)}
        confirmLabel={LinkComputersCopy.undo}
        destructive
        onConfirm={() => {
          const run = undoing;
          setUndoing(null);
          if (run === null) return;
          const key = linkPairKey(run.first.id, run.second.id);
          setUndoError(null);
          undoLink(run).catch((error: unknown) =>
            setUndoError({ key, message: error instanceof Error ? error.message : String(error) }),
          );
        }}
        onCancel={() => setUndoing(null)}
      />
    </>
  );
}
