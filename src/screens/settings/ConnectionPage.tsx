/**
 * Settings › Connection: every computer with its live route and status, Auto-reconnect, the memory guard
 * (MemoryGuardRows.tsx), Logs, and on iOS the crash reports kept on the phone (CrashReportsPage.tsx).
 *
 * CDXC:RemoteMachines 2026-11-12 DECISION:
 * User (Q2732 note): the route is not shown on the Sessions screen while things work; "when it's connected he can see
 * details in settings -> connection". Logs live here and in the ☰ menu (Q2737). The Tailscale reminder toggle went
 * with the amber notice it controlled (Q2740: a computer that can't connect shows its icon red instead).
 */

import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import LogsSheet from '../../components/common/LogsSheet';
import { linkStatusColor, LinkIcon } from '../../components/sessions/ConnectionsSheet';
import { useConnectionEntries } from '../../components/sessions/useConnectionEntries';
import { ConnectionsCopy } from '../../copy';
import { CrashReportsSettingsCopy } from '../../copy/crashReports';
import { CRASH_REPORTS_IN_SETTINGS } from '../../feedback/crashReports';
import { tailscaleOnPhone } from '../../machines/easyConnectRoute';
import { usePermissionLabels } from '../../components/permissions/usePermissionLabels';
import { isMachineEnabled, useMachinesStore } from '../../machines/store';
import type { RootStackParamList } from '../../navigation/types';
import { maskScreenText, useKnownMaskValues } from '../../broadcast/mask';
import { useBroadcastMode } from '../../settingsSync/broadcastMode';
import { useAppearance } from '../../theme/useAppearance';
import { DeviceChecks, ForgetComputer } from './DeviceChecks';
import { MemoryGuardRows } from './MemoryGuardRows';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';
import { openAddComputer } from './openAddComputer';
import {
  Caption,
  LinkRow,
  NoticeCard,
  SectionHeader,
  SettingsScreenLayout,
  SettingToggle,
  useSettingsStyles,
} from './SettingsControls';

export default function ConnectionPage() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const appearance = useAppearance();
  const broadcastMode = useBroadcastMode();
  const knownMaskValues = useKnownMaskValues();
  const styles = useSettingsStyles();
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
      <SectionHeader title={ConnectionsCopy.computers} />
      {saved.length === 0 ? (
        <NoticeCard
          icon="device-desktop"
          title={ConnectionsCopy.noComputers}
          detail={ConnectionsCopy.noComputersDetail}
          action={{ label: ConnectionsCopy.addComputer, onPress: openAddComputer }}
        />
      ) : null}
      {entries.map((entry) => {
        const color = linkStatusColor(entry.status, appearance);
        const shownRoute = broadcastMode ? maskScreenText(entry.route, knownMaskValues) : entry.route;
        const detail =
          entry.status === 'failed' && entry.tailscaleOff
            ? `${ConnectionsCopy.status.failed} · ${ConnectionsCopy.tailscaleOff}`
            : entry.status === 'connected'
              ? shownRoute
              : `${ConnectionsCopy.status[entry.status]} · ${shownRoute}`;
        return (
          <SettingsSearchAnchor key={entry.machine.id} label={entry.name}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${entry.name}, ${ConnectionsCopy.status[entry.status]}, ${shownRoute}`}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => navigation.navigate('MachineForm', { machineId: entry.machine.id })}
            >
              <View style={{ marginRight: 10 }}>
                <LinkIcon entry={entry} size={18} color={color} />
              </View>
              <View style={styles.linkText}>
                <Text numberOfLines={1} style={styles.linkTitle}>
                  {entry.name}
                </Text>
                <Text numberOfLines={2} style={styles.linkDescription}>
                  {detail}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          </SettingsSearchAnchor>
        );
      })}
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
      <SettingToggle settingKey="autoReconnect" label="Auto-reconnect on disconnect" />
      <Caption>Reconnects when the connection to your computer drops, and reopens interrupted agent terminals.</Caption>
      <MemoryGuardRows />
      <SectionHeader title={ConnectionsCopy.troubleshooting} />
      <LinkRow
        title={ConnectionsCopy.logs}
        description="Recent connection and status events on this phone. Copy them, or send them to the developer."
        onPress={() => setLogsOpen(true)}
      />
      {CRASH_REPORTS_IN_SETTINGS ? (
        <LinkRow
          title={CrashReportsSettingsCopy.title}
          description={CrashReportsSettingsCopy.rowDescription}
          onPress={() => navigation.navigate('SettingsPage', { page: 'crashReports' })}
        />
      ) : null}
      {logsOpen ? <LogsSheet visible onClose={() => setLogsOpen(false)} /> : null}
    </SettingsScreenLayout>
  );
}
