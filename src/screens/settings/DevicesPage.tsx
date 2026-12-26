/**
 * Settings › Devices: every computer with its live route and status, Auto-reconnect, Logs, and on iOS the crash reports
 * kept on the phone (CrashReportsPage.tsx). What a computer does with its memory and sleep is on its own page
 * (machine-form/ComputerPowerSection.tsx).
 *
 * CDXC:RemoteMachines 2026-12-24 DECISION: User (phone Settings page 2): "Call it Devices, the name on the computer and on the phone's own bottom bar", and of the second list of computers "Gone. The picture above it already shows the same computers, and Manage opens the same page."
 *
 * CDXC:RemoteMachines 2026-11-12 DECISION:
 * User (Q2732 note): the route is not shown on the Sessions screen while things work; "when it's connected he can see
 * details in settings -> connection" (Devices since 2026-12-24). Logs live here and in the ☰ menu (Q2737). The Tailscale
 * reminder toggle went with the amber notice it controlled (Q2740: a computer that can't connect shows its icon red
 * instead).
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useMemo, useState } from 'react';

import LogsSheet from '../../components/common/LogsSheet';
import { useConnectionEntries } from '../../components/sessions/useConnectionEntries';
import { ConnectionsCopy } from '../../copy';
import { CrashReportsSettingsCopy } from '../../copy/crashReports';
import { CRASH_REPORTS_IN_SETTINGS } from '../../feedback/crashReports';
import { tailscaleOnPhone } from '../../machines/easyConnectRoute';
import { usePermissionLabels } from '../../components/permissions/usePermissionLabels';
import { isMachineEnabled, useMachinesStore } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import { DeviceChecks, ForgetComputer } from './DeviceChecks';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { openAddComputer } from './openAddComputer';
import {
  LinkRow,
  NoticeCard,
  SectionHeader,
  SettingsGroup,
  SettingsScreenLayout,
  SettingToggle,
} from './SettingsControls';

export default function DevicesPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const label = usePermissionLabels();
  const saved = useMachinesStore((state) => state.machines);
  const machines = useMemo(() => saved.filter(isMachineEnabled), [saved]);
  const [tailscale, setTailscale] = useState<boolean | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  useEffect(() => {
    void tailscaleOnPhone().then(setTailscale);
  }, []);
  const entries = useConnectionEntries(machines, tailscale);

  return (
    <SettingsScreenLayout>
      <DeviceChecks
        entries={entries}
        openScreen={(machineId) => navigation.navigate('RemoteScreen', { machineId })}
        openComputer={(machineId) => navigation.navigate('MachineForm', { machineId })}
      />
      {saved.length === 0 ? (
        <NoticeCard
          icon="device-desktop"
          title={ConnectionsCopy.noComputers}
          detail={ConnectionsCopy.noComputersDetail}
          action={{ label: ConnectionsCopy.addComputer, onPress: openAddComputer }}
        />
      ) : null}
      {saved
        .filter((m) => !isMachineEnabled(m))
        .map((machine) => (
          <SettingsSearchAnchor key={machine.id} label={label(machine, false, undefined, true)}>
            <LinkRow
              title={label(machine, false, undefined, true)}
              description="Disabled on this phone · Manage connection"
              onPress={() => navigation.navigate('MachineForm', { machineId: machine.id })}
            />
            <ForgetComputer machine={machine} />
          </SettingsSearchAnchor>
        ))}
      <SectionHeader title="Options" />
      <SettingsGroup>
        <SettingToggle settingKey="autoReconnect" label="Auto-reconnect on disconnect" />
      </SettingsGroup>
      <SectionHeader title={ConnectionsCopy.troubleshooting} />
      <SettingsGroup>
        <LinkRow title={ConnectionsCopy.logs} onPress={() => setLogsOpen(true)} />
        {CRASH_REPORTS_IN_SETTINGS ? (
          <LinkRow
            title={CrashReportsSettingsCopy.title}
            onPress={() => navigation.navigate('SettingsPage', { page: 'crashReports' })}
          />
        ) : null}
      </SettingsGroup>
      {logsOpen ? <LogsSheet visible onClose={() => setLogsOpen(false)} /> : null}
    </SettingsScreenLayout>
  );
}
