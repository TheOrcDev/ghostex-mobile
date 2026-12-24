/**
 * Localized copy for every Remote screen subsystem (Screens 8–16 & 18): keyboard, security/end
 * receipts, notification snapshots & window picker, phone microphone, and Voice/Freefall/Agents.
 *
 * Kept under `src/copy/` so `src/copy.ts` stays compact while `scripts/extract-i18n-strings.mjs`
 * extracts every string automatically and `localized(...)` translates it in all ten languages.
 * Re-exported on `RemoteScreenCopy` in `src/copy.ts`. No em dashes (`CDXC:Copy 2026-09-03`).
 */

import { localized } from '../i18n';
import type { DangerousShortcutKind } from '../remoteScreen/keyboard/keysyms';

function securityComputerOrDefault(computerName: string): string {
  const trimmed = computerName.trim();
  return trimmed.length > 0 ? trimmed : 'the computer';
}

/** The same at the start of a sentence. */
function securityComputerFirst(computerName: string): string {
  const trimmed = computerName.trim();
  return trimmed.length > 0 ? trimmed : 'The computer';
}

function securityHolderOrDefault(holderName: string | null | undefined): string {
  const trimmed = (holderName ?? '').trim();
  return trimmed.length > 0 ? trimmed : 'Another device';
}

/** Screens 8–10: keyboard accessory strip, All Keys deck, held-keys ribbon, and shortcut confirm modal. */
export const RemoteScreenKeyboardCopy = localized({
  slimTrackpadHint: 'Slide here to move the pointer',
  keysButton: 'Keys',
  abcButton: 'ABC',
  hideKeyboard: 'Hide keyboard',
  stillHeld: 'Still held',
  releaseAll: 'Release all',
  release: 'Release',
  releaseKey: (key: string) => `Release ${key}`,
  releaseHeldKeysLabel: 'Release held keys',
  cancel: 'Cancel',
  defaultComputer: 'this computer',
  onComputer: (computer: string) => `on ${computer}`,
  escapeLabel: 'Escape',
  tabLabel: 'Tab',
  allSpecialKeysLabel: 'All special keys',
  lettersKeyboardLabel: 'Letters keyboard',
  switchToKeysHint: 'Opens function, navigation, and app keys in the keyboard area',
  switchToAbcHint: 'Returns to the letters keyboard',
  sectionFunctionKeys: 'Function keys',
  sectionMoveAndEdit: 'Move and edit',
  sectionAsksFirst: 'Asks first',
  askMeaningClose: 'Close',
  askMeaningQuitApp: 'Quit app',
  askMeaningForceQuit: 'Force quit',
  askMeaningLock: 'Lock',
  asksFirstSpokenSuffix: 'asks first',
  modFnHint: 'Presses Globe (fn) immediately while held. Tap once or twice for dictation, or hold with another key.',
  arrowUpLabel: 'Arrow up',
  arrowDownLabel: 'Arrow down',
  arrowLeftLabel: 'Arrow left',
  arrowRightLabel: 'Arrow right',
  spaceLabel: 'Space',
  backspaceLabel: 'Backspace',
  forwardDeleteLabel: 'Forward Delete',
  returnLabel: 'Return',
  homeLabel: 'Home',
  pageUpLabel: 'Page Up',
  pageDownLabel: 'Page Down',
  endLabel: 'End',
  modFn: 'Globe (fn)',
  modControl: 'Control',
  modOption: 'Option',
  modCommand: 'Command',
  modShift: 'Shift',
  modAlt: 'Alt',
  modWindows: 'Windows',
  modSuper: 'Super',
  shortcutCopy: 'Copy',
  shortcutPaste: 'Paste',
  shortcutUndo: 'Undo',
  shortcutCut: 'Cut',
  shortcutAll: 'All',
  shortcutSelectAll: 'Select all',
  shortcutSave: 'Save',
  closeWindowLabel: 'Close window',
  quitAppLabel: 'Quit app',
  forceQuitLabel: 'Force quit',
  lockComputerLabel: 'Lock computer',
  hintSwitcher: (modLabel: string) => `Keep ${modLabel} under one finger, tap Tab with another.`,
  hintHeld: (names: string) => `Keep ${names} held, tap another key or click. Lift to release.`,
  hintLocked: (names: string) => `${names} locked on. Tap again or Release all to let go.`,
  hintOneShot: (names: string) => `${names} applies to the next key or click. Tap again to cancel.`,
  hintIdle: (primarySym: string) => `Tap ${primarySym} for the next key only. Hold it to lock.`,

  confirmDialog: (
    kind: DangerousShortcutKind,
    opts: { computerName?: string; appName?: string; windowTitle?: string },
  ): { title: string; message: string; confirmLabel: string } => {
    const computer =
      opts.computerName !== undefined && opts.computerName.trim().length > 0
        ? opts.computerName.trim()
        : 'this computer';
    const app = opts.appName !== undefined && opts.appName.trim().length > 0 ? opts.appName.trim() : null;
    const win = opts.windowTitle !== undefined && opts.windowTitle.trim().length > 0 ? opts.windowTitle.trim() : null;

    switch (kind) {
      case 'quit':
        return app !== null
          ? {
              title: `Quit ${app}?`,
              message: `Every ${app} window closes. Unsaved work is lost.`,
              confirmLabel: `Quit ${app}`,
            }
          : {
              title: 'Quit the app?',
              message: 'Every window of the app in front closes. Unsaved work is lost.',
              confirmLabel: 'Quit the app',
            };
      case 'closeWindow':
        return {
          title: 'Close this window?',
          message:
            win !== null && app !== null
              ? `${win} in ${app} closes.`
              : app !== null
                ? `The front window in ${app} closes.`
                : 'The front window closes.',
          confirmLabel: 'Close window',
        };
      case 'forceQuit':
        return {
          title: 'Open Force Quit?',
          message: `The Force Quit window opens on ${computer}. Pick the app there.`,
          confirmLabel: 'Open it',
        };
      case 'logOut':
        return {
          title: `Log out of ${computer}?`,
          message: 'Every app there closes. Unsaved work may be lost.',
          confirmLabel: 'Log out',
        };
      case 'lock':
        return {
          title: `Lock ${computer}?`,
          message: "The picture stops here until someone unlocks it there. This phone can't type its password.",
          confirmLabel: `Lock ${computer}`,
        };
      case 'lockAndEnd':
        return {
          title: `Lock ${computer} and end?`,
          message: `Screen sharing ends here and ${computer} locks.`,
          confirmLabel: 'Lock and end',
        };
    }
  },
} as const);

/** Reconnect, privacy cover, host-stopped states, lock receipts, and host mute. */
export const RemoteScreenSecurityCopy = localized({
  close: 'Close',
  done: 'Done',
  tryAgain: 'Try again',
  askAgain: 'Ask again',
  openAgain: 'Open again',

  // Link lost / reconnecting + 60s timeout. Says held keys are let go only when the computer
  // says it lets them go (`inputReleaseAfterMs`); an older computer holds them until it times out.
  reconnectingTitle: (computer: string) => `Reconnecting to ${securityComputerOrDefault(computer)}`,
  reconnectingBody: (computer: string, releaseSeconds: number | null) =>
    releaseSeconds === null
      ? `Nothing you do here reaches ${securityComputerOrDefault(computer)} until it is back.`
      : `Nothing you do here reaches ${securityComputerOrDefault(computer)} until it is back. Keys and clicks you were holding are let go there within ${releaseSeconds} seconds.`,
  reconnectTimeoutTitle: (computer: string) => `Couldn't reach ${securityComputerOrDefault(computer)}`,
  reconnectTimeoutBody: 'Check that the computer is online and try again.',

  // Computer lock screen deck card: this phone can't type the password. `suggest` (awayModel.ts
  // `suggestsKeepScreenUnlocked`) names the one switch that stops a lock by itself, with its cost,
  // only when it would have helped; at most two sentences either way.
  computerLockedTitle: 'This computer is locked',
  computerLockedBody: (computer: string, suggest: boolean) =>
    suggest
      ? `Someone at ${securityComputerOrDefault(computer)} has to unlock it, because this phone can't type its password. To stop it locking by itself while you are away, turn on Keep the screen from locking in Settings › Power & Sleep there, which also lets anyone at it use it.`
      : `Someone at ${securityComputerOrDefault(computer)} has to unlock it, because this phone can't type its password. The picture comes back on its own after that.`,

  // Immediate feedback while waiting for lock-on-end confirmation
  lockingComputerTitle: (computer: string) => `Locking ${securityComputerOrDefault(computer)}…`,
  lockingComputerBody: 'Waiting for the computer to confirm it locked.',
  closeWithoutWaiting: 'Close without waiting',
  // `mayAskAgain`: macOS 15 or later, which asks at the computer about once a month to allow
  // screen recording again; nobody far away can answer it (awayModel.ts `mayAskScreenRecordingAgain`).
  openingTimeoutBody: (computer: string, mayAskAgain: boolean) =>
    mayAskAgain
      ? `${securityComputerFirst(computer)} didn't send a picture. If nobody is at ${securityComputerOrDefault(computer)}, macOS there may be asking to allow screen recording again (about once a month), and someone at ${securityComputerOrDefault(computer)} has to click Allow.`
      : `${securityComputerFirst(computer)} didn't send a picture. Check that it is awake and try again.`,

  // App switcher privacy cover
  screenHiddenTitle: 'Screen hidden',
  screenHiddenBody: (computer: string) => `${securityComputerFirst(computer)} shows again when you come back.`,

  // Stopped on the computer
  hostStoppedTitle: (computer: string) => `${securityComputerFirst(computer)} stopped sharing`,
  hostStoppedBody: 'Stop sharing was pressed there.',
  revokedTitle: 'This phone was removed',
  revokedBody: (computer: string) => `Ask again to be allowed on ${securityComputerOrDefault(computer)}.`,
  sharingDisabledTitle: 'Remote screen was turned off',
  sharingDisabledBody: (computer: string) => `It was turned off on ${securityComputerOrDefault(computer)}.`,
  idleTimeoutTitle: 'Screen sharing ended',
  // The idle timeout counts from this phone's last sign of life (the page answers every 500 ms),
  // so it means the phone was away or lost its connection, not that nobody touched the screen.
  idleTimeoutBody: (computer: string, seconds: number | null) =>
    seconds === null
      ? `This phone was away for a while, so ${securityComputerOrDefault(computer)} stopped sharing.`
      : `This phone was away for more than ${seconds} seconds, so ${securityComputerOrDefault(computer)} stopped sharing.`,
  /** Added to an end card only when the computer said, after the session, that it will ask again. */
  askAgainNextTime: (computer: string) =>
    `Next time someone at ${securityComputerOrDefault(computer)} has to allow this phone again, unless they choose Always allow.`,
  screenStoppedTitle: 'The screen stopped',
  screenStoppedBody: (computer: string) => `${securityComputerFirst(computer)} stopped sending it.`,

  // End and lock receipts
  lockedTitle: (computer: string) => `${securityComputerFirst(computer)} is locked`,
  lockedBody: (computer: string) => `Screen sharing ended. ${securityComputerFirst(computer)} confirmed it.`,
  lockUnknownTitle: (computer: string) => `${securityComputerFirst(computer)} may not be locked`,
  lockUnknownBody: (computer: string) =>
    `Screen sharing ended, but ${securityComputerOrDefault(computer)} didn't say that it locked. Lock it again, or check it when you can.`,
  lockDeniedTitle: (computer: string) => `${securityComputerFirst(computer)} is not locked`,
  lockDeniedBody: "This phone isn't allowed to lock it right now.",
  lockSkippedBody: 'Another device is still using it.',
  lockItAgain: 'Lock it again',
  locking: 'Locking…',
} as const);

/** Waiting-window snapshot viewer, one-tap approval card, and Displays/Windows picker. */
export const RemoteScreenSnapshotCopy = localized({
  computerFallback: 'the computer',
  close: 'Close',
  refresh: 'Refresh',
  loadingPicture: 'Getting a fresh picture…',
  stillNote: 'Still picture. Taps on it do nothing.',
  stillNoteLandscape: (ageShort: string) => `Still picture, ${ageShort}. Taps on it do nothing.`,
  stalePictureNote: (ageLong: string) => `This picture is ${ageLong} old.`,

  // Attention list action
  seeWindow: 'See window',

  // Typed approval card
  approvalTitle: (actor: string, shell: boolean) =>
    shell ? `${actor} wants to run a command` : `${actor} is asking for permission`,
  approvalSub: (tool: string, projectName: string | null | undefined) =>
    projectName !== undefined && projectName !== null && projectName.length > 0 ? `${tool} in ${projectName}` : tool,
  deny: 'Deny',
  allowOnce: 'Allow once',
  sending: 'Sending…',
  tryAgain: 'Try again',
  done: 'Done',

  // Approval receipts
  allowedTitle: 'Allowed once',
  allowedLine: (actor: string, summary: string | null) =>
    summary !== null && summary.length > 0 ? `${actor} is running ${summary}.` : `${actor} was allowed once.`,
  deniedTitle: 'Denied',
  deniedLine: (actor: string) => `${actor} was told no.`,
  alreadyAnsweredTitle: 'Already answered',
  alreadyAnsweredLine: 'This request is no longer waiting.',
  expiredTitle: 'Approval expired',
  expiredLine: (computer: string) => `It timed out on ${computer || 'the computer'}.`,
  permissionDeniedTitle: "Couldn't send your answer",
  permissionDeniedLine: (computer: string) => `This phone isn't allowed to answer on ${computer || 'the computer'}.`,
  sendFailedTitle: "Couldn't send your answer",
  sendFailedLine: 'Try again.',

  // Non-approval waiting card
  waitingTitle: 'Waiting for you',
  waitingBody: (computer: string) => `Open the chat to reply on ${computer || 'the computer'}.`,

  // Footer CTAs
  watchWindowLive: 'Watch this window live',
  watchScreenLive: 'Watch this screen live',
  openChat: 'Open the chat',
  pickAnother: 'Pick another',

  // Window gone / unavailable states (zero old pixels)
  windowClosedTitle: 'That window is closed',
  windowClosedBody: 'Nothing else on the screen is shown.',
  windowProtectedTitle: "This window can't be shown",
  windowProtectedBody: 'The app hides it.',
  targetUnverifiedTitle: "Couldn't find the window",
  targetUnverifiedBody: 'Nothing else on the screen is shown.',
  lockedTitle: 'This computer is locked',
  lockedBody: 'Unlock it there to see its screen.',
  displayAsleepTitle: 'The display is asleep',
  displayAsleepBody: (computer: string) =>
    `Wake the display or open the lid on ${computer || 'the computer'}, then try again.`,
  remoteScreenOffTitle: 'Remote screen is off',
  remoteScreenOffBody: (computer: string) => `Turn on Remote screen on ${computer || 'the computer'} first.`,
  updateNeededTitle: (computer: string) => `Update Ghostex on ${computer || 'this computer'}`,
  updateNeededBody: (computer: string) => `${computer || 'This computer'} doesn't support window pictures yet.`,
  errorTitle: "Couldn't get a fresh picture",
  errorBody: (computer: string) => `${computer || 'The computer'} didn't answer. Try again.`,
  missingComputerTitle: 'Computer not found',
  missingComputerBody: "This computer isn't saved on this phone anymore.",

  // Displays and windows picker
  pickerTitle: 'Displays and windows',
  displaysTab: 'Displays',
  windowsTab: 'Windows',
  onlyThisWindow: 'Only this window',
  hiddenByApp: 'Hidden by the app',
  minimised: 'Minimized',
  noDisplays: 'No displays reported right now.',
  noWindows: 'No windows are open.',
  windowsLoadFailed: "Couldn't get the windows.",
  displayFallbackName: (index: number) => `Display ${index + 1}`,

  // Scope upgrade dialog
  scopeUpgradeTitle: 'Show the whole screen?',
  scopeUpgradeBody: (windowLabel: string, displayLabel: string, computer: string) =>
    `You see only ${windowLabel} now. ${displayLabel} shows everything that is open on ${computer || 'the computer'}.`,
  scopeUpgradeConfirm: (displayLabel: string) => `Show ${displayLabel}`,
  cancel: 'Cancel',

  // Source switching overlay
  openingSource: (label: string) => `Opening ${label}…`,
  openingSourceHeader: (label: string) => `Opening ${label}`,
  couldntOpenSource: (label: string) => `Couldn't open ${label}`,
  goBack: 'Go back',

  // Model fallback errors
  invalidSnapshotAnswer: "Couldn't read the picture from the computer.",
  missingImageData: 'The computer sent an empty picture.',
  unexpectedSnapshotStatus: "Couldn't get a fresh picture from the computer.",
  invalidWindowsAnswer: "Couldn't read the window list from the computer.",
  approvalAlreadyAnswered: 'This approval was already answered.',
  approvalTimedOut: 'This approval request timed out.',
  approvalPermissionDenied: 'This phone is not allowed to answer here.',
  approvalSendFailed: 'Could not send your answer.',

  // Age & fallback labels
  ageJustNow: 'just now',
  ageSecondsAgo: (seconds: number) => `${seconds} s ago`,
  ageMinutesAgo: (minutes: number) => `${minutes} min ago`,
  ageOneSecond: '1 second',
  ageSecondsLong: (seconds: number) => `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`,
  ageMinutesLong: (minutes: number) => `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
  thisWindowFallback: 'this window',
  oneWindowFallback: 'one window',
  windowFallback: 'window',
  windowFallbackName: (id: number) => `Window ${id}`,
  agentFallback: 'Agent',
} as const);

/** Phone microphone hold bar, landscape rail, shortcuts editor, and interruption copy. */
export const RemoteScreenMicCopy = localized({
  microphoneOn: 'Microphone on',
  micOnShort: 'Mic on',
  unavailableTitle: 'Microphone unavailable',
  unavailableBody: (computer: string) => `Update Ghostex on ${computer} to talk into it.`,
  blockedTitle: 'Microphone is blocked',
  blockedBody: "Ghostex can't use this phone's microphone. Turn it on in the phone's Settings.",
  openSettings: 'Open Settings',
  stepTurnOnTitle: 'Turn on Phone microphone',
  stepOn: 'On',
  stepSettingsPath: 'Settings › Devices › Remote screen',
  stepInstallMacTitle: 'Install Ghostex Microphone',
  stepReloadMacTitle: 'Restart sound',
  stepReady: 'Ready',
  stepInstallMacDetail: 'It asks for the password there once and stops sound for a moment',
  stepReloadMacDetail: (computer: string) =>
    `Installed, but ${computer} has not picked it up yet. Click Restart sound on ${computer}: sound stops for a moment, so calls and music cut off and apps that were using sound may need reopening. If it still is not there, restart ${computer} to finish.`,
  stepInstallWinTitle: 'Install a virtual microphone',
  stepInstallWinDetail: (computer: string, address: string) => `Open ${address} on ${computer} and install VB-CABLE.`,
  stepLinuxSoundTitle: 'Install the sound tools',
  stepLinuxSoundFallback: 'Ghostex needs PipeWire or PulseAudio (pactl) there.',
  reopenTitle: 'Microphone not ready yet',
  reopenBody: 'Close this screen and open it again.',
  twoStepsHeading: (computer: string) => `Two steps on ${computer} first`,
  oneStepHeading: (computer: string) => `One step on ${computer} first`,
  setupSettingsLine: 'In Settings › Devices › Remote screen there.',
  setupFootWindowsDevice: 'CABLE Output',
  setupFootMacDevice: 'Ghostex Microphone',
  setupFootnote: (device: string) =>
    `Then pick ${device} in the app that should hear you. This page opens by itself once it is ready.`,
  mutedOnHostTitle: (computer: string) => `Muted on ${computer}`,
  mutedOnHostBody: (computer: string) => `Only ${computer} can unmute your microphone while this screen is open.`,
  talkingTitle: (computer: string) => `Going to ${computer}'s microphone`,
  idleTitle: (computer: string) => `Talk into ${computer}`,
  keptOnElapsed: (elapsed: string) => `On for ${elapsed}. It stays on in every mode.`,
  keptMutedSubtitle: 'Muted. Tap the button to talk again.',
  heardAsSubtitle: (device: string) => `Apps there hear you as ${device}.`,
  // The panel shows these in two lines: each fits a 375 pt phone with a name as long as
  // "Studio MacBook Pro" at normal text size (measured with the system font at 13 pt).
  // Shown only while an app records from Ghostex Microphone, so the driver is loaded and the
  // computer offers no Restart sound then: the line names what can be done there.
  notReachingComputer: (computer: string) =>
    `${computer} hears nothing. Close and reopen the app that should hear you.`,
  couldNotSwitchInput: (computer: string, device: string) =>
    `${computer} could not switch to ${device}. Pick it in the app that should hear you.`,
  appListensElsewhere: (app: string, other: string, device: string) =>
    `${app} uses ${other}. Pick ${device} in its settings.`,
  computerUsesOtherInput: (computer: string, other: string, device: string) =>
    `${computer} uses ${other || 'another microphone'}. Pick ${device} in your app.`,
  noAppListening: (computer: string) => `Nobody on ${computer} is listening yet. Start the app that should hear you.`,
  switchesWhenYouTalk: (computer: string, device: string) => `${computer} switches to ${device} when you talk.`,
  heardBy: (apps: string) => `Heard by ${apps}.`,
  listensNow: (computer: string, device: string) => `${computer} listens to ${device} now.`,
  listensNowInstead: (computer: string, previous: string, device: string) =>
    `${computer} listens to ${device} now, instead of ${previous}.`,
  tapToMute: 'Tap to mute',
  mutedTapToTalk: 'Muted. Tap to talk',
  starting: 'Starting…',
  letGoToStop: 'Let go to stop',
  holdToTalk: 'Hold to talk',
  keptOn: 'Kept on',
  keepOn: 'Keep on',
  mute: 'Mute',
  muted: 'Muted',
  letGo: 'Let go',
  talk: 'Talk',
  shortcutsHeading: (computer: string) => `Shortcuts on ${computer}`,
  edit: 'Edit',
  editShortcutsLabel: 'Edit shortcuts',
  addShortcut: 'Add a shortcut',
  fnOncePreset: 'Globe (fn)',
  fnOncePresetLabel: 'Globe (fn) once',
  fnOnceCaption: 'fn once',
  doubleFnPreset: 'Double fn',
  doubleFnCaption: '2× fn',
  addFnShortcutLabel: 'Add Globe (fn) shortcut',
  presetControlSpace: 'Control + Space',
  presetOptionSpace: 'Option + Space',
  presetAltSpace: 'Alt + Space',
  presetCommandSpace: 'Command + Space',
  presetSuperSpace: 'Super + Space',
  presetDoubleEscape: 'Double Escape',
  presetEscape: 'Escape',
  presetReturn: 'Return',
  presetWinDictation: 'Win + H (Dictation)',
  dictationPresetTitle: 'Dictation',
  shortcutsTitle: 'Shortcuts',
  done: 'Done',
  shortcutFallback: 'Shortcut',
  namePlaceholder: 'Name',
  keysPlaceholder: 'Keys',
  /** Under a shortcut whose keys come from the computer: read from the app's own setting. */
  keysFromApp: (app: string) => `Same keys as ${app} uses on the computer`,
  /** The app has nothing saved, so it uses its documented default. */
  keysAppDefault: (app: string) => `${app}'s default keys`,
  /** Something is saved but could not be read: the documented default stands in. */
  keysAppUnreadable: (app: string) =>
    `${app}'s default keys. Couldn't read its own setting; if you changed it there, change these too.`,
  shortcutNameLabel: (label: string) => `${label || 'Shortcut'} name`,
  changeKeysLabel: (label: string) => `Change keys for ${label || 'shortcut'}`,
  removeShortcutLabel: (label: string) => `Remove ${label || 'shortcut'}`,
  shortcutsHint: (computer: string) =>
    `Tap the keys to press new ones. They are pressed on ${computer}, in this order.`,
  interruptedBackground: 'Microphone stopped because Ghostex moved to the background.',
  interruptedCall: 'Microphone stopped because another call or app took over the audio.',
  interruptedRouteChange: 'Microphone stopped because your headset or audio output changed.',
  interruptedTrackEnded: 'Microphone stopped unexpectedly. Tap to start again.',
  interruptedHostRevoked: 'Microphone was turned off on the computer or taken by another device.',
  interruptedDisconnected: 'Microphone stopped because the connection dropped or was too slow.',
  driverMissingFallback:
    'Install Ghostex Microphone on the computer in Settings › Devices › Remote screen to use your phone microphone.',
  viewerNotReady: 'Remote screen is not ready yet.',
  computerLockedMessage: 'Unlock it there to use your phone microphone.',
  cannotControlMessage: "This computer doesn't take your phone microphone right now.",
  updateNeededMessage: 'Update Ghostex on the computer to use your phone microphone.',
  hostDisabledMessage: 'Phone microphone is turned off on the computer (Settings › Devices › Remote screen).',
  mutedByHostMessage: 'Muted on the computer while this screen is open. Only the computer can unmute it.',
  permissionNeededMessage: 'Ghostex needs microphone access to send your voice to the computer.',
} as const);

/** Voice & Agent drawer, Freefall tab, Freefall strip overlay, Agents tab, and dictation. */
export const RemoteScreenVoiceCopy = localized({
  defaultComputer: 'your computer',
  tabMicrophone: 'Microphone',
  tabFreefall: 'Freefall',
  tabAgents: 'Agents',
  tabsLabel: 'Voice and agents tabs',
  you: 'You',

  // Freefall status headers
  statusUpdateNeeded: 'Update needed',
  statusOffline: 'Offline',
  statusReconnecting: 'Reconnecting…',
  statusConnecting: 'Connecting…',
  statusCheckingEllipsis: 'Checking…',
  statusChecking: 'Checking',
  statusStartingEllipsis: 'Starting…',
  statusGhostexClosed: 'Ghostex closed',
  statusTurnedOff: 'Turned off',
  statusWaitingForYou: 'Waiting for you',
  statusStarting: 'Starting',
  statusNotInstalled: 'Not installed',
  statusInstalling: 'Installing',
  statusStopped: 'Stopped',
  statusMuted: 'Muted',
  statusListening: 'Listening',
  statusReady: 'Ready',
  statusOff: 'Off',

  // Voice agent status headers
  statusPaused: 'Paused',
  statusSpeaking: 'Speaking',
  statusThinking: 'Thinking',
  statusWorking: 'Working',

  // Freefall non-running screens
  updateGhostexTitle: (host: string) => `Update Ghostex on ${host}`,
  updateGhostexBody: 'Update Ghostex there to watch Freefall and send instructions from this phone.',
  ghostexClosedTitle: (host: string) => `Ghostex is closed on ${host}`,
  ghostexClosedBody: 'Open it there to use Freefall.',
  checkAgain: 'Check again',
  freefallDisabledTitle: (host: string) => `Freefall is off on ${host}`,
  freefallDisabledBody: (host: string) => `Turn it on in Settings › Extensions › Freefall on ${host} to use it here.`,
  freefallUnsupportedTitle: (host: string) => `Freefall doesn't run on ${host}`,
  freefallOffTitle: 'Freefall is off',
  freefallOffBody: (host: string) => `It opens apps, clicks and types on ${host} for you, and you watch it here.`,
  startFreefall: 'Start Freefall',
  freefallMicStaysOff: (host: string) => `${host}'s own microphone stays off.`,
  notInstalledTitle: "Freefall isn't installed",
  notInstalledBody: 'It takes a few minutes the first time.',
  installFreefall: 'Install Freefall',
  installingEllipsis: 'Installing…',
  cantReachComputer: (host: string) => `Can't reach ${host}`,
  installingFreefall: 'Installing Freefall…',
  checkingFreefall: 'Checking Freefall…',
  startingFreefall: 'Starting Freefall…',
  tryAgain: 'Try again',
  freefallStoppedTitle: 'Freefall stopped',
  freefallStoppedFallback: 'Something stopped Freefall.',

  // Freefall active tab
  reconnectFreefallLabel: 'Reconnect Freefall',
  retry: 'Retry',
  stopTaskLabel: 'Stop Freefall task',
  stop: 'Stop',
  freefallOptionsLabel: 'Freefall options',
  allowPermissions: (permissions: string, host: string) => `Allow ${permissions} for Ghostex on ${host}.`,
  emptyRowsHint: 'Type or hold the microphone. You see every step here.',
  workingEllipsis: 'Working…',
  questionEnded: 'That question ended.',
  dismissErrorLabel: 'Dismiss error',
  dismissDictationErrorLabel: 'Dismiss dictation error',
  freefallAsksFirst: 'Freefall asks first',
  cuaDriverBehindTitle: 'Cua driver is out of date',
  cuaDriverBetterBrowsers: (latest: string, current: string) =>
    `Version ${latest} controls browsers much better than your ${current}. Updating interrupts agents using it.`,
  cuaDriverNewerVersion: (latest: string, current: string) =>
    `Version ${latest} is out, and you have ${current}. Updating interrupts agents using it.`,
  cuaDriverUpdatingTitle: 'Updating the Cua driver',
  cuaDriverGettingReady: 'Getting ready',
  cuaDriverUpdatedTitle: 'Cua driver updated',
  cuaDriverUpdatedBody: (current: string) => `Agents you start now use version ${current}.`,
  cuaDriverFailedTitle: "Cua driver wasn't updated",
  cuaDriverUpdate: 'Update',
  cuaDriverNotNow: 'Not now',
  cuaDriverDone: 'Done',
  dontAllow: "Don't allow",
  allow: 'Allow',
  sendingEllipsis: 'Sending…',
  listeningEllipsis: 'Listening…',
  transcribingEllipsis: 'Transcribing…',
  askPlaceholder: 'Ask Freefall to do something…',
  askInputLabel: 'Ask Freefall to do something',
  sendInstructionLabel: 'Send instruction to Freefall',
  releaseDictationLabel: 'Release to finish dictating',
  holdDictationLabel: 'Hold to dictate to Freefall',

  // Freefall options menu
  freefallMenuTitle: 'Freefall',
  whatFreefallMayDo: 'What Freefall may do',
  modeDryRunTitle: 'Dry run',
  modeDryRunDetail: 'Plans steps without clicking or typing',
  modeBackgroundTitle: 'Background',
  modeBackgroundDetail: 'Acts inside one app while your pointer stays put',
  modeDriveTitle: 'Drive',
  modeDriveDetail: 'Uses the mouse and keyboard directly',
  computerMicrophoneSection: 'Computer microphone',
  listenOnComputerMic: (host: string) => `Listen on ${host}'s microphone`,
  computerMicListening: (host: string) => `${host}'s microphone is listening to the room.`,
  computerMicTurnsOn: (host: string) => `Turns on ${host}'s own microphone and hears the room.`,
  on: 'On',
  off: 'Off',
  unmuteComputerMic: (host: string) => `Unmute ${host}'s microphone`,
  muteComputerMic: (host: string) => `Mute ${host}'s microphone`,
  turnOffFreefall: 'Turn off Freefall',

  // Freefall compact strip overlay
  overlayOpenConfirmLabel: 'Freefall asks first. Open Freefall to answer.',
  overlayOpenWorkingLabel: (text: string) => `Open Freefall: ${text}`,
  overlayAnswerLabel: 'Answer Freefall',
  answer: 'Answer',
  freefallIsWorking: 'Freefall is working',

  // Agents tab
  voiceUnavailableTitle: 'Voice agent unavailable',
  voiceUnavailableBody: "Voice calls aren't supported on this device.",
  talkToAgentsTitle: 'Talk to your Ghostex agents',
  talkToAgentsBody: (host: string) =>
    `Ask about your work on ${host} without leaving this screen. The call keeps going if you close it.`,
  voiceAgentOffBody: (host: string) =>
    `Voice agent is turned off on ${host}. Turn it on in Settings › Extensions there.`,
  start: 'Start',
  holdToSpeak: 'Hold to speak',
  holdToTalk: 'Hold to talk',
  voiceAgentOptionsLabel: 'Voice agent options',
  /** The phone has one call for all computers; this one is with another computer. */
  onCallWith: (computer: string) => `On a call with ${computer}`,
  goAheadListening: "Go ahead, I'm listening.",
  typeToAgentPlaceholder: 'Type to your voice agent…',
  sendAgentMessageLabel: 'Send typed message to voice agent',
  mute: 'Mute',
  unmute: 'Unmute',
  hangUpLabel: 'Hang up voice call',
  voiceAgentMenuTitle: 'Voice agent',
  callControlsSection: 'Call controls',
  hideTextInput: 'Hide text input',
  typeAMessage: 'Type a message',
  typeAMessageDetail: 'Send a typed message while staying muted',
  callModeTitle: 'Call mode',
  callModeHandsFreeDetail: 'Hands-free regular call',
  callModePtt: 'Push-to-talk',
  callModeRegular: 'Regular',
  stopSpeakingTitle: 'Stop speaking',
  stopSpeakingDetail: 'Interrupt the current reply',

  // Microphone fallback inside VoiceAgentDock
  sessionSettings: 'Screen settings',

  // Dictation & Freefall command error messages
  dictationNothingHeard: 'Nothing was heard. Try speaking again.',
  dictationUnavailable: 'Dictation is not available on this computer.',
  dictationSaveFailed: 'Could not save the recording. Try again.',
  errTurnedOff: (host: string) => `Freefall is off on ${host}. Turn it on in Settings › Extensions › Freefall there.`,
  errNotInstalled: (host: string) => `Freefall isn't installed on ${host} yet.`,
  errNotRunning: 'Freefall is not running right now. Turn it on first.',
  errMissingKey: (host: string) => `Live mode needs an API key in Settings › Extensions › Freefall on ${host}.`,
  errDriveNotAllowed: (host: string) =>
    `Drive mode is off on ${host}. Allow it in Settings › Extensions › Freefall there.`,
  errConfirmExpired: 'That question is no longer waiting.',
  errConfirmMismatch: 'A newer question is waiting. Check that one.',
  errDependencyUnavailable: (host: string) => `The Ghostex app isn't open on ${host}. Open it there and try again.`,
  errUnreachable: (host: string) => `Can't reach Ghostex on ${host} right now.`,
  errNoAnswerToText: (host: string) => `No answer from ${host}. Check the steps above before sending it again.`,
  errPhoneNotAllowed: (host: string) => `Allow this phone for Remote screen on ${host} first.`,
  errRemoteScreenOff: (host: string) => `Turn on Allow remote screen on ${host} first.`,
  errForbidden: 'Only your own devices can control Freefall.',
  errGeneric: 'Freefall could not finish that. Try again.',
  errUnexpectedState: 'Could not read Freefall from the computer.',
  errCouldNotReach: 'Could not reach the computer.',
  errTypeFirst: 'Type or dictate an instruction first.',
  errMissingConfirmId: 'That question is no longer waiting.',
  errConfirmInFlight: 'Sending your answer…',
  errDefaultComputer: 'that computer',
  errUpdateToControl: (host: string) => `Update Ghostex on ${host} to control Freefall from your phone.`,
} as const);

/** Files transfer & picker fallback error copy (`filesApi.ts`, `FilesSheet.tsx`). */
export const RemoteScreenFilesErrorCopy = localized({
  notAllowed: 'Not allowed on this computer.',
  notFound: 'Not found on this computer.',
  tooLarge: 'File is too large.',
  noSpace: 'Not enough free space on the computer.',
  httpFailed: "That didn't work. Try again.",
  noAnswer: 'The computer did not answer.',
  noAnswerTryAgain: 'The computer did not answer. Try again.',
  openFolderTryAgain: 'Could not open this folder. Try again.',
  openFolderFailed: 'Could not open this folder.',
  downloadUnavailable: 'The downloaded file is no longer available.',
  downloadIncomplete: 'Download did not complete.',
  downloadFailed: "Couldn't download this file.",
  uploadFailed: "Couldn't send this file.",
  openPhotosFailed: 'Could not open Photos.',
  openCameraFailed: 'Could not open the camera.',
  openFilesFailed: 'Could not open Files.',
  savePictureFailed: 'Could not save the picture',
  sharePictureFailed: 'Could not share the picture',
  copyPictureFailed: 'Could not copy the picture',
} as const);

/** Entry fallback, legacy lock, quality presets, and Android permission messages. */
export const RemoteScreenMiscCopy = localized({
  updateToLockOnEnd: 'Update Ghostex on this computer to lock it when you close the screen.',
  stepHelperInstalledTitle: 'Screen helper installed',
  stepHelperInstalledReady: (computer: string) => `Ghostex on ${computer} includes the screen helper.`,
  stepHelperInstalledMissing: (computer: string) => `Update Ghostex on ${computer} to install the screen helper.`,
  stepRemoteOnTitle: 'Remote screen turned on',
  stepRemoteOnReady: (computer: string) => `Remote screen is on for ${computer}.`,
  stepRemoteOnMissing: (computer: string) => `Open Settings › Devices › Remote screen on ${computer} and turn it on.`,
  // These rows are used only when an older computer sends no steps of its own; a newer one names
  // each row as its own macOS does (server switch.rs). So they name both: macOS 15 renamed Screen
  // Recording, and macOS 27 renamed Accessibility.
  stepScreenRecordingTitle: 'Screen & System Audio Recording (Screen Recording before macOS 15)',
  stepScreenRecordingReady: (computer: string) => `Allowed for GhostexScreen on ${computer}.`,
  stepScreenRecordingMissing: (computer: string) =>
    `On ${computer}, turn on GhostexScreen in System Settings › Privacy & Security › Screen & System Audio Recording (Screen Recording before macOS 15).`,
  stepAccessibilityTitle: 'Accessibility (mouse & keyboard)',
  stepAccessibilityReady: (computer: string) => `Allowed for GhostexScreen on ${computer}.`,
  stepAccessibilityMissing: (computer: string) =>
    `On ${computer}, turn on GhostexScreen in System Settings › Privacy & Security › Accessibility (Device Control and Data Access on macOS 27) to control the screen.`,
} as const);
