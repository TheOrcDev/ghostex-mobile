/**
 * What this phone brings to every computer of its owner's: who it is and the keys it signs in with, signed with its
 * device key. It keeps the same SSH key for good, apart from the one each pairing makes.
 * SEE-ALSO: `Card` in packages/pair-route/src/phones.rs in the Ghostex repo.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { GhostexNative } from '../../modules/ghostex-native/src';
import { APPROVER_KEY_ALGORITHM, approverKeyPublic, hasApproverKey } from '../security/approverKey';
import { readPublicKey, readSshKey, setPublicKey, setSshKey } from './credentials';
import { deviceKeyPublic, deviceKeySign } from './deviceKey';
import { pairingDeviceName } from './pairing';

const CARD_DOMAIN = 'ghostex-phone-card-v1';
const STORAGE_KEY = 'phoneCard.v1';
/** Where the secure store keeps the card's SSH key, in place of a computer's id. */
const KEY_OWNER = 'all-computers';
const SSH_KEY_COMMENT = 'ghostex-mobile';

/** `body` is the exact text that was signed. */
export type SignedCard = { body: string; signature: string };

type Details = {
  deviceKey: string;
  name: string;
  platform: 'ios' | 'android';
  sshKey: string;
  easyKey?: string;
  approverKey?: { algorithm: string; publicKey: string };
};

/** The SSH key this phone signs in with on the computers it didn't pair with itself; made on first use. */
export async function cardSshKey(): Promise<{ privateKey: string; publicKey: string }> {
  // These throw when the secure store can't be read, so a key that is there is never replaced.
  const [privateKey, publicKey] = await Promise.all([readSshKey(KEY_OWNER), readPublicKey(KEY_OWNER)]);
  if (privateKey !== null && publicKey !== null) return { privateKey, publicKey };
  const key = await GhostexNative.generateSshKey('ed25519', SSH_KEY_COMMENT);
  await Promise.all([setSshKey(KEY_OWNER, key.privateKey), setPublicKey(KEY_OWNER, key.publicKey)]);
  return { privateKey: key.privateKey, publicKey: key.publicKey };
}

async function details(): Promise<Details> {
  const [deviceKey, ssh, easyKey, approver] = await Promise.all([
    deviceKeyPublic(),
    cardSshKey(),
    GhostexNative.tailcatClientPublicKey().catch(() => null),
    hasApproverKey() ? approverKeyPublic().catch(() => null) : null,
  ]);
  return {
    deviceKey,
    name: pairingDeviceName(),
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    sshKey: ssh.publicKey.trim(),
    ...(easyKey === null ? {} : { easyKey }),
    ...(approver === null ? {} : { approverKey: { algorithm: APPROVER_KEY_ALGORITHM, publicKey: approver } }),
  };
}

let making: Promise<SignedCard> | null = null;

/** This phone's card: the saved one while everything on it still holds, else a new one. */
export function phoneCard(): Promise<SignedCard> {
  making ??= make().finally(() => {
    making = null;
  });
  return making;
}

async function make(): Promise<SignedCard> {
  const now = await details();
  const text = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
  let last = 0;
  try {
    const saved = JSON.parse(text ?? 'null') as SignedCard | null;
    if (saved !== null) {
      const { n, ...was } = JSON.parse(saved.body) as Details & { n: number };
      if (JSON.stringify(was) === JSON.stringify(now)) return saved;
      last = n;
    }
  } catch {
    // Unreadable: a new one takes its place.
  }
  const body = JSON.stringify({ ...now, n: Math.max(last + 1, Date.now()) });
  const card = { body, signature: await deviceKeySign(`${CARD_DOMAIN}\n${body}`) };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(card)).catch(() => undefined);
  return card;
}
