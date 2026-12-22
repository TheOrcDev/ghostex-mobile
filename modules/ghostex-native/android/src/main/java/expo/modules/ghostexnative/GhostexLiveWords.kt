package expo.modules.ghostexnative

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import androidx.annotation.RequiresApi
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * The words on screen while Dictate records, from Android's own recognizer, for a recording the
 * computer turns into the final text: [GhostexVoiceRecorder] hands every chunk it captured to
 * [hear], and the recognizer reads them from a pipe (`EXTRA_AUDIO_SOURCE`, Android 13 and newer).
 * A recognizer that is missing, slow or failing only ends the words, never the recording: [hear]
 * takes no lock and never waits.
 *
 * CDXC:Dictate 2026-12-22 DECISION: User (Q2257 "both", then Q2269 "Build it for the next phone app", told that it needs a new app build): the phone shows live words and the computer writes the final text, with any engine on the computer. Dictate on this phone (`src/voice/phoneDictation.ts`) stays the separate choice where the phone writes the text too.
 * CDXC:Dictate 2026-12-22 WHY: The recognizer never opens the microphone itself: Android gives one of two apps that capture at the same time silence, and that could be the recording. Only the recognizer that works on the phone is used, so a recording meant for the user's computer is not also sent to the phone maker's speech service.
 */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class GhostexLiveWords(
  private val context: Context,
  /** The phone's language ("en-US"), and then the one of the recognizer's that fits it. */
  private var language: String,
  /** The words so far, each time they change. */
  private val onWords: (String) -> Unit,
  /** No more words come although the recording goes on; the sentence is for the Logs sheet. */
  private val onEnded: (String) -> Unit,
) {
  /** One listening of the recognizer, with the pipe it reads: written on one thread, closed on another. */
  private class Session(val source: ParcelFileDescriptor, private val sink: ParcelFileDescriptor) {
    val startedAt = SystemClock.elapsedRealtime()
    var recognizer: SpeechRecognizer? = null
    private var closed = false

    /** How much of [bytes] the pipe took; 0 while it is full or its reader is gone. */
    @Synchronized
    fun write(bytes: ByteArray, offset: Int): Int {
      if (closed) return 0
      return try {
        Os.write(sink.fileDescriptor, bytes, offset, bytes.size - offset)
      } catch (_: ErrnoException) {
        0
      }
    }

    @Synchronized
    fun close() {
      closed = true
      sink.close()
      source.close()
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private val audio = LinkedBlockingQueue<ByteArray>(QUEUE_CHUNKS)
  @Volatile private var running = true
  @Volatile private var session: Session? = null

  // Main thread only.
  private val finished = ArrayList<String>()
  private var unfinished = ""
  private var reported = ""
  private var failedSessions = 0

  fun start() {
    GhostexLiveWordsLanguage.find(context, language, download = false) { found ->
      // A recognizer that doesn't say what it has is simply tried.
      if (found == null || found.state == GhostexLiveWordsLanguage.State.INSTALLED) {
        language = found?.language ?: language
        open()
      } else end("this phone's recognizer has ${found.language} as ${found.state.word}")
    }
    Thread({ write() }, "GhostexLiveWords").apply {
      isDaemon = true
      start()
    }
  }

  /** Captured audio (24 kHz mono PCM16). Never blocks the microphone's thread. */
  fun hear(chunk: ByteArray) {
    if (!running || audio.offer(chunk)) return
    main.post { end("the recognizer did not keep up") }
  }

  /** The recording is over: the recognizer goes, and nothing more is reported. */
  fun stop() {
    running = false
    main.post { close() }
  }

  private fun open() {
    if (!running) return
    try {
      val pipe = ParcelFileDescriptor.createPipe()
      // A recognizer that stops reading must not hold the writer thread forever.
      Os.fcntlInt(pipe[1].fileDescriptor, OsConstants.F_SETFL, OsConstants.O_NONBLOCK)
      val opened = Session(pipe[0], pipe[1])
      session = opened
      opened.recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context).apply {
        setRecognitionListener(Listener(opened))
        startListening(request(opened.source))
      }
    } catch (error: Exception) {
      end(error.message ?: "the recognizer did not start")
    }
  }

  private fun request(source: ParcelFileDescriptor): Intent =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, source)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RECOGNIZER_RATE)
      // Until the audio ends, over every pause.
      putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
    }

  private fun close() {
    val closing = session ?: return
    session = null
    try {
      closing.recognizer?.destroy()
    } catch (error: Exception) {
      Log.w(TAG, "closing the recognizer failed: ${error.message}")
    }
    closing.close()
  }

  private fun end(reason: String) {
    if (!running) return
    running = false
    close()
    onEnded(reason)
  }

  /**
   * The recognizer took a pause as the end, or its service went away: it listens again, unless
   * that keeps happening ([stalled], or ending at once) without a word in between.
   */
  private fun again(reason: String, stalled: Boolean = false) {
    val opened = session ?: return
    val short = SystemClock.elapsedRealtime() - opened.startedAt < SHORT_SESSION_MS
    failedSessions = if (short || stalled) failedSessions + 1 else 0
    if (failedSessions >= MAX_FAILED_SESSIONS) {
      end(reason)
      return
    }
    close()
    main.postDelayed({ open() }, if (short) RETRY_MS else 0L)
  }

  private fun keep(text: String) {
    val words = text.trim().ifEmpty { unfinished }
    unfinished = ""
    if (words.isNotEmpty()) finished.add(words)
  }

  private fun report() {
    val words = (finished + unfinished).filter { it.isNotEmpty() }.joinToString(" ")
    if (words.isEmpty() || words == reported) return
    reported = words
    failedSessions = 0
    onWords(words)
  }

  private fun textOf(results: Bundle?): String =
    results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()

  private inner class Listener(private val own: Session) : RecognitionListener {
    private fun current(): Boolean = running && session === own

    override fun onPartialResults(partialResults: Bundle?) {
      val words = textOf(partialResults).trim()
      if (!current() || words.isEmpty()) return
      unfinished = words
      report()
    }

    override fun onSegmentResults(segmentResults: Bundle) {
      if (!current()) return
      keep(textOf(segmentResults))
      report()
    }

    override fun onResults(results: Bundle?) {
      if (!current()) return
      keep(textOf(results))
      report()
      again("the recognizer keeps ending")
    }

    override fun onEndOfSegmentedSession() {
      if (!current()) return
      keep("")
      again("the recognizer keeps ending")
    }

    override fun onError(error: Int) {
      if (!current()) return
      keep("")
      when (error) {
        SpeechRecognizer.ERROR_NO_MATCH,
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT,
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
        SpeechRecognizer.ERROR_SERVER_DISCONNECTED ->
          again("recognizer error $error")
        else -> end("recognizer error $error")
      }
    }

    override fun onReadyForSpeech(params: Bundle?) = Unit
    override fun onBeginningOfSpeech() = Unit
    override fun onRmsChanged(rmsdB: Float) = Unit
    override fun onBufferReceived(buffer: ByteArray?) = Unit
    override fun onEndOfSpeech() = Unit
    override fun onEvent(eventType: Int, params: Bundle?) = Unit
  }

  /**
   * The writer thread: audio from the queue into the pipe of whichever session listens now. Android
   * says nothing when the recognizer's service dies or hangs; the pipe that stays full is the only sign.
   */
  private fun write() {
    var writing: Session? = null
    var takenAt = 0L
    while (running) {
      val chunk = audio.poll(POLL_MS, TimeUnit.MILLISECONDS) ?: continue
      val bytes = resample(chunk)
      var offset = 0
      while (running && offset < bytes.size) {
        val now = session
        if (now !== writing) {
          writing = now
          takenAt = SystemClock.elapsedRealtime()
          // A new session reads whole samples from its first byte on.
          offset = 0
        }
        val written = now?.write(bytes, offset) ?: 0
        if (written > 0) {
          offset += written
          takenAt = SystemClock.elapsedRealtime()
          continue
        }
        if (now != null && SystemClock.elapsedRealtime() - takenAt > STALLED_MS) {
          takenAt = SystemClock.elapsedRealtime()
          main.post {
            if (!running || session !== now) return@post
            keep("")
            again("the recognizer stopped taking the recording", stalled = true)
          }
        }
        Thread.sleep(WAIT_MS)
      }
    }
  }

  companion object {
    private const val TAG = "GhostexLiveWords"
    /** The rate every recognizer takes. */
    private const val RECOGNIZER_RATE = 16_000
    /** A minute of 40 ms chunks waiting for a recognizer that is still starting. */
    private const val QUEUE_CHUNKS = 1_500
    private const val POLL_MS = 200L
    private const val WAIT_MS = 20L
    /** The pipe holds two seconds of audio, so a recognizer this late takes none. */
    private const val STALLED_MS = 3_000L
    private const val SHORT_SESSION_MS = 1_000L
    private const val RETRY_MS = 300L
    private const val MAX_FAILED_SESSIONS = 3

    fun available(context: Context): Boolean = SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

    /** 24 kHz to 16 kHz: two samples for every three. A chunk (40 ms, 960 samples) is whole threes. */
    fun resample(chunk: ByteArray): ByteArray {
      val threes = chunk.size / 6
      val out = ByteArray(threes * 4)
      for (index in 0 until threes) {
        val at = index * 6
        val first = sample(chunk, at)
        val between = (sample(chunk, at + 2) + sample(chunk, at + 4)) / 2
        put(out, index * 4, first)
        put(out, index * 4 + 2, between)
      }
      return out
    }

    private fun sample(bytes: ByteArray, at: Int): Int = (bytes[at].toInt() and 0xFF) or (bytes[at + 1].toInt() shl 8)

    private fun put(bytes: ByteArray, at: Int, value: Int) {
      bytes[at] = value.toByte()
      bytes[at + 1] = (value shr 8).toByte()
    }
  }
}
