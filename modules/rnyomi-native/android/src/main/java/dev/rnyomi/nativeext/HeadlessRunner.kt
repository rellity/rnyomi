package dev.rnyomi.nativeext

import android.app.Application
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Runs the "RnyomiWork" headless JS task outside a HeadlessJsTaskService, for
 * the user-initiated job. It mirrors React Native's HeadlessJsTaskService
 * (bridgeless): start the React instance if needed, start the task, and report
 * when every task it started has finished. While a task is active, JS timers
 * keep running with the app in the background.
 */
internal class HeadlessRunner(
  private val app: Application,
  private val taskKey: String = TASK_KEY,
  private val onAllFinished: () -> Unit,
) : HeadlessJsTaskEventListener {
  private val active = CopyOnWriteArraySet<Int>()
  private var context: ReactContext? = null
  private var disposed = false

  fun start() {
    UiThreadUtil.runOnUiThread {
      if (disposed) return@runOnUiThread
      val host = (app as? ReactApplication)?.reactHost
      if (host == null) {
        onAllFinished()
        return@runOnUiThread
      }
      val current = host.currentReactContext
      if (current != null) {
        invoke(current)
      } else {
        host.addReactInstanceEventListener(
          object : ReactInstanceEventListener {
            override fun onReactContextInitialized(context: ReactContext) {
              host.removeReactInstanceEventListener(this)
              invoke(context)
            }
          },
        )
        host.start()
      }
    }
  }

  private fun invoke(c: ReactContext) {
    if (disposed) return
    context = c
    val tasks = HeadlessJsTaskContext.getInstance(c)
    tasks.addTaskEventListener(this)
    UiThreadUtil.runOnUiThread { active.add(tasks.startTask(taskConfig(taskKey))) }
  }

  override fun onHeadlessJsTaskStart(taskId: Int) = Unit

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    if (active.remove(taskId) && active.isEmpty() && !disposed) onAllFinished()
  }

  /** Ends the tasks this runner started (the job was stopped by the system). */
  fun dispose() {
    disposed = true
    val c = context ?: return
    val tasks = HeadlessJsTaskContext.getInstance(c)
    tasks.removeTaskEventListener(this)
    UiThreadUtil.runOnUiThread {
      active.forEach { id -> if (tasks.isTaskRunning(id)) tasks.finishTask(id) }
      active.clear()
    }
  }

  companion object {
    const val TASK_KEY = "RnyomiWork"

    /** No timeout; allowed while the app is in the foreground. */
    fun taskConfig(key: String = TASK_KEY) = HeadlessJsTaskConfig(key, Arguments.createMap(), 0, true)
  }
}
