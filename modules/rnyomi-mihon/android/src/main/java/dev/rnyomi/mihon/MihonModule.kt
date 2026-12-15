package dev.rnyomi.mihon

import android.content.Context
import android.util.Log
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.coroutines.cancellation.CancellationException
import okhttp3.Request
import java.io.File

/** JS entry point ("RnyomiMihon"): install/list/uninstall extensions and call their sources. */
private const val TAG = "rnyomi-mihon"

class MihonModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  /** Runs on IO and rethrows failures with their rnyomi error code. */
  private suspend fun <T> io(block: suspend () -> T): T = withContext(Dispatchers.IO) {
    try {
      ExtensionStore.init(context)
      block()
    } catch (e: MihonException) {
      // Shown in Settings → Logs (system log), with the extension's own stack trace.
      Log.w(TAG, "${e.code}: ${e.message}", e.cause ?: e)
      throw CodedException(e.code, e.message, e)
    } catch (e: CancellationException) {
      throw e
    } catch (e: Throwable) {
      Log.e(TAG, "Unexpected failure", e)
      throw CodedException("PLUGIN_ERROR", "${e.javaClass.simpleName}: ${e.message}", e)
    }
  }

  /** As [io], on the main thread (extension settings: change listeners may touch the UI). */
  private suspend fun <T> main(block: suspend () -> T): T {
    withContext(Dispatchers.IO) { ExtensionStore.init(context) }
    return withContext(Dispatchers.Main) {
      try {
        block()
      } catch (e: MihonException) {
        Log.w(TAG, "${e.code}: ${e.message}", e.cause ?: e)
        throw CodedException(e.code, e.message, e)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Throwable) {
        Log.e(TAG, "Unexpected failure", e)
        throw CodedException("PLUGIN_ERROR", "${e.javaClass.simpleName}: ${e.message}", e)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RnyomiMihon")

    // Download progress of a page image: { key, progress } with progress in 0..1.
    Events("onImageProgress")

    Constants("supportedLibVersions" to ExtensionStore.SUPPORTED_LIB_VERSIONS.map { it.toString() })

    AsyncFunction("installed") Coroutine { ->
      io {
        val (ok, bad) = ExtensionStore.all()
        mapOf("loaded" to ok.map { ExtensionStore.describe(it) }, "failed" to bad.map { ExtensionStore.describe(it) })
      }
    }

    /** Downloads an APK, checks it against the repo's signing keys and installs it. */
    AsyncFunction("install") Coroutine { apkUrl: String, trustedKeys: List<String>, expectedPkg: String? ->
      io {
        val dir = File(context.cacheDir, "mihon-apk").apply { mkdirs() }
        val apk = File(dir, "${System.nanoTime()}.apk")
        try {
          val req = Request.Builder().url(apkUrl).build()
          try {
            HostServices.network.client.newCall(req).execute().use { res ->
              if (!res.isSuccessful) throw MihonException("download", "HTTP ${res.code}")
              apk.outputStream().use { res.body.byteStream().copyTo(it) }
            }
          } catch (e: MihonException) {
            throw e
          } catch (e: Exception) {
            throw MihonException("download", e.message ?: e.javaClass.simpleName, e)
          }
          ExtensionStore.describe(ExtensionStore.install(apk, trustedKeys.map { it.lowercase() }, expectedPkg))
        } finally {
          apk.delete()
        }
      }
    }

    /** Returns true for a shared extension (the system uninstall dialog was opened). */
    AsyncFunction("uninstall") Coroutine { pkg: String -> io { ExtensionStore.uninstall(pkg) } }
    AsyncFunction("rescan") Coroutine { -> io { ExtensionStore.rescan() } }

    AsyncFunction("popular") Coroutine { id: String, page: Int -> io { SourceBridge.popular(id, page) } }
    AsyncFunction("latest") Coroutine { id: String, page: Int -> io { SourceBridge.latest(id, page) } }
    AsyncFunction("search") Coroutine { id: String, query: String, page: Int, states: List<Map<String, Any?>> ->
      io { SourceBridge.search(id, query, page, states) }
    }
    AsyncFunction("filters") Coroutine { id: String -> io { SourceBridge.filters(id) } }
    AsyncFunction("details") Coroutine { id: String, manga: Map<String, Any?> -> io { SourceBridge.details(id, manga) } }
    AsyncFunction("chapters") Coroutine { id: String, manga: Map<String, Any?> -> io { SourceBridge.chapters(id, manga) } }
    AsyncFunction("pages") Coroutine { id: String, chapter: Map<String, Any?> -> io { SourceBridge.pages(id, chapter) } }
    AsyncFunction("image") Coroutine { id: String, pageUrl: String, imageUrl: String?, index: Int, progressKey: String? ->
      io {
        val report: ((Double) -> Unit)? = progressKey?.let { key ->
          { p: Double -> sendEvent("onImageProgress", mapOf("key" to key, "progress" to p)) }
        }
        SourceBridge.image(context, id, pageUrl, imageUrl, index, report)
      }
    }

    AsyncFunction("cover") Coroutine { id: String, url: String ->
      io { SourceBridge.cover(context, id, url) }
    }
    AsyncFunction("webUrl") Coroutine { id: String, mangaUrl: String -> io { SourceBridge.webUrl(id, mangaUrl) } }

    // MHN-07: extension settings. Built and changed on the main thread: change listeners may show toasts.
    AsyncFunction("preferences") Coroutine { id: String -> main { SourcePreferences.describe(context, id) } }
    AsyncFunction("setPreference") Coroutine { id: String, key: String, value: Any? -> main { SourcePreferences.set(context, id, key, value) } }
  }
}
