import { NativeModule, requireNativeModule } from 'expo';

import type {
  ExecResult,
  GeneratedSshKey,
  GhostexNativeEvents,
  KeyModifiers,
  NotificationSessionRow,
  OpenTerminalOptions,
  PortForward,
  SharedItemRecord,
  SshConfig,
  SshKeyType,
  TerminalAlertSoundKind,
  TerminalGrid,
  TerminalKey,
  SentText,
  TerminalRuntimeSettings,
  VoiceMode,
  VoiceStartOptions,
  VoiceStatus,
  LocalDictation,
  SpeechVoices,
  ReadAloudMode,
  BarLayout,
  SshChannelStats,
} from './GhostexNative.types';

declare class GhostexNativeModule extends NativeModule<GhostexNativeEvents> {
  // Connection lifecycle (one SSH client per machineId).
  connect(machineId: string, config: SshConfig): Promise<void>;
  disconnect(machineId: string): Promise<void>;
  isConnected(machineId: string): Promise<boolean>;

  /**
   * Tear down the tailcat forward (listener + tunnel + WireGuard stack) kept for
   * this machineId. Saved machines deliberately keep theirs alive across
   * disconnects so a reconnect skips the peer rendezvous; only throwaway callers
   * such as Test Connection stop theirs. No-op when the machine has no forward.
   */
  stopTailcatForward(machineId: string): Promise<void>;

  /**
   * Open (or reuse) a tailcat loopback forward keyed on `forwardId` that pipes
   * every accepted connection to `remotePort` on the peer behind `address`, and
   * return the phone-side port. Used by Easy Connect pairing, which must reach
   * the computer's gxserver API port before any SSH machine exists; the SSH
   * path keeps starting its own forward inside `connect`. The peer is pinged
   * before this resolves, so an unreachable computer or a stale address
   * rejects here. Pair with `stopTailcatForward(forwardId)`.
   */
  startTailcatForward(forwardId: string, address: string, remotePort: number): Promise<{ localPort: number }>;

  /**
   * This phone's Easy Connect client key (`nodekey:…`), created on first use and kept in the
   * app's private storage. Every tunnel uses it, and pairing sends it so the computer can
   * allow-list this phone (CDXC:RemotePairing 2026-10-25 in apps/mobile/tailcat-bridge/bridge.go).
   */
  tailcatClientPublicKey(): Promise<string>;

  /**
   * The Easy Connect client key this phone keeps for one computer (`nodekey:…`), created on first use in
   * the app's private storage. Absent on builds before per-computer keys (11.2.1 and older): check
   * before calling (src/machines/easyConnectLinkKey.ts).
   */
  tailcatMachineClientKey?(machineId: string): Promise<string>;

  /**
   * Whether `machineId`'s tunnels dial with its own key (`tailcatMachineClientKey`) or with this phone's
   * shared one. A changed choice rebuilds that computer's tunnel on its next dial. Absent on builds before
   * per-computer keys.
   */
  useTailcatMachineClientKey?(machineId: string, enabled: boolean): Promise<void>;

  /**
   * Pairing v2 (GitHub #495): this phone's own P-256 device key (Secure Enclave on iOS, Android
   * Keystore / StrongBox), created on first use and never exported: the public half as the 65-byte
   * uncompressed point, base64. Only in app builds made after 2026-11-08; an older build has no such
   * function, so pairing checks for it (`deviceKey.ts`).
   */
  deviceKeyPublic?(): Promise<string>;

  /** Signs `payload` (UTF-8) with the device key: base64 of the ASN.1 DER ECDSA P-256 SHA-256 signature. */
  deviceKeySign?(payload: string): Promise<string>;

  /**
   * GitHub #495: this phone's approver key (Secure Enclave / Android Keystore), made on first use.
   * Its public half as the 65-byte uncompressed P-256 point, base64. Absent in app builds from
   * before 2026-11-08.
   */
  approverKeyPublic?(): Promise<string>;

  /**
   * Signs `payload` (UTF-8) with the approver key after the system's Face ID / fingerprint /
   * passcode prompt shows `reason`; base64 ASN.1 DER. Rejects when the user doesn't approve.
   */
  approverKeySign?(payload: string, reason: string): Promise<string>;

  /**
   * How the machine's Easy Connect tunnel reaches it, as JSON (`{"path":"direct"|"relay",
   * "route":"lan"|"internet","relay":"<host>","latencyMs":N}`), or "" before the bridge checked.
   * Only in app builds made after 2026-11-06; an older build has no such function, so callers
   * check for it (`easyConnectPath.ts`).
   */
  tailcatPath?(machineId: string): Promise<string>;

  /**
   * True when this build sends `onNetworkChanged` on iOS (Android always has). Only in iOS builds made
   * after 2026-11-07; an older build has no such function, so `app/lifecycle.ts` checks for it.
   */
  emitsNetworkChanges?(): boolean;

  /**
   * True when this build sends `onScreenCaptureChange` and exposes `isScreenCaptured` (Broadcast mode
   * auto-on while recording or mirroring the phone screen). Absent on older native builds; check before calling.
   */
  emitsScreenCapture?(): boolean;

  /** True while this phone is currently recording or mirroring its screen. Absent on older native builds. */
  isScreenCaptured?(): Promise<boolean>;

  /**
   * True when the native terminal renderer masks sensitive cells in place for Broadcast mode
   * (Android's `TerminalBroadcastMasker`). Absent on iOS and older Android builds, which cover the
   * terminal surface in JS instead.
   */
  supportsTerminalMasking?(): boolean;

  /**
   * True when `connect` takes `dialTimeoutSec`. Only in app builds from the native-ssh-connect-timeout
   * change on; an older build has no such function, so `remote/connection.ts` checks for it.
   */
  supportsDialTimeout?(): boolean;

  /**
   * The phone's first preferred language in its system settings, as a lowercase primary subtag (`de` from `de-DE`),
   * or null when it has none. Not the app's locale: the app is localized in English only. Only in app builds from the
   * voice agent language change on; an older build has no such function, so `voice/conversation.ts` checks for it.
   */
  preferredLanguage?(): string | null;

  /**
   * The connection's channel bookkeeping, or null without a connection. Only in iPhone builds with the SSH send queue
   * (absent on Android and older builds), so callers check for it.
   */
  sshChannelStats?(machineId: string): Promise<SshChannelStats | null>;

  /**
   * True when `exec` takes `lane: 'probe'` (the connection check's own lane, outside the command slots) and a command
   * past its deadline ends alone. Android builds from the command-cancel change on; absent elsewhere, so callers check.
   */
  probeLane?(): boolean;

  // Non-interactive command in its own channel (inventory + ghostex CLI actions).
  // `lane` is passed only when `probeLane()` is true: older builds take exactly three arguments.
  exec(machineId: string, command: string, timeoutMs?: number, lane?: 'probe'): Promise<ExecResult>;
  /** `exec` with `input` written to the command's stdin, then EOF (Windows scripts; both platforms). */
  execWithInput(machineId: string, command: string, input: string, timeoutMs?: number): Promise<ExecResult>;

  /**
   * SSH local port forwarding over the machine's existing, already-authenticated
   * connection: bind a listener on the phone's 127.0.0.1 and give every accepted
   * connection its own direct-tcpip channel to `remoteHost:remotePort` on the
   * machine. Nothing is configured on the PC.
   *
   * Requires the machine to be connected (call `connect` first) — otherwise the
   * promise rejects with `E_NOT_CONNECTED`. Idempotent per (machineId,
   * remotePort): a second call returns the same `localPort` while the forward is
   * alive. Before resolving, one probe channel is opened and closed, so
   * `E_PORT_NOT_LISTENING` (nothing bound to that port on the PC) and
   * `E_FORWARDING_PROHIBITED` (sshd `AllowTcpForwarding no`) surface here rather
   * than as an unexplained blank WebView.
   *
   * Forwards are owned by the connection: disconnecting, reconnecting, or
   * replacing it tears every forward down.
   *
   * `remoteHost` is the address the computer dials (default `localhost`). gxserver's forward
   * names `127.0.0.1`, the only address it binds: Windows OpenSSH tries `::1` for `localhost` and
   * never falls back. A live forward for the port that dials another host is replaced, on Android
   * and iOS alike.
   */
  startPortForward(machineId: string, remotePort: number, remoteHost?: string): Promise<{ localPort: number }>;
  /** Close the forward's listener and every in-flight channel. No-op when there is none. */
  stopPortForward(machineId: string, remotePort: number): Promise<void>;
  /** The machine's live forwards. Empty when it has none or is not connected. */
  listPortForwards(machineId: string): Promise<PortForward[]>;

  // PTY terminal registry. Entries survive view unmount (warm sessions).
  openTerminal(sessionKey: string, machineId: string, opts: OpenTerminalOptions): Promise<void>;
  closeTerminal(sessionKey: string): Promise<void>;
  listTerminals(): Promise<string[]>;

  /** `sent` (iOS only; Android's sendText takes two arguments): see `SentText`. */
  sendText(sessionKey: string, text: string, sent?: SentText): Promise<void>;
  /**
   * Write `text` to the session's stdin byte-for-byte: no bracketed-paste
   * wrapping, no newline or key translation. For in-band control sequences
   * (the zmx display announcements); interactive input keeps using `sendText`.
   */
  sendRawInput(sessionKey: string, text: string): Promise<void>;
  sendKey(sessionKey: string, key: TerminalKey, mods?: KeyModifiers): Promise<void>;
  /** Apply one-shot modifiers to the next key produced by the terminal's software keyboard. */
  setKeyModifiers(sessionKey: string, mods: KeyModifiers): Promise<void>;
  /**
   * iOS only: paste the clipboard into the terminal through the terminal's own Paste, the one its edit menu
   * runs (`paste(_:)`), so iOS's paste permission and the unsafe-paste question apply as there. Not bridged on
   * Android.
   */
  pasteFromClipboard(sessionKey: string): Promise<void>;
  setFontSize(sessionKey: string, size: number): Promise<void>;
  scrollToBottom(sessionKey: string): Promise<void>;

  /** Current emulator grid of a terminal entry; null before its emulator exists. */
  getTerminalGrid(sessionKey: string): Promise<TerminalGrid | null>;
  /**
   * Pin the native emulator and the SSH pty to an explicit `cols`×`rows` grid
   * (used to rest a hidden zmx client at 200 columns). While pinned, layout
   * passes of an attached view do not resize the terminal. `cols`/`rows` of 0
   * hand sizing back to the view, which then reports the grid it settles on
   * through `onTerminalGridChange`.
   */
  setTerminalGrid(sessionKey: string, cols: number, rows: number): Promise<void>;

  /**
   * Apply module-global terminal settings (auto scroll, cursor style/blink,
   * soft-keyboard policy, URL-tap opening) to every live and warm terminal
   * entry immediately and to all terminals opened afterwards.
   */
  setTerminalSettings(settings: TerminalRuntimeSettings): Promise<void>;

  /**
   * Explicit ZMX viewport refresh for one terminal (refresh button): size
   * update + ZMX redraw OSC + PageUp/PageDown nudge, natively on both
   * platforms. No-op for a terminal that is not zmx-backed.
   */
  refreshTerminalViewport(sessionKey: string): Promise<void>;

  /** Keep the display awake (terminal screen active) or release the request. */
  setKeepScreenOn(enabled: boolean): Promise<void>;

  /**
   * Where the system's bars sit in the app's window: the side bar region `sideExtent` wide while the
   * status bar stands on a side (iPhone Duo folded, or unfolded in landscape), the bar region
   * `topExtent` high along the top, and the fold's division regions. Resolves with the layout now and
   * the observation's `id`; from then on `onBarLayoutChange` carries each new one (status items moving,
   * rotation, the side changing, the fold's divisions changing, and, while a listener for
   * `onBarLayoutChange` is registered, the app moving to another window). A new call replaces the
   * running observation. iOS only: guard with Platform.OS before calling.
   */
  observeBarLayout(sideExtent: number, topExtent: number): Promise<{ id: number; layout: BarLayout }>;

  /** Ends observation `id` from `observeBarLayout` (a newer one keeps running). iOS only. */
  stopObservingBarLayout(id: number): Promise<void>;

  /**
   * Share…: the iOS share sheet for one file of the app's temporary storage (`file://` address).
   * Settles once, when the share is over: the sheet has left the screen and reported its last activity's result (an
   * activity cancelled while the sheet stayed open is no end). Resolves when that activity reported no error (shared
   * or cancelled); rejects with `E_SHARE_FAILED` when it failed, `E_SHARE_UNAVAILABLE` when no sheet could be shown,
   * and `E_SHARE_INTERRUPTED` when its presenting screen went away before a result or the module was torn down
   * (reload). iOS only: guard with Platform.OS.
   */
  shareFile(fileUri: string): Promise<void>;

  /**
   * Android's share sheet for one cache file, by its FileProvider address (expo-file-system's `File.contentUri`),
   * letting the picked app read it. Resolves once the sheet is asked for (Android reports nothing back); rejects with
   * `E_SHARE_UNAVAILABLE` when there is no screen or no app takes the file. Android only: guard with Platform.OS.
   */
  shareContentUri(contentUri: string, mimeType: string): Promise<void>;

  /**
   * Save to Photos: the picture at a `file://` address of the app's temporary storage into the photo library (iOS,
   * asking for add-only access the first time) or the gallery's Pictures/Ghostex album (Android 10 and later; Android
   * reads `mimeType`). Rejects with `E_PHOTOS_DENIED` (iOS: access not given), `E_SAVE_UNSUPPORTED` (Android before
   * 10) or `E_SAVE_FAILED`.
   */
  saveImageToPhotos(fileUri: string, mimeType?: string): Promise<void>;

  /**
   * Quick Look for one file of the app's temporary storage (`file://` address), over the current screen: a PDF handed
   * to the phone. Resolves once it has closed; rejects with `E_PREVIEW_UNAVAILABLE` when Quick Look cannot show the
   * file or there is no screen. iOS only: guard with Platform.OS.
   */
  previewFile(fileUri: string): Promise<void>;

  /** Play a short native alert sound (terminal bell beep or attention alert). */
  playAlertSound(kind: TerminalAlertSoundKind): Promise<void>;

  /**
   * Play one of the bundled notification sounds (`gxsound_<name>`, the computer's completion sounds; the list is
   * src/notifications/sounds.ts). Rejects for a name the app does not bundle. Only in builds that bundle the sounds:
   * the new player changed the over-the-air runtime, so JavaScript that calls it never reaches an older build.
   */
  playSound(name: string): Promise<void>;

  /**
   * Share into Ghostex: what another app shared with Ghostex and nothing has taken yet, oldest first, and it is gone
   * from the waiting place after this. Android reads the share sheet's intent (the launch one, or the one
   * `onShareReceived` told of) and copies its files into the cache; the iPhone reads what the share extension left in
   * the App Group and moves its files into the cache. Empty when nothing waits.
   */
  takeSharedItems(): Promise<SharedItemRecord[]>;

  /**
   * Make the attached view first responder and show the soft keyboard. Resolves true when the terminal holds
   * the keyboard focus afterwards; false when no view is attached or the platform refused the focus.
   */
  focusTerminal(sessionKey: string): Promise<boolean>;
  /** Resign first responder / hide the soft keyboard for the attached view. */
  blurTerminal(sessionKey: string): Promise<void>;
  /**
   * iOS only: whether something in the app holds a hardware keyboard's typing: its first responder is a terminal
   * outside its edit menu's keyboard-less focus, or another text input (a field of a web page) while a hardware keyboard
   * is connected. No software keyboard need cover the app then, so typing goes on with no keyboard frame. Not bridged on
   * Android.
   */
  keyboardInputHeld(): Promise<boolean>;

  // SFTP upload with 0600 permissions.
  uploadFile(machineId: string, localPath: string, remotePath: string): Promise<void>;

  generateSshKey(type: SshKeyType, comment: string, passphrase?: string): Promise<GeneratedSshKey>;
  resetHostKey(host: string, port: number): Promise<void>;

  /** Open the installed Tailscale app. Android launches its package directly. */
  openTailscale(): Promise<boolean>;

  /** Whether this device currently owns an active Tailscale IPv4 or IPv6 address. */
  isTailscaleConnected(): Promise<boolean>;

  /**
   * Evaluates `script` in the react-native-webview WebView whose view tag is `viewTag`, on the UI
   * thread right away (the chat core's hidden WebView; `src/chat/rust/wasm-core/bridge.ts`).
   * react-native-webview's own `postMessage` waits for the next frame, about 16 ms a call.
   */
  postToWebView(viewTag: number, script: string): void;

  /** Fully stop the Android app, including its foreground service and process. */
  quitApp(): Promise<void>;

  // Persistent foreground-service notification (Android only — guard with
  // Platform.OS before calling; the iOS module does not define these).
  setPersistentNotificationEnabled(enabled: boolean): Promise<void>;
  updatePersistentNotification(rows: NotificationSessionRow[]): Promise<void>;
  requestNotificationPermission(): Promise<void>;

  // Voice mode (GhostexVoice.kt, GhostexVoice.swift): the manager voice agent and Grok dictation.
  /** iOS only: asks for the microphone once; answers whether Ghostex may use it (Android asks from JS). */
  microphonePermission(): Promise<boolean>;
  /**
   * Opens `/api/voice` and starts the microphone; a conversation also enters "Voice mode on" (Android's
   * notification, a CallKit call on iOS).
   */
  voiceStart(options: VoiceStartOptions): Promise<string>;
  /** A fresh forward port and token after the SSH link was rebuilt (answers a `linkNeeded`). */
  voiceUpdateLink(mode: VoiceMode, localPort: number, authToken: string): Promise<void>;
  voiceSetMuted(muted: boolean): Promise<void>;
  /** "Stop talking": the agent's reply is cut. */
  voiceInterrupt(): Promise<void>;
  voiceSendText(text: string): Promise<void>;
  /**
   * The hold button pressed (`true`) or released: a push-to-talk turn (pressing cuts a reply being
   * spoken, releasing sends it), or a muted Regular call unmuted for as long as it is held.
   */
  voiceSetTalking(talking: boolean): Promise<void>;
  /** The finger slid off the hold button before letting go: the hold ends and nothing is sent. */
  voiceCancelTalking(): Promise<void>;
  /** Plays the agent `speed` times as fast, pitch kept, and tells gxserver the rate (`playbackRate`). */
  voiceSetSpeed(speed: number): Promise<void>;
  /** Asks gxserver to switch the conversation to `voice`; it answers with a `voice` frame. */
  voiceSetVoice(voice: string): Promise<void>;
  /** The memory card: Continue hands the last conversation's summary to the agent; Forget deletes it. */
  voiceSendControl(type: 'continueMemory' | 'forgetMemory'): Promise<void>;
  /** Moves the open call to one session (`<projectId>:<sessionId>`), or to all sessions with null. */
  voiceSetFocus(session: string | null): Promise<void>;
  /** Conversation: hang up. Dictation: stop and wait for the final text. */
  voiceEnd(mode: VoiceMode): Promise<void>;
  /** Drops a dictation without its final text. */
  voiceCancel(mode: VoiceMode): Promise<void>;
  voiceStatus(): Promise<VoiceStatus | null>;
  /**
   * This phone's waiting music in a call (`src/voice/waitingMusic.ts`): on or off, its volume (0 to 1, of the call's
   * playback) and the piece's file (expo-asset's `file://` URI; null plays nothing), for the call whose session is
   * `session` (`voiceStart`'s answer). A call starts without music and only takes the settings that name it; nothing is
   * kept for later calls. The volume also applies to a preview playing now (`session` null: only that). Absent in app
   * builds from before waiting music: they play none.
   */
  voiceSetWaitingMusic?(enabled: boolean, volume: number, path: string | null, session: string | null): Promise<void>;
  /** Plays `path` for `seconds` at `volume` (0 to 1) outside a call, replacing a preview that plays; then fades out. */
  voicePreviewWaitingMusic?(path: string, volume: number, seconds: number): Promise<void>;
  voiceStopWaitingMusicPreview?(): Promise<void>;
  // Dictate's recordings (GhostexVoiceRecorder.kt / .swift): the microphone to a WAV file first.
  /** Starts recording; answers the recording's id. A microphone failure arrives as a `micError` status. */
  dictationRecordStart(): Promise<string>;
  /**
   * Has the phone's own recognizer hear recording `id` too, from its beginning: `words` events carry what it heard so
   * far, for the screen only (`language` as "en-US"). It hears the sound the recorder captured, never the microphone,
   * and works on the phone only. False when this phone can't (older than Android 13, no recognizer that works on it).
   * Absent on the iPhone and in app builds from before it.
   */
  dictationLiveWords?(id: string, language: string): Promise<boolean>;
  /**
   * The language `dictationLiveWords` would hear for `language` ("en-AE" takes the English the phone's recognizer has)
   * and whether its download is on the phone. `download` asks Android for a `missing` one, which opens Android's own
   * page over the app. Null when this phone can't give live words, or its recognizer doesn't say.
   */
  dictationLiveWordsLanguage?(
    language: string,
    download: boolean,
  ): Promise<{ language: string; state: 'installed' | 'pending' | 'missing' | 'unsupported' } | null>;
  /** Stops recording and closes the file; null when none ran. */
  dictationRecordStop(dismissed: boolean): Promise<LocalDictation | null>;
  /** Recordings the computer never confirmed, oldest first. */
  dictationUnsent(): Promise<LocalDictation[]>;
  /** `length` bytes of a recording from `offset`, as base64 (empty at the end). */
  dictationReadPiece(path: string, offset: number, length: number): Promise<string>;
  dictationDismissLocal(path: string): Promise<void>;
  /** The computer has it: the phone's copy goes. */
  dictationForget(path: string): Promise<void>;
  // Read aloud's speaker (GhostexSpeech.kt / .swift): one utterance at a time for the whole app.
  /** Starts the phone's text-to-speech engine once; false when the phone has none that works. */
  speechInit(): Promise<boolean>;
  speechVoices(): Promise<SpeechVoices>;
  /**
   * Speaks `segments` in order as utterance `token`, replacing anything speaking, with voice `voice`
   * (`''` for the engine's default) at `rate` times the normal speed. Every token ends with one
   * `onSpeechEvent`, natural or interrupted.
   */
  speechSpeak(token: string, segments: string[], voice: string, rate: number): Promise<void>;
  /** Stops utterance `token` if it is still speaking; otherwise nothing. */
  speechStop(token: string): Promise<void>;
  /**
   * Read aloud's Voice mode: the service takes the `mediaPlayback` type and shows "Voice mode on"
   * for `mode`, and the `GhostexVoiceMode` headless task starts (JavaScript ends it). Call it while
   * the app is in front. Answers whether this phone shows Ghostex notifications. iOS has no such
   * notification and answers true; the Update and Stop do nothing there.
   */
  readAloudModeStart(mode: ReadAloudMode): Promise<boolean>;
  /** A new chat or reconnecting line for the running Voice mode. */
  readAloudModeUpdate(mode: ReadAloudMode): Promise<void>;
  readAloudModeStop(): Promise<void>;
  /** A notification of its own saying Voice mode turned itself off, and why. */
  readAloudModeEnded(title: string, text: string): Promise<void>;
}

export default requireNativeModule<GhostexNativeModule>('GhostexNative');
