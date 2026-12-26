/**
 * Each computer's icon, as its own gxserver keeps it (`/api/computerIcon`, the desktop's server/src/computer_icon.rs).
 *
 * CDXC:RemoteMachines 2026-11-12 DECISION:
 * User: "i want each machine to please have a different icon ... that i can pick per machine in settings", then
 * "Yes, both" to the phone following the desktop. The phone draws each computer's picked icon on its computer tab and,
 * while more than one computer is connected, at the end of every session row, as the desktop's sidebar does
 * (native_sidebar/computer_mark.rs). The icon is read from the computer itself, so the phone shows what was picked on
 * any device. A computer whose Ghostex predates the icon (or that has no socket route) keeps today's look: the cloud
 * on its tab and nothing on its rows.
 *
 * CDXC:RemoteMachines 2026-11-14 DECISION:
 * User: "we need to show all the logos in the picker for machine icons pls. And we need to be smarter about the icon
 * shown". The icons include the systems' logos (Apple, Windows, Tux and Linux distributions), and an unpicked icon is
 * gx-core's `computer_icon_asset`: the logo the computer's gxserver names (`logo`, its Linux distribution's where
 * known), else its system's logo, else its kind (laptop or desktop), else the desktop.
 *
 * CDXC:RemoteMachines 2026-11-16 DECISION:
 * User: a Linux computer with no pick shows its distribution's logo (Manjaro, EndeavourOS, CachyOS, Linux Mint,
 * Pop!_OS, openSUSE and NixOS joined Arch, Ubuntu, Debian, Fedora and Red Hat), as gx-core's list does. A read that a
 * computer answered with an error other than "no such endpoint" (a server restarting, a token not ready yet) is asked
 * again on the next sessions update instead of leaving that computer without its icon until it reconnects.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { chatMachineLink } from '../chat/rust/machine-link';
import { PLAIN_COMPUTER, type ComputerLook } from './computerLook';
import { cleanComputerShortName, computerShortName } from './computerShortNames';
import type { MachineConnectionTarget } from './credentials';
import { machineName, useMachinesStore } from './store';

/** What one computer's gxserver answered. */
export type ComputerIconFacts = {
  /** The picked icon's id, null when none was picked. */
  icon: string | null;
  /** `laptop` or `desktop`, null when that computer can't tell. */
  kind: string | null;
  /** `macos`, `windows` or `linux`. */
  platform: string | null;
  /** The logo it wears unpicked (an icon id); null from a gxserver older than the logos. */
  logo?: string | null;
  /** The short name picked for it (machines/computerShortNames.ts); null when none is, or its gxserver predates it. */
  shortName?: string | null;
  /** The letters on its icon; null when none are set, absent when its gxserver predates them. */
  letters?: string | null;
  /** The id its sessions' refs start with (`S1u`); absent when its gxserver predates it. */
  serverId?: string | null;
};

/** The icons a computer can wear: gx-core `COMPUTER_ICONS`' ids, which name `COMPUTER_ICON_DRAWINGS`. */
export const COMPUTER_ICON_IDS = [
  'apple',
  'windows',
  'linux',
  'ubuntu',
  'debian',
  'fedora',
  'arch',
  'manjaro',
  'endeavouros',
  'cachyos',
  'mint',
  'popos',
  'opensuse',
  'nixos',
  'redhat',
  'laptop',
  'desktop',
  'server',
  'cloud',
  'terminal',
  'cpu',
  'database',
  'home',
  'building',
  'briefcase',
  'world',
  'bolt',
  'star',
  'moon',
  'leaf',
  'rocket',
  'flask',
  'coffee',
] as const;

/** The logo icons' drawings; every other icon's drawing has its id's name. */
const LOGO_DRAWINGS: Readonly<Record<string, string>> = {
  apple: 'brandApple',
  windows: 'brandWindows',
  linux: 'brandLinux',
  ubuntu: 'brandUbuntu',
  debian: 'brandDebian',
  fedora: 'brandFedora',
  arch: 'brandArch',
  manjaro: 'brandManjaro',
  endeavouros: 'brandEndeavouros',
  cachyos: 'brandCachyos',
  mint: 'brandMint',
  popos: 'brandPopos',
  opensuse: 'brandOpensuse',
  nixos: 'brandNixos',
  redhat: 'brandRedhat',
};

/** A system's logo icon, for a computer whose gxserver doesn't name its own. */
const SYSTEM_LOGOS: Readonly<Record<string, string>> = {
  windows: 'windows',
  macos: 'apple',
  linux: 'linux',
};

function offered(id: string | null | undefined): string | null {
  return id != null && (COMPUTER_ICON_IDS as readonly string[]).includes(id) ? id : null;
}

/** The drawing a computer wears (a key of `COMPUTER_ICON_DRAWINGS`): gx-core `computer_icon_asset`. */
export function computerIconDrawing(facts: ComputerIconFacts): string {
  const id =
    offered(facts.icon) ??
    offered(facts.logo) ??
    offered(SYSTEM_LOGOS[facts.platform ?? '']) ??
    offered(facts.kind) ??
    'desktop';
  return LOGO_DRAWINGS[id] ?? id;
}

/** One look per answer, so a store selector that returns it stays the same between answers. */
const looks = new WeakMap<ComputerIconFacts, ComputerLook>();

/** How a computer looks: its icon's drawing and its letters. */
export function computerLook(facts: ComputerIconFacts): ComputerLook {
  let look = looks.get(facts);
  if (look === undefined) {
    look = { drawing: computerIconDrawing(facts), letters: facts.letters ?? '' };
    looks.set(facts, look);
  }
  return look;
}

/** The phone's machine whose gxserver said it is `serverId`, or '' when none did. */
export function useMachineIdOfServer(serverId: string): string {
  return useComputerIconsStore((state) => machineIdIn(state.facts, serverId));
}

/** The same, asked once. */
export function machineIdOfServer(serverId: string): string {
  return machineIdIn(useComputerIconsStore.getState().facts, serverId);
}

function machineIdIn(facts: ComputerIconsState['facts'], serverId: string): string {
  if (serverId.length === 0) return '';
  return Object.keys(facts).find((machineId) => facts[machineId].serverId === serverId) ?? '';
}

/** How the computer `machineId` looks: its own icon with its letters, else the plain computer. */
export function useComputerLook(machineId: string): ComputerLook {
  return useComputerIconsStore((state) => {
    const facts = machineId.length > 0 ? state.facts[machineId] : undefined;
    return facts === undefined ? PLAIN_COMPUTER : computerLook(facts);
  });
}

type ComputerIconsState = {
  /** By machine id: the computer's answer. Absent while unknown or when its Ghostex predates the icon. */
  facts: Readonly<Record<string, ComputerIconFacts>>;
  /** The computers connected now, sorted. */
  connected: readonly string[];
};

export const useComputerIconsStore = create<ComputerIconsState>()(() => ({ facts: {}, connected: [] }));

/** The computers asked in this run (asked again after `forgetComputerIcon`). */
const asked = new Set<string>();

const PROTOCOL_VERSION = 1;
const READ_TIMEOUT_MS = 8000;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** What a computer's gxserver answered to a computer icon call. */
type IconCallAnswer =
  | { kind: 'facts'; facts: ComputerIconFacts }
  /** No such endpoint (or no answer to it): its Ghostex predates the call. */
  | { kind: 'missing' }
  /** Not reached, refused or unreadable; worth asking again later. */
  | { kind: 'failed' };

/** Posts one call to a computer's `/api/<method>` and reads its icon answer. */
async function computerIconCall(
  machine: MachineConnectionTarget,
  method: 'computerIcon' | 'setComputerShortName' | 'setComputerLetters',
  params: Record<string, unknown>,
): Promise<IconCallAnswer> {
  try {
    const link = await chatMachineLink(machine).gxserverLink();
    if (link === null) return { kind: 'missing' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
    let body: unknown;
    try {
      const response = await fetch(`http://127.0.0.1:${link.localPort}/api/${method}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${link.authToken}`,
          'x-gxserver-protocol-version': String(PROTOCOL_VERSION),
        },
        body: JSON.stringify({
          requestId: `${method}-${Date.now().toString(36)}`,
          protocolVersion: PROTOCOL_VERSION,
          params,
        }),
        signal: controller.signal,
      });
      if (!response.ok) return response.status === 404 ? { kind: 'missing' } : { kind: 'failed' };
      body = await response.json();
    } finally {
      clearTimeout(timer);
    }
    const result =
      typeof body === 'object' && body !== null && 'result' in body ? (body as { result: unknown }).result : null;
    // An answer without a result is a gxserver that doesn't know the call.
    if (typeof result !== 'object' || result === null) return { kind: 'missing' };
    const record = result as Record<string, unknown>;
    return {
      kind: 'facts',
      facts: {
        icon: text(record.icon),
        kind: text(record.kind),
        platform: text(record.platform),
        logo: text(record.logo),
        shortName: text(record.shortName),
        ...('letters' in record ? { letters: text(record.letters) } : {}),
        serverId: text(record.serverId),
      },
    };
  } catch {
    return { kind: 'failed' };
  }
}

const FACTS_STORAGE_KEY = 'ghostex.computerIcons.v1';

/** Keeps an answer, on the phone too: a computer that is away still wears its icon and letters. */
function keepFacts(machineId: string, facts: ComputerIconFacts): void {
  useComputerIconsStore.setState((state) => ({ facts: { ...state.facts, [machineId]: facts } }));
  const saved = new Set(useMachinesStore.getState().machines.map((machine) => machine.id));
  const kept = Object.entries(useComputerIconsStore.getState().facts).filter(([id]) => saved.has(id));
  void AsyncStorage.setItem(FACTS_STORAGE_KEY, JSON.stringify(Object.fromEntries(kept))).catch(() => undefined);
}

/** Puts back what the computers answered in earlier runs, under anything answered in this one. */
export async function restoreComputerIcons(): Promise<void> {
  try {
    const saved: unknown = JSON.parse((await AsyncStorage.getItem(FACTS_STORAGE_KEY)) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return;
    const facts = saved as Record<string, ComputerIconFacts>;
    useComputerIconsStore.setState((state) => ({ facts: { ...facts, ...state.facts } }));
  } catch {
    // Unreadable: the computers are asked again anyway.
  }
}

/** Asks that computer for its icon once a run; a computer that can't answer keeps today's look. */
export async function readComputerIcon(machine: MachineConnectionTarget): Promise<void> {
  if (asked.has(machine.id)) return;
  asked.add(machine.id);
  const answer = await computerIconCall(machine, 'computerIcon', {});
  // An older gxserver has no such endpoint: today's look. Any other failure is asked again later.
  if (answer.kind === 'failed') asked.delete(machine.id);
  if (answer.kind === 'facts') keepFacts(machine.id, answer.facts);
}

/**
 * Saves the short name picked for a computer on that computer (`/api/setComputerShortName`; an empty one clears it):
 * `older` when its Ghostex predates the call, `failed` when it could not be saved.
 */
export async function saveComputerShortName(
  machine: MachineConnectionTarget,
  shortName: string,
): Promise<'saved' | 'older' | 'failed'> {
  const answer = await computerIconCall(machine, 'setComputerShortName', {
    shortName: cleanComputerShortName(shortName),
  });
  if (answer.kind !== 'facts') return answer.kind === 'missing' ? 'older' : 'failed';
  keepFacts(machine.id, answer.facts);
  return 'saved';
}

/**
 * Saves the letters on a computer's icon on that computer (`/api/setComputerLetters`, which cuts them to what fits;
 * empty clears them): `older` when its Ghostex predates the call, `failed` when they could not be saved.
 */
export async function saveComputerLetters(
  machine: MachineConnectionTarget,
  letters: string,
): Promise<'saved' | 'older' | 'failed'> {
  const answer = await computerIconCall(machine, 'setComputerLetters', { letters: letters.trim() });
  if (answer.kind !== 'facts') return answer.kind === 'missing' ? 'older' : 'failed';
  keepFacts(machine.id, answer.facts);
  return 'saved';
}

/** A computer that dropped its connection is asked again when it is back (its icon may have changed meanwhile). */
export function forgetComputerIcon(machineId: string): void {
  asked.delete(machineId);
}

/** Tells the store which computers are connected now (the sessions screen does, from their inventories). */
export function setConnectedComputers(machineIds: readonly string[]): void {
  const next = [...machineIds].sort();
  const current = useComputerIconsStore.getState().connected;
  if (current.length === next.length && current.every((id, index) => id === next[index])) return;
  useComputerIconsStore.setState({ connected: next });
}

/** The look of a computer's tab, while its icon is known. */
export function useComputerTabIcon(machineId: string): ComputerLook | undefined {
  return useComputerIconsStore((state) => {
    const facts = state.facts[machineId];
    return facts === undefined ? undefined : computerLook(facts);
  });
}

/** The look at the end of a session row on that computer: only while more than one computer is connected. */
export function useSessionComputerIcon(machineId: string | undefined): ComputerLook | null {
  return useComputerIconsStore((state) => {
    if (machineId === undefined || state.connected.length < 2) return null;
    const facts = state.facts[machineId];
    return facts === undefined ? null : computerLook(facts);
  });
}

/**
 * The short name a computer's Ghostex AI and Autopilot rows read (machines/computerShortNames.ts), made from its name
 * on this phone (`machineName`, without the Easy Connect mark), else `fallbackName`.
 */
export function useComputerShortName(machineId: string, fallbackName: string): string {
  const picked = useComputerIconsStore((state) => state.facts[machineId]?.shortName ?? null);
  const name = useMachinesStore((state) => {
    const record = state.machines.find((machine) => machine.id === machineId);
    return record === undefined ? fallbackName : machineName(record);
  });
  return computerShortName(name, picked);
}
