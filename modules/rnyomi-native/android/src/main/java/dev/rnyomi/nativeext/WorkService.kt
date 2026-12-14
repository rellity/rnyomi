package dev.rnyomi.nativeext

import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * DL-02 / LIB-09 fallback: a dataSync foreground service, used below Android 14
 * and whenever the user-initiated job cannot be scheduled. While it runs, the
 * process keeps a partial wake lock and the headless JS task ("RnyomiWork").
 * On Android 15+ dataSync services share a daily budget of about 6 hours. When
 * it runs out the system calls onTimeout, the service stops, and JS pauses the
 * queue until the app is opened again.
 */
class WorkService : HeadlessJsTaskService() {
  private var taskStarted = false

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      halt()
      return START_NOT_STICKY
    }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
    try {
      ServiceCompat.startForeground(this, WorkNotifications.PROGRESS_ID, WorkNotifications.progress(this, Work.state), type)
    } catch (_: Exception) {
      // Android 12+: start not allowed now, or (Android 15+) the dataSync budget is spent.
      Bridge.emit("onWorkAction", mapOf("id" to "timeout"))
      halt()
      return START_NOT_STICKY
    }
    if (taskStarted) return START_NOT_STICKY
    taskStarted = true
    return super.onStartCommand(intent, flags, startId)
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig = HeadlessRunner.taskConfig()

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    taskStarted = false
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onHeadlessJsTaskFinish(taskId)
  }

  /** Android 15+: the daily dataSync budget ran out. Must stop within seconds. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    Bridge.emit("onWorkAction", mapOf("id" to "timeout"))
    halt()
  }

  private fun halt() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onCreate() {
    super.onCreate()
    running = true
  }

  override fun onDestroy() {
    running = false
    super.onDestroy()
  }

  companion object {
    const val ACTION_STOP = "dev.rnyomi.nativeext.STOP"

    @Volatile
    var running = false
      private set
  }
}
