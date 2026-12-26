/**
 * CDXC:RemotePairing 2026-11-08 DECISION:
 * User (GitHub #495, Q1721): a new phone shows as Pending on the computer and on the phones already
 * paired, and revoking a device is one tap on any trusted device. Edit machine of an Easy Connect
 * computer lists what that computer has paired (`/api/pairedDevices` over the chat link, with this
 * phone's device token): phones waiting for approval with their PIN and Deny, and paired
 * devices with Remove, which takes away the device's SSH key, token and approver key at once.
 * Approve on a Pending row signs its approval request after Face ID / the fingerprint / the screen
 * lock (`security/approvals.ts`), so it is never a plain button an agent could press.
 */

import { useCallback, useEffect, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { Text, View } from 'react-native';

import { SetupButton } from '../../components/onboarding/SetupPrimitives';
import PairingCode from '../../components/security/PairingCode';
import { PairingCodeCopy } from '../../copy';
import { EditMachineCopy } from '../../copy/machines';
import { useAnswerGuard } from '../../chat/native/cards/AnswerGuard';
import { chatMachineLink } from '../../chat/rust/machine-link';
import type { ApprovalRequest } from '../../security/approvalPayload';
import { approveRequest } from '../../security/approvals';
import { hasApproverKey } from '../../security/approverKey';
import { machineDisplayLabel, machineName, type MachineRecord } from '../../machines/store';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { useFormStyles } from './styles';
import { showAlert } from '../../components/common/dialog/alert';
import { MASK_DOTS, MASK_SHORT_DOTS } from '../../broadcast/mask';
import { useConfirmInPlace } from '../../components/common/confirmInPlace';

const REFRESH_MS = 5000;
const RPC_TIMEOUT_MS = 15_000;
/** Removing can wait on a Windows administrator prompt on the computer. */
const REMOVE_TIMEOUT_MS = 180_000;

type ListedDevice = {
  id: string;
  name: string;
  legacy: boolean;
  outEverywhere: boolean;
  /** It signs in with an SSH login of its own, here or on another of the computers, which stays when it is out. */
  ownSsh: boolean;
};
type PendingDevice = { id: string; name: string; pin?: string; words: string[]; approvalId: string; phone: boolean };
/** A phone that was removed, and the computers it can still use. `sure`: the computer said so itself. */
type StillOpen = { phone: string; at: { name: string; why: string; sure: boolean }[] };
export type PairedDevicesList = { devices: ListedDevice[]; pending: PendingDevice[]; stillOpen: StillOpen[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `/api/pairedDevices`'s answer; `pending` is empty from a computer older than pairing v2. */
export function readPairedDevicesList(result: unknown): PairedDevicesList | null {
  if (!isRecord(result) || !Array.isArray(result.devices)) return null;
  const devices = result.devices.filter(isRecord).flatMap((device) =>
    typeof device.id === 'string' && typeof device.name === 'string'
      ? [
          {
            id: device.id,
            name: device.name,
            legacy: device.status === 'legacy',
            outEverywhere: device.outEverywhere === true,
            ownSsh: device.overSsh === true || device.keepsOwnSsh === true,
          },
        ]
      : [],
  );
  const pending = (Array.isArray(result.pending) ? result.pending : []).filter(isRecord).flatMap((device) => {
    const pin =
      typeof device.pin === 'string' && device.pin.trim().length > 0 ? device.pin.trim().toUpperCase() : undefined;
    const words = Array.isArray(device.words) ? device.words.filter((word) => typeof word === 'string') : [];
    return typeof device.id === 'string' && typeof device.name === 'string' && (pin !== undefined || words.length > 0)
      ? [
          {
            id: device.id,
            name: device.name,
            pin,
            words,
            approvalId: typeof device.approvalId === 'string' ? device.approvalId : '',
            phone: device.platform === 'ios' || device.platform === 'android',
          },
        ]
      : [];
  });
  const stillOpen = (Array.isArray(result.stillOpen) ? result.stillOpen : []).filter(isRecord).map((phone) => ({
    phone: String(phone.phone ?? ''),
    at: (Array.isArray(phone.at) ? phone.at : [])
      .filter(isRecord)
      .map((one) => ({ name: String(one.name ?? ''), why: String(one.why ?? ''), sure: one.sure === true })),
  }));
  return { devices, pending, stillOpen };
}

/** One line for each phone, as the desktop says it. */
function stillOpenLine({ phone, at }: StillOpen): string | null {
  const copy = EditMachineCopy.pairedDevices;
  const named = (sure: boolean): string =>
    at
      .filter((one) => one.sure === sure)
      .map(({ name, why }) => {
        if (why === 'click' || why === 'offline' || why === 'update' || why === 'there') return copy.openWhy[why](name);
        return copy.openWhy.soon(name);
      })
      .join(', ');
  const [sure, maybe] = [named(true), named(false)];
  if (sure === '') return maybe === '' ? null : copy.maybeOpen(phone, maybe);
  return maybe === '' ? copy.stillOpen(phone, sure) : `${copy.stillOpen(phone, sure)} ${copy.maybeAlso(maybe)}`;
}

/** Approve and Deny of one waiting device. A device that asks again, with another PIN or other words, is another request. */
function PendingAnswers({
  device,
  locked,
  onApprove,
  onDeny,
}: {
  device: PendingDevice;
  locked: boolean;
  onApprove: () => void;
  onDeny: () => void;
}) {
  const copy = EditMachineCopy.pairedDevices;
  const approvable = hasApproverKey() && device.approvalId.length > 0;
  const guard = useAnswerGuard(
    JSON.stringify([device.id, device.approvalId, device.pin, device.words]),
    approvable ? [copy.approve, copy.deny] : [copy.deny],
    useIsFocused(),
  );
  return (
    <>
      {approvable ? (
        <SetupButton
          key="approve"
          small
          label={copy.approve}
          disabled={locked}
          onPress={guard.press(onApprove)}
        />
      ) : null}
      <SetupButton key="deny" small label={copy.deny} disabled={locked} onPress={guard.press(onDeny)} />
    </>
  );
}

export default function PairedDevicesSection({ machine, reachable }: { machine: MachineRecord; reachable: boolean }) {
  const formStyles = useFormStyles();
  const broadcastMode = useBroadcastMode();
  const copy = EditMachineCopy.pairedDevices;
  const [list, setList] = useState<PairedDevicesList | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const answer = await chatMachineLink(machine).rpc('pairedDevices', {}, RPC_TIMEOUT_MS);
    if (answer.error === null) setList(readPairedDevicesList(answer.result));
  }, [machine]);

  useEffect(() => {
    if (!reachable || machine.transport !== 'tailcat') return;
    let stopped = false;
    const tick = (): void => {
      if (!stopped) void refresh().catch(() => undefined);
    };
    tick();
    const timer = setInterval(tick, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [machine.transport, reachable, refresh]);

  const remove = useCallback(
    async (deviceId: string): Promise<void> => {
      setBusy(deviceId);
      try {
        const answer = await chatMachineLink(machine).rpc('removePairedDevice', { deviceId }, REMOVE_TIMEOUT_MS);
        if (answer.error !== null) showAlert(copy.removeFailed, answer.error.message);
        else setList(readPairedDevicesList(answer.result));
      } finally {
        setBusy(null);
      }
    },
    [copy.removeFailed, machine],
  );

  /** Face ID / the fingerprint, then the signed approval (`security/approvals.ts`). */
  const approve = useCallback(
    async (device: PendingDevice): Promise<void> => {
      setBusy(device.id);
      try {
        const answer = await chatMachineLink(machine).rpc(
          'readApprovalRequest',
          { id: device.approvalId },
          RPC_TIMEOUT_MS,
        );
        const request = (answer.result as { request?: ApprovalRequest } | null)?.request;
        if (answer.error !== null || request === undefined) {
          showAlert(copy.approveFailed, answer.error?.message ?? copy.noLongerWaiting);
          return;
        }
        await approveRequest(machine, request);
        await refresh();
      } catch (error) {
        showAlert(copy.approveFailed, error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(null);
      }
    },
    [copy.approveFailed, copy.noLongerWaiting, machine, refresh],
  );

  // Remove asks "Are you sure?" on its own button first (components/common/confirmInPlace.ts). Removing this phone
  // keeps its sheet: it says the phone loses its own access and must pair again. So does a phone that goes from all
  // of the computers.
  const confirm = useConfirmInPlace();
  const confirmRemove = (device: ListedDevice): void => {
    const computer = machineName(machine);
    const self = device.id === machine.deviceId;
    const shown = broadcastMode ? (self ? 'This phone' : 'Device') : device.name;
    if (device.outEverywhere) {
      confirm.disarm();
      const detail = self ? copy.removeSelfFromAllDetail : copy.removeFromAllDetail;
      const all = device.ownSsh ? `${detail} ${copy.ownSshStays}` : detail;
      showAlert(copy.removeFromAllTitle(shown), all, [
        { text: copy.cancel, style: 'cancel' },
        { text: copy.remove, style: 'destructive', onPress: () => void remove(device.id) },
      ]);
      return;
    }
    if (!self) {
      confirm.press(`remove:${device.id}`, () => void remove(device.id));
      return;
    }
    confirm.disarm();
    // In Broadcast mode the phone's own name stays hidden here too, as in its row (`This phone`).
    showAlert(copy.removeTitle(shown), copy.removeSelfDetail(computer), [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.remove, style: 'destructive', onPress: () => void remove(device.id) },
    ]);
  };

  if (machine.transport !== 'tailcat' || list === null) return null;
  return (
    <>
      <Text style={formStyles.sectionLabel}>{copy.title(machineName(machine))}</Text>
      <View style={formStyles.rowsCard}>
        {list.pending.map((device, index) => {
          const shownName = broadcastMode ? `Device ${index + 1}` : device.name;
          return (
            <View key={device.id} style={[formStyles.row, index === 0 ? formStyles.rowFirst : null]}>
              <View style={formStyles.rowMain}>
                <Text style={formStyles.rowLabel}>
                  {copy.waiting(shownName, device.phone, machineDisplayLabel(machine))}
                </Text>
                <PairingCode pin={device.pin} words={device.words} size="small" />
                <Text style={formStyles.rowDetail}>
                  {device.pin !== undefined
                    ? copy.waitingPinDetail(shownName, device.phone)
                    : `${copy.waitingDetail(shownName, device.phone)} ${PairingCodeCopy.older}`}
                </Text>
              </View>
              <View style={{ gap: 6 }}>
                <PendingAnswers
                  device={device}
                  locked={busy !== null}
                  onApprove={() => void approve(device)}
                  onDeny={() => void remove(device.id)}
                />
              </View>
            </View>
          );
        })}
        {list.devices.map((device, index) => {
          const shownName = broadcastMode
            ? device.id === machine.deviceId
              ? 'This phone'
              : `Device ${index + 1}`
            : device.name;
          return (
            <View
              key={device.id}
              style={[formStyles.row, index === 0 && list.pending.length === 0 ? formStyles.rowFirst : null]}
            >
              <View style={formStyles.rowMain}>
                <Text style={formStyles.rowLabel}>
                  {device.id === machine.deviceId
                    ? broadcastMode
                      ? `This phone (${MASK_DOTS})`
                      : copy.thisPhone(device.name)
                    : shownName}
                </Text>
                {device.legacy ? <Text style={formStyles.rowDetail}>{copy.legacy}</Text> : null}
              </View>
              <SetupButton
                small
                label={confirm.label(`remove:${device.id}`, copy.remove)}
                disabled={busy !== null}
                onPress={() => confirmRemove(device)}
              />
            </View>
          );
        })}
        {(broadcastMode ? [] : list.stillOpen).map((one, index) => {
          const line = stillOpenLine(one);
          return line === null ? null : (
            <View key={`open:${index}`} style={formStyles.row}>
              <View style={formStyles.rowMain}>
                <Text style={formStyles.rowDetail}>{line}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </>
  );
}
