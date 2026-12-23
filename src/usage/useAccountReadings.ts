import { useEffect, useRef, useState } from 'react';
import { machineDisplayLabel, useMachinesStore } from '../machines/store';
import { machineTargetFor } from '../screens/terminal-screen/session-lookups';
import { BORROWED_PROVIDERS, readAccountMeters } from './client';
import { onMeterChange } from './meterChanges';
import type { LimitsAccount } from './usageMeters';

type Snapshot = { rows: LimitsAccount[]; offline: boolean };

// CDXC:AgentProviders 2026-12-23 DECISION: Q2054, show the latest Claude Swap reading
// across computers, and since the calmer accounts list (Q2389 A) the latest Codex Swap
// one too, as the desktop does (account_readings.rs). The selected computer still owns
// every action. Supersedes the Claude-only rule of 2026-12-20.
export function useAccountReadings(
  selected: string,
  enabled: boolean,
  local: readonly LimitsAccount[] | null,
  interval: number,
) {
  const machines = useMachinesStore((state) => state.machines);
  const demo = machines.find((machine) => machine.id === selected)?.transport === 'demo';
  const peers = enabled && !demo
    ? machines.filter((machine) => machine.id !== selected && !machine.disabled && machine.transport !== 'demo')
    : [];
  const ids = JSON.stringify(peers.map((machine) => machine.id));
  const [snapshots, setSnapshots] = useState<Record<string, Snapshot>>({});

  const refreshPeers = useRef<() => void>(() => {});

  useEffect(() => {
    const targets: string[] = JSON.parse(ids);
    if (targets.length === 0) return;
    const pending = new Map<string, symbol>();
    function poll(id: string) {
      if (pending.has(id)) return;
      const machine = machineTargetFor(id);
      if (!machine) return;
      const ticket = Symbol();
      pending.set(id, ticket);
      void readAccountMeters(machine).catch(() => null).then((rows) => {
        if (pending.get(id) !== ticket) return;
        pending.delete(id);
        setSnapshots((previous) => ({
          ...previous,
          [id]: { rows: rows ?? previous[id]?.rows ?? [], offline: rows === null },
        }));
      });
    }
    refreshPeers.current = () => targets.forEach(poll);
    refreshPeers.current();
    const timer = setInterval(() => targets.forEach(poll), interval);
    const unsubscribe = onMeterChange((id) => {
      if (!targets.includes(id)) return;
      // A pause invalidates the previous result, even if the next read fails.
      pending.delete(id);
      setSnapshots((previous) => ({ ...previous, [id]: { rows: [], offline: false } }));
      poll(id);
    });
    return () => {
      refreshPeers.current = () => {};
      pending.clear();
      clearInterval(timer);
      unsubscribe();
    };
  }, [ids, interval]);

  const best = new Map<string, LimitsAccount>();
  for (const peer of peers) {
    const snapshot = snapshots[peer.id];
    if (!snapshot) continue;
    for (const row of snapshot.rows) {
      const previous = best.get(row.id);
      if (previous && (previous.readAt ?? 0) >= (row.readAt ?? 0)) continue;
      best.set(row.id, {
        ...row,
        readingFrom: machineDisplayLabel(peer),
        readingOffline: snapshot.offline,
      });
    }
  }
  const accounts = local?.map((account) => {
    if (!BORROWED_PROVIDERS.includes(account.provider) || account.hub) return account;
    const source = best.get(account.id);
    best.delete(account.id);
    if (!source || (account.limits.length && (account.readAt ?? 0) >= (source.readAt ?? 0))) return account;
    return {
      ...account,
      limits: source.limits,
      readAt: source.readAt,
      stale: source.stale,
      readingFrom: source.readingFrom,
      readingOffline: source.readingOffline,
      usageError: '',
    };
  }) ?? null;
  // A remote-only card cannot be dragged into the selected computer's saved
  // order or offer a reset against an account it does not have.
  const others = Array.from(best.values(), (row) => ({ ...row, resets: null, limitResets: [] }));
  return { accounts, others, refreshPeers };
}
