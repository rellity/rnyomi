package dev.rnyomi.nativeext

import android.content.Context
import android.os.Build
import android.os.Process
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * On-device logs for Settings → Logs (SET-04):
 * - crash.txt: the stack trace of the last uncaught exception, written before the process dies;
 * - app.log: errors and warnings from JS and native code (rotated at 256 KB);
 * - the system log (logcat) lines of rnyomi's own processes, which Android lets an app read.
 */
object Logs {
  private const val MAX_APP_LOG = 256 * 1024L
  private const val LOGCAT_LINES = "4000"
  @Volatile private var dir: File? = null
  private val stamp get() = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(Date())

  fun install(context: Context) {
    if (dir != null) return
    dir = File(context.applicationContext.filesDir, "logs").apply { mkdirs() }
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        val text = buildString {
          append("rnyomi crashed at ").append(stamp).append('\n')
          append("Thread: ").append(thread.name).append('\n')
          append("Device: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
            .append(", Android ").append(Build.VERSION.RELEASE).append(" (SDK ").append(Build.VERSION.SDK_INT).append(")\n\n")
          append(trace(error))
        }
        File(dir, "crash.txt").writeText(text)
        append("FATAL", text)
      } catch (_: Throwable) {
        // Never get in the way of the crash itself.
      }
      previous?.uncaughtException(thread, error)
    }
  }

  fun trace(error: Throwable): String = StringWriter().also { error.printStackTrace(PrintWriter(it)) }.toString()

  @Synchronized
  fun append(level: String, message: String) {
    val d = dir ?: return
    try {
      val f = File(d, "app.log")
      if (f.length() > MAX_APP_LOG) f.renameTo(File(d, "app.log.1"))
      f.appendText("$stamp $level ${message.trimEnd()}\n")
    } catch (_: Throwable) {
    }
  }

  fun read(): Map<String, String> {
    val d = dir
    val crash = d?.let { File(it, "crash.txt") }?.takeIf { it.exists() }?.readText().orEmpty()
    val app = d?.let { listOf(File(it, "app.log.1"), File(it, "app.log")) }.orEmpty()
      .filter { it.exists() }.joinToString("") { it.readText() }
    return mapOf("crash" to crash, "app" to app, "system" to logcat())
  }

  private fun logcat(): String = try {
    // Without a --pid filter Android still returns only this app's own lines, including
    // those of an earlier process that crashed.
    val p = ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", LOGCAT_LINES).redirectErrorStream(true).start()
    val out = p.inputStream.bufferedReader().readText()
    p.waitFor(5, TimeUnit.SECONDS)
    out
  } catch (e: Throwable) {
    "Couldn't read the system log: ${e.message}"
  }

  fun clear() {
    dir?.listFiles()?.forEach { it.delete() }
    try {
      ProcessBuilder("logcat", "-c").start().waitFor(5, TimeUnit.SECONDS)
    } catch (_: Throwable) {
    }
  }

  fun pid() = Process.myPid()
}
