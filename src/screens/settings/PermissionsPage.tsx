/**
 * Settings › Permissions: how agents ask before acting on the computer picked at the top (settings/permissionLevel.ts
 * has the user's decision). Lowering the level is one tap; Skip permissions shows its notice, then Face ID or the
 * fingerprint.
 */

import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';

import { LevelChoices, SkipNoticeSheet } from '../../components/permissions/LevelChoices';
import { usePermissionLabels } from '../../components/permissions/usePermissionLabels';
import { PermissionsCopy } from '../../copy/permissions';
import type { RootStackParamList } from '../../navigation/types';
import { readAllowedFolders, type AllowedFoldersReading } from '../../settings/allowedFolders';
import {
  readPermissionLevel,
  savePermissionLevel,
  type LevelReading,
  type PermissionLevel,
} from '../../settings/permissionLevel';
import { AgentChangesSection } from './AgentChangesSection';
import { openAddComputer } from './openAddComputer';
import { usePermissionsComputer } from './permissionsComputer';
import { SettingsSection } from './SectionBoundary';
import {
  Caption,
  LinkRow,
  NoticeCard,
  PickerRow,
  RowCard,
  SectionHeader,
  SettingsScreenLayout,
} from './SettingsControls';

export default function PermissionsPage() {
  const selection = usePermissionsComputer();
  // A delayed read or an open Skip notice belongs only to the computer it started on.
  return <ComputerPermissions key={selection.machine?.id} {...selection} />;
}

function ComputerPermissions({ machine, machines, pick: setPickedId }: ReturnType<typeof usePermissionsComputer>) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const label = usePermissionLabels();
  const [reading, setReading] = useState<LevelReading | null>(null);
  const [folders, setFolders] = useState<AllowedFoldersReading | null>(null);
  const [saving, setSaving] = useState(false);
  // The level whose save failed, and why: its error card sits inside that level's choice.
  const [error, setError] = useState<{ level: PermissionLevel; message: string } | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);

  const read = useCallback(async () => {
    if (machine === null) return;
    setReading(await readPermissionLevel(machine));
  }, [machine]);

  useEffect(() => {
    setNoticeOpen(false);
    setReading(null);
    setFolders(null);
    setError(null);
    void read();
  }, [read]);

  // Read again on coming back from the Allowed folders page, so the row's count is the computer's.
  useFocusEffect(
    useCallback(() => {
      if (machine === null) return;
      let live = true;
      void readAllowedFolders(machine).then((next) => live && setFolders(next));
      return () => {
        live = false;
      };
    }, [machine]),
  );

  const values = reading?.kind === 'values' ? reading : null;
  const computer = machine ? label(machine, false, values?.serverId) : '';
  const save = useCallback(
    async (level: PermissionLevel) => {
      if (machine === null || !values) return;
      setSaving(true);
      setError(null);
      try {
        const refused = await savePermissionLevel(
          machine,
          level,
          `${PermissionsCopy.notice.reason} (${computer})`,
          values.serverId,
        );
        if (refused !== null) setError({ level, message: refused });
      } catch (thrown) {
        // Face ID or the fingerprint was cancelled or failed: nothing was sent.
        setError({ level, message: thrown instanceof Error ? thrown.message : String(thrown) });
      } finally {
        setSaving(false);
        setNoticeOpen(false);
        void read();
      }
    },
    [machine, read, computer, values],
  );

  if (machine === null)
    return (
      <SettingsScreenLayout>
        <NoticeCard
          icon="device-desktop"
          title="No computer yet"
          detail={PermissionsCopy.noComputers}
          action={{ label: 'Add a computer', onPress: openAddComputer }}
        />
      </SettingsScreenLayout>
    );

  const pick = (level: PermissionLevel) => {
    if (values === null || saving) return;
    if (level === values.level && !values.custom) return;
    if (level === 'skip-permissions' && values.level !== 'skip-permissions') {
      setNoticeOpen(true);
      return;
    }
    void save(level);
  };

  return (
    <SettingsScreenLayout>
      <SettingsSection name="settings:permissions:computer">
        <PickerRow
          label={PermissionsCopy.computerLabel}
          options={machines.map((entry) => ({
            value: entry.id,
            label: label(entry, true, entry.id === machine.id ? values?.serverId : undefined),
          }))}
          value={machine.id}
          onChange={setPickedId}
        />
      </SettingsSection>
      {/* The level choices are hidden after a read that failed: a failed save then says so here, beside that card. */}
      {error !== null && reading !== null && values === null ? (
        <NoticeCard tone="error" title={PermissionsCopy.failed} detail={error.message} />
      ) : null}
      {reading !== null && reading.kind !== 'values' ? (
        <NoticeCard
          tone={reading.kind === 'failed' ? 'error' : 'neutral'}
          title={reading.kind === 'failed' ? "Couldn't read the level" : 'Update Ghostex first'}
          detail={reading.message}
          action={reading.kind === 'failed' ? { label: 'Try again', onPress: () => void read() } : null}
        />
      ) : null}
      {reading === null || values !== null ? (
        <SettingsSection name="settings:permissions:level">
          <SectionHeader
            title={
              values?.custom === true
                ? `${PermissionsCopy.levelSection} · ${PermissionsCopy.custom}`
                : PermissionsCopy.levelSection
            }
          />
          <Caption>{PermissionsCopy.levelCaption(computer)}</Caption>
          <LevelChoices
            level={values?.custom === true ? null : (values?.level ?? null)}
            disabled={values === null || saving}
            onPick={pick}
            notice={
              error === null
                ? null
                : {
                    level: error.level,
                    node: <RowCard card={{ tone: 'error', title: PermissionsCopy.failed, detail: error.message }} />,
                  }
            }
          />
          {values?.custom === true ? <Caption>{PermissionsCopy.customNote(computer)}</Caption> : null}
          <Caption>{PermissionsCopy.footer}</Caption>
        </SettingsSection>
      ) : null}
      {/* Only while a hard limit it lifts still holds, on a computer that sends the list (settings/allowedFolders.ts). */}
      {folders?.kind === 'values' && folders.applies ? (
        <SettingsSection name="settings:permissions:allowed-folders">
          <LinkRow
            title={PermissionsCopy.allowedFolders.title}
            description={PermissionsCopy.allowedFolders.row(folders.folders.length)}
            onPress={() => navigation.navigate('SettingsPage', { page: 'allowedFolders' })}
          />
        </SettingsSection>
      ) : null}
      <AgentChangesSection machine={machine} />
      <SkipNoticeSheet
        computer={computer}
        visible={noticeOpen}
        busy={saving}
        onCancel={() => setNoticeOpen(false)}
        onConfirm={() => void save('skip-permissions')}
      />
    </SettingsScreenLayout>
  );
}
