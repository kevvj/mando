package app.mando.nativekit

import android.content.Context
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class MandoModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext ?: throw IllegalStateException("Sin contexto")

  override fun definition() = ModuleDefinition {
    Name("MandoNative")

    Function("apkVersion") { Ota.apkVersion(ctx).toInt() }
    AsyncFunction("installBundle") { path: String, bundleVersion: Int, forApk: Int? ->
      val f = File(Uri.parse(path).path!!)
      if (forApk != null) Ota.install(ctx, f, bundleVersion, forApk.toLong()) else Ota.install(ctx, f, bundleVersion)
    }
    Function("canInstall") { SelfUpdate.canInstall(ctx) }
    Function("clearUpdateNotice") { SelfUpdate.clearNotice(ctx) }
    Function("openInstallPermission") { SelfUpdate.openPermission(ctx) }
    Function("installError") { SelfUpdate.lastError }
    AsyncFunction("installApk") { path: String ->
      SelfUpdate.lastError = null
      SelfUpdate.install(ctx, File(Uri.parse(path).path!!))
    }
  }
}
