/**
 * The chats by day: every computer's open and closed ones while nothing is typed, or one project's closed ones (its
 * History), which are also searched here. The matching rules are in src/sessions/sessionSearch.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isLeftOutOfSearch, visibleSessions } from '../../../contract/mobileSummary';
import { useInventoryStore } from '../../../inventory/store';
import { machineDisplayLabel, type MachineRecord } from '../../../machines/store';
import { searchClosedSessions } from '../../../sessions/closedSessions';
import {
  searchSessions,
  type ChatMatch,
  type ClosedSession,
  type SessionSearchGroup,
  type SessionSearchSource,
} from '../../../sessions/sessionSearch';

/** Each keystroke would be an SSH round trip per computer; wait for a pause in typing. */
const CLOSED_QUERY_DEBOUNCE_MS = 300;

export function useClosedChats({
  machines,
  query,
  projectId,
}: {
  /** The computers that answered; none while the search is closed. */
  machines: readonly MachineRecord[];
  query: string;
  /** Lists only this project's closed chats. */
  projectId: string | null;
}): { groups: SessionSearchGroup[]; loading: boolean; failures: readonly string[]; retry: () => void } {
  const inventoriesByMachineId = useInventoryStore((state) => state.inventoriesByMachineId);
  const [closedByMachine, setClosedByMachine] = useState<Record<string, ClosedSession[]>>({});
  const [chatMatchesByMachine, setChatMatchesByMachine] = useState<Record<string, ChatMatch[]>>({});
  const [loading, setLoading] = useState(true);
  const [failures, setFailures] = useState<string[]>([]);
  /** Bumped by the failed card's Try again, to read the closed sessions again. */
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const ids = machines.map((machine) => machine.id).join('\n');

  useEffect(() => {
    const asked = ++generation.current;
    setLoading(true);
    const timer = setTimeout(
      () => {
        const nowMs = Date.now();
        void Promise.all(
          machines.map(async (machine) => {
            try {
              return { machine, found: await searchClosedSessions(machine, query, nowMs, projectId ?? undefined) };
            } catch {
              return { machine, found: null };
            }
          }),
        ).then((answers) => {
          if (asked !== generation.current) return;
          const next: Record<string, ClosedSession[]> = {};
          const chats: Record<string, ChatMatch[]> = {};
          const failed: string[] = [];
          for (const { machine, found } of answers) {
            if (found === null) {
              failed.push(machineDisplayLabel(machine));
            } else {
              next[machine.id] = found.sessions;
              chats[machine.id] = found.chatMatches;
            }
          }
          setClosedByMachine(next);
          setChatMatchesByMachine(chats);
          setFailures(failed);
          setLoading(false);
        });
      },
      query.trim().length > 0 ? CLOSED_QUERY_DEBOUNCE_MS : 0,
    );
    return () => {
      generation.current += 1;
      clearTimeout(timer);
    };
    // `machines` changes on every inventory poll; refetch only when the computers, scope or query change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, ids, projectId, attempt]);

  const sources = useMemo((): SessionSearchSource[] => {
    // The phone lists one computer at a time, so a result names its computer once there are several.
    const nameMachines = machines.length > 1;
    return machines.flatMap((machine) => {
      const summary = inventoriesByMachineId[machine.id]?.summary;
      if (summary == null) return [];
      return [
        {
          machineId: machine.id,
          machineLabel: nameMachines ? machineDisplayLabel(machine) : '',
          customSessionTags: summary.customSessionTags,
          // Workers are never searched (`isLeftOutOfSearch`).
          open: visibleSessions(summary.sessions)
            .filter((session) => !isLeftOutOfSearch(session))
            .map((session) => ({ session, projectLabel: session.projectName.trim() })),
          closed: closedByMachine[machine.id] ?? [],
          chatMatches: chatMatchesByMachine[machine.id] ?? [],
        },
      ];
    });
  }, [machines, inventoriesByMachineId, closedByMachine, chatMatchesByMachine]);

  const groups = useMemo(
    () => searchSessions(sources, query, Date.now(), projectId !== null ? { closedOnly: true, projectId } : undefined),
    [sources, query, projectId],
  );
  return { groups, loading, failures, retry: useCallback(() => setAttempt((count) => count + 1), []) };
}
