package expo.modules.ghostexnative

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.annotation.RequiresApi

/**
 * Which of the languages the phone's own recognizer has fits the phone's ("en-AE" takes an English
 * it has), and whether its download is on the phone: for the words on screen while Dictate records
 * ([GhostexLiveWords]) and for Settings › Voice, which offers the download.
 *
 * CDXC:Dictate 2026-12-22 WHY: Android asks for the download with a full-screen page of its own, so it only comes from a tap in Settings, never while the user dictates. Only a recognizer that already answered something can ask (Android 15 drops the request of one that is not connected yet), so the one that answered the support check asks.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal object GhostexLiveWordsLanguage {
  enum class State(val word: String) { INSTALLED("installed"), PENDING("pending"), MISSING("missing"), UNSUPPORTED("unsupported") }

  class Found(val language: String, val state: State)

  private const val TAG = "GhostexLiveWords"
  private const val ANSWER_MS = 5_000L
  /** The recognizer that asked for a download stays this long, so that its page can open. */
  private const val ASKED_MS = 60_000L
  /** Closing it at once can take the service away from the listening that starts on its answer. */
  private const val ANSWERED_MS = 3_000L

  private val main = Handler(Looper.getMainLooper())

  /** Answers once, on the main thread; null when the recognizer did not say. [download]: ask for a missing language. */
  fun find(context: Context, language: String, download: Boolean, answer: (Found?) -> Unit) {
    main.post {
      val recognizer = try {
        SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
      } catch (error: Exception) {
        Log.w(TAG, "no recognizer to ask for its languages: ${error.message}")
        answer(null)
        return@post
      }
      var answered = false
      fun finish(found: Found?) {
        if (answered) return
        answered = true
        val asks = download && found?.state == State.MISSING
        if (asks) recognizer.triggerModelDownload(request(found?.language))
        main.postDelayed({ recognizer.destroy() }, if (asks) ASKED_MS else ANSWERED_MS)
        answer(found)
      }
      recognizer.checkRecognitionSupport(
        request(language),
        { task -> main.post(task) },
        object : RecognitionSupportCallback {
          override fun onSupportResult(support: RecognitionSupport) = finish(pick(language, support))

          override fun onError(error: Int) {
            Log.w(TAG, "the recognizer did not say its languages: error $error")
            finish(null)
          }
        },
      )
      main.postDelayed({ finish(null) }, ANSWER_MS)
    }
  }

  private fun request(language: String?): Intent =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)

  private fun pick(language: String, support: RecognitionSupport): Found {
    val lists = listOf(
      support.installedOnDeviceLanguages to State.INSTALLED,
      support.pendingOnDeviceLanguages to State.PENDING,
      support.supportedOnDeviceLanguages to State.MISSING,
    )
    val fits = listOf<(String) -> Boolean>(
      { it.equals(language, ignoreCase = true) },
      { primary(it) == primary(language) },
    )
    // An English that is on the phone comes before the exact one that is not.
    for ((languages, state) in lists) {
      for (fit in fits) languages.firstOrNull(fit)?.let { return Found(it, state) }
    }
    return Found(language, State.UNSUPPORTED)
  }

  private fun primary(language: String): String = language.split('-', '_').first().lowercase()
}
