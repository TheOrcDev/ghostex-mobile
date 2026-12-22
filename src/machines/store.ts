/**
 * SSH machine store: persisted machine list (AsyncStorage) and selection.
 * Validation per docs/specs/sessions-drawer.md §4. Credentials live in
 * ./credentials (expo-secure-store + in-memory). Welcome is gated on
 * `machines.length === 0`, so there is no separate onboarding flag.
 *
 * `transport: 'tailcat'` stays the persisted value for Easy Connect machines
 * (no `machines.v1` migration); only the labels say "Easy Connect".
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

import { logAppEvent } from '../app/appLog';
import { clearStartupStorageCache, readStartupKey } from '../app/startupStorage';
import { invalidateStorageKeyCache } from '../chat/rust/storage';
import { MachineCopy } from '../copy';
import {
  dedupeMachineRecords,
  machineForSameComputer,
  sshProofScope,
  tailcatServerKey,
} from './computerIdentity';
import {
  CLEAN_HEAL_SIG_KEY,
  clearCleanHealSignature,
  clearSessionPassword,
  deleteAllCredentials,
  deleteSavedPassword,
  getEasyConnectAddresses,
  getSavedPassword,
  getTailcatToken,
  setEasyConnectAddresses,
  setEasyConnectPublicKey,
  setEasyConnectSshKey,
  setSavedPassword,
  setSessionPassword,
  setTailcatToken,
  type MachineTransport,
} from './credentials';
import { decodeSavedAddresses } from './easyConnectAddresses';
import { adoptEasyConnectRoute } from './easyConnectAdopt';
import { EASY_CONNECT_LINK_KEYS_STORAGE_KEY, forgetRegisteredLinkKeys } from './easyConnectLinkKeyState';
import { migrateMachineData } from './machineDataMigration';
import { beginMachineRemoval, isMachineBeingRemoved, machineWritesSettled } from './machineWrites';
import { noteDuplicateEntries } from './duplicateNotice';
import { notePairingChanged } from './pairingEpoch';
import { forgetProvenServerKeys, loadMachineProofs, PROVEN_SERVER_KEYS_STORAGE_KEY } from './provenComputer';
import { demoMachineRecord, DEMO_MACHINE_ID, DEMO_MACHINE_NAME, isDemoMachine } from '../demo/identity';
import { resetDemoWorld } from '../demo/world';

/** How old a machine's `lastConnectedAt` gets before a read that answered writes a new one (`markConnected`). */
const CONNECTED_REFRESH_MS = 30_000;
export type { MachineTransport };

/** Tailcat tokens are opaque peer tokens; every one starts with this prefix. */
export const TAILCAT_TOKEN_PREFIX = 'tc';

/**
 * Stable, never-resolved identity for a tailcat machine. Native pins host keys
 * by host:port, so this has to be derived from the machine id and never change.
 */
export function tailcatSyntheticHost(machineId: string): string {
  return `tailcat-${machineId}`;
}

const MACHINES_STORAGE_KEY = 'machines.v1';
const SELECTED_MACHINE_STORAGE_KEY = 'machines.selectedId';

/** User-facing name of the `tailcat` transport. */
export const EASY_CONNECT_LABEL = 'Easy Connect';

/**
 * Whether an SSH computer is reached through Tailscale, read from what is saved: Tailscale SSH is on, or its
 * address is a Tailscale one (an IPv4 in 100.64.0.0/10, an IPv6 in fd7a:115c:a1e0::/48, or a MagicDNS name
 * under .ts.net). Records carry no "added by" field, so the address decides, for computers saved before too.
 * A bare MagicDNS short name ("studio") can't be told apart from a name on the home network and reads as SSH.
 *
 * CDXC:RemotePairing 2026-11-16 DECISION:
 * User (yes to the suggestion after Use SSH details landed): a computer added by plain SSH shows as "SSH ·
 * <address>" on its page and card, not "Tailscale · <address>"; Tailscale computers keep their label.
 */
export function isTailscaleSshMachine(machine: Pick<MachineRecord, 'host' | 'tailscaleSsh'>): boolean {
  if (machine.tailscaleSsh === true) return true;
  const host = machine.host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (ipv4 !== null) {
    const second = Number(ipv4[2]);
    return Number(ipv4[1]) === 100 && second >= 64 && second <= 127;
  }
  return host.startsWith('fd7a:115c:a1e0:') || host.endsWith('.ts.net');
}

/** What a computer reached over SSH is called: Tailscale through a tailnet, SSH otherwise. */
export function sshRouteLabel(machine: Pick<MachineRecord, 'host' | 'tailscaleSsh'>): string {
  return isTailscaleSshMachine(machine) ? 'Tailscale' : 'SSH';
}

/** How a machine is reached, in the words the app uses for it. */
export function machineTransportLabel(machine: Pick<MachineRecord, 'transport' | 'host' | 'tailscaleSsh'>): string {
  if (machine.transport === 'demo') return 'Demo';
  return machine.transport === 'tailcat' ? EASY_CONNECT_LABEL : sshRouteLabel(machine);
}

export type MachineRecord = {
  id: string;
  name: string;
  /** Real hostname for `ssh`; the synthetic `tailcat-<id>` identity for `tailcat`. */
  host: string;
  username: string;
  /** The machine's own SSH port in both transports. */
  port: number;
  savePassword: boolean;
  /** Absent means `ssh` (every record written before tailcat existed). */
  transport?: MachineTransport;
  /**
   * Hidden from the Sessions screen: no tab, no drawer content, no connection
   * attempt, no polling. Absent means enabled (every record written before the
   * machine tab strip existed).
   */
  disabled?: boolean;
  /** ISO timestamp of the last successful connection, or null. */
  lastConnectedAt: string | null;
  /** Id `/api/pairDevice` assigned to this phone on the computer (Easy Connect). */
  deviceId?: string;
  /** ISO timestamp of the Easy Connect pairing. */
  pairedAt?: string;
  /** The computer's display name as the pairing code / registration reported it. */
  computerName?: string;
  /** gxserver API port reachable through the Easy Connect tunnel. */
  gxserverPort?: number;
  /**
   * Tailscale SSH: the tailnet's SSH policy authenticates, so the phone sends
   * no password and no key. Absent means off.
   */
  tailscaleSsh?: boolean;
  /**
   * A Tailscale or SSH computer this phone also reaches through Easy Connect (ISO time it was
   * paired for it): Tailscale first, Easy Connect when Tailscale doesn't answer
   * (`easyConnectRoute.ts`). Absent means Tailscale only.
   */
  easyConnectPairedAt?: string;
};

/** Pairing metadata written by Easy Connect registration; never edited by hand. */
export type MachinePairingFields = Pick<MachineRecord, 'deviceId' | 'pairedAt' | 'computerName' | 'gxserverPort'>;

export type MachineInput = MachinePairingFields & {
  name: string;
  /** Ignored for `tailcat`, which derives its synthetic host from the machine id. */
  host: string;
  username: string;
  /** Raw form value; validated as an integer 1-65535. */
  port: string | number;
  savePassword: boolean;
  /** Optional password captured by the editor form. */
  password?: string;
  /** Absent means `ssh`. */
  transport?: MachineTransport;
  /** Required for `tailcat`; persisted to the secure store, never to the record. */
  tailcatToken?: string;
  /** Tailscale SSH flag; absent leaves the stored value untouched. */
  tailscaleSsh?: boolean;
};

export type MachineValidationErrors = {
  host?: string;
  username?: string;
  port?: string;
  duplicate?: string;
  password?: string;
  tailcatToken?: string;
  /** Form-level message: "Fix the highlighted machine details." */
  general: string;
};

export type MachineSaveResult = { ok: true; machine: MachineRecord } | { ok: false; errors: MachineValidationErrors };

/**
 * displayLabel = name or `user@host[:port]` (port shown when not 22). A tailcat
 * machine's host is a synthetic identity, so it is never shown: the label falls
 * back to the username and is always tagged with the transport.
 */
export function machineDisplayLabel(machine: MachineRecord): string {
  if (machine.transport === 'demo') return machine.name.length > 0 ? machine.name : DEMO_MACHINE_NAME;
  if (machine.transport === 'tailcat') {
    const base = machine.name.length > 0 ? machine.name : machine.username;
    return `${base} · ${EASY_CONNECT_LABEL}`;
  }
  if (machine.name.length > 0) return machine.name;
  const portSuffix = machine.port === 22 ? '' : `:${machine.port}`;
  return `${machine.username}@${machine.host}${portSuffix}`;
}

/**
 * `machineDisplayLabel` for text that leaves the app (the Live Activity) while Broadcast mode is on: a chosen name
 * stays (OrcDev: computer names stay readable); the `user@host` or Easy Connect user it falls back to is dots, as
 * `MASK_TARGET` and `MASK_SHORT_DOTS` in src/broadcast/mask.ts.
 *
 * CDXC:ScreenshotMode 2026-12-17 WHY: a computer saved without a name put `alice@buildbox` on the lock screen, where
 * no screen mask reaches (Astra fifteenth check).
 */
export function machineDisplayLabelForBroadcast(machine: MachineRecord): string {
  if (machine.name.length > 0 || machine.transport === 'demo') return machineDisplayLabel(machine);
  if (machine.transport === 'tailcat') return `•••• · ${EASY_CONNECT_LABEL}`;
  return '•••@•••';
}

/**
 * The computer's plain name for a sentence about it ("Remove <name>?", "Update Ghostex on <name>…"): its
 * chosen name, else the name it paired with, else what `machineDisplayLabel` shows without the Easy
 * Connect tag. Ghostex never calls a computer "this computer" (CDXC:RemoteMachines 2026-11-19).
 */
export function machineName(machine: MachineRecord): string {
  const chosen = machine.name.trim() || machine.computerName?.trim() || '';
  if (chosen.length > 0) return chosen;
  return machine.transport === 'tailcat' ? machine.username : machineDisplayLabel(machine);
}

/** Records written before the machine tab strip existed have no flag at all. */
export function isMachineEnabled(machine: MachineRecord): boolean {
  return machine.disabled !== true;
}

/** Machines the Sessions screen shows tabs, content, and connections for. */
export function enabledMachines(state: Pick<MachinesState, 'machines'>): MachineRecord[] {
  return state.machines.filter(isMachineEnabled);
}

/**
 * The selection the Sessions screen can actually render: the candidate when it
 * is still an enabled machine, else the first enabled one, else nothing.
 */
function resolveSelectedMachineId(machines: readonly MachineRecord[], candidateId: string | null): string | null {
  const enabled = machines.filter(isMachineEnabled);
  if (candidateId !== null && enabled.some((machine) => machine.id === candidateId)) {
    return candidateId;
  }
  return enabled.length > 0 ? enabled[0].id : null;
}

function persistSelectedMachineId(machineId: string | null): void {
  if (machineId === null) void AsyncStorage.removeItem(SELECTED_MACHINE_STORAGE_KEY);
  else void AsyncStorage.setItem(SELECTED_MACHINE_STORAGE_KEY, machineId);
}

function parsePort(value: string | number): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseInt(value.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return null;
  return parsed;
}

function normalizedInput(input: MachineInput): {
  name: string;
  host: string;
  username: string;
  port: number | null;
  savePassword: boolean;
  password: string;
  transport: MachineTransport;
  tailcatToken: string;
} {
  return {
    name: input.name.trim(),
    host: input.host.trim(),
    username: input.username.trim(),
    port: parsePort(input.port),
    savePassword: input.savePassword,
    password: input.password ?? '',
    transport: input.transport ?? 'ssh',
    tailcatToken: (input.tailcatToken ?? '').trim(),
  };
}

function isDuplicateTarget(
  machines: MachineRecord[],
  host: string,
  username: string,
  port: number,
  ignoreId: string | null,
): boolean {
  return machines.some(
    (machine) =>
      machine.id !== ignoreId &&
      machine.host.toLowerCase() === host.toLowerCase() &&
      machine.username === username &&
      machine.port === port,
  );
}

function generateMachineId(): string {
  const hex = (length: number): string =>
    Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}`;
}

async function validateInput(
  machines: MachineRecord[],
  input: MachineInput,
  editingId: string | null,
): Promise<MachineValidationErrors | null> {
  const normalized = normalizedInput(input);
  const isTailcat = normalized.transport === 'tailcat';
  const errors: Omit<MachineValidationErrors, 'general'> = {};
  if (isTailcat) {
    // Editing keeps an already-saved token when the field stays blank.
    const storedToken = editingId === null ? null : await getTailcatToken(editingId);
    const effectiveToken = normalized.tailcatToken.length > 0 ? normalized.tailcatToken : (storedToken ?? '');
    if (effectiveToken.length === 0) errors.tailcatToken = MachineCopy.validation.tailcatTokenEmpty;
    else if (!effectiveToken.startsWith(TAILCAT_TOKEN_PREFIX)) {
      errors.tailcatToken = MachineCopy.validation.tailcatTokenPrefix;
    } else {
      // A second record for one computer runs a second tunnel to it, which breaks both (see computerIdentity.ts).
      const tokens = await loadTailcatTokens(machines);
      const sameComputer = machineForSameComputer(machines, (id) => tokens.get(id) ?? null, effectiveToken, editingId);
      if (sameComputer !== null) {
        errors.duplicate = MachineCopy.validation.duplicateComputer(machineDisplayLabel(sameComputer));
      }
    }
  } else if (normalized.host.length === 0) {
    errors.host = MachineCopy.validation.general;
  }
  if (normalized.username.length === 0) errors.username = MachineCopy.validation.general;
  if (normalized.port === null) errors.port = MachineCopy.validation.port;
  if (
    // Tailcat hosts are per-machine synthetic identities, so host+user+port can
    // never be a meaningful duplicate signal for them.
    !isTailcat &&
    normalized.host.length > 0 &&
    normalized.username.length > 0 &&
    normalized.port !== null &&
    isDuplicateTarget(machines, normalized.host, normalized.username, normalized.port, editingId)
  ) {
    errors.duplicate = MachineCopy.validation.duplicate;
  }
  if (normalized.savePassword && normalized.password.length === 0) {
    // Editing keeps an already-saved password when the field stays blank.
    const savedPassword = editingId === null ? null : await getSavedPassword(editingId);
    if (savedPassword === null || savedPassword.length === 0) {
      errors.password = MachineCopy.validation.savePasswordWithoutPassword;
    }
  }
  if (Object.keys(errors).length === 0) return null;
  return { ...errors, general: MachineCopy.validation.general };
}

async function persistPassword(machineId: string, savePassword: boolean, password: string): Promise<void> {
  if (savePassword) {
    if (password.length > 0) {
      await setSavedPassword(machineId, password);
      clearSessionPassword(machineId);
    }
    return;
  }
  await deleteSavedPassword(machineId);
  if (password.length > 0) setSessionPassword(machineId, password);
}

/**
 * Tokens live in the secure store, never in the persisted record. A blank token
 * while editing a tailcat machine keeps the stored one; leaving tailcat drops it.
 */
async function persistTailcatToken(machineId: string, transport: MachineTransport, token: string): Promise<void> {
  if (transport !== 'tailcat') {
    await setTailcatToken(machineId, '');
    return;
  }
  if (token.length > 0) await setTailcatToken(machineId, token);
}

type MachinesState = {
  hydrated: boolean;
  machines: MachineRecord[];
  selectedMachineId: string | null;
  hydrate: () => Promise<void>;
  addMachine: (input: MachineInput) => Promise<MachineSaveResult>;
  updateMachine: (id: string, input: MachineInput) => Promise<MachineSaveResult>;
  removeMachine: (id: string) => Promise<void>;
  /** Saves the bundled sample computer, or selects it again when it is already saved. */
  addDemoComputer: () => MachineRecord;
  /** Show/hide a machine on the Sessions screen; reselects when needed. */
  setMachineDisabled: (id: string, disabled: boolean) => void;
  /** Moves a machine one place left or right in the Sessions tab strip (see `moveMachine`). */
  moveMachine: (id: string, direction: 'left' | 'right') => void;
  selectMachine: (id: string | null) => void;
  markConnected: (id: string) => void;
  /** This phone's paired-device id on an SSH machine, from pairing over SSH (`sshPairing.ts`); `undefined` clears it. */
  setMachineDeviceId: (id: string, deviceId: string | undefined) => void;
  /** Marks a Tailscale or SSH computer as also reachable through Easy Connect, or not (`null`). */
  setEasyConnectRoute: (id: string, pairedAt: string | null) => void;
};

/** The pairing fields present on an input, so an edit never clears them by omission. */
function pairingFieldsOf(input: MachinePairingFields): MachinePairingFields {
  const fields: MachinePairingFields = {};
  if (input.deviceId !== undefined) fields.deviceId = input.deviceId;
  if (input.pairedAt !== undefined) fields.pairedAt = input.pairedAt;
  if (input.computerName !== undefined) fields.computerName = input.computerName;
  if (input.gxserverPort !== undefined) fields.gxserverPort = input.gxserverPort;
  return fields;
}

/** The Tailscale SSH flag when the input carries one, so an edit never clears it by omission. */
function tailscaleSshOf(input: MachineInput): Pick<MachineRecord, 'tailscaleSsh'> {
  return input.tailscaleSsh === undefined ? {} : { tailscaleSsh: input.tailscaleSsh };
}

function isMachineRecord(value: unknown): value is MachineRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.host === 'string' &&
    typeof record.username === 'string' &&
    typeof record.port === 'number' &&
    typeof record.savePassword === 'boolean' &&
    (record.transport === undefined ||
      record.transport === 'ssh' ||
      record.transport === 'tailcat' ||
      record.transport === 'demo') &&
    (record.disabled === undefined || typeof record.disabled === 'boolean') &&
    (record.lastConnectedAt === null || typeof record.lastConnectedAt === 'string') &&
    (record.deviceId === undefined || typeof record.deviceId === 'string') &&
    (record.pairedAt === undefined || typeof record.pairedAt === 'string') &&
    (record.computerName === undefined || typeof record.computerName === 'string') &&
    (record.gxserverPort === undefined || typeof record.gxserverPort === 'number') &&
    (record.tailscaleSsh === undefined || typeof record.tailscaleSsh === 'boolean') &&
    (record.easyConnectPairedAt === undefined || typeof record.easyConnectPairedAt === 'string')
  );
}

/** The saved Easy Connect address of every tailcat machine in `machines`, by id. */
async function loadTailcatTokens(machines: readonly MachineRecord[]): Promise<Map<string, string>> {
  const tailcat = machines.filter((machine) => machine.transport === 'tailcat');
  const tokens = await Promise.all(tailcat.map((machine) => getTailcatToken(machine.id)));
  const byId = new Map<string, string>();
  tailcat.forEach((machine, index) => {
    const token = tokens[index];
    if (token !== null && token !== undefined && token.length > 0) byId.set(machine.id, token);
  });
  return byId;
}

/** The Easy Connect server keys saved in `easyconnectaddresses` for each SSH/Tailscale machine, by id. */
async function loadSshEasyConnectKeys(machines: readonly MachineRecord[]): Promise<Map<string, string[]>> {
  const ssh = machines.filter((machine) => machine.transport !== 'tailcat' && machine.transport !== 'demo');
  const rawLists = await Promise.all(ssh.map((machine) => getEasyConnectAddresses(machine.id)));
  const byId = new Map<string, string[]>();
  ssh.forEach((machine, index) => {
    const saved = decodeSavedAddresses(rawLists[index] ?? null, null);
    if (saved === null) return;
    const keys = [
      ...new Set(
        saved.addresses
          .map((entry) => tailcatServerKey(entry.address))
          .filter((key): key is string => key !== null),
      ),
    ];
    if (keys.length > 0) byId.set(machine.id, keys);
  });
  return byId;
}

/**
 * CDXC:RemotePairing 2026-11-05 DECISION:
 * Brief: "A phone never runs two tunnels to the same computer, and old duplicate records heal by
 * themselves." Loading collapses duplicate records for one computer (both duplicate Easy Connect
 * entries and a standalone Easy Connect entry alongside a Tailscale/SSH entry for the same
 * computer, issue #722), moves what the phone saved under the dropped ids (selected machine,
 * workspaces, drawer state, terminal tabs, chat drafts) to the kept id, adopts the Easy Connect
 * fallback route onto a Tailscale/SSH survivor when it does not already have one, and deletes the
 * dropped records' credentials. It runs before anything connects, so dropped records never start
 * a tunnel.
 */
function cleanHealSignature(machines: readonly MachineRecord[], proofsRaw: string | null): string {
  const summary = machines
    .map((m) => `${m.id}:${m.transport ?? 'ssh'}:${m.host}:${m.port}:${m.easyConnectPairedAt ?? ''}`)
    .join('|');
  return `${summary}\n${proofsRaw ?? ''}`;
}

async function findDuplicateComputerMerges(machines: MachineRecord[]) {
  const nonDemoCount = machines.filter((machine) => machine.transport !== 'demo').length;
  if (nonDemoCount <= 1 || !machines.some((machine) => machine.transport === 'tailcat')) {
    return null;
  }
  const [tokens, sshKeys] = await Promise.all([loadTailcatTokens(machines), loadSshEasyConnectKeys(machines)]);
  const scopeById = new Map<string, string>();
  for (const machine of machines) {
    if (machine.transport === 'demo') continue;
    if (machine.transport === 'tailcat') {
      const token = tokens.get(machine.id);
      if (token !== undefined) scopeById.set(machine.id, token);
    } else {
      const scope = sshProofScope(machine);
      if (scope !== null) scopeById.set(machine.id, scope);
    }
  }
  // Records under different addresses are one computer when earlier connects proved it or an
  // SSH/Tailscale entry fetched the same Easy Connect server keys from the computer itself
  // (provenComputer.ts, computerIdentity.ts).
  const proofs = await loadMachineProofs((id) => scopeById.get(id) ?? null);
  return dedupeMachineRecords(
    machines,
    (id) => tokens.get(id) ?? null,
    (id) => {
      const proven = proofs[id]?.keys ?? [];
      const saved = sshKeys.get(id) ?? [];
      return saved.length === 0 ? proven : [...new Set([...proven, ...saved])];
    },
    (id) => proofs[id]?.connectedAt ?? null,
  );
}

async function healDuplicateComputers(
  machines: MachineRecord[],
  cleanSig?: string,
): Promise<{ machines: MachineRecord[]; merged: boolean }> {
  try {
    const found = await findDuplicateComputerMerges(machines);
    if (found === null) return { machines, merged: false };
    const { machines: dedupedRaw, merges } = found;
    if (merges.length === 0) {
      if (cleanSig !== undefined) void AsyncStorage.setItem(CLEAN_HEAL_SIG_KEY, cleanSig).catch(() => undefined);
      return { machines, merged: false };
    }
    const byId = new Map(machines.map((machine) => [machine.id, machine] as const));
    const deduped = [...dedupedRaw];
    for (const merge of merges) {
      const survivorIndex = deduped.findIndex((machine) => machine.id === merge.survivorId);
      const survivor = survivorIndex >= 0 ? deduped[survivorIndex] : undefined;
      if (survivor === undefined || survivor.transport === 'tailcat') continue;
      const staleRecords = merge.staleIds
        .map((id) => byId.get(id))
        .filter((entry): entry is MachineRecord => entry !== undefined);
      const adopted = await adoptEasyConnectRoute(survivor, staleRecords);
      if (adopted !== null) {
        deduped[survivorIndex] = {
          ...survivor,
          easyConnectPairedAt: adopted.easyConnectPairedAt,
          ...(adopted.deviceId !== undefined && survivor.deviceId === undefined ? { deviceId: adopted.deviceId } : {}),
        };
      }
    }
    const renames = new Map<string, string>();
    for (const merge of merges) for (const staleId of merge.staleIds) renames.set(staleId, merge.survivorId);
    // Data first: if the app stops halfway, the duplicates are still saved and the next launch redoes it.
    // What a dropped record proved and its per-machine native link key go with it instead of moving to
    // the kept one (provenComputer.ts, easyConnectLinkKeyState.ts).
    await migrateMachineData(
      AsyncStorage,
      renames,
      new Set([MACHINES_STORAGE_KEY, PROVEN_SERVER_KEYS_STORAGE_KEY, EASY_CONNECT_LINK_KEYS_STORAGE_KEY]),
    );
    await AsyncStorage.setItem(MACHINES_STORAGE_KEY, JSON.stringify(deduped));
    // Drop preloaded startup keys so downstream stores read migrated values fresh from AsyncStorage.
    clearStartupStorageCache();
    invalidateStorageKeyCache();
    void AsyncStorage.removeItem(CLEAN_HEAL_SIG_KEY).catch(() => undefined);
    await Promise.all([...renames.keys()].map((staleId) => deleteAllCredentials(staleId)));
    await forgetProvenServerKeys([...renames.keys()]);
    await forgetRegisteredLinkKeys([...renames.keys()]);
    for (const merge of merges) {
      const survivor = deduped.find((machine) => machine.id === merge.survivorId);
      logAppEvent(
        survivor !== undefined && survivor.transport !== 'tailcat'
          ? `Easy Connect: merged duplicate Easy Connect entry ${merge.staleIds.join(', ')} into ${merge.survivorId}`
          : `Easy Connect: merged ${merge.staleIds.join(', ')} into ${merge.survivorId}, the entry for that computer whose own login worked last`,
      );
      await noteDuplicateEntries(merge.survivorId, 'merged', merge.staleIds);
    }
    return { machines: deduped, merged: true };
  } catch {
    // A failed heal leaves the records as they were; the next launch tries again.
    return { machines, merged: false };
  }
}

async function loadPersistedMachines(): Promise<MachineRecord[]> {
  try {
    const raw = await readStartupKey(MACHINES_STORAGE_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isMachineRecord);
  } catch {
    return [];
  }
}

function persistMachines(machines: MachineRecord[]): void {
  void AsyncStorage.setItem(MACHINES_STORAGE_KEY, JSON.stringify(machines));
}

export const useMachinesStore = create<MachinesState>()((set, get) => ({
  hydrated: false,
  machines: [],
  selectedMachineId: null,

  hydrate: async () => {
    if (get().hydrated) return;
    const loaded = await loadPersistedMachines();
    const normalizeDemo = (list: MachineRecord[]) =>
      list.map((machine) =>
        isDemoMachine(machine) && (machine.name !== DEMO_MACHINE_NAME || machine.computerName !== DEMO_MACHINE_NAME)
          ? { ...machine, name: DEMO_MACHINE_NAME, computerName: DEMO_MACHINE_NAME }
          : machine,
      );
    const nonDemoCount = loaded.filter((machine) => machine.transport !== 'demo').length;
    const needsHealCheck = nonDemoCount > 1 && loaded.some((machine) => machine.transport === 'tailcat');
    let healed = loaded;
    let deferredHeal = false;
    if (needsHealCheck) {
      const [savedSig, proofsRaw] = await Promise.all([
        readStartupKey(CLEAN_HEAL_SIG_KEY).catch(() => null),
        readStartupKey(PROVEN_SERVER_KEYS_STORAGE_KEY).catch(() => null),
      ]);
      const currentSig = cleanHealSignature(loaded, proofsRaw);
      if (savedSig === currentSig) {
        // Exact same machine list and server proofs already healed clean on a prior launch:
        // hydrate immediately without blocking first paint on SecureStore decrypts, and verify quietly after paint.
        deferredHeal = true;
      } else {
        healed = (await healDuplicateComputers(loaded, currentSig)).machines;
      }
    }
    // The demo record carries its name, so one saved as "Demo computer" takes the current name.
    const machines = normalizeDemo(healed);
    // Read after the heal, which may have moved the selection to the record it kept.
    const selectedId = await readStartupKey(SELECTED_MACHINE_STORAGE_KEY);
    const selectedMachineId = resolveSelectedMachineId(machines, selectedId);
    set({ hydrated: true, machines, selectedMachineId });
    if (deferredHeal) {
      setTimeout(() => {
        const current = get().machines;
        // Read-only safety check: if external Keychain/SecureStore changes ever introduced duplicates
        // without invalidating `CLEAN_HEAL_SIG_KEY`, clear the cached signature so the next launch
        // runs synchronous pre-connect heal before tunnels start or downstream stores hydrate.
        void findDuplicateComputerMerges(current)
          .then((found) => {
            if (get().machines !== current) return;
            if (found !== null && found.merges.length > 0) {
              clearCleanHealSignature();
            }
          })
          .catch(() => undefined);
      }, 1_500);
    }
  },

  addMachine: async (input) => {
    const { machines } = get();
    const errors = await validateInput(machines, input, null);
    if (errors !== null) return { ok: false, errors };
    const normalized = normalizedInput(input);
    const id = generateMachineId();
    const machine: MachineRecord = {
      id,
      name: normalized.name,
      host: normalized.transport === 'tailcat' ? tailcatSyntheticHost(id) : normalized.host,
      username: normalized.username,
      port: normalized.port as number,
      savePassword: normalized.savePassword,
      transport: normalized.transport,
      lastConnectedAt: null,
      ...pairingFieldsOf(input),
      ...tailscaleSshOf(input),
    };
    await persistPassword(machine.id, normalized.savePassword, normalized.password);
    await persistTailcatToken(machine.id, normalized.transport, normalized.tailcatToken);
    const nextMachines = [...get().machines, machine];
    const selectedMachineId = get().selectedMachineId ?? machine.id;
    clearCleanHealSignature();
    set({ machines: nextMachines, selectedMachineId });
    persistMachines(nextMachines);
    persistSelectedMachineId(selectedMachineId);
    return { ok: true, machine };
  },

  updateMachine: async (id, input) => {
    const { machines } = get();
    const existing = machines.find((machine) => machine.id === id);
    if (existing === undefined || isMachineBeingRemoved(id)) {
      return {
        ok: false,
        errors: { general: MachineCopy.validation.general },
      };
    }
    const errors = await validateInput(machines, input, id);
    if (errors !== null) return { ok: false, errors };
    const normalized = normalizedInput(input);
    const edited: MachineRecord = {
      ...existing,
      name: normalized.name,
      // The synthetic identity is derived from the id, so it survives edits and
      // is re-derived identically when an ssh machine is switched to tailcat.
      host: normalized.transport === 'tailcat' ? tailcatSyntheticHost(existing.id) : normalized.host,
      username: normalized.username,
      port: normalized.port as number,
      savePassword: normalized.savePassword,
      transport: normalized.transport,
      ...pairingFieldsOf(input),
      ...tailscaleSshOf(input),
    };
    /*
     * CDXC:RemotePairing 2026-11-12 DECISION:
     * Coordinator, for the user: "drop the Easy Connect route when a Tailscale entry's host changes".
     * Its Easy Connect key, addresses and pairing belong to the computer at the address before; a new
     * address may be another computer, so the entry goes back to Tailscale only (it pairs for Easy
     * Connect again on its next sign-in), and a connect still running under the route is ended.
     */
    const { easyConnectPairedAt: routePairedAt, ...withoutRoute } = edited;
    const routeGone = routePairedAt !== undefined && (edited.transport === 'tailcat' || edited.host !== existing.host);
    const machine: MachineRecord = routeGone ? withoutRoute : edited;
    const sshTargetChanged =
      existing.transport !== 'tailcat' &&
      (edited.transport === 'tailcat' ||
        edited.host.trim().toLowerCase() !== existing.host.trim().toLowerCase() ||
        edited.port !== existing.port);
    if (routeGone) {
      notePairingChanged(machine.id);
      await Promise.all([
        setEasyConnectSshKey(machine.id, ''),
        setEasyConnectPublicKey(machine.id, ''),
        setEasyConnectAddresses(machine.id, ''),
      ]);
      logAppEvent(`Easy Connect: ${machine.id} got another address; its Easy Connect route was dropped`);
    } else if (sshTargetChanged) {
      // Even without an Easy Connect route yet, cached addresses and proofs belonged to the host before.
      await setEasyConnectAddresses(machine.id, '');
    }
    await persistPassword(machine.id, normalized.savePassword, normalized.password);
    /*
     * CDXC:RemotePairing 2026-11-11 WHY:
     * A record given an address with another key (paired again, its address edited) or another
     * transport may now be a different computer. What it proved before is void (provenComputer.ts),
     * and the address list it holds is the other computer's: it goes first, so no connect can
     * dial the computer before under the pairing after. Pairing saves the new list right after
     * this; an edit gets one at the next connect.
     */
    const addressBefore = await getTailcatToken(machine.id);
    const addressAfter =
      normalized.transport !== 'tailcat'
        ? null
        : normalized.tailcatToken.length > 0
          ? normalized.tailcatToken
          : addressBefore;
    const keyOf = (address: string | null): string | null => (address === null ? null : tailcatServerKey(address));
    const computerMayDiffer = keyOf(addressBefore) !== keyOf(addressAfter) || sshTargetChanged;
    // First of all: a connect still running under the address before is ended, and nothing it
    // brings back is saved onto this entry any more (machines/pairingEpoch.ts).
    if (computerMayDiffer) notePairingChanged(machine.id);
    if (computerMayDiffer) await setEasyConnectAddresses(machine.id, '');
    await persistTailcatToken(machine.id, normalized.transport, normalized.tailcatToken);
    if (computerMayDiffer) await forgetProvenServerKeys([machine.id]);
    const nextMachines = get().machines.map((entry) => (entry.id === id ? machine : entry));
    clearCleanHealSignature();
    set({ machines: nextMachines });
    persistMachines(nextMachines);
    return { ok: true, machine };
  },

  addDemoComputer: () => {
    const current = get().machines;
    const existing = current.find((machine) => isDemoMachine(machine));
    if (existing !== undefined) {
      const machines =
        existing.disabled === true
          ? current.map((machine) => (machine.id === existing.id ? { ...machine, disabled: false } : machine))
          : current;
      set({ machines, selectedMachineId: existing.id });
      persistMachines(machines);
      persistSelectedMachineId(existing.id);
      return { ...existing, disabled: false };
    }
    const machine = demoMachineRecord();
    const machines = [...current, machine];
    set({ machines, selectedMachineId: machine.id });
    persistMachines(machines);
    persistSelectedMachineId(machine.id);
    return machine;
  },

  removeMachine: async (id) => {
    if (id === DEMO_MACHINE_ID || isDemoMachine(get().machines.find((machine) => machine.id === id))) {
      resetDemoWorld();
    }
    notePairingChanged(id);
    // A Save already writing for this computer finishes first, so nothing it writes outlives the delete.
    const endRemoval = beginMachineRemoval(id);
    try {
      await machineWritesSettled(id);
      await deleteAllCredentials(id);
    } finally {
      endRemoval();
    }
    await forgetProvenServerKeys([id]);
    const nextMachines = get().machines.filter((machine) => machine.id !== id);
    const selectedMachineId = resolveSelectedMachineId(
      nextMachines,
      get().selectedMachineId === id ? null : get().selectedMachineId,
    );
    clearCleanHealSignature();
    set({ machines: nextMachines, selectedMachineId });
    persistMachines(nextMachines);
    persistSelectedMachineId(selectedMachineId);
  },

  setMachineDisabled: (id, disabled) => {
    const nextMachines = get().machines.map((machine) => (machine.id === id ? { ...machine, disabled } : machine));
    // Hiding the machine the drawer is showing hands the drawer to the next
    // enabled one, so the Sessions screen never renders a hidden machine.
    const selectedMachineId = resolveSelectedMachineId(nextMachines, get().selectedMachineId);
    set({ machines: nextMachines, selectedMachineId });
    persistMachines(nextMachines);
    persistSelectedMachineId(selectedMachineId);
  },

  /**
   * CDXC:RemoteMachines 2026-10-17 DECISION:
   * User: "allow rearranging the machines that are at the top with move left move right in the extra options (shown when i hold on them)". The saved `machines.v1` array order is the tab order (a machine paired later is appended, a removed one drops out), so a move swaps the machine with its neighbour among the visible machines and persists the array. Phone only; the desktop sidebar's machine order is untouched.
   */
  moveMachine: (id, direction) => {
    const current = get().machines;
    const visible = current.filter(isMachineEnabled);
    const from = visible.findIndex((machine) => machine.id === id);
    const neighbour = visible[direction === 'left' ? from - 1 : from + 1];
    if (from < 0 || neighbour === undefined) return;
    const nextMachines = [...current];
    const a = nextMachines.findIndex((machine) => machine.id === id);
    const b = nextMachines.findIndex((machine) => machine.id === neighbour.id);
    [nextMachines[a], nextMachines[b]] = [nextMachines[b]!, nextMachines[a]!];
    set({ machines: nextMachines });
    persistMachines(nextMachines);
  },

  selectMachine: (id) => {
    // A hidden machine is not a Sessions target, so it can never be selected.
    if (id !== null && !get().machines.some((machine) => machine.id === id && isMachineEnabled(machine))) {
      return;
    }
    set({ selectedMachineId: id });
    persistSelectedMachineId(id);
  },

  markConnected: (id) => {
    // Every inventory read that answers lands here, a few times a minute and on each tab change. The time is read by
    // the minute (a 3-minute "connected now" window, "last reached" recency, a chat's offline "last seen"), so a time
    // under `CONNECTED_REFRESH_MS` old stays: no new machine record, no write to storage, no re-render of every screen
    // that reads the machine.
    const current = get().machines.find((machine) => machine.id === id);
    const stamped = current?.lastConnectedAt == null ? Number.NaN : Date.parse(current.lastConnectedAt);
    if (Number.isFinite(stamped) && Date.now() - stamped < CONNECTED_REFRESH_MS) return;
    const nextMachines = get().machines.map((machine) =>
      machine.id === id ? { ...machine, lastConnectedAt: new Date().toISOString() } : machine,
    );
    set({ machines: nextMachines });
    persistMachines(nextMachines);
  },

  setMachineDeviceId: (id, deviceId) => {
    const nextMachines = get().machines.map((machine) => {
      if (machine.id !== id) return machine;
      const { deviceId: _old, ...rest } = machine;
      return deviceId === undefined ? rest : { ...rest, deviceId, pairedAt: new Date().toISOString() };
    });
    set({ machines: nextMachines });
    persistMachines(nextMachines);
  },
  setEasyConnectRoute: (id, pairedAt) => {
    const nextMachines = get().machines.map((machine) => {
      if (machine.id !== id) return machine;
      const { easyConnectPairedAt: _old, ...rest } = machine;
      return pairedAt === null ? rest : { ...rest, easyConnectPairedAt: pairedAt };
    });
    set({ machines: nextMachines });
    persistMachines(nextMachines);
  },
}));

/** `machineName` of a saved computer by its id, for a sentence; "the computer" once the phone no longer has it. */
export function machineNameById(machineId: string): string {
  const machine = useMachinesStore.getState().machines.find((entry) => entry.id === machineId);
  return machine !== undefined ? machineName(machine) : 'the computer';
}

/** Convenience selector for the currently selected machine record. */
export function selectedMachine(state: Pick<MachinesState, 'machines' | 'selectedMachineId'>): MachineRecord | null {
  if (state.selectedMachineId === null) return null;
  return state.machines.find((machine) => machine.id === state.selectedMachineId) ?? null;
}
