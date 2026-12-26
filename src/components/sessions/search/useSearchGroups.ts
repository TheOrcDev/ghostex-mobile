/**
 * The search's groups for the words and kind on screen: what the phone holds is matched here on each key, the messages
 * and files are asked of every computer meanwhile and join their groups as they answer.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useInbox } from '../../../inbox/store';
import { useInventoryStore } from '../../../inventory/store';
import { machineDisplayLabel, type MachineRecord } from '../../../machines/store';
import { searchGroups, type GroupKey, type SearchComputer } from '../../../search/groups';
import type { SearchKind } from '../../../search/kinds';
import { refreshSearchLists, useSearchLists } from '../../../search/lists';
import { searchMessages } from '../../../search/messages';
import { knownOlderComputer, refreshSearchNames, useSearchNames } from '../../../search/names';
import { SearchOrder, type ShownGroup } from '../../../search/order';
import { useComputerSearch } from '../../../search/useComputerSearch';
import { useListedSettingsPages } from '../../../screens/settings/listedPages';
import { SETTINGS_PAGES } from '../../../screens/settings/pages';
import { useSettingsResults } from '../../../screens/settings/search/useSettingsResults';
import { rankFileHits, searchFilesOfProjects, type ProjectFileHit } from '../../../sessions/projectFileSearch';

const NONE_OPENED: ReadonlySet<GroupKey> = new Set();

/** An older computer reads its answer from a new command each time: wait for a pause in typing. */
function pauseMs(machine: MachineRecord): number {
  return knownOlderComputer(machine) ? 300 : 0;
}

function searchFiles(machine: MachineRecord, query: string): Promise<ProjectFileHit[]> {
  const summary = useInventoryStore.getState().inventoriesByMachineId[machine.id]?.summary;
  return searchFilesOfProjects(machine, summary?.projects ?? [], query);
}

export type SearchGroups = {
  groups: ShownGroup[];
  /** Whether a computer is still looking for the words typed now. */
  loading: boolean;
  /** The computers whose messages were not searched. */
  unanswered: readonly string[];
  /** Chats read so far, while a computer still builds what it finds messages with. */
  building: { checked: number; total: number } | null;
  retry: () => void;
  /** The list was touched: nothing on screen moves from here on. */
  touch: () => void;
  /** Shows the rest of a group that has no kind of its own. */
  openGroup: (group: GroupKey) => void;
};

export function useSearchGroups({
  machines,
  query,
  kind,
  open,
}: {
  /** The computers that answered. */
  machines: readonly MachineRecord[];
  query: string;
  kind: SearchKind;
  /** False for a project's History, which this has no part in. */
  open: boolean;
}): SearchGroups {
  const inventories = useInventoryStore((state) => state.inventoriesByMachineId);
  const names = useSearchNames((state) => state.byMachine);
  const { prompts, closedProjects } = useSearchLists();
  const inbox = useInbox();
  const { pages } = useListedSettingsPages();
  const found = useSettingsResults(open ? query : '', pages);
  const words = query.trim();

  // A computer that comes back while the search is open is read then.
  const read = useRef(new Set<string>());
  useEffect(() => {
    if (!open) return;
    for (const machine of machines) {
      if (read.current.has(machine.id)) continue;
      read.current.add(machine.id);
      void refreshSearchNames(machine);
      refreshSearchLists(machine, useInventoryStore.getState().inventoriesByMachineId[machine.id]?.summary ?? null);
    }
  }, [machines, open]);

  const messages = useComputerSearch({
    machines,
    query: words,
    open,
    active: kind === 'all' || kind === 'chats',
    search: searchMessages,
    pauseMs,
  });
  const files = useComputerSearch({
    machines,
    query: words,
    open,
    active: kind === 'all' || kind === 'files',
    search: searchFiles,
    pauseMs,
  });

  const computers = useMemo(
    (): SearchComputer[] =>
      machines.flatMap((machine) => {
        const summary = inventories[machine.id]?.summary;
        if (summary == null) return [];
        return [
          {
            machineId: machine.id,
            label: machines.length > 1 ? machineDisplayLabel(machine) : '',
            summary,
            names: names[machine.id],
            prompts: prompts[machine.id] ?? [],
            closedProjects: closedProjects[machine.id],
            messages: messages.byMachine[machine.id],
            files: files.byMachine[machine.id],
          },
        ];
      }),
    [machines, inventories, names, prompts, closedProjects, messages.byMachine, files.byMachine],
  );
  // Without words the Settings kind lists its pages.
  const settings = useMemo(
    () =>
      kind === 'settings' && words === ''
        ? pages.map((page) => {
            const { title, description } = SETTINGS_PAGES[page];
            return { key: `page:${page}`, title, breadcrumb: '', description, page };
          })
        : found,
    [found, kind, pages, words],
  );

  const scope = `${kind}\u0000${words}`;
  const [more, setMore] = useState<{ scope: string; opened: ReadonlySet<GroupKey> }>({ scope, opened: NONE_OPENED });
  const opened = more.scope === scope ? more.opened : NONE_OPENED;
  const [order] = useState(() => new SearchOrder());
  const groups = useMemo(() => {
    // Without words All and Chats list the chats by day instead (useClosedChats.ts).
    if (!open || (words === '' && (kind === 'all' || kind === 'chats'))) return [];
    const input = { kind, query: words, computers, inbox, settings, rankFiles: rankFileHits, opened };
    return order.arrange(`${scope}\u0000${[...opened].join()}`, searchGroups(input));
  }, [open, words, kind, computers, inbox, settings, opened, order, scope]);

  const asked = words !== '' && (kind === 'all' || kind === 'chats');
  const building = machines.reduce<SearchGroups['building']>((sum, machine) => {
    const count = asked ? messages.byMachine[machine.id]?.value?.building : null;
    if (count == null) return sum;
    return { checked: (sum?.checked ?? 0) + count.checked, total: (sum?.total ?? 0) + count.total };
  }, null);
  return {
    groups,
    loading: messages.loading || files.loading,
    unanswered: machines
      .filter((machine) => asked && messages.byMachine[machine.id]?.value === null)
      .map((machine) => machineDisplayLabel(machine)),
    building,
    retry: messages.retry,
    touch: useCallback(() => order.touch(), [order]),
    openGroup: useCallback((group) => setMore({ scope, opened: new Set([...opened, group]) }), [opened, scope]),
  };
}
