package dev.rnyomi.mihon

import android.annotation.SuppressLint
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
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
 * Mihon extensions available to rnyomi, from two places (rules follow Mihon's ExtensionLoader):
 * - private: APKs installed by rnyomi in filesDir/exts/<pkg>.ext (read-only, as Android 14+
 *   refuses writable dex files), verified against the repo's key at install time;
 * - shared: extensions installed on the device as apps (e.g. by Mihon). These load only when
 *   signed with a trusted key: a repo's key (set from JS) or one the user trusted.
 * When both exist the higher versionCode wins; on a tie the shared one, as in Mihon.
 */
object ExtensionStore {
  private const val FEATURE = "tachiyomi.extension"
  private const val META_CLASS = "tachiyomi.extension.class"
  private const val META_NAME = "tachiyomix.name"
  private const val META_LIB = "tachiyomix.extensionLib"
  private const val META_CONTENT_WARNING = "tachiyomix.contentWarning"
  private const val META_NSFW_LEGACY = "tachiyomi.extension.nsfw"
  private const val SUFFIX = "ext"
  private const val PREFS = "rnyomi_mihon"
  private const val KEY_REPO_KEYS = "repoKeys"
  private const val KEY_USER_KEYS = "userKeys"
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
    val shared: Boolean,
  )

  class Failed(val pkg: String, val name: String, val versionName: String, val reason: String, val shared: Boolean)

  /** A shared extension whose signing key isn't trusted yet. */
  class Untrusted(val pkg: String, val name: String, val versionName: String, val versionCode: Long, val lib: Double?, val signature: String)

  private lateinit var app: Application
  private val loaded = ConcurrentHashMap<String, Loaded>()
  private val failed = ConcurrentHashMap<String, Failed>()
  private val untrusted = ConcurrentHashMap<String, Untrusted>()
  private val sources = ConcurrentHashMap<Long, Source>()
  @Volatile private var scanned = false

  fun init(context: Context) {
    if (::app.isInitialized) return
    app = context.applicationContext as Application
    HostServices.install(app)
  }

  private fun dir() = File(app.filesDir, "exts").apply { mkdirs() }

  private fun fileFor(pkg: String) = File(dir(), "$pkg.$SUFFIX")

  // ---- trust -------------------------------------------------------------------

  private fun prefs() = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun trustedKeys(): Set<String> =
    prefs().getStringSet(KEY_REPO_KEYS, emptySet()).orEmpty() + prefs().getStringSet(KEY_USER_KEYS, emptySet()).orEmpty()

  /** Signing keys of the user's repos; shared extensions signed with one of them load. */
  @Synchronized
  fun setRepoKeys(keys: List<String>) {
    prefs().edit().putStringSet(KEY_REPO_KEYS, keys.map { it.lowercase() }.toSet()).apply()
    rescan()
  }

  /** The user trusts a signing key seen on a shared extension. */
  @Synchronized
  fun trust(key: String) {
    val keys = prefs().getStringSet(KEY_USER_KEYS, emptySet()).orEmpty() + key.lowercase()
    prefs().edit().putStringSet(KEY_USER_KEYS, keys).apply()
    rescan()
  }

  // ---- discovery -------------------------------------------------------------------

  /** Loads every available extension once per process. */
  @Synchronized
  fun scan() {
    if (scanned) return
    scanned = true
    loadAll()
  }

  /** Re-reads installed packages, e.g. after trust changed or an app was (un)installed. */
  @Synchronized
  fun rescan() {
    if (!scanned) return scan()
    loaded.values.forEach { e -> e.sources.forEach { sources.remove(it.id) } }
    loaded.clear()
    failed.clear()
    untrusted.clear()
    loadAll()
  }

  private fun loadAll() {
    val shared = sharedPackages()
    val private = dir().listFiles { f -> f.name.endsWith(".$SUFFIX") }.orEmpty().mapNotNull { f ->
      if (f.canWrite()) f.setReadOnly()
      readPackage(f)?.let { it.packageName to (f to it) }
    }.toMap()
    val trusted = trustedKeys()
    for (pkg in shared.keys + private.keys) {
      val s = shared[pkg]
      val p = private[pkg]
      if (p != null && (s == null || PackageInfoCompat.getLongVersionCode(p.second) > PackageInfoCompat.getLongVersionCode(s))) {
        load(p.second, p.first.absolutePath, shared = false)
      } else if (s != null) {
        val sigs = signatures(s)
        if (sigs.any { it in trusted }) {
          load(s, s.applicationInfo?.sourceDir ?: continue, shared = true)
        } else {
          untrusted[pkg] = Untrusted(pkg, labelOf(s), s.versionName.orEmpty(), PackageInfoCompat.getLongVersionCode(s), libVersion(s), sigs.lastOrNull().orEmpty())
        }
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun sharedPackages(): Map<String, PackageInfo> {
    val pm = app.packageManager
    val flags = packageFlags()
    val all = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getInstalledPackages(PackageManager.PackageInfoFlags.of(flags.toLong()))
      } else {
        pm.getInstalledPackages(flags)
      }
    } catch (_: Exception) {
      emptyList()
    }
    return all.filter { it.reqFeatures.orEmpty().any { f -> f.name == FEATURE } }.associateBy { it.packageName }
  }

  fun all(): Triple<Collection<Loaded>, Collection<Failed>, Collection<Untrusted>> {
    scan()
    return Triple(loaded.values, failed.values, untrusted.values)
  }

  fun source(id: Long): Source {
    scan()
    return sources[id] ?: throw MihonException("SOURCE_MISSING", "source $id is not installed")
  }

  // ---- install / uninstall ---------------------------------------------------------------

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
    val currents = listOfNotNull(fileFor(pkg).takeIf { it.exists() }?.let { readPackage(it) }, sharedPackages()[pkg])
    for (current in currents) {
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
    val installed = readPackage(target) ?: throw MihonException("load", "Unreadable after copy")
    load(installed, target.absolutePath, shared = false)
    failed[pkg]?.let { throw MihonException("load", it.reason) }
    return loaded[pkg] ?: throw MihonException("load", "$pkg did not load")
  }

  /**
   * Removes rnyomi's private copy. A shared extension is an app of its own: the system
   * uninstall dialog is opened for it and `true` returned.
   */
  @Synchronized
  fun uninstall(pkg: String): Boolean {
    val shared = loaded[pkg]?.shared ?: failed[pkg]?.shared ?: (untrusted[pkg] != null)
    unload(pkg)
    val f = fileFor(pkg)
    if (f.exists()) {
      f.setWritable(true)
      f.delete()
    }
    if (shared) {
      val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { app.startActivity(intent) }
    }
    return shared
  }

  private fun unload(pkg: String) {
    loaded.remove(pkg)?.sources?.forEach { sources.remove(it.id) }
    failed.remove(pkg)
    untrusted.remove(pkg)
  }

  // ---- loading ------------------------------------------------------------------------

  private fun labelOf(info: PackageInfo): String {
    val meta = info.applicationInfo?.metaData
    return (meta?.getString(META_NAME) ?: info.applicationInfo?.loadLabel(app.packageManager)?.toString() ?: info.packageName)
      .removePrefix("Tachiyomi: ")
  }

  private fun load(info: PackageInfo, path: String, shared: Boolean) {
    val pkg = info.packageName
    val meta = info.applicationInfo?.metaData
    val name = labelOf(info)
    val versionName = info.versionName.orEmpty()
    fun fail(reason: String) {
      failed[pkg] = Failed(pkg, name, versionName, reason, shared)
    }
    if (meta == null) return fail("Missing metadata")
    val lib = libVersion(info)
    if (lib == null || lib !in SUPPORTED_LIB_VERSIONS) return fail("Lib version $lib is not supported")
    val classes = meta.getString(META_CLASS)
    if (classes.isNullOrBlank()) return fail("Missing source class")
    val result = try {
      val loader = DelegateLastClassLoaderCompat(path, null, app.classLoader)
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
    loaded[pkg] = Loaded(pkg, name, versionName, PackageInfoCompat.getLongVersionCode(info), lib, cw, signatures(info), result, shared)
    result.forEach { sources[it.id] = it }
  }

  @Suppress("DEPRECATION")
  private fun packageFlags() = PackageManager.GET_META_DATA or PackageManager.GET_CONFIGURATIONS or
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

  @SuppressLint("PackageManagerGetSignatures")
  private fun readPackage(file: File): PackageInfo? {
    val path = file.absolutePath
    val info = app.packageManager.getPackageArchiveInfo(path, packageFlags()) ?: return null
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

  // ---- descriptions for JS ------------------------------------------------------------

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
    "shared" to e.shared,
  )

  fun describe(f: Failed): Map<String, Any?> =
    mapOf("pkg" to f.pkg, "name" to f.name, "versionName" to f.versionName, "error" to f.reason, "shared" to f.shared)

  fun describe(u: Untrusted): Map<String, Any?> = mapOf(
    "pkg" to u.pkg,
    "name" to u.name,
    "versionName" to u.versionName,
    "versionCode" to u.versionCode.toDouble(),
    "lib" to u.lib?.toString(),
    "signature" to u.signature,
  )
}

/** Typed failure; `code` matches rnyomi's SourceError / InstallError codes. */
class MihonException(val code: String, message: String, cause: Throwable? = null) : Exception(message, cause)
