import { localized, t } from '../i18n';

const named = (text: string, name: string): string => text.replace('{name}', () => name);

/** Your computers (screens/machine-form/MeshPage.tsx): the group a computer is in, and a change asked for from the phone. */
export const MeshCopy = localized({
  title: 'Your computers',
  rowComputers: (count: number) =>
    count === 1 ? t('1 computer') : t('{count} computers').replace('{count}', () => String(count)),
  rowWaiting: 'A change waits for your approval',
  access: 'Agent access',
  accessFor: (name: string) => named(t('Agent access for {name}'), name),
  how: 'Agents work between two computers only while Agent access is on for both. After you change something here, approve it in Ghostex on one of your computers.',
  mainComputer: (state: string) => t('Main computer · {state}').replace('{state}', () => state),
  thisComputer: (state: string) => t('This computer · {state}').replace('{state}', () => state),
  online: 'Online',
  offline: 'Offline',
  offByItself: 'It turned its own Agent access off. Turn it on there.',
  waitingOn: 'Turn on Agent access: waits for your approval in Ghostex on a computer',
  waitingOff: 'Turn off Agent access: waits for your approval in Ghostex on a computer',
  waitingAdd: 'Connect to all your computers: waits for your approval in Ghostex on a computer',
  waitingRemove: 'Take out: waits for your approval in Ghostex on a computer',
  cancel: 'Cancel',
  cancelFor: (name: string) => named(t('Cancel the change for {name}'), name),
  easy: 'Fall back to Easy Connect',
  easyInfo:
    "When Tailscale is off, your computers reach each other through Easy Connect: an encrypted link over the internet that only your own computers can use. If your computers can't reach each other directly, a relay passes it on. It can't read it.",
  easyInfoMore:
    "Easy Connect uses Tailscale's official Tailcat package. We host our own relay because Tailscale's free relays were sometimes under load or not as fast. Ghostex uses ours first unless you pick another one in Settings on your computer.",
  easyIsOff: 'Your computers need Tailscale to reach each other',
  easyWaitingOn: 'Turn on: waits for your approval in Ghostex on a computer',
  easyWaitingOff: 'Turn off: waits for your approval in Ghostex on a computer',
  easyOn: 'Fall back to Easy Connect is on for all your computers.',
  easyOff: 'Fall back to Easy Connect is off for all your computers.',
  easyUnchanged: 'Fall back to Easy Connect was not changed.',
  notIn: 'Not connected to all your computers',
  add: 'Connect',
  addFor: (name: string) => named(t('Connect {name} to all your computers'), name),
  removeSome: 'Take a computer out',
  remove: 'Take out',
  removeFor: (name: string) => named(t('Take {name} out of your computers'), name),
  removeAtComputer: 'Take this one out in Ghostex on a computer: Settings › Devices.',
  done: 'Done',
  hide: 'Hide',
  tryAgain: 'Try again',
  unreachable: "Couldn't read your computers",
  unreachableDetail: 'Check that this computer is on, then try again.',
  noMesh: 'No main computer yet',
  noMeshDetail: 'Pick your main computer in Ghostex on a computer first.',
  notAsked: 'Your change was not sent',
  notCancelled: "Couldn't cancel it",
  approved: 'Change approved',
  accessOn: (name: string) => named(t('Agent access is on for {name}.'), name),
  accessOff: (name: string) => named(t('Agent access is off for {name}.'), name),
  added: (name: string) => named(t('{name} and your other computers can use each other now.'), name),
  removed: (name: string) => named(t('Your other computers no longer let {name} in.'), name),
  declined: 'Change declined',
  nothingChanged: (name: string) => named(t('Nothing was changed for {name}.'), name),
  expired: 'Nobody approved it in time',
  expiredDetail: (name: string) =>
    named(t('Nothing was changed for {name}. Ask again when you are at a computer.'), name),
  changed: 'Your computers changed first',
  changedDetail: (name: string) => named(t('Nothing was changed for {name}. Check the list and ask again.'), name),
} as const);

/** This phone on all of the person's computers (src/machines/groupComputers.ts). */
export const PhoneOnAllCopy = localized({
  offerTitle: 'Use all your computers from this phone?',
  offerBody: (name: string) =>
    named(
      t('This phone only uses {name}. Approve it once there, and it can use your other computers too, also ones you add later.'),
      name,
    ),
  offerYes: 'Use them all',
  offerNo: 'Not now',
  waitTitle: (name: string) => named(t('Approve this phone on {name}'), name),
  waitBody: (name: string) =>
    named(t('Ghostex on {name} asks if this phone can use all your computers. If it shows this PIN, choose Approve there.'), name),
  /** Before an app has the PIN. */
  openBody: 'Open Ghostex on one of your computers. It asks there, with a PIN that this phone shows too.',
  hide: 'Hide',
  section: 'This phone',
  all: 'Use all your computers',
  onlyThis: (name: string) => named(t('This phone only uses {name}'), name),
  isIn: 'On, also for computers you add later',
  wasOut: 'This phone was taken out',
  ask: 'Use all',
  waits: (name: string) => named(t('Press Approve in Ghostex on {name} if it shows this PIN.'), name),
  opens: 'Open Ghostex on one of your computers to see the PIN.',
  waitsHere: (name: string) => named(t('Waits for your approval in Ghostex on {name}'), name),
  approved: 'This phone can use all your computers.',
  unchanged: "This phone can't use your other computers yet.",
  soon: 'Is added when it is online',
  soonOnline: 'Is added by itself. It may need a Ghostex update there first',
  needsClick: 'Let this phone in there: Settings › Devices',
  pick: 'Only Easy Connect reaches it from here',
  useEasyConnect: 'Use Easy Connect',
  noSsh: "SSH is off there, so a phone can't use it",
  noWay: 'Turn on Tailscale or Easy Connect there',
  takenOff: 'You removed it from this phone',
  addAgain: 'Add again',
} as const);

/**
 * What the computer answers when it doesn't take a change, word for word (gxserver's
 * `connected_computers/mesh/requests.rs`), and what the phone shows for it. Anything else is not shown.
 */
const REFUSALS: Readonly<Record<string, string>> = localized({
  'Only a paired phone can ask for this.': 'Only a paired phone can ask for this.',
  'Update Ghostex on this computer to use this.': 'Update Ghostex on this computer to use this.',
  'Add your computers to a mesh in Ghostex on a computer first.':
    'Pick your main computer in Ghostex on a computer first.',
  'Your mesh just changed. Check it and ask again.': 'Your computers just changed. Check the list and ask again.',
  'Do this in Ghostex on a computer: Settings › Devices.': 'Do this in Ghostex on a computer: Settings › Devices.',
  'Another change still waits for your approval. Cancel it, or answer it on a computer.':
    'Another change still waits for your approval. Cancel it, or answer it on a computer.',
  'You asked for many changes in a short time. Try again in a few minutes.':
    'You asked for many changes in a short time. Try again in a few minutes.',
});

/** `message` in the phone's words when they are known, else that the computer may be out of reach. */
export function meshRefusal(message: string): string {
  return Object.hasOwn(REFUSALS, message) ? (REFUSALS[message] ?? message) : MeshCopy.unreachableDetail;
}
