package dev.rnyomi.nativeext

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.Build
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Image work the JS thread cannot do: pixel analysis, region decoding, tile composition. */
internal object Images {
  fun path(uri: String): String = if (uri.startsWith("file://")) uri.removePrefix("file://") else uri

  private fun bounds(path: String): BitmapFactory.Options {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, o)
    if (o.outWidth <= 0 || o.outHeight <= 0) throw IllegalArgumentException("not an image: $path")
    return o
  }

  private fun format(mime: String?): Bitmap.CompressFormat =
    if (mime == "image/jpeg") Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.PNG

  private fun write(bitmap: Bitmap, out: File, mime: String?) {
    out.parentFile?.mkdirs()
    FileOutputStream(out).use { bitmap.compress(format(mime), 92, it) }
  }

  /**
   * Size, crop-border fractions and edge colour (reader.cropBorders,
   * reader.background = auto). Works on a copy downsampled to ≤ 1000 px.
   */
  fun analyze(uri: String): Map<String, Any> {
    val p = path(uri)
    val b = bounds(p)
    var sample = 1
    while (max(b.outWidth, b.outHeight) / (sample * 2) >= 1000) sample *= 2
    val bmp = BitmapFactory.decodeFile(p, BitmapFactory.Options().apply { inSampleSize = sample })
      ?: throw IllegalArgumentException("decode failed")
    try {
      val w = bmp.width
      val h = bmp.height
      val px = IntArray(w * h)
      bmp.getPixels(px, 0, w, 0, 0, w, h)
      // Edge colour: average of the 1-px frame.
      var r = 0L; var g = 0L; var bl = 0L; var n = 0L
      fun add(c: Int) { r += Color.red(c); g += Color.green(c); bl += Color.blue(c); n++ }
      for (x in 0 until w) { add(px[x]); add(px[(h - 1) * w + x]) }
      for (y in 0 until h) { add(px[y * w]); add(px[y * w + w - 1]) }
      val bg = Color.rgb((r / n).toInt(), (g / n).toInt(), (bl / n).toInt())
      fun differs(c: Int) =
        abs(Color.red(c) - Color.red(bg)) + abs(Color.green(c) - Color.green(bg)) + abs(Color.blue(c) - Color.blue(bg)) > 48
      val rowMin = max(2, w / 200)
      val colMin = max(2, h / 200)
      fun rowHas(y: Int): Boolean { var k = 0; for (x in 0 until w) if (differs(px[y * w + x]) && ++k >= rowMin) return true; return false }
      fun colHas(x: Int): Boolean { var k = 0; for (y in 0 until h) if (differs(px[y * w + x]) && ++k >= colMin) return true; return false }
      var top = 0; while (top < h - 1 && !rowHas(top)) top++
      var bottom = h - 1; while (bottom > top && !rowHas(bottom)) bottom--
      var left = 0; while (left < w - 1 && !colHas(left)) left++
      var right = w - 1; while (right > left && !colHas(right)) right--
      val area = (right - left + 1).toDouble() * (bottom - top + 1) / (w.toDouble() * h)
      val crop = if (area < 0.25 || area > 0.995) mapOf("left" to 0.0, "top" to 0.0, "right" to 0.0, "bottom" to 0.0)
      else mapOf(
        "left" to left.toDouble() / w,
        "top" to top.toDouble() / h,
        "right" to (w - 1 - right).toDouble() / w,
        "bottom" to (h - 1 - bottom).toDouble() / h,
      )
      return mapOf(
        "width" to b.outWidth,
        "height" to b.outHeight,
        "crop" to crop,
        "background" to String.format("#%06X", 0xFFFFFF and bg),
      )
    } finally {
      bmp.recycle()
    }
  }

  /**
   * ARC-04: cuts a very tall (or wide) image into slices of at most
   * `maxSide` px with BitmapRegionDecoder, so no full-size bitmap is ever
   * decoded. Width is downsampled (power of two) to stay ≤ `maxSide`.
   */
  fun slice(uri: String, outDir: String, maxSide: Int): List<Map<String, Any>> {
    val p = path(uri)
    val b = bounds(p)
    var sample = 1
    while (b.outWidth / sample > maxSide) sample *= 2
    @Suppress("DEPRECATION", "USELESS_ELVIS")
    val dec: BitmapRegionDecoder =
      (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) BitmapRegionDecoder.newInstance(p) else BitmapRegionDecoder.newInstance(p, false))
        ?: throw IllegalArgumentException("region decode unsupported")
    val out = mutableListOf<Map<String, Any>>()
    try {
      val step = maxSide * sample
      val dir = File(path(outDir)).apply { mkdirs() }
      val ext = if (b.outMimeType == "image/jpeg") "jpg" else "png"
      var y = 0
      var i = 0
      while (y < b.outHeight) {
        val bottom = min(b.outHeight, y + step)
        val bmp = dec.decodeRegion(Rect(0, y, b.outWidth, bottom), BitmapFactory.Options().apply { inSampleSize = sample })
        val f = File(dir, String.format("%03d.%s", i, ext))
        write(bmp, f, b.outMimeType)
        out.add(mapOf("uri" to "file://${f.absolutePath}", "width" to bmp.width, "height" to bmp.height))
        bmp.recycle()
        y = bottom
        i++
      }
    } finally {
      dec.recycle()
    }
    return out
  }

  /**
   * PLG-24: writes the descrambled image. Output tile i (row-major) takes
   * scrambled tile order[i], with the same fractional grid as
   * domain/reader/layout.ts tileRects().
   */
  fun descramble(uri: String, outUri: String, cols: Int, rows: Int, order: List<Int>): String {
    val p = path(uri)
    val b = bounds(p)
    val src = BitmapFactory.decodeFile(p) ?: throw IllegalArgumentException("decode failed")
    val n = cols * rows
    val valid = order.size == n && order.toSet().size == n && order.all { it in 0 until n }
    val dst = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
    try {
      val canvas = Canvas(dst)
      val paint = Paint(Paint.FILTER_BITMAP_FLAG)
      val w = src.width.toDouble() / cols
      val h = src.height.toDouble() / rows
      for (i in 0 until n) {
        val s = if (valid) order[i] else i
        val sr = Rect(
          ((s % cols) * w).roundToInt(), ((s / cols) * h).roundToInt(),
          ((s % cols + 1) * w).roundToInt(), ((s / cols + 1) * h).roundToInt(),
        )
        val dr = RectF(
          ((i % cols) * w).toFloat(), ((i / cols) * h).toFloat(),
          ((i % cols + 1) * w).toFloat(), ((i / cols + 1) * h).toFloat(),
        )
        canvas.drawBitmap(src, sr, dr, paint)
      }
      val out = File(path(outUri))
      write(dst, out, b.outMimeType)
      return "file://${out.absolutePath}"
    } finally {
      src.recycle()
      dst.recycle()
    }
  }
}
