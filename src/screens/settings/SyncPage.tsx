import { useMachinesStore } from '../../machines/store';
import {
  pickMainComputer,
  useGroupComputers,
  usePrimaryComputer,
  usePrimaryFollowedLabels,
} from '../../settingsSync/primary';
import { useSettingsSyncStore } from '../../settingsSync/settingsSync';
import { Caption, PickerRow, SectionHeader, SettingsScreenLayout, SettingToggle, ValueRow } from './SettingsControls';

function ago(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return 'Synced just now';
  if (minutes < 60) return `Synced ${minutes} min ago`;
  if (minutes < 1440) return `Synced ${Math.floor(minutes / 60)} h ago`;
  return `Synced ${Math.floor(minutes / 1440)} d ago`;
}

export default function SyncPage() {
  const machines = useMachinesStore((state) => state.machines);
  const { lastSyncAt, refused } = useSettingsSyncStore();
  const primary = usePrimaryComputer();
  const followed = usePrimaryFollowedLabels();
  const group = useGroupComputers();
  const computers = machines.filter(
    (machine) => lastSyncAt[machine.id] !== undefined || refused[machine.id] !== undefined,
  );
  return (
    <SettingsScreenLayout>
      <SettingToggle settingKey="settingsSyncThroughPhone" label="Carry settings between computers" />
      <Caption>
        Your computers keep Spaces and the settings picked in their Settings › Sync the same. This phone keeps a copy
        and passes changes on to each computer it connects to, so two computers that never connect to each other still
        match. Sign-ins and secrets never sync.
      </Caption>
      {group.length > 1 || primary !== null ? (
        <>
          <SectionHeader title="Main computer" />
          <PickerRow
            label="Main computer"
            value={primary?.serverId ?? null}
            options={group.map((computer) => ({ value: computer.serverId, label: computer.name }))}
            onChange={(serverId) => {
              const computer = group.find((entry) => entry.serverId === serverId);
              if (computer !== undefined) void pickMainComputer(computer);
            }}
          />
          <Caption>
            {primary === null
              ? 'Your GBots live and run on your main computer. Your computers and this phone use its settings.'
              : followed.length > 0
                ? `Your GBots live and run on ${primary.name}. This phone uses its ${followed.join(' and ')}.`
                : `Your GBots live and run on ${primary.name}. This phone uses its settings.`}
          </Caption>
        </>
      ) : null}
      {computers.length > 0 ? <SectionHeader title="Your computers" /> : null}
      {computers.map((machine) => (
        <ValueRow
          key={machine.id}
          label={machine.name}
          value={refused[machine.id] !== undefined ? 'Removed this phone from sync' : ago(lastSyncAt[machine.id] ?? 0)}
        />
      ))}
    </SettingsScreenLayout>
  );
}
