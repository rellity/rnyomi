// Vendored from mihonapp/mihon (Apache-2.0)
// Modified for rnyomi: reads rnyomi's version and has a fixed content-rating limit.
package eu.kanade.tachiyomi

import android.app.Application
import androidx.core.content.pm.PackageInfoCompat
import eu.kanade.tachiyomi.source.model.SManga
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

/** Used by extensions. */
@Suppress("UNUSED")
object AppInfo {
    private val pkg by lazy {
        val app = Injekt.get<Application>()
        app.packageManager.getPackageInfo(app.packageName, 0)
    }

    fun getVersionCode(): Int = PackageInfoCompat.getLongVersionCode(pkg).toInt()

    fun getVersionName(): String = pkg.versionName.orEmpty()

    fun getSupportedImageMimeTypes(): List<String> =
        listOf("image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/heif", "image/jxl")

    fun getMaxContentRating(): SManga.ContentRating = SManga.ContentRating.entries.last()
}
