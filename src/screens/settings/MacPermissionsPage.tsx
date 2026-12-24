/**
 * Settings › macOS Permissions: what macOS lets Ghostex do on the Mac picked at the top. Only to look at: macOS takes
 * a permission at the Mac itself (settings/macPermissions.ts has the user's decision).
 */

import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { usePermissionLabels } from '../../components/permissions/usePermissionLabels';
import { MacPermissionsCopy } from '../../copy/macPermissions';
import { MAC_PERMISSION_GROUPS, macPermissionGroup, macPermissionWord } from '../../settings/macPermissionRows';
import {
  noteMacPermissionsReading,
  readMacPermissions,
  useMacPermissionsComputer,
  type MacPermissionRow,
  type MacPermissionsReading,
} from '../../settings/macPermissions';
import { SetupPalette } from '../../theme/palette';
import { useAppearance } from '../../theme/useAppearance';
import { openAddComputer } from './openAddComputer';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  NoticeCard,
  PickerRow,
  SectionHeader,
  SettingsScreenLayout,
  useRowStyle,
  useSettingsStyles,
} from './SettingsControls';
import { SettingsSearchAnchor } from './search/SettingsSearchAnchor';

/** Someone may be allowing them at the Mac while this page is open. */
const READ_EVERY_MS = 5_000;

export default function MacPermissionsPage() {
  const selection = useMacPermissionsComputer();
  // A read that was still on its way belongs only to the Mac it was for.
  return <MacPermissions key={selection.machine?.id} {...selection} />;
}

function MacPermissions({ machine, machines, pick }: ReturnType<typeof useMacPermissionsComputer>) {
  const label = usePermissionLabels();
  const [reading, setReading] = useState<MacPermissionsReading | null>(null);
  const [round, setRound] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (machine === null) return;
      let live = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const read = async () => {
        clearTimeout(timer);
        const next = await readMacPermissions(machine);
        if (!live) return;
        noteMacPermissionsReading(machine.id, next);
        // One missed read keeps the list that is showing.
        setReading((shown) => (next.kind === 'failed' && shown?.kind === 'rows' ? shown : next));
        if (AppState.currentState === 'active') timer = setTimeout(() => void read(), READ_EVERY_MS);
      };
      void read();
      const back = AppState.addEventListener('change', (state) => {
        if (state === 'active') void read();
      });
      return () => {
        live = false;
        clearTimeout(timer);
        back.remove();
      };
      // `round` reads again at once (Try again).
    }, [machine, round]),
  );

  if (machine === null) {
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title={MacPermissionsCopy.noMac.title}
          detail={MacPermissionsCopy.noMac.detail}
          action={{ label: 'Add a computer', onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );
  }
  const name = label(machine);
  const rows = reading?.kind === 'rows' ? reading.rows : [];
  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:macPermissions:computer">
        <PickerRow
          label={MacPermissionsCopy.computerLabel}
          options={machines.map((entry) => ({ value: entry.id, label: label(entry, true) }))}
          value={machine.id}
          onChange={pick}
        />
      </SettingsSection>
      {reading?.kind === 'failed' ? (
        <NoticeCard
          tone="error"
          title={MacPermissionsCopy.failed}
          detail={reading.message}
          action={{ label: MacPermissionsCopy.retry, onPress: () => setRound((count) => count + 1) }}
        />
      ) : null}
      {reading?.kind === 'notRead' || reading?.kind === 'none' ? (
        <NoticeCard title={MacPermissionsCopy.notRead.title} detail={MacPermissionsCopy.notRead.detail(name)} />
      ) : null}
      <SettingsSection name="settings:macPermissions:list">
        {MAC_PERMISSION_GROUPS.map((group) => {
          const shown = rows.filter((row) => macPermissionGroup(row.id) === group);
          if (shown.length === 0) return null;
          return (
            <View key={group} style={styles.group}>
              <SectionHeader title={MacPermissionsCopy.groups[group]} />
              {shown.map((row) => (
                <PermissionRow key={row.id} row={row} />
              ))}
            </View>
          );
        })}
        {rows.length > 0 ? <Caption>{MacPermissionsCopy.allowThere(name)}</Caption> : null}
      </SettingsSection>
    </SettingsScreenLayout>
  );
}

function PermissionRow({ row }: { row: MacPermissionRow }) {
  const settings = useSettingsStyles();
  const frame = useRowStyle();
  const appearance = useAppearance();
  const { title, detail } = MacPermissionsCopy.rows[row.id];
  const word = macPermissionWord(row);
  const state = MacPermissionsCopy.states[word];
  const dot =
    word === 'allowed'
      ? SetupPalette.OK
      : word === 'optional' || word === 'unknown'
        ? appearance.mutedGlyph
        : SetupPalette.WARN;
  return (
    <SettingsSearchAnchor label={title}>
      <View style={frame} accessible accessibilityLabel={`${title}: ${state}. ${detail}`}>
        <View style={settings.linkText}>
          <Text style={settings.linkTitle}>{title}</Text>
          <Text style={settings.linkDescription}>{detail}</Text>
        </View>
        <View style={[styles.dot, { backgroundColor: dot }]} />
        <Text style={settings.value}>{state}</Text>
      </View>
    </SettingsSearchAnchor>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
