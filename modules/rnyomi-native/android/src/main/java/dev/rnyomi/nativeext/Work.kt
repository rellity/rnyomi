package dev.rnyomi.nativeext

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build

/**
 * Picks how background work is kept alive. On Android 14+ it is a
 * user-initiated data transfer job, which has no daily budget but can only be
 * scheduled while the app is visible. Otherwise, or if scheduling is refused,
 * it falls back to the dataSync foreground service.
 */
internal object Work {
  private const val JOB_ID = 4711

  @Volatile
  var state = WorkNotifications.State()

  enum class Kind { NONE, JOB, SERVICE }

  @Volatile
  var kind = Kind.NONE
    private set

  val running: Boolean
    get() = when (kind) {
      Kind.JOB -> WorkJobService.current != null || jobPending
      Kind.SERVICE -> WorkService.running
      Kind.NONE -> false
    }

  @Volatile
  private var jobPending = false

  /** Returns how the work is held. Throws if neither the job nor the service could start. */
  fun start(context: Context, s: WorkNotifications.State): Kind {
    state = s
    WorkNotifications.notice(context, null)
    if (scheduleJob(context)) {
      kind = Kind.JOB
      return kind
    }
    val intent = Intent(context, WorkService::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
    kind = Kind.SERVICE
    return kind
  }

  fun update(context: Context, s: WorkNotifications.State) {
    state = s
    val visible = when (kind) {
      Kind.JOB -> WorkJobService.current != null
      Kind.SERVICE -> WorkService.running
      Kind.NONE -> false
    }
    if (visible) WorkNotifications.updateProgress(context, s)
  }

  fun stop(context: Context) {
    when (kind) {
      Kind.JOB -> {
        jobPending = false
        val job = WorkJobService.current
        if (job != null) job.finish() else context.getSystemService(JobScheduler::class.java)?.cancel(JOB_ID)
      }
      Kind.SERVICE ->
        if (WorkService.running) {
          try {
            context.startService(Intent(context, WorkService::class.java).setAction(WorkService.ACTION_STOP))
          } catch (_: IllegalStateException) {
            // Background start refused: the service stops itself when the JS task finishes.
          }
        }
      Kind.NONE -> Unit
    }
    kind = Kind.NONE
  }

  private fun scheduleJob(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return false
    val scheduler = context.getSystemService(JobScheduler::class.java) ?: return false
    return try {
      if (!scheduler.canRunUserInitiatedJobs()) return false
      val info = JobInfo.Builder(JOB_ID, ComponentName(context, WorkJobService::class.java))
        .setUserInitiated(true)
        // A network constraint is required for user-initiated jobs. Wi-Fi-only is applied by the JS queue.
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .build()
      val ok = scheduler.schedule(info) == JobScheduler.RESULT_SUCCESS
      jobPending = ok
      ok
    } catch (_: Exception) {
      // Not visible to the user, or the system refused: use the service instead.
      false
    }
  }

  /** Called by the job when it starts, so `running` stops counting it as pending. */
  fun jobStarted() {
    jobPending = false
  }
}
