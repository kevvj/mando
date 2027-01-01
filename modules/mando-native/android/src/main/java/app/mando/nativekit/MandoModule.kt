package app.mando.nativekit

import android.app.DownloadManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.core.app.NotificationCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class MandoModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext ?: throw IllegalStateException("Sin contexto")

  /** Lo que se tocó en una notificación con la app ya abierta. */
  private var tocada: Intent? = null

  /** Destino de la notificación tocada, una sola vez. */
  private fun destino(): Map<String, String>? {
    val i = tocada ?: appContext.currentActivity?.intent
    tocada = null
    if (i == null || !i.hasExtra("mandoChat")) return null
    val r = mapOf("id" to (i.getStringExtra("mandoChat") ?: ""), "titulo" to (i.getStringExtra("mandoTitulo") ?: ""), "ruta" to (i.getStringExtra("mandoRuta") ?: ""), "pc" to (i.getStringExtra("mandoPc") ?: ""))
    i.removeExtra("mandoChat")
    // Abierta desde las apps recientes, Android repite el toque viejo.
    return if (i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) null else r
  }

  /** A la carpeta Descargas del celular, con una notificación que lo abre. */
  private fun guardar(f: File, nombre: String, tipo: String) {
    if (Build.VERSION.SDK_INT < 29) {
      val d = f.copyTo(File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), nombre), overwrite = true)
      @Suppress("DEPRECATION")
      ctx.getSystemService(DownloadManager::class.java).addCompletedDownload(nombre, nombre, true, tipo, d.path, d.length(), true)
      return
    }
    val r = ctx.contentResolver
    val v = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, nombre)
      put(MediaStore.Downloads.MIME_TYPE, tipo)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val u = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw IllegalStateException("No se pudo guardar")
    try {
      r.openOutputStream(u)!!.use { o -> f.inputStream().use { it.copyTo(o) } }
      r.update(u, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      r.delete(u, null, null)
      throw e
    }
    avisarGuardado(u, nombre, tipo)
  }

  private fun avisarGuardado(u: Uri, nombre: String, tipo: String) {
    val nm = ctx.getSystemService(NotificationManager::class.java)
    // Sale arriba un momento, sin sonido.
    nm.createNotificationChannel(NotificationChannel("guardados", "Archivos guardados", NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null) })
    val i = Intent(Intent.ACTION_VIEW).setDataAndType(u, tipo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    nm.notify(u.toString(), 2, NotificationCompat.Builder(ctx, "guardados")
      .setSmallIcon(R.drawable.mando_aviso)
      .setContentTitle(nombre)
      .setContentText("Guardado en Descargas. Toca para abrirlo")
      .setContentIntent(PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE))
      .setAutoCancel(true)
      .build())
  }

  override fun definition() = ModuleDefinition {
    Name("MandoNative")
    Events("tocada")
    OnNewIntent { i ->
      if (i.hasExtra("mandoChat")) {
        tocada = i
        sendEvent("tocada", emptyMap<String, Any>())
      }
    }
    Function("destino") { destino() }

    Function("apkVersion") { Ota.apkVersion(ctx).toInt() }
    AsyncFunction("installBundle") { path: String, bundleVersion: Int, forApk: Int? ->
      val f = File(Uri.parse(path).path!!)
      if (forApk != null) Ota.install(ctx, f, bundleVersion, forApk.toLong()) else Ota.install(ctx, f, bundleVersion)
    }
    Function("needsReopen") { SelfUpdate.needsReopen(ctx) }
    Function("skipReopen") { SelfUpdate.skipReopen(ctx) }
    Function("openReopenPermission") { SelfUpdate.openReopenPermission(ctx) }
    Function("canInstall") { SelfUpdate.canInstall(ctx) }
    Function("clearUpdateNotice") { SelfUpdate.clearNotice(ctx) }
    Function("openInstallPermission") { SelfUpdate.openPermission(ctx) }
    Function("nombreArchivo") { uri: String ->
      ctx.contentResolver.query(Uri.parse(uri), arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    }
    /** Lo abre la app que corresponda (fotos, reproductor…); false si no hay ninguna. */
    Function("verArchivo") { uri: String, tipo: String ->
      val i = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(uri), tipo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      try { ctx.startActivity(i); true } catch (_: ActivityNotFoundException) { false }
    }
    AsyncFunction("guardarArchivo") { uri: String, nombre: String, tipo: String -> guardar(File(Uri.parse(uri).path!!), nombre, tipo) }
    AsyncFunction("copiarArchivo") { origen: String, destino: String ->
      val f = File(Uri.parse(destino).path!!)
      (ctx.contentResolver.openInputStream(Uri.parse(origen)) ?: throw IllegalStateException("No se pudo leer")).use { i -> f.outputStream().use { i.copyTo(it, 256 * 1024) } }
    }
    AsyncFunction("galeria") { cuantos: Int -> Galeria.ultimos(ctx, cuantos) }
    AsyncFunction("miniatura") { uri: String, clave: String -> Galeria.miniatura(ctx, Uri.parse(uri), clave) }
    /** Mientras se graba un video. */
    Function("sinApagar") { si: Boolean ->
      val a = appContext.currentActivity
      a?.runOnUiThread {
        val f = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (si) a.window.addFlags(f) else a.window.clearFlags(f)
      }
    }
    AsyncFunction("recortarVideo") { origen: String, destino: String, de: Double, a: Double, callado: Boolean ->
      Video.recortar(Uri.parse(origen).path!!, Uri.parse(destino).path!!, (de * 1000).toLong(), (a * 1000).toLong(), callado)
    }
    Function("vigilar") { url: String, clave: String, lista: String -> Avisos.empezar(ctx, url, clave, lista) }
    Function("viendo") { id: String ->
      Avisos.viendo = id
      if (id.isNotEmpty()) ctx.getSystemService(android.app.NotificationManager::class.java).cancel(id, 1)
    }
    Function("dejar") { Avisos.parar(ctx) }
    Function("callados") { Avisos.callados(ctx) }
    Function("callar") { si: Boolean -> Avisos.callar(ctx, si) }
    Function("installError") { SelfUpdate.lastError }
    AsyncFunction("installApk") { path: String ->
      SelfUpdate.lastError = null
      SelfUpdate.install(ctx, File(Uri.parse(path).path!!))
    }
  }
}
