/**
 * Client for `/api/readResources` and `/api/resourcesAction` (`server/src/resources/`), plus the
 * shared store that opens the Resources sheet from the Sessions notice, Notifications list, or a
 * tapped memory-low push (`ghostex://computer-load`).
 *
 * CDXC:Resources 2026-12-17 DECISION:
 * Phone parity with desktop (W582, Q1778–Q1781): clicking Memory low opens the computer's live
 * Resources sheet (PSS/phys_footprint/private bytes, `/tmp` RAM disk, heavy builds, bloated agents,
 * safe one-click relief actions, 2-hour snooze, and "Ask an agent…"). Falls back cleanly to the
 * fix chat on older computers that predate `/api/readResources`.
 * SEE-ALSO: server/src/resources/mod.rs, apps/desktop/src/app/window/titlebar_panels/resources.rs.
 */

import { useEffect, useState } from 'react';
import { create } from 'zustand';

import { lookupMachineTarget } from '../analytics/recordEvent';
import { chatMachineLink } from '../chat/rust/machine-link';
import { showToast } from '../components/common/appToast';
import { ComputerLoadCopy } from '../copy';

const READ_RESOURCES_METHOD = 'readResources';
const RESOURCES_ACTION_METHOD = 'resourcesAction';
const READ_TIMEOUT_MS = 10_000;
const ACTION_TIMEOUT_MS = 20_000;

export type ResourceMember = {
  pid: number;
  start: number;
};

export type ResourceChild = {
  label: string;
  subtitle?: string | null;
  pid?: number | null;
  cpu?: number | null;
  memoryMb: number;
  swapMb?: number | null;
  safeToClean?: boolean | null;
};

export type ResourceRowKind = 'tmp' | 'build' | 'app' | 'agent' | 'orphan';

export type ResourceRow = {
  id: string;
  kind: ResourceRowKind;
  title: string;
  subtitle: string;
  icon: string;
  agentId?: string | null;
  projectId?: string | null;
  projectTitle?: string | null;
  ownerProjectId?: string | null;
  ownerSessionId?: string | null;
  ownerTitle?: string | null;
  cpu?: number | null;
  memoryMb: number;
  swapMb: number;
  members?: ResourceMember[];
  children: ResourceChild[];
  idle: boolean;
  nativeChat: boolean;
  hasActiveBuild: boolean;
  bloated: boolean;
  canStopBuild: boolean;
  canRestartAgent: boolean;
  canSleep: boolean;
  canCleanTmp: boolean;
  stopTooltip?: string | null;
  restartTooltip?: string | null;
  cleanTooltip?: string | null;
};

export type MachineResourcesSummary = {
  computerName: string;
  totalRamMb: number;
  usedRamMb: number;
  availableRamMb: number;
  appsAndAgentsMb: number;
  swapUsedMb: number;
  swapTotalMb: number;
  tmpfsIsRam: boolean;
  tmpfsMb: number;
  tmpfsSafeMb: number;
  pressure: string;
  memoryTight: boolean;
  totalCpu: number;
  idleSleepCount: number;
  idleSleepMb: number;
  memoryMetric: string;
  sampledAt: string;
};

export type ResourcesSnapshot = {
  machine: MachineResourcesSummary;
  rows: ResourceRow[];
};

export const useComputerResourcesSheetStore = create<{
  machineId: string | null;
  computerName: string;
}>(() => ({
  machineId: null,
  computerName: '',
}));

export function openComputerResourcesSheet(machineId: string, computerName: string): void {
  useComputerResourcesSheetStore.setState({ machineId, computerName });
}

export function closeComputerResourcesSheet(): void {
  useComputerResourcesSheetStore.setState({ machineId: null, computerName: '' });
}

export function formatMbCompact(mb: number): string {
  const safe = Math.max(0, mb);
  if (safe >= 1024) {
    const gb = Math.round((safe / 1024) * 10) / 10;
    return `${gb % 1 === 0 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
  }
  return `${Math.round(safe)} MB`;
}

export async function readComputerResources(
  machineId: string,
  fresh = false,
): Promise<{ ok: true; snapshot: ResourcesSnapshot } | { ok: false; unsupported: boolean; error: string }> {
  const target = lookupMachineTarget(machineId);
  if (target === null) {
    return { ok: false, unsupported: false, error: 'Computer not connected.' };
  }
  const link = chatMachineLink(target);
  if ((await link.route()) !== 'socket') {
    return { ok: false, unsupported: false, error: 'Computer is not connected right now.' };
  }
  const answer = await link.rpc(READ_RESOURCES_METHOD, { fresh }, READ_TIMEOUT_MS);
  if (answer.error != null) {
    const unsupported = answer.error.code === 'notFound';
    return { ok: false, unsupported, error: answer.error.message || 'Could not read resources.' };
  }
  const raw = answer.result as Partial<ResourcesSnapshot> | null;
  if (raw == null || typeof raw !== 'object' || raw.machine == null || !Array.isArray(raw.rows)) {
    return { ok: false, unsupported: false, error: 'Invalid resources response.' };
  }
  return { ok: true, snapshot: raw as ResourcesSnapshot };
}

/** Whether the computer has the Resources sheet's reading; asked once while the app runs. */
const hasResources = new Set<string>();

export function useHasComputerResources(machineId: string, active: boolean): boolean {
  const [has, setHas] = useState(() => hasResources.has(machineId));
  useEffect(() => {
    if (!active || hasResources.has(machineId)) return undefined;
    let live = true;
    void readComputerResources(machineId)
      .then((read) => {
        if (!read.ok) return;
        hasResources.add(machineId);
        if (live) setHas(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [machineId, active]);
  return has;
}

export async function runComputerResourcesAction(
  machineId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; result: Record<string, unknown> } | { ok: false; error: string }> {
  const target = lookupMachineTarget(machineId);
  if (target === null) {
    return { ok: false, error: 'Computer not connected.' };
  }
  const answer = await chatMachineLink(target).rpc(RESOURCES_ACTION_METHOD, payload, ACTION_TIMEOUT_MS);
  if (answer.error != null) {
    const message = answer.error.message || ComputerLoadCopy.actionFailed;
    showToast(message, { error: true });
    return { ok: false, error: message };
  }
  return {
    ok: true,
    result:
      typeof answer.result === 'object' && answer.result !== null
        ? (answer.result as Record<string, unknown>)
        : {},
  };
}
