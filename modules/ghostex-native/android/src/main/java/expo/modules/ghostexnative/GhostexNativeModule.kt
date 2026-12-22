package expo.modules.ghostexnative

import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowManager
import com.termux.terminal.TerminalColors
import com.termux.terminal.TerminalEmulator
import com.termux.view.TerminalBroadcastMasker
import dev.ghostex.tailcatbridge.Tailcatbridge
import com.termux.terminal.TerminalSession
import androidx.core.app.NotificationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.NetworkInterface
import java.util.Properties
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * Android implementation of the ghostex-native contract (docs/ARCHITECTURE.md):
 * SSHJ connection registry per machineId, Termux-terminal registry per sessionKey, and the
 * GhostexTerminalView host. PTY bytes never cross the JS bridge — SSH shell channels are
 * piped into Termux TerminalSessions entirely natively; JS only orchestrates.
 */
class GhostexNativeModule : Module() {

  private val connections = ConcurrentHashMap<String, GhostexSshConnection>()
  private val connectionLock = Any()
  private var networkObserver: GhostexNetworkObserver? = null
  private var screenCaptureObserver: GhostexScreenCaptureObserver? = null

  internal val terminalRegistry = GhostexTerminalRegistry()

  /**
   * Module-global terminal settings. Read by views (tap policy), the session client
   * (cursor style for new emulators), and applied to every registry entry on change.
   */
  @Volatile
  internal var terminalSettings = TerminalRuntimeSettingsRecord()

  private val mainHandler = Handler(Looper.getMainLooper())

  /** Lazily created for bell beeps, released in OnDestroy. Guarded by [toneGeneratorLock]. */
  private var toneGenerator: ToneGenerator? = null
  private val toneGeneratorLock = Any()

  private var visibleWindowDecorView: View? = null
  private var visibleWindowLayoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null
  private var lastVisibleWindowBottomPx: Int? = null

  /** For blocking work not tied to one connection (key generation, teardown). */
  private val backgroundExecutor: ExecutorService = Executors.newCachedThreadPool { runnable ->
    Thread(runnable, "GhostexNativeWork").apply { isDaemon = true }
  }

  internal val safeContext: Context?
    get() = appContext.reactContext

  private fun requireAndroidContext(): Context =
    appContext.reactContext ?: throw CodedException("React context is unavailable.")

  private fun hasTailscaleNetworkAddress(): Boolean {
    return try {
      val interfaces = NetworkInterface.getNetworkInterfaces() ?: return false
      while (interfaces.hasMoreElements()) {
        val networkInterface = interfaces.nextElement()
        if (!networkInterface.isUp) continue
        val addresses = networkInterface.inetAddresses
        while (addresses.hasMoreElements()) {
          val bytes = addresses.nextElement().address
          val tailscaleIpv4 =
            bytes.size == 4 &&
              bytes[0].toInt() and 0xff == 100 &&
              bytes[1].toInt() and 0xff in 64..127
          val tailscaleIpv6 =
            bytes.size == 16 &&
              bytes[0].toInt() and 0xff == 0xfd &&
              bytes[1].toInt() and 0xff == 0x7a &&
              bytes[2].toInt() and 0xff == 0x11 &&
              bytes[3].toInt() and 0xff == 0x5c &&
              bytes[4].toInt() and 0xff == 0xa1 &&
              bytes[5].toInt() and 0xff == 0xe0
          if (tailscaleIpv4 || tailscaleIpv6) return true
        }
      }
      false
    } catch (_: Exception) {
      false
    }
  }

  /** Where `machineId`'s own Easy Connect key lives, beside the shared one. */
  private fun tailcatMachineKeyPath(machineId: String): String {
    val safe = machineId.map { if (it.isLetterOrDigit() || it == '-' || it == '_') it else '_' }.joinToString("")
    return File(File(GhostexTailcatKeyDir.dir(requireAndroidContext()), "machines"), "$safe.key").absolutePath
  }

  /** Loads (or creates) this phone's Easy Connect client key; see `tailcatClientPublicKey`. */
  private fun useTailcatClientKey(): String {
    // Out of Android backup (GhostexTailcatKeyDir), so a restored phone never brings the old key.
    val dir = GhostexTailcatKeyDir.dir(requireAndroidContext())
    return Tailcatbridge.useClientKeyFile(File(dir, "client.key").absolutePath)
  }

  override fun definition() = ModuleDefinition {
    Name("GhostexNative")

    // Android denies Go's netlink interface lookup, so the tailcat bridge has to be handed a
    // Java enumerator before it builds its first client (see GhostexTailcatInterfaces). This
    // runs while the native module registry is being assembled, ahead of any JavaScript call,
    // so every tailcat entry point below is guaranteed to find the lister already installed.
    OnCreate {
      GhostexTailcatInterfaces.register()
      // Before any tunnel exists, so every one uses this phone's saved key, not a throwaway one.
      try {
        useTailcatClientKey()
      } catch (error: Exception) {
        Log.w("GhostexNative", "Could not load the Easy Connect client key: ${error.message}")
      }
      GhostexVoice.emitter = { event -> sendEvent("onVoiceEvent", event) }
      GhostexVoiceRecorder.emitter = { event -> sendEvent("onVoiceEvent", event) }
      GhostexSpeech.emitter = { event -> sendEvent("onSpeechEvent", event) }
    }

    Events(
      "onTerminalState",
      "onTerminalTitle",
      "onTerminalBell",
      "onFontSizeChange",
      "onKeyModifiersConsumed",
      "onVisibleWindowFrameChange",
      "onTerminalGridChange",
      "onConnectionState",
      "onNetworkChanged",
      "onScreenCaptureChange",
      "onVoiceEvent",
      "onSpeechEvent",
      "onShareReceived"
    )

    // Share into Ghostex (GhostexShareIntake.kt): a share while the app runs comes as a new intent of its activity.
    OnNewIntent { intent ->
      if (GhostexShareIntake.offer(intent)) sendEvent("onShareReceived", emptyMap<String, Any>())
    }

    AsyncFunction("takeSharedItems") {
      GhostexShareIntake.take(requireAndroidContext(), appContext.currentActivity)
    }

    OnStartObserving("onNetworkChanged") {
      networkObserver = GhostexNetworkObserver(requireAndroidContext()) {
        sendEvent("onNetworkChanged", emptyMap<String, Any>())
      }
    }
    OnStopObserving("onNetworkChanged") {
      networkObserver?.close()
      networkObserver = null
    }

    Function("emitsScreenCapture") { true }
    Function("supportsTerminalMasking") { true }

    AsyncFunction("isScreenCaptured") { promise: Promise ->
      mainHandler.post {
        val observer = screenCaptureObserver
        val captured = if (observer != null) {
          observer.refresh()
          observer.isCapturedNow()
        } else {
          val temp = safeContext?.let {
            GhostexScreenCaptureObserver(it, { appContext.currentActivity }) {}
          }
          val value = temp?.isCapturedNow() ?: false
          temp?.close()
          value
        }
        promise.resolve(captured)
      }
    }

    OnStartObserving("onScreenCaptureChange") {
      mainHandler.post {
        if (screenCaptureObserver != null) return@post
        val ctx = safeContext ?: return@post
        screenCaptureObserver = GhostexScreenCaptureObserver(ctx, { appContext.currentActivity }) { captured ->
          sendEvent("onScreenCaptureChange", mapOf("captured" to captured))
        }
      }
    }

    OnStopObserving("onScreenCaptureChange") {
      mainHandler.post {
        screenCaptureObserver?.close()
        screenCaptureObserver = null
      }
    }

    OnStartObserving("onVisibleWindowFrameChange") {
      mainHandler.post { startVisibleWindowFrameObserver() }
    }

    OnStopObserving("onVisibleWindowFrameChange") {
      mainHandler.post { stopVisibleWindowFrameObserver() }
    }

    // The chat core's hidden WebView: post a script without waiting for the next frame
    // (GhostexWebViewPost).
    Function("postToWebView") { viewTag: Int, script: String ->
      GhostexWebViewPost.post(appContext, viewTag, script)
    }

    // region connection lifecycle

    AsyncFunction("connect") { machineId: String, config: SshConfigRecord, promise: Promise ->
      connectAsync(machineId, config, promise)
    }

    AsyncFunction("disconnect") { machineId: String, promise: Promise ->
      val connection = synchronized(connectionLock) {
        connections.remove(machineId).also {
          if (it != null) {
            retireTerminals(it)
            emitConnectionState(machineId, "disconnected", null, null)
          }
        }
      }
      if (connection == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      connection.abortTransport()
      backgroundExecutor.execute { connection.closeQuietly() }
      promise.resolve(null)
    }

    // This build takes `dialTimeoutSec` on connect (an older build has no such function, so JS checks;
    // src/machines/routeChoice.ts).
    Function("supportsDialTimeout") { true }

    // The first language of the system's language list, as a lowercase primary subtag ("de" from "de-DE"), or null.
    // The system's configuration, not the app's: a per-app language (Android 13+) or the app's own resources would
    // give the app's locale instead of the phone's. toLanguageTag gives today's codes ("id", "he"), where
    // Locale.language can give the legacy ones ("in", "iw"). A call's `language` (src/voice/conversation.ts,
    // deviceLanguage); an older build has no such function, so JS checks.
    Function("preferredLanguage") {
      val tag = android.content.res.Resources.getSystem().configuration.locales.get(0)?.toLanguageTag()
      tag?.substringBefore('-')?.lowercase()?.takeIf { it.isNotEmpty() && it != "und" }
    }

    // This build has the connection check's own lane (`exec` with lane "probe") and ends a timed-out command alone;
    // JS turns the Android stall checks on only when it is true (src/remote/channelBudget.ts).
    Function("probeLane") { true }

    // Command channels whose close the computer has not answered, for the phone's planned reset
    // (src/remote/channelPressure.ts); the same shape as the iPhone's. Absent on older builds, so JS checks.
    AsyncFunction("sshChannelStats") { machineId: String ->
      val stats = connections[machineId]?.channelStats() ?: return@AsyncFunction null
      mapOf(
        "commandsRunning" to stats.commandsRunning,
        "commandsClosing" to stats.commandsClosing,
        "stuckCommandCloses" to stats.stuckCommandCloses,
        "oldestStuckCloseMs" to stats.oldestStuckCloseMs,
        "stuckOtherCloses" to 0,
        "queuedSendBytes" to 0
      )
    }

    AsyncFunction("isConnected") { machineId: String ->
      connections[machineId]?.isConnected() ?: false
    }

    // Saved machines keep their forward alive across disconnects so reconnects skip the
    // rendezvous; only throwaway callers (Test Connection) stop theirs explicitly.
    AsyncFunction("stopTailcatForward") { machineId: String, promise: Promise ->
      backgroundExecutor.execute {
        Tailcatbridge.stopForward(machineId)
        promise.resolve(null)
      }
    }

    // How the machine's Easy Connect tunnel reaches it, as the bridge's JSON
    // ("" until the bridge has checked); CDXC:RemotePairing 2026-11-06 in bridge.go.
    AsyncFunction("tailcatPath") { machineId: String, promise: Promise ->
      backgroundExecutor.execute {
        promise.resolve(Tailcatbridge.forwardPath(machineId))
      }
    }

    // Easy Connect pairing reaches the computer's gxserver API port through the tunnel
    // before any SSH machine exists, so it needs the forward on its own. The rendezvous
    // blocks for seconds on a cold start; it runs on the background executor.
    AsyncFunction("startTailcatForward") { forwardId: String, address: String, remotePort: Int, promise: Promise ->
      backgroundExecutor.execute {
        try {
          val localPort = Tailcatbridge.startForward(forwardId, address, remotePort.toLong()).toInt()
          promise.resolve(mapOf("localPort" to localPort))
        } catch (error: Exception) {
          promise.reject(
            GhostexException(
              GhostexErrorCode.UNREACHABLE,
              "Could not reach the computer through Easy Connect. (${error.message ?: error.javaClass.simpleName})",
              error
            )
          )
        }
      }
    }

    // GitHub #495: the approver key (GhostexApproverKey.kt).
    AsyncFunction("approverKeyPublic") { promise: Promise ->
      backgroundExecutor.execute {
        try {
          promise.resolve(GhostexApproverKey.publicKey())
        } catch (error: Exception) {
          promise.reject(CodedException("Could not make the approver key: ${error.message}", error))
        }
      }
    }

    AsyncFunction("approverKeySign") { payload: String, reason: String, promise: Promise ->
      val activity = appContext.currentActivity as? androidx.fragment.app.FragmentActivity
      if (activity == null) {
        promise.reject(CodedException("Open Ghostex to approve.", null))
        return@AsyncFunction
      }
      activity.runOnUiThread {
        GhostexApproverKey.sign(activity, payload, reason) { result ->
          result.fold(
            { signature -> promise.resolve(signature) },
            { error -> promise.reject(CodedException(error.message ?: "Not approved.", error)) },
          )
        }
      }
    }

    AsyncFunction("tailcatClientPublicKey") { promise: Promise ->
      backgroundExecutor.execute {
        try {
          promise.resolve(useTailcatClientKey())
        } catch (error: Exception) {
          promise.reject(CodedException("Could not load the Easy Connect client key: ${error.message}", error))
        }
      }
    }

    // CDXC:RemotePairing 2026-11-10: a key of the phone's own per computer, so two Easy Connect
    // computers on one relay never share a key (src/machines/easyConnectLinkKeyState.ts).
    AsyncFunction("tailcatMachineClientKey") { machineId: String, promise: Promise ->
      backgroundExecutor.execute {
        try {
          promise.resolve(Tailcatbridge.machineClientKeyPublic(tailcatMachineKeyPath(machineId)))
        } catch (error: Exception) {
          promise.reject(CodedException("Could not load the Easy Connect key for this computer: ${error.message}", error))
        }
      }
    }

    AsyncFunction("useTailcatMachineClientKey") { machineId: String, enabled: Boolean, promise: Promise ->
      backgroundExecutor.execute {
        try {
          Tailcatbridge.useMachineClientKeyFile(machineId, if (enabled) tailcatMachineKeyPath(machineId) else "")
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject(CodedException("Could not switch this computer's Easy Connect key: ${error.message}", error))
        }
      }
    }

    // `lane` "probe" runs the connection check outside the command slots; only passed when `probeLane()` is true.
    AsyncFunction("exec") { machineId: String, command: String, timeoutMs: Int?, lane: String?, promise: Promise ->
      val connection = connections[machineId]
      if (connection == null) {
        promise.reject(notConnectedException(machineId))
        return@AsyncFunction
      }
      val timeout = timeoutMs?.toLong() ?: GhostexSshConnection.DEFAULT_EXEC_TIMEOUT_MS
      execAsync(connection, command, null, timeout, promise, probe = lane == "probe")
    }

    AsyncFunction("execWithInput") { machineId: String, command: String, input: String, timeoutMs: Int?, promise: Promise ->
      val connection = connections[machineId]
      if (connection == null) {
        promise.reject(notConnectedException(machineId))
        return@AsyncFunction
      }
      val timeout = timeoutMs?.toLong() ?: GhostexSshConnection.DEFAULT_EXEC_TIMEOUT_MS
      execAsync(connection, command, input, timeout, promise)
    }

    // endregion

    // region local port forwarding

    // SSH local port forwarding over the machine's existing connection: a loopback listener
    // here, one direct-tcpip channel per accepted connection. Nothing is configured on the PC.
    AsyncFunction("startPortForward") { machineId: String, remotePort: Int, remoteHost: String?, promise: Promise ->
      val connection = connections[machineId]
      if (connection == null) {
        promise.reject(notConnectedException(machineId))
        return@AsyncFunction
      }
      val host = remoteHost?.takeIf { it.isNotBlank() } ?: GhostexPortForward.DEFAULT_REMOTE_HOST
      connection.workExecutor.execute {
        try {
          promise.resolve(mapOf("localPort" to connection.startPortForward(remotePort, host)))
        } catch (error: Throwable) {
          promise.reject(mapPortForwardOpenError(error, remotePort))
        }
      }
    }

    // Teardown, so a machine with no connection resolves instead of failing the caller.
    AsyncFunction("stopPortForward") { machineId: String, remotePort: Int, promise: Promise ->
      val connection = connections[machineId]
      if (connection == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      backgroundExecutor.execute {
        connection.stopPortForward(remotePort)
        promise.resolve(null)
      }
    }

    AsyncFunction("listPortForwards") { machineId: String ->
      connections[machineId]?.listPortForwards().orEmpty().map { (remotePort, localPort) ->
        mapOf("remotePort" to remotePort, "localPort" to localPort)
      }
    }

    // endregion

    // region terminal registry

    AsyncFunction("openTerminal") { sessionKey: String, machineId: String, opts: OpenTerminalOptionsRecord, promise: Promise ->
      openTerminalAsync(sessionKey, machineId, opts, promise)
    }

    AsyncFunction("closeTerminal") { sessionKey: String, promise: Promise ->
      val entry = terminalRegistry.remove(sessionKey)
      if (entry == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      entry.lifecycleEnded = true
      mainHandler.post { entry.attachedView?.detachFromEntry(entry) }
      emitTerminalState(sessionKey, "closed", null, null)
      promise.resolve(null)
      backgroundExecutor.execute {
        try {
          entry.session?.finishIfRunning()
        } catch (ignored: Exception) {
          // A dead channel is fine: the terminal is being discarded.
        }
      }
    }

    AsyncFunction("listTerminals") {
      terminalRegistry.keys()
    }

    AsyncFunction("sendText") { sessionKey: String, text: String, promise: Promise ->
      val session = runningSession(sessionKey, promise) ?: return@AsyncFunction
      val bytes = text.toByteArray(Charsets.UTF_8)
      session.write(bytes, 0, bytes.size)
      promise.resolve(null)
    }

    // Same raw byte write as sendText on this platform; the separate name exists because the
    // iOS sendText goes through Ghostty's paste path (bracketed-paste wrapping) and the zmx
    // display announcements must reach the attach client's stdin verbatim.
    AsyncFunction("sendRawInput") { sessionKey: String, text: String, promise: Promise ->
      val session = runningSession(sessionKey, promise) ?: return@AsyncFunction
      val bytes = text.toByteArray(Charsets.UTF_8)
      session.write(bytes, 0, bytes.size)
      promise.resolve(null)
    }

    AsyncFunction("sendKey") { sessionKey: String, key: String, mods: KeyModifiersRecord?, promise: Promise ->
      val session = runningSession(sessionKey, promise) ?: return@AsyncFunction
      terminalRegistry.get(sessionKey)?.attachedView?.consumeKeyModifiersForAccessoryKey()
      val handled = GhostexKeyMapper.writeKey(
        session,
        key,
        ctrl = mods?.ctrl ?: false,
        alt = mods?.alt ?: false,
        shift = mods?.shift ?: false
      )
      if (!handled) {
        promise.reject(GhostexException(GhostexErrorCode.CHANNEL_FAILED, "Unsupported key: \"$key\"."))
        return@AsyncFunction
      }
      promise.resolve(null)
    }

    AsyncFunction("setKeyModifiers") { sessionKey: String, mods: KeyModifiersRecord, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      mainHandler.post {
        entry.attachedView?.setKeyModifiers(
          mods.ctrl,
          mods.alt,
          mods.shift,
          mods.ctrlLocked,
          mods.altLocked,
          mods.shiftLocked
        )
      }
      promise.resolve(null)
    }

    AsyncFunction("setFontSize") { sessionKey: String, size: Double, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      val clamped = size.roundToInt().coerceIn(MIN_FONT_SIZE_DP, MAX_FONT_SIZE_DP)
      entry.fontSizeDp = clamped
      mainHandler.post { entry.attachedView?.applyFontSize(clamped) }
      promise.resolve(null)
    }

    AsyncFunction("getTerminalGrid") { sessionKey: String, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      mainHandler.post {
        val emulator = entry.session?.emulator
        promise.resolve(
          if (emulator == null) null else mapOf("cols" to emulator.mColumns, "rows" to emulator.mRows)
        )
      }
    }

    // cols/rows > 0 pins the emulator and the SSH pty to that grid and blocks the attached
    // view's layout-driven resizes; 0 hands sizing back to the view (which then reports the
    // grid it settled on through onTerminalGridChange).
    AsyncFunction("setTerminalGrid") { sessionKey: String, cols: Int, rows: Int, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      mainHandler.post {
        if (cols <= 0 || rows <= 0) {
          entry.explicitGrid = null
          entry.attachedView?.resumeViewDrivenSizing()
        } else {
          entry.explicitGrid = TerminalGrid(cols, rows)
          entry.attachedView?.suspendViewDrivenSizing()
          entry.session?.updateSize(cols, rows, entry.cellWidthPx, entry.cellHeightPx)
          // The resize reflows the transcript under the view (a 200-column rest can leave none),
          // and only onScreenUpdated re-clamps its scroll row (issue #398).
          entry.attachedView?.onSessionTextChanged()
        }
        promise.resolve(null)
      }
    }

    AsyncFunction("scrollToBottom") { sessionKey: String, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      mainHandler.post { entry.attachedView?.scrollTerminalToBottom() }
      promise.resolve(null)
    }

    AsyncFunction("setTerminalSettings") { settings: TerminalRuntimeSettingsRecord, promise: Promise ->
      terminalSettings = settings
      // Configured on the main thread, where terminals draw, so no frame reads Broadcast mode on with the saved
      // hosts not yet installed (CodeRabbit review).
      mainHandler.post {
        TerminalBroadcastMasker.configure(
          settings.broadcastMode,
          settings.broadcastKnownHosts,
          settings.broadcastKnownUsernames,
          settings.broadcastKnownEmails,
        )
        val colorsChanged = applyTerminalColorScheme(settings.colors)
        for (sessionKey in terminalRegistry.keys()) {
          terminalRegistry.get(sessionKey)?.let { entry ->
            if (colorsChanged) entry.session?.emulator?.mColors?.reset()
            applyTerminalSettingsToEntry(entry)
          }
        }
        promise.resolve(null)
      }
    }

    AsyncFunction("refreshTerminalViewport") { sessionKey: String, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      // performZmxViewportRefreshNow no-ops for non-zmx entries; detached views resolve as no-op.
      mainHandler.post {
        entry.attachedView?.performZmxViewportRefreshNow()
        promise.resolve(null)
      }
    }

    AsyncFunction("setKeepScreenOn") { enabled: Boolean, promise: Promise ->
      val window = appContext.currentActivity?.window
      if (window == null) {
        promise.resolve(null)
        return@AsyncFunction
      }
      mainHandler.post {
        if (enabled) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        promise.resolve(null)
      }
    }

    AsyncFunction("playAlertSound") { kind: String ->
      when (kind) {
        "bell" -> playBellBeep()
        "attention" -> playAttentionSound()
      }
    }

    // Settings › Notifications' Agent finished and Agent needs you sounds: one of the bundled
    // res/raw/gxsound_*.mp3 files, on the notification stream like the attention sound.
    AsyncFunction("playSound") { name: String ->
      playBundledSound(name)
    }

    AsyncFunction("focusTerminal") { sessionKey: String, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      // Resolves false when no view is attached (warm background session) or the view took no focus.
      mainHandler.post { promise.resolve(entry.attachedView?.focusTerminal() ?: false) }
    }

    AsyncFunction("blurTerminal") { sessionKey: String, promise: Promise ->
      val entry = terminalRegistry.get(sessionKey)
      if (entry == null) {
        promise.reject(noTerminalException(sessionKey))
        return@AsyncFunction
      }
      mainHandler.post { entry.attachedView?.blurTerminal() }
      promise.resolve(null)
    }

    // endregion

    // region files + keys

    AsyncFunction("uploadFile") { machineId: String, localPath: String, remotePath: String, promise: Promise ->
      val connection = connections[machineId]
      if (connection == null) {
        promise.reject(notConnectedException(machineId))
        return@AsyncFunction
      }
      connection.workExecutor.execute {
        try {
          connection.upload(localPath, remotePath)
          promise.resolve(null)
        } catch (error: Throwable) {
          promise.reject(mapSshError(error, GhostexErrorCode.SFTP_FAILED))
        }
      }
    }

    AsyncFunction("generateSshKey") { type: String, comment: String, passphrase: String?, promise: Promise ->
      backgroundExecutor.execute {
        try {
          GhostexSshConnection.ensureBundledBouncyCastleProvider()
          val generated = GhostexSshKeyGenerator.generate(type, comment, passphrase)
          promise.resolve(
            mapOf(
              "privateKey" to generated.privateKey,
              "publicKey" to generated.publicKey,
              "fingerprint" to generated.fingerprint
            )
          )
        } catch (error: Throwable) {
          promise.reject(CodedException("E_KEYGEN_FAILED", error.message ?: "SSH key generation failed.", error))
        }
      }
    }

    // Pairing v2 (GitHub #495): the phone's own P-256 device key (GhostexDeviceKey.kt).
    AsyncFunction("deviceKeyPublic") { promise: Promise ->
      backgroundExecutor.execute {
        try {
          promise.resolve(GhostexDeviceKey.publicKey(requireAndroidContext()))
        } catch (error: Throwable) {
          promise.reject(CodedException("E_DEVICE_KEY_FAILED", error.message ?: "The device key could not be made.", error))
        }
      }
    }

    AsyncFunction("deviceKeySign") { payload: String, promise: Promise ->
      backgroundExecutor.execute {
        try {
          promise.resolve(GhostexDeviceKey.sign(requireAndroidContext(), payload))
        } catch (error: Throwable) {
          promise.reject(CodedException("E_DEVICE_KEY_FAILED", error.message ?: "The device key could not sign.", error))
        }
      }
    }

    AsyncFunction("resetHostKey") { host: String, port: Int ->
      GhostexHostKeyStore(requireAndroidContext()).reset(host, port)
    }

    AsyncFunction("openTailscale") {
      val context = requireAndroidContext()
      val intent = context.packageManager.getLaunchIntentForPackage(TAILSCALE_ANDROID_PACKAGE)
        ?: return@AsyncFunction false
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      true
    }

    AsyncFunction("isTailscaleConnected") {
      hasTailscaleNetworkAddress()
    }

    // The image viewer's Share and Save (GhostexPhoneFiles.kt).
    AsyncFunction("shareContentUri") { contentUri: String, mimeType: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject(GhostexException(GhostexErrorCode.SHARE_UNAVAILABLE, "No screen to open the share sheet from."))
        return@AsyncFunction
      }
      mainHandler.post {
        try {
          GhostexPhoneFiles.share(activity, contentUri, mimeType)
          promise.resolve(null)
        } catch (error: android.content.ActivityNotFoundException) {
          promise.reject(GhostexException(GhostexErrorCode.SHARE_UNAVAILABLE, "No app on this phone takes this file.", error))
        }
      }
    }

    AsyncFunction("saveImageToPhotos") { fileUri: String, mimeType: String? ->
      GhostexPhoneFiles.saveImage(requireAndroidContext(), fileUri, mimeType ?: "image/png")
    }

    AsyncFunction("quitApp") {
      val context = requireAndroidContext().applicationContext
      val activity = appContext.currentActivity
      context.stopService(Intent(context, GhostexForegroundService::class.java))
      mainHandler.post {
        activity?.finishAndRemoveTask()
        android.os.Process.killProcess(android.os.Process.myPid())
      }
    }

    // endregion

    // region persistent notification (Termux-fork foreground service port)

    AsyncFunction("setPersistentNotificationEnabled") { enabled: Boolean ->
      val context = requireAndroidContext().applicationContext
      if (enabled) GhostexForegroundService.start(context)
      else GhostexForegroundService.stop()
    }

    AsyncFunction("updatePersistentNotification") { rows: List<NotificationSessionRecord> ->
      GhostexForegroundService.sessionRows = rows.map {
        GhostexForegroundService.Companion.SessionRow(
          it.title,
          it.status,
          it.project,
          it.machineId,
          it.sessionId
        )
      }
      GhostexForegroundService.update()
    }

    AsyncFunction("requestNotificationPermission") {
      if (android.os.Build.VERSION.SDK_INT >= 33) {
        val activity = appContext.currentActivity
        val context = requireAndroidContext()
        val granted = androidx.core.content.ContextCompat.checkSelfPermission(
          context,
          android.Manifest.permission.POST_NOTIFICATIONS
        ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!granted && activity != null) {
          androidx.core.app.ActivityCompat.requestPermissions(
            activity,
            arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),
            NOTIFICATION_PERMISSION_REQUEST_CODE
          )
        }
      }
    }

    // endregion

    // region voice (the manager voice agent and Grok dictation, GhostexVoice.kt)

    AsyncFunction("voiceStart") { options: VoiceStartOptionsRecord ->
      GhostexVoice.start(
        requireAndroidContext(),
        GhostexVoice.Options(
          mode = if (options.mode == "dictation") "dictation" else "conversation",
          localPort = options.localPort,
          authToken = options.authToken,
          title = options.title.ifBlank { "your computer" },
          provider = options.provider?.takeIf { it.isNotBlank() },
          language = options.language?.takeIf { it.isNotBlank() },
          focus = options.focus?.takeIf { it.isNotBlank() },
        )
      )
    }

    AsyncFunction("voiceSetFocus") { session: String? ->
      GhostexVoice.setFocus(session?.takeIf { it.isNotBlank() })
    }

    AsyncFunction("voiceUpdateLink") { mode: String, localPort: Int, authToken: String ->
      GhostexVoice.updateLink(mode, localPort, authToken)
    }

    AsyncFunction("voiceSetMuted") { muted: Boolean ->
      GhostexVoice.setMuted(muted)
    }

    AsyncFunction("voiceInterrupt") {
      GhostexVoice.interrupt()
    }

    AsyncFunction("voiceSendText") { text: String ->
      GhostexVoice.sendText(text)
    }

    AsyncFunction("voiceSetTalking") { talking: Boolean ->
      GhostexVoice.setTalking(talking)
    }

    AsyncFunction("voiceCancelTalking") {
      GhostexVoice.cancelTalking()
    }

    AsyncFunction("voiceSetSpeed") { speed: Double ->
      GhostexVoice.setSpeed(speed)
    }

    AsyncFunction("voiceSetVoice") { voice: String ->
      GhostexVoice.setVoice(voice)
    }

    AsyncFunction("voiceSendControl") { type: String ->
      GhostexVoice.sendControl(type)
    }

    AsyncFunction("voiceEnd") { mode: String ->
      GhostexVoice.end(mode)
    }

    AsyncFunction("voiceCancel") { mode: String ->
      GhostexVoice.cancel(mode)
    }

    AsyncFunction("voiceStatus") {
      GhostexVoice.status()
    }

    // A call's waiting music and Settings › Voice's preview of it (GhostexVoiceAudio.kt). `path` is expo-asset's
    // `file://` URI of the bundled piece; `session` is the call it is for (null: the preview's volume only).
    AsyncFunction("voiceSetWaitingMusic") { enabled: Boolean, volume: Double, path: String?, session: String? ->
      GhostexVoice.setWaitingMusic(enabled, volume, path?.let { GhostexVoiceAudio.localFilePath(it) }, session)
    }

    AsyncFunction("voicePreviewWaitingMusic") { path: String, volume: Double, seconds: Double ->
      val file = GhostexVoiceAudio.localFilePath(path) ?: throw IllegalArgumentException("The music file is missing.")
      GhostexVoiceAudio.WaitingMusicPreview.play(file, volume.coerceIn(0.0, 1.0).toFloat(), maxOf(1.0, seconds))
    }

    AsyncFunction("voiceStopWaitingMusicPreview") {
      GhostexVoiceAudio.WaitingMusicPreview.stop()
    }

    // Dictate's recordings (GhostexVoiceRecorder.kt): record to a file first, upload it after.
    AsyncFunction("dictationRecordStart") {
      GhostexVoiceRecorder.start(requireAndroidContext())
    }

    AsyncFunction("dictationLiveWords") { id: String, language: String ->
      GhostexVoiceRecorder.liveWords(requireAndroidContext(), id, language)
    }

    AsyncFunction("dictationLiveWordsLanguage") { language: String, download: Boolean, promise: Promise ->
      GhostexVoiceRecorder.liveWordsLanguage(requireAndroidContext(), language, download) { promise.resolve(it) }
    }

    AsyncFunction("dictationRecordStop") { dismissed: Boolean ->
      GhostexVoiceRecorder.stop(dismissed)
    }

    AsyncFunction("dictationUnsent") {
      GhostexVoiceRecorder.unsent(requireAndroidContext())
    }

    AsyncFunction("dictationReadPiece") { path: String, offset: Double, length: Int ->
      GhostexVoiceRecorder.readPiece(path, offset.toLong(), length)
    }

    AsyncFunction("dictationDismissLocal") { path: String ->
      GhostexVoiceRecorder.dismiss(path)
    }

    AsyncFunction("dictationForget") { path: String ->
      GhostexVoiceRecorder.forget(path)
    }

    // endregion

    // region speech (Read aloud, GhostexSpeech.kt)

    AsyncFunction("speechInit") { promise: Promise ->
      GhostexSpeech.init(requireAndroidContext()) { ok -> promise.resolve(ok) }
    }

    AsyncFunction("speechVoices") { promise: Promise ->
      GhostexSpeech.voices { answer -> promise.resolve(answer) }
    }

    AsyncFunction("speechSpeak") { token: String, segments: List<String>, voice: String, rate: Double ->
      GhostexSpeech.speak(token, segments, voice, rate)
    }

    AsyncFunction("speechStop") { token: String ->
      GhostexSpeech.stop(token)
    }

    // Read aloud's Voice mode (GhostexForegroundService): answers whether notifications can show.
    AsyncFunction("readAloudModeStart") { mode: ReadAloudModeRecord, promise: Promise ->
      val context = requireAndroidContext()
      GhostexForegroundService.startReadAloudMode(context, mode.toMode())
      mainHandler.post {
        startVoiceModeTask()
        promise.resolve(NotificationManagerCompat.from(context).areNotificationsEnabled())
      }
    }

    AsyncFunction("readAloudModeUpdate") { mode: ReadAloudModeRecord ->
      GhostexForegroundService.startReadAloudMode(requireAndroidContext(), mode.toMode())
    }

    AsyncFunction("readAloudModeStop") {
      GhostexForegroundService.stopReadAloudMode()
    }

    AsyncFunction("readAloudModeEnded") { title: String, text: String ->
      GhostexForegroundService.postReadAloudEnded(requireAndroidContext(), title, text)
    }

    // endregion

    View(GhostexTerminalView::class) {
      Events("onSingleTap", "onOpenUrl")

      Prop("sessionKey") { view: GhostexTerminalView, sessionKey: String ->
        view.setSessionKey(sessionKey)
      }

      OnViewDestroys { view: GhostexTerminalView ->
        view.releaseSessionKey()
      }
    }

    // A chat message's text: its selection bar and the hold that opens its menu (Android only).
    View(GhostexSelectionMenuView::class) {
      Events("onSelectionAction", "onHold")
    }

    // The chat's images from the keyboard, Paste and a drop (Android only, `imageIntake.ts`).
    View(GhostexImageIntakeView::class) {
      Events("onImages", "onDropActive")

      Prop("dropTarget") { view: GhostexImageIntakeView, dropTarget: Boolean ->
        view.dropTarget = dropTarget
      }
    }

    // Hardware keyboard Return / Ctrl+Return in the chat box (Q5440).
    View(GhostexHardwareKeyView::class) {
      Events("onHardwareSend")

      Prop("enterSends") { view: GhostexHardwareKeyView, enterSends: Boolean ->
        view.enterSends = enterSends
      }
    }

    OnDestroy {
      GhostexVoice.emitter = null
      GhostexVoiceRecorder.emitter = null
      GhostexSpeech.emitter = null
      networkObserver?.close()
      networkObserver = null
      screenCaptureObserver?.close()
      screenCaptureObserver = null
      stopVisibleWindowFrameObserver()
      synchronized(toneGeneratorLock) {
        toneGenerator?.release()
        toneGenerator = null
      }
      val toClose = connections.values.toList()
      connections.clear()
      Thread({
        for (connection in toClose) connection.closeQuietly()
      }, "GhostexNativeShutdown").apply {
        isDaemon = true
        start()
      }
    }
  }

  private fun ReadAloudModeRecord.toMode() = GhostexForegroundService.Companion.ReadAloudMode(
    title = title.ifBlank { "this chat" },
    machineId = machineId,
    sessionId = sessionId,
    reconnecting = reconnecting?.takeIf { it.isNotBlank() },
  )

  /**
   * Starts the `GhostexVoiceMode` headless JS task unless one runs; JavaScript ends it by settling
   * its promise when Voice mode stops (`src/voice/readAloud.ts`).
   *
   * CDXC:VoiceMode 2026-10-22 WHY: React Native stops JavaScript timers while the activity is paused (`JavaTimerManager`), so with the phone locked the chat core's 1.5 s wait before auto-read speaks, the chat socket's reconnect ladder and the 5-minute rule would all stall until the screen came back on. A running headless task is the one thing that keeps those timers firing, so Voice mode holds one for as long as it is on. Only JavaScript finishes it: finishing it here as well would make React Native finish a task twice and throw.
   */
  private fun startVoiceModeTask() {
    val react = appContext.reactContext as? ReactContext ?: return
    val tasks = HeadlessJsTaskContext.getInstance(react)
    val running = voiceModeTaskId
    if (running != null && tasks.isTaskRunning(running)) return
    voiceModeTaskId = try {
      tasks.startTask(HeadlessJsTaskConfig("GhostexVoiceMode", Arguments.createMap(), 0, true))
    } catch (error: Exception) {
      Log.w("GhostexSpeech", "Voice mode's background task did not start: ${error.message}")
      null
    }
  }

  private var voiceModeTaskId: Int? = null

  // region connection helpers

  private fun connectAsync(machineId: String, config: SshConfigRecord, promise: Promise) {
    val connection = GhostexSshConnection(requireAndroidContext(), machineId, config) { dead, message ->
      retireConnection(dead, "disconnected", GhostexException(GhostexErrorCode.NOT_CONNECTED, message))
    }
    val previous = synchronized(connectionLock) {
      connections.put(machineId, connection).also {
        if (it != null) retireTerminals(it)
        emitConnectionState(machineId, "connecting", null, null)
      }
    }
    previous?.abortTransport()
    if (previous != null) backgroundExecutor.execute { previous.closeQuietly() }
    GhostexSshTask.run(connection, 60_000L, success = {
      synchronized(connectionLock) {
        if (connections[machineId] === connection && connection.isConnected()) {
          emitConnectionState(machineId, "connected", null, null)
          promise.resolve(null)
        } else {
          promise.reject(notConnectedException(machineId))
        }
      }
    }, failure = { error ->
      val coded = mapSshError(error, GhostexErrorCode.UNREACHABLE)
      retireConnection(connection, "failed", coded)
      promise.reject(coded)
    }) { connection.connect() }
  }

  private fun retireConnection(connection: GhostexSshConnection, state: String, error: GhostexException) {
    synchronized(connectionLock) {
      if (connections.remove(connection.machineId, connection)) {
        retireTerminals(connection)
        emitConnectionState(connection.machineId, state, error.message, error.errorCode)
      }
    }
    connection.abortTransport()
    backgroundExecutor.execute { connection.closeQuietly() }
  }

  private fun retireTerminals(connection: GhostexSshConnection) {
    for (key in terminalRegistry.keys()) {
      val entry = terminalRegistry.get(key) ?: continue
      if (entry.connection !== connection || !terminalRegistry.remove(entry)) continue
      entry.lifecycleEnded = true
      emitTerminalState(key, "closed", null, null)
      mainHandler.post { entry.attachedView?.detachFromEntry(entry) }
      backgroundExecutor.execute { entry.session?.finishIfRunning() }
    }
  }

  /**
   * CDXC:RemoteMachines 2026-11-13 WHY: a command that passes its deadline fails alone (GhostexSshExecChannel.kt); the
   * connection is retired only when its transport is really gone. A timeout used to retire it every time, ending every
   * terminal and the chat because one slow command was slow.
   */
  private fun execAsync(
    connection: GhostexSshConnection,
    command: String,
    input: String?,
    timeout: Long,
    promise: Promise,
    probe: Boolean = false
  ) {
    val handle = GhostexExecHandle()
    GhostexSshTask.run(connection, timeout, success = { outcome: GhostexSshConnection.ExecOutcome ->
      promise.resolve(mapOf("stdout" to outcome.stdout, "stderr" to outcome.stderr, "exitCode" to outcome.exitCode))
    }, failure = { error ->
      val coded = mapSshError(error, GhostexErrorCode.CHANNEL_FAILED)
      if (!connection.isConnected()) {
        retireConnection(connection, "disconnected", coded)
      }
      promise.reject(coded)
    }, commandChannel = !probe, probeChannel = probe, beforeTimeout = { handle.abandon() }, onDeadline = {}, handle = handle) {
      connection.exec(command, timeout, input, handle)
    }
  }

  // endregion

  // region terminal helpers

  private fun openTerminalAsync(
    sessionKey: String,
    machineId: String,
    opts: OpenTerminalOptionsRecord,
    promise: Promise
  ) {
    val connection = connections[machineId]
    if (connection == null) {
      promise.reject(notConnectedException(machineId))
      return
    }
    if (terminalRegistry.get(sessionKey) != null) {
      // Warm entry already exists; reattaching a view is enough.
      promise.resolve(null)
      return
    }

    val fontSize = opts.fontSize?.roundToInt()?.coerceIn(MIN_FONT_SIZE_DP, MAX_FONT_SIZE_DP)
      ?: DEFAULT_FONT_SIZE_DP
    val entry = GhostexTerminalEntry(sessionKey, machineId, fontSize, opts.zmxBacked, connection)
    emitTerminalState(sessionKey, "opening", null, null)
    /**
     * CDXC:SessionChat 2026-10-08 WHY:
     * A slow terminal open fails only this terminal. It used to retire the whole SSH connection, which took the session's chat (and every other terminal) down with it. The JS open path probes the connection after any failed open (`ensureConnected` verify in src/terminal/sessions.ts) and replaces it only when the probe fails, so a truly wedged transport is still recovered. The late channel, if one ever opens, is closed by GhostexSshAttachProcess.start.
     */
    val openDeadline = GhostexSshTask.deadline(20_000L) {
      if (entry.openSettled.compareAndSet(false, true)) {
        entry.lifecycleEnded = true
        terminalRegistry.remove(entry)
        val error = GhostexException(GhostexErrorCode.TIMEOUT, "Opening the terminal timed out.")
        backgroundExecutor.execute { entry.session?.finishIfRunning() }
        emitTerminalState(sessionKey, "failed", error.message, error.errorCode)
        promise.reject(error)
      }
    }

    val attachProcess = GhostexSshAttachProcess(
      connection = connection,
      command = opts.command,
      termType = opts.termType?.takeIf { it.isNotBlank() } ?: DEFAULT_TERM_TYPE,
      onStarted = {
        openDeadline.cancel(false)
        if (entry.openSettled.compareAndSet(false, true)) {
          if (!entry.lifecycleEnded && terminalRegistry.get(sessionKey) === entry) {
            emitTerminalState(sessionKey, "open", null, null)
            promise.resolve(null)
          } else {
            promise.reject(noTerminalException(sessionKey))
          }
        }
      },
      onStartFailed = { error ->
        openDeadline.cancel(false)
        val removed = terminalRegistry.remove(entry)
        entry.lifecycleEnded = true
        if (entry.openSettled.compareAndSet(false, true)) {
          val coded = mapSshError(error, GhostexErrorCode.CHANNEL_FAILED)
          if (removed) emitTerminalState(sessionKey, "failed", coded.message, coded.errorCode)
          promise.reject(coded)
        }
      }
    )

    // TerminalSession's handler must bind to the main looper; the terminal starts with a
    // placeholder 80x24 geometry so warm sessions run before any view attaches, and the
    // first attached view resizes the PTY to real metrics.
    mainHandler.post {
      if (entry.lifecycleEnded) return@post
      if (connections[machineId] !== connection || !connection.isConnected()) {
        openDeadline.cancel(false)
        entry.lifecycleEnded = true
        if (entry.openSettled.compareAndSet(false, true)) {
          emitTerminalState(sessionKey, "failed", "The SSH connection was replaced.", GhostexErrorCode.NOT_CONNECTED)
          promise.reject(notConnectedException(machineId))
        }
        return@post
      }
      val client = GhostexTerminalSessionClient(entry, this)
      val session = TerminalSession(attachProcess, resolveTranscriptRows(opts.scrollbackRows), client)
      entry.session = session
      terminalRegistry.register(entry)
      // updateSize creates the emulator synchronously (cursor style comes from the session
      // client at construction); auto-scroll must be applied to the fresh emulator here so
      // warm sessions honor the current settings before any view attaches.
      session.updateSize(INITIAL_COLUMNS, INITIAL_ROWS, INITIAL_CELL_WIDTH_PX, INITIAL_CELL_HEIGHT_PX)
      applyTerminalSettingsToEntry(entry)
    }
  }

  /** Accept the settings slider's 500-row steps; stale/foreign values use the default. */
  private fun resolveTranscriptRows(requested: Int?): Int =
    if (
      requested != null &&
      requested in MIN_TRANSCRIPT_ROWS..MAX_TRANSCRIPT_ROWS &&
      requested % TRANSCRIPT_ROWS_STEP == 0
    ) requested
    else DEFAULT_TRANSCRIPT_ROWS

  /**
   * Main thread only: makes [colors] the scheme every terminal starts from, and returns whether it changed. Live
   * terminals are reset only then, so a program's own colours (OSC 4, 10, 11) survive any other settings change.
   *
   * CDXC:Theming 2026-12-23 WHY: Android ignored the theme's terminal colours, so a light theme drew the engine's
   * white text over the app's white background.
   */
  private fun applyTerminalColorScheme(colors: TerminalColorsRecord?): Boolean {
    val scheme = Properties()
    fun put(key: String, value: String?) {
      if (value != null && HEX_COLOR.matches(value)) scheme.setProperty(key, value)
    }
    put("background", colors?.background)
    put("foreground", colors?.foreground)
    put("cursor", colors?.cursor)
    colors?.palette?.take(ANSI_COLOR_COUNT)?.forEachIndexed { index, value -> put("color$index", value) }
    val before = TerminalColors.COLOR_SCHEME.mDefaultColors.copyOf()
    TerminalColors.COLOR_SCHEME.updateWith(scheme)
    return !before.contentEquals(TerminalColors.COLOR_SCHEME.mDefaultColors)
  }

  /** Main thread only: push the current [terminalSettings] onto one registry entry. */
  private fun applyTerminalSettingsToEntry(entry: GhostexTerminalEntry) {
    val settings = terminalSettings
    val emulator = entry.session?.emulator ?: return
    emulator.setAutoScrollDisabled(!settings.autoScroll)
    // Re-reads the style this module now reports through the session client.
    emulator.setCursorStyle()
    entry.attachedView?.applyTerminalSettings(settings)
  }

  /** Termux cursor-style code for the current settings; read by the session client. */
  internal fun terminalCursorStyleCode(): Int = when (terminalSettings.cursorStyle) {
    "underline" -> TerminalEmulator.TERMINAL_CURSOR_STYLE_UNDERLINE
    "bar" -> TerminalEmulator.TERMINAL_CURSOR_STYLE_BAR
    else -> TerminalEmulator.TERMINAL_CURSOR_STYLE_BLOCK
  }

  // region alert sounds

  private fun playBellBeep() {
    try {
      val generator = synchronized(toneGeneratorLock) {
        toneGenerator
          ?: ToneGenerator(AudioManager.STREAM_NOTIFICATION, BELL_TONE_VOLUME).also { toneGenerator = it }
      }
      generator.startTone(ToneGenerator.TONE_PROP_BEEP, BELL_TONE_DURATION_MS)
    } catch (ignored: Exception) {
      // ToneGenerator construction throws when no audio resources are available;
      // alert sounds must never take the terminal down.
    }
  }

  private fun playAttentionSound() {
    try {
      val context = safeContext ?: return
      val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) ?: return
      RingtoneManager.getRingtone(context, uri)?.play()
    } catch (ignored: Exception) {
      // A missing/unresolvable system notification sound is not actionable here.
    }
  }

  private fun playBundledSound(name: String) {
    val context = safeContext ?: return
    val resId = if (name.startsWith("gxsound_")) context.resources.getIdentifier(name, "raw", context.packageName) else 0
    if (resId == 0) throw CodedException("Unknown sound: $name")
    try {
      val player = MediaPlayer()
      player.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build(),
      )
      context.resources.openRawResourceFd(resId).use { file ->
        player.setDataSource(file.fileDescriptor, file.startOffset, file.length)
      }
      player.setOnCompletionListener { it.release() }
      player.setOnErrorListener { failed, _, _ ->
        failed.release()
        true
      }
      player.setOnPreparedListener { it.start() }
      player.prepareAsync()
    } catch (ignored: Exception) {
      // An unplayable file or no audio output: alert sounds must never take the app down.
    }
  }

  // endregion

  private fun runningSession(sessionKey: String, promise: Promise): TerminalSession? {
    val entry = terminalRegistry.get(sessionKey)
    val session = entry?.session
    if (session == null) {
      promise.reject(noTerminalException(sessionKey))
      return null
    }
    return session
  }

  private fun noTerminalException(sessionKey: String): GhostexException =
    GhostexException(GhostexErrorCode.NOT_CONNECTED, "No terminal for session \"$sessionKey\".")

  /** Called by the session client (main thread) when the remote shell/channel ends. */
  internal fun onTerminalFinished(entry: GhostexTerminalEntry) {
    val removed = terminalRegistry.remove(entry)
    if (removed && !entry.lifecycleEnded) {
      entry.lifecycleEnded = true
      emitTerminalState(entry.sessionKey, "closed", null, null)
    }
  }

  // endregion

  // region event emission

  /**
   * Termux positions its extra-keys row against getWindowVisibleDisplayFrame instead of trusting
   * adjustResize alone. Candidate, clipboard, and extended keyboard rows can cover content without
   * being reflected in Android's resized app viewport, while the visible frame still reports the
   * real unobscured boundary.
   */
  private fun startVisibleWindowFrameObserver() {
    stopVisibleWindowFrameObserver()
    val decorView = appContext.currentActivity?.window?.decorView ?: return
    val listener = ViewTreeObserver.OnGlobalLayoutListener {
      val visibleFrame = Rect()
      decorView.getWindowVisibleDisplayFrame(visibleFrame)
      if (lastVisibleWindowBottomPx == visibleFrame.bottom) return@OnGlobalLayoutListener
      lastVisibleWindowBottomPx = visibleFrame.bottom

      val windowLocation = IntArray(2)
      decorView.getLocationOnScreen(windowLocation)
      val density = decorView.resources.displayMetrics.density
      val bottomInWindowDp = (visibleFrame.bottom - windowLocation[1]) / density
      sendEvent("onVisibleWindowFrameChange", mapOf("bottom" to bottomInWindowDp))
    }

    visibleWindowDecorView = decorView
    visibleWindowLayoutListener = listener
    decorView.viewTreeObserver.addOnGlobalLayoutListener(listener)
    listener.onGlobalLayout()
  }

  private fun stopVisibleWindowFrameObserver() {
    val decorView = visibleWindowDecorView
    val listener = visibleWindowLayoutListener
    if (decorView != null && listener != null && decorView.viewTreeObserver.isAlive) {
      decorView.viewTreeObserver.removeOnGlobalLayoutListener(listener)
    }
    visibleWindowDecorView = null
    visibleWindowLayoutListener = null
    lastVisibleWindowBottomPx = null
  }

  internal fun emitTerminalState(sessionKey: String, state: String, error: String?, errorCode: String?) {
    val body = mutableMapOf<String, Any?>("sessionKey" to sessionKey, "state" to state)
    if (error != null) body["error"] = error
    if (errorCode != null) body["errorCode"] = errorCode
    sendEvent("onTerminalState", body)
  }

  internal fun emitConnectionState(machineId: String, state: String, error: String?, errorCode: String?) {
    val body = mutableMapOf<String, Any?>("machineId" to machineId, "state" to state)
    if (error != null) body["error"] = error
    if (errorCode != null) body["errorCode"] = errorCode
    sendEvent("onConnectionState", body)
  }

  internal fun emitTerminalTitle(sessionKey: String, title: String) {
    sendEvent("onTerminalTitle", mapOf("sessionKey" to sessionKey, "title" to title))
  }

  internal fun emitTerminalBell(sessionKey: String) {
    sendEvent("onTerminalBell", mapOf("sessionKey" to sessionKey))
  }

  internal fun emitFontSizeChange(sessionKey: String, fontSizeDp: Int) {
    sendEvent("onFontSizeChange", mapOf("sessionKey" to sessionKey, "fontSize" to fontSizeDp))
  }

  internal fun emitKeyModifiersConsumed(sessionKey: String) {
    sendEvent("onKeyModifiersConsumed", mapOf("sessionKey" to sessionKey))
  }

  internal fun emitTerminalGridChange(sessionKey: String, cols: Int, rows: Int) {
    sendEvent("onTerminalGridChange", mapOf("sessionKey" to sessionKey, "cols" to cols, "rows" to rows))
  }

  // endregion

  companion object {
    private const val TAILSCALE_ANDROID_PACKAGE = "com.tailscale.ipn"
    /** Shared default terminal font size baseline (dp). */
    const val DEFAULT_FONT_SIZE_DP = 13
    const val MIN_FONT_SIZE_DP = 4
    const val MAX_FONT_SIZE_DP = 32

    private const val NOTIFICATION_PERMISSION_REQUEST_CODE = 7031
    private const val DEFAULT_TERM_TYPE = "xterm-256color"
    private const val MIN_TRANSCRIPT_ROWS = 500
    private const val MAX_TRANSCRIPT_ROWS = 20_000
    private const val TRANSCRIPT_ROWS_STEP = 500
    /** Unified cross-platform scrollback default (matches iOS and the JS settings screen). */
    private const val DEFAULT_TRANSCRIPT_ROWS = 2_000

    private const val BELL_TONE_VOLUME = 80
    private const val BELL_TONE_DURATION_MS = 150
    private const val INITIAL_COLUMNS = 80
    private const val INITIAL_ROWS = 24
    private const val INITIAL_CELL_WIDTH_PX = 12
    private const val INITIAL_CELL_HEIGHT_PX = 24
    private const val ANSI_COLOR_COUNT = 16
    private val HEX_COLOR = Regex("#[0-9a-fA-F]{6}")
  }
}
