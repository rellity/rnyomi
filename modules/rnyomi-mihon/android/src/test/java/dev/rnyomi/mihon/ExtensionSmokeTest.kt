package dev.rnyomi.mihon

import android.app.Application
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.annotation.SQLiteMode
import java.io.File
import java.net.URLClassLoader

/**
 * Runs a real Mihon extension through SourceBridge, the code path the app uses, against the
 * live site. Opt-in: the extension's dex must first be converted to a jar (dex2jar), e.g.
 *
 *   ./gradlew :rnyomi-mihon:testReleaseUnitTest --tests '*ExtensionSmokeTest*' \
 *     -Pmihon.extJar=/path/mangadex.jar -Pmihon.extClass=keiyoushi.source.Generated -Pmihon.extLang=en
 *
 * Each bridge result is written as JSON to mihon.outDir, so the JS side can be tested with it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.LEGACY)
@SQLiteMode(SQLiteMode.Mode.LEGACY)
class ExtensionSmokeTest {
  private val jar = System.getProperty("mihon.extJar")
  private val out = File(System.getProperty("mihon.outDir") ?: "build/mihon-smoke").apply { mkdirs() }

  @Test
  fun browseReadAndFetchImages() {
    assumeTrue("set -Pmihon.extJar to run", jar != null)
    val app = RuntimeEnvironment.getApplication() as Application
    ExtensionStore.init(app)
    // The APK itself supplies the extension's Java resources (the jar has classes only).
    val path = listOfNotNull(jar, System.getProperty("mihon.extApk")).map { File(it).toURI().toURL() }
    val loader = URLClassLoader(path.toTypedArray(), javaClass.classLoader)
    val sources = System.getProperty("mihon.extClass")!!.split(';').flatMap {
      when (val o = Class.forName(it, false, loader).getDeclaredConstructor().newInstance()) {
        is Source -> listOf(o)
        is SourceFactory -> o.createSources()
        else -> error("not a source: $o")
      }
    }
    ExtensionStore.registerForTests(sources)
    val lang = System.getProperty("mihon.extLang") ?: "en"
    val source = sources.firstOrNull { it.lang == lang } ?: sources.first()
    val id = source.id.toString()
    println("source ${source.name} (${source.lang}) id=$id; ${sources.size} sources in the extension")

    runBlocking(Dispatchers.IO) {
      fun save(name: String, value: Any?) {
        File(out, "$name.json").writeText(toJson(value))
        println("$name: ${toJson(value).take(600)}")
      }
      // Each step is recorded on its own: dex2jar mistranslates some R8-inlined
      // constructors (e.g. a Filter subclass), which Android itself runs fine.
      suspend fun <T> step(name: String, block: suspend () -> T): T? = try {
        block().also { save(name, it) }
      } catch (e: Throwable) {
        save(name, mapOf("error" to e.toString(), "cause" to e.cause?.toString()))
        (e.cause ?: e).printStackTrace(System.out)
        null
      }
      save("source", ExtensionStore.describe(source))
      step("filters") { SourceBridge.filters(id) }
      step("latest") { SourceBridge.latest(id, 1) }
      val popular = step("popular") { SourceBridge.popular(id, 1) } ?: error("popular failed")
      @Suppress("UNCHECKED_CAST")
      val first = (popular["mangas"] as List<Map<String, Any?>>).first()
      step("coverImage") { SourceBridge.cover(app, id, first["thumbnailUrl"] as String) }
      step("webUrl") { SourceBridge.webUrl(id, first["url"] as String) }
      // Reading first: under converted bytecode the JVM has aborted in search/details.
      // mihon.chapterUrl starts from a known chapter when the chapter list can't run here.
      val chapterUrl = System.getProperty("mihon.chapterUrl")?.takeIf { it.isNotEmpty() }
      @Suppress("UNCHECKED_CAST")
      val chapters = if (chapterUrl != null) listOf(mapOf<String, Any?>("url" to chapterUrl, "name" to ""))
        else step("chapters") { SourceBridge.chapters(id, first) as List<Map<String, Any?>> }
      @Suppress("UNCHECKED_CAST")
      val pages = chapters?.firstOrNull()?.let { step("pages") { SourceBridge.pages(id, it) as List<Map<String, Any?>> } }
      pages?.take(2)?.forEachIndexed { i, p ->
        step("pageImage$i") { SourceBridge.image(app, id, p["url"] as String, p["imageUrl"] as String?, i) }
      }
      step("details") { SourceBridge.details(id, first) }
      step("search") { SourceBridge.search(id, (first["title"] as String).take(12), 1, emptyList()) }
    }
  }

  private fun toJson(v: Any?): String = when (v) {
    null -> "null"
    is String -> "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t") + "\""
    is Number, is Boolean -> v.toString()
    is Map<*, *> -> v.entries.joinToString(",", "{", "}") { "${toJson(it.key.toString())}:${toJson(it.value)}" }
    is Iterable<*> -> v.joinToString(",", "[", "]") { toJson(it) }
    is Array<*> -> v.joinToString(",", "[", "]") { toJson(it) }
    else -> toJson(v.toString())
  }
}
