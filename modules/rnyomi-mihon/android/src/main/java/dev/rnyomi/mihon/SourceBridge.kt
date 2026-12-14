package dev.rnyomi.mihon

import android.content.Context
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.HttpException
import eu.kanade.tachiyomi.network.await
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.model.Filter
import eu.kanade.tachiyomi.source.model.FilterList
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.security.MessageDigest

/**
 * Turns source calls into plain maps for JS. Values cross as strings/numbers/maps only;
 * 64-bit source ids are strings. Filters are flattened to index paths ("3" or "3.1").
 */
object SourceBridge {

  // ---- catalogue -------------------------------------------------------------

  suspend fun popular(id: String, page: Int) = guard { page(src(id).getPopularManga(page)) }

  suspend fun latest(id: String, page: Int) = guard { page(src(id).getLatestUpdates(page)) }

  suspend fun search(id: String, query: String, page: Int, states: List<Map<String, Any?>>) = guard {
    val s = src(id)
    val filters = s.getFilterList()
    applyStates(filters, states)
    page(s.getSearchManga(page, query, filters))
  }

  suspend fun filters(id: String) = guard { describeFilters(src(id).getFilterList()) }

  suspend fun details(id: String, manga: Map<String, Any?>) = guard {
    val m = toManga(manga)
    val update = oneAtATime(id, m.url) { src(id).getMangaUpdate(m, emptyList(), fetchDetails = true, fetchChapters = false) }
    mangaMap(update.manga())
  }

  suspend fun chapters(id: String, manga: Map<String, Any?>) = guard {
    val s = src(id)
    val m = toManga(manga)
    val update = oneAtATime(id, m.url) { s.getMangaUpdate(m, emptyList(), fetchDetails = false, fetchChapters = true) }
    update.chapters().map { c ->
      (s as? HttpSource)?.prepareNewChapter(c, m)
      chapterMap(c)
    }
  }

  suspend fun pages(id: String, chapter: Map<String, Any?>) = guard {
    val c = SChapter.create().apply {
      url = chapter["url"] as String
      name = (chapter["name"] as? String).orEmpty()
    }
    src(id).getPageList(c).mapIndexed { i, p -> mapOf("index" to i, "url" to p.url, "imageUrl" to p.imageUrl) }
  }

  suspend fun webUrl(id: String, mangaUrl: String) = guard {
    val s = src(id) as? HttpSource ?: return@guard null
    runCatching { s.getMangaUrl(SManga.create().apply { url = mangaUrl }) }.getOrNull()
  }

  /**
   * Downloads a page image through the source's own client and request (its headers,
   * cookies and interceptors) into the cache, and returns the file URI.
   *
   * The page carries its index: extensions built for lib 1.6 read `Page.index`, which throws
   * on a page made without one. Only chapter pages come here; covers go through [cover],
   * because sources such as MangaDex parse `page.url` in `imageRequest`.
   */
  suspend fun image(context: Context, id: String, pageUrl: String, imageUrl: String?, index: Int, onProgress: ((Double) -> Unit)? = null) = guard {
    val s = src(id) as? HttpSource ?: throw MihonException("UNSUPPORTED", "not an HTTP source")
    val page = Page(index = index, url = pageUrl, imageUrl = imageUrl, musicKey = null)
    if (page.imageUrl.isNullOrEmpty()) page.imageUrl = s.getImageUrl(page)
    cached(File(context.cacheDir, "mihon-images"), "$id\n${page.url}\n${page.imageUrl}", onProgress) { s.getImage(page) }
  }

  /**
   * Downloads a cover the way Mihon does: a plain GET of the thumbnail URL with the source's
   * headers on the source's client, never through `imageRequest`.
   */
  suspend fun cover(context: Context, id: String, url: String) = guard {
    val s = src(id) as? HttpSource ?: throw MihonException("UNSUPPORTED", "not an HTTP source")
    cached(File(context.cacheDir, "mihon-covers"), "$id\n$url") { s.client.newCall(GET(url, s.headers)).await() }
  }

  /** Pages and covers use separate folders, so browsing covers never evicts pages being read. */
  private suspend fun cached(dir: File, key: String, onProgress: ((Double) -> Unit)? = null, fetch: suspend () -> Response): String {
    dir.mkdirs()
    val file = File(dir, sha1(key))
    if (!file.exists() || file.length() == 0L) {
      fetch().use { res ->
        if (!res.isSuccessful) throw HttpException(res.code)
        val tmp = File(dir, "${file.name}.part")
        val total = res.body.contentLength()
        res.body.byteStream().use { input ->
          tmp.outputStream().use { out ->
            val buf = ByteArray(64 * 1024)
            var read = 0L
            var sent = -1L
            while (true) {
              currentCoroutineContext().ensureActive()
              val n = input.read(buf)
              if (n < 0) break
              out.write(buf, 0, n)
              read += n
              // At most ~30 events per image: every 3 %.
              if (onProgress != null && total > 0 && read * 100 / total >= sent + 3) {
                sent = read * 100 / total
                onProgress(read.toDouble() / total)
              }
            }
          }
        }
        onProgress?.invoke(1.0)
        if (!tmp.renameTo(file)) throw IOException("could not save image")
      }
      trim(dir)
    }
    return file.toURI().toString().replaceFirst("file:/", "file:///")
  }

  /** Keeps the image cache near 400 files; the reader and downloader copy what they keep. */
  private fun trim(dir: File) {
    val files = dir.listFiles() ?: return
    if (files.size <= 400) return
    files.sortedBy { it.lastModified() }.take(files.size - 300).forEach { it.delete() }
  }

  // ---- one update per manga ----------------------------------------------------

  private class UpdateLock {
    val mutex = Mutex()
    var users = 0
  }

  private val updateLocks = HashMap<String, UpdateLock>()

  /**
   * Sources refuse a second `getMangaUpdate` for a manga while one runs ("must not be called
   * concurrently for same manga"), and the details screen asks for details and chapters at
   * once. Calls for the same manga wait their turn; other manga run in parallel.
   */
  internal suspend fun <T> oneAtATime(id: String, url: String, block: suspend () -> T): T {
    val key = "$id\n$url"
    val lock = synchronized(updateLocks) { updateLocks.getOrPut(key) { UpdateLock() }.also { it.users++ } }
    try {
      return lock.mutex.withLock { block() }
    } finally {
      synchronized(updateLocks) { if (--lock.users == 0) updateLocks.remove(key) }
    }
  }

  // ---- mapping ---------------------------------------------------------------

  private fun src(id: String): Source = ExtensionStore.source(id.toLong())

  private fun page(p: MangasPage) = mapOf("mangas" to p.mangas.map { mangaMap(it) }, "hasNextPage" to p.hasNextPage)

  private fun toManga(m: Map<String, Any?>) = SManga.create().apply {
    url = m["url"] as String
    title = (m["title"] as? String).orEmpty()
    thumbnail_url = m["thumbnailUrl"] as? String
  }

  fun mangaMap(m: SManga): Map<String, Any?> {
    val genres = runCatching { m.genres }.getOrNull()?.takeIf { it.isNotEmpty() }
      ?: m.genre?.split(",")?.map { it.trim() }?.filter { it.isNotEmpty() }.orEmpty()
    return mapOf(
      "url" to m.url,
      "title" to runCatching { m.title }.getOrDefault(""),
      "author" to m.author,
      "artist" to m.artist,
      "description" to m.description,
      "genres" to genres,
      "status" to m.status,
      "thumbnailUrl" to m.thumbnail_url,
    )
  }

  private fun chapterMap(c: SChapter): Map<String, Any?> = mapOf(
    "url" to c.url,
    "name" to c.name,
    "number" to c.chapter_number.toDouble(),
    "scanlator" to (runCatching { c.scanlators }.getOrNull()?.takeIf { it.isNotEmpty() }?.joinToString(", ") ?: c.scanlator),
    "uploadDate" to c.date_upload.toDouble(),
  )

  // ---- filters -----------------------------------------------------------------

  private fun describeFilters(list: FilterList): List<Map<String, Any?>> =
    list.list.mapIndexed { i, f -> describe(f, "$i") }

  private fun describe(f: Filter<*>, path: String): Map<String, Any?> = when (f) {
    is Filter.Header -> mapOf("type" to "header", "name" to f.name)
    is Filter.Separator -> mapOf("type" to "separator")
    is Filter.Text -> mapOf("type" to "text", "path" to path, "name" to f.name, "state" to f.state)
    is Filter.CheckBox -> mapOf("type" to "checkbox", "path" to path, "name" to f.name, "state" to f.state)
    is Filter.TriState -> mapOf("type" to "tristate", "path" to path, "name" to f.name, "state" to f.state)
    is Filter.Select<*> -> mapOf("type" to "select", "path" to path, "name" to f.name, "values" to f.values.map { it.toString() }, "state" to f.state)
    is Filter.Sort -> mapOf(
      "type" to "sort",
      "path" to path,
      "name" to f.name,
      "values" to f.values.toList(),
      "state" to f.state?.let { mapOf("index" to it.index, "ascending" to it.ascending) },
    )
    is Filter.Group<*> -> mapOf(
      "type" to "group",
      "path" to path,
      "name" to f.name,
      "children" to f.state.mapIndexedNotNull { j, c -> (c as? Filter<*>)?.let { describe(it, "$path.$j") } },
    )
    else -> mapOf("type" to "header", "name" to f.name)
  }

  @Suppress("UNCHECKED_CAST")
  private fun applyStates(list: FilterList, states: List<Map<String, Any?>>) {
    for (s in states) {
      val path = (s["path"] as? String)?.split(".")?.mapNotNull { it.toIntOrNull() } ?: continue
      var f: Filter<*>? = list.list.getOrNull(path.first())
      for (j in path.drop(1)) f = ((f as? Filter.Group<*>)?.state?.getOrNull(j)) as? Filter<*>
      val v = s["value"]
      when (f) {
        is Filter.Text -> f.state = v as? String ?: ""
        is Filter.CheckBox -> f.state = v as? Boolean ?: false
        is Filter.TriState -> f.state = (v as? Number)?.toInt() ?: Filter.TriState.STATE_IGNORE
        is Filter.Select<*> -> f.state = ((v as? Number)?.toInt() ?: 0).coerceIn(0, (f.values.size - 1).coerceAtLeast(0))
        is Filter.Sort -> f.state = (v as? Map<String, Any?>)?.let {
          Filter.Sort.Selection((it["index"] as? Number)?.toInt() ?: 0, it["ascending"] as? Boolean ?: true)
        }
        else -> Unit
      }
    }
  }

  // ---- errors --------------------------------------------------------------------

  private suspend fun <T> guard(block: suspend () -> T): T = try {
    block()
  } catch (e: CancellationException) {
    throw e
  } catch (e: MihonException) {
    throw e
  } catch (e: HttpException) {
    throw MihonException("HTTP", "HTTP ${e.code}", e)
  } catch (e: SocketTimeoutException) {
    throw MihonException("TIMEOUT", e.message ?: "timeout", e)
  } catch (e: InterruptedIOException) {
    throw MihonException("TIMEOUT", e.message ?: "timeout", e)
  } catch (e: IOException) {
    val msg = e.message.orEmpty()
    // The Cloudflare interceptor gave up (e.g. an interactive challenge); surface it as such.
    if (msg.contains("cloudflare", ignoreCase = true)) throw MihonException("CHALLENGE", msg, e)
    throw MihonException("NETWORK", msg.ifEmpty { e.javaClass.simpleName }, e)
  } catch (e: NoClassDefFoundError) {
    throw MihonException("UNSUPPORTED", "Missing host class: ${e.message}", e)
  } catch (e: NoSuchMethodError) {
    throw MihonException("UNSUPPORTED", "Missing host method: ${e.message}", e)
  } catch (e: UnsupportedOperationException) {
    throw MihonException("UNSUPPORTED", e.message ?: "unsupported", e)
  } catch (e: Throwable) {
    throw MihonException("PLUGIN_ERROR", "${e.javaClass.simpleName}: ${e.message}", e)
  }

  private fun sha1(s: String) = MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
}
