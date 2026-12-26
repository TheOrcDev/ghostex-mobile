/**
 * Machine credential storage.
 * - Saved credentials live in the platform secure store (Keychain/Keystore via
 *   expo-secure-store), keyed `machine.<id>.password` / `.sshkey` /
 *   `.passphrase` / `.publickey` / `.tailcattoken` / `.apitoken` / `.easyconnectaddresses`, and for a
 *   Tailscale or SSH computer's second route `.ecsshkey` / `.ecpublickey` (`easyConnectRoute.ts`).
 * - Passwords entered with savePassword=false live only in an in-memory map
 *   for this app run.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import type { SshConfig } from '../../modules/ghostex-native/src';
import { useSettingsStore } from '../settings/store';

/** AsyncStorage key caching the last clean duplicate-computer heal signature (`machines/store.ts`). */
export const CLEAN_HEAL_SIG_KEY = 'machines.cleanHealSig.v1';

/** Invalidates the cached clean-heal signature so the next launch runs full pre-connect deduplication. */
export function clearCleanHealSignature(): void {
  void AsyncStorage.removeItem(CLEAN_HEAL_SIG_KEY).catch(() => undefined);
}

type CredentialKind =
  | 'password'
  | 'sshkey'
  | 'passphrase'
  | 'publickey'
  | 'tailcattoken'
  | 'apitoken'
  | 'apitokenexpires'
  | 'easyconnectaddresses'
  | 'ecsshkey'
  | 'ecpublickey'
  | 'before';

/**
 * How the phone reaches a machine. `ssh` (or absent) dials host:port directly;
 * `tailcat` tunnels to the pairing token's peer and dials the machine's SSH
 * port on it, with host:port kept as the stable host-key identity.
 */
export type MachineTransport = 'ssh' | 'tailcat' | 'demo';

function credentialKey(machineId: string, kind: CredentialKind): string {
  return `machine.${machineId}.${kind}`;
}

/** Session-only passwords for machines with savePassword=false. */
const sessionPasswords = new Map<string, string>();
/**
 * Write-through in-memory cache of SecureStore reads (both values and confirmed `null` misses).
 * Eliminates repeated Keychain/Keystore decrypts across startup, connect, and polling while
 * never caching transient SecureStore read errors.
 */
const credentialCache = new Map<string, string | null>();
const credentialInFlight = new Map<string, Promise<string | null>>();
const credentialWriteVersion = new Map<string, number>();

function bumpCredentialVersion(key: string): number {
  const next = (credentialWriteVersion.get(key) ?? 0) + 1;
  credentialWriteVersion.set(key, next);
  credentialInFlight.delete(key);
  return next;
}

async function fetchAndCacheCredential(key: string): Promise<string | null> {
  if (credentialCache.has(key)) return credentialCache.get(key) ?? null;
  const inflight = credentialInFlight.get(key);
  if (inflight !== undefined) return inflight;
  const startVersion = credentialWriteVersion.get(key) ?? 0;
  const request = SecureStore.getItemAsync(key)
    .then((value) => {
      if ((credentialWriteVersion.get(key) ?? 0) === startVersion) {
        credentialCache.set(key, value);
      }
      return value;
    })
    .finally(() => {
      if (credentialInFlight.get(key) === request) credentialInFlight.delete(key);
    });
  credentialInFlight.set(key, request);
  return request;
}

export function setSessionPassword(machineId: string, password: string): void {
  if (password.length === 0) sessionPasswords.delete(machineId);
  else sessionPasswords.set(machineId, password);
}

export function getSessionPassword(machineId: string): string | null {
  return sessionPasswords.get(machineId) ?? null;
}

export function clearSessionPassword(machineId: string): void {
  sessionPasswords.delete(machineId);
}

export function clearAllSessionPasswords(): void {
  sessionPasswords.clear();
}

async function getCredential(machineId: string, kind: CredentialKind): Promise<string | null> {
  try {
    return await fetchAndCacheCredential(credentialKey(machineId, kind));
  } catch {
    return null;
  }
}

/**
 * CDXC:MachineCredentials 2026-11-27 WHY:
 * Security review finding 3: `getCredential` reads a failed secure-store read as "no entry", so the
 * form showed "None" and offered Generate over a key that was there. These reads throw instead, so a
 * caller can tell "nothing stored" (null) from "could not read" (an error).
 */
async function readCredential(machineId: string, kind: CredentialKind): Promise<string | null> {
  const value = await fetchAndCacheCredential(credentialKey(machineId, kind));
  return value === null || value.length === 0 ? null : value;
}

/** The stored public key, null when there is none; throws when the secure store can't be read. */
export function readPublicKey(machineId: string): Promise<string | null> {
  return readCredential(machineId, 'publickey');
}

/** The stored private key, null when there is none; throws when the secure store can't be read. */
export function readSshKey(machineId: string): Promise<string | null> {
  return readCredential(machineId, 'sshkey');
}

/** The stored key passphrase, null when there is none; throws when the secure store can't be read. */
export function readPassphrase(machineId: string): Promise<string | null> {
  return readCredential(machineId, 'passphrase');
}

/** Deletes the stored key, its public key and its passphrase; throws when the secure store refuses. */
export async function removeSshKey(machineId: string): Promise<void> {
  await Promise.all(
    (['sshkey', 'publickey', 'passphrase'] as const).map(async (kind) => {
      const key = credentialKey(machineId, kind);
      const startVersion = bumpCredentialVersion(key);
      credentialCache.delete(key);
      await SecureStore.deleteItemAsync(key);
      if (credentialWriteVersion.get(key) === startVersion) {
        bumpCredentialVersion(key);
        credentialCache.set(key, null);
      } else {
        credentialCache.delete(key);
        credentialInFlight.delete(key);
      }
    }),
  );
}

async function setCredential(machineId: string, kind: CredentialKind, value: string): Promise<void> {
  if (value.length === 0) {
    await deleteCredential(machineId, kind);
    return;
  }
  const key = credentialKey(machineId, kind);
  const startVersion = bumpCredentialVersion(key);
  credentialCache.delete(key);
  await SecureStore.setItemAsync(key, value);
  if (credentialWriteVersion.get(key) === startVersion) {
    // Bump again right before committing so any read started during `setItemAsync` cannot
    // resolve afterward with the pre-write value and poison `credentialCache`.
    bumpCredentialVersion(key);
    credentialCache.set(key, value);
  } else {
    credentialCache.delete(key);
    credentialInFlight.delete(key);
  }
}

async function deleteCredential(machineId: string, kind: CredentialKind): Promise<void> {
  const key = credentialKey(machineId, kind);
  const startVersion = bumpCredentialVersion(key);
  credentialCache.delete(key);
  try {
    await SecureStore.deleteItemAsync(key);
    if (credentialWriteVersion.get(key) === startVersion) {
      bumpCredentialVersion(key);
      credentialCache.set(key, null);
    } else {
      credentialCache.delete(key);
      credentialInFlight.delete(key);
    }
  } catch {
    // Missing entries are fine; drop from cache rather than assuming null on a transient error.
    if (credentialWriteVersion.get(key) === startVersion) {
      bumpCredentialVersion(key);
    }
    credentialCache.delete(key);
    credentialInFlight.delete(key);
  }
}

export function getSavedPassword(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'password');
}

export function setSavedPassword(machineId: string, password: string): Promise<void> {
  return setCredential(machineId, 'password', password);
}

export function deleteSavedPassword(machineId: string): Promise<void> {
  return deleteCredential(machineId, 'password');
}

export function getSshKey(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'sshkey');
}

export function setSshKey(machineId: string, privateKey: string): Promise<void> {
  return setCredential(machineId, 'sshkey', privateKey);
}

export function getPassphrase(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'passphrase');
}

export function setPassphrase(machineId: string, passphrase: string): Promise<void> {
  return setCredential(machineId, 'passphrase', passphrase);
}

export function getPublicKey(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'publickey');
}

export function setPublicKey(machineId: string, publicKey: string): Promise<void> {
  return setCredential(machineId, 'publickey', publicKey);
}

export function getTailcatToken(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'tailcattoken');
}

export function setTailcatToken(machineId: string, token: string): Promise<void> {
  clearCleanHealSignature();
  return setCredential(machineId, 'tailcattoken', token);
}

/**
 * The phone's own gxserver API token for an Easy Connect machine, from `/api/pairDevice`. Removing
 * the phone from the computer's Paired devices revokes it (CDXC:RemotePairing 2026-10-25 in
 * server/src/auth.rs). Machines paired before it, and SSH or Tailscale machines, have none.
 */
export function getDeviceApiToken(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'apitoken');
}

export function setDeviceApiToken(machineId: string, token: string): Promise<void> {
  return setCredential(machineId, 'apitoken', token);
}

/**
 * When the device token lapses (milliseconds since the epoch, as text). Pairing v2 tokens are bound
 * to this phone's device key and renewed with it (`deviceToken.ts`); empty for an older token.
 */
export function getDeviceTokenExpiresAt(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'apitokenexpires');
}

export function setDeviceTokenExpiresAt(machineId: string, expiresAtMs: string): Promise<void> {
  return setCredential(machineId, 'apitokenexpires', expiresAtMs);
}

/**
 * Every Easy Connect address the computer gave this phone (`easyConnectAddresses.ts`), as JSON. The
 * address saved at pairing (`tailcattoken`) is kept apart and never rewritten from this list.
 */
export function getEasyConnectAddresses(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'easyconnectaddresses');
}

export function setEasyConnectAddresses(machineId: string, encoded: string): Promise<void> {
  clearCleanHealSignature();
  return setCredential(machineId, 'easyconnectaddresses', encoded);
}

/**
 * The SSH key a Tailscale or SSH computer's Easy Connect route signs in with: generated for it when the
 * phone pairs over its SSH login (`sshPairing.ts`), and apart from the person's own key (`sshkey`).
 */
export function getEasyConnectSshKey(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'ecsshkey');
}

export function setEasyConnectSshKey(machineId: string, privateKey: string): Promise<void> {
  return setCredential(machineId, 'ecsshkey', privateKey);
}

export function getEasyConnectPublicKey(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'ecpublickey');
}

export function setEasyConnectPublicKey(machineId: string, publicKey: string): Promise<void> {
  return setCredential(machineId, 'ecpublickey', publicKey);
}

/** What this phone signed in with before it tried what another computer said (`groupTry.ts`), as JSON. */
export function getCredentialsBefore(machineId: string): Promise<string | null> {
  return getCredential(machineId, 'before');
}

export function setCredentialsBefore(machineId: string, encoded: string): Promise<void> {
  return setCredential(machineId, 'before', encoded);
}

/** Remove every stored credential for a machine (used when deleting it). */
export async function deleteAllCredentials(machineId: string): Promise<void> {
  clearCleanHealSignature();
  clearSessionPassword(machineId);
  await Promise.all([
    deleteCredential(machineId, 'password'),
    deleteCredential(machineId, 'sshkey'),
    deleteCredential(machineId, 'passphrase'),
    deleteCredential(machineId, 'publickey'),
    deleteCredential(machineId, 'tailcattoken'),
    deleteCredential(machineId, 'apitoken'),
    deleteCredential(machineId, 'apitokenexpires'),
    deleteCredential(machineId, 'easyconnectaddresses'),
    deleteCredential(machineId, 'ecsshkey'),
    deleteCredential(machineId, 'ecpublickey'),
    deleteCredential(machineId, 'before'),
  ]);
}

/** Session-only password wins over the saved one. */
export async function resolvePassword(machineId: string): Promise<string | null> {
  const sessionPassword = getSessionPassword(machineId);
  if (sessionPassword !== null) return sessionPassword;
  return getSavedPassword(machineId);
}

/** Whether any password (session-only or saved) is available for this machine. */
export async function hasPassword(machineId: string): Promise<boolean> {
  const password = await resolvePassword(machineId);
  return password !== null && password.length > 0;
}

export type MachineConnectionTarget = {
  id: string;
  host: string;
  username: string;
  port: number;
  /** Absent means `ssh`. */
  transport?: MachineTransport;
  /** Tailscale SSH: connect with the "none" auth method and send no password or key. */
  tailscaleSsh?: boolean;
};

/** Build the native SshConfig for a machine from its stored credentials. */
export async function resolveSshConfig(machine: MachineConnectionTarget): Promise<SshConfig> {
  const [password, privateKey, passphrase] = await Promise.all([
    resolvePassword(machine.id),
    getSshKey(machine.id),
    getPassphrase(machine.id),
  ]);
  const { keepAliveEnabled, keepAliveIntervalSec } = useSettingsStore.getState().settings;
  const config: SshConfig = {
    host: machine.host,
    port: machine.port,
    username: machine.username,
    keepAliveEnabled,
    keepAliveIntervalSec,
  };
  if (machine.tailscaleSsh === true) {
    config.authMethod = 'none';
  } else {
    if (password !== null && password.length > 0) config.password = password;
    if (privateKey !== null && privateKey.length > 0) config.privateKey = privateKey;
    if (passphrase !== null && passphrase.length > 0) config.passphrase = passphrase;
  }
  if (machine.transport === 'tailcat') {
    // The synthetic host of a tailcat machine is not routable, so a missing
    // token must surface as an error instead of a bogus direct dial.
    const token = await getTailcatToken(machine.id);
    if (token === null || token.length === 0) {
      throw new Error(
        'No tailcat token is saved for this machine. Edit the machine and paste its pairing token again.',
      );
    }
    config.tailcatToken = token;
  }
  return config;
}
