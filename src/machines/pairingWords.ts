/**
 * Pairing v2 (GitHub #495): the three words this phone and the computer both show while the phone
 * waits for approval. The phone works them out itself from the QR's one-time nonce and its own
 * device key, so a computer (or anything between) that shows other words is not the one this phone
 * is pairing with.
 *
 * Port of `packages/gx-protocol/src/pairing.rs`: the same bytes, the same 256 words in the same
 * order; change both together.
 */

import { sha256 } from './sha256';

export const PAIRING_WORDS_DOMAIN = 'ghostex-pairing-words-v1';
export const PAIRING_PIN_DOMAIN = 'ghostex-pairing-pin-v1';
export const PAIRING_PIN_LENGTH = 6;
/** What a computer from 13.7.0 until the PIN of six shows: the first ones of the same PIN. */
export const SHORT_PAIRING_PIN_LENGTH = 4;
/** 31 unambiguous uppercase alphanumeric characters (skips 0/O/1/I/L). Matches packages/gx-protocol/src/pairing.rs. */
export const PAIRING_PIN_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const PAIRING_STATUS_DOMAIN = 'ghostex-pairing-status-v1';
export const DEVICE_TOKEN_RENEW_DOMAIN = 'ghostex-device-token-v1';

/** 256 words, one per byte value. Never reorder or edit: the computer's copy must match. */
export const PAIRING_WORDS: readonly string[] = [
  'acorn', 'actor', 'agent', 'alarm', 'album', 'alley', 'amber', 'anchor', 'angle', 'ankle',
  'apple', 'apron', 'arch', 'arrow', 'aspen', 'atlas', 'attic', 'autumn', 'avocado', 'badge',
  'bagel', 'baker', 'bamboo', 'banana', 'banjo', 'barn', 'basket', 'beach', 'beacon', 'beard',
  'beaver', 'bell', 'berry', 'bicycle', 'bison', 'blanket', 'blossom', 'boat', 'bonfire', 'book',
  'bottle', 'bread', 'brick', 'bridge', 'broom', 'bubble', 'bucket', 'buffalo', 'butter', 'button',
  'cabin', 'cactus', 'camel', 'camera', 'candle', 'canoe', 'canyon', 'carpet', 'carrot', 'castle',
  'cedar', 'cello', 'chair', 'cherry', 'chess', 'chimney', 'circle', 'clock', 'cloud', 'clover',
  'cobalt', 'coconut', 'comet', 'compass', 'copper', 'coral', 'cotton', 'cougar', 'cradle', 'crane',
  'crayon', 'cricket', 'crown', 'cup', 'daisy', 'dancer', 'desert', 'diamond', 'dolphin', 'donkey',
  'dragon', 'drum', 'eagle', 'easel', 'echo', 'elbow', 'elephant', 'elm', 'ember', 'engine',
  'falcon', 'feather', 'fern', 'fiddle', 'field', 'flag', 'flamingo', 'flute', 'forest', 'fossil',
  'fountain', 'fox', 'garden', 'garlic', 'gecko', 'ginger', 'giraffe', 'glacier', 'globe', 'goat',
  'grape', 'guitar', 'hammer', 'harbor', 'harp', 'hazel', 'helmet', 'heron', 'hill', 'honey',
  'horizon', 'hornet', 'igloo', 'iris', 'island', 'ivory', 'jacket', 'jaguar', 'jasmine', 'jelly',
  'jigsaw', 'juniper', 'kayak', 'kettle', 'kitten', 'kiwi', 'koala', 'ladder', 'lagoon', 'lamp',
  'lantern', 'lemon', 'leopard', 'lettuce', 'lily', 'lion', 'lizard', 'lobster', 'locket', 'lotus',
  'magnet', 'mango', 'maple', 'marble', 'meadow', 'melon', 'meteor', 'mirror', 'mitten', 'monkey',
  'moose', 'mosaic', 'muffin', 'mushroom', 'napkin', 'nectar', 'needle', 'nest', 'nutmeg', 'oasis',
  'ocean', 'olive', 'onion', 'orange', 'orbit', 'orchid', 'otter', 'owl', 'oyster', 'paddle',
  'palace', 'panda', 'parrot', 'peach', 'peanut', 'pearl', 'pebble', 'pelican', 'pencil', 'pepper',
  'piano', 'pillow', 'pine', 'planet', 'plum', 'pocket', 'pony', 'poppy', 'potato', 'pumpkin',
  'puzzle', 'quartz', 'quilt', 'rabbit', 'radish', 'rainbow', 'raven', 'ribbon', 'river', 'robin',
  'rocket', 'saddle', 'salmon', 'sapphire', 'scarf', 'seagull', 'shell', 'silver', 'sparrow', 'spider',
  'spoon', 'squirrel', 'star', 'stone', 'sunset', 'swan', 'teapot', 'tiger', 'tomato', 'tractor',
  'trumpet', 'tulip', 'turtle', 'umbrella', 'valley', 'velvet', 'violin', 'volcano', 'wagon', 'walnut',
  'whale', 'willow', 'window', 'wizard', 'yogurt', 'zebra',
];

/** `ghostex-pairing-words-v1\n<nonce>\n<devicePublicKey>`, UTF-8, no trailing newline. */
export function pairingWordsInput(nonce: string, devicePublicKey: string): string {
  return `${PAIRING_WORDS_DOMAIN}\n${nonce}\n${devicePublicKey}`;
}

/** The three words for a digest: its first three bytes, each an index into `PAIRING_WORDS`. */
export function pairingMatchWords(digest: Uint8Array): string[] {
  return Array.from(digest.slice(0, 3), (byte) => PAIRING_WORDS[byte] ?? '');
}

/** The words for the QR's nonce and this phone's device public key (base64, as sent). */
export function matchWords(nonce: string, devicePublicKey: string): string[] {
  return pairingMatchWords(sha256(new TextEncoder().encode(pairingWordsInput(nonce, devicePublicKey))));
}

/** `ghostex-pairing-pin-v1\n<nonce>\n<devicePublicKey>`, UTF-8, no trailing newline. */
export function pairingPinInput(nonce: string, devicePublicKey: string): string {
  return `${PAIRING_PIN_DOMAIN}\n${nonce}\n${devicePublicKey}`;
}

/** The PIN: one character for each of the first six big-endian u32 chunks of the SHA-256. */
export function pairingMatchPin(digest: Uint8Array): string {
  const len = PAIRING_PIN_ALPHABET.length;
  let out = '';
  for (let i = 0; i < PAIRING_PIN_LENGTH; i++) {
    const base = i * 4;
    const word =
      ((digest[base] ?? 0) * 16777216 +
        (((digest[base + 1] ?? 0) << 16) | ((digest[base + 2] ?? 0) << 8) | (digest[base + 3] ?? 0))) >>>
      0;
    out += PAIRING_PIN_ALPHABET[word % len] ?? '';
  }
  return out;
}

/** The PIN for the QR's nonce and this phone's device public key (base64, as sent). */
export function matchPin(nonce: string, devicePublicKey: string): string {
  return pairingMatchPin(sha256(new TextEncoder().encode(pairingPinInput(nonce, devicePublicKey))));
}

/** Whether `theirs`, the computer's PIN, is `ours`: whole, or its first four from an older Ghostex. */
export function samePin(ours: string, theirs: string): boolean {
  return ours.length === PAIRING_PIN_LENGTH && (theirs === ours || theirs === ours.slice(0, SHORT_PAIRING_PIN_LENGTH));
}

/** What a pending phone signs to ask for its status. */
export function pairingStatusPayload(pendingId: string, timestampMs: number): string {
  return `${PAIRING_STATUS_DOMAIN}\n${pendingId}\n${Math.trunc(timestampMs)}`;
}

/** What a paired phone signs to renew its device token. */
export function deviceTokenRenewPayload(deviceId: string, timestampMs: number): string {
  return `${DEVICE_TOKEN_RENEW_DOMAIN}\n${deviceId}\n${Math.trunc(timestampMs)}`;
}

/** Whether two word lists are the same words in the same order. */
export function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, index) => word === b[index]);
}
