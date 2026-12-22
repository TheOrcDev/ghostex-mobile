package expo.modules.ghostexnative

import android.app.Activity
import android.content.Context
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.WindowManager
import java.util.concurrent.Executor
import java.util.function.Consumer

/**
 * Watches Android screen recording and screen mirroring and notifies [onChange] whenever capture
 * starts or stops.
 *
 * - On Android 15+ (API 35+), registers `WindowManager.addScreenRecordingCallback` via reflection
 *   so the module compiles against any SDK level while using the system's authoritative screen
 *   recording callback at runtime.
 * - On all Android versions, watches [DisplayManager.DisplayListener] for active presentation /
 *   virtual mirroring displays (Cast, Miracast, HDMI mirroring, MediaProjection screen capture).
 *
 * CDXC:ScreenshotMode SEE-ALSO: src/settingsSync/broadcastMode.ts,
 * modules/ghostex-native/ios/GhostexScreenCaptureObserver.swift.
 */
internal class GhostexScreenCaptureObserver(
  context: Context,
  private val activityProvider: () -> Activity?,
  private val onChange: (Boolean) -> Unit,
) {
  private val appContext = context.applicationContext
  private val displayManager = appContext.getSystemService(DisplayManager::class.java)
  private val mainHandler = Handler(Looper.getMainLooper())
  private val mainExecutor = Executor { runnable -> mainHandler.post(runnable) }

  @Volatile
  private var recordingCallbackActive = false

  private var recordingCallbackWindowManager: WindowManager? = null
  private var recordingCallbackConsumer: Consumer<Int>? = null
  private var lastReported: Boolean? = null

  private val displayListener = object : DisplayManager.DisplayListener {
    override fun onDisplayAdded(displayId: Int) = evaluate()
    override fun onDisplayRemoved(displayId: Int) = evaluate()
    override fun onDisplayChanged(displayId: Int) = evaluate()
  }

  init {
    displayManager?.registerDisplayListener(displayListener, mainHandler)
    registerAndroid15ScreenRecordingCallback()
    lastReported = isCapturedNow()
  }

  fun isCapturedNow(): Boolean {
    if (recordingCallbackActive) return true
    val displays = displayManager?.displays ?: return false
    for (display in displays) {
      if (isMirroringOrCaptureDisplay(display)) return true
    }
    return false
  }

  fun close() {
    displayManager?.unregisterDisplayListener(displayListener)
    unregisterAndroid15ScreenRecordingCallback()
  }

  /**
   * Reads the recording state afresh (registering the callback again returns it) and reports a change. Called when
   * Ghostex asks, which it does each time it comes back to the screen, so a recording that ended while Ghostex was
   * off screen turns Broadcast mode off then.
   */
  fun refresh() {
    if (recordingCallbackConsumer != null) {
      unregisterAndroid15ScreenRecordingCallback()
      registerAndroid15ScreenRecordingCallback()
    }
    evaluate()
  }

  /** Whether Ghostex's window is the one in front, so a recording that leaves it out has stopped. */
  private fun ghostexHasScreen(): Boolean = activityProvider()?.hasWindowFocus() == true

  private fun evaluate() {
    val captured = isCapturedNow()
    if (lastReported == captured) return
    lastReported = captured
    onChange(captured)
  }

  private fun registerAndroid15ScreenRecordingCallback() {
    if (Build.VERSION.SDK_INT < 35) return
    val wm = activityProvider()?.windowManager
      ?: appContext.getSystemService(WindowManager::class.java)
      ?: return
    try {
      val method = WindowManager::class.java.getMethod(
        "addScreenRecordingCallback",
        Executor::class.java,
        Consumer::class.java,
      )
      /*
       * CDXC:ScreenshotMode 2026-12-19 WHY: NOT_VISIBLE says only that Ghostex is not in the recording, and leaving
       * Ghostex says so too while the recording goes on: it used to turn Broadcast mode off then (CodeRabbit review).
       * It counts as stopped only while Ghostex has the screen; otherwise the last state stays until `refresh`.
       */
      val consumer = Consumer<Int> { state ->
        // WindowManager.SCREEN_RECORDING_STATE_VISIBLE == 1
        if (state == 1) {
          recordingCallbackActive = true
        } else if (ghostexHasScreen()) {
          recordingCallbackActive = false
        }
        evaluate()
      }
      val initial = method.invoke(wm, mainExecutor, consumer)
      if (initial is Int) {
        recordingCallbackActive = initial == 1
      }
      recordingCallbackWindowManager = wm
      recordingCallbackConsumer = consumer
    } catch (_: Throwable) {
      // Fall back to DisplayManager detection on devices without the API or permission.
    }
  }

  private fun unregisterAndroid15ScreenRecordingCallback() {
    val wm = recordingCallbackWindowManager ?: return
    val consumer = recordingCallbackConsumer ?: return
    recordingCallbackWindowManager = null
    recordingCallbackConsumer = null
    try {
      val method = WindowManager::class.java.getMethod(
        "removeScreenRecordingCallback",
        Consumer::class.java,
      )
      method.invoke(wm, consumer)
    } catch (_: Throwable) {
      // Best-effort cleanup on teardown.
    }
  }

  companion object {
    /**
     * Identifies an active external presentation or non-private virtual mirroring/capture display
     * while ignoring the default screen and built-in private foldable secondary displays.
     */
    internal fun isMirroringOrCaptureDisplay(display: Display?): Boolean {
      if (display == null) return false
      if (display.displayId == Display.DEFAULT_DISPLAY) return false
      if (!display.isValid) return false
      val state = display.state
      if (state == Display.STATE_OFF || state == Display.STATE_UNKNOWN) return false
      val flags = display.flags
      if ((flags and Display.FLAG_PRESENTATION) != 0) return true
      val isPrivate = (flags and Display.FLAG_PRIVATE) != 0
      if (!isPrivate) return true
      // MediaProjection / system screen recorders sometimes create a private virtual display
      // whose name identifies capture (e.g. "ScreenRecord", "MediaProjection", "scrcpy").
      val name = display.name?.lowercase() ?: ""
      return name.contains("screenrecord") ||
        name.contains("screen_record") ||
        name.contains("mediaprojection") ||
        name.contains("scrcpy") ||
        name.contains("mirror") ||
        name.contains("cast")
    }
  }
}
