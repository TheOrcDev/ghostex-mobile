import { NoticeCard } from './SettingsControls';
import { openAddComputer } from './openAddComputer';

/** What a computer's page, and the home's Computer list, show while no computer is connected. */
export function NoComputerCard({ detail }: { detail: string }) {
  return (
    <NoticeCard
      icon="device-desktop"
      title="No computer yet"
      detail={detail}
      action={{ label: 'Add a computer', onPress: openAddComputer }}
    />
  );
}
