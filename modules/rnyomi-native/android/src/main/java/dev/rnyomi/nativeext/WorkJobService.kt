package dev.rnyomi.nativeext

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Android 14+: downloads and refresh the user started run as a user-initiated
 * data transfer job. Unlike a dataSync foreground service, such a job has no
 * daily time budget (Android 15 caps dataSync at about 6 hours a day). It runs
 * while its network constraint holds. When the system stops it (connectivity
 * lost, for example), it is rescheduled and picks up where the queue left off.
 */
@RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
class WorkJobService : JobService() {
  private var params: JobParameters? = null
  private var runner: HeadlessRunner? = null

  override fun onStartJob(p: JobParameters): Boolean {
    params = p
    current = this
    Work.jobStarted()
    // Required within a few seconds of the start; the job owns this notification.
    setNotification(p, WorkNotifications.PROGRESS_ID, WorkNotifications.progress(this, Work.state), JOB_END_NOTIFICATION_POLICY_REMOVE)
    runner = HeadlessRunner(application) { finish() }.also { it.start() }
    return true
  }

  override fun onStopJob(p: JobParameters): Boolean {
    runner?.dispose()
    runner = null
    params = null
    current = null
    val byUser = p.stopReason == JobParameters.STOP_REASON_USER
    // The user stopped it from the system's task manager: respect that. Otherwise retry later.
    Bridge.emit("onWorkAction", mapOf("id" to if (byUser) "userStop" else "jobStopped"))
    return !byUser
  }

  /** The JS task resolved (no work left) or JS asked to stop. */
  fun finish() {
    val p = params ?: return
    params = null
    runner?.dispose()
    runner = null
    current = null
    jobFinished(p, false)
  }

  companion object {
    @Volatile
    var current: WorkJobService? = null
      private set
  }
}
