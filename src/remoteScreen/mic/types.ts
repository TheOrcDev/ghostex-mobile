/**
 * Shared types for the headless phone-to-computer Remote screen microphone controller.
 * Designed for Voice deck and (`MicHoldBar`) to dress without
 * duplicating permission, interruption, or WebView bridge logic.
 */

import type { RemoteScreenPermissionResult, RemoteScreenPermissionStatus } from '../android/permissions';

/** Generous retention offset so sliding a finger off a push-to-talk button never cancels it. */
export const PTT_RETENTION = { top: 2000, bottom: 2000, left: 2000, right: 2000 } as const;

/** Transmission mode: hold-to-talk (`ptt`) or continuous stream (`live`). */
export type RemoteScreenMicMode = 'ptt' | 'live';

/**
 * High-level microphone state for UI rendering:
 * - `off`: ready to talk, currently idle.
 * - `connecting`: requesting OS permission or initializing WebView audio capture.
 * - `armed`: PTT warm-idle window after release (sink kept warm, NOT transmitting audio).
 * - `on`: actively streaming phone microphone audio to the computer.
 * - `blocked`: OS microphone permission denied or permanently blocked (offer Settings when `!canAskAgain`).
 * - `muted-by-host`: temporarily muted for this session from the computer's share bar (only the computer can unmute).
 * - `driver-missing`: computer has no virtual microphone driver/sink ready (e.g. Ghostex Microphone not installed).
 * - `host-disabled`: computer's `remoteScreenMic` setting is turned off.
 * - `computer-locked`: the computer's lock screen is up; its microphone takes nothing until it is unlocked.
 * - `cannot-control`: the computer takes no input from this phone now, its microphone included.
 * - `interrupted`: stopped by a phone call, headset/audio route change, app backgrounding, or host revocation.
 * - `error`: capture or transport error (no microphone hardware, insecure context, or unexpected failure).
 */
export type RemoteScreenMicStatus =
  | 'off'
  | 'connecting'
  | 'armed'
  | 'on'
  | 'blocked'
  | 'muted-by-host'
  | 'driver-missing'
  | 'host-disabled'
  | 'computer-locked'
  | 'cannot-control'
  | 'interrupted'
  | 'error';

export type RemoteScreenMicInterruptionReason =
  | 'background'
  | 'call'
  | 'route-change'
  | 'track-ended'
  | 'host-revoked'
  | 'disconnected';

export type RemoteScreenMicErrorCode = 'not-allowed' | 'no-device' | 'insecure-context' | 'failed';

/** Additive virtual microphone backend metadata from `/api/remoteScreenStatus` or `/api/remoteScreenMicStatus`. */
export type RemoteScreenMicDriverInfo = {
  platform?: string;
  backend?: 'ghostex-driver' | 'pipewire' | 'virtual-cable' | 'none' | string;
  ready: boolean;
  driverInstalled?: boolean;
  driverLoaded?: boolean;
  deviceName?: string | null;
  installHint?: string | null;
  setupUrl?: string | null;
};

/** Host and session inputs observed by `MicController`. */
export type RemoteScreenMicHostContext = {
  /** True once the viewer WebView is connected to the remote screen stream. */
  connected: boolean;
  /** The computer takes no input from this phone now (`hello.readOnly`). */
  cannotControl: boolean;
  /** Computer's `remoteScreenMic` toggle; `null`/`undefined` means unknown (older server or rely on viewer page `hello.mic`). */
  micEnabled?: boolean | null;
  /** Explicitly `false` when connected to an older computer without microphone support. */
  micSupported?: boolean;
  /** Session-only mute toggled from the computer's share bar (`status.micMuted`); only the computer can undo it. */
  micMuted?: boolean;
  /** True when the remote computer's screen is currently locked (automatically stops mic and never auto-resumes). */
  computerLocked?: boolean;
  /** True when the computer reports any viewer actively transmitting mic audio. */
  hostMicActive?: boolean;
  /** Optional driver readiness details from gxserver (`micDriver`). */
  micDriver?: RemoteScreenMicDriverInfo | null;
};

/** What the computer's virtual microphone received in the last 50 ms (measured on the computer). */
export type RemoteScreenMicComputerLevel = {
  /** Level of the samples handed to the virtual microphone, `[0, 1]` on the same scale as `level`. */
  level: number;
  peak: number;
  /** The computer plays this viewer's audio right now. */
  talking: boolean;
  /** Times its playback ran dry this burst (concealed). */
  holes: number;
  bufferMs: number;
};

/** Which apps record from the virtual microphone and what the computer's default input is. */
export type RemoteScreenMicListeners = {
  apps: string[];
  /** Some app records from the virtual microphone (`null` when the computer does not say). */
  any: boolean | null;
  defaultInput: string | null;
  defaultIsVirtualMic: boolean | null;
  /** Apps recording from another input (they have their own microphone picked). */
  elsewhere: Array<{ app: string; device: string }>;
};

/** Whether the virtual microphone is the computer's default input, and what made it so: a press
 * on computers that switch on the press, opening the panel on older ones. */
export type RemoteScreenMicRoute = {
  routed: boolean;
  switched: boolean;
  previous: string | null;
  current: string | null;
  /** `onPress`: the panel opened and nothing switches before the press. */
  reason: 'noDevice' | 'failed' | 'unsupported' | 'onPress' | null;
};

/** Message posted by `voxl/web/src/client/mic.ts` over `ReactNativeWebView.postMessage`. */
export type RemoteScreenMicPageMessage = {
  type: 'voxl-mic';
  offered: boolean;
  active: boolean;
  armed: boolean;
  mode: RemoteScreenMicMode;
  level: number;
  error: string | null;
  errorCode: RemoteScreenMicErrorCode | null;
  interruptedReason: RemoteScreenMicInterruptionReason | null;
  codec: 'opus' | 'pcm' | null;
  /** The page understands `voxlMic.arm` (supported by newer computers). */
  armSupported: boolean;
  /** The page keeps the panel's capture warm (`voxlMic.arm(true)`). */
  held: boolean;
  computer: RemoteScreenMicComputerLevel | null;
  listeners: RemoteScreenMicListeners | null;
  route: RemoteScreenMicRoute | null;
  seq?: number;
};

/** Commands sent from React Native (`MicController`) to the viewer page (`window.voxlMic`). */
export type RemoteScreenMicCommand =
  | { action: 'start'; mode: RemoteScreenMicMode }
  | { action: 'stop'; reason?: RemoteScreenMicInterruptionReason }
  | { action: 'pttDown' }
  | { action: 'pttUp' }
  | { action: 'setMode'; mode: RemoteScreenMicMode }
  | { action: 'arm'; on: boolean }
  | { action: 'sync' };

/** Pluggable WebView transport. */
export interface RemoteScreenMicTransport {
  send(command: RemoteScreenMicCommand): boolean;
}

/** Injectable permission adapter. */
export interface RemoteScreenMicPermissions {
  check(): Promise<boolean | null>;
  request(purpose?: string): Promise<RemoteScreenPermissionResult>;
  openSettings(): Promise<boolean>;
}

/** High-frequency real-time audio meter sample emitted independently of discrete UI state. */
export type RemoteScreenMicLevel = {
  /** Smoothed real-time input level in `[0, 1]` for meter animations. */
  level: number;
  /** Short-window peak hold level in `[0, 1]` for meter peak indicators. */
  peakLevel: number;
  /** Level the computer measured on what its virtual microphone received; `null` from computers that do not report it. */
  computerLevel: number | null;
};

/**
 * Whether the computer really hears this phone:
 * - `unknown`: the computer does not report it (older Ghostex) or nothing is being sent.
 * - `hearing`: the computer's virtual microphone receives your voice.
 * - `silent`: you speak, but the computer receives nothing.
 */
export type RemoteScreenMicHearing = 'unknown' | 'hearing' | 'silent';

/** Immutable snapshot exposed to headless hooks and UI components. */
export type RemoteScreenMicSnapshot = {
  status: RemoteScreenMicStatus;
  mode: RemoteScreenMicMode;
  /** True only while audio is actively streaming to the computer (`status === 'on'`). */
  isTalking: boolean;
  /** True while the capture pipeline is held warm between PTT bursts (`status === 'armed'`). */
  isArmed: boolean;
  /** True while Keep on (hands-free) mode is latched on (stays true when temporarily muted via tap). */
  keptOn: boolean;
  /** True while Keep on is latched on and temporarily muted via the big button (`Muted. Tap to talk`). */
  keptMuted: boolean;
  /** Epoch milliseconds when the current continuous Keep on transmission started, or `null` when not live. */
  liveStartedAtMs: number | null;
  /** True when the user can press PTT or start Live right now. */
  canTalk: boolean;
  /** Smoothed real-time input level in `[0, 1]` for meter animations. */
  level: number;
  /** Short-window peak hold level in `[0, 1]` for meter peak indicators. */
  peakLevel: number;
  /** Active encoder reported by the viewer page (`'opus'` or `'pcm'`), or `null` when idle. */
  codec: 'opus' | 'pcm' | null;
  /** Last known OS permission status (`'unknown'` before first check/request). */
  permission: RemoteScreenPermissionStatus | 'unknown';
  /** False when the OS permanently blocked microphone access and the user must open Settings. */
  canAskAgain: boolean;
  /** Non-null when the mic was stopped by a call, route change, backgrounding, or host action. */
  interruptionReason: RemoteScreenMicInterruptionReason | null;
  /** Plain user-facing explanation for blocked / driver-missing / interrupted / error states. */
  message: string | null;
  /** Virtual microphone name apps see on the computer (e.g. `"Ghostex Microphone"`). */
  driverDeviceName: string | null;
  /** Host-supplied setup hint when the computer's virtual microphone driver is missing. */
  driverInstallHint: string | null;
  /** Optional setup URL (e.g. Windows virtual cable fallback). */
  driverSetupUrl: string | null;
  /** Whether the viewer page currently reports `hello.mic === true`. */
  pageOffered: boolean | null;
  /** Whether the computer currently reports active viewer microphone audio. */
  hostMicActive: boolean;
  /** Raw last error message from capture/transport, if any. */
  lastError: string | null;
  /** The viewer page keeps the capture warm for this panel, so a press sends at once. */
  warm: boolean;
  /** Whether the computer really hears this phone (see `RemoteScreenMicHearing`). */
  hearing: RemoteScreenMicHearing;
  /** Apps on the computer recording from its virtual microphone, when the computer says. */
  listeners: RemoteScreenMicListeners | null;
  /** What opening the panel did to the computer's default input, once known. */
  route: RemoteScreenMicRoute | null;
  /** The computer switched, but reports since then say its default input is another one (on a
   * computer that switches on the press: while the press lasts). */
  routeContradicted: boolean;
  /** Talking for a while (longer on a computer that switches on the press, see
   * `switchesOnPress`) while no app on the computer records from its virtual microphone. */
  nobodyListening: boolean;
  /** The computer switches its input on each press and gives it back after the last word (it said
   * `reason: 'onPress'` when the panel opened); older computers switch when the panel opens. */
  switchesOnPress: boolean;
  /** Well after the switch an app still records from another microphone and none from the virtual
   * one: it has its own microphone picked (apps that follow the input open it within ~2 s). */
  elsewhereAfterSwitch: boolean;
};
