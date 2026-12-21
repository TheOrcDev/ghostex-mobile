/**
 * Settings › Coordinators' Copy from <main computer>, under the Computer picker, as on the computer. It asks the
 * picked computer which computer is the main one (`readSettingsSync`), reads what the main one has
 * (`copyCoordinatorSettings` `source`), asks the picked computer what that would change (`preview`), lists it with
 * Cancel, then copies (`apply`) and offers Undo (`undo`). The picked computer's Ghostex works out and saves the
 * changes (server/src/coordinators/copy_from.rs in the main repo), so the phone sends no settings of its own.
 * With no main computer set, "Copy from…" lists the phone's other computers.
 *
 * CDXC:Coordinators 2026-12-19 SEE-ALSO: the user's decision (issue #1814, Q1933 and Q1934) is on
 * server/src/coordinators/copy_from.rs in the main repo; the desktop's side is
 * apps/desktop/src/app/window/settings_modal/tabs/coordinators/copy_from.rs.
 */

import { useCallback, useEffect, useState } from 'react';

import { chatMachineLink, unreachableMessage } from '../../chat/rust/machine-link';
import { machineName, type MachineRecord } from '../../machines/store';
import { Caption, NoticeCard, PickerRow } from './SettingsControls';

const CALL_TIMEOUT_MS = 15_000;

type Change = { section: string; title: string; from: string; to: string };
type Preview = { changes: Change[]; left: string[] };
type Main = { name: string; thisComputer: boolean } | null;

async function rpc(machine: MachineRecord, method: string, params: Record<string, unknown>) {
  try {
    const answer = await chatMachineLink(machine).rpc(method, params, CALL_TIMEOUT_MS);
    if (answer.error !== null) {
      const outdated = /unknown|not a gxserver|no gxserver endpoint|404/i.test(answer.error.message);
      return { result: null, error: answer.error.message, outdated };
    }
    return { result: answer.result as Record<string, unknown>, error: null, outdated: false };
  } catch (error) {
    return {
      result: null,
      error: error instanceof Error ? error.message : unreachableMessage(machineName(machine)),
      outdated: false,
    };
  }
}

export function CoordinatorCopyFromMain({
  machine,
  machines,
  onChanged,
}: {
  machine: MachineRecord;
  machines: MachineRecord[];
  onChanged: () => void;
}) {
  const [main, setMain] = useState<Main | undefined>(undefined);
  const [from, setFrom] = useState<MachineRecord | null>(null);
  const [source, setSource] = useState<Record<string, unknown> | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [error, setError] = useState<{ title: string; detail: string } | null>(null);

  useEffect(() => {
    setMain(undefined);
    setFrom(null);
    setSource(null);
    setPreview(null);
    setDone(null);
    setCanUndo(false);
    setError(null);
    let live = true;
    void rpc(machine, 'readSettingsSync', {}).then((answer) => {
      if (!live) return;
      const primary = (answer.result?.primary ?? null) as { name?: string; thisComputer?: boolean } | null;
      setMain(primary?.name ? { name: primary.name, thisComputer: primary.thisComputer === true } : null);
    });
    return () => {
      live = false;
    };
  }, [machine.id]);

  const outdatedCard = (name: string) => ({
    title: `Update Ghostex on ${name}`,
    detail: 'Copying settings needs a newer Ghostex there.',
  });

  const start = useCallback(
    async (copyFrom: MachineRecord) => {
      setFrom(copyFrom);
      setDone(null);
      setError(null);
      setBusy(true);
      const read = await rpc(copyFrom, 'copyCoordinatorSettings', { op: 'source' });
      if (read.result === null) {
        setBusy(false);
        setError(
          read.outdated
            ? outdatedCard(machineName(copyFrom))
            : { title: `${machineName(copyFrom)} is offline`, detail: read.error ?? '' },
        );
        return;
      }
      setSource(read.result);
      const asked = await rpc(machine, 'copyCoordinatorSettings', { op: 'preview', source: read.result });
      setBusy(false);
      if (asked.result === null) {
        setError(
          asked.outdated ? outdatedCard(machineName(machine)) : { title: "Couldn't copy", detail: asked.error ?? '' },
        );
        return;
      }
      setPreview({
        changes: (asked.result.changes as Change[] | undefined) ?? [],
        left: (asked.result.left as string[] | undefined) ?? [],
      });
    },
    [machine],
  );

  const apply = useCallback(async () => {
    if (source === null || from === null) return;
    setBusy(true);
    const answer = await rpc(machine, 'copyCoordinatorSettings', { op: 'apply', source });
    setBusy(false);
    if (answer.result === null) {
      setError({ title: "Couldn't copy", detail: answer.error ?? '' });
      return;
    }
    const count = ((answer.result.changes as Change[] | undefined) ?? []).length;
    setPreview(null);
    setCanUndo(answer.result.canUndo === true);
    setDone(`Copied ${count} setting${count === 1 ? '' : 's'} from ${machineName(from)}.`);
    onChanged();
  }, [machine, source, from, onChanged]);

  const undo = useCallback(async () => {
    setBusy(true);
    const answer = await rpc(machine, 'copyCoordinatorSettings', { op: 'undo' });
    setBusy(false);
    if (answer.result === null) {
      setError({ title: "Couldn't undo", detail: answer.error ?? '' });
      return;
    }
    setCanUndo(false);
    setDone('Put back the settings this computer had.');
    onChanged();
  }, [machine, onChanged]);

  const others = machines.filter((entry) => entry.id !== machine.id);
  let control = null;
  if (main === undefined || preview !== null) {
    control = null;
  } else if (main !== null) {
    const mainRecord = others.find((entry) => machineName(entry) === main.name) ?? null;
    if (!main.thisComputer && mainRecord !== null) {
      control = (
        <NoticeCard
          title={`Copy from ${main.name}`}
          detail="See what would change on this computer before anything is copied."
          actions={[{ label: busy ? 'Reading…' : `Copy from ${main.name}`, onPress: () => void start(mainRecord) }]}
        />
      );
    } else if (!main.thisComputer) {
      control = <Caption>{`${main.name} is offline`}</Caption>;
    }
  } else if (others.length > 0) {
    control = (
      <PickerRow<string>
        label="Copy from…"
        value={null}
        options={others.map((entry) => ({ value: entry.id, label: machineName(entry) }))}
        onChange={(id) => {
          const picked = others.find((entry) => entry.id === id);
          if (picked) void start(picked);
        }}
      />
    );
  }

  return (
    <>
      {control}
      {error !== null ? <NoticeCard tone="error" title={error.title} detail={error.detail || null} /> : null}
      {preview !== null && from !== null ? (
        <NoticeCard
          title={
            preview.changes.length === 0
              ? `Already the same as ${machineName(from)}`
              : `Copy ${preview.changes.length} setting${preview.changes.length === 1 ? '' : 's'} from ${machineName(from)}`
          }
          detail={[
            ...preview.changes.map((change) => `${change.title}: ${change.from} → ${change.to}`),
            ...preview.left,
          ].join('\n')}
          actions={[
            { label: 'Cancel', onPress: () => setPreview(null) },
            ...(preview.changes.length > 0 ? [{ label: busy ? 'Copying…' : 'Copy', onPress: () => void apply() }] : []),
          ]}
        />
      ) : null}
      {done !== null ? (
        <NoticeCard
          title={done}
          actions={canUndo ? [{ label: busy ? 'Undoing…' : 'Undo', onPress: () => void undo() }] : []}
        />
      ) : null}
    </>
  );
}
