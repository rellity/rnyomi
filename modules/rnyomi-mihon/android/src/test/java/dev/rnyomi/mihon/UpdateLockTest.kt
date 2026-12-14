package dev.rnyomi.mihon

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import java.util.concurrent.atomic.AtomicInteger

/** Sources refuse concurrent getMangaUpdate calls for one manga; the bridge queues them. */
class UpdateLockTest {
  private fun peak(keys: List<String>): Int = runBlocking(Dispatchers.Default) {
    val running = AtomicInteger()
    val peak = AtomicInteger()
    keys.map { url ->
      async {
        SourceBridge.oneAtATime("1", url) {
          peak.accumulateAndGet(running.incrementAndGet(), ::maxOf)
          delay(50)
          running.decrementAndGet()
        }
      }
    }.awaitAll()
    peak.get()
  }

  @org.junit.Test
  fun sameMangaRunsOneAtATime() = assertEquals(1, peak(listOf("/manga/a", "/manga/a", "/manga/a")))

  @org.junit.Test
  fun differentMangaRunTogether() = assertEquals(3, peak(listOf("/manga/a", "/manga/b", "/manga/c")))
}
