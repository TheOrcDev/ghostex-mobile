/**
 * The PIN of this phone's ask to use all of its owner's computers.
 *
 * CDXC:RemotePairing 2026-12-26 WHY:
 * The ask goes to the app that approves it through a computer this phone is paired with, which has the phone's card and
 * could make another one with the same PIN if the PIN came from the card alone. So the phone sends only a hash of the
 * card and a random value first, takes the first value the app answers with, and says its own after that. The PIN comes
 * from all three, so nobody in between can know it in time.
 * SEE-ALSO: `phone_ask_commit_input` and `phone_ask_pin_input` in packages/gx-protocol/src/pairing.rs in the Ghostex repo.
 */

import { GhostexNative } from '../../modules/ghostex-native/src';
import { pairingMatchPin } from './pairingWords';
import type { SignedCard } from './phoneCard';
import { sha256 } from './sha256';

const COMMIT_DOMAIN = 'ghostex-phone-ask-commit-v1';
const PIN_DOMAIN = 'ghostex-phone-ask-pin-v1';

const hash = (text: string): Uint8Array => sha256(new TextEncoder().encode(text));
const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** 32 bytes as lowercase hex, like everything the two sides send each other. */
export const isAskValue = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** One ask, until it is answered: `random` leaves this phone only once an app's value is here. */
export type PhoneAsk = { card: SignedCard; random: string; commit: string };

export async function newPhoneAsk(card: SignedCard): Promise<PhoneAsk> {
  // JavaScript has no safe random numbers on the phone. A key the system just made is one.
  const { privateKey } = await GhostexNative.generateSshKey('ed25519', '');
  return phoneAsk(card, hex(hash(privateKey)));
}

export const phoneAsk = (card: SignedCard, random: string): PhoneAsk => ({
  card,
  random,
  commit: hex(hash(`${COMMIT_DOMAIN}\n${random}\n${card.body}`)),
});

/** What the app's card shows once it has this phone's value too. */
export const phoneAskPin = ({ card, random }: PhoneAsk, appRandom: string): string =>
  pairingMatchPin(hash(`${PIN_DOMAIN}\n${random}\n${appRandom}\n${card.body}`));
