/**
 * This phone on all of its owner's computers: a phone that is paired with one asks once to use the others too, and then
 * they are added here by themselves, also the ones that come later.
 *
 * CDXC:RemotePairing 2026-12-26 DECISION: User (W928): "i want my phone to access all the machines without needing to
 * pair with each machine. just pairing with one of those in the mesh should be enough." Asked whether one approval may
 * count for all of them: "Yes, one approval for all". So nothing is asked again per computer, and one the person takes
 * off this phone stays off.
 *
 * CDXC:RemotePairing 2026-12-26 WHY:
 * The way there stays the person's choice (CDXC:RemotePairing 2026-11-13 in easyConnectRoute.ts): a computer comes over
 * Easy Connect only when this phone was paired that way, or the person picked it for that computer.
 * SEE-ALSO: server/src/connected_computers/mesh/phone_page.rs in the Ghostex repo, phoneCard.ts, groupEntries.ts.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { logAppEvent } from '../app/appLog';
import { chatMachineLink, onChatLinkHandshake } from '../chat/rust/machine-link';
import { isDemoMachine } from '../demo/identity';
import { askMeshChange, cancelMeshChange, readMesh, revealToMesh, type MeshRequest, type MeshView } from '../security/meshRequests';
import { useComputerIconsStore } from './computerIcons';
import { getDeviceApiToken, setPassphrase, setPublicKey, setSshKey, type MachineConnectionTarget } from './credentials';
import { hasDeviceKey } from './deviceKey';
import { awaitDeviceToken } from './deviceToken';
import { readEasyConnectAddresses, type EasyConnectAddress } from './easyConnectAddresses';
import { saveEasyConnectAddresses } from './easyConnectDial';
import { fallbackChoice, saveEasyConnectRoute } from './easyConnectRoute';
import { groupEntries, saveGroupEntries, type GroupEntry } from './groupEntries';
import { endOpenTry, goOn, restsUntil } from './groupTry';
import { runMachineWrites } from './machineWrites';
import { newPhoneAsk, phoneAskPin, type PhoneAsk } from './phoneAsk';
import { cardSshKey, phoneCard } from './phoneCard';
import { onPhonePaired } from './phonePaired';
import { removeComputerFromPhone } from './removeComputer';
import { sshPairingRunning, startSshPairing } from './sshPairing';
import { useMachinesStore, type MachineRecord } from './store';

/** What a computer lists when it answers `/api/computerPhones`. */
const CAPABILITY = 'computerPhones';
const RPC_TIMEOUT_MS = 15_000;
/** While a click or another computer is waited for. */
const SOON_MS = 4_000;
/** While the PIN isn't there yet. */
const PIN_MS = 1_000;
/** An ask waits ten minutes for its Approve. */
const SOON_TIMES = 160;
const ASK_TIMES = 600;
const AGAIN_MS = 5 * 60 * 1000;
/** For so long after a pairing a computer may still say what was before it. */
const JUST_PAIRED_MS = 2 * 60 * 1000;
/** The person answered the offer once. */
const ANSWERED_KEY = 'groupComputers.offerAnswered.v1';

type Reach = {
  deviceId: string;
  user: string;
  /** Its SSH server takes sign-ins now. */
  ssh: boolean;
  sshPort: number;
  port: number;
  tailscale: string | null;
  easy: EasyConnectAddress[];
};

export type GroupComputer = {
  serverId: string;
  name: string;
  here: boolean;
  online: boolean;
  /** It knows this phone: the phone can go there. */
  ready: boolean;
  /** Its owner has to click once there first. */
  needsClick: boolean;
  reach: Reach | null;
};

/** What a computer says about this phone and the others. */
export type GroupView = {
  /** `unpaired`: the phone only signs in there. `none`, `off`: there are no others, or not for phones. */
  state: (typeof STATES)[number];
  serverId: string;
  computers: GroupComputer[];
};

/**
 * Whether one of them is on this phone, or why not. `soon`: that computer doesn't know the phone yet. `pick`: only Easy
 * Connect gets there, which is the person's own choice.
 */
export type GroupPlace = 'saved' | 'removed' | 'soon' | 'needsClick' | 'pick' | 'noSsh' | 'noWay';

/**
 * This phone's ask at `machineId`, until somebody answers it. The PIN is there once an app on one of the computers took
 * it; `app` is that computer's name.
 */
export type GroupAsk = { machineId: string; pin: string | null; app: string; since: number };

type GroupState = {
  views: Record<string, GroupView>;
  /** By server id. */
  places: Record<string, GroupPlace>;
  ask: GroupAsk | null;
  /** The computer whose others the person can say yes to now; asked once. */
  offer: string | null;
};

export const useGroupComputers = create<GroupState>(() => ({ views: {}, places: {}, ask: null, offer: null }));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const port = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 65_536 ? value : 0;

function readReach(value: unknown): Reach | null {
  if (!isRecord(value)) return null;
  const [sshPort, own] = [port(value.sshPort), port(value.port)];
  if (text(value.deviceId) === '' || text(value.user) === '' || sshPort === 0 || own === 0) return null;
  return {
    deviceId: text(value.deviceId),
    user: text(value.user),
    ssh: value.ssh === true,
    sshPort,
    port: own,
    tailscale: text(value.tailscale) === '' ? null : text(value.tailscale),
    easy: readEasyConnectAddresses(value.easy),
  };
}

const STATES = ['unpaired', 'none', 'off', 'ask', 'in', 'out'] as const;

export function readGroupView(result: unknown): GroupView | null {
  if (!isRecord(result) || result.version !== 1 || text(result.serverId) === '') return null;
  const computers = Array.isArray(result.computers) ? result.computers.filter(isRecord) : [];
  return {
    state: STATES.find((state) => state === result.state) ?? 'off',
    serverId: text(result.serverId),
    computers: computers
      .filter((computer) => text(computer.serverId) !== '')
      .map((computer) => ({
        serverId: text(computer.serverId),
        name: text(computer.name),
        here: computer.here === true,
        online: computer.online === true,
        ready: computer.ready === true,
        needsClick: computer.needsClick === true,
        reach: readReach(computer.reach),
      })),
  };
}

const saved = (machineId: string): MachineRecord | undefined =>
  useMachinesStore.getState().machines.find((entry) => entry.id === machineId);

/** This phone's computer that is `serverId`, however it was added. */
export function machineOfServer(serverId: string): MachineRecord | undefined {
  const { facts } = useComputerIconsStore.getState();
  return useMachinesStore.getState().machines.find((machine) => facts[machine.id]?.serverId === serverId);
}

/** How this phone would get to `computer`; `pick`: over Easy Connect, once the person says so. */
export function wayTo(
  reach: Reach,
  overEasyConnect: boolean,
): 'tailscale' | 'easyConnect' | 'pick' | 'noSsh' | 'noWay' {
  if (!reach.ssh) return 'noSsh';
  const easy = reach.easy.some((entry) => entry.door !== true);
  if (easy && overEasyConnect) return 'easyConnect';
  if (reach.tailscale !== null) return 'tailscale';
  return easy ? 'pick' : 'noWay';
}

/** Adds `computer` to this phone. The person chose Easy Connect for it when `picked`. */
async function add(source: MachineConnectionTarget, computer: GroupComputer, picked: boolean): Promise<void> {
  const { reach, serverId } = computer;
  if (reach === null) return;
  // With Tailscale there, Easy Connect as the second way waits for the person's own yes.
  const chosen =
    picked ||
    source.transport === 'tailcat' ||
    (reach.tailscale === null && (await fallbackChoice(source.id)) === 'yes');
  const way = wayTo(reach, chosen);
  if (way !== 'tailscale' && way !== 'easyConnect') return;
  const key = await cardSshKey();
  const result = await useMachinesStore.getState().addMachine({
    name: computer.name,
    host: way === 'tailscale' ? (reach.tailscale ?? '') : '',
    username: reach.user,
    port: reach.sshPort,
    savePassword: false,
    transport: way === 'tailscale' ? 'ssh' : 'tailcat',
    ...(way === 'tailscale' ? {} : { tailcatToken: reach.easy.find((entry) => entry.door !== true)?.address }),
    deviceId: reach.deviceId,
    pairedAt: new Date().toISOString(),
    computerName: computer.name,
    gxserverPort: reach.port,
  });
  // Already saved here some other way.
  if (!result.ok) return;
  const { id } = result.machine;
  await Promise.all([setSshKey(id, key.privateKey), setPublicKey(id, key.publicKey), setPassphrase(id, '')]);
  await awaitDeviceToken(id, reach.deviceId);
  const entries = await groupEntries();
  entries.set(serverId, {
    machineId: id,
    deviceId: reach.deviceId,
    host: way === 'tailscale' ? reach.tailscale : null,
    toldBy: [],
  });
  await saveGroupEntries();
  if (way === 'easyConnect') {
    await saveEasyConnectAddresses(id, reach.easy, reach.easy.find((entry) => entry.door !== true)?.address ?? null);
  } else if (reach.easy.length > 0) {
    await saveEasyConnectRoute(id, key, () => saveEasyConnectAddresses(id, reach.easy, null));
  }
  logAppEvent(`Your computers: ${id} was added over ${way === 'tailscale' ? 'Tailscale' : 'Easy Connect'}`);
}

/** Keeps a computer that was added before as `computer` says it is now. */
async function keepUp(entry: GroupEntry, machine: MachineRecord, { online }: GroupComputer, reach: Reach) {
  // Its token was refused, so there is nothing to lose.
  if (!(await getDeviceApiToken(machine.id))) {
    const key = await cardSshKey();
    const { ran } = await runMachineWrites(machine.id, async () => {
      await Promise.all([setSshKey(machine.id, key.privateKey), setPublicKey(machine.id, key.publicKey)]);
      await awaitDeviceToken(machine.id, reach.deviceId);
    });
    if (!ran) return;
    chatMachineLink(machine).forgetEndpoint();
    entry.deviceId = reach.deviceId;
  } else {
    // Only while the address is still the one it was added with, not one the person typed.
    const moved = entry.host !== null && machine.host === entry.host && reach.tailscale !== entry.host;
    const to = moved && reach.tailscale !== null ? { host: reach.tailscale, port: reach.sshPort } : undefined;
    // Let in again since.
    const key = machine.deviceId !== reach.deviceId;
    if ((key || to !== undefined) && !online) return;
    // Both at once: at the new address, or still at the old one.
    if (to !== undefined && (await goOn(machine.id, reach.deviceId, { key, to }))) entry.host = to.host;
    else if (key && !(await goOn(machine.id, reach.deviceId, { key }))) return;
    if (entry.host !== null && machine.host === reach.tailscale) entry.host = reach.tailscale;
  }
  entry.deviceId = reach.deviceId;
}

/**
 * `own` was paired with this phone by itself. That computer knows the phone through the others now, so the pairing is
 * over there: the phone was taken out since and let in again.
 */
async function takeOver(own: MachineRecord, { serverId, online, reach }: GroupComputer): Promise<void> {
  if (reach === null || !online || own.deviceId === undefined || own.deviceId === reach.deviceId) return;
  if (Date.now() - Date.parse(own.pairedAt ?? '') < JUST_PAIRED_MS) return;
  // One that signs in with a key or password of the person's own keeps it.
  const key = own.gxserverPort !== undefined && own.username === reach.user;
  if (!(await goOn(own.id, reach.deviceId, { key }))) return;
  if (key) {
    const host = own.host === reach.tailscale ? reach.tailscale : null;
    (await groupEntries()).set(serverId, { machineId: own.id, deviceId: reach.deviceId, host, toldBy: [] });
  }
  logAppEvent(`Your computers: ${own.id} goes on with the approval for all`);
}

/** One at a time, so two computers that name a third one add it once. */
let following: Promise<void> = Promise.resolve();

function follow(source: MachineConnectionTarget, view: GroupView): Promise<void> {
  const next = following.then(() => followNow(source, view));
  following = next.catch((error: unknown) => {
    logAppEvent(`Your computers: ${error instanceof Error ? error.message : String(error)}`);
  });
  return following;
}

async function followNow(source: MachineConnectionTarget, view: GroupView): Promise<void> {
  const entries = await groupEntries();
  const before = JSON.stringify([...entries]);
  for (const computer of view.computers) {
    const { serverId, reach } = computer;
    if (computer.here || !computer.ready || reach === null) continue;
    const entry = entries.get(serverId);
    const known = entry?.machineId ?? machineOfServer(serverId)?.id;
    if (known !== undefined) await endOpenTry(known);
    const machine = entry === undefined ? undefined : saved(entry.machineId);
    if (entry !== undefined && machine !== undefined) {
      await keepUp(entry, machine, computer, reach);
    } else if (entry !== undefined && entry.deviceId === reach.deviceId) {
      // Taken off this phone by the person.
      entry.removed = true;
    } else {
      const own = machineOfServer(serverId);
      if (own === undefined) await add(source, computer, false);
      else await takeOver(own, computer);
    }
    if (known !== undefined) afterRest(source.id, known);
    const told = entries.get(serverId);
    if (told !== undefined && !told.toldBy.includes(view.serverId)) told.toldBy.push(view.serverId);
  }
  // Out of the group by now, as a computer says that had it in the list before.
  const listed = new Set(view.computers.map((computer) => computer.serverId));
  for (const [serverId, entry] of [...entries]) {
    if (listed.has(serverId) || !entry.toldBy.includes(view.serverId)) continue;
    entries.delete(serverId);
    if (entry.removed !== true && saved(entry.machineId) !== undefined) await removeComputerFromPhone(entry.machineId);
  }
  if (before !== JSON.stringify([...entries])) await saveGroupEntries();
  await place(view);
}

async function place(view: GroupView): Promise<void> {
  const entries = await groupEntries();
  const where = ({ serverId, ready, needsClick, reach }: GroupComputer): GroupPlace => {
    const entry = entries.get(serverId);
    if (machineOfServer(serverId) !== undefined || (entry !== undefined && saved(entry.machineId) !== undefined)) {
      return 'saved';
    }
    if (needsClick) return 'needsClick';
    if (!ready || reach === null) return 'soon';
    if (entry !== undefined) return 'removed';
    const way = wayTo(reach, false);
    // It could not be saved: a computer with the same address is here already.
    return way === 'tailscale' || way === 'easyConnect' ? 'saved' : way;
  };
  const others = view.computers.filter((computer) => !computer.here);
  const places = Object.fromEntries(others.map((computer) => [computer.serverId, where(computer)]));
  useGroupComputers.setState((state) => ({ places: { ...state.places, ...places } }));
}

const setView = (machineId: string, view: GroupView): void =>
  useGroupComputers.setState((state) => ({ views: { ...state.views, [machineId]: view } }));

/** Shows the computer this phone's card and reads what it says; null when it can't say. */
async function read(machine: MachineConnectionTarget): Promise<GroupView | null> {
  const link = chatMachineLink(machine);
  await link.route();
  const answer = await link.rpc('computerPhones', { version: 1, card: await phoneCard() }, RPC_TIMEOUT_MS);
  return answer.error === null ? readGroupView(answer.result) : null;
}

const checking = new Map<string, Promise<GroupView | null>>();
const checkedAt = new Map<string, number>();
const timers = new Map<string, { timer: ReturnType<typeof setTimeout>; left: number }>();

/** Asks `machine` about the others and follows its answer. */
export function checkGroup(machine: MachineConnectionTarget): Promise<GroupView | null> {
  const running = checking.get(machine.id);
  if (running !== undefined) return running;
  const check = checkNow(machine)
    .catch((error: unknown) => {
      logAppEvent(
        `Your computers: ${machine.id} was not read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    })
    .finally(() => checking.delete(machine.id));
  checking.set(machine.id, check);
  return check;
}

async function checkNow(machine: MachineConnectionTarget): Promise<GroupView | null> {
  if (isDemoMachine(machine) || !hasDeviceKey()) return null;
  const view = await read(machine);
  // Removed from this phone meanwhile.
  if (view === null || saved(machine.id) === undefined) return view;
  checkedAt.set(machine.id, Date.now());
  setView(machine.id, view);
  if (view.state === 'in') {
    endAsk(machine.id);
    await follow(machine, view);
  }
  const ask = useGroupComputers.getState().ask;
  const waits =
    view.state === 'in'
      ? // The computer that answers is never `ready` when the phone paired with it by itself.
        view.computers.some(({ here, ready, online, needsClick }) => !here && !ready && online && !needsClick)
      : ask?.machineId === machine.id;
  if (waits) again(machine.id);
  else stopTimer(machine.id);
  return view;
}

/** Computers whose try rests, with the one that named them last. */
const resting = new Map<string, { source: string; until: number; timer: ReturnType<typeof setTimeout> }>();

/** Has `source` asked once more by itself when the rest of the computer `id` is over: nothing else may do it. */
function afterRest(source: string, id: string): void {
  clearTimeout(resting.get(id)?.timer);
  resting.delete(id);
  const until = restsUntil(id);
  if (until === undefined) return;
  resting.set(id, { source, until, timer: setTimeout(() => restOver(id), until - Date.now() + 1000) });
}

function restOver(id: string): void {
  const rest = resting.get(id);
  // Not in the background: it is done when the app comes back.
  if (rest === undefined || rest.until > Date.now() || AppState.currentState !== 'active') return;
  resting.delete(id);
  clearTimeout(rest.timer);
  const source = saved(rest.source);
  if (saved(id) !== undefined && source !== undefined && source.disabled !== true) void checkGroup(source);
}

/** Checks again in a moment, for as long as an ask can wait. */
function again(machineId: string, left = (timers.get(machineId)?.left ?? SOON_TIMES) - 1): void {
  stopTimer(machineId);
  if (left <= 0) return;
  const timer = setTimeout(() => {
    const machine = saved(machineId);
    if (machine === undefined) return stopTimer(machineId);
    void (async () => {
      const asks = useGroupComputers.getState().ask?.machineId === machineId;
      if (asks) await stillWaits(machine);
      // Nothing else changes before somebody could compare the PIN.
      if (asks && waitsForPin(machineId)) return again(machineId);
      if ((await checkGroup(machine)) === null) again(machineId);
    })();
  }, waitsForPin(machineId) ? PIN_MS : SOON_MS);
  timers.set(machineId, { timer, left });
}

function stopTimer(machineId: string): void {
  clearTimeout(timers.get(machineId)?.timer);
  timers.delete(machineId);
}

function waitsForPin(machineId: string): boolean {
  const { ask } = useGroupComputers.getState();
  return ask?.machineId === machineId && ask.pin === null;
}

function endAsk(machineId: string): void {
  myAsks.delete(machineId);
  if (useGroupComputers.getState().ask?.machineId === machineId) useGroupComputers.setState({ ask: null });
}

/** Puts the ask away once it was declined, cancelled or over. */
async function stillWaits(machine: MachineConnectionTarget): Promise<void> {
  const mine = myAsks.get(machine.id);
  const mesh = await readMesh(machine).catch(() => null);
  // Another ask took its place meanwhile.
  if (mesh === null || myAsks.get(machine.id) !== mine) return;
  const { request } = mesh;
  if (request?.change !== 'phone' || request.status !== 'waiting') {
    if (request?.status !== 'approved') endAsk(machine.id);
    return;
  }
  await showPin(machine, request);
}

/** This phone's side of the PIN, by computer: kept in memory only, so an ask from before a restart is asked again. */
const myAsks = new Map<string, { id: string; ask: PhoneAsk }>();

/** Shows the PIN once an app gave its value, and says this phone's then. Only the first value counts. */
async function showPin(machine: MachineConnectionTarget, { id, check }: MeshRequest): Promise<void> {
  const mine = myAsks.get(machine.id);
  if (mine?.id !== id || check === null) return;
  const { ask } = useGroupComputers.getState();
  if (ask?.machineId !== machine.id || ask.pin !== null) return;
  const pin = phoneAskPin(mine.ask, check.random);
  useGroupComputers.setState({ ask: { ...ask, pin, app: check.app } });
  for (let left = 5; left > 0; left--) {
    if (left < 5) await new Promise((done) => setTimeout(done, PIN_MS));
    const told = await revealToMesh(machine, id, mine.ask.random).then(
      () => true,
      () => false,
    );
    if (told) return;
  }
  // The app can't show the PIN then.
  await cancelMeshChange(machine, id).catch(() => undefined);
  if (myAsks.get(machine.id) === mine) endAsk(machine.id);
}

/**
 * Ends the ask of this phone that `machine` still holds from before the app was closed: this phone has no PIN for it any
 * more. Returns the view without it.
 */
export async function dropLostAsk(machine: MachineConnectionTarget, mesh: MeshView): Promise<MeshView> {
  const { request } = mesh;
  if (request?.change !== 'phone' || request.status !== 'waiting' || asking.has(machine.id)) return mesh;
  if (myAsks.get(machine.id)?.id === request.id) return mesh;
  return cancelMeshChange(machine, request.id).catch(() => mesh);
}

const asking = new Map<string, Promise<void>>();

/** Asks `machine` to let this phone use the others too. Throws what the computer answered. */
export function askForAll(machine: MachineConnectionTarget): Promise<void> {
  const running = asking.get(machine.id);
  if (running !== undefined) return running;
  const ask = askNow(machine).finally(() => asking.delete(machine.id));
  asking.set(machine.id, ask);
  return ask;
}

async function askNow(machine: MachineConnectionTarget): Promise<void> {
  useGroupComputers.setState((state) => (state.offer === machine.id ? { offer: null } : {}));
  // One that only signs in there pairs first; its card says the same.
  if (useGroupComputers.getState().views[machine.id]?.state === 'unpaired') {
    await startSshPairing(machine, { auto: false });
    if (!(await getDeviceApiToken(machine.id))) return;
  }
  // The computer has to know the card before it is asked about it.
  const view = await checkGroup(machine);
  if (view === null || (view.state !== 'ask' && view.state !== 'out')) return;
  const mesh = await readMesh(machine);
  if (mesh.meshVersion === null) return;
  const { request } = mesh;
  if (request?.change === 'phone' && request.status === 'waiting') {
    if (myAsks.get(machine.id)?.id === request.id && useGroupComputers.getState().ask?.machineId === machine.id) return;
    await cancelMeshChange(machine, request.id);
  }
  const ask = await newPhoneAsk(await phoneCard());
  const asked = await askMeshChange(machine, mesh.meshVersion, { change: 'phone', commit: ask.commit });
  if (asked.request === null) return;
  myAsks.set(machine.id, { id: asked.request.id, ask });
  useGroupComputers.setState({ ask: { machineId: machine.id, pin: null, app: '', since: Date.now() } });
  again(machine.id, ASK_TIMES);
}

/** The person's answer to the offer; "Not now" is kept, and the button on its page stays. */
export function answerOffer(machineId: string, yes: boolean): void {
  useGroupComputers.setState({ offer: null });
  void AsyncStorage.setItem(ANSWERED_KEY, '1').catch(() => undefined);
  const machine = saved(machineId);
  if (yes && machine !== undefined) {
    askForAll(machine).catch((error: unknown) => {
      logAppEvent(`Your computers: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}

/** Puts `computer` on this phone: over Easy Connect if nothing else gets there, or again after it was taken off. */
export async function addToPhone(machine: MachineConnectionTarget, computer: GroupComputer): Promise<void> {
  following = following
    .then(async () => {
      (await groupEntries()).delete(computer.serverId);
      await add(machine, computer, useGroupComputers.getState().places[computer.serverId] === 'pick');
      const view = useGroupComputers.getState().views[machine.id];
      if (view !== undefined) await place(view);
    })
    .catch(() => undefined);
  await following;
}

let installed = false;

export function installGroupComputers(): void {
  if (installed) return;
  installed = true;
  /** Paired in this run: these ask by themselves, as their Approve card already named the others. */
  const justPaired = new Set<string>();
  onPhonePaired((machineId) => {
    justPaired.add(machineId);
    const machine = saved(machineId);
    if (machine !== undefined)
      void chatMachineLink(machine)
        .route()
        .catch(() => undefined);
  });
  onChatLinkHandshake((target, capabilities) => {
    if (!capabilities.includes(CAPABILITY)) return;
    void (async () => {
      const view = await checkGroup(target);
      if (view === null) return;
      const asks = justPaired.delete(target.id);
      if (asks && (view.state === 'ask' || view.state === 'out')) return askForAll(target);
      const { ask, offer } = useGroupComputers.getState();
      if ((view.state !== 'ask' && view.state !== 'unpaired') || ask !== null || offer !== null) return;
      if (sshPairingRunning(target.id) || (await AsyncStorage.getItem(ANSWERED_KEY)) !== null) return;
      useGroupComputers.setState({ offer: target.id });
    })().catch(() => undefined);
  });
  // One that left this phone needs no check.
  useMachinesStore.subscribe(() => {
    for (const [id, { source, timer }] of resting) {
      if (saved(id) !== undefined && saved(source) !== undefined) continue;
      clearTimeout(timer);
      resting.delete(id);
    }
  });
  // Computers that came or went meanwhile.
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    for (const id of [...resting.keys()]) restOver(id);
    for (const [machineId, at] of checkedAt) {
      const machine = saved(machineId);
      if (machine === undefined) checkedAt.delete(machineId);
      else if (machine.disabled !== true && Date.now() - at > AGAIN_MS) void checkGroup(machine);
    }
  });
}
