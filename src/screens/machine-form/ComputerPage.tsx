/**
 * A computer's page (Machines > a computer, Sessions' Remote Settings): whether it is connected and how, its
 * Approvals, its power and memory switches, the devices that can reach it, then the More rows (name and Sessions tab, Ghostex updates, agents and
 * tools, Advanced, Connect to another computer) that each open a short page, and Remove at the bottom. Nothing on it is saved with a button.
 * CDXC:RemotePairing 2026-11-10 in src/copy/machines.ts (`ComputerPageCopy`) has the user's pick.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';

import { maskHost } from '../../broadcast/mask';
import { Masked } from '../../broadcast/Masked';
import { useWasmMaskedText } from '../../broadcast/wasmMask';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { AppSwitch } from '../../components/common/AppSwitch';
import { SwitchRow } from '../../components/common/SwitchRow';
import { useScrollToBarEdges } from '../../components/common/verticalBar/VerticalBarArea';
import { ChevronRightGlyph } from '../../components/onboarding/SetupIcons';
import { SetupButton, StatusDot } from '../../components/onboarding/SetupPrimitives';
import { ApprovalsCopy, RemoteScreenCopy, SshPairingCopy } from '../../copy';
import { ComputerPageRowsCopy } from '../../copy/computerPage';
import { ComputerPageCopy, EditMachineCopy } from '../../copy/machines';
import { MeshCopy, PhoneOnAllCopy } from '../../copy/mesh';
import DemoMachineForm from '../../demo/DemoMachineForm';
import { isDemoMachine } from '../../demo/identity';
import { useInventoryStore } from '../../inventory/store';
import {
  APP_UPDATE_FRESH_MS,
  appUpdateCardLine,
  appUpdateView,
  refreshAppUpdate,
  useAppUpdateStore,
} from '../../machines/appUpdate';
import { openComputerResourcesSheet, useHasComputerResources } from '../../machines/computerResources';
import { useComputerUse } from '../../machines/computerUse';
import { easyConnectRouteName, useEasyConnectPath } from '../../machines/easyConnectPath';
import { checkEasyConnectOn } from '../../machines/easyConnectDial';
import {
  easyConnectOnFor,
  knownEasyConnectOn,
  useEasyConnectFallback,
  useEasyConnectOn,
  useMachineRoutes,
} from '../../machines/easyConnectRoute';
import { dropLostAsk, checkGroup, useGroupComputers } from '../../machines/groupComputers';
import { refreshMachineTools, useMachineToolsStore } from '../../machines/machineTools';
import { agentCliRow, toolRow } from '../../machines/machineToolsView';
import { removeComputerFromPhone } from '../../machines/removeComputer';
import { signsInOverSsh, startSshPairing, useSshPairings } from '../../machines/sshPairing';
import {
  refreshComputerUpdates,
  updateAll,
  updateAllView,
  useComputerUpdatesStore,
  type UpdateAllView,
} from '../../machines/updateAll';
import {
  isMachineEnabled,
  isTailscaleSshMachine,
  sshRouteLabel,
  useMachinesStore,
  type MachineRecord,
} from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import { availabilityFromEntryStatus } from '../../remoteScreen/entryModel';
import { buildSetupChecklistRows, SetupStatusCard, setupStepsLeft } from '../../remoteScreen/SetupStatusCard';
import { useRemoteScreenEntry } from '../../remoteScreen/useRemoteScreenHealthAndEntry';
import { useRemovalAsksComputer } from '../../notifications/pushStore';
import {
  approvalMode,
  listApprovals,
  setNeverStop,
  setRequirePresence,
  usePlainApprovals,
} from '../../security/approvals';
import { readMesh, type MeshView } from '../../security/meshRequests';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { useAppearance } from '../../theme/useAppearance';
import { machineCardStatus, machineCardTitle } from '../machines-screen/machineCardModel';
import ComputerPowerSection from './ComputerPowerSection';
import { joinNames } from '../settings/agentsHub/parts';
import { EasyConnectFallbackSwitch } from './EasyConnectFallbackSwitch';
import PairedDevicesSection from './PairedDevicesSection';
import ServerLinksSection from './ServerLinksSection';
import { linkableComputers } from './LinkComputersSection';
import { FormSection } from './SectionBoundary';
import { useFormStyles } from './styles';

/** "Connected now": the computer answered within the last 3 minutes. */
const CONNECTED_NOW_WINDOW_MS = 3 * 60 * 1000;

type Navigation = NativeStackNavigationProp<RootStackParamList, 'MachineForm'>;

/** How often the page asks again whether Easy Connect is on there, while it isn't known to be. */
const EASY_CONNECT_RECHECK_MS = 15_000;

export default function ComputerPage({
  navigation,
  machineId,
  at,
}: {
  navigation: Navigation;
  machineId: string;
  /** Opened from a Settings search result: the part it scrolls to. */
  at?: 'power';
}) {
  const machine = useMachinesStore((state) => state.machines.find((entry) => entry.id === machineId) ?? null);
  /**
   * Set once the computer is gone. Navigation waits for the next commit because App.tsx swaps the navigator's
   * route set when the last computer is removed (Welcome replaces Sessions and Machines).
   */
  const [removed, setRemoved] = useState<'no' | 'someRemain' | 'noneRemain'>('no');
  useEffect(() => {
    if (removed === 'no') return;
    if (removed === 'noneRemain') {
      navigation.reset({ index: 0, routes: [{ name: 'Welcome' }] });
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.reset({ index: 0, routes: [{ name: 'Sessions' }] });
  }, [navigation, removed]);
  const noteRemoved = () => setRemoved(useMachinesStore.getState().machines.length === 0 ? 'noneRemain' : 'someRemain');

  if (removed !== 'no' || machine === null) return <SafeAreaView style={{ flex: 1 }} edges={['bottom']} />;
  if (isDemoMachine(machine)) return <DemoMachineForm onRemoved={noteRemoved} />;
  return <ComputerPageBody navigation={navigation} machine={machine} at={at} onRemoved={noteRemoved} />;
}

function ComputerPageBody({
  navigation,
  machine,
  at,
  onRemoved,
}: {
  navigation: Navigation;
  machine: MachineRecord;
  at: 'power' | undefined;
  onRemoved: () => void;
}) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const formStyles = useFormStyles();
  const edges = useScrollToBarEdges(formStyles.scroll);
  const copy = ComputerPageCopy;
  const scroll = useRef<ScrollViewInstance>(null);
  // The switches are read from the computer after the page opens: it scrolls once they are drawn, and only once.
  const landed = useRef(at === undefined);
  const showPower = (layout: { y: number; height: number }) => {
    if (landed.current || layout.height < 1) return;
    landed.current = true;
    scroll.current?.scrollTo({ y: Math.max(0, layout.y - 12), animated: false });
  };
  const isFocused = useIsFocused();
  const inventory = useInventoryStore((state) => state.inventoriesByMachineId[machine.id]);
  const status = machineCardStatus(machine, inventory);
  const easyConnect = machine.transport === 'tailcat';
  const reachable =
    isMachineEnabled(machine) &&
    inventory?.hasLoaded === true &&
    !inventory.fromCache &&
    inventory.lastError === null &&
    inventory.summary !== null;
  const screenEntry = useRemoteScreenEntry(machine, { enabled: reachable, live: isFocused && reachable });
  const screenAvailability =
    screenEntry.model.status !== null
      ? availabilityFromEntryStatus(screenEntry.model.status)
      : { enabled: false, missing: null, canSee: true };
  const remoteScreen = screenAvailability.enabled;
  const connectedNow =
    reachable &&
    machine.lastConnectedAt !== null &&
    Date.now() - new Date(machine.lastConnectedAt).getTime() < CONNECTED_NOW_WINDOW_MS;
  // A Tailscale computer that also has Easy Connect, and the route it is on now (`easyConnectRoute.ts`).
  const twoRoutes = !easyConnect && machine.easyConnectPairedAt !== undefined;
  const liveRoute = useMachineRoutes((state) => state.active[machine.id]);
  const viaEasyConnect = easyConnect || (twoRoutes && liveRoute === 'easyConnect');
  const easyConnectOffered = useSshPairings((state) => state.easyConnectOffered[machine.id] === true);
  // What the computer last said about its Easy Connect; unknown never reads as on (CDXC:RemotePairing
  // 2026-11-13 in easyConnectRoute.ts).
  const easyConnectOn = easyConnectOnFor(
    useEasyConnectOn((state) => state.on[machine.id]),
    machine.easyConnectPairedAt,
  );
  // The person's answer to Fall back to Easy Connect: a route they didn't choose is not used.
  const fallsBack = useEasyConnectFallback((state) => state.choices[machine.id] === 'yes');
  const path = useEasyConnectPath(machine.id, connectedNow && viaEasyConnect);
  const update = useAppUpdateStore((state) => state.byMachineId[machine.id]);
  const tools = useMachineToolsStore((state) => state.byMachineId[machine.id]);
  const together = updateAllView(useComputerUpdatesStore((state) => state.byMachineId[machine.id]));
  const uses = useComputerUse(reachable ? [machine.id] : [], isFocused);
  const use = reachable ? uses[machine.id] : undefined;
  const hasResources = useHasComputerResources(machine.id, reachable);
  const sshPairing = useSshPairings((state) => state.pairings[machine.id]);
  const plainApprovals = usePlainApprovals((state) => state.plain[machine.id] === true);
  const removalAsksComputer = useRemovalAsksComputer();
  const [removeOpen, setRemoveOpen] = useState(false);
  /**
   * CDXC:MachineCredentials 2026-11-27 WHY:
   * Security review finding 6: the page stayed usable while Remove waited on the computer, so a row
   * could open the form and Save while the computer was being removed. The page waits for Remove.
   */
  const [removing, setRemoving] = useState(false);
  const [waiting, setWaiting] = useState<number | null>(null);
  const [requirePresence, setRequirePresenceShown] = useState<boolean | null>(null);
  const [requirePresenceError, setRequirePresenceError] = useState<string | null>(null);
  // The computer's "Never stop for approvals" (null until read, and for a computer that doesn't know it).
  const [neverStop, setNeverStopShown] = useState<boolean | null>(null);
  const [neverStopError, setNeverStopError] = useState<string | null>(null);
  const [neverStopConfirm, setNeverStopConfirm] = useState(false);
  const [mesh, setMesh] = useState<MeshView | null>(null);
  const group = useGroupComputers((state) => state.views[machine.id]?.state);
  const name = machineCardTitle(machine);
  const linkable = useMachinesStore((state) => linkableComputers(state.machines, machine).length);

  useLayoutEffect(() => {
    // No Save left in the header by a section this route showed before.
    navigation.setOptions({ title: name, headerRight: undefined });
  }, [navigation, name]);

  // Its Ghostex version, agent CLIs and tools, for the rows below; and what waits for approval.
  useEffect(() => {
    if (!reachable) return;
    refreshAppUpdate(machine, { ifOlderThanMs: APP_UPDATE_FRESH_MS });
    void refreshMachineTools(machine, { ifOlderThanMs: APP_UPDATE_FRESH_MS });
    void refreshComputerUpdates(machine);
    let live = true;
    listApprovals(machine)
      .then((requests) => {
        if (live) setWaiting(requests.length);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // The record's identity does not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable, machine.id]);

  // A computer with an Easy Connect route, or one that offers Add Easy Connect: what was last known,
  // then whether Easy Connect is on there now.
  useEffect(() => {
    if (!twoRoutes && !easyConnectOffered) return;
    void knownEasyConnectOn(machine.id);
    if (!reachable) return;
    void checkEasyConnectOn(machine);
    // Asked again while the page stays open and Easy Connect isn't known to be on, so turning it on
    // at the computer shows here without leaving the page.
    if (easyConnectOn === true) return;
    const timer = setInterval(() => void checkEasyConnectOn(machine), EASY_CONNECT_RECHECK_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable, twoRoutes, easyConnectOffered, easyConnectOn, machine.id, machine.easyConnectPairedAt]);

  // The computer's "Require Face ID to approve" switch, read when the page opens (null until read).
  useEffect(() => {
    if (!plainApprovals) return;
    let live = true;
    approvalMode(machine)
      .then((mode) => {
        if (live) setRequirePresenceShown(mode.requirePresence);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plainApprovals, machine.id]);
  // Its "Never stop for approvals" switch, read when the page opens; a computer from before the switch doesn't say,
  // and the row stays hidden there.
  useEffect(() => {
    if (!reachable) return;
    let live = true;
    approvalMode(machine)
      .then((mode) => {
        if (live) setNeverStopShown(mode.neverStop ?? null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable, machine.id]);
  // Its mesh, read each time the page shows. A computer in none, or whose Ghostex has no such page, has no row.
  useEffect(() => {
    if (!reachable || !isFocused) return;
    let live = true;
    void checkGroup(machine);
    readMesh(machine)
      .then((view) => dropLostAsk(machine, view))
      .then((view) => {
        if (live) setMesh(view);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reachable, isFocused, machine.id]);
  const changeNeverStop = (on: boolean) => {
    setNeverStopError(null);
    // Turning it on asks first (the dialog below); turning it off never does.
    if (on) {
      setNeverStopConfirm(true);
      return;
    }
    setNeverStopShown(false);
    setNeverStop(machine, false, copy.neverStop.reason).catch((error: unknown) => {
      setNeverStopShown(true);
      setNeverStopError(`${copy.neverStop.failed}: ${error instanceof Error ? error.message : String(error)}`);
    });
  };
  const confirmNeverStop = () => {
    setNeverStopConfirm(false);
    setNeverStop(machine, true, copy.neverStop.reason).then(
      () => setNeverStopShown(true),
      (error: unknown) =>
        setNeverStopError(`${copy.neverStop.failed}: ${error instanceof Error ? error.message : String(error)}`),
    );
  };
  const changeRequirePresence = (on: boolean) => {
    setRequirePresenceShown(on);
    setRequirePresenceError(null);
    setRequirePresence(machine, on).catch((error: unknown) => {
      setRequirePresenceShown(!on);
      setRequirePresenceError(
        `${ApprovalsCopy.requirePresenceFailed}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };

  const shownHost = broadcastMode ? maskHost(machine.host) : machine.host;
  const rawRouteLabel = path === null ? '' : easyConnectRouteName(path);
  const maskedRouteLabel = useWasmMaskedText(rawRouteLabel);
  const shownLastError = useWasmMaskedText(inventory?.lastError ?? '');
  const routeLabel = path === null ? null : maskedRouteLabel;
  const how = viaEasyConnect
    ? routeLabel === null
      ? copy.easyConnect
      : copy.easyConnectRoute(routeLabel)
    : isTailscaleSshMachine(machine)
      ? copy.tailscale(shownHost)
      : copy.ssh(shownHost);
  const dotColor =
    status === 'connected' ? appearance.connected : status === 'failed' ? appearance.danger : appearance.muted;

  const updateLine = (() => {
    if (update === undefined) return reachable ? copy.rows.updatesReading : copy.rows.updatesUnknown;
    const view = appUpdateView(update, name);
    // Updates ready names Ghostex while it can be updated there, so this row says only what runs now.
    const line =
      (together?.app === true ? view.versionText : null) ?? appUpdateCardLine(view) ?? copy.rows.updatesReading;
    return view.autoUpdate === true ? `${line} · ${copy.rows.updatesByItself}` : line;
  })();
  const toolUpdates =
    tools === undefined
      ? 0
      : [
          ...(tools.agents.data ?? []).map(agentCliRow),
          ...(tools.tools.data ?? []).map((tool) => toolRow(tool, name)),
        ].filter((row) => row.action?.operation === 'update').length;
  const showsApprovals = easyConnect || machine.deviceId !== undefined || plainApprovals;

  // The card names what is missing, so the Open screen row below it doesn't say it again.
  const showsScreenSetup =
    reachable &&
    screenEntry.model.status?.enabled === true &&
    setupStepsLeft(buildSetupChecklistRows(name, screenEntry.model)) > 0;

  const moreRows: { key: string; label: string; detail: string; onPress: () => void }[] = [
    ...(remoteScreen
      ? [
          {
            key: 'screen',
            label: copy.rows.screen,
            detail:
              screenAvailability.missing === null || showsScreenSetup
                ? screenEntry.model.status?.locked === true
                  ? `${RemoteScreenCopy.snapshot.lockedTitle}. ${RemoteScreenCopy.snapshot.lockedBody}`
                  : copy.rows.screenDetail
                : RemoteScreenCopy.permissionHint(name, screenAvailability.missing, screenAvailability.canSee),
            onPress: () => navigation.navigate('RemoteScreen', { machineId: machine.id }),
          },
        ]
      : []),
    {
      key: 'name',
      label: easyConnect ? copy.rows.name.easyConnect : copy.rows.name.tailscale,
      detail: `${name} · ${isMachineEnabled(machine) ? copy.rows.shown : copy.rows.hidden}`,
      onPress: () => navigation.navigate('MachineSection', { machineId: machine.id, section: 'name' }),
    },
    {
      key: 'updates',
      label: copy.rows.updates,
      detail: updateLine,
      onPress: () => navigation.navigate('MachineSection', { machineId: machine.id, section: 'updates' }),
    },
    {
      key: 'tools',
      label: copy.rows.tools,
      detail: together === null && toolUpdates > 0 ? copy.rows.toolsUpdates(toolUpdates) : copy.rows.toolsNone,
      onPress: () => navigation.navigate('MachineSection', { machineId: machine.id, section: 'tools' }),
    },
    ...(hasResources && reachable
      ? [
          {
            key: 'resources',
            label: ComputerPageRowsCopy.resources,
            detail: ComputerPageRowsCopy.resourcesDetail,
            onPress: () => openComputerResourcesSheet(machine.id, name),
          },
        ]
      : []),
    {
      key: 'advanced',
      label: copy.rows.advanced,
      detail: easyConnect ? copy.rows.advancedEasyConnect : copy.rows.advancedTailscale,
      onPress: () => navigation.navigate('MachineSection', { machineId: machine.id, section: 'advanced' }),
    },
    ...(group === 'unpaired'
      ? [
          {
            key: 'mesh',
            label: MeshCopy.title,
            detail: PhoneOnAllCopy.onlyThis(name),
            onPress: () => navigation.navigate('Mesh', { machineId: machine.id }),
          },
        ]
      : []),
    ...(group !== 'unpaired' && mesh !== null && mesh.meshVersion !== null
      ? [
          {
            key: 'mesh',
            label: MeshCopy.title,
            detail:
              mesh.request?.status === 'waiting' ? MeshCopy.rowWaiting : MeshCopy.rowComputers(mesh.computers.length),
            onPress: () => navigation.navigate('Mesh', { machineId: machine.id }),
          },
        ]
      : []),
    // CDXC:RemotePairing 2026-12-01 in LinkComputersSection.tsx: the list is a page of its own, this row last.
    ...(linkable > 0
      ? [
          {
            key: 'linkComputers',
            label: copy.rows.linkComputers,
            detail: copy.rows.linkComputersCount(linkable),
            onPress: () => navigation.navigate('LinkComputers', { machineId: machine.id }),
          },
        ]
      : []),
  ];

  return (
    <SafeAreaView style={formStyles.page} edges={['bottom']}>
      <ScrollView ref={scroll} style={edges.scroll} contentContainerStyle={[formStyles.scroll, edges.content]}>
        {inventory?.lastError !== undefined && inventory.lastError !== null ? (
          <View style={formStyles.errorCallout}>
            <Text style={formStyles.errorCalloutText}>
              {EditMachineCopy.errorPrefix(name)}
              {shownLastError}{' '}
              <Text style={formStyles.link} onPress={() => navigation.navigate('CantReach', { machineId: machine.id })}>
                {EditMachineCopy.whatCanICheck}
              </Text>
            </Text>
          </View>
        ) : null}

        <View style={formStyles.rowsCard}>
          <View style={[formStyles.row, formStyles.rowFirst]}>
            <View style={formStyles.rowMain}>
              <View style={styles.statusLine}>
                <StatusDot color={dotColor} />
                <Text style={formStyles.rowLabel}>{copy.status[status]}</Text>
              </View>
              <Text style={formStyles.rowDetail}>{how}</Text>
              {use !== undefined ? (
                <Text style={formStyles.rowDetail}>
                  <Masked text={use.line} />
                </Text>
              ) : null}
            </View>
          </View>
          {use !== undefined && use.facts.length > 0 ? (
            <View style={formStyles.row}>
              <View style={styles.readings}>
                {use.facts.map((fact) => (
                  <View key={fact.label} style={styles.reading}>
                    <Text style={formStyles.rowDetail}>{fact.label}</Text>
                    <Text style={[formStyles.rowDetail, styles.readingValue, { color: appearance.foreground }]}>
                      <Masked text={fact.value} />
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </View>

        {showsScreenSetup ? (
          <SetupStatusCard computerName={name} model={screenEntry.model} />
        ) : null}

        {twoRoutes ? (
          <>
            <Text style={formStyles.sectionLabel}>{copy.routes.label}</Text>
            <View style={formStyles.rowsCard}>
              <View style={[formStyles.row, formStyles.rowFirst]}>
                <View style={formStyles.rowMain}>
                  <View style={styles.statusLine}>
                    <StatusDot
                      color={connectedNow && liveRoute === 'tailscale' ? appearance.connected : appearance.muted}
                    />
                    <Text style={formStyles.rowLabel}>{sshRouteLabel(machine)}</Text>
                  </View>
                  <Text style={formStyles.rowDetail}>
                    {copy.routes.tailscaleDetail(shownHost, connectedNow && liveRoute === 'tailscale')}
                  </Text>
                </View>
              </View>
              <View style={formStyles.row}>
                <View style={formStyles.rowMain}>
                  <View style={styles.statusLine}>
                    <StatusDot
                      color={connectedNow && liveRoute === 'easyConnect' ? appearance.connected : appearance.muted}
                    />
                    <Text style={formStyles.rowLabel}>{copy.routes.easyConnect}</Text>
                  </View>
                  <Text style={formStyles.rowDetail}>
                    {connectedNow && liveRoute === 'easyConnect'
                      ? copy.routes.easyConnectDetail(true)
                      : !fallsBack
                        ? copy.routes.easyConnectNotUsed
                        : easyConnectOn === true
                          ? copy.routes.easyConnectDetail(false)
                          : easyConnectOn === false
                            ? copy.routes.easyConnectOff(name)
                            : copy.routes.easyConnectUnknown}
                  </Text>
                </View>
              </View>
            </View>
          </>
        ) : null}

        {/* Fall back to Easy Connect: the person's choice, asked once when the phone first connected
            (CDXC:RemotePairing 2026-11-13 in machines/easyConnectRoute.ts); it hides itself where it can't apply. */}
        <EasyConnectFallbackSwitch
          machine={machine}
          name={name}
          containerStyle={formStyles.rowsCard}
          style={[formStyles.row, formStyles.rowFirst]}
        />

        {/* CDXC:RemotePairing 2026-11-09: where a hidden pairing card comes back. Shown while this phone isn't
            approved on this computer (it signs in over SSH and has no device id there); Show brings the card back
            and asks again when the last request lapsed. */}
        {signsInOverSsh(machine) && machine.deviceId === undefined && sshPairing !== undefined ? (
          <View style={formStyles.rowsCard}>
            <View style={[formStyles.row, formStyles.rowFirst]}>
              <View style={formStyles.rowMain}>
                <Text style={formStyles.rowLabel}>{SshPairingCopy.rowLabel}</Text>
                <Text style={formStyles.rowDetail}>{SshPairingCopy.rowDetail(sshPairing.computer)}</Text>
              </View>
              <SetupButton
                small
                label={SshPairingCopy.rowShow}
                onPress={() => void startSshPairing(machine, { auto: false })}
              />
            </View>
          </View>
        ) : null}

        {/* GitHub #495: requests on this computer that only its owner may allow (CDXC:Security 2026-11-10 in
            `security/approvals.ts` for who sees the switch). */}
        {showsApprovals ? (
          <View style={formStyles.rowsCard}>
            <PageRow
              first
              label={copy.approvals}
              detail={
                waiting === null
                  ? copy.approvalsUnknown(name)
                  : waiting === 0
                    ? copy.approvalsNone
                    : copy.approvalsWaiting(waiting)
              }
              onPress={() => navigation.navigate('Approvals', { machineId: machine.id })}
            />
            {plainApprovals && requirePresence !== null ? (
              <SwitchRow
                value={requirePresence}
                onValueChange={changeRequirePresence}
                label={ApprovalsCopy.requirePresence(Platform.OS === 'ios')}
                style={formStyles.row}
              >
                <View style={formStyles.rowMain}>
                  <Text style={formStyles.rowLabel}>{ApprovalsCopy.requirePresence(Platform.OS === 'ios')}</Text>
                  <Text style={formStyles.rowDetail}>
                    {requirePresenceError !== null ? (
                      <Masked text={requirePresenceError} />
                    ) : (
                      copy.requirePresenceDetail(Platform.OS === 'ios', name)
                    )}
                  </Text>
                </View>
                <AppSwitch value={requirePresence} onValueChange={changeRequirePresence} />
              </SwitchRow>
            ) : null}
          </View>
        ) : null}

        {/* CDXC:NativeApprovals 2026-12-05 SEE-ALSO: packages/settings-catalog/src/never_stop.rs in the Ghostex repo
            (the user's decision): the same switch as the computer's Settings > Agents > Defaults. */}
        {neverStop !== null ? (
          <>
            <Text style={formStyles.sectionLabel}>{copy.agentsLabel}</Text>
            <View style={formStyles.rowsCard}>
              <SwitchRow
                value={neverStop}
                onValueChange={changeNeverStop}
                label={copy.neverStop.label}
                style={[formStyles.row, formStyles.rowFirst]}
              >
                <View style={formStyles.rowMain}>
                  <Text style={formStyles.rowLabel}>{copy.neverStop.label}</Text>
                  <Text style={formStyles.rowDetail}>
                    {neverStopError !== null ? <Masked text={neverStopError} /> : copy.neverStop.detail}
                  </Text>
                </View>
                <AppSwitch value={neverStop} onValueChange={changeNeverStop} />
              </SwitchRow>
            </View>
          </>
        ) : null}

        <View style={{ gap: formStyles.scroll.gap }} onLayout={(event) => showPower(event.nativeEvent.layout)}>
          <FormSection name="machine-form:power">
            <ComputerPowerSection machine={machine} reachable={reachable} />
          </FormSection>
        </View>

        {easyConnect ? (
          <FormSection name="machine-form:paired-devices">
            <PairedDevicesSection machine={machine} reachable={reachable} />
          </FormSection>
        ) : null}

        <FormSection name="machine-form:server-links">
          <ServerLinksSection machine={machine} reachable={reachable} />
        </FormSection>

        <Text style={formStyles.sectionLabel}>{copy.moreLabel}</Text>
        <View style={formStyles.rowsCard}>
          {together !== null ? (
            <UpdateAllRow
              view={together}
              disabled={removing || !reachable}
              onUpdate={(ids) => void updateAll(machine, ids)}
            />
          ) : null}
          {moreRows.map((row, index) => (
            <PageRow
              key={row.key}
              first={index === 0 && together === null}
              label={row.label}
              detail={row.detail}
              onPress={removing ? () => undefined : row.onPress}
            />
          ))}
        </View>

        <View style={formStyles.divider} />
        <Pressable
          accessibilityRole="button"
          style={styles.removeButton}
          onPress={() => {
            if (!removing) setRemoveOpen(true);
          }}
        >
          <Text style={[styles.removeLabel, formStyles.danger]}>{EditMachineCopy.remove.button(name)}</Text>
        </Pressable>
      </ScrollView>

      <ConfirmDialog
        visible={removeOpen}
        title={EditMachineCopy.remove.title(name)}
        body={EditMachineCopy.remove.body(name, removalAsksComputer)}
        confirmLabel={EditMachineCopy.remove.confirm}
        destructive
        onConfirm={() => {
          setRemoveOpen(false);
          if (removing) return;
          setRemoving(true);
          void removeComputerFromPhone(machine.id).then(onRemoved, () => setRemoving(false));
        }}
        onCancel={() => setRemoveOpen(false)}
      />
      <ConfirmDialog
        visible={neverStopConfirm}
        title={copy.neverStop.title}
        body={copy.neverStop.body}
        confirmLabel={copy.neverStop.confirm}
        destructive
        onConfirm={confirmNeverStop}
        onCancel={() => setNeverStopConfirm(false)}
      />
    </SafeAreaView>
  );
}

/** What can be updated on the computer, by name, with the one button for all of it; then how that went. */
function UpdateAllRow({
  view,
  disabled,
  onUpdate,
}: {
  view: UpdateAllView;
  disabled: boolean;
  onUpdate: (ids: string[]) => void;
}) {
  const formStyles = useFormStyles();
  const copy = ComputerPageRowsCopy;
  const failed = view.kind === 'ended' && view.notUpdated.length > 0;
  let title: string;
  let detail: string;
  if (view.kind === 'ended') {
    // CDXC:Updates 2026-12-24 DECISION: User picked 'A clearer "didn't update" line': what went wrong comes first, in one sentence with its name, and the button says Try again.
    title = failed ? copy.notUpdated(joinNames(view.notUpdated)) : copy.updated;
    detail = !failed
      ? view.updated.join(', ')
      : view.updated.length > 0
        ? copy.upToDate(joinNames(view.updated), view.updated.length)
        : '';
  } else {
    title = view.kind === 'running' ? copy.updating : copy.updatesReady;
    detail = view.names.join(', ');
  }
  return (
    <View style={[formStyles.row, formStyles.rowFirst]}>
      <View style={formStyles.rowMain}>
        <Text style={formStyles.rowLabel}>
          <Masked text={title} />
        </Text>
        {detail.length > 0 ? (
          <Text style={formStyles.rowDetail}>
            <Masked text={detail} />
          </Text>
        ) : null}
        {view.kind === 'ready' && view.notStarted ? (
          <Text style={[formStyles.rowDetail, formStyles.danger]}>{copy.notStarted}</Text>
        ) : null}
      </View>
      {view.kind === 'running' || view.ids.length > 0 ? (
        <SetupButton
          small
          label={failed ? copy.tryAgain : copy.updateAll}
          busy={view.kind === 'running'}
          disabled={disabled}
          onPress={() => {
            if (view.kind !== 'running') onUpdate(view.ids);
          }}
        />
      ) : null}
    </View>
  );
}

/** A row that opens a page: label, one line of state, and a chevron. */
function PageRow({
  label,
  detail,
  first = false,
  onPress,
}: {
  label: string;
  detail: string;
  first?: boolean;
  onPress: () => void;
}) {
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const formStyles = useFormStyles();
  const pressedStyle = useMemo(() => ({ backgroundColor: appearance.cardActive }), [appearance]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [formStyles.row, first ? formStyles.rowFirst : null, pressed ? pressedStyle : null]}
    >
      <View style={formStyles.rowMain}>
        <Text style={formStyles.rowLabel}>{label}</Text>
        <Text style={formStyles.rowDetail} numberOfLines={2}>
          <Masked text={detail} />
        </Text>
      </View>
      <ChevronRightGlyph size={16} color={appearance.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  readings: {
    flex: 1,
    gap: 4,
  },
  reading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
  },
  readingValue: {
    flexShrink: 1,
    textAlign: 'right',
  },
  removeButton: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  removeLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
});
