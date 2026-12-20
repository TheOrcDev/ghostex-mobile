package expo.modules.ghostexnative

import android.app.Activity
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.widget.ScrollView
import android.widget.TextView
import expo.modules.kotlin.AppContext

var menus = 0

class DragTest : Activity() {
  private var failures = 0
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    runCase(0)
  }

  private fun runCase(index: Int) {
    if (index == 12) {
      Log.i("DragTest", "failures=$failures")
      return
    }
    val area = listOf("words", "beside", "padding")[index / 4]
    val gesture = listOf("hold", "jitter", "slow", "scroll")[index % 4]
    val scroll = ScrollView(this)
    val message = GhostexSelectionMenuView(this, AppContext(this))
    val text = TextView(this).apply {
      setTextIsSelectable(true)
      textSize = 24f
      text = "Hello world"
      setPadding(0, 200, 0, 0)
    }
    message.addView(text)
    scroll.addView(android.widget.FrameLayout(this).apply { addView(message, -1, 6000) })
    setContentView(scroll)
    scroll.postDelayed({
      text.measure(View.MeasureSpec.makeMeasureSpec(scroll.width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(500, View.MeasureSpec.EXACTLY))
      text.layout(0, 0, scroll.width, 500)
      val slop = ViewConfiguration.get(this).scaledTouchSlop
      val delay = ViewConfiguration.getLongPressTimeout().toLong()
      val y = if (area == "padding") 650f else 200f + text.lineHeight / 2f
      val x = if (area == "beside") scroll.width * 0.85f else text.textSize * 0.7f
      val start = SystemClock.uptimeMillis()
      fun send(action: Int, offset: Float) {
        val e = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, x, y - offset, 0)
        scroll.dispatchTouchEvent(e)
        e.recycle()
      }
      menus = 0
      send(MotionEvent.ACTION_DOWN, 0f)
      for (i in 1..14) scroll.postDelayed({
        val offset = when (gesture) {
          "slow" -> i * slop * 0.06f
          "scroll" -> i * slop * 0.3f
          "jitter" -> (if (i % 2 == 0) 1 else -1) * slop * 0.2f
          else -> 0f
        }
        if (offset != 0f) send(MotionEvent.ACTION_MOVE, offset)
      }, delay * i / 12)
      scroll.postDelayed({
        val selected = text.selectionEnd > text.selectionStart
        val hold = gesture == "hold" || gesture == "jitter"
        val pass = selected == (hold && area == "words") &&
          menus == (if (hold && area != "words") 1 else 0) &&
          (gesture != "scroll" || scroll.scrollY > 0)
        if (!pass) failures++
        Log.i("DragTest", "$area $gesture delay=$delay slop=$slop menus=$menus selected=$selected scroll=${scroll.scrollY} pass=$pass")
        send(MotionEvent.ACTION_CANCEL, 0f)
        runCase(index + 1)
      }, delay + 300)
    }, 150)
  }
}
