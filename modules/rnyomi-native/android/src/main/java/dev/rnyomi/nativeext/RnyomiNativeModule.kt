package dev.rnyomi.nativeext

import android.content.Context
import android.content.Intent
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RnyomiNativeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  private var consumedIntent: Intent? = null

  internal fun emit(name: String, body: Map<String, Any?>) {
    try {
      sendEvent(name, body)
    } catch (_: Throwable) {
      // JS not ready; events are best effort.
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RnyomiNative")

    Events("onWorkAction", "onVolumeKey", "onShare")

    OnCreate {
      Bridge.module = this@RnyomiNativeModule
      appContext.reactContext?.let { Logs.install(it) }
    }

    OnDestroy {
      if (Bridge.module === this@RnyomiNativeModule) Bridge.module = null
      Bridge.volumeKeysEnabled = false
    }

    // ---- background work (DL-02, LIB-09) ----
    Function("startWork") { state: Map<String, Any?> ->
      try {
        Work.start(context, toState(state))
        true
      } catch (_: Exception) {
        // e.g. ForegroundServiceStartNotAllowedException when started from the background.
        false
      }
    }
    Function("updateWork") { state: Map<String, Any?> -> Work.update(context, toState(state)) }
    Function("noticeWork") { state: Map<String, Any?>? -> WorkNotifications.notice(context, state?.let { toState(it) }) }
    Function("stopWork") { Work.stop(context) }

    // ---- scheduled library refresh (LIB-11) ----
    Function("scheduleLibraryRefresh") { hours: Int, wifiOnly: Boolean, charging: Boolean ->
      ScheduledRefresh.schedule(context, hours, wifiOnly, charging)
    }
    Function("notifyLibraryUpdates") { title: String, text: String, channelName: String ->
      ScheduledRefresh.notify(context, title, text, channelName)
    }
    Function("isWorkRunning") { Work.running }
    Function("setWorkChannelName") { name: String -> WorkNotifications.channelName = name }

    // ---- logs (SET-04) ----
    Function("appendLog") { level: String, message: String -> Logs.append(level, message) }
    AsyncFunction("readLogs") { Logs.read() }
    AsyncFunction("clearLogs") { Logs.clear() }

    // ---- reader ----
    Function("setVolumeKeysEnabled") { enabled: Boolean -> Bridge.volumeKeysEnabled = enabled }
    // RDR fullscreen: hide the status and navigation bars (a swipe from the edge shows them for a moment).
    AsyncFunction("setSystemBarsHidden") { hidden: Boolean ->
      val window = appContext.currentActivity?.window ?: return@AsyncFunction false
      val controller = WindowCompat.getInsetsController(window, window.decorView)
      if (hidden) {
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
      } else {
        controller.show(WindowInsetsCompat.Type.systemBars())
      }
      true
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("analyzeImage") { uri: String -> Images.analyze(uri) }
    AsyncFunction("sliceImage") { uri: String, outDir: String, maxSide: Int -> Images.slice(uri, outDir, maxSide) }
    AsyncFunction("descrambleImage") { uri: String, outUri: String, cols: Int, rows: Int, order: List<Int> ->
      Images.descramble(uri, outUri, cols, rows, order)
    }

    // ---- share / VIEW intents (ARC-06) ----
    Function("getInitialShare") {
      val intent = appContext.currentActivity?.intent
      if (intent == null || intent === consumedIntent) return@Function null
      consumedIntent = intent
      linkFrom(intent)
    }
    OnNewIntent { intent -> linkFrom(intent)?.let { emit("onShare", mapOf("url" to it)) } }
  }

  private fun toState(m: Map<String, Any?>): WorkNotifications.State {
    fun num(k: String) = (m[k] as? Number)?.toInt() ?: 0
    @Suppress("UNCHECKED_CAST")
    val actions = (m["actions"] as? List<Map<String, Any?>>).orEmpty().mapNotNull { a ->
      val id = a["id"] as? String ?: return@mapNotNull null
      WorkNotifications.Action(id, a["label"] as? String ?: id)
    }
    return WorkNotifications.State(
      title = m["title"] as? String ?: "",
      text = m["text"] as? String ?: "",
      progress = num("progress"),
      max = num("max"),
      indeterminate = m["indeterminate"] as? Boolean ?: (num("max") == 0),
      actions = actions,
    )
  }

  companion object {
    private val URL = Regex("""https?://[^\s"'<>]+""")

    /** The first http(s) link of a SEND text or a VIEW intent. */
    internal fun linkFrom(intent: Intent): String? = when (intent.action) {
      Intent.ACTION_SEND -> intent.getStringExtra(Intent.EXTRA_TEXT)?.let { URL.find(it)?.value }
      Intent.ACTION_VIEW -> intent.data?.takeIf { it.scheme == "http" || it.scheme == "https" }?.toString()
      else -> null
    }
  }
}
