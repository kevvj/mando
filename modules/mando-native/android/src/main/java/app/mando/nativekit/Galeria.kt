package app.mando.nativekit

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import java.io.File

/** Las últimas fotos y videos del celular, para la cámara. */
object Galeria {
  fun ultimos(ctx: Context, cuantos: Int): List<Map<String, Any>> {
    val c = MediaStore.Files.FileColumns.MEDIA_TYPE
    val foto = MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE
    val video = MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
    val cols = mutableListOf(MediaStore.MediaColumns._ID, c, MediaStore.MediaColumns.SIZE)
    if (Build.VERSION.SDK_INT >= 29) cols.add(MediaStore.MediaColumns.DURATION)
    val r = mutableListOf<Map<String, Any>>()
    ctx.contentResolver.query(
      MediaStore.Files.getContentUri("external"), cols.toTypedArray(), "$c IN ($foto, $video)", null,
      "${MediaStore.MediaColumns.DATE_ADDED} DESC, ${MediaStore.MediaColumns._ID} DESC"
    )?.use { q ->
      while (r.size < cuantos && q.moveToNext()) {
        val id = q.getLong(0)
        val tam = q.getLong(2)
        if (tam <= 0) continue
        val esVideo = q.getInt(1) == video
        val base = if (esVideo) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        r.add(mapOf("uri" to ContentUris.withAppendedId(base, id).toString(), "clave" to "$id-$tam", "video" to esVideo, "ms" to (if (esVideo && cols.size > 3) q.getLong(3).toDouble() else 0.0), "tam" to tam.toDouble()))
      }
    }
    return r
  }

  fun miniatura(ctx: Context, uri: Uri, clave: String): String {
    if (Build.VERSION.SDK_INT < 29) return uri.toString()
    val f = File(File(ctx.cacheDir, "miniaturas").apply { mkdirs() }, "$clave.jpg")
    if (!f.exists()) {
      val t = File(f.path + ".tmp")
      t.outputStream().use { ctx.contentResolver.loadThumbnail(uri, Size(256, 256), null).compress(Bitmap.CompressFormat.JPEG, 80, it) }
      t.renameTo(f)
    }
    return Uri.fromFile(f).toString()
  }
}
