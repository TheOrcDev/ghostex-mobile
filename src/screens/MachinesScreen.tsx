/**
 * Machines list (docs/2026-09-03/mobile-setup/mobile-07-machines.html): one
 * card per saved computer with a status badge and a one-line "how / what's
 * wrong" detail, tap → the computer's page, swipe left → Remove (it confirms
 * with the computer's name), and "Add a computer" with one compact card per
 * way (scan, Tailscale, the demo). Hidden computers stay here with a Hidden
 * badge; the Sessions strip shows only visible ones.
 *
 * CDXC:RemotePairing 2026-11-10 DECISION:
 * On the pairing page the user kept this screen (Q2192), "but please improve it a bit and clean it up": same
 * structure (still "Machines", the name of the Sessions button that opens it), state coloured once (the badge), no line explaining the swipe, the
 * swipe's Edit gone (a tap opens the page that edits), and the add cards one row each without a coloured border.
 *
 * CDXC:RemotePairing 2026-12-06 DECISION:
 * "If connected to any machine then don't show try demo experience please!": the demo card is left out once the phone has
 * any saved computer other than the demo, reachable right now or not. A phone with no computer (or only the demo) still sees it.
 */

import { useMemo, useCallback, useState } from 'react';
import { useAppearance, type Appearance } from '../theme/useAppearance';

import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';

import ConfirmDialog from '../components/common/ConfirmDialog';
import { useScrollToBarEdges } from '../components/common/verticalBar/VerticalBarArea';
import PathCard from '../components/onboarding/PathCard';
import { CameraGlyph, QrcodeGlyph, ShieldGlyph, SparklesGlyph } from '../components/onboarding/SetupIcons';
import { RemoteScreenCopy } from '../copy';
import { MachinesCopy } from '../copy/machines';
import { DemoCopy } from '../demo/copy';
import { isDemoMachine } from '../demo/identity';
import { useInventoryStore } from '../inventory/store';
import { removeComputerFromPhone } from '../machines/removeComputer';
import {
  APP_UPDATE_FRESH_MS,
  appUpdateCardLine,
  appUpdateView,
  refreshAppUpdate,
  runAppUpdateOp,
  useAppUpdateStore,
} from '../machines/appUpdate';
import { useComputerUseLines } from '../machines/computerUse';
import { clearDuplicateNotices, hydrateDuplicateNotices, useDuplicateNoticeStore } from '../machines/duplicateNotice';
import { useMachinesStore, type MachineRecord } from '../machines/store';
import type { RootStackParamList } from '../navigation/types';
import { useRemovalAsksComputer } from '../notifications/pushStore';
import { useBroadcastMode } from '../settingsSync/broadcastMode';
import { useWasmMaskedTexts } from '../broadcast/wasmMask';
import { resolveDevicesCardScreenActionKind } from '../remoteScreen/entryModel';
import { useMachinesScreenEntries } from '../remoteScreen/useRemoteScreenHealthAndEntry';

import MachineCard, { type MachineCardScreenAction } from './machines-screen/MachineCard';
import { machineCardDetail, machineCardStatus, machineCardTitle } from './machines-screen/machineCardModel';

type Props = NativeStackScreenProps<RootStackParamList, 'Machines'>;

type Overlay = { kind: 'none' } | { kind: 'remove'; machine: MachineRecord };

const NONE: Overlay = { kind: 'none' };

export default function MachinesScreen({ navigation }: Props) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const styles = useMemo(() => createStyles(appearance), [appearance]);
  const machines = useMachinesStore((state) => state.machines);
  // The list reaches under the iPhone Duo's side bar, its content keeps clear of it.
  const edges = useScrollToBarEdges(styles.content);
  const inventoriesByMachineId = useInventoryStore((state) => state.inventoriesByMachineId);
  const cardErrors = useMemo(
    () => machines.flatMap((machine) => inventoriesByMachineId[machine.id]?.lastError ?? []),
    [inventoriesByMachineId, machines],
  );
  const maskCardError = useWasmMaskedTexts(cardErrors);
  // A computer without a name is titled `user@host`: masked in Broadcast mode (names stay readable).
  const maskTitle = useWasmMaskedTexts(machines.map(machineCardTitle));

  const connectedIds = machines
    .filter((machine) => machineCardStatus(machine, inventoriesByMachineId[machine.id]) === 'connected')
    .map((machine) => machine.id);
  const linesOfUse = useComputerUseLines(connectedIds, useIsFocused());

  const appUpdates = useAppUpdateStore((state) => state.byMachineId);
  const removalAsksComputer = useRemovalAsksComputer();

  const [overlay, setOverlay] = useState<Overlay>(NONE);

  // A line on the entry kept when older entries for its computer were hidden or merged: shown while
  // the list is open, gone once the user leaves it (machines/duplicateNotice.ts).
  const duplicateNotices = useDuplicateNoticeStore((state) => state.notices);
  useFocusEffect(
    useCallback(() => {
      void hydrateDuplicateNotices();
      return () => {
        const shown = useMachinesStore
          .getState()
          .machines.map((machine) => machine.id)
          .filter((id) => id in useDuplicateNoticeStore.getState().notices);
        void clearDuplicateNotices(shown);
      };
    }, []),
  );

  // Every computer the phone reaches is read again when the list opens, if its answer is old.
  useFocusEffect(
    useCallback(() => {
      const inventories = useInventoryStore.getState().inventoriesByMachineId;
      for (const machine of useMachinesStore.getState().machines) {
        if (machineCardStatus(machine, inventories[machine.id]) === 'connected') {
          refreshAppUpdate(machine, { ifOlderThanMs: APP_UPDATE_FRESH_MS });
        }
      }
    }, []),
  );

  const editMachine = useCallback(
    (machine: MachineRecord): void => navigation.navigate('MachineForm', { machineId: machine.id }),
    [navigation],
  );

  const openRemoteScreen = useCallback(
    (machine: MachineRecord): void => navigation.navigate('RemoteScreen', { machineId: machine.id }),
    [navigation],
  );

  const isFocused = useIsFocused();
  const connectedMachines = useMemo(
    () =>
      machines.filter(
        (machine) =>
          !isDemoMachine(machine) &&
          machineCardStatus(machine, inventoriesByMachineId[machine.id]) === 'connected',
      ),
    [machines, inventoriesByMachineId],
  );
  const { entriesByMachineId } = useMachinesScreenEntries(connectedMachines, { live: isFocused });

  const deleteMachine = useCallback(async (machine: MachineRecord): Promise<void> => {
    setOverlay(NONE);
    await removeComputerFromPhone(machine.id);
  }, []);

  const now = new Date();
  const hasRealComputer = machines.some((machine) => !isDemoMachine(machine));

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView style={edges.scroll} contentContainerStyle={[styles.content, edges.content]}>
        {machines.length > 0 ? (
          <View style={styles.cards}>
            {machines.map((machine) => {
              const inventory = inventoriesByMachineId[machine.id];
              const status = machineCardStatus(machine, inventory);
              const appUpdate = appUpdates[machine.id];
              // A chosen name stays readable (`ComputerNameText` on the card); `user@host` is masked.
              const title = machine.name.length > 0 ? machine.name : maskTitle(machineCardTitle(machine));
              const view = appUpdate === undefined ? null : appUpdateView(appUpdate, title);
              const line = view === null ? null : appUpdateCardLine(view);
              const duplicate = duplicateNotices[machine.id];
              const screenEntry = status === 'connected' ? entriesByMachineId[machine.id] : undefined;
              const screenActionKind = resolveDevicesCardScreenActionKind(screenEntry);
              let screenAction: MachineCardScreenAction | null = null;
              if (screenActionKind === 'open' || screenActionKind === 'open_locked') {
                screenAction = {
                  label: RemoteScreenCopy.openScreen,
                  primary: true,
                  hint:
                    screenActionKind === 'open_locked'
                      ? `${RemoteScreenCopy.snapshot.lockedTitle}. ${RemoteScreenCopy.snapshot.lockedBody}`
                      : null,
                  onPress: () => openRemoteScreen(machine),
                };
              } else if (screenActionKind === 'setup') {
                screenAction = {
                  label: RemoteScreenCopy.setUpScreen,
                  primary: false,
                  onPress: () => editMachine(machine),
                };
              }
              return (
                <MachineCard
                  key={machine.id}
                  machineId={machine.id}
                  title={title}
                  detail={machineCardDetail(machine, status, inventory, now, broadcastMode, maskCardError)}
                  status={status}
                  use={status === 'connected' ? (linesOfUse[machine.id] ?? null) : null}
                  update={
                    view !== null && line !== null
                      ? { line, view, onUpdate: () => runAppUpdateOp(machine, 'install') }
                      : null
                  }
                  note={
                    duplicate === undefined ? null : MachinesCopy.duplicate[duplicate.kind](duplicate.ids.length, title)
                  }
                  screenAction={screenAction}
                  onPress={() => editMachine(machine)}
                  onRemove={() => setOverlay({ kind: 'remove', machine })}
                />
              );
            })}
          </View>
        ) : null}

        <Text style={[styles.sectionLabel, machines.length > 0 ? styles.sectionLabelSpaced : null]}>
          {MachinesCopy.add.sectionLabel}
        </Text>
        <View style={styles.cards}>
          <PathCard
            primary
            icon={<QrcodeGlyph size={18} color={appearance.accent} />}
            title={MachinesCopy.add.easyConnect.title}
            subtitle={MachinesCopy.add.easyConnect.subtitle}
            button={{
              label: MachinesCopy.add.easyConnect.button,
              icon: <CameraGlyph size={14} color={appearance.foreground} />,
              onPress: () => navigation.navigate('ScanCode'),
            }}
          />
          <PathCard
            icon={<ShieldGlyph size={18} color={appearance.accent} />}
            title={MachinesCopy.add.tailscale.title}
            subtitle={MachinesCopy.add.tailscale.subtitle}
            button={{
              label: MachinesCopy.add.tailscale.button,
              onPress: () => navigation.navigate('TailscaleForm'),
            }}
          />
          {hasRealComputer ? null : (
            <PathCard
              icon={<SparklesGlyph size={18} color={appearance.accent} />}
              title={DemoCopy.entryTitle}
              subtitle={DemoCopy.cardDetail}
              button={{
                label: DemoCopy.entryButton,
                onPress: () => {
                  useMachinesStore.getState().addDemoComputer();
                  navigation.navigate('Sessions');
                },
              }}
            />
          )}
        </View>
      </ScrollView>

      {overlay.kind === 'remove' ? (
        <ConfirmDialog
          visible
          title={MachinesCopy.remove.title(maskTitle(machineCardTitle(overlay.machine)))}
          body={MachinesCopy.remove.body(maskTitle(machineCardTitle(overlay.machine)), removalAsksComputer)}
          targetLine={maskTitle(machineCardTitle(overlay.machine))}
          confirmLabel={MachinesCopy.remove.confirm}
          destructive
          onConfirm={() => void deleteMachine(overlay.machine)}
          onCancel={() => setOverlay(NONE)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (appearance: Appearance) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: appearance.background,
    },
    content: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 24,
    },
    cards: {
      gap: 10,
    },
    sectionLabel: {
      color: appearance.muted,
      fontSize: 12,
      fontWeight: '600',
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      marginBottom: 10,
    },
    sectionLabelSpaced: {
      marginTop: 24,
    },
  });
