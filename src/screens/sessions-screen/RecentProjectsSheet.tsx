import { useEffect, useState } from 'react';

import { chatMachineLink } from '../../chat/rust/machine-link';
import ActionSheet, { type ActionSheetItem } from '../../components/common/ActionSheet';
import { recentProjectsWithoutGbots } from '../../contract/gbotsFilter';
import type { GhostexMobileSummary, GhostexRecentProject } from '../../contract/mobileSummary';
import { isObject } from '../../contract/mobileSummary/json';
import { parseRecentProjects } from '../../contract/mobileSummary/parseSummary';
import type { MachineRecord } from '../../machines/store';
import { plural } from '../../plural';

type Props = {
  machine: MachineRecord;
  summary: GhostexMobileSummary | null;
  restore: (machine: MachineRecord, projectId: string, title: string) => Promise<void>;
  onClose: () => void;
};

// Keep the full list local to this sheet. A stream patch must never inherit rows from a separate read.
export default function RecentProjectsSheet({ machine, summary, restore, onClose }: Props) {
  const [history, setHistory] = useState<GhostexRecentProject[] | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const more = summary?.moreRecentProjects === true;
  useEffect(() => {
    setHistory(null);
    if (!more) return;
    let closed = false;
    async function load() {
      try {
        const answer = await chatMachineLink(machine).rpc('listRecentProjects', {}, 30_000);
        if (closed) return;
        if (answer.error !== null || !isObject(answer.result) || !Array.isArray(answer.result.recentProjects)) {
          setHistory('failed');
          return;
        }
        setHistory(parseRecentProjects(answer.result.recentProjects));
      } catch {
        if (!closed) setHistory('failed');
      }
    }
    void load();
    return () => { closed = true; };
  }, [machine, more, attempt]);

  const projects = recentProjectsWithoutGbots(
    more && Array.isArray(history) && summary ? { projects: summary.projects, recentProjects: history } : summary,
  );
  const items: ActionSheetItem[] = projects.map((project) => {
    const title = project.title || project.projectId;
    return {
      key: project.projectId,
      label: title,
      detail: `${project.path ?? ''} · ${plural(project.sessionCount ?? 0, 'session', 'sessions')}`,
      onPress: () => void restore(machine, project.projectId, title),
    };
  });
  if (more && !Array.isArray(history)) {
    const failed = history === 'failed';
    items.push({
      key: 'recent-history-status',
      label: failed ? 'Retry loading all projects' : 'Loading all projects…',
      disabled: !failed,
      onPress: () => setAttempt((n) => n + 1),
    });
  }
  return (
    <ActionSheet
      visible
      title="Recent Projects"
      subtitle="Choose a parked project to restore to the active sidebar."
      items={items}
      onClose={onClose}
    />
  );
}
