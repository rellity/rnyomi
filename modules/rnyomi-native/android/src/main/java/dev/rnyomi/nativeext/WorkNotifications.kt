package dev.rnyomi.nativeext

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Notification content shared by the work job, the work service and the paused notice. */
internal object WorkNotifications {
  const val CHANNEL_ID = "rnyomi.work"
  const val PROGRESS_ID = 4711
  private const val NOTICE_ID = 4712

  data class Action(val id: String, val label: String)

  data class State(
    val title: String = "",
    val text: String = "",
    val progress: Int = 0,
    val max: Int = 0,
    val indeterminate: Boolean = true,
    val actions: List<Action> = emptyList(),
  )

  @Volatile
  var channelName = "Downloads and updates"

  /** The ongoing progress notification for the job or service. */
  fun progress(context: Context, s: State): Notification =
    builder(context, s)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setOngoing(true)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setProgress(s.max, s.progress, s.indeterminate)
      .build()

  /** Replaces the progress notification in place (no-op if notifications are denied). */
  fun updateProgress(context: Context, s: State) {
    post(context, PROGRESS_ID, progress(context, s))
  }

  /**
   * A dismissible notice shown when work stopped without finishing (for example
   * after Android's daily background limit). Tapping it opens the app, which
   * resumes the work. A null state removes it.
   */
  fun notice(context: Context, s: State?) {
    if (s == null) {
      NotificationManagerCompat.from(context).cancel(NOTICE_ID)
      return
    }
    post(context, NOTICE_ID, builder(context, s).setSmallIcon(android.R.drawable.stat_sys_warning).setAutoCancel(true).build())
  }

  private fun post(context: Context, id: Int, n: Notification) {
    try {
      NotificationManagerCompat.from(context).notify(id, n)
    } catch (_: SecurityException) {
      // POST_NOTIFICATIONS denied: work continues without visible updates.
    }
  }

  private fun builder(context: Context, s: State): NotificationCompat.Builder {
    ensureChannel(context)
    val b = NotificationCompat.Builder(context, CHANNEL_ID)
      .setContentTitle(s.title)
      .setContentText(s.text)
      .setOnlyAlertOnce(true)
      .setSilent(true)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      b.setContentIntent(PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    }
    s.actions.forEachIndexed { i, a ->
      val pi = PendingIntent.getBroadcast(
        context,
        100 + i,
        Intent(context, WorkActionReceiver::class.java).setAction(WorkActionReceiver.ACTION).putExtra(WorkActionReceiver.EXTRA_ID, a.id),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      b.addAction(0, a.label, pi)
    }
    return b
  }

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(NotificationManager::class.java)
    if (nm.getNotificationChannel(CHANNEL_ID) == null) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, channelName, NotificationManager.IMPORTANCE_LOW))
    }
  }
}
