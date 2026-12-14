package dev.rnyomi.nativeext

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * DL-02 / LIB-09: a dataSync foreground service. While it runs, the process
 * keeps a partial wake lock and a headless JS task ("RnyomiWork"), so JS timers
 * and network work continue with the app in the background and the screen off.
 * The JS side resolves the task when the download queue and the library
 * refresh are both idle, and the service then stops itself.
 */
class WorkService : HeadlessJsTaskService() {
  private var taskStarted = false

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_BUTTON -> {
        intent.getStringExtra(EXTRA_ACTION_ID)?.let { Bridge.emit("onWorkAction", mapOf("id" to it)) }
        return START_NOT_STICKY
      }
      ACTION_STOP -> {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
        return START_NOT_STICKY
      }
    }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
    ServiceCompat.startForeground(this, NOTIFICATION_ID, build(this), type)
    if (taskStarted) return START_NOT_STICKY
    taskStarted = true
    return super.onStartCommand(intent, flags, startId)
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig(TASK_KEY, Arguments.createMap(), 0, true)

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    taskStarted = false
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onHeadlessJsTaskFinish(taskId)
  }

  /** Android 15+: dataSync services get a daily time budget; stop cleanly when it runs out. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    Bridge.emit("onWorkAction", mapOf("id" to "timeout"))
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  override fun onCreate() {
    super.onCreate()
    running = true
  }

  data class Action(val id: String, val label: String)

  data class State(
    val title: String = "",
    val text: String = "",
    val progress: Int = 0,
    val max: Int = 0,
    val indeterminate: Boolean = true,
    val actions: List<Action> = emptyList(),
  )

  companion object {
    const val TASK_KEY = "RnyomiWork"
    private const val CHANNEL_ID = "rnyomi.work"
    private const val NOTIFICATION_ID = 4711
    private const val ACTION_BUTTON = "dev.rnyomi.nativeext.BUTTON"
    private const val ACTION_STOP = "dev.rnyomi.nativeext.STOP"
    private const val EXTRA_ACTION_ID = "id"

    @Volatile
    var state = State()

    @Volatile
    var running = false
      private set

    var channelName = "Downloads and updates"

    fun start(context: Context, s: State) {
      state = s
      val intent = Intent(context, WorkService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
    }

    fun update(context: Context, s: State) {
      state = s
      if (!running) return
      try {
        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, build(context))
      } catch (_: SecurityException) {
        // POST_NOTIFICATIONS denied: the service keeps running without visible updates.
      }
    }

    fun stop(context: Context) {
      if (!running) return
      try {
        context.startService(Intent(context, WorkService::class.java).setAction(ACTION_STOP))
      } catch (_: IllegalStateException) {
        // Background start refused: the service stops itself when the JS task finishes.
      }
    }

    private fun build(context: Context): Notification {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
          nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, channelName, NotificationManager.IMPORTANCE_LOW))
        }
      }
      val s = state
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val content = launch?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      }
      val b = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(s.title)
        .setContentText(s.text)
        .setOnlyAlertOnce(true)
        .setOngoing(true)
        .setSilent(true)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setProgress(s.max, s.progress, s.indeterminate)
      if (content != null) b.setContentIntent(content)
      s.actions.forEachIndexed { i, a ->
        val pi = PendingIntent.getService(
          context,
          100 + i,
          Intent(context, WorkService::class.java).setAction(ACTION_BUTTON).putExtra(EXTRA_ACTION_ID, a.id),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        b.addAction(0, a.label, pi)
      }
      return b.build()
    }
  }
}
