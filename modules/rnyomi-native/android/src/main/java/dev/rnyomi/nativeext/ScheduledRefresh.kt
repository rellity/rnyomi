package dev.rnyomi.nativeext

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * LIB-11: the scheduled library refresh. A periodic JobScheduler job (kept across
 * reboots) runs the "RnyomiScheduledRefresh" headless JS task, which refreshes
 * the library and posts a notification about new chapters. The system decides the
 * exact time within each period, and the job only runs while its network, charging
 * and battery conditions hold. A job gets about 10 minutes; a refresh it cuts
 * short simply continues next time.
 */
internal object ScheduledRefresh {
  const val JOB_ID = 4713
  const val TASK_KEY = "RnyomiScheduledRefresh"
  private const val CHANNEL_ID = "rnyomi.updates"
  private const val NOTIFY_ID = 4714

  /** Schedules (or with hours <= 0, cancels) the periodic refresh. Returns whether it is in place. */
  fun schedule(context: Context, hours: Int, wifiOnly: Boolean, charging: Boolean): Boolean {
    val scheduler = context.getSystemService(JobScheduler::class.java) ?: return false
    if (hours <= 0) {
      scheduler.cancel(JOB_ID)
      return true
    }
    val extras = PersistableBundle().apply {
      putInt("hours", hours)
      putBoolean("wifiOnly", wifiOnly)
      putBoolean("charging", charging)
    }
    // Scheduling again restarts the period, so leave an identical job alone.
    val pending = scheduler.getPendingJob(JOB_ID)
    if (pending != null && sameSettings(pending.extras, extras)) return true
    val period = hours * 3_600_000L
    val info = JobInfo.Builder(JOB_ID, ComponentName(context, ScheduledRefreshJob::class.java))
      .setPeriodic(period, maxOf(JobInfo.getMinFlexMillis(), period / 4))
      .setRequiredNetworkType(if (wifiOnly) JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY)
      .setRequiresCharging(charging)
      .setRequiresBatteryNotLow(true)
      .setPersisted(true)
      .setExtras(extras)
      .build()
    return try {
      scheduler.schedule(info) == JobScheduler.RESULT_SUCCESS
    } catch (_: Exception) {
      false
    }
  }

  private fun sameSettings(a: PersistableBundle, b: PersistableBundle) =
    a.getInt("hours") == b.getInt("hours") &&
      a.getBoolean("wifiOnly") == b.getBoolean("wifiOnly") &&
      a.getBoolean("charging") == b.getBoolean("charging")

  /** The "new chapters" notification; tapping it opens the app. */
  fun notify(context: Context, title: String, text: String, channelName: String) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = context.getSystemService(NotificationManager::class.java)
      val existing = nm.getNotificationChannel(CHANNEL_ID)
      if (existing == null) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL_ID, channelName, NotificationManager.IMPORTANCE_DEFAULT))
      } else if (existing.name != channelName) {
        existing.name = channelName
        nm.createNotificationChannel(existing)
      }
    }
    val b = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setAutoCancel(true)
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      b.setContentIntent(PendingIntent.getActivity(context, 1, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    }
    try {
      NotificationManagerCompat.from(context).notify(NOTIFY_ID, b.build())
    } catch (_: SecurityException) {
      // POST_NOTIFICATIONS denied: the new chapters still show in the app.
    }
  }
}

/** Runs one scheduled refresh as a headless JS task (LIB-11). */
class ScheduledRefreshJob : JobService() {
  private var runner: HeadlessRunner? = null

  override fun onStartJob(params: JobParameters): Boolean {
    runner = HeadlessRunner(application, ScheduledRefresh.TASK_KEY) {
      runner = null
      jobFinished(params, false)
    }.also { it.start() }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    runner?.dispose()
    runner = null
    // Periodic: the next period runs anyway.
    return false
  }
}
