/**
 * Headless controller for streaming the phone's microphone to the remote computer during a
 * Remote screen session.
 * Responsibilities:
 * - Coordinates OS microphone permission via `requestRemoteScreenMicPermission`.
 * - Drives Push-to-Talk (`ptt`) and continuous (`live`) modes over the viewer page's `window.voxlMic` API.
 * - Handles the PTT early-release race (lifting the finger while an async permission dialog or
 *   WebView capture start is still pending never leaves the microphone stuck on).
 * - Smooths and decays real-time input level meter values (`level` and `peakLevel` in `[0, 1]`).
 * - Immediately stops transmission on interruptions: phone calls, audio session focus loss,
 *   headset/Bluetooth route changes, MediaStreamTrack ending, host revocation, disconnect, or
 *   app leaving the foreground (`background` / `inactive`).
 * - Exposes clear, deterministic states (`off`, `connecting`, `armed`, `on`, `blocked`,
 *  `driver-missing`, `host-disabled`, `computer-locked`, `cannot-control`, `interrupted`, `error`) for UI.
 */

import { RemoteScreenMicCopy } from '../../copy/remoteScreen';
import type { RemoteScreenPermissionStatus } from '../android/permissions';
import { parseMicPageMessage } from './webViewTransport';
import type {
  RemoteScreenMicComputerLevel,
  RemoteScreenMicErrorCode,
  RemoteScreenMicHearing,
  RemoteScreenMicHostContext,
  RemoteScreenMicInterruptionReason,
  RemoteScreenMicLevel,
  RemoteScreenMicListeners,
  RemoteScreenMicMode,
  RemoteScreenMicPageMessage,
  RemoteScreenMicPermissions,
  RemoteScreenMicRoute,
  RemoteScreenMicSnapshot,
  RemoteScreenMicStatus,
  RemoteScreenMicTransport,
} from './types';

const LEVEL_STALE_DECAY_MS = 350;
const PEAK_HOLD_MS = 600;
const SMOOTH_ATTACK = 0.65;
const SMOOTH_RELEASE = 0.25;
/** Phone level that counts as speech, and computer level that counts as receiving it. */
const PHONE_VOICE_LEVEL = 0.08;
const COMPUTER_VOICE_LEVEL = 0.02;
/** Speech on the phone with nothing at the computer for this long means it does not arrive. */
const SILENT_AFTER_MS = 1500;
/** A computer level older than this is not news any more. */
const COMPUTER_LEVEL_FRESH_MS = 600;
/** Talking this long with no app recording from the virtual microphone is worth saying. */
const NOBODY_LISTENING_AFTER_MS = 1000;
/** The same on a computer that switches on the press: an app that follows the input opens it only
 * then (Skydive took 2.2 s), and the computer holds the first words up to 2.5 s for it. */
const NOBODY_LISTENING_ON_PRESS_MS = 2600;
/** Apps that follow the computer's input open the new one within ~2 s of the switch; one still on
 * another microphone after this has its own microphone picked. */
const FOLLOW_SWITCH_GRACE_MS = 3000;
/** A press sent while the page still opens its capture: "on" waits this long for its echo. */
const ARMING_CONFIRM_MS = 2500;
/**
 * Keep on that was on when the link dropped goes on again by itself if the link is back within
 * this long (the computer has its own microphone back meanwhile).
 *
 * CDXC:RemoteScreen 2026-12-22 WHY: because the computer restores its own microphone as soon as the phone leaves, a short Wi-Fi drop must not end a long dictation. Later than this, or after leaving the panel or the app, a call, or Keep on switched off, it stays off; it never starts a microphone the user did not ask for and shows red as always.
 */
const KEEP_ON_RESUME_MS = 10_000;
/** How long a shortcut waits for the computer to switch its input (it usually takes ~200 ms). */
const ROUTE_WAIT_MS = 600;
/** A press to a warm page shows "on" at once; without the page's echo by then it was refused. */
const OPTIMISTIC_CONFIRM_MS = 700;
/** The computer reports its default input about once a second: after this a report saying it is
 * not Ghostex Microphone is believed even without one saying it is. */
const ROUTE_REPORT_GRACE_MS = 1500;
/** How soon a page that still holds a let-go panel is told again. */
const DISARM_RESEND_MS = 500;
/** How long after the permission answer the app may take to be in front again. */
const ACTIVE_AFTER_ASKING_MS = 2000;

export type MicControllerListener = (snapshot: RemoteScreenMicSnapshot) => void;
export type MicLevelListener = (meter: RemoteScreenMicLevel) => void;

export type MicControllerOptions = {
  transport: RemoteScreenMicTransport;
  permissions: RemoteScreenMicPermissions;
  initialMode?: RemoteScreenMicMode;
  hostContext?: Partial<RemoteScreenMicHostContext>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
  /** Fired right before the phone microphone starts so sibling voice features (Freefall dictation, Agents call) can stop. */
  onBeforeStart?: () => void;
  onInterruption?: (reason: RemoteScreenMicInterruptionReason) => void;
  onError?: (message: string, code: RemoteScreenMicErrorCode | null) => void;
};

const DEFAULT_HOST_CONTEXT: RemoteScreenMicHostContext = {
  connected: false,
  cannotControl: false,
  micEnabled: null,
  micSupported: true,
  micMuted: false,
  computerLocked: false,
  hostMicActive: false,
  micDriver: null,
};

function interruptionMessage(reason: RemoteScreenMicInterruptionReason): string {
  switch (reason) {
    case 'background':
      return RemoteScreenMicCopy.interruptedBackground;
    case 'call':
      return RemoteScreenMicCopy.interruptedCall;
    case 'route-change':
      return RemoteScreenMicCopy.interruptedRouteChange;
    case 'track-ended':
      return RemoteScreenMicCopy.interruptedTrackEnded;
    case 'host-revoked':
      return RemoteScreenMicCopy.interruptedHostRevoked;
    case 'disconnected':
      return RemoteScreenMicCopy.interruptedDisconnected;
  }
}

function driverMissingMessage(context: RemoteScreenMicHostContext): string {
  const hint = context.micDriver?.installHint?.trim();
  if (hint) return hint;
  return RemoteScreenMicCopy.driverMissingFallback;
}

export class MicController {
  private readonly transport: RemoteScreenMicTransport;
  private readonly permissions: RemoteScreenMicPermissions;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimer: (handle: ReturnType<typeof setTimeout>) => void;
  private readonly onBeforeStart?: () => void;
  private readonly onInterruption?: (reason: RemoteScreenMicInterruptionReason) => void;
  private readonly onError?: (message: string, code: RemoteScreenMicErrorCode | null) => void;

  private readonly listeners = new Set<MicControllerListener>();
  private readonly levelListeners = new Set<MicLevelListener>();

  private hostContext: RemoteScreenMicHostContext;
  private mode: RemoteScreenMicMode;
  private permission: RemoteScreenPermissionStatus | 'unknown' = 'unknown';
  private canAskAgain = true;
  private permissionMessage: string | null = null;

  private connecting = false;
  private pttHeld = false;
  private pttCommandSent = false;
  private keptOn = false;
  private keptMuted = false;
  private liveStartedAtMs: number | null = null;
  private actionToken = 0;

  private pageOffered: boolean | null = null;
  private pageActive = false;
  private pageArmed = false;
  private pageCodec: 'opus' | 'pcm' | null = null;
  private pageError: string | null = null;
  private pageErrorCode: RemoteScreenMicErrorCode | null = null;
  private lastPageSeq = -1;

  private interruptionReason: RemoteScreenMicInterruptionReason | null = null;
  /** The interruption the page's last message carried (`null` once it said it was over). */
  private lastPageInterruption: RemoteScreenMicInterruptionReason | null = null;

  private smoothedLevel = 0;
  private peakLevel = 0;
  private peakAtMs = 0;
  private levelDecayTimer: ReturnType<typeof setTimeout> | null = null;

  /** The Voice > Microphone panel is on screen (`setPanelOpen`). */
  private panelOpen = false;
  /** The person has the microphone panel picked, also while a stale picture hides it. */
  private panelChosen = false;
  /** The system's microphone question is up; it makes the app inactive by itself. */
  private askingPermission = false;
  private activeWaiters: Array<() => void> = [];
  /** `arm(true)` went to the page for this panel. */
  private armRequested = false;
  private pageArmSupported = false;
  private pageHeld = false;
  /** Status `on` right away when a press went to a warm page (it starts in the same frame). */
  private optimisticOn = false;
  private optimisticTimer: ReturnType<typeof setTimeout> | null = null;
  /** Ghostex left the screen (`AppState` not active): nothing listens. */
  private inBackground = false;
  /** A phone call, Siri or an alarm took the audio (`focusPaused` until `focusResumed`). */
  private inCall = false;
  /** Freefall dictation or a Ghostex voice call uses the phone's microphone. */
  private otherVoiceSource = false;
  private lastDisarmAtMs = Number.NEGATIVE_INFINITY;
  /** When the computer last said what it did to its default input. */
  private routeAtMs = 0;
  /** This link's computer switches its input on each press (see the snapshot's field). */
  private switchesOnPress = false;
  /** Keep on was on when the link dropped (see `KEEP_ON_RESUME_MS`). */
  private keepOnResume: { untilMs: number; muted: boolean } | null = null;
  /** A report after the route said the default input is Ghostex Microphone. */
  private routeConfirmed = false;
  private computer: RemoteScreenMicComputerLevel | null = null;
  private computerAtMs = 0;
  private computerSmoothed: number | null = null;
  private computerListeners: RemoteScreenMicListeners | null = null;
  private emittedComputerLevel: number | null = null;
  private route: RemoteScreenMicRoute | null = null;
  private routeWaiters: Array<() => void> = [];
  private talkStartedAtMs: number | null = null;
  private lastHearingAtMs = 0;
  private phoneVoiceMs = 0;
  private computerVoiceMs = 0;
  private hearing: RemoteScreenMicHearing = 'unknown';

  private disposed = false;
  private cachedSnapshot: RemoteScreenMicSnapshot;

  constructor(options: MicControllerOptions) {
    this.transport = options.transport;
    this.permissions = options.permissions;
    this.mode = options.initialMode ?? 'ptt';
    this.hostContext = { ...DEFAULT_HOST_CONTEXT, ...options.hostContext };
    this.now = options.now ?? (() => Date.now());
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));
    this.onBeforeStart = options.onBeforeStart;
    this.onInterruption = options.onInterruption;
    this.onError = options.onError;
    this.cachedSnapshot = this.buildSnapshot();
  }

  /** Returns the current immutable microphone snapshot. */
  getState(): RemoteScreenMicSnapshot {
    return this.cachedSnapshot;
  }

  /** Subscribes to discrete state changes (never fires for 20 Hz level-meter ticks); returns unsubscribe. */
  subscribe(listener: MicControllerListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Returns the current live audio level meter sample (`[0, 1]`). */
  getLevel(): RemoteScreenMicLevel {
    return { level: this.smoothedLevel, peakLevel: this.peakLevel, computerLevel: this.computerSmoothed };
  }

  /**
   * The Voice > Microphone panel appeared (`true`) or went away. While it is open and this phone
   * may talk, the viewer page keeps its capture warm and the computer makes its virtual microphone
   * the default input (`voxlMic.arm`), so a press sends at once. Nothing leaves the phone before a
   * press.
   */
  setPanelOpen(open: boolean): void {
    if (this.disposed || this.panelOpen === open) return;
    this.panelOpen = open;
    if (open) {
      this.panelChosen = true;
      // Only arm with the permission already given: asking happens on the first press.
      void this.refreshPermissionSilent().then(() => {
        this.syncArm();
        // The picture is back after a stall that hid the panel.
        if (!this.disposed) this.resumeKeepOnAfterDrop(this.pageOffered === true);
      });
    } else {
      this.syncArm();
    }
    this.emit();
  }

  /**
   * Resolves once the computer said what opening the panel did to its default input, so a
   * shortcut (Skydive and the like) reaches an app that already listens to the right microphone.
   * Never waits more than ~600 ms, and not at all on computers that do not switch.
   */
  whenRouted(): Promise<void> {
    if (!this.armRequested || !this.pageArmSupported || this.route !== null) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer !== null) this.clearTimer(timer);
        resolve();
      };
      this.routeWaiters.push(finish);
      timer = this.setTimer(finish, ROUTE_WAIT_MS);
    });
  }

  /**
   * Freefall dictation or a Ghostex voice call started (`true`) or ended on this phone: while it
   * runs, the panel's capture is let go so two things never record at once.
   */
  setOtherVoiceSource(active: boolean): void {
    if (this.disposed || this.otherVoiceSource === active) return;
    this.otherVoiceSource = active;
    if (active) {
      this.handleInterruption('call');
    } else {
      this.emit();
    }
  }

  /**
   * This phone is or may be talking: the panel is on screen, Keep on is on (muted or not), or a
   * press is in progress. The computer keeps Ghostex Microphone as its input exactly then.
   *
   * CDXC:RemoteScreen 2026-12-22 WHY: leaving Voice for Trackpad with Keep on must not return the computer to its own microphone in the middle of a sentence: the input follows "the phone is or may be talking", not "the panel is open". Nothing listens while the user cannot see it: the background, a call and Freefall or a Ghostex call let go of everything, and a Keep on left on purpose shows in the Voice tab's live dot and the landscape rail.
   */
  private mayTalk(): boolean {
    if (this.panelOpen) return true;
    // Away from the panel an arm stays while this phone still talks; talking alone never starts
    // one, since the switch happens before the first word, never in the middle of a press.
    return (
      this.armRequested &&
      (this.keptOn || this.pttHeld || this.connecting || this.pageActive || this.optimisticOn || this.pttCommandSent)
    );
  }

  private wantsArm(): boolean {
    const host = this.hostContext;
    return (
      this.mayTalk() &&
      !this.inBackground &&
      !this.inCall &&
      !this.otherVoiceSource &&
      host.connected &&
      !host.cannotControl &&
      !host.computerLocked &&
      host.micSupported !== false &&
      host.micEnabled !== false &&
      !host.micMuted &&
      host.micDriver?.ready !== false &&
      this.permission === 'granted'
    );
  }

  private syncArm(): void {
    if (this.disposed) return;
    const want = this.wantsArm();
    if (want && !this.armRequested) {
      this.armRequested = this.transport.send({ action: 'arm', on: true });
    } else if (!want && this.armRequested) {
      this.transport.send({ action: 'arm', on: false });
      this.lastDisarmAtMs = this.now();
      this.armRequested = false;
      this.pageHeld = false;
      this.route = null;
      this.routeConfirmed = false;
      this.computerListeners = null;
      this.flushRouteWaiters();
    }
  }

  private flushRouteWaiters(): void {
    const waiters = this.routeWaiters;
    this.routeWaiters = [];
    for (const resolve of waiters) resolve();
  }

  /** The page holds a warm capture for the panel: a press needs no permission prompt or start. */
  private isWarm(): boolean {
    return this.pageArmSupported && this.pageHeld && this.pageArmed && this.permission === 'granted';
  }

  /**
   * A press is sent at once and shows "on" at once: the capture is warm, or the panel already asked
   * the page to open it and the permission is there (the page keeps a press that comes while its
   * capture opens).
   *
   * CDXC:RemoteScreen 2026-12-22 WHY: a press right after opening Voice should not wait in "Starting…" until the page's capture opens or get dropped by a quick release; the first press counts while the panel arms, turns red immediately, and keeps the sound. The page queues a press that comes while its capture opens (voxl `web/src/client/mic.ts` `start`) and ignores the initial `devicechange` event Safari fires right after capture opens (`micDevices.ts`).
   */
  private canPressAtOnce(): boolean {
    return this.isWarm() || (this.armRequested && this.pageArmSupported && this.permission === 'granted');
  }

  /** Subscribes to high-frequency audio level meter updates (~20 Hz while talking) without re-rendering parents. */
  subscribeLevel(listener: MicLevelListener): () => void {
    this.levelListeners.add(listener);
    return () => {
      this.levelListeners.delete(listener);
    };
  }

  /** Refreshes the cached Android permission state silently without showing a system dialog. */
  async refreshPermissionSilent(): Promise<void> {
    if (this.disposed) return;
    const allowed = await this.permissions.check().catch(() => null);
    if (this.disposed || allowed === null) return;
    if (allowed) {
      this.permission = 'granted';
      this.canAskAgain = true;
      this.permissionMessage = null;
      this.emit();
    } else if (this.permission === 'granted') {
      this.permission = 'denied';
      this.canAskAgain = true;
      this.permissionMessage = null;
      this.emit();
    }
  }

  /** Updates host/session context (connection, lock, `remoteScreenMic`, driver status). */
  updateHostContext(patch: Partial<RemoteScreenMicHostContext>): void {
    if (this.disposed) return;
    const prev = this.hostContext;
    const next: RemoteScreenMicHostContext = { ...prev, ...patch };
    this.hostContext = next;

    const wasLiveOrArmed = this.pageActive || this.pageArmed || this.connecting || this.keptOn;
    // Arm or disarm the page for what changed (control, the computer's switch, the link).
    this.syncArm();

    if (prev.connected && !next.connected) {
      this.pageOffered = null;
      this.lastPageSeq = -1;
      // A new link reports afresh what the computer hears and who listens.
      this.computer = null;
      this.computerSmoothed = null;
      this.computerListeners = null;
      this.route = null;
      this.switchesOnPress = false;
      if (this.noteLinkDrop(wasLiveOrArmed)) return;
    }

    // Muted, locked or taken over at the computer, or its microphone gone: whatever the phone was
    // doing, a Keep on that a drop interrupted stays off.
    if (
      (!prev.cannotControl && next.cannotControl) ||
      (!prev.computerLocked && next.computerLocked) ||
      (!prev.micMuted && next.micMuted) ||
      (prev.micEnabled !== false && next.micEnabled === false) ||
      next.micDriver?.ready === false
    ) {
      this.keepOnResume = null;
    }

    if (!prev.cannotControl && next.cannotControl && wasLiveOrArmed) {
      this.stopInternal(null, true);
      return;
    }

    if (!prev.computerLocked && next.computerLocked && wasLiveOrArmed) {
      this.stopInternal(null, true);
      return;
    }

    if (!prev.micMuted && next.micMuted && wasLiveOrArmed) {
      this.stopInternal(null, true);
      return;
    }

    if (prev.micEnabled !== false && next.micEnabled === false && wasLiveOrArmed) {
      this.interruptInternal('host-revoked', true);
      return;
    }

    if (next.micDriver?.ready === false && wasLiveOrArmed) {
      this.stopInternal(null, true);
      return;
    }

    this.emit();
  }

  /** Requests a fresh state packet from `window.voxlMic` (call after WebView `onLoadEnd`). */
  syncFromPage(): void {
    if (this.disposed) return;
    // A page that (re)loaded counts its messages from 1 again (a window, display, control or Save
    // data switch reloads it while the link stays up).
    this.lastPageSeq = -1;
    this.transport.send({ action: 'sync' });
  }

  /**
   * Handles a message from `<WebView onMessage>`. Returns `true` if the payload was a
   * `voxl-mic` message and was consumed.
   */
  handleWebViewMessage(rawOrParsed: unknown): boolean {
    if (this.disposed) return false;
    const msg = parseMicPageMessage(rawOrParsed);
    if (msg === null) return false;
    this.applyPageMessage(msg);
    return true;
  }

  /** Switches between Push-to-Talk (`ptt`) and continuous (`live`) modes. */
  setMode(nextMode: RemoteScreenMicMode): void {
    if (this.disposed || this.mode === nextMode) return;
    this.keepOnResume = null;
    this.mode = nextMode;
    if (nextMode === 'live') {
      this.pttHeld = false;
    }
    this.transport.send({ action: 'setMode', mode: nextMode });
    this.emit();
  }

  /**
   * Begins Push-to-Talk transmission. Checks host/driver readiness, requests OS microphone
   * permission if needed, and starts capture unless the user already released (`pttUp`).
   */
  async pttDown(): Promise<boolean> {
    if (this.disposed) return false;
    this.keepOnResume = null;
    this.mode = 'ptt';
    this.keptOn = false;
    this.keptMuted = false;
    this.liveStartedAtMs = null;
    this.pttHeld = true;
    return this.beginTransmission('ptt');
  }

  /**
   * Ends the current Push-to-Talk burst immediately (keeps capture warm briefly inside the
   * viewer page for low-latency next press). Safe to call even before `pttDown()` resolves.
   */
  pttUp(): void {
    if (this.disposed) return;
    this.keepOnResume = null;
    const wasConnectingPtt = this.connecting && this.mode === 'ptt';
    // A press the page never confirmed is let go too: it may still be opening its capture.
    const heldUnconfirmed = this.pttHeld && !wasConnectingPtt;
    this.pttHeld = false;
    // Invalidate any in-flight `pttDown()` awaiting permission so it never starts after release.
    if (wasConnectingPtt) {
      this.actionToken += 1;
      this.connecting = false;
    }
    const shouldNotifyPage = this.pageActive || this.pageArmed || this.pttCommandSent || heldUnconfirmed;
    this.pttCommandSent = false;
    this.optimisticOn = false;
    if (shouldNotifyPage) {
      this.pageActive = false;
      this.resetMeter();
      this.transport.send({ action: 'pttUp' });
    }
    this.emit();
  }

  /** Starts continuous Live ("Keep on") microphone streaming to the computer. */
  async startLive(): Promise<boolean> {
    if (this.disposed) return false;
    this.keepOnResume = null;
    this.mode = 'live';
    this.pttHeld = false;
    this.keptOn = true;
    this.keptMuted = false;
    const started = await this.beginTransmission('live');
    if (!started && !this.disposed) {
      this.keptOn = false;
      this.keptMuted = false;
      this.liveStartedAtMs = null;
      this.emit();
    }
    return started;
  }

  /**
   * Toggles the "Keep on" latch:
   * - From idle / PTT: latches Keep on and starts continuous live streaming (`start('live')`).
   * - While Kept on (talking or muted): exits Keep on completely and returns to Hold to talk.
   */
  async toggleKeepOn(): Promise<boolean> {
    if (this.disposed) return false;
    this.keepOnResume = null;
    if (this.keptOn) {
      this.stop();
      return false;
    }
    return this.startLive();
  }

  /**
   * While Keep on is latched, tapping the big button mutes or unmutes without leaving Keep on.
   * When muted, capture stops immediately so nothing is red and no audio leaves the phone.
   */
  async toggleKeepOnMute(): Promise<boolean> {
    if (this.disposed) return false;
    this.keepOnResume = null;
    if (!this.keptOn) return false;
    if (!this.keptMuted) {
      this.actionToken += 1;
      this.connecting = false;
      this.keptMuted = true;
      this.pageActive = false;
      this.pageArmed = false;
      this.optimisticOn = false;
      this.liveStartedAtMs = null;
      this.resetMeter();
      this.transport.send({ action: 'stop' });
      this.emit();
      return false;
    }
    this.keptMuted = false;
    const resumed = await this.beginTransmission('live');
    if (!resumed && !this.disposed) {
      // If unmute failed due to a blocker or permission refusal, exit Keep on cleanly.
      this.keptOn = false;
      this.keptMuted = false;
      this.liveStartedAtMs = null;
      this.emit();
    }
    return resumed;
  }

  /**
   * Whether the person has the microphone panel picked. A stale picture hides the panel without
   * that changing; leaving the panel (or Voice) keeps a Keep on that a drop ended off.
   */
  setPanelChosen(chosen: boolean): void {
    this.panelChosen = chosen;
    if (!chosen) this.keepOnResume = null;
  }

  /**
   * The link dropped (the phone saw it go, or the page stopped the microphone for it): Keep on
   * comes back by itself only as it was left, on and on the Voice panel. Returns whether it
   * stopped anything.
   */
  private noteLinkDrop(wasLiveOrArmed: boolean): boolean {
    if (this.keptOn && this.panelChosen) {
      this.keepOnResume = { untilMs: this.now() + KEEP_ON_RESUME_MS, muted: this.keptMuted };
    }
    if (!wasLiveOrArmed) return false;
    this.interruptInternal('disconnected', false);
    return true;
  }

  /**
   * The link is back and the page offers the microphone again: Keep on that a drop ended goes on
   * as it was (muted stays muted), while the panel is open and nothing else holds the audio.
   */
  private resumeKeepOnAfterDrop(offered: boolean): void {
    const resume = this.keepOnResume;
    if (resume === null) return;
    // The link and the page's offer may take a moment to come back: that is waited for, and so is
    // a page that still says its socket is closed (it ends that once it takes the arm or a press).
    if (!offered || !this.hostContext.connected || this.lastPageInterruption === 'disconnected') return;
    // The panel comes back a moment after the page does (`setPanelOpen` asks again).
    if (!this.panelOpen && this.panelChosen && this.now() <= resume.untilMs) return;
    this.keepOnResume = null;
    // Anything else on return ends it for good.
    if (
      this.now() > resume.untilMs ||
      !this.panelOpen ||
      this.inBackground ||
      this.inCall ||
      this.otherVoiceSource ||
      this.permission !== 'granted' ||
      this.blockingStatus() !== null
    ) {
      return;
    }
    if (resume.muted) {
      this.mode = 'live';
      this.keptOn = true;
      this.keptMuted = true;
      this.interruptionReason = null;
      this.emit();
      return;
    }
    void this.startLive();
  }

  /** Stops the microphone cleanly and releases OS capture hardware. */
  stop(reason?: RemoteScreenMicInterruptionReason): void {
    if (this.disposed) return;
    this.keepOnResume = null;
    if (reason !== undefined) {
      this.handleInterruption(reason);
      return;
    }
    this.stopInternal(null, true);
  }

  /**
   * Handles a system interruption (phone call, headset/audio route change, app leaving
   * foreground, host revocation, disconnect). Stops capture immediately when active or armed.
   */
  handleInterruption(reason: RemoteScreenMicInterruptionReason): void {
    if (this.disposed) return;
    // A call, the background, a revoked microphone: Keep on stays off after the link is back.
    if (reason !== 'disconnected') this.keepOnResume = null;
    const talking =
      this.pageActive || this.connecting || this.pttHeld || this.keptOn || this.optimisticOn || this.pttCommandSent;
    const quiet = reason === 'background' || reason === 'call';
    if (talking || (this.pageArmed && !quiet)) {
      this.interruptInternal(reason, reason !== 'disconnected');
      return;
    }
    if (quiet && this.pageArmed && !this.armRequested) {
      // A capture kept warm without the panel (an older computer's short warm-up after a press):
      // it ends too, without a notice, since nobody was talking.
      this.stopInternal(null, true);
      return;
    }
    // Only warm, or still opening: letting go of the panel (in `emit`) ends the capture.
    this.emit();
  }

  /**
   * Handles React Native `AppState` changes: leaving `'active'` ends the capture and lets the
   * computer go; coming back warms the panel again if it is still open.
   */
  handleAppStateChange(nextAppState: string): void {
    if (this.disposed) return;
    const away = nextAppState !== 'active';
    if (away === this.inBackground) return;
    this.inBackground = away;
    if (away) {
      // The microphone question itself takes the app out of front; the press waits for its answer.
      if (this.askingPermission) return;
      this.keepOnResume = null;
      this.handleInterruption('background');
    } else {
      this.flushActiveWaiters();
      // The person may have allowed the microphone in the phone's Settings meanwhile.
      void this.refreshPermissionSilent();
      // Back in front: a call that ended meanwhile no longer holds the panel off, also when
      // `focusResumed` never came (Ghostex's own voice session, which sends it, can end with the
      // call). A call still going on takes the audio again and the page says so.
      this.inCall = false;
      this.emit();
    }
  }

  /**
   * Handles native `GhostexNative` `onVoiceEvent` statuses so incoming phone calls/Siri
   * (`focusPaused` until `focusResumed`) or starting Ghostex's own Voice call immediately yields
   * the microphone.
   */
  handleNativeVoiceStatus(status: string): void {
    if (this.disposed) return;
    if (status === 'focusPaused') {
      this.inCall = true;
      this.handleInterruption('call');
    } else if (status === 'focusResumed') {
      if (!this.inCall) return;
      this.inCall = false;
      this.emit();
    } else if (status === 'open' || status === 'talking') {
      this.handleInterruption('call');
    }
  }

  /** Opens iOS/Android app Settings so the user can re-enable a blocked microphone permission. */
  async openPermissionSettings(): Promise<boolean> {
    if (this.disposed) return false;
    return this.permissions.openSettings();
  }

  /** Stops any active or opening microphone capture, clears timers, and removes all listeners. */
  dispose(): void {
    if (this.disposed) return;
    this.keepOnResume = null;
    if (this.pageActive || this.pageArmed || this.connecting || this.pttCommandSent || this.keptOn) {
      this.transport.send({ action: 'stop' });
    }
    if (this.armRequested) {
      this.transport.send({ action: 'arm', on: false });
      this.armRequested = false;
    }
    this.flushRouteWaiters();
    this.flushActiveWaiters();
    this.disposed = true;
    this.pttHeld = false;
    this.pttCommandSent = false;
    this.keptOn = false;
    this.keptMuted = false;
    this.liveStartedAtMs = null;
    this.connecting = false;
    this.pageActive = false;
    this.pageArmed = false;
    this.clearDecayTimer();
    this.listeners.clear();
    this.levelListeners.clear();
  }

  private async beginTransmission(mode: RemoteScreenMicMode): Promise<boolean> {
    this.interruptionReason = null;
    this.pageError = null;
    this.pageErrorCode = null;
    if (this.switchesOnPress) {
      // Each press has its own route: the last press's, and what confirmed it, are over (the
      // computer gave its input back), so they say nothing about this one until the computer
      // answers this press.
      this.route = {
        routed: false,
        switched: false,
        previous: null,
        current: this.computerListeners?.defaultInput ?? null,
        reason: 'onPress',
      };
      this.routeAtMs = this.now();
      this.routeConfirmed = false;
    }

    const blocker = this.blockingStatus();
    if (blocker !== null) {
      this.pttHeld = false;
      this.emit();
      return false;
    }

    if (this.canPressAtOnce()) {
      // The permission is given and the panel's capture is open (or opening): send now.
      const warm = this.isWarm();
      ++this.actionToken;
      this.onBeforeStart?.();
      const sent = this.transport.send(mode === 'ptt' ? { action: 'pttDown' } : { action: 'start', mode: 'live' });
      if (sent) {
        if (mode === 'ptt') this.pttCommandSent = true;
        this.optimisticOn = true;
        this.armOptimisticTimer(warm ? OPTIMISTIC_CONFIRM_MS : ARMING_CONFIRM_MS);
        this.connecting = false;
        this.beginHearingWatch();
        if (mode === 'live' && this.keptOn && this.liveStartedAtMs === null) {
          this.liveStartedAtMs = this.now();
        }
        this.emit();
        return true;
      }
      // The page went away: fall through to the slow path, which reports it.
    }

    const token = ++this.actionToken;
    this.connecting = true;
    this.onBeforeStart?.();
    this.emit();

    this.askingPermission = true;
    const perm = await this.permissions.request('send your microphone to the computer');
    this.askingPermission = false;
    if (this.disposed) return false;
    // Kept also when the press is over by now: the next one needn't ask.
    this.permission = perm.status;
    this.canAskAgain = perm.canAskAgain;
    this.permissionMessage = perm.message;
    if (token !== this.actionToken) {
      this.emit();
      return false;
    }
    if (mode === 'ptt' && !this.pttHeld) {
      this.connecting = false;
      this.emit();
      return false;
    }

    if (perm.status !== 'granted') {
      this.connecting = false;
      this.pttHeld = false;
      this.emit();
      return false;
    }

    if (this.inBackground) {
      await this.whenActive();
      if (this.disposed || token !== this.actionToken) return false;
      if (this.inBackground) {
        this.handleInterruption('background');
        return false;
      }
    }

    // Re-check host blockers in case status changed while permission prompt was open.
    if (this.blockingStatus() !== null) {
      this.connecting = false;
      this.pttHeld = false;
      this.emit();
      return false;
    }

    const sent = this.transport.send(mode === 'ptt' ? { action: 'pttDown' } : { action: 'start', mode: 'live' });
    if (!sent) {
      this.connecting = false;
      this.pttHeld = false;
      this.pttCommandSent = false;
      this.pageError = RemoteScreenMicCopy.viewerNotReady;
      this.pageErrorCode = 'failed';
      this.onError?.(this.pageError, this.pageErrorCode);
      this.emit();
      return false;
    }
    if (mode === 'ptt') {
      this.pttCommandSent = true;
    }
    this.beginHearingWatch();

    // Stay in `connecting` until the viewer page echoes `active: true` (or `error`).
    this.emit();
    // The permission is there now: warm the panel for the next press.
    this.syncArm();
    return true;
  }

  /** Resolves once the app is in front again, or after `ACTIVE_AFTER_ASKING_MS`. */
  private whenActive(): Promise<void> {
    return new Promise<void>((resolve) => {
      const timer = this.setTimer(() => this.flushActiveWaiters(), ACTIVE_AFTER_ASKING_MS);
      this.activeWaiters.push(() => {
        this.clearTimer(timer);
        resolve();
      });
    });
  }

  private flushActiveWaiters(): void {
    const waiters = this.activeWaiters;
    this.activeWaiters = [];
    for (const resolve of waiters) resolve();
  }

  /** A page that refuses a press without a word (gone to the background, input paused) must not leave "on" showing. */
  private armOptimisticTimer(confirmMs: number): void {
    this.clearOptimisticTimer();
    this.optimisticTimer = this.setTimer(() => {
      this.optimisticTimer = null;
      if (this.disposed || !this.optimisticOn || this.pageActive) return;
      this.optimisticOn = false;
      this.pttCommandSent = false;
      this.emit();
    }, confirmMs);
  }

  private clearOptimisticTimer(): void {
    if (this.optimisticTimer !== null) {
      this.clearTimer(this.optimisticTimer);
      this.optimisticTimer = null;
    }
  }

  private beginHearingWatch(): void {
    this.talkStartedAtMs = this.now();
    this.lastHearingAtMs = this.talkStartedAtMs;
    this.phoneVoiceMs = 0;
    this.computerVoiceMs = 0;
    this.hearing = 'unknown';
  }

  /**
   * Whether the computer receives what this phone sends, from the levels both sides measure:
   * speech on the phone for 1.5 s with nothing at the computer means it does not arrive.
   */
  private updateHearing(): void {
    if (this.talkStartedAtMs === null || !(this.pageActive || this.optimisticOn)) return;
    const nowMs = this.now();
    const dt = Math.max(0, Math.min(200, nowMs - this.lastHearingAtMs));
    this.lastHearingAtMs = nowMs;
    const fresh = this.computer !== null && nowMs - this.computerAtMs < COMPUTER_LEVEL_FRESH_MS;
    if (!fresh) return;
    if (this.smoothedLevel > PHONE_VOICE_LEVEL) this.phoneVoiceMs += dt;
    if ((this.computerSmoothed ?? 0) > COMPUTER_VOICE_LEVEL) this.computerVoiceMs += dt;
    if (this.computerVoiceMs > 0) {
      this.hearing = 'hearing';
    } else if (this.phoneVoiceMs >= SILENT_AFTER_MS) {
      this.hearing = 'silent';
    }
  }

  private applyPageMessage(msg: RemoteScreenMicPageMessage): void {
    if (msg.seq !== undefined && msg.seq <= this.lastPageSeq) {
      return;
    }
    const wasLiveOrArmed = this.pageActive || this.pageArmed || this.connecting || this.keptOn;
    if (msg.seq !== undefined) {
      this.lastPageSeq = msg.seq;
    }

    this.pageArmSupported = msg.armSupported;
    this.pageHeld = msg.held;
    if (msg.computer !== null) {
      this.computer = msg.computer;
      this.computerAtMs = this.now();
      const prev = this.computerSmoothed ?? 0;
      const coeff = msg.computer.level >= prev ? SMOOTH_ATTACK : SMOOTH_RELEASE;
      this.computerSmoothed = prev + (msg.computer.level - prev) * coeff;
    }
    // The page repeats both in every message (20 Hz while warm): only a real change counts, or
    // the whole screen would redraw at that rate.
    if (msg.route !== null && JSON.stringify(msg.route) !== JSON.stringify(this.route)) {
      const first = this.route === null;
      if (msg.route.reason === 'onPress') this.switchesOnPress = true;
      this.route = msg.route;
      this.routeAtMs = this.now();
      this.routeConfirmed = false;
      if (first) this.flushRouteWaiters();
    }
    if (msg.listeners !== null && JSON.stringify(msg.listeners) !== JSON.stringify(this.computerListeners)) {
      this.computerListeners = msg.listeners;
      if (this.route !== null && msg.listeners.defaultIsVirtualMic === true) {
        this.routeConfirmed = true;
      }
    }
    if (this.armRequested && msg.armSupported && !msg.held) {
      // The page was reloaded and forgot the panel: ask again.
      this.armRequested = false;
      this.syncArm();
    } else if (
      !this.armRequested &&
      msg.armSupported &&
      msg.held &&
      this.now() - this.lastDisarmAtMs >= DISARM_RESEND_MS
    ) {
      // The page still holds a panel this phone let go (a message in flight, a reconnect).
      this.lastDisarmAtMs = this.now();
      this.transport.send({ action: 'arm', on: false });
    }
    if (msg.active || msg.error !== null || !msg.offered) {
      this.optimisticOn = false;
      this.clearOptimisticTimer();
    }

    const prevError = this.pageError;
    /**
     * CDXC:RemoteScreen 2026-12-22 WHY: the page keeps its last interruption until the next press and repeats it with its state while warm, and a message it posted just before it took a press can arrive ~40 ms after that press began. Counting every message with a reason while the page was warm made that stale reason cut the next press after a call or a headset change. Only a reason the page's previous message did not carry is new; the page clears the last one as a press starts, so the same reason coming again during that press is treated as new too.
     */
    const prevPageInterruption = this.lastPageInterruption;
    this.lastPageInterruption = msg.interruptedReason;

    // Self-correcting guard: if the page reports `active: true` while neither PTT is held
    // nor unmuted Keep-on is active (e.g. quick PTT release, stop/background during getUserMedia,
    // or Keep-on muted while connecting), immediately stop/release it and never show the mic on.
    const userWantsAudio = (this.mode === 'ptt' && this.pttHeld) || (this.keptOn && !this.keptMuted);
    if (msg.active && !userWantsAudio) {
      const keepWarmPtt =
        msg.mode === 'ptt' && this.interruptionReason === null && !this.keptMuted && !this.hostContext.micMuted;
      this.pageOffered = msg.offered;
      this.pageActive = false;
      this.optimisticOn = false;
      this.pageArmed = keepWarmPtt ? msg.armed : false;
      this.pageCodec = msg.codec;
      this.connecting = false;
      this.pttCommandSent = false;
      this.resetMeter();
      this.transport.send(keepWarmPtt ? { action: 'pttUp' } : { action: 'stop' });
      this.emit();
      return;
    }

    // Computers up to 14.1.0's page stop the microphone on a late picture without saying why.
    const stoppedWithoutReason =
      this.pageActive &&
      !msg.active &&
      msg.error === null &&
      msg.interruptedReason === null &&
      this.keptOn &&
      !this.keptMuted;

    this.pageOffered = msg.offered;
    this.pageActive = msg.active;
    this.pageArmed = msg.armed;
    this.pageCodec = msg.codec;
    if (!msg.active && !msg.armed) {
      this.pttCommandSent = false;
    }

    if (msg.active || msg.error !== null || !msg.offered || msg.interruptedReason !== null) {
      this.connecting = false;
    }

    if (msg.active) {
      if (this.keptOn && !this.keptMuted && this.liveStartedAtMs === null) {
        this.liveStartedAtMs = this.now();
      }
    } else if (!this.connecting && !this.keptMuted) {
      this.liveStartedAtMs = null;
    }

    if (msg.error !== null) {
      this.pageError = msg.error;
      this.pageErrorCode = msg.errorCode;
      this.keptOn = false;
      this.keptMuted = false;
      this.liveStartedAtMs = null;
      if (msg.errorCode === 'not-allowed' && this.permission === 'granted') {
        // The phone allowed it, so only the page's own capture refused: a normal error, and the
        // next press asks the phone again, which knows whether it is blocked.
        this.permission = 'unknown';
        if (msg.error !== prevError) this.onError?.(msg.error, msg.errorCode);
      } else if (msg.errorCode === 'not-allowed') {
        this.permission = 'blocked';
        this.canAskAgain = false;
        this.permissionMessage = msg.error;
      } else if (msg.error !== prevError) {
        this.onError?.(msg.error, msg.errorCode);
      }
    } else if (msg.active) {
      this.pageError = null;
      this.pageErrorCode = null;
      this.interruptionReason = null;
    }

    // CDXC:RemoteScreen 2026-12-22 WHY: a window, display, control or Save data switch restarts the stream while the phone's link stays up, so the page's 'disconnected' is the only sign of it. Ignoring it would leave "Kept on · Starting…" with nothing sent; treating a new 'disconnected' as a link drop (`noteLinkDrop`: Keep on noted as it was left, then off) lets Keep on resume once the page clears it (after taking the arm again, or when the new page loads). The page repeats the reason until then, so repeats neither stop it again nor record the drop twice.
    const linkDroppedAtPage = msg.interruptedReason === 'disconnected' && prevPageInterruption !== 'disconnected';
    if (
      msg.interruptedReason !== null &&
      msg.interruptedReason !== 'disconnected' &&
      msg.interruptedReason !== prevPageInterruption
    ) {
      this.pttHeld = false;
      this.keptOn = false;
      this.keptMuted = false;
      this.liveStartedAtMs = null;
      this.optimisticOn = false;
      this.keepOnResume = null;
      this.interruptionReason = msg.interruptedReason;
      this.resetMeter();
      this.onInterruption?.(msg.interruptedReason);
    } else if (msg.active) {
      this.updateMeter(msg.level);
    } else {
      this.resetMeter();
    }

    this.updateHearing();
    if ((linkDroppedAtPage || stoppedWithoutReason) && this.noteLinkDrop(wasLiveOrArmed)) return;
    this.emit();
    this.resumeKeepOnAfterDrop(msg.offered);
  }

  private stopInternal(reason: RemoteScreenMicInterruptionReason | null, notifyPage: boolean): void {
    this.actionToken += 1;
    this.connecting = false;
    this.pttHeld = false;
    this.pttCommandSent = false;
    this.keptOn = false;
    this.keptMuted = false;
    this.liveStartedAtMs = null;
    this.mode = 'ptt';
    this.pageActive = false;
    this.pageArmed = false;
    this.optimisticOn = false;
    this.clearOptimisticTimer();
    this.interruptionReason = reason;
    this.resetMeter();
    if (notifyPage) {
      this.transport.send(reason !== null ? { action: 'stop', reason } : { action: 'stop' });
    }
    this.emit();
  }

  private interruptInternal(reason: RemoteScreenMicInterruptionReason, notifyPage: boolean): void {
    this.stopInternal(reason, notifyPage);
    this.onInterruption?.(reason);
  }

  private updateMeter(rawLevel: number): void {
    const clamped = Math.max(0, Math.min(1, rawLevel));
    const coeff = clamped >= this.smoothedLevel ? SMOOTH_ATTACK : SMOOTH_RELEASE;
    this.smoothedLevel = this.smoothedLevel + (clamped - this.smoothedLevel) * coeff;
    if (this.smoothedLevel < 0.005) this.smoothedLevel = 0;

    const nowMs = this.now();
    if (this.smoothedLevel >= this.peakLevel || nowMs - this.peakAtMs >= PEAK_HOLD_MS) {
      this.peakLevel = this.smoothedLevel;
      this.peakAtMs = nowMs;
    }

    this.clearDecayTimer();
    if (this.smoothedLevel > 0 || this.peakLevel > 0) {
      this.levelDecayTimer = this.setTimer(() => {
        this.levelDecayTimer = null;
        if (this.disposed) return;
        this.smoothedLevel = 0;
        this.peakLevel = 0;
        this.emit();
      }, LEVEL_STALE_DECAY_MS);
    }
  }

  private resetMeter(): void {
    this.clearDecayTimer();
    this.smoothedLevel = 0;
    this.peakLevel = 0;
    this.peakAtMs = 0;
  }

  private clearDecayTimer(): void {
    if (this.levelDecayTimer !== null) {
      this.clearTimer(this.levelDecayTimer);
      this.levelDecayTimer = null;
    }
  }

  /**
   * Returns a non-null blocking status if host/viewer constraints prevent starting the mic right now.
   * Note: OS permission `'blocked'` is NOT checked before `request()` if `canAskAgain` is true so
   * the user gets another chance after a temporary `'denied'` answer.
   */
  private blockingStatus():
    | 'computer-locked'
    | 'cannot-control'
    | 'host-disabled'
    | 'muted-by-host'
    | 'driver-missing'
    | null {
    if (this.hostContext.computerLocked) return 'computer-locked';
    if (this.hostContext.cannotControl) return 'cannot-control';
    if (this.hostContext.micSupported === false) return 'host-disabled';
    if (this.hostContext.micEnabled === false) return 'host-disabled';
    if (this.hostContext.micEnabled == null && this.pageOffered !== true) return 'host-disabled';
    if (this.hostContext.micMuted) return 'muted-by-host';
    if (this.hostContext.micDriver !== undefined && this.hostContext.micDriver !== null) {
      if (!this.hostContext.micDriver.ready) return 'driver-missing';
    } else if (this.hostContext.micEnabled === true && this.hostContext.connected && this.pageOffered === false) {
      return 'driver-missing';
    }
    return null;
  }

  private deriveStatus(): { status: RemoteScreenMicStatus; message: string | null } {
    if (this.hostContext.computerLocked) {
      return { status: 'computer-locked', message: RemoteScreenMicCopy.computerLockedMessage };
    }
    if (this.hostContext.cannotControl) {
      return { status: 'cannot-control', message: RemoteScreenMicCopy.cannotControlMessage };
    }
    if (this.hostContext.micSupported === false) {
      return {
        status: 'host-disabled',
        message: RemoteScreenMicCopy.updateNeededMessage,
      };
    }
    if (this.hostContext.micEnabled === false) {
      return {
        status: 'host-disabled',
        message: RemoteScreenMicCopy.hostDisabledMessage,
      };
    }
    if (this.hostContext.micMuted) {
      return {
        status: 'muted-by-host',
        message: RemoteScreenMicCopy.mutedByHostMessage,
      };
    }
    if (
      this.hostContext.micDriver !== undefined &&
      this.hostContext.micDriver !== null &&
      !this.hostContext.micDriver.ready
    ) {
      return {
        status: 'driver-missing',
        message: driverMissingMessage(this.hostContext),
      };
    }
    if (
      this.hostContext.micEnabled === true &&
      this.hostContext.connected &&
      this.pageOffered === false &&
      this.pageError === null
    ) {
      return {
        status: 'driver-missing',
        message: driverMissingMessage(this.hostContext),
      };
    }
    if (this.permission === 'blocked' || (this.permission === 'denied' && !this.canAskAgain)) {
      return {
        status: 'blocked',
        message: this.permissionMessage ?? RemoteScreenMicCopy.permissionNeededMessage,
      };
    }
    if (this.pageActive || this.optimisticOn) {
      return { status: 'on', message: null };
    }
    if (this.connecting) {
      return { status: 'connecting', message: null };
    }
    if (this.pageArmed) {
      return { status: 'armed', message: null };
    }
    if (this.interruptionReason !== null) {
      return {
        status: 'interrupted',
        message: interruptionMessage(this.interruptionReason),
      };
    }
    if (this.pageError !== null) {
      return { status: 'error', message: this.pageError };
    }
    if (this.permission === 'denied' && this.permissionMessage !== null) {
      // Refused once: the next press asks again.
      return { status: 'error', message: this.permissionMessage };
    }
    return { status: 'off', message: null };
  }

  private buildSnapshot(): RemoteScreenMicSnapshot {
    const { status, message } = this.deriveStatus();
    const hostAllowsOrOffered = this.hostContext.micEnabled === true || this.pageOffered === true;
    const canTalk =
      this.hostContext.connected &&
      !this.hostContext.cannotControl &&
      !this.hostContext.computerLocked &&
      this.hostContext.micSupported !== false &&
      hostAllowsOrOffered &&
      status !== 'host-disabled' &&
      status !== 'muted-by-host' &&
      status !== 'driver-missing' &&
      !(status === 'blocked' && !this.canAskAgain);

    return {
      status,
      mode: this.mode,
      isTalking: status === 'on',
      isArmed: status === 'armed',
      keptOn: this.keptOn,
      keptMuted: this.keptOn && this.keptMuted,
      liveStartedAtMs: status === 'on' && this.keptOn && !this.keptMuted ? this.liveStartedAtMs : null,
      canTalk,
      level: this.smoothedLevel,
      peakLevel: this.peakLevel,
      codec: this.pageCodec,
      permission: this.permission,
      canAskAgain: this.canAskAgain,
      interruptionReason: this.interruptionReason,
      message,
      driverDeviceName: this.hostContext.micDriver?.deviceName ?? null,
      driverInstallHint: this.hostContext.micDriver?.installHint ?? null,
      driverSetupUrl: this.hostContext.micDriver?.setupUrl ?? null,
      pageOffered: this.pageOffered,
      hostMicActive: this.hostContext.hostMicActive === true || status === 'on',
      lastError: this.pageError,
      warm: this.isWarm(),
      hearing: status === 'on' ? this.hearing : 'unknown',
      listeners: this.computerListeners,
      route: this.route,
      routeContradicted:
        this.route?.routed === true &&
        this.computerListeners?.defaultIsVirtualMic === false &&
        (this.routeConfirmed || this.now() - this.routeAtMs >= ROUTE_REPORT_GRACE_MS) &&
        // A computer that switches on the press gives its input back after the last word: the
        // press's route says what that press did, and only while it lasts.
        (!this.switchesOnPress || status === 'on'),
      nobodyListening:
        status === 'on' &&
        this.talkStartedAtMs !== null &&
        this.now() - this.talkStartedAtMs >=
          (this.switchesOnPress ? NOBODY_LISTENING_ON_PRESS_MS : NOBODY_LISTENING_AFTER_MS) &&
        this.computerListeners?.any === false,
      switchesOnPress: this.switchesOnPress,
      elsewhereAfterSwitch:
        status === 'on' &&
        this.route?.routed === true &&
        (this.computerListeners?.elsewhere.length ?? 0) > 0 &&
        (this.computerListeners?.apps.length ?? 0) === 0 &&
        this.now() - this.routeAtMs >= FOLLOW_SWITCH_GRACE_MS,
    };
  }

  private discreteChanged(prev: RemoteScreenMicSnapshot, next: RemoteScreenMicSnapshot): boolean {
    return (
      prev.status !== next.status ||
      prev.mode !== next.mode ||
      prev.isTalking !== next.isTalking ||
      prev.isArmed !== next.isArmed ||
      prev.keptOn !== next.keptOn ||
      prev.keptMuted !== next.keptMuted ||
      prev.liveStartedAtMs !== next.liveStartedAtMs ||
      prev.canTalk !== next.canTalk ||
      prev.codec !== next.codec ||
      prev.permission !== next.permission ||
      prev.canAskAgain !== next.canAskAgain ||
      prev.interruptionReason !== next.interruptionReason ||
      prev.message !== next.message ||
      prev.driverDeviceName !== next.driverDeviceName ||
      prev.driverInstallHint !== next.driverInstallHint ||
      prev.driverSetupUrl !== next.driverSetupUrl ||
      prev.pageOffered !== next.pageOffered ||
      prev.hostMicActive !== next.hostMicActive ||
      prev.lastError !== next.lastError ||
      prev.warm !== next.warm ||
      prev.hearing !== next.hearing ||
      prev.listeners !== next.listeners ||
      prev.route !== next.route ||
      prev.routeContradicted !== next.routeContradicted ||
      prev.nobodyListening !== next.nobodyListening ||
      prev.switchesOnPress !== next.switchesOnPress ||
      prev.elsewhereAfterSwitch !== next.elsewhereAfterSwitch
    );
  }

  private emit(): void {
    // Every change can change whether this phone may talk, and with it the computer's input.
    this.syncArm();
    const prev = this.cachedSnapshot;
    const next = this.buildSnapshot();
    this.cachedSnapshot = next;

    const meterChanged =
      prev.level !== next.level ||
      prev.peakLevel !== next.peakLevel ||
      this.emittedComputerLevel !== this.computerSmoothed;
    const discreteChanged = this.discreteChanged(prev, next);

    if (meterChanged || discreteChanged) {
      this.emittedComputerLevel = this.computerSmoothed;
      const meter: RemoteScreenMicLevel = {
        level: next.level,
        peakLevel: next.peakLevel,
        computerLevel: this.computerSmoothed,
      };
      for (const listener of this.levelListeners) {
        listener(meter);
      }
    }
    if (discreteChanged) {
      for (const listener of this.listeners) {
        listener(next);
      }
    }
  }
}
