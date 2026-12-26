/**
 * Asks once whether this phone should use all of the person's computers, and shows the PIN to compare while the
 * computer waits for its Approve (`machines/groupComputers.ts`). Mounting it starts that module.
 */

import { useEffect, useState } from 'react';

import { PhoneOnAllCopy as copy } from '../../copy/mesh';
import { answerOffer, installGroupComputers, useGroupComputers } from '../../machines/groupComputers';
import { machineName, useMachinesStore } from '../../machines/store';
import ConfirmDialog from '../common/ConfirmDialog';
import PairingCode from './PairingCode';

/** Right after a pairing whose card named the others, the computer answers by itself. */
const SHOW_AFTER_MS = 6_000;

installGroupComputers();

export default function GroupComputersAsk() {
  const offer = useGroupComputers((state) => state.offer);
  const ask = useGroupComputers((state) => state.ask);
  const machines = useMachinesStore((state) => state.machines);
  /** The ask whose PIN is shown, and the one the person put away. */
  const [due, setDue] = useState<number | null>(null);
  const [hidden, setHidden] = useState<number | null>(null);
  const since = ask?.since ?? null;

  useEffect(() => {
    if (since === null) return;
    const timer = setTimeout(() => setDue(since), Math.max(0, since + SHOW_AFTER_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [since]);

  const machine = machines.find((entry) => entry.id === (ask?.machineId ?? offer));
  if (machine === undefined) return null;
  const name = machineName(machine);
  if (ask !== null) {
    const at = ask.app === '' ? name : ask.app;
    const hide = (): void => setHidden(ask.since);
    return (
      <ConfirmDialog
        visible={due === ask.since && hidden !== ask.since}
        title={ask.pin === null ? copy.offerTitle : copy.waitTitle(at)}
        body={ask.pin === null ? copy.openBody : copy.waitBody(at)}
        confirmLabel={copy.hide}
        cancelLabel={null}
        onConfirm={hide}
        onCancel={hide}
      >
        {ask.pin === null ? null : <PairingCode pin={ask.pin} size="card" testID="group-computers-pin" />}
      </ConfirmDialog>
    );
  }
  return (
    <ConfirmDialog
      visible
      title={copy.offerTitle}
      body={copy.offerBody(name)}
      confirmLabel={copy.offerYes}
      cancelLabel={copy.offerNo}
      onConfirm={() => answerOffer(machine.id, true)}
      onCancel={() => answerOffer(machine.id, false)}
    />
  );
}
