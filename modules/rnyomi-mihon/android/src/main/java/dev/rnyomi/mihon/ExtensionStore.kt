package dev.rnyomi.mihon

import android.annotation.SuppressLint
import android.app.Application
import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.pm.PackageInfoCompat
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import eu.kanade.tachiyomi.source.online.HttpSource
import mihon.data.dalvik.DelegateLastClassLoaderCompat
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Private extension store: verified APKs live in filesDir/exts/<pkg>.ext (read-only,
 * as Android 14+ refuses writable dex files) and are loaded into the app process with
 * a delegate-last class loader. The loading rules follow Mihon's ExtensionLoader.
 */
object ExtensionStore {
  private const val FEATURE = "tachiyomi.extension"
  private const val META_CLASS = "tachiyomi.extension.class"
  private const val META_NAME = "tachiyomix.name"
  private const val META_LIB = "tachiyomix.extensionLib"
  private const val META_CONTENT_WARNING = "tachiyomix.contentWarning"
  private const val META_NSFW_LEGACY = "tachiyomi.extension.nsfw"
  private const val SUFFIX = "ext"
  val SUPPORTED_LIB_VERSIONS = listOf(1.6)

  class Loaded(
    val pkg: String,
    val name: String,
    val versionName: String,
    val versionCode: Long,
    val lib: Double,
    /** 0 safe, 1 mixed, 2 NSFW. */
    val contentWarning: Int,
    val signatures: List<String>,
    val sources: List<Source>,
  )

  class Failed(val pkg: String, val name: String, val versionName: String, val reason: String)

  private lateinit var app: Application
  private val loaded = ConcurrentHashMap<String, Loaded>()
  private val failed = ConcurrentHashMap<String, Failed>()
  private val sources = ConcurrentHashMap<Long, Source>()
  @Volatile private var scanned = false

  fun init(context: Context) {
    if (::app.isInitialized) return
    app = context.applicationContext as Application
    HostServices.install(app)
  }

  private fun dir() = File(app.filesDir, "exts").apply { mkdirs() }

  private fun fileFor(pkg: String) = File(dir(), "$pkg.$SUFFIX")

  /** Loads every installed extension once per process. */
  @Synchronized
  fun scan() {
    if (scanned) return
    dir().listFiles { f -> f.name.endsWith(".$SUFFIX") }?.forEach { load(it) }
    scanned = true
  }

  fun all(): Pair<Collection<Loaded>, Collection<Failed>> {
    scan()
    return loaded.values to failed.values
  }

  fun source(id: Long): Source {
    scan()
    return sources[id] ?: throw MihonException("SOURCE_MISSING", "source $id is not installed")
  }

  /** Verifies and installs a downloaded APK, replacing an older version of the same package. */
  @Synchronized
  fun install(apk: File, trustedKeys: List<String>, expectedPkg: String?): Loaded {
    scan()
    val info = readPackage(apk) ?: throw MihonException("load", "Not an Android package")
    val pkg = info.packageName
    if (expectedPkg != null && pkg != expectedPkg) throw MihonException("meta", "Expected $expectedPkg, got $pkg")
    if (info.reqFeatures.orEmpty().none { it.name == FEATURE }) throw MihonException("meta", "$pkg isn't an extension")
    val lib = libVersion(info)
    if (lib == null || lib !in SUPPORTED_LIB_VERSIONS) throw MihonException("api_version", "Lib version $lib is not supported")
    val sigs = signatures(info)
    if (sigs.isEmpty()) throw MihonException("signature", "$pkg isn't signed")
    if (trustedKeys.isNotEmpty() && sigs.none { it in trustedKeys }) {
      throw MihonException("signature", "$pkg isn't signed with the repo's key")
    }
    val current = fileFor(pkg).takeIf { it.exists() }?.let { readPackage(it) }
    if (current != null) {
      if (PackageInfoCompat.getLongVersionCode(info) < PackageInfoCompat.getLongVersionCode(current)) {
        throw MihonException("meta", "The installed version is newer")
      }
      if (!sigs.containsAll(signatures(current))) throw MihonException("signature", "Signed with a different key than the installed version")
    }

    val target = fileFor(pkg)
    val staged = File(target.parentFile, "${target.name}.part")
    try {
      staged.delete()
      apk.copyTo(staged, overwrite = true)
      staged.setReadOnly()
      if (!staged.renameTo(target)) throw MihonException("storage", "Unable to replace ${target.name}")
    } finally {
      staged.delete()
    }
    unload(pkg)
    load(target)
    failed[pkg]?.let { throw MihonException("load", it.reason) }
    return loaded[pkg] ?: throw MihonException("load", "$pkg did not load")
  }

  @Synchronized
  fun uninstall(pkg: String) {
    unload(pkg)
    val f = fileFor(pkg)
    f.setWritable(true)
    f.delete()
  }

  private fun unload(pkg: String) {
    loaded.remove(pkg)?.sources?.forEach { sources.remove(it.id) }
    failed.remove(pkg)
  }

  private fun load(file: File) {
    val info = readPackage(file) ?: return
    val pkg = info.packageName
    val meta = info.applicationInfo?.metaData
    val name = (meta?.getString(META_NAME) ?: info.applicationInfo?.loadLabel(app.packageManager)?.toString() ?: pkg).removePrefix("Tachiyomi: ")
    val versionName = info.versionName.orEmpty()
    fun fail(reason: String) {
      failed[pkg] = Failed(pkg, name, versionName, reason)
    }
    if (meta == null) return fail("Missing metadata")
    val lib = libVersion(info)
    if (lib == null || lib !in SUPPORTED_LIB_VERSIONS) return fail("Lib version $lib is not supported")
    val classes = meta.getString(META_CLASS)
    if (classes.isNullOrBlank()) return fail("Missing source class")
    val result = try {
      val loader = DelegateLastClassLoaderCompat(file.absolutePath, null, app.classLoader)
      classes.split(";").map { it.trim() }.filter { it.isNotEmpty() }
        .map { if (it.startsWith(".")) pkg + it else it }
        .flatMap {
          when (val obj = Class.forName(it, false, loader).getDeclaredConstructor().newInstance()) {
            is Source -> listOf(obj)
            is SourceFactory -> obj.createSources()
            else -> throw IllegalStateException("Unknown source class type: ${obj.javaClass}")
          }
        }
    } catch (e: Throwable) {
      return fail("${e.javaClass.simpleName}: ${e.message}")
    }
    val cw = when {
      meta.containsKey(META_CONTENT_WARNING) -> meta.getInt(META_CONTENT_WARNING)
      meta.getInt(META_NSFW_LEGACY, 0) == 1 -> 2
      else -> 0
    }
    loaded[pkg] = Loaded(pkg, name, versionName, PackageInfoCompat.getLongVersionCode(info), lib, cw, signatures(info), result)
    result.forEach { sources[it.id] = it }
  }

  @Suppress("DEPRECATION")
  @SuppressLint("PackageManagerGetSignatures")
  private fun readPackage(file: File): PackageInfo? {
    val flags = PackageManager.GET_META_DATA or PackageManager.GET_CONFIGURATIONS or
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val path = file.absolutePath
    val info = app.packageManager.getPackageArchiveInfo(path, flags) ?: return null
    info.applicationInfo?.apply {
      sourceDir = path
      publicSourceDir = path
    }
    return info
  }

  private fun libVersion(info: PackageInfo): Double? =
    info.applicationInfo?.metaData?.getFloat(META_LIB)?.takeUnless { it == 0.0f }?.toString()?.toDouble()

  @Suppress("DEPRECATION")
  fun signatures(info: PackageInfo): List<String> {
    val sigs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val s = info.signingInfo ?: return emptyList()
      if (s.hasMultipleSigners()) s.apkContentsSigners else s.signingCertificateHistory
    } else {
      info.signatures
    }
    return sigs.orEmpty().map { sha256(it.toByteArray()) }
  }

  private fun sha256(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

  // ---- source descriptions --------------------------------------------------

  @Suppress("DEPRECATION")
  fun describe(s: Source): Map<String, Any?> = mapOf(
    "id" to s.id.toString(),
    "name" to s.name,
    "lang" to ((s as? CatalogueSource)?.lang ?: s.lang).ifEmpty { "other" },
    "baseUrl" to (s as? HttpSource)?.let { runCatching { it.baseUrl }.getOrNull() },
    "supportsLatest" to s.supportsLatest,
  )

  fun describe(e: Loaded): Map<String, Any?> = mapOf(
    "pkg" to e.pkg,
    "name" to e.name,
    "versionName" to e.versionName,
    "versionCode" to e.versionCode.toDouble(),
    "lib" to e.lib.toString(),
    "contentWarning" to e.contentWarning,
    "signatures" to e.signatures,
    "sources" to e.sources.map { describe(it) },
  )

  fun describe(f: Failed): Map<String, Any?> =
    mapOf("pkg" to f.pkg, "name" to f.name, "versionName" to f.versionName, "error" to f.reason)
}

/** Typed failure; `code` matches rnyomi's SourceError / InstallError codes. */
class MihonException(val code: String, message: String, cause: Throwable? = null) : Exception(message, cause)
