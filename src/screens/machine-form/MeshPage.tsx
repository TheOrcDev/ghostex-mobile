/**
 * Your computers: the ones in the group with their Agent access switch, opened from the computer page's Your computers row
 * (`MeshScreen`). A change made here is only asked for: its row waits until the person approves it in Ghostex on a
 * computer, and can be cancelled (CDXC:RemotePairing 2026-12-25 DECISION in `security/meshRequests.ts`).
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { Pressable, Text, View } from 'react-native';

import { Masked } from '../../broadcast/Masked';
import { NoticeCard } from '../../components/common/NoticeCard';
import { AppSwitch } from '../../components/common/AppSwitch';
import { SwitchRow } from '../../components/common/SwitchRow';
import { SetupButton } from '../../components/onboarding/SetupPrimitives';
import { MeshCopy, meshRefusal, PhoneOnAllCopy } from '../../copy/mesh';
import { dropLostAsk, askForAll, checkGroup, useGroupComputers } from '../../machines/groupComputers';
import type { MachineRecord } from '../../machines/store';
import {
  askMeshChange,
  cancelMeshChange,
  readMesh,
  type MeshAsk,
  type MeshComputer,
  type MeshRequest,
  type MeshView,
} from '../../security/meshRequests';
import { ComputersEasySwitch } from './ComputersEasySwitch';
import PhoneOnAllSection from './PhoneOnAllSection';
import { useFormStyles } from './styles';

const REFRESH_MS = 3_000;
/** How long after it ended an answered change is still told to somebody who opens the page. */
const TOLD_FOR_MS = 60 * 60 * 1000;
/** The row of Fall back to Easy Connect, among the computers' ids. */
const EASY_ROW = 'easy';
const PHONE_ROW = 'phone';
/** Answered changes the person hid. */
const hidden = new Set<string>();

type Failure = { title: string; detail: string };

/** What came of the last change asked for here; null while it waits, and once cancelled, hidden or long over. */
function outcome(request: MeshRequest | null): Failure | null {
  if (request === null || hidden.has(request.id) || request.expiresAtMs + TOLD_FOR_MS < Date.now()) return null;
  const { name, change, on } = request;
  // These two are about all of them, so they name none.
  const unchanged =
    change === 'easy' ? MeshCopy.easyUnchanged : change === 'phone' ? PhoneOnAllCopy.unchanged : undefined;
  switch (request.status) {
    case 'approved':
      return { title: MeshCopy.approved, detail: done(change, name, on === true) };
    case 'declined':
      return { title: MeshCopy.declined, detail: unchanged ?? MeshCopy.nothingChanged(name) };
    case 'changed':
      return { title: MeshCopy.changed, detail: unchanged ?? MeshCopy.changedDetail(name) };
    case 'expired':
      return { title: MeshCopy.expired, detail: unchanged ?? MeshCopy.expiredDetail(name) };
    default:
      return null;
  }
}

function done(change: MeshRequest['change'], name: string, on: boolean): string {
  switch (change) {
    case 'easy':
      return on ? MeshCopy.easyOn : MeshCopy.easyOff;
    case 'phone':
      return PhoneOnAllCopy.approved;
    case 'remove':
      return MeshCopy.removed(name);
    case 'add':
      return MeshCopy.added(name);
    case 'access':
      return on ? MeshCopy.accessOn(name) : MeshCopy.accessOff(name);
  }
}

export default function MeshPage({ machine }: { machine: MachineRecord }) {
  const formStyles = useFormStyles();
  const isFocused = useIsFocused();
  const [view, setView] = useState<MeshView | null>(null);
  /** The last read failed: nothing can be asked until one works again. */
  const [unread, setUnread] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** The row whose ask or cancel is on its way. */
  const [sending, setSending] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [, setHides] = useState(0);
  const group = useGroupComputers((state) => state.views[machine.id]?.state);
  /** Counts what was sent, so an answer that was overtaken doesn't put the older state back. */
  const turn = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const mine = turn.current;
    void checkGroup(machine);
    try {
      const next = await dropLostAsk(machine, await readMesh(machine));
      if (mine !== turn.current) return;
      setView(next);
      setUnread(false);
    } catch {
      if (mine === turn.current) setUnread(true);
    }
    // The record's identity does not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id]);

  useEffect(() => {
    if (!isFocused) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (): Promise<void> => {
      await refresh();
      if (!stopped) timer = setTimeout(() => void tick(), REFRESH_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [isFocused, refresh]);

  const askForPhone = (): void => {
    if (view?.request) hidden.add(view.request.id);
    turn.current += 1;
    setFailure(null);
    setSending(PHONE_ROW);
    askForAll(machine)
      .catch((error: unknown) => {
        setFailure({ title: MeshCopy.notAsked, detail: meshRefusal(error instanceof Error ? error.message : '') });
      })
      .finally(() => {
        turn.current += 1;
        setSending(null);
        void refresh();
      });
  };
  // It only signs in there, so all it can do is ask to be let in.
  if (group === 'unpaired') {
    return (
      <PhoneOnAllSection
        machine={machine}
        locked={sending !== null}
        busy={sending !== null}
        onAsk={askForPhone}
        onCancel={null}
      />
    );
  }
  if (view === null) {
    return unread ? (
      <NoticeCard
        tone="error"
        title={MeshCopy.unreachable}
        detail={MeshCopy.unreachableDetail}
        action={{ label: MeshCopy.tryAgain, onPress: () => void refresh() }}
      />
    ) : null;
  }
  const { meshVersion, request } = view;
  if (meshVersion === null) return <NoticeCard title={MeshCopy.noMesh} detail={MeshCopy.noMeshDetail} />;

  const send = (row: string, title: string, run: () => Promise<MeshView>): void => {
    turn.current += 1;
    const mine = turn.current;
    setFailure(null);
    setSending(row);
    run()
      .then((next) => {
        if (mine === turn.current) setView(next);
      })
      .catch((error: unknown) => {
        setFailure({ title, detail: meshRefusal(error instanceof Error ? error.message : '') });
      })
      .finally(() => {
        // Reads started before the answer came are older than it.
        turn.current += 1;
        setSending(null);
        void refresh();
      });
  };
  const ask = (row: string, change: MeshAsk): void => {
    if (request !== null) hidden.add(request.id);
    setRemoving(false);
    send(row, MeshCopy.notAsked, () => askMeshChange(machine, meshVersion, change));
  };

  const waiting = request?.status === 'waiting' ? request : null;
  // One change waits at a time.
  const locked = waiting !== null || sending !== null || unread;
  // The computer took the change after all, only its answer got lost.
  const failed = waiting !== null && failure?.title === MeshCopy.notAsked ? null : failure;
  const told =
    failed ?? (unread ? { title: MeshCopy.unreachable, detail: MeshCopy.unreachableDetail } : outcome(request));
  const hide = (): void => {
    if (failed !== null) setFailure(null);
    else if (request !== null) hidden.add(request.id);
    setHides((count) => count + 1);
  };

  const row = (key: string, first: boolean, name: string, detail: string | null, control: ReactNode): ReactNode => (
    <View key={key} style={[formStyles.row, first ? formStyles.rowFirst : null]}>
      <RowText name={name} detail={detail} />
      {control}
    </View>
  );
  const waitingFor = (asked: MeshRequest): string => {
    if (asked.change === 'add') return MeshCopy.waitingAdd;
    if (asked.change === 'remove') return MeshCopy.waitingRemove;
    return asked.on === true ? MeshCopy.waitingOn : MeshCopy.waitingOff;
  };
  const waitingRow = (key: string, first: boolean, asked: MeshRequest, detail = waitingFor(asked)): ReactNode =>
    row(
      key,
      first,
      asked.name,
      detail,
      <SetupButton
        small
        label={MeshCopy.cancel}
        accessibilityLabel={MeshCopy.cancelFor(asked.name)}
        busy={sending === key}
        disabled={sending !== null}
        onPress={() => send(key, MeshCopy.notCancelled, () => cancelMeshChange(machine, asked.id))}
      />,
    );
  const state = (computer: MeshComputer): string => {
    if (computer.offByItself) return MeshCopy.offByItself;
    const online = computer.online ? MeshCopy.online : MeshCopy.offline;
    if (computer.main) return MeshCopy.mainComputer(online);
    return computer.here ? MeshCopy.thisComputer(online) : online;
  };
  const member = (computer: MeshComputer, index: number): ReactNode => {
    const { id, name } = computer;
    const first = index === 0;
    if (waiting !== null && waiting.computer === id) return waitingRow(id, first, waiting);
    if (removing) {
      return computer.here
        ? row(id, first, name, MeshCopy.removeAtComputer, null)
        : row(
            id,
            first,
            name,
            state(computer),
            <SetupButton
              small
              label={MeshCopy.remove}
              accessibilityLabel={MeshCopy.removeFor(name)}
              busy={sending === id}
              disabled={locked}
              onPress={() => ask(id, { change: 'remove', computer: id })}
            />,
          );
    }
    // Only turned on there, so there is nothing to ask for.
    if (computer.offByItself && !computer.on) return row(id, first, name, state(computer), null);
    const change = (on: boolean): void => ask(id, { change: 'access', computer: id, on });
    return (
      <SwitchRow
        key={id}
        value={computer.on}
        onValueChange={change}
        disabled={locked}
        label={MeshCopy.accessFor(name)}
        style={[formStyles.row, first ? formStyles.rowFirst : null]}
      >
        <RowText name={name} detail={state(computer)} />
        <AppSwitch value={computer.on} onValueChange={change} disabled={locked} />
      </SwitchRow>
    );
  };
  const easyRow = (on: boolean): ReactNode => {
    if (waiting?.change === 'easy') {
      const detail = waiting.on === true ? MeshCopy.easyWaitingOn : MeshCopy.easyWaitingOff;
      return waitingRow(EASY_ROW, true, { ...waiting, name: MeshCopy.easy }, detail);
    }
    return (
      <ComputersEasySwitch
        value={on}
        disabled={locked}
        onValueChange={(next) => ask(EASY_ROW, { change: 'easy', on: next, easyWas: on })}
        style={[formStyles.row, formStyles.rowFirst]}
      />
    );
  };
  // One asked for may have gone from the list (it disconnected since).
  const adding = waiting?.change === 'add' ? waiting : null;
  const others = view.canAdd.filter((computer) => computer.serverId !== adding?.serverId);

  return (
    <>
      {told !== null ? (
        <NoticeCard
          tone={failed !== null || unread ? 'error' : 'neutral'}
          title={told.title}
          detail={told.detail}
          dismiss={failed === null && unread ? null : { label: MeshCopy.hide, onPress: hide }}
        />
      ) : null}
      <View style={{ gap: 8 }}>
        <Text style={formStyles.sectionLabel}>{MeshCopy.access}</Text>
        <View style={formStyles.rowsCard}>
          {view.computers.map(member)}
          {view.computers.some((computer) => !computer.here) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setRemoving(!removing)}
              style={({ pressed }) => [formStyles.row, pressed ? { opacity: 0.7 } : null]}
            >
              <Text style={formStyles.link}>{removing ? MeshCopy.done : MeshCopy.removeSome}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={formStyles.fieldHint}>{MeshCopy.how}</Text>
      </View>
      <PhoneOnAllSection
        machine={machine}
        locked={locked}
        busy={sending === PHONE_ROW}
        onAsk={askForPhone}
        onCancel={
          waiting?.change === 'phone'
            ? () => send(PHONE_ROW, MeshCopy.notCancelled, () => cancelMeshChange(machine, waiting.id))
            : null
        }
      />
      {view.easy !== null ? <View style={formStyles.rowsCard}>{easyRow(view.easy)}</View> : null}
      {adding !== null || others.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Text style={formStyles.sectionLabel}>{MeshCopy.notIn}</Text>
          <View style={formStyles.rowsCard}>
            {adding !== null ? waitingRow(adding.serverId, true, adding) : null}
            {others.map(({ serverId, name }, index) =>
              row(
                serverId,
                index === 0 && adding === null,
                name,
                null,
                <SetupButton
                  small
                  label={MeshCopy.add}
                  accessibilityLabel={MeshCopy.addFor(name)}
                  busy={sending === serverId}
                  disabled={locked}
                  onPress={() => ask(serverId, { change: 'add', serverId })}
                />,
              ),
            )}
          </View>
        </View>
      ) : null}
    </>
  );
}

function RowText({ name, detail }: { name: string; detail: string | null }) {
  const formStyles = useFormStyles();
  return (
    <View style={formStyles.rowMain}>
      <Text style={formStyles.rowLabel}>
        <Masked text={name} />
      </Text>
      {detail !== null ? <Text style={formStyles.rowDetail}>{detail}</Text> : null}
    </View>
  );
}
