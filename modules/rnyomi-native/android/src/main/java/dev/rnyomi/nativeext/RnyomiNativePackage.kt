package dev.rnyomi.nativeext

import android.app.Application
import android.content.Context
import android.view.KeyEvent
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

class RnyomiNativePackage : Package {
  /** Crash logging starts with the application, before any JS or extension code runs. */
  override fun createApplicationLifecycleListeners(context: Context?): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) = Logs.install(application)
    })

  override fun createReactActivityHandlers(activityContext: Context?): List<ReactActivityHandler> =
    listOf(VolumeKeyHandler())
}

/**
 * Reader volume-key paging (reader.volumeKeys). While enabled, volume up/down
 * are consumed (no system volume change) and sent to JS as `onVolumeKey`.
 * Key repeats are ignored so holding a key turns one page.
 */
internal class VolumeKeyHandler : ReactActivityHandler {
  private fun isVolume(keyCode: Int) =
    keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (!Bridge.volumeKeysEnabled || !isVolume(keyCode)) return false
    if ((event?.repeatCount ?: 0) == 0) {
      Bridge.emit("onVolumeKey", mapOf("key" to if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) "up" else "down"))
    }
    return true
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent?): Boolean =
    Bridge.volumeKeysEnabled && isVolume(keyCode)
}
