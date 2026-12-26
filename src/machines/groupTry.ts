/**
 * Goes on with a computer as another one said (`groupComputers.ts`): with another id, key or address of this phone there.
 *
 * CDXC:RemotePairing 2026-12-26 WHY:
 * What another computer said is no reason to lose the way to this one, so it only counts once that computer itself gave
 * this phone a token for it. Until then what was before is kept in the secure store, all of it, also the Easy Connect
 * route that goes when an address changes, and an app that was closed in between puts it back the next time it looks. The
 * writes run as a Save does (machineWrites.ts), so nothing is written for a computer that is being removed.
 */

import { chatMachineLink } from '../chat/rust/machine-link';
import {
  getCredentialsBefore,
  getDeviceApiToken,
  getDeviceTokenExpiresAt,
  getEasyConnectAddresses,
  getEasyConnectPublicKey,
  getEasyConnectSshKey,
  readPassphrase,
  readPublicKey,
  readSshKey,
  setCredentialsBefore,
  setDeviceApiToken,
  setDeviceTokenExpiresAt,
  setEasyConnectAddresses,
  setEasyConnectPublicKey,
  setEasyConnectSshKey,
  setPassphrase,
  setPublicKey,
  setSshKey,
} from './credentials';
import { awaitDeviceToken, hasDeviceToken } from './deviceToken';
import { runMachineWrites } from './machineWrites';
import { cardSshKey } from './phoneCard';
import { useMachinesStore, type MachineRecord } from './store';

type Address = { host: string; port: number };

/** The same try isn't repeated for so long after it failed: that computer can't be used while it runs. */
const AGAIN_MS = 5 * 60 * 1000;
/** When each try failed. */
const failed = new Map<string, number>();
/** By computer, until when what failed there isn't tried. */
const rests = new Map<string, number>();

/** Until when the last try with the computer `id` rests, if it does. */
export const restsUntil = (id: string): number | undefined => {
  const until = rests.get(id);
  return until !== undefined && until > Date.now() ? until : undefined;
};

/** What the phone had for a computer; only what the try changes. */
type Before = {
  deviceId?: string;
  token: string | null;
  expires: string | null;
  key?: { privateKey: string | null; publicKey: string | null; passphrase: string | null };
  address?: Address & {
    /** The one that is tried. */
    tried: string;
    easyPrivateKey: string | null;
    easyPublicKey: string | null;
    easyAddresses: string | null;
    easyPairedAt?: string;
  };
};

const saved = (id: string): MachineRecord | undefined =>
  useMachinesStore.getState().machines.find((entry) => entry.id === id);

async function whatIs(machine: MachineRecord, key: boolean, to?: Address): Promise<Before> {
  const { id, host, port, deviceId, easyConnectPairedAt } = machine;
  const [token, expires] = await Promise.all([getDeviceApiToken(id), getDeviceTokenExpiresAt(id)]);
  const before: Before = { deviceId, token, expires };
  if (key) {
    // These throw when they can't be read, which ends the try before it starts.
    const [privateKey, publicKey, passphrase] = await Promise.all([
      readSshKey(id),
      readPublicKey(id),
      readPassphrase(id),
    ]);
    before.key = { privateKey, publicKey, passphrase };
  }
  if (to !== undefined) {
    const [easyPrivateKey, easyPublicKey, easyAddresses] = await Promise.all([
      getEasyConnectSshKey(id),
      getEasyConnectPublicKey(id),
      getEasyConnectAddresses(id),
    ]);
    before.address = {
      host,
      port,
      tried: to.host,
      easyPrivateKey,
      easyPublicKey,
      easyAddresses,
      easyPairedAt: easyConnectPairedAt,
    };
  }
  return before;
}

async function move(id: string, to: Address): Promise<boolean> {
  const machine = saved(id);
  if (machine === undefined) return false;
  const { name, username, savePassword, transport } = machine;
  const at = { name, username, savePassword, transport, host: to.host, port: to.port };
  return (await useMachinesStore.getState().updateMachine(id, at)).ok;
}

/** Ends the try with the computer `id`: the new stays when that computer gave a token, otherwise the old goes back. */
async function endTry(id: string, given: boolean): Promise<void> {
  await runMachineWrites(id, async () => {
    const text = await getCredentialsBefore(id);
    if (!text) return;
    if (!given) await putBack(id, JSON.parse(text) as Before);
    await setCredentialsBefore(id, '');
  });
  const machine = saved(id);
  if (given || machine === undefined) return;
  const link = chatMachineLink(machine);
  link.forgetEndpoint();
  // Also that it didn't answer: that was at the other address.
  link.forgetRoute();
}

async function putBack(id: string, { deviceId, token, expires, key, address }: Before): Promise<void> {
  const { setMachineDeviceId, setEasyConnectRoute } = useMachinesStore.getState();
  // What the person changed since stays: the address, the key and Easy Connect.
  if (address !== undefined) {
    // The address first: a new one takes the Easy Connect route away.
    if (saved(id)?.host === address.tried) await move(id, address);
    const { host, easyConnectPairedAt: pairedAt } = saved(id) ?? {};
    if (host === address.host && (pairedAt === undefined || pairedAt === address.easyPairedAt)) {
      await Promise.all([
        setEasyConnectSshKey(id, address.easyPrivateKey ?? ''),
        setEasyConnectPublicKey(id, address.easyPublicKey ?? ''),
        setEasyConnectAddresses(id, address.easyAddresses ?? ''),
      ]);
      setEasyConnectRoute(id, address.easyPairedAt ?? null);
    }
  }
  if (key !== undefined) {
    const now = await readSshKey(id);
    if (now === key.privateKey || now === (await cardSshKey()).privateKey) {
      await Promise.all([
        setSshKey(id, key.privateKey ?? ''),
        setPublicKey(id, key.publicKey ?? ''),
        setPassphrase(id, key.passphrase ?? ''),
      ]);
    }
  }
  // The token is for the computer at the address before.
  if (address !== undefined && saved(id)?.host === address.tried) return;
  await Promise.all([setDeviceApiToken(id, token ?? ''), setDeviceTokenExpiresAt(id, expires ?? '')]);
  setMachineDeviceId(id, deviceId);
}

/**
 * Goes on with the computer `id` as `deviceId`, with the key of this phone's card when `key`, and at the address `to`. Returns
 * whether that computer took it.
 */
export async function goOn(
  id: string,
  deviceId: string,
  { key, to }: { key: boolean; to?: Address },
): Promise<boolean> {
  const machine = saved(id);
  if (machine === undefined) return false;
  const what = JSON.stringify([id, deviceId, key, to]);
  if (Date.now() - (failed.get(what) ?? 0) < AGAIN_MS) return false;
  const card = key ? await cardSshKey() : null;
  let given = false;
  try {
    const made = await runMachineWrites(id, async () => {
      await setCredentialsBefore(id, JSON.stringify(await whatIs(machine, key, to)));
      // First of all: without a token the old goes back, wherever this ends.
      await awaitDeviceToken(id, deviceId);
      if (card !== null) {
        await Promise.all([setSshKey(id, card.privateKey), setPublicKey(id, card.publicKey), setPassphrase(id, '')]);
      }
      return to === undefined || (await move(id, to));
    });
    if (made.ran && made.value) {
      const link = chatMachineLink(saved(id) ?? machine);
      link.forgetEndpoint();
      await link.newRoute();
      given = await hasDeviceToken(id);
    }
  } catch {
    // It didn't answer, or something couldn't be written.
  }
  if (given) {
    rests.delete(id);
  } else {
    failed.set(what, Date.now());
    rests.set(id, Date.now() + AGAIN_MS);
  }
  await endTry(id, given);
  return given;
}

/** Ends a try that a closed app left open. */
export async function endOpenTry(id: string): Promise<void> {
  if (await getCredentialsBefore(id)) await endTry(id, await hasDeviceToken(id));
}
