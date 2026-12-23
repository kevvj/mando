package app.mando.nativekit

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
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
    val r = mapOf("id" to (i.getStringExtra("mandoChat") ?: ""), "titulo" to (i.getStringExtra("mandoTitulo") ?: ""), "ruta" to (i.getStringExtra("mandoRuta") ?: ""))
    i.removeExtra("mandoChat")
    // Abierta desde las apps recientes, Android repite el toque viejo.
    return if (i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) null else r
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
    Function("vigilar") { url: String, clave: String, lista: String -> Avisos.empezar(ctx, url, clave, lista) }
    Function("viendo") { id: String ->
      Avisos.viendo = id
      if (id.isNotEmpty()) ctx.getSystemService(android.app.NotificationManager::class.java).cancel(id, 1)
    }
    Function("dejar") { Avisos.parar(ctx) }
    Function("installError") { SelfUpdate.lastError }
    AsyncFunction("installApk") { path: String ->
      SelfUpdate.lastError = null
      SelfUpdate.install(ctx, File(Uri.parse(path).path!!))
    }
  }
}
