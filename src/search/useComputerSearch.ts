/**
 * Asks every computer for what is typed. Each computer has at most one request running, and the newest words go out
 * when its answer lands, so a slow computer never holds up another one and typing fast never queues searches nobody
 * will read. An answer is kept until the next one replaces it, so typing never empties the list.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { MachineRecord } from '../machines/store';

export type ComputerAnswer<T> = {
  /** What it answers, which can be older than what is typed now. */
  query: string;
  /** Null when the computer did not answer. */
  value: T | null;
};

export type ComputerSearch<T> = {
  byMachine: Readonly<Record<string, ComputerAnswer<T>>>;
  /** Whether an answer for the words typed now is still to come. */
  loading: boolean;
  /** Asks the computers that did not answer again. */
  retry: () => void;
};

export function useComputerSearch<T>({
  machines,
  query,
  open,
  active,
  search,
  pauseMs,
}: {
  machines: readonly MachineRecord[];
  query: string;
  /** Closed, it forgets every answer. */
  open: boolean;
  /** Whether the kind on screen shows these at all; else nothing is asked and the last answers stay. */
  active: boolean;
  /** May throw. */
  search: (machine: MachineRecord, query: string) => Promise<T>;
  /** How long to wait for more typing before a request, for a computer where each one is a trip over SSH. */
  pauseMs?: (machine: MachineRecord) => number;
}): ComputerSearch<T> {
  const [byMachine, setByMachine] = useState<Readonly<Record<string, ComputerAnswer<T>>>>({});
  const words = active && open ? query.trim() : '';
  const wanted = useRef('');
  const session = useRef(0);
  const running = useRef(new Set<string>());
  const answered = useRef(new Map<string, string>());
  const calls = useRef({ search, pauseMs });
  calls.current = { search, pauseMs };

  const ask = useCallback((machine: MachineRecord): void => {
    if (wanted.current === '' || running.current.has(machine.id)) return;
    if (answered.current.get(machine.id) === wanted.current) return;
    const opened = session.current;
    running.current.add(machine.id);
    const run = async (): Promise<void> => {
      const pause = calls.current.pauseMs?.(machine) ?? 0;
      if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));
      if (opened !== session.current) return;
      const asked = wanted.current;
      let value: T | null = null;
      if (asked !== '') value = await calls.current.search(machine, asked).catch(() => null);
      if (opened !== session.current) return;
      running.current.delete(machine.id);
      if (asked === '') return;
      answered.current.set(machine.id, asked);
      setByMachine((before) => ({ ...before, [machine.id]: { query: asked, value } }));
      ask(machine);
    };
    void run();
  }, []);

  useEffect(() => {
    if (open) return undefined;
    session.current += 1;
    running.current.clear();
    answered.current.clear();
    setByMachine((before) => (Object.keys(before).length === 0 ? before : {}));
    return undefined;
  }, [open]);

  const ids = machines.map((machine) => machine.id).join('\n');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    wanted.current = words;
    machines.forEach(ask);
    // `machines` changes on every inventory poll; asked again only when the computers or the words change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask, ids, words, attempt]);

  const retry = useCallback(() => {
    setByMachine((before) => {
      for (const [id, answer] of Object.entries(before)) if (answer.value === null) answered.current.delete(id);
      return before;
    });
    setAttempt((count) => count + 1);
  }, []);

  return {
    byMachine,
    loading: words !== '' && machines.some((machine) => byMachine[machine.id]?.query !== words),
    retry,
  };
}
