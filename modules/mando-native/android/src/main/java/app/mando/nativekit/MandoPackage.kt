package app.mando.nativekit

import android.content.Context
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactNativeHostHandler

class MandoPackage : Package {
  override fun createReactNativeHostHandlers(context: Context): List<ReactNativeHostHandler> =
    listOf(object : ReactNativeHostHandler {
      override fun getJSBundleFile(useDeveloperSupport: Boolean): String? =
        if (useDeveloperSupport) null else Ota.activeBundle(context)

      // Si un bundle descargado rompe el arranque, se descarta y se vuelve al del APK.
      override fun onReactInstanceException(useDeveloperSupport: Boolean, exception: Exception) {
        if (!useDeveloperSupport) Ota.clear(context)
      }
    })
}
