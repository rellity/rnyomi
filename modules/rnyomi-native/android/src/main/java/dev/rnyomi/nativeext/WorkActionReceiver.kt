package dev.rnyomi.nativeext

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Notification buttons (pause, resume, cancel) arrive here and are forwarded to JS as onWorkAction. */
class WorkActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != ACTION) return
    intent.getStringExtra(EXTRA_ID)?.let { Bridge.emit("onWorkAction", mapOf("id" to it)) }
  }

  companion object {
    const val ACTION = "dev.rnyomi.nativeext.WORK_ACTION"
    const val EXTRA_ID = "id"
  }
}
