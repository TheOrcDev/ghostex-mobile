/**
 * The low disk and memory notices at the bottom of the Sessions list: one card per connected computer that is short,
 * naming it, with Fix it (a chat on that computer with the fix message typed in, `computerLoadFix.ts`) when the
 * computer sends a fix message, and an x that hides it until the computer has room again. Reads each computer about once a minute while Sessions is on screen
 * (`computerLoad.ts`).
 */

import { StyleSheet, View } from 'react-native';

import { ComputerLoadCopy } from '../../copy';
import {
  computerIsShort,
  dismissComputerLoad,
  freeDiskLabel,
  useComputerLoadPolling,
  useComputerLoadStore,
  useConnectedMachineIds,
  visibleComputerLoad,
  type ComputerLoad,
} from '../../machines/computerLoad';
import { startComputerLoadFix, useComputerLoadFixStore } from '../../machines/computerLoadFix';
import { formatMbCompact, openComputerResourcesSheet } from '../../machines/computerResources';
import { useMachinesStore } from '../../machines/store';
import { NoticeCard } from '../common/NoticeCard';
import { machineShortName } from './machineNotice';

/** The card's title and sentence for a short computer's reading. */
export function computerLoadNotice(load: ComputerLoad, name: string): { title: string; detail: string } {
  const free = load.freeDiskBytes === null ? null : freeDiskLabel(load.freeDiskBytes);
  const memDetail = formatMemoryNoticeDetail(load);
  if (load.lowDisk && load.lowMemory) {
    return {
      title: ComputerLoadCopy.bothTitle(name),
      detail: free === null ? memDetail : ComputerLoadCopy.diskLeftWithMemory(free),
    };
  }
  if (load.lowDisk) {
    return { title: ComputerLoadCopy.diskTitle(name), detail: free === null ? '' : ComputerLoadCopy.diskLeft(free) };
  }
  return { title: ComputerLoadCopy.memoryTitle(name), detail: memDetail };
}

function formatMemoryNoticeDetail(load: ComputerLoad): string {
  const s = load.memorySummary;
  if (s != null && s.totalMb >= 1024 && s.usedMb > 0) {
    const used = formatMbCompact(s.usedMb);
    const total = formatMbCompact(s.totalMb);
    if (s.topItemLabel && s.topItemMb != null && s.topItemMb >= 256) {
      return `${used} / ${total} used · ${s.topItemLabel} ${formatMbCompact(s.topItemMb)}`;
    }
    return `${used} / ${total} used`;
  }
  return ComputerLoadCopy.memoryLow;
}

export function ComputerLoadNotices({ active }: { active: boolean }) {
  const connected = useConnectedMachineIds();
  useComputerLoadPolling(connected, active);
  const byMachineId = useComputerLoadStore((state) => state.byMachineId);
  const hiddenByMachineId = useComputerLoadStore((state) => state.hiddenByMachineId);
  const starting = useComputerLoadFixStore((state) => state.starting);
  const machines = useMachinesStore((state) => state.machines);
  const cards = connected.flatMap((machineId) => {
    // Without the lows hidden with the x (the computer reports them as not low once it has the hide).
    const load = visibleComputerLoad(byMachineId[machineId]?.load, hiddenByMachineId[machineId]);
    const record = machines.find((machine) => machine.id === machineId);
    if (!computerIsShort(load) || record === undefined) return [];
    // The name the phone shows everywhere; the computer's own only when the phone has none for it.
    const shortName = machineShortName(record);
    const name = shortName.length > 0 ? shortName : (load.computerName ?? shortName);
    const { title, detail } = computerLoadNotice(load, name);
    const busy = starting[machineId] === true;
    const memoryOnlyResources = load.lowMemory && !load.lowDisk && load.memoryAction === 'resources';
    return [
      <NoticeCard
        key={machineId}
        testID={`computer-load-${machineId}`}
        icon="alert-triangle"
        title={title}
        detail={detail.length > 0 ? detail : null}
        dismiss={{ label: ComputerLoadCopy.hide, onPress: () => void dismissComputerLoad(machineId, name) }}
        action={
          memoryOnlyResources
            ? {
                label: ComputerLoadCopy.inspectMemory,
                onPress: () => openComputerResourcesSheet(machineId, name),
              }
            : load.fixDraft === null
              ? null
              : { label: ComputerLoadCopy.fix, onPress: () => void startComputerLoadFix(machineId), busy, disabled: busy }
        }
      />,
    ];
  });
  if (cards.length === 0) return null;
  return <View style={styles.stack}>{cards}</View>;
}

const styles = StyleSheet.create({
  stack: { gap: 10, marginTop: 12, marginHorizontal: 4 },
});
